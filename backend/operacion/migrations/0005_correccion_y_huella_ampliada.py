"""Corrección de registros rechazados (B-08) y huella que cubre todo el registro (B-26).

Los registros existentes conservan su huella de la versión 1; a los que no tienen, no se les calcula una."""
import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('operacion', '0004_cierre_ea3'),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.AddField('registro', 'corrige', models.OneToOneField(
            blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name='correccion',
            to='operacion.registro')),
        migrations.AddField('registro', 'fecha_jornada', models.DateField(blank=True, null=True)),
        migrations.AddField('registro', 'huella_version', models.PositiveSmallIntegerField(default=1)),
        migrations.AddField('registro', 'hash_validacion', models.CharField(blank=True, default='', max_length=64)),
        migrations.AlterField('registro', 'validado_por', models.ForeignKey(
            blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name='registros_validados',
            to=settings.AUTH_USER_MODEL)),
    ]
