"""API de la plataforma con la forma exacta del contrato frontend–backend (CONTRATO_API.md v2.0).

Rutas planas (/api/carpetas/, /api/documentos/, /api/formatos/, /api/registros/, ...), códigos de
departamento de la pauta (PRP, RRHH, OPE, ADM) y roles de la pauta (SUPER_ADMIN, ADMIN_CLIENTE, ...).
Reutiliza la validación de archivos y el guardado privado de documentos de la app usuarios (RF_06).
"""
import base64
import binascii
from datetime import date

from django.core.exceptions import ValidationError as DatosInvalidos
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import IntegrityError, transaction
from django.db.models import F, Q
from django.db.models.deletion import ProtectedError
from django.db.models.functions import Coalesce, TruncDate
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.exceptions import APIException, NotFound, PermissionDenied, ValidationError
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from config.api_errores import ObjetoJSONParser
from usuarios.estructura_documental import (
    ArchivoAlterado, DocumentoCargaSerializer, entregar_documento, guardar_documento,
)
from usuarios.models import Carpeta, Departamento, Documento, Empresa
from usuarios.permisos_empresa import (
    GERENTE, PREVENCIONISTA, REVISOR, SUPER_ADMIN, SUPERVISOR, TRABAJADOR,
    empresa_usuario, es_administrador_santi, rol_de,
)

from .horario import anotar, momento_de_creacion
from .models import (
    A_CODIGO_BACKEND, A_CODIGO_PAUTA, AsignacionServicio, Capacitacion, CarpetaBase, Formato, Observacion, Registro, Servicio,
    TareaProgramada, TrabajadorNomina, VersionFormato,
)
from .reglas import (
    PATRON_CODIGO, con_capacitacion, errores_configuracion, ids_trabajador, pide_capacitacion, resultados_prueba, sin_respuestas,
    validar_registro,
)

MAX_ARCHIVOS_LOTE = 50

# Rol de la pauta (nombre del grupo) → código que usa el frontend.
CODIGO_ROL = {
    SUPER_ADMIN: 'SUPER_ADMIN', GERENTE: 'ADMIN_CLIENTE', SUPERVISOR: 'SUPERVISOR',
    PREVENCIONISTA: 'PREVENCIONISTA', TRABAJADOR: 'TRABAJADOR', REVISOR: 'REVISOR',
}


def _auditar(*args, **kwargs):
    from .api_ea3 import auditar
    auditar(*args, **kwargs)


def _cambios(request, empresa):
    from .cumplimiento import registrar_cambios
    registrar_cambios([empresa], request.user)


def error(mensaje, codigo=400):
    exc = ValidationError if codigo == 400 else PermissionDenied if codigo == 403 else NotFound
    raise exc({'detail': mensaje} if codigo == 400 else mensaje)


def lista(valor):
    return valor if isinstance(valor, list) else []


def nombre_de(usuario):
    return usuario.get_full_name().strip() or usuario.username


def rol_actual(usuario):
    return rol_de(usuario)


def empresa_permitida(usuario, empresa_id):
    """RNF_02: solo el super administrador accede a otras empresas."""
    try:
        empresa_id = int(empresa_id)
    except (TypeError, ValueError):
        error('Indica la empresa')
    if es_administrador_santi(usuario):
        return get_object_or_404(Empresa, pk=empresa_id)
    propia = empresa_usuario(usuario)
    if propia is None or propia.pk != empresa_id:
        error('No tienes acceso a esa empresa', 403)
    return propia


def empresas_visibles(usuario):
    if es_administrador_santi(usuario):
        return Empresa.objects.all()
    propia = empresa_usuario(usuario)
    return Empresa.objects.filter(pk=propia.pk) if propia else Empresa.objects.none()


def puede(usuario, *roles):
    return rol_actual(usuario) in roles


# ---------------------------------------------------------------------------
# Servicios y nómina
# ---------------------------------------------------------------------------

class Conflicto(APIException):
    status_code = 409
    default_detail = 'Conflicto'


def solo_no_trabajador(usuario):
    """H-13: el Trabajador no consulta datos de toda la empresa por la API."""
    if puede(usuario, TRABAJADOR):
        error('Tu rol no tiene acceso a esta información', 403)


def limitado_a_faenas(usuario):
    """RF_02 CA4: el supervisor trabaja solo con sus faenas asignadas (sin asignación, ninguna). El
    prevencionista también, si tiene alguna; sin asignación atiende a toda la empresa."""
    return puede(usuario, SUPERVISOR) or (
        puede(usuario, PREVENCIONISTA) and AsignacionServicio.objects.filter(usuario=usuario).exists())


def rut_de(usuario):
    return getattr(getattr(usuario, 'vinculo_empresa', None), 'rut', None) or '-'


def servicios_visibles(usuario):
    """Único filtro de faenas permitidas: lo usan nómina, documentos, registros, calendario, cierres y alertas."""
    qs = Servicio.objects.filter(empresa__in=empresas_visibles(usuario))
    if limitado_a_faenas(usuario):
        qs = qs.filter(id__in=AsignacionServicio.objects.filter(usuario=usuario).values('servicio'))
    elif puede(usuario, TRABAJADOR):
        qs = qs.filter(id__in=TrabajadorNomina.objects.filter(rut=rut_de(usuario)).values('servicio'))
    return qs


def nomina_visible(usuario):
    qs = TrabajadorNomina.objects.filter(empresa__in=empresas_visibles(usuario))
    if limitado_a_faenas(usuario):
        qs = qs.filter(servicio__in=servicios_visibles(usuario))
    elif puede(usuario, TRABAJADOR):
        qs = qs.filter(rut=rut_de(usuario))
    return qs


def servicio_permitido(usuario, servicio_id, empresa):
    """Faena elegida en una carga o un registro. None si no se indicó."""
    if not servicio_id:
        return None
    servicio = Servicio.objects.filter(pk=servicio_id, empresa=empresa).first() if str(servicio_id).isdigit() else None
    if servicio is None:
        error('El servicio no pertenece a la empresa')
    if not servicios_visibles(usuario).filter(pk=servicio.pk).exists():
        error('No tienes asignada esa faena', 403)
    return servicio


def servicio_json(s):
    return {'id': s.id, 'empresa_id': s.empresa_id, 'nombre': s.nombre, 'mandante': s.mandante, 'lugar': s.lugar,
            'fecha_inicio': s.fecha_inicio.isoformat(),
            'fecha_termino': s.fecha_termino.isoformat() if s.fecha_termino else None}


def trabajador_json(t):
    return {'id': t.id, 'empresa_id': t.empresa_id, 'servicio_id': t.servicio_id, 'nombre': t.nombre,
            'rut': t.rut, 'cargo': t.cargo, 'activo': t.fecha_baja is None,
            'fecha_baja': t.fecha_baja.isoformat() if t.fecha_baja else None}


class ServiciosView(APIView):
    permission_classes = (IsAuthenticated,)

    def get(self, request):
        return Response([servicio_json(s) for s in servicios_visibles(request.user)])

    def post(self, request):
        from .api_cierre import guardar_servicio
        return guardar_servicio(request, Servicio())


class TrabajadoresView(APIView):
    permission_classes = (IsAuthenticated,)

    def get(self, request):
        solo_no_trabajador(request.user)
        qs = nomina_visible(request.user)
        if request.query_params.get('servicio'):
            qs = qs.filter(servicio_id=request.query_params['servicio'])
        return Response([trabajador_json(t) for t in qs])

    def post(self, request):
        from .api_cierre import guardar_trabajador
        return guardar_trabajador(request, TrabajadorNomina())


# ---------------------------------------------------------------------------
# Carpetas (RF_05): base de la pauta + propias de cada empresa
# ---------------------------------------------------------------------------

def departamento_de(empresa, codigo_pauta):
    if not isinstance(codigo_pauta, str) or codigo_pauta not in A_CODIGO_BACKEND:
        error('Departamento no válido')
    return Departamento.objects.get_or_create(empresa=empresa, codigo=A_CODIGO_BACKEND[codigo_pauta])[0]


def carpeta_de_empresa(empresa, codigo_pauta, nombre):
    dep = departamento_de(empresa, codigo_pauta)
    carpeta = dep.carpetas.filter(nombre__iexact=nombre).first()
    return carpeta or Carpeta.objects.create(departamento=dep, nombre=nombre)


def materializar_base(empresa):
    """Cada empresa tiene una copia real de las carpetas base, donde se guardan sus documentos."""
    for base in CarpetaBase.objects.all():
        carpeta_de_empresa(empresa, base.departamento, base.nombre)


def base_de(carpeta):
    codigo = A_CODIGO_PAUTA[carpeta.departamento.codigo]
    return CarpetaBase.objects.filter(departamento=codigo, nombre__iexact=carpeta.nombre).first()


def carpeta_json(c):
    base = base_de(c)
    return {'id': c.id, 'departamento': A_CODIGO_PAUTA[c.departamento.codigo], 'nombre': c.nombre,
            'orden': base.orden if base else 99, 'empresa_id': None if base else c.departamento.empresa_id}


def carpeta_editable(usuario, carpeta_id, empresa_id):
    empresa = empresa_permitida(usuario, empresa_id)
    if not puede(usuario, SUPER_ADMIN, GERENTE):
        error('Tu rol no puede gestionar carpetas', 403)
    carpeta = get_object_or_404(Carpeta, pk=carpeta_id, departamento__empresa=empresa)
    if base_de(carpeta) and not puede(usuario, SUPER_ADMIN):
        error('Esta carpeta es parte de la estructura base; solo Santi Consultores puede modificarla', 403)
    return empresa, carpeta


class CarpetasView(APIView):
    permission_classes = (IsAuthenticated,)

    def get(self, request):
        empresa_id = request.query_params.get('empresa')
        if not empresa_id:
            # Sin empresa: estructura base de la pauta (la usa el constructor de formatos).
            return Response([{'id': b.id, 'departamento': b.departamento, 'nombre': b.nombre, 'orden': b.orden,
                              'empresa_id': None} for b in CarpetaBase.objects.all()])
        empresa = empresa_permitida(request.user, empresa_id)
        materializar_base(empresa)
        carpetas = Carpeta.objects.filter(departamento__empresa=empresa).select_related('departamento')
        return Response(sorted((carpeta_json(c) for c in carpetas), key=lambda c: (c['orden'], c['id'])))

    def post(self, request):
        empresa = empresa_permitida(request.user, request.data.get('empresa_id'))
        if not puede(request.user, SUPER_ADMIN, GERENTE):
            error('Tu rol no puede gestionar carpetas', 403)
        nombre = str(request.data.get('nombre', '')).strip()
        if not nombre:
            error('Escribe el nombre de la carpeta')
        dep = departamento_de(empresa, request.data.get('departamento'))
        if dep.carpetas.filter(nombre__iexact=nombre).exists():
            error('Ya existe una carpeta con ese nombre en el departamento')
        return Response(carpeta_json(Carpeta.objects.create(departamento=dep, nombre=nombre)), status=201)


class CarpetaDetalleView(APIView):
    permission_classes = (IsAuthenticated,)

    def patch(self, request, pk):
        _, carpeta = carpeta_editable(request.user, pk, request.data.get('empresa_id'))
        nombre = str(request.data.get('nombre', '')).strip()
        if not nombre:
            error('Escribe el nombre de la carpeta')
        if carpeta.departamento.carpetas.filter(nombre__iexact=nombre).exclude(pk=pk).exists():
            error('Ya existe una carpeta con ese nombre en el departamento')
        carpeta.nombre = nombre
        carpeta.save(update_fields=['nombre'])
        return Response(carpeta_json(carpeta))

    def delete(self, request, pk):
        _, carpeta = carpeta_editable(request.user, pk, request.query_params.get('empresa'))
        try:
            carpeta.delete()
        except ProtectedError:
            return Response({'detail': 'La carpeta tiene documentos; solo se puede eliminar vacía'}, status=409)
        return Response(status=204)


# ---------------------------------------------------------------------------
# Documentos (RF_05, RF_06, RF_07) y observaciones del revisor
# ---------------------------------------------------------------------------

def observacion_json(o):
    return {'id': o.id, 'autor': nombre_de(o.autor), 'rol': o.rol, 'texto': o.texto, 'fecha': o.fecha.isoformat(),
            'actualizar_hasta': o.actualizar_hasta.isoformat() if o.actualizar_hasta else None}


SIN_TRABAJADOR = ('', '—')


def por_asignar(d, trabajadores):
    """El documento nombra a alguien, pero no se sabe con certeza a qué ficha de la nómina corresponde."""
    return d.origen != Documento.Origen.FORMATO and d.trabajador not in SIN_TRABAJADOR and not trabajadores


def vigencias_visibles(usuario):
    from .cumplimiento import vigencias
    return vigencias(list(empresas_visibles(usuario)))


def documento_json(d, usuario, plazos=None):
    dep = d.carpeta.departamento
    trabajadores = list(d.trabajadores.all())
    pendiente = por_asignar(d, trabajadores)
    es_registro = d.origen == Documento.Origen.FORMATO
    from .cumplimiento import estado_y_vence, ficha
    plazos = vigencias_visibles(usuario) if plazos is None else plazos
    estado, vence = estado_y_vence(ficha(d), date.today(), plazos.get((dep.empresa_id, d.tipo.strip().lower())))
    propio = puede(usuario, TRABAJADOR)
    if propio:
        # Cada trabajador ve su nombre, no el de quienes comparten el documento.
        trabajadores = [t for t in trabajadores if t.rut == rut_de(usuario)]
    # El PDF de un registro reúne datos de toda la cuadrilla: no va al trabajador.
    descargable = not propio and (bool(d.archivo) or hasattr(d, 'registro')) if es_registro else bool(d.archivo)
    return {
        'id': d.id, 'empresa_id': dep.empresa_id, 'nombre': d.nombre, 'departamento': A_CODIGO_PAUTA[dep.codigo],
        'carpeta': d.carpeta.nombre, 'trabajador': ', '.join(t.nombre for t in trabajadores) or (d.trabajador if pendiente else '—'),
        'trabajadores': [{'id': t.id, 'nombre': t.nombre} for t in trabajadores], 'por_asignar': pendiente,
        'servicio_id': d.servicio_id, 'servicio': d.servicio.nombre if d.servicio else None,
        'fecha_carga': timezone.localdate(d.fecha_carga).isoformat() if d.fecha_carga else None,
        'fecha_vencimiento': vence.isoformat() if vence else None, 'estado': estado,
        'obligatorio': d.obligatorio, 'origen': d.origen, 'tipo': d.tipo,
        'nombre_original': d.nombre_original or (f'{d.nombre}.pdf' if es_registro else None), 'tamano_bytes': d.tamano_bytes,
        'archivos': [f'/api/documentos/{d.id}/descargar/'] if descargable else [],
        'observaciones': [observacion_json(o) for o in d.observaciones.all()],
    }


def documentos_visibles(usuario):
    qs = Documento.objects.filter(carpeta__departamento__empresa__in=empresas_visibles(usuario)).select_related(
        'carpeta__departamento', 'servicio', 'registro').defer('registro__valores', 'registro__automaticos').prefetch_related('observaciones__autor', 'trabajadores')
    # El trabajador ve solo sus propios documentos (pauta, sección 4), identificados por su RUT (B-03).
    if puede(usuario, TRABAJADOR):
        return qs.filter(id__in=Documento.trabajadores.through.objects.filter(
            trabajadornomina__in=nomina_visible(usuario)).values('documento'))
    if limitado_a_faenas(usuario):
        # De sus faenas; sin faena, los de la empresa y los de sus trabajadores. No los que nombran a otra persona.
        con_trabajador = Documento.trabajadores.through.objects
        generales = Q(trabajador__in=SIN_TRABAJADOR) & ~Q(origen=Documento.Origen.FORMATO) & ~Q(
            id__in=con_trabajador.values('documento'))
        qs = qs.filter(
            Q(servicio__in=servicios_visibles(usuario)) | Q(servicio=None) & (
                generales | Q(cargado_por=usuario) | Q(registro__in=registros_de_faenas(usuario))
                | Q(id__in=con_trabajador.filter(trabajadornomina__in=nomina_visible(usuario)).values('documento'))
                & ~Q(origen=Documento.Origen.FORMATO)))
    return qs


def lista_de(datos, campo):
    """Lista enviada como JSON o como campo repetido de un formulario."""
    valor = datos.getlist(campo) if hasattr(datos, 'getlist') else datos.get(campo)
    return valor if isinstance(valor, list) else [] if valor in (None, '') else [valor]


def trabajadores_permitidos(usuario, datos, empresa):
    """Fichas de la nómina elegidas para un documento. Acepta también el nombre, si identifica a una sola persona."""
    ids = {str(i) for i in lista_de(datos, 'trabajadores_ids')}
    fichas = nomina_visible(usuario).filter(empresa=empresa)
    if ids:
        elegidos = list(fichas.filter(id__in=ids)) if all(i.isdigit() for i in ids) else []
        if len(elegidos) != len(ids):
            error('Hay trabajadores que no pertenecen a la nómina de tus faenas')
        return elegidos
    nombre = str(datos.get('trabajador') or '').strip()
    if nombre in SIN_TRABAJADOR:
        return []
    elegidos = list(TrabajadorNomina.objects.filter(empresa=empresa, nombre__iexact=nombre)[:2])
    if len(elegidos) != 1 or not fichas.filter(pk=elegidos[0].pk).exists():
        error('Elige al trabajador desde la nómina')
    return elegidos


def archivo_desde_data_url(nombre, data_url):
    if not isinstance(data_url, str) or not data_url.startswith('data:') or ',' not in data_url:
        raise ValueError('Archivo sin contenido')
    cabecera, datos = data_url.split(',', 1)
    try:
        contenido = base64.b64decode(datos, validate=True)
    except (binascii.Error, ValueError):
        raise ValueError('Contenido base64 no válido')
    tipo = cabecera[5:].split(';')[0] or 'application/octet-stream'
    return SimpleUploadedFile(nombre, contenido, content_type=tipo)


def motivo_de(errores):
    if isinstance(errores, dict):
        for valor in errores.values():
            return motivo_de(valor)
    if isinstance(errores, list) and errores:
        return motivo_de(errores[0])
    return str(errores)


def guardar_archivo(usuario, carpeta, nombre, tipo, archivo, trabajadores=(), **extra):
    """Valida el archivo (tipo por contenido, 10 MB) y lo guarda en almacenamiento privado."""
    individual = DocumentoCargaSerializer(data={'nombre': nombre[:180], 'tipo': tipo, 'fecha_documento': date.today(),
                                                'archivo': archivo})
    if not individual.is_valid():
        raise ValueError(motivo_de(individual.errors))
    documento = guardar_documento(datos_validados=individual.validated_data,
                                  metadatos_archivo=individual.metadatos_archivo, carpeta_autorizada=carpeta,
                                  carpetas_autorizadas=carpeta.departamento.carpetas.all(), usuario=usuario)
    for campo, valor in extra.items():
        setattr(documento, campo, valor)
    if trabajadores:
        documento.trabajador = ', '.join(t.nombre for t in trabajadores)[:180]
    documento.save(update_fields=[*extra, 'trabajador'])
    documento.trabajadores.set(trabajadores)
    return documento


def fecha_o_nada(valor):
    if not valor:
        return None
    try:
        return date.fromisoformat(str(valor))
    except ValueError:
        error('Fecha no válida')


class DocumentosView(APIView):
    permission_classes = (IsAuthenticated,)

    def get(self, request):
        qs = documentos_visibles(request.user)
        if request.query_params.get('empresa'):
            qs = qs.filter(carpeta__departamento__empresa_id=request.query_params['empresa'])
        # RF_05 CA3: búsqueda por faena y por trabajador.
        for parametro, campo in (('servicio', 'servicio_id'), ('trabajador', 'trabajadores')):
            valor = request.query_params.get(parametro)
            if valor:
                if not valor.isdigit():
                    error('Filtro no válido')
                qs = qs.filter(**{campo: valor})
        plazos = vigencias_visibles(request.user)
        return Response([documento_json(d, request.user, plazos) for d in qs])

    def post(self, request):
        """Documento en papel escaneado (captura E)."""
        d = request.data
        empresa = empresa_permitida(request.user, d.get('empresa_id'))
        if not puede(request.user, SUPER_ADMIN, GERENTE, SUPERVISOR, PREVENCIONISTA):
            error('Tu rol no puede cargar documentos', 403)
        nombre = str(d.get('nombre', '')).strip()
        if not nombre:
            error('Indica el nombre del documento')
        if not d.get('carpeta'):
            error('Elige la carpeta de destino')
        archivos = [a for a in lista(d.get('archivos')) if isinstance(a, str) and a.startswith('data:')]
        if not archivos:
            error('Adjunta el documento escaneado')
        if len(archivos) > 1:
            error('Cada documento guarda un solo archivo: junta las páginas en un PDF o usa la carga masiva')
        servicio = servicio_permitido(request.user, d.get('servicio_id'), empresa)
        trabajadores = trabajadores_permitidos(request.user, d, empresa)
        carpeta = carpeta_de_empresa(empresa, d.get('departamento'), d['carpeta'])
        extension = '.pdf' if 'application/pdf' in archivos[0][:40] else '.png' if 'image/png' in archivos[0][:40] else '.jpg'
        try:
            documento = guardar_archivo(
                request.user, carpeta, nombre, str(d.get('tipo') or '').strip() or 'Escaneo', archivo_desde_data_url(nombre + extension, archivos[0]),
                trabajadores=trabajadores, servicio=servicio, fecha_vencimiento=fecha_o_nada(d.get('fecha_vencimiento')),
                obligatorio=bool(d.get('obligatorio', True)), origen=Documento.Origen.ESCANEO)
        except ValueError as e:
            error(str(e))
        _auditar(request, 'ESCANEAR', 'documento', documento.id, documento.nombre, empresa)
        _cambios(request, empresa)
        return Response(documento_json(documento, request.user), status=201)


class DocumentoDetalleView(APIView):
    """Asigna la faena y los trabajadores de un documento ya cargado (revisión de los que quedaron por asignar)."""
    permission_classes = (IsAuthenticated,)

    def patch(self, request, pk):
        if not puede(request.user, SUPER_ADMIN, GERENTE):
            error('Tu rol no puede asignar documentos', 403)
        documento = documentos_visibles(request.user).filter(pk=pk).first()
        if documento is None:
            raise NotFound('Documento no encontrado')
        if documento.origen == Documento.Origen.FORMATO:
            error('Los trabajadores de un registro son los que participaron en él')
        empresa = documento.carpeta.departamento.empresa
        with transaction.atomic():
            if 'servicio_id' in request.data:
                documento.servicio = servicio_permitido(request.user, request.data['servicio_id'], empresa)
            if 'trabajadores_ids' in request.data:
                elegidos = trabajadores_permitidos(request.user, {'trabajadores_ids': request.data['trabajadores_ids']}, empresa)
                documento.trabajadores.set(elegidos)
                documento.trabajador = ', '.join(t.nombre for t in elegidos)[:180]
            if 'tipo' in request.data:
                tipo = str(request.data['tipo'] or '').strip()
                if not 0 < len(tipo) <= 100:
                    error('Indica el tipo de documento')
                documento.tipo = tipo
            documento.save(update_fields=['servicio', 'trabajador', 'tipo'])
        documento = documentos_visibles(request.user).get(pk=pk)
        _auditar(request, 'ASIGNAR', 'documento', pk,
                 f"{documento.nombre} → {documento.trabajador or 'documento de la empresa'} · {documento.tipo}", empresa)
        _cambios(request, empresa)
        return Response(documento_json(documento, request.user))


class CargaMasivaView(APIView):
    """RF_06: hasta 50 archivos de 10 MB; guarda los válidos y devuelve los rechazados con su motivo.

    Acepta multipart/form-data (archivos reales, lo que usa el frontend) o JSON con archivos en base64.
    """
    permission_classes = (IsAuthenticated,)
    parser_classes = (MultiPartParser, FormParser, ObjetoJSONParser)

    def post(self, request):
        d = request.data
        empresa = empresa_permitida(request.user, d.get('empresa_id'))
        if not puede(request.user, SUPER_ADMIN, GERENTE, SUPERVISOR, PREVENCIONISTA):
            error('Tu rol no puede cargar documentos', 403)
        subidos = request.FILES.getlist('archivos')
        archivos = [{'nombre': f.name, 'archivo': f} for f in subidos] or [a for a in lista(d.get('archivos')) if isinstance(a, dict)]
        if not archivos:
            error('Selecciona al menos un archivo')
        if len(archivos) > MAX_ARCHIVOS_LOTE:
            error(f'Máximo {MAX_ARCHIVOS_LOTE} archivos por carga')
        carpeta = Carpeta.objects.filter(pk=d.get('carpeta_id'), departamento__empresa=empresa).first()
        if carpeta is None:
            error('Elige la carpeta de destino')
        tipo = str(d.get('tipo', '')).strip()
        if not tipo:
            error('Indica el tipo de documento')
        vence = fecha_o_nada(d.get('fecha_vencimiento'))
        servicio = servicio_permitido(request.user, d.get('servicio_id'), empresa)
        trabajadores = trabajadores_permitidos(request.user, d, empresa)
        guardados, rechazados = [], []
        for a in archivos:
            nombre = str(a.get('nombre', 'archivo'))
            try:
                archivo = a.get('archivo') or archivo_desde_data_url(nombre, a.get('contenido'))
                doc = guardar_archivo(request.user, carpeta, nombre.rsplit('.', 1)[0], tipo, archivo,
                                      trabajadores=trabajadores, servicio=servicio, fecha_vencimiento=vence,
                                      origen=Documento.Origen.CARGA)
                guardados.append(documento_json(doc, request.user))
            except (ValueError, ValidationError) as e:
                rechazados.append({'archivo': nombre, 'motivo': motivo_de(getattr(e, 'detail', str(e)))})
        if not guardados:
            error(f'Ningún archivo es válido: {rechazados[0]["motivo"]}')
        _auditar(request, 'CARGA_MASIVA', 'documento', '', f'{len(guardados)} guardados, {len(rechazados)} rechazados', empresa)
        _cambios(request, empresa)
        return Response({'recibidos': len(archivos), 'guardados': guardados, 'rechazados': rechazados})


class ObservacionesView(APIView):
    permission_classes = (IsAuthenticated,)

    def post(self, request, pk):
        if not puede(request.user, REVISOR, PREVENCIONISTA, GERENTE, SUPER_ADMIN):
            error('Tu rol no puede dejar observaciones', 403)
        documento = documentos_visibles(request.user).filter(pk=pk).first()
        if documento is None:
            raise NotFound('Documento no encontrado')
        texto = str(request.data.get('texto', '')).strip()
        if not texto:
            error('Escribe la observación')
        Observacion.objects.create(documento=documento, autor=request.user, rol=CODIGO_ROL[rol_actual(request.user)],
                                   texto=texto, actualizar_hasta=fecha_o_nada(request.data.get('actualizar_hasta')))
        _auditar(request, 'OBSERVAR', 'documento', documento.id, texto, documento.carpeta.departamento.empresa)
        return Response(documento_json(documentos_visibles(request.user).get(pk=pk), request.user), status=201)


class DescargaView(APIView):
    permission_classes = (IsAuthenticated,)

    def get(self, request, pk):
        documento = documentos_visibles(request.user).filter(pk=pk).first()
        if documento is None:
            raise NotFound('Documento no encontrado')
        registro = Registro.objects.filter(documento=documento).first()
        if registro is not None and puede(request.user, TRABAJADOR):
            error('Tu rol no puede descargar registros', 403)
        try:
            return entregar_documento(request, documento, documento.carpeta.departamento.empresa)
        except (NotFound, ArchivoAlterado):
            if registro is None:
                raise
            # El PDF archivado falta o no es el original: se genera de nuevo desde el registro.
            return pdf_de_registro(registro)


def respuesta_pdf(contenido, nombre):
    from django.http import HttpResponse
    resp = HttpResponse(contenido, content_type='application/pdf')
    resp['Content-Disposition'] = f'attachment; filename="{nombre}"'
    resp['Cache-Control'] = 'no-store'
    resp['X-Content-Type-Options'] = 'nosniff'
    return resp


def pdf_de_registro(registro):
    from .pdf_registro import generar_pdf, nombre_archivo
    return respuesta_pdf(generar_pdf(registro), nombre_archivo(registro))


class RegistroPdfView(APIView):
    """Respaldo descargable de un registro (fotos, firmas, trazabilidad y huella SHA-256)."""
    permission_classes = (IsAuthenticated,)

    def get(self, request, pk):
        if puede(request.user, TRABAJADOR):
            error('Tu rol no puede descargar registros', 403)
        registro = registros_visibles(request.user).filter(pk=pk).select_related(
            'formato', 'empresa', 'servicio', 'usuario', 'validado_por').first()
        if registro is None:
            raise NotFound('Registro no encontrado')
        _auditar(request, 'DESCARGAR_PDF', 'registro', registro.id, registro.formato.codigo, registro.empresa)
        return pdf_de_registro(registro)


# ---------------------------------------------------------------------------
# Formatos con versiones (RF_08)
# ---------------------------------------------------------------------------

CAMPOS_FICHA = ('codigo', 'codigo_ref', 'nombre', 'departamento', 'carpeta_id', 'ola', 'captura', 'frecuencia',
                'hora_limite', 'llena', 'firma', 'valida', 'evidencia')


def formato_json(f, con_respuestas=True):
    return {
        'id': f.id, 'codigo': f.codigo, 'codigo_ref': f.codigo_ref or None, 'nombre': f.nombre,
        'departamento': f.departamento, 'carpeta_id': f.carpeta_id, 'ola': f.ola, 'captura': f.captura,
        'frecuencia': f.frecuencia, 'hora_limite': f.hora_limite, 'llena': f.llena, 'firma': f.firma,
        'valida': f.valida, 'evidencia': f.evidencia, 'estado': f.estado,
        'versiones': [{'version': v.version, 'fecha': v.fecha.isoformat(), 'autor': v.autor,
                       'campos': v.campos if con_respuestas else sin_respuestas(v.campos)}
                      for v in f.versiones.all()],
    }


def aplicar_ficha(formato, datos):
    """Solo la ficha técnica: estado y versiones que lleguen se ignoran."""
    for campo in CAMPOS_FICHA:
        if campo in datos:
            setattr(formato, 'carpeta_id' if campo == 'carpeta_id' else campo, datos[campo])
    formato.codigo = str(formato.codigo).strip().upper()
    if not PATRON_CODIGO.match(formato.codigo):
        error('El código debe seguir el patrón SC-[ÁREA]-[TIPO]-[N°], por ejemplo SC-PRP-CHA-01')
    if not str(formato.nombre).strip():
        error('El formato necesita un nombre')
    if Formato.objects.filter(codigo=formato.codigo).exclude(pk=formato.pk).exists():
        error('Ya existe un formato con ese código')
    if not CarpetaBase.objects.filter(pk=formato.carpeta_id).exists():
        error('Elige la carpeta del formato')
    for campo in ('codigo_ref', 'llena', 'firma', 'valida', 'evidencia'):
        setattr(formato, campo, getattr(formato, campo) or '')
    if not isinstance(formato.captura, list):
        error('La forma de captura no es válida')
    try:
        # B-34: departamento, largos y tipos según el modelo.
        formato.full_clean(exclude=('captura', 'carpeta'))
    except DatosInvalidos as e:
        campo, mensajes = next(iter(e.message_dict.items()))
        error(f'{campo}: {mensajes[0]}')
    formato.save()
    return formato


def solo_editores(usuario):
    # H-05: los formatos son comunes a todas las empresas; solo Santi Consultores (super administrador) los modifica.
    if not puede(usuario, SUPER_ADMIN):
        error('Solo el super administrador modifica formatos', 403)


class FormatosView(APIView):
    permission_classes = (IsAuthenticated,)

    def get(self, request):
        # B-17: las respuestas correctas solo llegan a quien puede editar el formato.
        editor = puede(request.user, SUPER_ADMIN)
        return Response([formato_json(f, editor) for f in Formato.objects.prefetch_related('versiones')])

    def post(self, request):
        solo_editores(request.user)
        with transaction.atomic():
            formato = aplicar_ficha(Formato(estado=Formato.Estado.SIN_CONFIGURAR), request.data)
        return Response(formato_json(formato), status=201)


class FormatoDetalleView(APIView):
    permission_classes = (IsAuthenticated,)

    def patch(self, request, pk):
        solo_editores(request.user)
        formato = get_object_or_404(Formato, pk=pk)
        with transaction.atomic():
            aplicar_ficha(formato, request.data)
        return Response(formato_json(formato))


class VersionesView(APIView):
    permission_classes = (IsAuthenticated,)

    def post(self, request, pk):
        solo_editores(request.user)
        campos = request.data.get('campos')
        errores = errores_configuracion(campos)
        if errores:
            error('; '.join(errores))
        with transaction.atomic():
            formato = get_object_or_404(Formato.objects.select_for_update(), pk=pk)
            ultima = formato.versiones.order_by('-version').first()
            VersionFormato.objects.create(formato=formato, version=(ultima.version if ultima else 0) + 1,
                                          autor=str(request.data.get('autor') or nombre_de(request.user)), campos=campos)
            # Si estaba publicado, sigue publicado (la versión nueva rige desde ahora).
            if formato.estado == Formato.Estado.SIN_CONFIGURAR:
                formato.estado = Formato.Estado.BORRADOR
                formato.save(update_fields=['estado'])
        return Response(formato_json(formato), status=201)


class EstadoFormatoView(APIView):
    permission_classes = (IsAuthenticated,)

    def post(self, request, pk):
        solo_editores(request.user)
        formato = get_object_or_404(Formato, pk=pk)
        estado = request.data.get('estado')
        if estado not in Formato.Estado.values:
            error('Estado no válido')
        if estado == Formato.Estado.PUBLICADO and not formato.versiones.exists():
            error('Configura los campos antes de publicar')
        formato.estado = estado
        formato.save(update_fields=['estado'])
        return Response(formato_json(formato))


# ---------------------------------------------------------------------------
# Registros (RF_08, RF_10, RF_12)
# ---------------------------------------------------------------------------

def solo_lo_propio(r, usuario):
    """RF_02 CA3: en un registro grupal, el trabajador ve su fila y no las firmas ni datos de los demás."""
    version = r.formato.versiones.filter(version=r.version).first()
    mios = {str(i) for i in nomina_visible(usuario).values_list('id', flat=True)}
    valores = dict(r.valores)
    for campo in version.campos if version else []:
        columnas = [c['id'] for c in campo.get('columnas') or [] if c.get('tipo') == 'trabajador']
        filas = valores.get(campo.get('id'))
        if campo.get('tipo') == 'tabla' and columnas and isinstance(filas, list):
            valores[campo['id']] = [f for f in filas if isinstance(f, dict) and mios & {str(f.get(c)) for c in columnas}]
    return valores


def con_dia(registros):
    """Agrega el día al que corresponde cada registro: el de creación o, si es una corrección, el del original."""
    return registros.annotate(dia=Coalesce('fecha_jornada', TruncDate('creado')))


def cumplidos():
    """B-08: registros que dan una tarea por hecha. Un rechazado no cuenta hasta que se corrige."""
    return con_dia(Registro.objects.exclude(estado=Registro.Estado.RECHAZADO))


def registro_json(r, usuario=None, resumen=False):
    """`resumen`: para las listas, sin respuestas, firmas ni fotos (B-29)."""
    resultado = r.resultado or {}
    if usuario is not None and puede(usuario, TRABAJADOR):
        mios = set(nomina_visible(usuario).values_list('id', flat=True))
        resultado = {k: v for k, v in resultado.items() if v.get('trabajador_id') is None or v['trabajador_id'] in mios}
    correccion = r.correccion_id if hasattr(r, 'correccion_id') else \
        Registro.objects.filter(corrige=r).values_list('id', flat=True).first()
    datos = {} if resumen else {
        'valores': solo_lo_propio(r, usuario) if usuario is not None and puede(usuario, TRABAJADOR) else r.valores}
    return {**datos, 'id': r.id, 'formato_id': r.formato_id, 'codigo': r.al_firmar()['codigo'], 'formato': r.al_firmar()['formato'], 'version': r.version,
            'empresa_id': r.empresa_id, 'servicio_id': r.servicio_id, 'usuario_id': r.usuario_id,
            'automaticos': r.automaticos, 'estado': r.estado, 'motivo': r.motivo or None,
            'hash_sha256': r.hash_sha256 or None, 'resultado': resultado, 'id_cliente': r.id_cliente,
            'creado': r.creado.isoformat() if r.creado else None,
            'corrige': r.corrige_id, 'correccion': correccion,
            'fecha_jornada': r.fecha_jornada.isoformat() if r.fecha_jornada else None,
            'validado_por': r.validador_nombre or (nombre_de(r.validado_por) if r.validado_por else None),
            'capacitacion_id': r.capacitacion_id, 'tema': r.capacitacion.tema if r.capacitacion else None,
            'decision': r.resolucion.decision if hasattr(r, 'resolucion') else None}


def registros_de_faenas(usuario):
    """Registros de sus faenas. Sin faena: los propios y, para el prevencionista, todos (son avisos que debe revisar)."""
    sin_faena = Q(servicio=None) if puede(usuario, PREVENCIONISTA) else Q(servicio=None, usuario=usuario)
    return Registro.objects.filter(Q(servicio__in=servicios_visibles(usuario)) | sin_faena,
                                   empresa__in=empresas_visibles(usuario))


def registros_visibles(usuario):
    qs = Registro.objects.filter(empresa__in=empresas_visibles(usuario))
    if limitado_a_faenas(usuario):
        qs = registros_de_faenas(usuario)
    elif puede(usuario, TRABAJADOR):
        # Solo los registros en que participó: su documento está enlazado a su ficha de la nómina.
        qs = qs.filter(documento__in=Documento.trabajadores.through.objects.filter(
            trabajadornomina__in=nomina_visible(usuario)).values('documento'))
    return qs.select_related('formato', 'empresa', 'servicio', 'validado_por', 'capacitacion', 'resolucion').annotate(correccion_id=F('correccion__id'))


TAMANO_PAGINA, MAX_TAMANO_PAGINA = 20, 100


def entero(valor, minimo, maximo, omision):
    if valor in (None, ''):
        return omision
    if not str(valor).isdigit() or not minimo <= int(valor) <= maximo:
        error('Página no válida')
    return int(valor)


def registro_por_corregir(usuario, pk, formato):
    """B-08: registro rechazado que se vuelve a enviar corregido."""
    if not pk:
        return None
    original = registros_visibles(usuario).filter(pk=pk).first() if str(pk).isdigit() else None
    if original is None:
        raise NotFound('El registro que quieres corregir no existe')
    if original.usuario_id != usuario.pk and not puede(usuario, SUPER_ADMIN, GERENTE):
        error('Solo su autor o el administrador pueden corregir el registro', 403)
    if original.formato_id != formato.pk:
        error('La corrección debe usar el mismo formato')
    if original.estado != Registro.Estado.RECHAZADO:
        raise Conflicto('Solo se corrige un registro rechazado')
    if original.correccion_id:
        raise Conflicto('Este registro ya fue corregido')
    return original


CODIGO_NEGATIVA = 'SC-PRP-NEG-01'


def tarea_abierta(pk, formato, servicio):
    """Tarea programada desde la que se llenó el registro. Si ya no corresponde, el registro se acepta igual, sin ella."""
    return TareaProgramada.objects.filter(pk=pk, formato=formato, servicio=servicio).first() if servicio and str(pk or '').isdigit() else None


def capacitacion_elegida(pk, empresa, original):
    """RF_09: la capacitación que se rinde. Una corrección usa la misma del original, aunque ya se haya retirado."""
    if original is not None and original.capacitacion_id:
        return original.capacitacion
    elegida = Capacitacion.objects.filter(pk=pk, empresa=empresa).first() if str(pk or '').isdigit() else None
    if elegida is None:
        error('Elige la capacitación que se realizó')
    return elegida


def de_baja_en_registro(usados, fichas, fecha, hoy):
    """RF_13: quien está de baja no se agrega a registros posteriores. Los llenados sin conexión antes de la baja sí se aceptan."""
    try:
        dia = min(date.fromisoformat(str(fecha)), hoy)
    except ValueError:
        dia = hoy
    fuera = sorted(fichas[i].nombre for i in usados if fichas[i].fecha_baja and fichas[i].fecha_baja < dia)
    if fuera:
        error('De baja en la nómina: ' + ', '.join(fuera))


class RegistrosView(APIView):
    permission_classes = (IsAuthenticated,)

    def get(self, request):
        p = request.query_params
        qs = con_dia(registros_visibles(request.user)).defer('valores')
        if p.get('desde'):
            qs = qs.filter(dia__gte=fecha_o_nada(p['desde']))
        if 'pagina' not in p:
            return Response([registro_json(r, request.user, resumen=True) for r in qs])
        tamano = entero(p.get('tamano'), 1, MAX_TAMANO_PAGINA, TAMANO_PAGINA)
        pagina = entero(p['pagina'], 1, 10 ** 6, 1)
        total = qs.count()
        return Response({'total': total, 'pagina': pagina, 'paginas': max(1, -(-total // tamano)),
                         'resultados': [registro_json(r, request.user, resumen=True) for r in qs[(pagina - 1) * tamano:pagina * tamano]]})

    def post(self, request):
        d = request.data
        usuario = request.user
        if not puede(usuario, SUPER_ADMIN, GERENTE, SUPERVISOR, PREVENCIONISTA, TRABAJADOR):
            error('Tu rol no puede llenar formatos', 403)
        if d.get('usuario_id') and str(d['usuario_id']) != str(usuario.pk):
            # B-06: un registro pendiente en el dispositivo no puede quedar a nombre de quien abrió sesión después.
            raise Conflicto('Este registro lo llenó otra cuenta. Debe enviarlo su autor.')
        empresa = empresa_permitida(usuario, d.get('empresa_id'))
        id_cliente = str(d.get('id_cliente') or '').strip()[:40] or None
        if id_cliente:
            previo = Registro.objects.filter(id_cliente=id_cliente).first()
            if previo is not None:
                # RF_16: reenvío de la cola sin conexión; no se duplica.
                if previo.empresa_id != empresa.id:
                    error('Identificador de registro inválido')
                return Response(registro_json(previo), status=200)
        formato = get_object_or_404(Formato, pk=d.get('formato_id'))
        if puede(usuario, TRABAJADOR) and formato.codigo != CODIGO_NEGATIVA:
            error('Tu rol solo puede registrar una negativa a realizar una tarea', 403)
        if formato.estado != Formato.Estado.PUBLICADO:
            error('El formato no está publicado')
        version = formato.versiones.filter(version=d.get('version')).first()
        if version is None:
            error('Versión de formato inexistente')
        original = registro_por_corregir(usuario, d.get('corrige'), formato)
        if original is not None:
            empresa = original.empresa
        servicio = servicio_permitido(usuario, original.servicio_id if original and original.servicio_id else d.get('servicio_id'), empresa)
        if servicio is None:
            # H-03: si no llega la faena, se usa la asignada al usuario (si tiene una sola).
            propias = list(Servicio.objects.filter(empresa=empresa, asignaciones__usuario=usuario)[:2])
            servicio = propias[0] if len(propias) == 1 else None
            if servicio is None and limitado_a_faenas(usuario):
                if not propias:
                    error('No tienes faenas asignadas. Pide al administrador que te asigne una.', 403)
                error('Elige la faena del registro')
        valores = d.get('valores') if isinstance(d.get('valores'), dict) else {}
        capacitacion = capacitacion_elegida(d.get('capacitacion_id'), empresa, original) if pide_capacitacion(version.campos) else None
        campos = con_capacitacion(version.campos, capacitacion)
        # El backend vuelve a validar: no confía en la validación del navegador.
        errores = validar_registro(campos, valores)
        if errores:
            raise ValidationError({'detail': 'El registro tiene campos incompletos', 'errores': errores})
        # H-06: los trabajadores deben ser de la nómina de esta empresa.
        usados = {str(x) for x in ids_trabajador(version.campos, valores)}
        firmantes = {}
        automaticos = dict(d['automaticos']) if isinstance(d.get('automaticos'), dict) else {}
        ahora = timezone.localtime()
        momento, revisar = momento_de_creacion(automaticos, d.get('enviado'), ahora)
        dia = timezone.localdate(momento)
        if usados:
            # RF_02 CA4 (G-02): quien trabaja con faenas asignadas solo registra a su gente. Al corregir, también a quienes ya estaban.
            nomina = TrabajadorNomina.objects.filter(empresa=empresa)
            if limitado_a_faenas(usuario):
                nomina = nomina.filter(Q(servicio__in=servicios_visibles(usuario)) | Q(id__in=list(original.firmantes) if original else []))
            fichas = {str(t.id): t for t in nomina}
            if not usados <= set(fichas):
                error('Hay trabajadores que no pertenecen a la nómina de tus faenas' if limitado_a_faenas(usuario)
                      else 'Hay trabajadores que no pertenecen a la nómina de la empresa')
            firmantes = {i: {'nombre': fichas[i].nombre, 'rut': fichas[i].rut, 'cargo': fichas[i].cargo} for i in usados}
            if original is None:
                de_baja_en_registro(usados, fichas, dia if automaticos.get('hora') or automaticos.get('momento') else automaticos.get('fecha'), ahora.date())
        if puede(usuario, TRABAJADOR):
            propias = list(nomina_visible(usuario).filter(empresa=empresa))
            if not usados or not usados <= {str(t.id) for t in propias}:
                error('Solo puedes registrar tu propia negativa', 403)
            servicio = servicio or propias[0].servicio
        # Los datos automáticos los fija el servidor (trazabilidad RF_12).
        automaticos = {**anotar(automaticos, momento, revisar, ahora), 'usuario': nombre_de(usuario), 'version_formato': version.version}
        with transaction.atomic():
            carpeta = carpeta_de_empresa(empresa, formato.departamento, formato.carpeta.nombre)
            documento = Documento.objects.create(
                carpeta=carpeta, nombre=(f'{formato.codigo} · {formato.nombre}' + (f' · {capacitacion.tema}' if capacitacion else ''))[:180],
                tipo='Registro',
                fecha_documento=dia, fecha_carga=ahora, cargado_por=usuario, servicio=servicio,
                origen=Documento.Origen.FORMATO, obligatorio=True)
            # RF_08 CA4: queda en los documentos de todos los trabajadores que participaron.
            documento.trabajadores.set(TrabajadorNomina.objects.filter(empresa=empresa, id__in=usados))
            registro = Registro(formato=formato, version=version.version, empresa=empresa, servicio=servicio,
                                usuario=usuario, valores=valores, automaticos=automaticos, documento=documento,
                                id_cliente=id_cliente, resultado=resultados_prueba(campos, valores), huella_version=4, firmantes=firmantes,
                                capacitacion=capacitacion, fecha_jornada=dia if dia != ahora.date() else None)
            registro.contexto = registro.contexto_actual()
            registro.tarea = original.tarea if original else tarea_abierta(d.get('tarea_id'), formato, servicio)
            if original is not None:
                registro.corrige = original
                registro.fecha_jornada = original.fecha_jornada or timezone.localdate(original.creado)
                # El rechazado se conserva como antecedente; lo exigible pasa a ser la corrección.
                Documento.objects.filter(pk=original.documento_id).update(obligatorio=False)
            from .pdf_registro import archivar_pdf, huella
            try:
                with transaction.atomic():
                    registro.save()
            except IntegrityError:
                raise Conflicto('Este registro ya fue enviado')
            # La huella se calcula sobre lo que quedó guardado, incluida la fecha del servidor.
            registro.refresh_from_db(fields=['valores', 'automaticos', 'resultado', 'firmantes', 'contexto', 'creado'])
            registro.hash_sha256 = huella(registro)
            registro.save(update_fields=['hash_sha256'])
        archivar_pdf(registro)
        _auditar(request, 'CORREGIR' if original else 'ENVIAR', 'registro', registro.id,
                 f'{formato.codigo} · corrige el folio {original.id}' if original else formato.codigo, empresa)
        _cambios(request, empresa)
        if formato.codigo == CODIGO_NEGATIVA:
            from .avisos import avisar_negativa
            avisar_negativa(registro)
        return Response(registro_json(registro), status=201)


class ValidacionRegistroView(APIView):
    permission_classes = (IsAuthenticated,)

    def post(self, request, pk):
        if not puede(request.user, SUPER_ADMIN, GERENTE, PREVENCIONISTA):
            error('Tu rol no puede validar registros', 403)
        registro = registros_visibles(request.user).filter(pk=pk).first()
        if registro is None:
            raise NotFound('Registro no encontrado')
        estado = request.data.get('estado')
        motivo = str(request.data.get('motivo') or '').strip()
        if estado not in (Registro.Estado.APROBADO, Registro.Estado.RECHAZADO):
            error('Estado no válido')
        if estado == Registro.Estado.RECHAZADO and not motivo:
            error('Indica el motivo del rechazo')
        if registro.formato.codigo == CODIGO_NEGATIVA:
            error('Una negativa no se aprueba ni se rechaza: registra tu evaluación y la resolución')
        if registro.estado != Registro.Estado.ENVIADO:
            # H-09: un registro se valida una sola vez.
            raise Conflicto('El registro ya fue validado')
        registro.estado, registro.motivo = estado, motivo
        registro.validado_por, registro.fecha_validacion = request.user, timezone.now()
        registro.validador_nombre = nombre_de(request.user)
        from .pdf_registro import archivar_pdf, huella_validacion
        registro.hash_validacion = huella_validacion(registro)
        registro.save(update_fields=['estado', 'motivo', 'validado_por', 'validador_nombre', 'fecha_validacion', 'hash_validacion'])
        archivar_pdf(registro)
        _auditar(request, estado, 'registro', registro.id, motivo, registro.empresa)
        _cambios(request, registro.empresa)
        return Response(registro_json(registro))
