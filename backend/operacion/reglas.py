"""Reglas de la pauta portadas desde el frontend (src/utils/constructor.ts y validacion.ts).

El servidor vuelve a validar todo: no confía en la validación del navegador.
"""
import base64
import binascii
import io
import re

from PIL import Image, UnidentifiedImageError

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
MIN_PIXELES_TINTA = 30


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
        img = Image.open(io.BytesIO(datos))
        img.load()
    except (UnidentifiedImageError, OSError, ValueError):
        return 'La firma no es una imagen válida'
    rgba = img.convert('RGBA')
    alfa = rgba.getchannel('A')
    gris = rgba.convert('L')
    # Tinta = píxel visible y oscuro (el lienzo vacío es transparente o blanco).
    tinta = sum(1 for a, g in zip(alfa.getdata(), gris.getdata()) if a > 40 and g < 200)
    if tinta < MIN_PIXELES_TINTA:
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
    if tipo in ('foto', 'escaneo') and campo.get('min_fotos') and not esta_vacio(campo, valor):
        if len(valor if isinstance(valor, list) else []) < campo['min_fotos']:
            return f'Se requieren al menos {campo["min_fotos"]} ' + ('documentos' if tipo == 'escaneo' else 'fotos')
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
                    e = _validar_simple(col, fila.get(col.get('id')))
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
    valores = valores if isinstance(valores, dict) else {}
    return {c['id']: corregir_prueba(c, valores.get(c['id'])) for c in campos if c.get('tipo') == 'prueba'}
