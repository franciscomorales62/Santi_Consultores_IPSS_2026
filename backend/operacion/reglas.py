"""Reglas de la pauta portadas desde el frontend (src/utils/constructor.ts y validacion.ts).

El servidor vuelve a validar todo: no confía en la validación del navegador.
"""
import base64
import binascii
import io
import re
from urllib.parse import unquote

from django.core.files.uploadedfile import SimpleUploadedFile
from PIL import Image, ImageChops, UnidentifiedImageError
from rest_framework.exceptions import ValidationError

from usuarios.almacenamiento_documental import procesar_archivo

PATRON_CODIGO = re.compile(r'^SC-(PRP|RRHH|OPE|ADM)-[A-Z]{3}-\d{2}$')


def errores_configuracion(campos):
    errores = []
    if not isinstance(campos, list) or not campos:
        return ['Agrega al menos un campo']
    ids = set()
    for c in campos:
        if not isinstance(c, dict):
            errores.append('Campo con formato inválido')
            continue
        etiqueta = str(c.get('etiqueta', '')).strip()
        nombre = etiqueta or '(sin nombre)'
        tipo = c.get('tipo')
        if not etiqueta:
            errores.append('Hay un campo sin etiqueta')
        if c.get('id') in ids:
            errores.append(f'El identificador "{c.get("id")}" está repetido')
        ids.add(c.get('id'))
        if tipo in ('lista', 'checklist') and not any(str(o).strip() for o in c.get('opciones') or []):
            errores.append(f'"{nombre}" necesita opciones')
        if tipo == 'sna' and not any(str(o).strip() for o in c.get('items') or []):
            errores.append(f'"{nombre}" necesita al menos un ítem')
        if tipo == 'tabla' and not c.get('columnas'):
            errores.append(f'"{nombre}" necesita columnas')
        if tipo == 'prueba':
            preguntas = c.get('preguntas') or []
            if c.get('de_capacitacion'):
                continue  # las preguntas llegan de la capacitación elegida
            if not preguntas:
                errores.append(f'"{nombre}" necesita al menos una pregunta')
            for i, q in enumerate(preguntas, 1):
                ops = [o for o in (q.get('opciones') or []) if str(o).strip()] if isinstance(q, dict) else []
                if len(ops) < 2:
                    errores.append(f'"{nombre}": la pregunta {i} necesita al menos dos alternativas')
                elif not isinstance(q.get('correcta'), int) or not 0 <= q['correcta'] < len(q.get('opciones')):
                    errores.append(f'"{nombre}": la pregunta {i} necesita la alternativa correcta')
            minimo = c.get('puntaje_minimo', 70)
            if not isinstance(minimo, (int, float)) or not 0 < minimo <= 100:
                errores.append(f'"{nombre}": el puntaje mínimo debe estar entre 1 y 100')
        if tipo == 'numero' and c.get('min') is not None and c.get('max') is not None and c['min'] > c['max']:
            errores.append(f'"{nombre}": el mínimo es mayor que el máximo')
    return errores


def esta_vacio(campo, valor):
    if valor is None or valor == '':
        return True
    if isinstance(valor, list):
        return len(valor) == 0
    if campo.get('tipo') == 'sna' and isinstance(valor, dict):
        return any(not valor.get(i) for i in campo.get('items') or [])
    return False


MAX_FIRMA_BYTES = 200 * 1024
# El lienzo de firma mide 520 x 160 en el computador y hasta 520 x 400 en el celular; se deja margen (B-11).
MAX_FIRMA_ANCHO, MAX_FIRMA_ALTO = 1200, 600
# Mismos valores que frontend/src/components/campos/FirmaPad.tsx (B-10).
MIN_PIXELES_TINTA = 30
MAX_FOTO_PIXELES = 50_000_000
MAX_ADJUNTOS_BYTES = 10 * 1024 * 1024
ERRORES_IMAGEN = (UnidentifiedImageError, OSError, ValueError, SyntaxError, Image.DecompressionBombError)


def leer_data_url(valor):
    """(tipo, nombre, contenido) de un archivo enviado como data URL, o None si no lo es."""
    if not isinstance(valor, str) or not valor.startswith('data:') or ',' not in valor:
        return None
    cabecera, datos = valor[5:].split(',', 1)
    tipo, *parametros = cabecera.split(';')
    if not parametros or parametros[-1] != 'base64':
        return None
    try:
        contenido = base64.b64decode(datos, validate=True)
    except (binascii.Error, ValueError):
        return None
    nombre = next((unquote(p[5:]) for p in parametros if p.startswith('name=')), '')
    return tipo, nombre, contenido


def error_fotos(valor, admite_pdf=False):
    """B-32: cada evidencia debe ser una imagen real (o un PDF, si es un escaneo)."""
    if not isinstance(valor, list):
        return 'Las fotos no son válidas'
    for i, v in enumerate(valor, 1):
        archivo = leer_data_url(v)
        if archivo is None:
            return f'El archivo {i} no es válido: vuelve a agregarlo'
        tipo, _, contenido = archivo
        if admite_pdf and tipo == 'application/pdf' and contenido.startswith(b'%PDF'):
            continue
        try:
            with Image.open(io.BytesIO(contenido), formats=('JPEG', 'PNG', 'WEBP')) as img:
                ancho, alto = img.size
                img.verify()
        except ERRORES_IMAGEN:
            return f'La foto {i} no es una imagen válida (JPG o PNG)'
        if ancho * alto > MAX_FOTO_PIXELES:
            return f'La foto {i} es demasiado grande'
    return None


def error_adjuntos(valor):
    """B-31: el adjunto llega con su contenido, no solo con el nombre."""
    if not isinstance(valor, list):
        return 'Los adjuntos no son válidos'
    total = 0
    for i, v in enumerate(valor, 1):
        archivo = leer_data_url(v)
        if archivo is None or not archivo[1]:
            return f'El adjunto {i} no tiene contenido: vuelve a agregarlo'
        tipo, nombre, contenido = archivo
        total += len(contenido)
        if total > MAX_ADJUNTOS_BYTES:
            return 'Los adjuntos superan el máximo de 10 MB en total'
        try:
            procesar_archivo(SimpleUploadedFile(nombre, contenido, content_type=tipo))
        except ValidationError:
            return f'El adjunto "{nombre}" no es válido. Se aceptan PDF, JPG, PNG, DOCX y XLSX'
    return None


def error_firma(valor):
    """RF_10 (firma dibujada en canvas): debe ser un PNG válido, liviano y con trazo (H-01)."""
    if not isinstance(valor, str) or not valor.startswith('data:image/png;base64,'):
        return 'La firma debe ser una imagen PNG'
    try:
        datos = base64.b64decode(valor.split(',', 1)[1], validate=True)
    except (binascii.Error, ValueError):
        return 'La firma no es una imagen válida'
    if len(datos) > MAX_FIRMA_BYTES:
        return 'La firma es demasiado grande'
    try:
        # Abrir solo lee la cabecera: el tamaño se revisa antes de descomprimir la imagen.
        img = Image.open(io.BytesIO(datos), formats=('PNG',))
        if img.width > MAX_FIRMA_ANCHO or img.height > MAX_FIRMA_ALTO:
            return 'La firma es demasiado grande'
        img.load()
    except ERRORES_IMAGEN:
        return 'La firma no es una imagen válida'
    rgba = img.convert('RGBA')
    visible = rgba.getchannel('A').point(lambda a: 255 if a > 40 else 0)
    oscuro = rgba.convert('L').point(lambda g: 255 if g < 200 else 0)
    # Tinta = píxel visible y oscuro (el lienzo vacío es transparente o blanco).
    if ImageChops.multiply(visible, oscuro).histogram()[255] < MIN_PIXELES_TINTA:
        return 'La firma está vacía: dibuja tu firma'
    return None


def corregir_prueba(campo, valor):
    """RF_09: puntaje (0-100) de una prueba de selección múltiple, calculado en el servidor."""
    preguntas = campo.get('preguntas') or []
    respuestas = valor if isinstance(valor, dict) else {}
    buenas = sum(1 for i, q in enumerate(preguntas) if str(respuestas.get(str(i))) == str(q.get('correcta')))
    puntaje = round(100 * buenas / len(preguntas)) if preguntas else 0
    return {'puntaje': puntaje, 'correctas': buenas, 'total': len(preguntas),
            'aprobado': puntaje >= (campo.get('puntaje_minimo') or 70)}


def _validar_simple(campo, valor):
    tipo = campo.get('tipo')
    if campo.get('obligatorio') and esta_vacio(campo, valor):
        return 'Responde todos los ítems' if tipo == 'sna' else 'Falta la firma' if tipo == 'firma' else 'Campo obligatorio'
    if tipo == 'firma' and not esta_vacio(campo, valor):
        return error_firma(valor)
    if tipo == 'lista' and not esta_vacio(campo, valor) and valor not in (campo.get('opciones') or []):
        return 'Elige una opción de la lista'
    if tipo == 'checklist' and not esta_vacio(campo, valor):
        if not isinstance(valor, list) or any(v not in (campo.get('opciones') or []) for v in valor):
            return 'Elige opciones de la lista'
    if tipo == 'sna' and valor not in (None, '', {}):
        items = campo.get('items') or []
        if not isinstance(valor, dict) or any(i not in items or r not in RESPUESTAS_SNA for i, r in valor.items()):
            return 'Responde Sí, No o N.A. en cada ítem'
    if tipo == 'adjunto' and not esta_vacio(campo, valor):
        return error_adjuntos(valor)
    if tipo == 'prueba' and not esta_vacio(campo, valor):
        respuestas = valor if isinstance(valor, dict) else {}
        if len([k for k in respuestas if respuestas[k] not in (None, '')]) < len(campo.get('preguntas') or []):
            return 'Responde todas las preguntas'
    if tipo == 'numero' and valor not in (None, ''):
        try:
            n = float(valor)
        except (TypeError, ValueError):
            return 'Debe ser un número'
        if campo.get('min') is not None and n < campo['min']:
            return f'Mínimo {campo["min"]}'
        if campo.get('max') is not None and n > campo['max']:
            return f'Máximo {campo["max"]}'
    if tipo in ('foto', 'escaneo') and not esta_vacio(campo, valor):
        if len(valor if isinstance(valor, list) else []) < (campo.get('min_fotos') or 0):
            return f'Se requieren al menos {campo["min_fotos"]} ' + ('documentos' if tipo == 'escaneo' else 'fotos')
        return error_fotos(valor, admite_pdf=tipo == 'escaneo')
    return None


RESPUESTAS_SNA = ('SI', 'NO', 'NA')


def error_asistencia(columnas, columna, fila):
    """B-09: en una lista de asistencia, quien está "Presente" firma y un "Ausente" no.

    Rige para cualquier tabla con una lista que ofrezca "Presente", también en las versiones ya publicadas."""
    if columna.get('tipo') != 'firma':
        return None
    lista = next((c for c in columnas if c.get('tipo') == 'lista' and 'Presente' in (c.get('opciones') or [])), None)
    estado = fila.get(lista['id']) if lista else None
    firmada = not esta_vacio(columna, fila.get(columna.get('id')))
    if estado == 'Presente' and not firmada:
        return 'Falta la firma'
    if estado == 'Ausente' and firmada:
        return 'Un ausente no firma: borra la firma o cambia la asistencia'
    return None


def items_en_no(valor):
    if not isinstance(valor, dict):
        return []
    return [i for i, r in valor.items() if r == 'NO']


def validar_registro(campos, valores):
    """Un error por id de campo (o <tabla>.<fila>.<columna>). Vacío = registro válido."""
    errores = {}
    valores = valores if isinstance(valores, dict) else {}
    for campo in campos:
        cid = campo.get('id')
        valor = valores.get(cid)
        if campo.get('tipo') == 'tabla':
            filas = valor if isinstance(valor, list) else []
            minimo = campo.get('min_filas', 1 if campo.get('obligatorio') else 0) or 0
            if len(filas) < minimo:
                errores[cid] = 'Agrega al menos una fila' if minimo == 1 else f'Agrega al menos {minimo} filas'
            vistos = set()
            for i, fila in enumerate(filas):
                fila = fila if isinstance(fila, dict) else {}
                for col in campo.get('columnas') or []:
                    if col.get('tipo') == 'trabajador' and fila.get(col.get('id')):
                        clave = (col.get('id'), str(fila.get(col.get('id'))))
                        if clave in vistos:
                            errores[f'{cid}.{i}.{col.get("id")}'] = 'Este trabajador ya está en la lista'
                        vistos.add(clave)
                for col in campo.get('columnas') or []:
                    e = _validar_simple(col, fila.get(col.get('id'))) or error_asistencia(campo['columnas'], col, fila)
                    if e:
                        errores[f'{cid}.{i}.{col.get("id")}'] = e
            continue
        e = _validar_simple(campo, valor)
        if e:
            errores[cid] = e
        # Regla de la pauta: si una respuesta es "No", exigir foto y observación.
        if campo.get('tipo') == 'sna' and campo.get('no_exige_evidencia') and items_en_no(valor):
            obs, fotos = valores.get(f'{cid}__obs'), valores.get(f'{cid}__fotos')
            if not obs or not str(obs).strip():
                errores[f'{cid}__obs'] = 'Hay ítems en NO: describe la observación'
            if not isinstance(fotos, list) or not fotos:
                errores[f'{cid}__fotos'] = 'Hay ítems en NO: agrega una foto de evidencia'
            elif error_fotos(fotos):
                errores[f'{cid}__fotos'] = error_fotos(fotos)
    return errores


def ids_trabajador(campos, valores):
    """IDs de nómina usados en campos de tipo trabajador (sueltos o en tablas)."""
    ids = []
    valores = valores if isinstance(valores, dict) else {}
    for campo in campos:
        valor = valores.get(campo.get('id'))
        if campo.get('tipo') == 'trabajador' and valor not in (None, ''):
            ids.append(valor)
        if campo.get('tipo') == 'tabla' and isinstance(valor, list):
            for fila in valor:
                for col in campo.get('columnas') or []:
                    if col.get('tipo') == 'trabajador' and isinstance(fila, dict) and fila.get(col.get('id')) not in (None, ''):
                        ids.append(fila[col['id']])
    return ids


def resultados_prueba(campos, valores):
    """Resultado por campo de prueba. En una tabla de asistentes, uno por fila, con el trabajador que la rindió."""
    valores = valores if isinstance(valores, dict) else {}
    resultado = {c['id']: corregir_prueba(c, valores.get(c['id'])) for c in campos if c.get('tipo') == 'prueba'}
    for tabla in (c for c in campos if c.get('tipo') == 'tabla'):
        columnas = tabla.get('columnas') or []
        persona = next((c['id'] for c in columnas if c.get('tipo') == 'trabajador'), None)
        for col in (c for c in columnas if c.get('tipo') == 'prueba'):
            for i, fila in enumerate(valores.get(tabla['id']) or []):
                quien = str(fila.get(persona) or '')
                resultado[f'{tabla["id"]}.{i}.{col["id"]}'] = {
                    **corregir_prueba(col, fila.get(col['id'])), 'trabajador_id': int(quien) if quien.isdigit() else None}
    return resultado


def _en_pruebas(campos, cambio):
    """Copia de los campos con `cambio` aplicado a cada prueba, también dentro de las tablas."""
    return [cambio(c) if c.get('tipo') == 'prueba' else {**c, 'columnas': _en_pruebas(c['columnas'], cambio)}
            if c.get('columnas') else c for c in campos]


def con_capacitacion(campos, capacitacion):
    """RF_09: pone las preguntas de la capacitación en las pruebas que las toman de ella."""
    if capacitacion is None:
        return campos
    return _en_pruebas(campos, lambda c: {**c, 'preguntas': capacitacion.preguntas, 'puntaje_minimo': capacitacion.puntaje_minimo}
                       if c.get('de_capacitacion') else c)


def pide_capacitacion(campos):
    return any(c.get('tipo') == 'prueba' and c.get('de_capacitacion') or pide_capacitacion(c.get('columnas') or []) for c in campos)


def preguntas_sin_respuesta(preguntas):
    return [{k: v for k, v in q.items() if k != 'correcta'} for q in preguntas or []]


def sin_respuestas(campos):
    """B-17: la alternativa correcta no se envía a quien rinde o toma la prueba."""
    return _en_pruebas(campos, lambda c: {**c, 'preguntas': preguntas_sin_respuesta(c['preguntas'])} if c.get('preguntas') else c)
