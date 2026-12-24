"""RF_07 requisitos y alertas, RF_12 bitácora de auditoría y RF_13 calendario de faena."""
from datetime import date, timedelta

from django.db import IntegrityError, transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework.exceptions import NotFound
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from usuarios.permisos_empresa import GERENTE, PREVENCIONISTA, REVISOR, SUPER_ADMIN, SUPERVISOR, empresa_usuario

from usuarios.permisos_empresa import TRABAJADOR
from usuarios.red import ip_cliente

from .api import (
    CODIGO_ROL, cumplidos, documentos_visibles, empresa_permitida, empresas_visibles, error, fecha_o_nada, nombre_de, nomina_visible, puede,
    registros_visibles, rol_actual, servicios_visibles, trabajador_json,
)
from .cumplimiento import CUMPLE, Calculo, item_json, nombre_exigente, registrar_cambios
from .models import Bitacora, CambioEstado, Formato, Observacion, Requisito, TareaProgramada

MAX_DIAS_CALENDARIO = 62


# ---------------------------------------------------------------------------
# RF_12: bitácora
# ---------------------------------------------------------------------------

def auditar(request, accion, objeto, objeto_id='', detalle='', empresa=None):
    """Agrega una entrada a la bitácora. Nunca interrumpe la operación principal."""
    usuario = request.user if request.user.is_authenticated else None
    if empresa is None and usuario is not None:
        empresa = empresa_usuario(usuario)
    try:
        Bitacora.objects.create(
            empresa=empresa, usuario=usuario, usuario_nombre=nombre_de(usuario) if usuario else 'anónimo',
            rol=CODIGO_ROL.get(rol_actual(usuario), '') if usuario else '', accion=accion, objeto=objeto,
            objeto_id=str(objeto_id), detalle=str(detalle)[:2000], ip=ip_cliente(request))
    except Exception:  # pragma: no cover - la auditoría no debe romper la operación
        pass


def bitacora_json(b):
    return {'id': b.id, 'fecha': b.fecha.isoformat(), 'empresa_id': b.empresa_id, 'usuario': b.usuario_nombre,
            'rol': b.rol, 'accion': b.accion, 'objeto': b.objeto, 'objeto_id': b.objeto_id, 'detalle': b.detalle}


class BitacoraView(APIView):
    permission_classes = (IsAuthenticated,)

    def get(self, request):
        if not puede(request.user, SUPER_ADMIN, GERENTE, REVISOR):
            error('Tu rol no puede consultar la bitácora', 403)
        qs = Bitacora.objects.all() if puede(request.user, SUPER_ADMIN) else \
            Bitacora.objects.filter(empresa__in=empresas_visibles(request.user))
        p = request.query_params
        if p.get('empresa'):
            qs = qs.filter(empresa_id=p['empresa'])
        if p.get('accion'):
            qs = qs.filter(accion=p['accion'])
        # RF_12 CA2: filtros por usuario y por rango de fechas (informes por período).
        if p.get('usuario'):
            qs = qs.filter(usuario_nombre__icontains=p['usuario'])
        desde, hasta = fecha_o_nada(p.get('desde')), fecha_o_nada(p.get('hasta'))
        if desde:
            qs = qs.filter(fecha__date__gte=desde)
        if hasta:
            qs = qs.filter(fecha__date__lte=hasta)
        limite = 5000 if (desde or hasta) else 500
        return Response([bitacora_json(b) for b in qs[:limite]])


# ---------------------------------------------------------------------------
# RF_07: requisitos por mandante y alertas de vencimiento
# ---------------------------------------------------------------------------

PEOR = ('FALTA', 'RECHAZADO', 'VENCIDO', 'POR_APROBAR', 'POR_VENCER', 'VIGENTE')
DEPARTAMENTOS_VALIDOS = ('PRP', 'RRHH', 'OPE', 'ADM')


def requisitos_json(calculo):
    """Un requisito por empresa. Los de trabajador se resumen con el peor estado de su nómina."""
    por_clave = {}
    for i in calculo.items:
        if i['requisito_id']:
            por_clave.setdefault((i['requisito_id'], i['empresa_id']), []).append(i)
    filas = []
    for r in calculo.requisitos:
        for e in [r.empresa_id] if r.empresa_id else [e.pk for e in calculo.empresas]:
            items = por_clave.get((r.id, e), [])
            peor = min(items, key=lambda i: (PEOR.index(i['estado']), i['fecha_vencimiento'] or date.max), default=None)
            por_trabajador = r.alcance == Requisito.Alcance.TRABAJADOR
            vence = peor['fecha_vencimiento'] if peor else None
            filas.append({
                'id': r.id, 'empresa_id': e, 'mandante': r.mandante, 'base_legal': r.empresa_id is None, 'nombre': r.nombre,
                'tipo_documento': r.tipo_documento, 'departamento': r.departamento, 'alcance': r.alcance,
                'obligatorio': r.obligatorio, 'vigencia_dias': r.vigencia_dias, 'dias_aviso': r.dias_aviso, 'activo': r.activo,
                'estado': peor['estado'] if peor else 'NO_APLICA', 'fecha_vencimiento': vence.isoformat() if vence else None,
                'documento_id': peor['documento_id'] if peor and not por_trabajador else None,
                'trabajadores': {'total': len(items), 'al_dia': sum(i['estado'] in CUMPLE for i in items)} if por_trabajador else None})
    return filas


def entero_entre(valor, minimo, maximo, mensaje):
    try:
        n = int(valor)
    except (TypeError, ValueError):
        n = minimo - 1
    if not minimo <= n <= maximo:
        error(mensaje)
    return n


def guardar_requisito(request, r):
    """Crea o edita. La base legal rige para todas las empresas, así que solo la define Santi Consultores."""
    if not puede(request.user, SUPER_ADMIN, GERENTE):
        error('Tu rol no puede definir requisitos', 403)
    d = request.data
    nuevo = r.pk is None
    if nuevo:
        if d.get('base_legal') is True:
            if not puede(request.user, SUPER_ADMIN):
                error('Solo Santi Consultores define la base legal común', 403)
        else:
            r.empresa = empresa_permitida(request.user, d.get('empresa_id'))
    for campo in ('mandante', 'nombre', 'tipo_documento'):
        if campo in d or nuevo:
            setattr(r, campo, str(d.get(campo) or '').strip()[:100 if campo == 'tipo_documento' else 180])
    if r.empresa_id is None:
        r.mandante = ''
        if not r.nombre or not r.tipo_documento:
            error('Indica el nombre y el tipo de documento')
    elif not (r.mandante and r.nombre and r.tipo_documento):
        error('Indica mandante, nombre y tipo de documento')
    if 'dias_aviso' in d:
        r.dias_aviso = entero_entre(d['dias_aviso'], 1, 365, 'Los días de aviso deben estar entre 1 y 365')
    if 'vigencia_dias' in d:
        r.vigencia_dias = None if d['vigencia_dias'] in (None, '') else \
            entero_entre(d['vigencia_dias'], 1, 3650, 'La vigencia debe estar entre 1 y 3650 días')
    if 'departamento' in d:
        r.departamento = d['departamento']
    if 'alcance' in d:
        r.alcance = d['alcance']
    if 'obligatorio' in d:
        r.obligatorio = d['obligatorio'] is True
    if r.departamento not in DEPARTAMENTOS_VALIDOS or r.alcance not in Requisito.Alcance.values:
        error('Departamento o alcance no válido')
    iguales = Requisito.objects.filter(empresa=r.empresa, mandante__iexact=r.mandante, tipo_documento__iexact=r.tipo_documento)
    accion = 'CREAR' if nuevo else 'EDITAR'
    previo = iguales.exclude(pk=r.pk).order_by('-activo').first()
    if previo is not None:
        if previo.activo or not nuevo:
            error('Ese tipo de documento ya está en la base legal' if r.empresa_id is None else
                  'Ese mandante ya exige ese tipo de documento')
        # B-15: el requisito se había quitado; vuelve a regir con los datos nuevos y conserva su historial.
        r.pk, r.activo, accion = previo.pk, True, 'REACTIVAR'
    try:
        with transaction.atomic():
            r.save(force_update=r.pk is not None and accion != 'CREAR', force_insert=accion == 'CREAR')
    except IntegrityError:
        error('Ese mandante ya exige ese tipo de documento')
    auditar(request, accion, 'requisito', r.id, f'{nombre_exigente(r)}: {r.nombre}', r.empresa)
    empresas = [r.empresa] if r.empresa_id else list(empresas_visibles(request.user))
    registrar_cambios(empresas, request.user, requisito_id=r.id)
    calculo = Calculo(empresas, request.user)
    filas = [f for f in requisitos_json(calculo) if f['id'] == r.id]
    vacia = {'id': r.id, 'base_legal': True, 'nombre': r.nombre, 'estado': 'NO_APLICA'}
    return Response(filas[0] if filas else vacia, status=201 if nuevo else 200)


class RequisitosView(APIView):
    permission_classes = (IsAuthenticated,)

    def get(self, request):
        if puede(request.user, TRABAJADOR):
            error('Tu rol no tiene acceso a esta información', 403)
        p = request.query_params
        empresas = empresas_visibles(request.user)
        if p.get('empresa'):
            if not p['empresa'].isdigit():
                error('Filtro no válido')
            empresas = empresas.filter(pk=p['empresa'])
        filas = requisitos_json(Calculo(empresas, request.user))
        return Response([f for f in filas if not p.get('estado') or f['estado'] == p['estado']])

    def post(self, request):
        return guardar_requisito(request, Requisito())


class RequisitoDetalleView(APIView):
    permission_classes = (IsAuthenticated,)

    def _requisito(self, request, pk, modificar=True):
        if modificar and not puede(request.user, SUPER_ADMIN, GERENTE):
            error('Tu rol no puede definir requisitos', 403)
        r = Requisito.objects.filter(Q(empresa__in=empresas_visibles(request.user)) | Q(empresa=None), pk=pk, activo=True).first()
        if r is None:
            raise NotFound('Requisito no encontrado')
        if modificar and r.empresa_id is None and not puede(request.user, SUPER_ADMIN):
            error('Solo Santi Consultores define la base legal común', 403)
        return r

    def patch(self, request, pk):
        return guardar_requisito(request, self._requisito(request, pk))

    def delete(self, request, pk):
        r = self._requisito(request, pk)
        r.activo = False
        r.save(update_fields=['activo'])
        auditar(request, 'DESACTIVAR', 'requisito', r.id, r.nombre, r.empresa)
        registrar_cambios([r.empresa] if r.empresa_id else empresas_visibles(request.user), request.user)
        return Response(status=204)


class HistorialRequisitoView(RequisitoDetalleView):
    """RF_07 CA9: cambios de estado de un requisito, del más reciente al más antiguo."""
    http_method_names = ('get', 'head', 'options')

    def get(self, request, pk):
        if puede(request.user, TRABAJADOR):
            error('Tu rol no tiene acceso a esta información', 403)
        r = self._requisito(request, pk, modificar=False)
        empresas = empresas_visibles(request.user)
        if request.query_params.get('empresa', '').isdigit():
            empresas = empresas.filter(pk=request.query_params['empresa'])
        qs = CambioEstado.objects.filter(requisito=r, empresa__in=empresas).filter(
            Q(trabajador=None) | Q(trabajador__in=nomina_visible(request.user))).select_related('trabajador', 'documento')
        return Response([{'id': c.id, 'fecha': c.fecha.isoformat(), 'trabajador': c.trabajador.nombre if c.trabajador else None,
                          'documento': c.documento.nombre if c.documento else None, 'anterior': c.anterior or None, 'nuevo': c.nuevo,
                          'responsable': c.responsable} for c in qs[:200]])


class RequisitosTrabajadoresView(APIView):
    """RF_07 CA2: documentos que se exigen a cada trabajador según la base legal y el mandante de su faena.
    El trabajador recibe solo su propia lista."""
    permission_classes = (IsAuthenticated,)

    def get(self, request):
        calculo = Calculo(empresas_visibles(request.user), request.user)
        por_trabajador = {}
        for i in calculo.items:
            if i['trabajador_id'] and i['requisito_id']:
                por_trabajador.setdefault(i['trabajador_id'], []).append(item_json(i))
        filas = []
        for t in calculo.trabajadores:
            items = por_trabajador.get(t.id, [])
            exigidos = [i for i in items if i['obligatorio']]
            filas.append({**trabajador_json(t), 'total': len(exigidos), 'al_dia': sum(i['estado'] in CUMPLE for i in exigidos),
                          'documentos': items})
        return Response(filas)


class AlertasView(APIView):
    """Documentos vencidos o por vencer, requisitos sin documento y observaciones con plazo vencido."""
    permission_classes = (IsAuthenticated,)

    def get(self, request):
        if puede(request.user, TRABAJADOR):
            error('Tu rol no tiene acceso a esta información', 403)
        hoy = date.today()
        empresas = empresas_visibles(request.user)
        alertas = []
        from .api_cierre import avisos_prevencion
        alertas.extend(avisos_prevencion(registros_visibles(request.user)))
        from .api_capacitacion import reinducciones_pendientes
        alertas.extend({'tipo': 'REINDUCCION', 'empresa_id': r['empresa_id'], 'documento_id': None, 'registro_id': r['registro_id'],
                        'titulo': f"Reinducción pendiente: {r['tema']}", 'fecha': r['fecha'],
                        'detalle': f"{r['trabajador']} reprobó la prueba con {r['puntaje']} %"}
                       for r in reinducciones_pendientes(request.user))
        documentos = documentos_visibles(request.user)
        calculo = Calculo(empresas, request.user, hoy)
        limite = hoy + timedelta(days=30)
        for d in calculo.documentos.values():
            if d['id'] not in calculo.visibles or d['id'] in calculo.superados:
                continue
            estado, vence = calculo.estado(d)
            if vence and vence <= limite and estado in ('VENCIDO', 'POR_VENCER'):
                alertas.append({'tipo': estado, 'empresa_id': d['carpeta__departamento__empresa_id'], 'documento_id': d['id'],
                                'titulo': d['nombre'], 'fecha': vence.isoformat(),
                                'detalle': 'Documento vencido' if estado == 'VENCIDO' else 'Documento por vencer'})
        faltan = {}
        for i in calculo.exigidos:
            if i['estado'] != 'FALTA':
                continue
            if not i['requisito_id']:
                alertas.append({'tipo': 'FALTA', 'empresa_id': i['empresa_id'], 'documento_id': i['documento_id'],
                                'titulo': i['nombre'], 'fecha': None, 'detalle': 'Documento obligatorio sin archivo'})
            else:
                faltan.setdefault((i['requisito_id'], i['empresa_id']), []).append(i)
        for (_, empresa_id), items in faltan.items():
            quien = 'sin documento' if not items[0]['trabajador_id'] else 'falta el de ' + (
                items[0]['trabajador'] if len(items) == 1 else f'{len(items)} trabajadores')
            alertas.append({'tipo': 'FALTA', 'empresa_id': empresa_id, 'documento_id': None, 'titulo': items[0]['nombre'],
                            'fecha': None, 'detalle': f"Exigido por {items[0]['exigido_por']}; {quien}"})
        for o in Observacion.objects.filter(documento__in=documentos.order_by().values('id'), actualizar_hasta__lt=hoy).select_related(
                'documento__carpeta__departamento'):
            alertas.append({'tipo': 'OBSERVACION', 'empresa_id': o.documento.carpeta.departamento.empresa_id,
                            'documento_id': o.documento_id, 'titulo': o.documento.nombre,
                            'fecha': o.actualizar_hasta.isoformat(), 'detalle': f'Plazo de observación vencido: {o.texto}'})
        orden = {'NEGATIVA': 0, 'NO_APTO': 0, 'VENCIDO': 1, 'REINDUCCION': 1, 'FALTA': 2, 'OBSERVACION': 3, 'POR_VENCER': 4}
        alertas.sort(key=lambda a: (orden[a['tipo']], a['fecha'] or ''))
        return Response(alertas)


# ---------------------------------------------------------------------------
# RF_13: calendario de faena
# ---------------------------------------------------------------------------

def tarea_json(t):
    return {'id': t.id, 'servicio_id': t.servicio_id, 'servicio': t.servicio.nombre, 'formato_id': t.formato_id,
            'codigo': t.formato.codigo, 'formato': t.formato.nombre, 'frecuencia': t.frecuencia,
            'fecha_inicio': t.fecha_inicio.isoformat(), 'fecha_fin': t.fecha_fin.isoformat() if t.fecha_fin else None,
            'hora': t.hora, 'responsable': t.responsable, 'cargos': t.cargos, 'procedimiento': t.procedimiento, 'documentos': t.documentos}


def faltantes_de(calculo):
    """RF_13 CA2: función que dice cuáles de los documentos pedidos por una tarea no están vigentes en su faena ni en la empresa."""
    al_dia = {(d['carpeta__departamento__empresa_id'], d['tipo'].strip().lower(), d['servicio_id'])
              for d in calculo.documentos.values() if calculo.estado(d)[0] in CUMPLE}
    return lambda tipos, servicio: [t for t in tipos if not any(
        (servicio.empresa_id, t.strip().lower(), s) in al_dia for s in (None, servicio.id))]


def con_faltantes(tareas, usuario):
    """Tareas en JSON, con los documentos que les faltan. El cálculo solo se hace si alguna los pide."""
    pide = any(t.documentos for t in tareas)
    faltantes = faltantes_de(Calculo(empresas_visibles(usuario), usuario)) if pide else lambda *_: []
    return [{**tarea_json(t), 'documentos_faltantes': faltantes(t.documentos, t.servicio)} for t in tareas]


def lista_corta(datos, campo, etiqueta):
    """Lista de textos sin repetir, por ejemplo cargos o tipos de documento."""
    valor = datos.get(campo) or []
    if not isinstance(valor, list) or len(valor) > 30:
        error(f'{etiqueta}: lista no válida')
    return list(dict.fromkeys(str(v).strip()[:120] for v in valor if str(v).strip()))


def ocurre(t, dia):
    if dia < t.fecha_inicio or (t.fecha_fin and dia > t.fecha_fin) or (t.quitada and dia >= t.quitada):
        return False
    if t.frecuencia == TareaProgramada.Frecuencia.UNICA:
        return dia == t.fecha_inicio
    if t.frecuencia == TareaProgramada.Frecuencia.SEMANAL:
        return dia.weekday() == t.fecha_inicio.weekday()
    return True


def tareas_cumplidas(tareas, desde, hasta):
    """RF_14 (G-03): pares (tarea, día) ya hechos. Cada registro cumple una sola tarea: la que se abrió para llenarlo
    o, si no se partió de una o esa ya tenía registro, la primera que falte de su formato en la faena."""
    grupos, enviados = {}, {}
    for t in sorted(tareas, key=lambda t: (t.hora, t.id)):
        grupos.setdefault((t.formato_id, t.servicio_id), []).append(t)
    for formato, servicio, dia, tarea in cumplidos().filter(
            servicio__in={t.servicio_id for t in tareas}, dia__gte=desde, dia__lte=hasta).values_list('formato_id', 'servicio_id', 'dia', 'tarea_id'):
        enviados.setdefault((formato, servicio, dia), []).append(tarea)
    hechas = set()
    for (formato, servicio, dia), enlaces in enviados.items():
        del_dia = [t.id for t in grupos.get((formato, servicio), ()) if ocurre(t, dia)]
        abiertas = [i for i in del_dia if i in enlaces]
        libres = [i for i in del_dia if i not in enlaces]
        hechas.update((i, dia) for i in abiertas + libres[:len(enlaces) - len(abiertas)])
    return hechas


class TareasProgramadasView(APIView):
    permission_classes = (IsAuthenticated,)

    def get(self, request):
        if puede(request.user, TRABAJADOR):
            error('Tu rol no tiene acceso a esta información', 403)
        qs = TareaProgramada.objects.filter(servicio__in=servicios_visibles(request.user), quitada=None).select_related('servicio', 'formato')
        return Response(con_faltantes(list(qs), request.user))

    def post(self, request):
        if not puede(request.user, SUPER_ADMIN, GERENTE, PREVENCIONISTA):
            error('Tu rol no puede programar tareas', 403)
        d = request.data
        servicio = servicios_visibles(request.user).filter(pk=d.get('servicio_id')).first()
        if servicio is None:
            error('Elige un servicio de tu empresa')
        formato = Formato.objects.filter(pk=d.get('formato_id'), estado=Formato.Estado.PUBLICADO).first()
        if formato is None:
            error('Elige un formato publicado')
        if d.get('frecuencia') not in TareaProgramada.Frecuencia.values:
            error('Frecuencia no válida')
        inicio, fin = fecha_o_nada(d.get('fecha_inicio')), fecha_o_nada(d.get('fecha_fin'))
        if inicio is None:
            error('Indica la fecha de inicio')
        if fin and fin < inicio:
            error('La fecha de término es anterior al inicio')
        hora = str(d.get('hora') or '09:00')
        if len(hora) != 5 or hora[2] != ':' or not (hora[:2] + hora[3:]).isdigit() or int(hora[:2]) > 23 or int(hora[3:]) > 59:
            error('Hora no válida (HH:MM)')
        responsable = d.get('responsable') or 'SUPERVISOR'
        if responsable not in ('SUPERVISOR', 'PREVENCIONISTA'):
            error('Responsable no válido')
        t = TareaProgramada.objects.create(servicio=servicio, formato=formato, frecuencia=d['frecuencia'],
                                           fecha_inicio=inicio, fecha_fin=fin, hora=hora, responsable=responsable,
                                           cargos=lista_corta(d, 'cargos', 'Cargos'),
                                           procedimiento=str(d.get('procedimiento') or '').strip()[:180],
                                           documentos=lista_corta(d, 'documentos', 'Documentos'))
        auditar(request, 'PROGRAMAR', 'tarea', t.id, f'{formato.codigo} en {servicio.nombre}', servicio.empresa)
        return Response(con_faltantes([t], request.user)[0], status=201)


class TareaProgramadaDetalleView(APIView):
    permission_classes = (IsAuthenticated,)

    def delete(self, request, pk):
        if not puede(request.user, SUPER_ADMIN, GERENTE, PREVENCIONISTA):
            error('Tu rol no puede programar tareas', 403)
        t = TareaProgramada.objects.filter(pk=pk, servicio__in=servicios_visibles(request.user), quitada=None).first()
        if t is None:
            raise NotFound('Tarea no encontrada')
        auditar(request, 'ELIMINAR', 'tarea', t.id, t.formato.codigo, t.servicio.empresa)
        if t.fecha_inicio < date.today():
            # G-05: deja de exigirse desde hoy. Lo que se hizo o faltó en los días anteriores se conserva.
            t.quitada = date.today()
            t.save(update_fields=['quitada'])
        else:
            t.delete()
        return Response(status=204)


class CalendarioView(APIView):
    """Expande las tareas programadas entre dos fechas y marca las ya cumplidas con un registro."""
    permission_classes = (IsAuthenticated,)

    def get(self, request):
        if puede(request.user, TRABAJADOR):
            error('Tu rol no tiene acceso a esta información', 403)
        hoy = date.today()
        desde = fecha_o_nada(request.query_params.get('desde')) or hoy - timedelta(days=hoy.weekday())
        hasta = fecha_o_nada(request.query_params.get('hasta')) or desde + timedelta(days=6)
        if hasta < desde or (hasta - desde).days > MAX_DIAS_CALENDARIO:
            error(f'Rango no válido (máximo {MAX_DIAS_CALENDARIO} días)')
        tareas = list(TareaProgramada.objects.filter(servicio__in=servicios_visibles(request.user))
                      .select_related('servicio', 'formato'))
        hechas = tareas_cumplidas(tareas, desde, hasta)
        datos = {t['id']: t for t in con_faltantes(tareas, request.user)}
        eventos = []
        ahora = timezone.localtime().strftime('%H:%M')
        dia = desde
        while dia <= hasta:
            for t in tareas:
                if ocurre(t, dia):
                    cumplida = (t.id, dia) in hechas
                    # Hoy, una tarea se atrasa al pasar su hora: lo mismo que ven "Tareas del día" y el calendario.
                    atrasada = dia < hoy or (dia == hoy and t.hora < ahora)
                    estado = 'CUMPLIDA' if cumplida else 'ATRASADA' if atrasada else 'PENDIENTE'
                    eventos.append({**datos[t.id], 'tarea_id': t.id, 'fecha': dia.isoformat(), 'estado': estado})
            dia += timedelta(days=1)
        return Response(eventos)
