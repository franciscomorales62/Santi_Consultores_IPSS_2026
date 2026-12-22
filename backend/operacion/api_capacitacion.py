"""RF_09: capacitaciones creadas por el prevencionista y reinducciones pendientes."""
from django.db.models import F
from django.utils import timezone
from rest_framework.exceptions import NotFound
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from usuarios.permisos_empresa import GERENTE, PREVENCIONISTA, SUPER_ADMIN

from .api import empresa_permitida, empresas_visibles, error, nombre_de, nomina_visible, puede, solo_no_trabajador
from .models import Capacitacion, Registro
from .reglas import errores_configuracion, preguntas_sin_respuesta

CREADORES = (SUPER_ADMIN, GERENTE, PREVENCIONISTA)


def solo_creadores(usuario):
    if not puede(usuario, *CREADORES):
        error('Tu rol no puede crear capacitaciones', 403)


def capacitacion_json(c, con_respuestas=False):
    return {'id': c.id, 'empresa_id': c.empresa_id, 'tema': c.tema, 'contenido': c.contenido,
            'preguntas': c.preguntas if con_respuestas else preguntas_sin_respuesta(c.preguntas),
            'puntaje_minimo': c.puntaje_minimo, 'activa': c.activa, 'autor': nombre_de(c.autor) if c.autor else 'Santi Consultores',
            'creado': c.creado.isoformat()}


class CapacitacionesView(APIView):
    permission_classes = (IsAuthenticated,)

    def get(self, request):
        solo_no_trabajador(request.user)
        return Response([capacitacion_json(c) for c in Capacitacion.objects.filter(
            empresa__in=empresas_visibles(request.user)).select_related('autor')])

    def post(self, request):
        from .api_ea3 import auditar
        solo_creadores(request.user)
        d = request.data
        empresa = empresa_permitida(request.user, d.get('empresa_id'))
        tema, contenido = (str(d.get(k) or '').strip() for k in ('tema', 'contenido'))
        if not tema or not contenido:
            error('Indica el tema y el contenido de la capacitación')
        minimo = d.get('puntaje_minimo', 70)
        preguntas = d.get('preguntas')
        if not isinstance(preguntas, list):
            error('Agrega al menos una pregunta')
        errores = errores_configuracion([{'id': 'prueba', 'etiqueta': 'Prueba', 'tipo': 'prueba', 'preguntas': preguntas,
                                          'puntaje_minimo': minimo}])
        if errores:
            error('; '.join(errores))
        preguntas = [{'texto': str(q.get('texto') or '').strip(), 'opciones': [str(o).strip() for o in q['opciones']],
                      'correcta': q['correcta']} for q in preguntas]
        if any(not q['texto'] or not all(q['opciones']) for q in preguntas):
            error('Hay preguntas o alternativas sin texto')
        c = Capacitacion.objects.create(empresa=empresa, tema=tema[:180], contenido=contenido, preguntas=preguntas,
                                        puntaje_minimo=int(minimo), autor=request.user)
        auditar(request, 'CREAR', 'capacitacion', c.id, c.tema, empresa)
        return Response(capacitacion_json(c, True), status=201)


class CapacitacionDetalleView(APIView):
    """Solo para quien la crea y administra: aquí sí se ven las respuestas correctas."""
    permission_classes = (IsAuthenticated,)

    def _obtener(self, request, pk):
        solo_creadores(request.user)
        c = Capacitacion.objects.filter(pk=pk, empresa__in=empresas_visibles(request.user)).select_related('autor').first()
        if c is None:
            raise NotFound('Capacitación no encontrada')
        return c

    def get(self, request, pk):
        return Response(capacitacion_json(self._obtener(request, pk), True))

    def patch(self, request, pk):
        """Se retira o se vuelve a usar. El contenido no se edita: hay registros firmados que dependen de él."""
        from .api_ea3 import auditar
        c = self._obtener(request, pk)
        if not isinstance(request.data.get('activa'), bool):
            error('Indica si la capacitación queda activa')
        c.activa = request.data['activa']
        c.save(update_fields=['activa'])
        auditar(request, 'REACTIVAR' if c.activa else 'RETIRAR', 'capacitacion', c.id, c.tema, c.empresa)
        return Response(capacitacion_json(c, True))


def reinducciones_pendientes(usuario):
    """RF_09 CA3: trabajadores cuya última prueba de un tema está reprobada.

    Se calcula de los registros, así que se cierra sola al aprobar una prueba del mismo tema y vuelve a abrirse si
    ese registro se rechaza."""
    fichas = {t.id: t for t in nomina_visible(usuario).filter(fecha_baja=None)}
    ultimas = {}
    for r in Registro.objects.filter(empresa__in=empresas_visibles(usuario)).exclude(resultado={}).exclude(
            estado=Registro.Estado.RECHAZADO).order_by('creado', 'id').values(
            'id', 'empresa_id', 'resultado', 'creado', 'valores__tema', 'valores__trabajador', formato_nombre=F('formato__nombre'),
            tema=F('capacitacion__tema')):
        tema = str(r['tema'] or r['valores__tema'] or r['formato_nombre']).strip()
        for resultado in r['resultado'].values():
            quien = str(resultado.get('trabajador_id') or r['valores__trabajador'] or '')
            if quien.isdigit() and int(quien) in fichas:
                ultimas[r['empresa_id'], tema.lower(), int(quien)] = (tema, resultado, r)
    vigentes = {(c.empresa_id, c.tema.strip().lower()): c.id for c in Capacitacion.objects.filter(
        empresa__in=empresas_visibles(usuario), activa=True)}
    return [{'empresa_id': empresa, 'trabajador_id': quien, 'trabajador': fichas[quien].nombre,
             'servicio_id': fichas[quien].servicio_id, 'tema': tema, 'puntaje': resultado['puntaje'], 'registro_id': r['id'],
             'fecha': timezone.localdate(r['creado']).isoformat(), 'capacitacion_id': vigentes.get((empresa, clave))}
            for (empresa, clave, quien), (tema, resultado, r) in ultimas.items() if not resultado['aprobado']]


class ReinduccionesView(APIView):
    permission_classes = (IsAuthenticated,)

    def get(self, request):
        solo_no_trabajador(request.user)
        return Response(reinducciones_pendientes(request.user))
