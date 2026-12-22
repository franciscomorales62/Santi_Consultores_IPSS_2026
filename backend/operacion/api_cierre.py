"""Cierre EA3: faenas y nómina (RF_13 CA1), asignación a faena (RF_02 CA4), detalle y verificación de
registros (H-10, RNF_03), cumplimiento calculado en el servidor (RF_11), cierre diario (RF_14) y
negativas / no aptos pendientes (RF_15, RF_08 CA5)."""
from datetime import date, timedelta

from django.contrib.auth import get_user_model
from django.db import IntegrityError, transaction
from rest_framework.exceptions import NotFound
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from usuarios.models import Documento
from usuarios.permisos_empresa import GERENTE, PREVENCIONISTA, REVISOR, SUPER_ADMIN, SUPERVISOR, TRABAJADOR

from .api import (
    A_CODIGO_PAUTA, documentos_visibles, empresa_permitida, empresas_visibles, error, fecha_o_nada, nomina_visible,
    puede, registro_json,
    registros_visibles, servicio_json, servicios_visibles, solo_no_trabajador, trabajador_json,
)
from .api_ea3 import auditar, estado_documento, ocurre, requisito_json
from .models import (
    AsignacionServicio, CierreDiario, Registro, Requisito, Servicio, TareaProgramada, TrabajadorNomina,
)
from .pdf_registro import huella, verificar
from .reglas import ids_trabajador

ADMINS = (SUPER_ADMIN, GERENTE)


def solo_admins(usuario):
    if not puede(usuario, *ADMINS):
        error('Solo los administradores gestionan faenas y nómina', 403)


# ---------------------------------------------------------------------------
# Faenas (servicios) y nómina
# ---------------------------------------------------------------------------

def guardar_servicio(request, s):
    solo_admins(request.user)
    d = request.data
    nuevo = s.pk is None
    if nuevo or 'empresa_id' in d:
        s.empresa = empresa_permitida(request.user, d.get('empresa_id', s.empresa_id if not nuevo else None))
    for campo in ('nombre', 'mandante', 'lugar'):
        if campo in d:
            setattr(s, campo, str(d.get(campo) or '').strip()[:180])
    if 'fecha_inicio' in d or nuevo:
        s.fecha_inicio = fecha_o_nada(d.get('fecha_inicio'))
    if 'fecha_termino' in d:
        s.fecha_termino = fecha_o_nada(d.get('fecha_termino'))
    if not s.nombre:
        error('Indica el nombre de la faena')
    if s.fecha_inicio is None:
        error('Indica la fecha de inicio')
    if s.fecha_termino and s.fecha_termino < s.fecha_inicio:
        error('La fecha de término es anterior al inicio')
    s.save()
    auditar(request, 'CREAR' if nuevo else 'EDITAR', 'faena', s.id, s.nombre, s.empresa)
    return Response(servicio_json(s), status=201 if nuevo else 200)


class ServicioDetalleView(APIView):
    permission_classes = (IsAuthenticated,)

    def patch(self, request, pk):
        s = Servicio.objects.filter(pk=pk, empresa__in=empresas_visibles(request.user)).first()
        if s is None:
            raise NotFound('Faena no encontrada')
        return guardar_servicio(request, s)


def guardar_trabajador(request, t):
    from usuarios.vinculos_empresa import normalizar_rut  # noqa: PLC0415
    solo_admins(request.user)
    d = request.data
    nuevo = t.pk is None
    servicio_id = d.get('servicio_id', t.servicio_id if not nuevo else None)
    servicio = Servicio.objects.filter(pk=servicio_id, empresa__in=empresas_visibles(request.user)).first()
    if servicio is None:
        error('Elige una faena de tu empresa')
    t.servicio, t.empresa = servicio, servicio.empresa
    for campo in ('nombre', 'cargo'):
        if campo in d:
            setattr(t, campo, str(d.get(campo) or '').strip()[:180])
    if 'rut' in d or nuevo:
        try:
            t.rut = normalizar_rut(str(d.get('rut') or ''))
        except Exception:
            error('RUT no válido')
    if not t.nombre:
        error('Indica el nombre del trabajador')
    try:
        with transaction.atomic():
            t.save()
    except IntegrityError:
        error('Ya existe un trabajador con ese RUT en la empresa')
    auditar(request, 'CREAR' if nuevo else 'EDITAR', 'nomina', t.id, t.nombre, t.empresa)
    return Response(trabajador_json(t), status=201 if nuevo else 200)


class TrabajadorDetalleView(APIView):
    permission_classes = (IsAuthenticated,)

    def _obtener(self, request, pk):
        t = TrabajadorNomina.objects.filter(pk=pk, empresa__in=empresas_visibles(request.user)).first()
        if t is None:
            raise NotFound('Trabajador no encontrado')
        return t

    def patch(self, request, pk):
        return guardar_trabajador(request, self._obtener(request, pk))


class AsignacionesView(APIView):
    """Asignación de usuarios (supervisor, prevencionista) a faenas."""
    permission_classes = (IsAuthenticated,)

    def get(self, request):
        solo_no_trabajador(request.user)
        qs = AsignacionServicio.objects.filter(servicio__in=servicios_visibles(request.user)).select_related('usuario', 'servicio')
        return Response([{'id': a.id, 'usuario_id': a.usuario_id, 'servicio_id': a.servicio_id,
                          'usuario': a.usuario.get_full_name() or a.usuario.username, 'servicio': a.servicio.nombre}
                         for a in qs])

    def post(self, request):
        solo_admins(request.user)
        servicio = Servicio.objects.filter(pk=request.data.get('servicio_id'),
                                           empresa__in=empresas_visibles(request.user)).first()
        usuario = get_user_model().objects.filter(pk=request.data.get('usuario_id')).first()
        if servicio is None or usuario is None:
            error('Indica la faena y el usuario')
        vinculo = getattr(usuario, 'vinculo_empresa', None)
        if vinculo is None or vinculo.empresa_id != servicio.empresa_id:
            error('El usuario no pertenece a la empresa de la faena')
        a, creada = AsignacionServicio.objects.get_or_create(usuario=usuario, servicio=servicio)
        if creada:
            auditar(request, 'ASIGNAR', 'faena', servicio.id, f'{usuario.get_full_name()} → {servicio.nombre}', servicio.empresa)
        return Response({'id': a.id, 'usuario_id': usuario.id, 'servicio_id': servicio.id}, status=201 if creada else 200)


class AsignacionDetalleView(APIView):
    permission_classes = (IsAuthenticated,)

    def delete(self, request, pk):
        solo_admins(request.user)
        a = AsignacionServicio.objects.filter(pk=pk, servicio__empresa__in=empresas_visibles(request.user)).first()
        if a is None:
            raise NotFound('Asignación no encontrada')
        auditar(request, 'DESASIGNAR', 'faena', a.servicio_id, str(a.usuario_id), a.servicio.empresa)
        a.delete()
        return Response(status=204)


# ---------------------------------------------------------------------------
# Registros: detalle y verificación de integridad
# ---------------------------------------------------------------------------

class RegistroDetalleView(APIView):
    permission_classes = (IsAuthenticated,)

    def get(self, request, pk):
        r = registros_visibles(request.user).filter(pk=pk).first()
        if r is None:
            raise NotFound('Registro no encontrado')
        version = r.formato.versiones.filter(version=r.version).first()
        # Solo las fichas que aparecen en el registro; el trabajador, únicamente la suya.
        fichas = nomina_visible(request.user) if puede(request.user, TRABAJADOR) else TrabajadorNomina.objects.all()
        usados = {str(i) for i in ids_trabajador(version.campos, r.valores)} if version else set()
        nomina = [trabajador_json(t) for t in fichas.filter(empresa=r.empresa) if str(t.id) in usados]
        return Response({**registro_json(r, request.user), 'formato': r.formato.nombre, 'campos': version.campos if version else [],
                         'servicio': r.servicio.nombre if r.servicio else None, 'usuario': r.automaticos.get('usuario'),
                         'nomina': nomina, 'integro': verificar(r)})


class VerificarRegistroView(APIView):
    """RNF_03: compara la huella guardada al crear con la recalculada desde el contenido actual."""
    permission_classes = (IsAuthenticated,)

    def get(self, request, pk):
        r = registros_visibles(request.user).filter(pk=pk).first()
        if r is None:
            raise NotFound('Registro no encontrado')
        return Response({'id': r.id, 'hash_guardado': r.hash_sha256 or None, 'hash_actual': huella(r),
                         'integro': verificar(r)})


# ---------------------------------------------------------------------------
# RF_11: indicador de cumplimiento calculado en el servidor
# ---------------------------------------------------------------------------

def _pct(vigentes, total):
    return round(100 * vigentes / total) if total else 100


def _semaforo(pct):
    return 'VERDE' if pct >= 90 else 'AMARILLO' if pct >= 70 else 'ROJO'


def cumplimiento_empresa(empresa, hoy, visibles):
    """Vigentes ÷ requeridos: requisitos del mandante (FALTA cuenta como no vigente) + documentos
    obligatorios (los registros cuentan solo si fueron aprobados)."""
    items = []
    for r in Requisito.objects.filter(empresa=empresa, activo=True):
        e = requisito_json(r, hoy)['estado']
        items.append(('REQUISITO', None, e in ('VIGENTE', 'POR_VENCER')))
    docs = visibles.filter(carpeta__departamento__empresa=empresa, obligatorio=True)
    aprobados = set(Registro.objects.filter(empresa=empresa, estado=Registro.Estado.APROBADO).values_list('documento_id', flat=True))
    origen_formato = Documento.Origen.FORMATO
    for d in docs:
        if d.origen == origen_formato:
            ok = d.id in aprobados
        else:
            ok = estado_documento(d, hoy) != 'VENCIDO'
        items.append(('DOCUMENTO', A_CODIGO_PAUTA.get(d.carpeta.departamento.codigo, d.carpeta.departamento.codigo), ok))
    return items


def cumplimiento_faena(servicio, hoy):
    desde = max(servicio.fecha_inicio, hoy - timedelta(days=30))
    hasta = min(servicio.fecha_termino or hoy, hoy)
    tareas = list(TareaProgramada.objects.filter(servicio=servicio))
    hechos = set(Registro.objects.filter(servicio=servicio).values_list('formato_id', 'creado__date'))
    total = cumplidas = 0
    dia = desde
    while dia <= hasta:
        for t in tareas:
            if ocurre(t, dia):
                total += 1
                cumplidas += (t.formato_id, dia) in hechos
        dia += timedelta(days=1)
    dias_restantes = (servicio.fecha_termino - hoy).days if servicio.fecha_termino else None
    return total, cumplidas, dias_restantes


class CumplimientoView(APIView):
    permission_classes = (IsAuthenticated,)

    def get(self, request):
        solo_no_trabajador(request.user)
        hoy = date.today()
        nivel = request.query_params.get('nivel', 'empresa')
        filas = []
        if nivel == 'faena':
            for s in servicios_visibles(request.user):
                total, cumplidas, restantes = cumplimiento_faena(s, hoy)
                pct = _pct(cumplidas, total)
                filas.append({'id': s.id, 'empresa_id': s.empresa_id, 'nombre': s.nombre, 'requeridos': total,
                              'vigentes': cumplidas, 'porcentaje': pct, 'semaforo': _semaforo(pct),
                              'dias_restantes': restantes,
                              'alerta_termino': restantes is not None and 0 <= restantes <= 3})
            return Response(filas)
        visibles = documentos_visibles(request.user)
        for empresa in empresas_visibles(request.user):
            items = cumplimiento_empresa(empresa, hoy, visibles)
            if nivel == 'departamento':
                for dep in ('PRP', 'RRHH', 'OPE', 'ADM'):
                    sub = [i for i in items if i[1] == dep]
                    pct = _pct(sum(i[2] for i in sub), len(sub))
                    filas.append({'empresa_id': empresa.id, 'departamento': dep, 'requeridos': len(sub),
                                  'vigentes': sum(i[2] for i in sub), 'porcentaje': pct, 'semaforo': _semaforo(pct)})
            else:
                pct = _pct(sum(i[2] for i in items), len(items))
                filas.append({'empresa_id': empresa.id, 'nombre': empresa.razon_social, 'requeridos': len(items),
                              'vigentes': sum(i[2] for i in items), 'porcentaje': pct, 'semaforo': _semaforo(pct)})
        return Response(filas)


# ---------------------------------------------------------------------------
# RF_14: cierre diario de faena
# ---------------------------------------------------------------------------

def pendientes_del_dia(servicio, dia):
    hechos = set(Registro.objects.filter(servicio=servicio, creado__date=dia).values_list('formato_id', flat=True))
    return [{'tarea_id': t.id, 'codigo': t.formato.codigo, 'formato': t.formato.nombre, 'hora': t.hora}
            for t in TareaProgramada.objects.filter(servicio=servicio).select_related('formato')
            if ocurre(t, dia) and t.formato_id not in hechos]


def cierre_json(c):
    return {'id': c.id, 'servicio_id': c.servicio_id, 'fecha': c.fecha.isoformat(), 'estado': c.estado,
            'observaciones': c.observaciones, 'pendientes': c.pendientes,
            'usuario': c.usuario.get_full_name() or c.usuario.username, 'creado': c.creado.isoformat()}


class CierreDiarioView(APIView):
    permission_classes = (IsAuthenticated,)

    def _servicio(self, request, sid):
        s = servicios_visibles(request.user).filter(pk=sid).first()
        if s is None:
            error('Elige una faena')
        return s

    def get(self, request):
        solo_no_trabajador(request.user)
        s = self._servicio(request, request.query_params.get('servicio'))
        dia = fecha_o_nada(request.query_params.get('fecha')) or date.today()
        cierre = CierreDiario.objects.filter(servicio=s, fecha=dia).first()
        return Response({'servicio_id': s.id, 'fecha': dia.isoformat(), 'pendientes': pendientes_del_dia(s, dia),
                         'cierre': cierre_json(cierre) if cierre else None,
                         'historial': [cierre_json(c) for c in CierreDiario.objects.filter(servicio=s)[:30]]})

    def post(self, request):
        if not puede(request.user, SUPER_ADMIN, GERENTE, SUPERVISOR, PREVENCIONISTA):
            error('Tu rol no puede cerrar el día', 403)
        s = self._servicio(request, request.data.get('servicio_id'))
        dia = fecha_o_nada(request.data.get('fecha')) or date.today()
        if dia > date.today():
            error('No se puede cerrar un día futuro')
        estado = request.data.get('estado')
        obs = str(request.data.get('observaciones') or '').strip()
        pendientes = pendientes_del_dia(s, dia)
        if estado == CierreDiario.Estado.COMPLETO and pendientes:
            error('Hay registros obligatorios pendientes: cierra "con observaciones" o complétalos')
        if estado == CierreDiario.Estado.CON_OBSERVACIONES and not obs:
            error('Indica las observaciones del cierre')
        if estado not in CierreDiario.Estado.values:
            error('Estado no válido')
        try:
            with transaction.atomic():
                c = CierreDiario.objects.create(servicio=s, fecha=dia, estado=estado, observaciones=obs,
                                            pendientes=pendientes, usuario=request.user)
        except IntegrityError:
            error('Ese día ya está cerrado')
        auditar(request, 'CERRAR_DIA', 'faena', s.id, f'{dia} {estado}', s.empresa)
        return Response(cierre_json(c), status=201)


# ---------------------------------------------------------------------------
# RF_15 y RF_08 CA5: avisos al prevencionista
# ---------------------------------------------------------------------------

def avisos_prevencion(registros):
    """Negativas a realizar una tarea y trabajadores NO APTO sin validar (aparecen en /api/alertas/)."""
    avisos = []
    for r in registros.filter(estado=Registro.Estado.ENVIADO, formato__codigo__in=('SC-PRP-NEG-01', 'SC-PRP-APT-01')):
        if r.formato.codigo == 'SC-PRP-APT-01' and r.valores.get('apto') != 'NO APTO':
            continue
        negativa = r.formato.codigo == 'SC-PRP-NEG-01'
        avisos.append({'tipo': 'NEGATIVA' if negativa else 'NO_APTO', 'empresa_id': r.empresa_id, 'documento_id': r.documento_id,
                       'registro_id': r.id, 'titulo': r.formato.nombre, 'fecha': r.creado.date().isoformat(),
                       'detalle': f'Negativa a la tarea "{r.valores.get("tarea", "")}": revisar y resolver' if negativa
                       else 'Trabajador NO APTO para la jornada: revisar antes de iniciar'})
    return avisos


__all__ = ['REVISOR']
