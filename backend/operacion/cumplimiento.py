"""RF_07 y RF_11: único cálculo del cumplimiento documental.

El panel, los requisitos, las alertas, el historial y los correos salen de aquí, para que muestren siempre lo mismo.
Se exige: cada requisito vigente (una vez por empresa, o una vez por trabajador) y cada documento obligatorio que
no corresponda a un requisito. Un documento que cumple un requisito se cuenta una sola vez.
"""
import logging
from collections import defaultdict
from datetime import date, timedelta

from django.db import transaction
from django.db.models import Q

from usuarios.models import Documento, Empresa

from .models import CambioEstado, Registro, Requisito, Servicio, TrabajadorNomina

log = logging.getLogger(__name__)

CUMPLE = ('VIGENTE', 'POR_VENCER')
# De mejor a peor: con varios documentos del mismo tipo vale el mejor.
ORDEN = ('VIGENTE', 'POR_VENCER', 'POR_APROBAR', 'VENCIDO', 'RECHAZADO', 'FALTA')
DIAS_AVISO = 30
PROCESO = 'Proceso automático'
POR_EL_TIEMPO = {('VIGENTE', 'POR_VENCER'), ('VIGENTE', 'VENCIDO'), ('POR_VENCER', 'VENCIDO')}


def estado_y_vence(d, hoy, vigencia=None, dias_aviso=DIAS_AVISO):
    """Estado de un documento (diccionario de `leer_documentos`) y la fecha en que vence, si tiene."""
    vence = d['fecha_vencimiento'] or (d['fecha_documento'] + timedelta(days=vigencia) if vigencia else None)
    if d['origen'] == Documento.Origen.FORMATO:
        # RF_07 CA8: lo que requiere revisión no está vigente hasta que se aprueba.
        if d['registro__estado'] == Registro.Estado.RECHAZADO:
            return 'RECHAZADO', vence
        if d['registro__estado'] != Registro.Estado.APROBADO:
            return 'POR_APROBAR', vence
    elif not d['archivo'] and d['fecha_carga'] is None:
        return 'FALTA', vence
    if vence is None:
        return 'VIGENTE', None
    if vence < hoy:
        return 'VENCIDO', vence
    return ('POR_VENCER' if vence <= hoy + timedelta(days=dias_aviso) else 'VIGENTE'), vence


CAMPOS = ('id', 'nombre', 'tipo', 'trabajador', 'origen', 'archivo', 'fecha_carga', 'fecha_documento', 'fecha_vencimiento', 'obligatorio',
          'servicio_id', 'cargado_por_id', 'carpeta__nombre', 'carpeta__departamento__codigo',
          'carpeta__departamento__empresa_id', 'registro__estado')


def requisitos_de(empresas):
    return list(Requisito.objects.filter(Q(empresa__in=empresas) | Q(empresa=None), activo=True))


def vigencias(empresas, requisitos=None):
    """Vigencia en días de cada tipo de documento, por empresa (la menor, si dos requisitos difieren)."""
    r = {}
    for q in requisitos if requisitos is not None else requisitos_de(empresas):
        if q.vigencia_dias:
            for e in [q.empresa_id] if q.empresa_id else [e.pk for e in empresas]:
                clave = (e, q.tipo_documento.lower())
                r[clave] = min(q.vigencia_dias, r.get(clave, q.vigencia_dias))
    return r


def ficha(documento):
    """Los mismos datos que usa el cálculo, desde un documento ya cargado."""
    registro = getattr(documento, 'registro', None)
    return {'fecha_vencimiento': documento.fecha_vencimiento, 'fecha_documento': documento.fecha_documento,
            'origen': documento.origen, 'registro__estado': registro.estado if registro else None,
            'archivo': documento.archivo.name, 'fecha_carga': documento.fecha_carga}


def nombre_exigente(requisito):
    return requisito.mandante or 'Base legal'


def mismo(a, b):
    return a.strip().lower() == b.strip().lower()


class Calculo:
    """`usuario` limita los trabajadores y documentos a los que esa persona puede ver."""

    def __init__(self, empresas, usuario=None, hoy=None):
        from .api import A_CODIGO_PAUTA, documentos_visibles, limitado_a_faenas, nomina_visible
        self.hoy = hoy or date.today()
        self.empresas = list(empresas)
        self.requisitos = requisitos_de(self.empresas)
        self.vigencias = vigencias(self.empresas, self.requisitos)
        self.faenas = list(Servicio.objects.filter(empresa__in=self.empresas).exclude(fecha_termino__lt=self.hoy))
        self._codigo = A_CODIGO_PAUTA
        self.documentos = {d['id']: d for d in Documento.objects.filter(
            carpeta__departamento__empresa__in=self.empresas).order_by('id').values(*CAMPOS)}
        for d in self.documentos.values():
            d['trabajadores'] = set()
        for doc, trabajador in Documento.trabajadores.through.objects.filter(
                documento__carpeta__departamento__empresa__in=self.empresas).values_list('documento_id', 'trabajadornomina_id'):
            if doc in self.documentos:
                self.documentos[doc]['trabajadores'].add(trabajador)
        nomina = nomina_visible(usuario).filter(empresa__in=self.empresas) if usuario else \
            TrabajadorNomina.objects.filter(empresa__in=self.empresas)
        self.fichas = list(nomina)
        # RF_13: a quien está de baja no se le exige nada; sus documentos quedan como historial.
        self.trabajadores = [t for t in self.fichas if t.fecha_baja is None]
        self.bajas = set(TrabajadorNomina.objects.filter(empresa__in=self.empresas).exclude(fecha_baja=None).values_list('id', flat=True))
        self.visibles = set(documentos_visibles(usuario).order_by().values_list('id', flat=True)) \
            if usuario and limitado_a_faenas(usuario) else set(self.documentos)
        self.superados = set()
        self.items = []
        for empresa in self.empresas:
            self._empresa(empresa)

    def _empresa(self, empresa):
        faenas = {f.id: f for f in self.faenas if f.empresa_id == empresa.pk}
        nomina = {t.id: t for t in self.fichas if t.empresa_id == empresa.pk}
        por_tipo = defaultdict(list)
        docs = [d for d in self.documentos.values() if d['carpeta__departamento__empresa_id'] == empresa.pk]
        historicos = set()
        for d in docs:
            if d['trabajadores'] and d['trabajadores'] <= self.bajas and d['origen'] != Documento.Origen.FORMATO:
                historicos.add(d['id'])
            por_tipo[d['tipo'].strip().lower()].append(d)
        self.superados |= historicos  # tampoco se avisan como vencidos
        cubiertos = set()
        for r in self.requisitos:
            if r.empresa_id not in (None, empresa.pk):
                continue
            candidatos = por_tipo[r.tipo_documento.strip().lower()]
            sus_faenas = [f.id for f in faenas.values() if not r.mandante or mismo(f.mandante, r.mandante)]
            if r.alcance == Requisito.Alcance.EMPRESA:
                destinos = [(None, candidatos, sus_faenas)]
            else:
                destinos = [(t, [d for d in candidatos if t.id in d['trabajadores']], [t.servicio_id])
                            for t in nomina.values() if t.fecha_baja is None and t.servicio_id in sus_faenas]
            for trabajador, suyos, servicios in destinos:
                self.items.append(self._requisito(empresa, r, trabajador, suyos, servicios))
                if r.obligatorio:
                    cubiertos |= {d['id'] for d in suyos}
        for d in docs:
            if not d['obligatorio'] or d['id'] in historicos or d['id'] in cubiertos or d['id'] not in self.visibles:
                continue
            estado, vence = self.estado(d)
            servicios = [d['servicio_id']] if d['servicio_id'] else sorted(
                {nomina[t].servicio_id for t in d['trabajadores'] if t in nomina})
            self.items.append({
                'clave': f'D{d["id"]}', 'tipo': 'DOCUMENTO', 'requisito_id': None, 'empresa_id': empresa.pk,
                'departamento': self.departamento(d), 'carpeta': d['carpeta__nombre'], 'servicio_ids': servicios,
                'nombre': d['nombre'], 'tipo_documento': d['tipo'], 'exigido_por': None, 'obligatorio': True,
                'trabajador_id': None, # Sin ficha enlazada se muestra el nombre histórico, igual que en Documentos ("Por asignar").
                'trabajador': ', '.join(nomina[t].nombre for t in sorted(d['trabajadores']) if t in nomina)
                if d['trabajadores'] else d['trabajador'],
                'estado': estado, 'fecha_vencimiento': vence, 'documento_id': d['id']})

    def _requisito(self, empresa, r, trabajador, candidatos, servicios):
        estados = [(d, *estado_y_vence(d, self.hoy, r.vigencia_dias, r.dias_aviso)) for d in candidatos]
        mejor = max(estados, key=lambda x: (-ORDEN.index(x[1]), x[2] or date.max, x[0]['id']), default=None)
        if mejor and mejor[1] in CUMPLE:
            # Una versión anterior del mismo documento ya no se avisa como vencida.
            self.superados |= {d['id'] for d in candidatos if d is not mejor[0]}
        d, estado, vence = mejor or (None, 'FALTA', None)
        return {
            'clave': f'R{r.id}:T{trabajador.id}' if trabajador else f'R{r.id}:E{empresa.pk}', 'tipo': 'REQUISITO',
            'requisito_id': r.id, 'empresa_id': empresa.pk, 'departamento': self.departamento(d) if d else r.departamento,
            'carpeta': d['carpeta__nombre'] if d else None, 'servicio_ids': servicios, 'nombre': r.nombre,
            'tipo_documento': r.tipo_documento, 'exigido_por': nombre_exigente(r), 'obligatorio': r.obligatorio,
            'trabajador_id': trabajador.id if trabajador else None, 'trabajador': trabajador.nombre if trabajador else '',
            'estado': estado, 'fecha_vencimiento': vence, 'documento_id': d['id'] if d else None}

    def departamento(self, d):
        codigo = d['carpeta__departamento__codigo']
        return self._codigo.get(codigo, codigo)

    def estado(self, d):
        return estado_y_vence(d, self.hoy, self.vigencias.get((d['carpeta__departamento__empresa_id'], d['tipo'].strip().lower())))

    @property
    def exigidos(self):
        return [i for i in self.items if i['obligatorio']]


def porcentaje(cumplidos, total):
    """Hacia abajo: 100 % significa que no falta nada y el color corresponde al número que se muestra."""
    return 100 * cumplidos // total if total else 100


def semaforo(pct):
    return 'VERDE' if pct >= 90 else 'AMARILLO' if pct >= 70 else 'ROJO'


def fila(items):
    cuenta = defaultdict(int)
    for i in items:
        cuenta[i['estado']] += 1
    vigentes = sum(cuenta[e] for e in CUMPLE)
    pct = porcentaje(vigentes, len(items))
    return {'requeridos': len(items), 'vigentes': vigentes, 'por_vencer': cuenta['POR_VENCER'], 'vencidos': cuenta['VENCIDO'],
            'faltantes': cuenta['FALTA'] + cuenta['POR_APROBAR'] + cuenta['RECHAZADO'], 'porcentaje': pct, 'semaforo': semaforo(pct)}


def item_json(i):
    return {**i, 'fecha_vencimiento': i['fecha_vencimiento'].isoformat() if i['fecha_vencimiento'] else None}


# ---------------------------------------------------------------------------
# RF_07 CA9: historial de cambios de estado
# ---------------------------------------------------------------------------

def registrar_cambios(empresas, usuario=None, requisito_id=None, calculo=None):
    """Compara el estado actual con el último guardado y anota lo que cambió. No interrumpe la operación principal."""
    try:
        with transaction.atomic():
            empresas = list(empresas)
            # Dos solicitudes a la vez no deben anotar el mismo cambio dos veces.
            list(Empresa.objects.select_for_update(no_key=True).filter(pk__in=[e.pk for e in empresas]).order_by('pk'))
            calculo = calculo or Calculo(empresas)
            ultimos = {c['clave']: c for c in CambioEstado.objects.filter(empresa__in=empresas).order_by('clave', '-id')
                       .distinct('clave').values('clave', 'nuevo', 'documento_id')}
            nuevos = []
            for i in calculo.exigidos:
                previo = ultimos.get(i['clave'])
                if previo and previo['nuevo'] == i['estado'] and previo['documento_id'] == i['documento_id']:
                    continue
                mismo_documento = previo is not None and previo['documento_id'] == i['documento_id']
                por_tiempo = mismo_documento and (previo['nuevo'], i['estado']) in POR_EL_TIEMPO \
                    and i['requisito_id'] != requisito_id
                nuevos.append(CambioEstado(
                    empresa_id=i['empresa_id'], clave=i['clave'], requisito_id=i['requisito_id'], trabajador_id=i['trabajador_id'],
                    documento_id=i['documento_id'], anterior=previo['nuevo'] if previo else '', nuevo=i['estado'],
                    usuario=None if por_tiempo else usuario, responsable=responsable(None if por_tiempo else usuario)))
            CambioEstado.objects.bulk_create(nuevos)
            return len(nuevos)
    except Exception:  # pragma: no cover - el historial no debe romper la operación
        log.exception('No se pudo guardar el historial de estados')
        return 0


def responsable(usuario):
    return (usuario.get_full_name().strip() or usuario.username)[:180] if usuario else PROCESO
