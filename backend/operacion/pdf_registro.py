"""Respaldo en PDF de un registro de terreno (charla, inspección, etc.).

Pedido por la clienta en la reunión del 10-12-2026: ante un accidente, los respaldos se entregan a la
PDI, Sernageomin u otras autoridades, por lo que cada registro debe poder descargarse como documento
con sus datos, fotos, firmas, trazabilidad y una huella que permita comprobar que no fue alterado.
"""
import base64
import binascii
import hashlib
import io
import json
import logging
from datetime import datetime, timezone as zona

from django.core.files.base import ContentFile
from django.utils import timezone
from reportlab import rl_config
from reportlab.lib import colors
from reportlab.lib.pagesizes import LETTER
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import cm
from reportlab.platypus import Image, KeepTogether, Paragraph, SimpleDocTemplate, Spacer, TableStyle
from reportlab.platypus import Table as TablaBase

from .horario import creado_en, llego_despues
from .models import Registro, TrabajadorNomina, VersionFormato
from .reglas import con_capacitacion, corregir_prueba, leer_data_url

# Las fotos van en binario dentro del PDF: pasarlas a texto (ASCII85) tomaba dos tercios del tiempo de guardar un registro.
rl_config.useA85 = 0

logger = logging.getLogger(__name__)

AZUL = colors.HexColor('#0b76a8')
GRIS = colors.HexColor('#f1f4f6')
NOMBRE_ESTADO = {'ENVIADO': 'Enviado (pendiente de validación)', 'APROBADO': 'Aprobado', 'RECHAZADO': 'Rechazado'}

_base = getSampleStyleSheet()
class Table(TablaBase):
    """Una fila más alta que la página continúa en la siguiente. Sin esto, un texto muy largo impedía generar el PDF."""
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **{'splitInRow': 1, **kwargs})


TITULO = ParagraphStyle('titulo', parent=_base['Title'], fontSize=15, textColor=AZUL, spaceAfter=4)
SUB = ParagraphStyle('sub', parent=_base['Normal'], fontSize=9, textColor=colors.HexColor('#555555'))
H = ParagraphStyle('h', parent=_base['Heading3'], fontSize=11, textColor=AZUL, spaceBefore=10, spaceAfter=4)
N = ParagraphStyle('n', parent=_base['Normal'], fontSize=9.5, leading=12)
CHICO = ParagraphStyle('c', parent=N, fontSize=7.5, leading=9, textColor=colors.HexColor('#555555'))


def _txt(valor):
    from xml.sax.saxutils import escape
    if valor in (None, '', []):
        return '—'
    if isinstance(valor, list):
        valor = ', '.join(str(v) for v in valor)
    return escape(str(valor)).replace('\n', '<br/>')


def _imagen(data_url, ancho_max, alto_max):
    """Convierte una imagen en data URL a un flowable de ReportLab (o None si no es imagen)."""
    if not isinstance(data_url, str) or not data_url.startswith('data:image/'):
        return None
    try:
        from PIL import Image as PILImage
        crudo = base64.b64decode(data_url.split(',', 1)[1], validate=False)
        pil = PILImage.open(io.BytesIO(crudo))
        pil.load()
        if pil.mode not in ('RGB', 'L'):
            fondo = PILImage.new('RGB', pil.size, 'white')
            fondo.paste(pil, mask=pil.convert('RGBA').split()[3])
            pil = fondo
        salida = io.BytesIO()
        pil.save(salida, 'JPEG', quality=85)
        salida.seek(0)
        img = Image(salida)
    except Exception:  # imagen dañada o formato no soportado: se omite en el PDF
        return None
    escala = min(ancho_max / img.imageWidth, alto_max / img.imageHeight, 1)
    img.drawWidth, img.drawHeight = img.imageWidth * escala, img.imageHeight * escala
    return img


def _trabajador(valor, cache):
    if not valor:
        return '—'
    if valor not in cache:
        fijo = cache.get('__firmantes', {}).get(str(valor))
        if fijo:
            # RF_10 (F-01): quien firmó se muestra como estaba al firmar, aunque su ficha cambie después.
            cache[valor] = f'{fijo["nombre"]} · {fijo["rut"]} · {fijo["cargo"]}'
            return cache[valor]
        # H-06: solo la nómina de la empresa del registro.
        t = TrabajadorNomina.objects.filter(pk=valor, empresa_id=cache.get('__empresa')).first() if str(valor).isdigit() else None
        cache[valor] = f'{t.nombre} · {t.rut} · {t.cargo}' if t else str(valor)
    return cache[valor]


NOMBRE_DECISION = {'DETENIDA': 'Tarea detenida', 'MODIFICADA': 'Tarea modificada', 'REANUDADA': 'Tarea reanudada con medidas adicionales'}

RESPUESTA = {'SI': 'Sí', 'NO': 'No', 'NA': 'No aplica'}


def _nombre_adjunto(valor):
    archivo = leer_data_url(valor)
    if archivo is None:
        return f'{str(valor)[:80]} (sin contenido guardado)'
    return archivo[1] or 'documento escaneado (PDF)'


def _alternativa(pregunta, elegida):
    opciones = pregunta.get('opciones') or []
    return opciones[int(elegida)] if str(elegida).isdigit() and int(elegida) < len(opciones) else '—'


def _filas(pares):
    t = Table([[Paragraph(_txt(a), N), Paragraph(_txt(b), N)] for a, b in pares] or [['—', '']],
              colWidths=[13 * cm, 3.5 * cm])
    t.setStyle(TableStyle([('GRID', (0, 0), (-1, -1), 0.4, colors.HexColor('#c9d3da')), ('VALIGN', (0, 0), (-1, -1), 'TOP')]))
    return t


def _ficha(filas):
    t = Table([[Paragraph(f'<b>{a}</b>', N), Paragraph(_txt(b), N)] for a, b in filas], colWidths=[4.2 * cm, 12.3 * cm])
    t.setStyle(TableStyle([('BACKGROUND', (0, 0), (0, -1), GRIS), ('GRID', (0, 0), (-1, -1), 0.4, colors.HexColor('#c9d3da')),
                           ('VALIGN', (0, 0), (-1, -1), 'TOP')]))
    return t


def _resultado(columna, valor):
    r = corregir_prueba(columna, valor)
    return f'{r["puntaje"]} % ({r["correctas"]} de {r["total"]}) · {"Aprobada" if r["aprobado"] else "Reprobada"}'


def _respuestas_por_asistente(tabla, filas, cache):
    """RF_09: las respuestas no caben en la tabla de asistentes; van después, una ficha por persona."""
    columnas = tabla.get('columnas') or []
    persona = next((c for c in columnas if c.get('tipo') == 'trabajador'), None)
    bloques = []
    for col in (c for c in columnas if c.get('tipo') == 'prueba'):
        for i, fila in enumerate(filas or [], 1):
            quien = _trabajador((fila or {}).get(persona['id']), cache) if persona else f'Fila {i}'
            bloques += [Paragraph(f'{_txt(col.get("etiqueta"))}: {_txt(quien)}', H), _celda(col, (fila or {}).get(col['id']), cache)]
    return bloques


def _celda(campo, valor, cache):
    tipo = campo.get('tipo')
    if tipo == 'firma':
        return _imagen(valor, 5 * cm, 1.8 * cm) or Paragraph('Sin firma', CHICO)
    if tipo == 'trabajador':
        return Paragraph(_txt(_trabajador(valor, cache)), N)
    if tipo in ('foto', 'escaneo', 'adjunto'):
        imagenes = [i for i in (_imagen(v, 7.5 * cm, 6 * cm) for v in (valor or [])) if i]
        otros = [v for v in (valor or []) if not (isinstance(v, str) and v.startswith('data:image/'))]
        partes = [[i] for i in imagenes] + [[Paragraph(f'Adjunto: {_txt(_nombre_adjunto(o))}', CHICO)] for o in otros]
        return Table(partes or [[Paragraph('—', N)]], hAlign='LEFT')
    if tipo == 'sna' and isinstance(valor, dict):
        # En el orden del formato; los críticos se marcan con asterisco.
        criticos = campo.get('criticos') or []
        return _filas([(f'{i}. {item}{" *" if item in criticos else ""}', RESPUESTA.get(valor.get(item), '—'))
                       for i, item in enumerate(campo.get('items') or list(valor), 1)])
    if tipo == 'prueba' and isinstance(valor, dict):
        return _filas([(f'{i + 1}. {q.get("texto", "")}', _alternativa(q, valor.get(str(i))))
                       for i, q in enumerate(campo.get('preguntas') or [])])
    if tipo in ('si_no', 'sna'):
        return Paragraph(RESPUESTA.get(str(valor).upper(), _txt(valor)), N)
    if isinstance(valor, bool):
        return Paragraph('Sí' if valor else 'No', N)
    return Paragraph(_txt(valor), N)


def _sha256(contenido):
    return hashlib.sha256(json.dumps(contenido, sort_keys=True, ensure_ascii=False, default=str).encode()).hexdigest()


def _iso(fecha):
    return fecha.astimezone(zona.utc).isoformat() if fecha else None


def huella(registro):
    contenido = {'valores': registro.valores, 'automaticos': registro.automaticos}
    if registro.huella_version >= 2:
        # B-26: también quién, dónde, cuándo y con qué versión del formato.
        contenido.update({
            'formato': registro.formato_id, 'version': registro.version, 'empresa': registro.empresa_id,
            'servicio': registro.servicio_id, 'usuario': registro.usuario_id, 'creado': _iso(registro.creado),
            'fecha_jornada': str(registro.fecha_jornada or ''), 'corrige': registro.corrige_id,
            'id_cliente': registro.id_cliente, 'resultado': registro.resultado})
        if registro.huella_version >= 3:
            contenido['firmantes'] = registro.firmantes
        if registro.huella_version >= 4:
            contenido['contexto'] = registro.contexto
        if registro.capacitacion_id:
            c = registro.capacitacion
            contenido['capacitacion'] = {'id': c.pk, 'tema': c.tema, 'contenido': c.contenido, 'preguntas': c.preguntas,
                                         'puntaje_minimo': c.puntaje_minimo}
    return _sha256(contenido)


def huella_validacion(registro):
    contenido = {'registro': registro.hash_sha256, 'id': registro.pk, 'estado': registro.estado, 'motivo': registro.motivo,
                 'validado_por': registro.validado_por_id, 'fecha': _iso(registro.fecha_validacion)}
    if registro.huella_version >= 3:
        contenido['validador_nombre'] = registro.validador_nombre
    if hasattr(registro, 'resolucion'):
        # RF_15: la decisión, su evaluación y la firma también quedan cubiertas.
        r = registro.resolucion
        contenido['resolucion'] = {'decision': r.decision, 'evaluacion': r.evaluacion, 'medidas': r.medidas, 'firma': r.firma,
                                   'usuario': r.usuario_id, 'fecha': _iso(r.fecha)}
    return _sha256(contenido)


def verificar(registro):
    """RNF_03: compara las huellas guardadas con el contenido actual. None: el registro es anterior a la huella."""
    if not registro.hash_sha256:
        return None
    if registro.hash_sha256 != huella(registro):
        return False
    if registro.hash_validacion:
        return registro.hash_validacion == huella_validacion(registro)
    return registro.estado == Registro.Estado.ENVIADO or registro.huella_version < 2


TEXTO_INTEGRIDAD = {
    True: 'ÍNTEGRO (coincide con el contenido actual)',
    False: 'NO ÍNTEGRO: el contenido cambió después de su creación',
    None: 'SIN HUELLA: el registro es anterior a esta comprobación',
}


def archivar_pdf(registro):
    """B-12: deja el PDF en la carpeta del formato. Si falla, el registro no se pierde: se genera al descargarlo."""
    documento = registro.documento
    if documento is None:
        return
    try:
        contenido = generar_pdf(registro)
        anterior = documento.archivo.name
        documento.nombre_original, documento.tipo_mime = nombre_archivo(registro), 'application/pdf'
        documento.tamano_bytes, documento.hash_sha256 = len(contenido), hashlib.sha256(contenido).hexdigest()
        documento.archivo.save(documento.nombre_original, ContentFile(contenido), save=False)
        documento.save(update_fields=['archivo', 'nombre_original', 'tipo_mime', 'tamano_bytes', 'hash_sha256'])
        if anterior:
            documento.archivo.storage.delete(anterior)
    except Exception:
        logger.exception('RF_08: no se pudo archivar el PDF del registro %s', registro.pk)


def _construir(bloques, pie_de_pagina, titulo):
    buf = io.BytesIO()

    def pie(canvas, doc):
        canvas.saveState()
        canvas.setFont('Helvetica', 7.5)
        canvas.setFillColor(colors.HexColor('#777777'))
        canvas.drawString(2 * cm, 1.2 * cm, f'SantiApp · Santi Consultores · {pie_de_pagina}')
        canvas.drawRightString(LETTER[0] - 2 * cm, 1.2 * cm, f'Página {doc.page}')
        canvas.restoreState()

    doc = SimpleDocTemplate(buf, pagesize=LETTER, leftMargin=2 * cm, rightMargin=2 * cm, topMargin=1.8 * cm,
                            bottomMargin=2 * cm, title=titulo, author='SantiApp')
    doc.build(bloques, onFirstPage=pie, onLaterPages=pie)
    return buf.getvalue()


def _lista(encabezados, filas, anchos):
    t = Table([[Paragraph(f'<b>{e}</b>', N) for e in encabezados]] + [[Paragraph(_txt(c), N) for c in f] for f in filas],
              colWidths=[a * cm for a in anchos], repeatRows=1)
    t.setStyle(TableStyle([('BACKGROUND', (0, 0), (-1, 0), GRIS), ('GRID', (0, 0), (-1, -1), 0.4, colors.HexColor('#c9d3da')),
                           ('VALIGN', (0, 0), (-1, -1), 'TOP')]))
    return t


def generar_pdf_cierre(cierre, registros):
    """RF_14 CA3: resumen de la jornada para el mandante, con los registros del día y los pendientes justificados."""
    s = cierre.servicio
    completo = cierre.estado == 'COMPLETO'
    h = [Paragraph('Cierre diario de faena', TITULO),
         Paragraph(f'{_txt(s.nombre)} · {cierre.fecha:%d-%m-%Y} · cierre N.º {cierre.id:06d}', SUB), Spacer(1, 8),
         _ficha([['Empresa', f'{s.empresa.razon_social} (RUT {s.empresa.rut})'], ['Mandante', s.mandante], ['Lugar', s.lugar],
                 ['Resultado', 'Completo' if completo else 'Con observaciones'], ['Observaciones', cierre.observaciones],
                 ['Cerrado por', f'{cierre.usuario.get_full_name().strip() or cierre.usuario.username} el '
                                 f'{timezone.localtime(cierre.creado):%d-%m-%Y %H:%M}']]),
         Paragraph(f'Registros de la jornada ({len(registros)})', H)]
    h.append(_lista(['Folio', 'Documento', 'Hora', 'Registrado por', 'Estado'],
                    [[f'{r.id:06d}', '{codigo} · {formato}'.format(**r.al_firmar()), creado_en(r).strftime('%H:%M'),
                      r.automaticos.get('usuario'), NOMBRE_ESTADO.get(r.estado, r.estado)] for r in registros],
                    [1.8, 6.2, 1.5, 3.5, 3.5]) if registros else Paragraph('No hay registros en esta jornada.', N))
    h.append(Paragraph(f'Pendientes al cerrar ({len(cierre.pendientes)})', H))
    h.append(_lista(['Hora', 'Documento'], [[p['hora'], f'{p["codigo"]} · {p["formato"]}'] for p in cierre.pendientes], [2, 14.5])
             if cierre.pendientes else Paragraph('Sin pendientes.', N))
    h += [Spacer(1, 14), Paragraph('Documento generado por SantiApp el ' + timezone.localtime().strftime('%d-%m-%Y %H:%M')
                                   + '. El estado de cada registro es el vigente en ese momento.', CHICO)]
    return _construir(h, f'cierre {cierre.id:06d}', f'Cierre {s.nombre} {cierre.fecha}')


def generar_pdf(registro):
    """Devuelve los bytes del PDF de respaldo del registro."""
    version = VersionFormato.objects.filter(formato=registro.formato, version=registro.version).first()
    campos = con_capacitacion(version.campos, registro.capacitacion) if version else []
    datos = registro.al_firmar()
    cache = {'__empresa': registro.empresa_id, '__firmantes': registro.firmantes}
    local = timezone.localtime(registro.creado)

    h = []
    h.append(Paragraph(f'{_txt(datos["formato"])}', TITULO))
    h.append(Paragraph(f'Código {_txt(datos["codigo"])} · versión {registro.version} · folio N.º {registro.id:06d}', SUB))
    h.append(Spacer(1, 8))

    def nombre(u):
        return (u.get_full_name().strip() or u.username) if u else '—'

    ficha = [
        ['Empresa', f'{datos["empresa"]} (RUT {datos["rut"]})'],
        ['Servicio / faena', f'{datos["faena"]} · mandante {datos["mandante"] or "—"}' if datos['faena'] else '—'],
        ['Fecha y hora (servidor)', local.strftime('%d-%m-%Y %H:%M:%S')],
        *([['Llenado en el dispositivo', f'{creado_en(registro):%d-%m-%Y %H:%M}']] if llego_despues(registro) else []),
        *([['Hora por revisar', f'El dispositivo marcaba {registro.automaticos.get("hora_dispositivo") or "—"}']]
          if registro.automaticos.get('revisar_hora') else []),
        ['Registrado por', (registro.automaticos or {}).get('usuario') or nombre(registro.usuario)],
        ['Estado', NOMBRE_ESTADO.get(registro.estado, registro.estado)],
    ]
    if registro.capacitacion:
        ficha.append(['Capacitación', registro.capacitacion.tema])
        ficha.append(['Contenido', registro.capacitacion.contenido])
    if registro.validado_por_id:
        fv = timezone.localtime(registro.fecha_validacion).strftime('%d-%m-%Y %H:%M') if registro.fecha_validacion else '—'
        ficha.append(['Validado por', f'{registro.validador_nombre or nombre(registro.validado_por)} el {fv}'])
    if registro.corrige_id:
        ficha.append(['Corrige al registro', f'Folio N.º {registro.corrige_id:06d}, del {registro.fecha_jornada:%d-%m-%Y}'])
    if registro.motivo:
        ficha.append(['Motivo del rechazo', registro.motivo])
    h.append(_ficha(ficha))

    valores = registro.valores or {}
    for campo in campos:
        cid, tipo, etiqueta = campo.get('id'), campo.get('tipo'), campo.get('etiqueta', campo.get('id'))
        if tipo in ('titulo', 'seccion'):
            h.append(Paragraph(_txt(etiqueta), H))
            continue
        valor = valores.get(cid)
        bloque = [Paragraph(_txt(etiqueta), H)]
        if tipo == 'tabla':
            cols = campo.get('columnas') or []
            filas = [[Paragraph(f'<b>{_txt(c.get("etiqueta"))}</b>', N) for c in cols]]
            for fila in (valor or []):
                filas.append([Paragraph(_resultado(c, (fila or {}).get(c.get('id'))), N) if c.get('tipo') == 'prueba'
                              else _celda(c, (fila or {}).get(c.get('id')), cache) for c in cols])
            if len(filas) == 1:
                filas.append([Paragraph('—', N)] * len(cols))
            tt = Table(filas, colWidths=[16.5 * cm / max(len(cols), 1)] * len(cols), repeatRows=1)
            tt.setStyle(TableStyle([('BACKGROUND', (0, 0), (-1, 0), GRIS), ('GRID', (0, 0), (-1, -1), 0.4, colors.HexColor('#c9d3da')),
                                    ('VALIGN', (0, 0), (-1, -1), 'MIDDLE')]))
            bloque.append(tt)
        else:
            bloque.append(_celda(campo, valor, cache))
        obs, fotos = valores.get(f'{cid}__obs'), valores.get(f'{cid}__fotos')
        if obs:
            bloque.append(Paragraph(f'<i>Observación:</i> {_txt(obs)}', N))
        if fotos:
            bloque.append(_celda({'tipo': 'foto'}, fotos, cache))
        h.append(KeepTogether(bloque))
        if tipo == 'tabla':
            h.extend(_respuestas_por_asistente(campo, valor, cache))

    if hasattr(registro, 'resolucion'):
        r = registro.resolucion
        h.append(KeepTogether([
            Paragraph('Resolución del prevencionista', H),
            _ficha([['Decisión', NOMBRE_DECISION[r.decision]], ['Evaluación', r.evaluacion], ['Medidas', r.medidas or '—'],
                    ['Resuelta por', f'{registro.validador_nombre or nombre(r.usuario)} el {timezone.localtime(r.fecha):%d-%m-%Y %H:%M}']]),
            Paragraph('Firma', N), _imagen(r.firma, 5 * cm, 1.8 * cm) or Paragraph('Sin firma', CHICO)]))

    h.append(Spacer(1, 14))
    h.append(Paragraph(
        f'Huella SHA-256 guardada al crear el registro: {registro.hash_sha256 or "no disponible"}<br/>'
        f'Verificación de integridad: {TEXTO_INTEGRIDAD[verificar(registro)]}<br/>Documento generado por SantiApp el '
        f'{timezone.localtime().strftime("%d-%m-%Y %H:%M")}. La huella permite verificar que los datos no fueron '
        'modificados después del registro; las acciones sobre este registro constan en la bitácora de auditoría.', CHICO))

    return _construir(h, f'{datos["codigo"]} · folio {registro.id:06d}', f'{datos["codigo"]} folio {registro.id}')


def nombre_archivo(registro):
    fecha = creado_en(registro).strftime('%Y%m%d')
    return f'{registro.al_firmar()["codigo"]}_{fecha}_folio{registro.id:06d}.pdf'


__all__ = ['generar_pdf', 'generar_pdf_cierre', 'archivar_pdf', 'huella_validacion', 'nombre_archivo', 'huella', 'verificar', 'datetime']
