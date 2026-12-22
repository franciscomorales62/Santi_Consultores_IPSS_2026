"""RF_09 y RF_15: versión nueva de dos formatos ya cargados. Las versiones y los registros anteriores no cambian."""
from copy import deepcopy

from django.db import migrations

CAPACITACION_V1 = {'tema', 'tipo', 'trabajador', 'prueba', 'firma_trabajador', 'firma_relator'}
CAPACITACION_V2 = [
    {'id': 'tipo', 'etiqueta': 'Tipo', 'tipo': 'lista', 'obligatorio': True, 'opciones': ['Capacitación', 'Reinducción']},
    {'id': 'lugar', 'etiqueta': 'Lugar', 'tipo': 'texto', 'obligatorio': True},
    {'id': 'asistentes', 'etiqueta': 'Asistentes', 'tipo': 'tabla', 'obligatorio': True, 'min_filas': 1, 'columnas': [
        {'id': 'trabajador', 'etiqueta': 'Trabajador', 'tipo': 'trabajador', 'obligatorio': True},
        {'id': 'prueba', 'etiqueta': 'Prueba de comprensión', 'tipo': 'prueba', 'obligatorio': True, 'de_capacitacion': True},
        {'id': 'firma', 'etiqueta': 'Firma', 'tipo': 'firma', 'obligatorio': True}]},
    {'id': 'firma_relator', 'etiqueta': 'Firma del relator', 'tipo': 'firma', 'obligatorio': True},
]


def negativa(campos):
    """Foto y firma del supervisor opcionales: el trabajador puede registrarla solo."""
    campos = deepcopy(campos)
    for c in campos:
        if c.get('id') in ('fotos', 'firma_supervisor'):
            c['obligatorio'] = False
        if c.get('id') == 'firma_supervisor':
            c['ayuda'] = 'Solo si el supervisor está presente.'
    if not any(c.get('id') == 'archivos' for c in campos):
        lugar = next((i + 1 for i, c in enumerate(campos) if c.get('id') == 'fotos'), len(campos))
        campos.insert(lugar, {'id': 'archivos', 'etiqueta': 'Archivos de respaldo', 'tipo': 'adjunto', 'obligatorio': False})
    return campos


def agregar(apps, schema_editor):
    Formato, Version = apps.get_model('operacion', 'Formato'), apps.get_model('operacion', 'VersionFormato')
    for codigo in ('SC-PRP-CAP-01', 'SC-PRP-NEG-01'):
        formato = Formato.objects.filter(codigo=codigo).first()
        ultima = Version.objects.filter(formato=formato).order_by('-version').first() if formato else None
        if ultima is None:
            continue
        if codigo == 'SC-PRP-NEG-01':
            campos = negativa(ultima.campos)
        elif ultima.version == 1 and {c.get('id') for c in ultima.campos} == CAPACITACION_V1:
            campos = CAPACITACION_V2
        else:
            continue  # el formato fue configurado a mano: se respeta
        Version.objects.create(formato=formato, version=ultima.version + 1, autor='Santi Consultores', campos=campos)


class Migration(migrations.Migration):
    dependencies = [('operacion', '0007_faenas_capacitaciones_y_negativa')]
    operations = [migrations.RunPython(agregar, migrations.RunPython.noop)]
