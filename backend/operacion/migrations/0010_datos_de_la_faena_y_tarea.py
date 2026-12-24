"""RF_10: el registro conserva la empresa, la faena, el mandante y el formato como estaban al firmar.
RF_14: el registro recuerda qué tarea programada cumple. RF_13: quitar una tarea conserva sus días anteriores.

Los registros anteriores se completan con los datos vigentes. Su huella no cambia: los PDF ya entregados la citan."""
import django.db.models.deletion
from django.db import migrations, models


def completar(apps, schema_editor):
    Registro = apps.get_model('operacion', 'Registro')
    for r in Registro.objects.filter(contexto={}).select_related('formato', 'empresa', 'servicio').defer('valores').iterator(chunk_size=200):
        s = r.servicio
        r.contexto = {'codigo': r.formato.codigo, 'formato': r.formato.nombre, 'empresa': r.empresa.razon_social, 'rut': r.empresa.rut,
                      'faena': s.nombre if s else None, 'mandante': s.mandante if s else None}
        r.save(update_fields=['contexto'])


class Migration(migrations.Migration):
    dependencies = [('operacion', '0009_identidad_de_quien_firma')]
    operations = [
        migrations.AddField('registro', 'contexto', models.JSONField(blank=True, default=dict)),
        migrations.AddField('registro', 'tarea', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL,
                                                                   related_name='registros', to='operacion.tareaprogramada')),
        migrations.AddField('tareaprogramada', 'quitada', models.DateField(blank=True, null=True)),
        migrations.RunPython(completar, migrations.RunPython.noop),
    ]
