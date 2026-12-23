"""RF_10: el registro conserva nombre, RUT y cargo de quienes participaron, y el nombre de quien lo validó.

Los registros anteriores se completan con la ficha vigente. Su huella no cambia: los PDF ya entregados la citan."""
from django.db import migrations, models


def ids(campos, valores):
    for c in campos:
        valor = valores.get(c.get('id'))
        if c.get('tipo') == 'trabajador':
            yield valor
        elif c.get('tipo') == 'tabla' and isinstance(valor, list):
            for col in c.get('columnas') or []:
                if col.get('tipo') == 'trabajador':
                    yield from (f.get(col.get('id')) for f in valor if isinstance(f, dict))


def completar(apps, schema_editor):
    Registro, Version = apps.get_model('operacion', 'Registro'), apps.get_model('operacion', 'VersionFormato')
    Ficha = apps.get_model('operacion', 'TrabajadorNomina')
    campos = {(v.formato_id, v.version): v.campos for v in Version.objects.all()}
    fichas = {(t.empresa_id, str(t.pk)): {'nombre': t.nombre, 'rut': t.rut, 'cargo': t.cargo} for t in Ficha.objects.all()}
    for r in Registro.objects.select_related('validado_por').iterator(chunk_size=50):
        valores = r.valores if isinstance(r.valores, dict) else {}
        usados = {str(i) for i in ids(campos.get((r.formato_id, r.version)) or [], valores) if i}
        r.firmantes = {i: fichas[r.empresa_id, i] for i in usados if (r.empresa_id, i) in fichas}
        u = r.validado_por
        r.validador_nombre = (f'{u.first_name} {u.last_name}'.strip() or u.username) if u else ''
        r.save(update_fields=['firmantes', 'validador_nombre'])


class Migration(migrations.Migration):
    dependencies = [('operacion', '0008_versiones_capacitacion_y_negativa')]
    operations = [
        migrations.AddField('registro', 'firmantes', models.JSONField(blank=True, default=dict)),
        migrations.AddField('registro', 'validador_nombre', models.CharField(blank=True, default='', max_length=310)),
        migrations.RunPython(completar, migrations.RunPython.noop),
    ]
