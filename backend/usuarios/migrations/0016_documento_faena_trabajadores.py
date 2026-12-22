"""RF_05 CA4: faena y trabajadores del documento, y enlace de los documentos existentes (B-03, B-12, B-13)."""
import django.db.models.deletion
from django.db import migrations, models


def _ids(campos, valores):
    """IDs de nómina usados en un registro (campos de tipo trabajador, sueltos o en tablas)."""
    ids = []
    for c in campos if isinstance(campos, list) else []:
        valor = valores.get(c.get('id')) if isinstance(valores, dict) else None
        if c.get('tipo') == 'trabajador':
            ids.append(valor)
        elif c.get('tipo') == 'tabla' and isinstance(valor, list):
            cols = [x.get('id') for x in c.get('columnas') or [] if x.get('tipo') == 'trabajador']
            ids += [fila.get(x) for fila in valor if isinstance(fila, dict) for x in cols]
    return {int(i) for i in ids if str(i).isdigit()}


def enlazar(apps, schema_editor):
    Documento = apps.get_model('usuarios', 'Documento')
    Vinculo = apps.get_model('usuarios', 'VinculoEmpresa')
    Registro = apps.get_model('operacion', 'Registro')
    Version = apps.get_model('operacion', 'VersionFormato')
    Nomina = apps.get_model('operacion', 'TrabajadorNomina')
    # Registros: se conoce con certeza la faena y quiénes participaron.
    for r in Registro.objects.exclude(documento=None).select_related('documento').iterator():
        version = Version.objects.filter(formato_id=r.formato_id, version=r.version).first()
        r.documento.servicio_id = r.servicio_id
        r.documento.save(update_fields=['servicio'])
        ids = _ids(version.campos, r.valores) if version else set()
        r.documento.trabajadores.set(Nomina.objects.filter(empresa_id=r.empresa_id, id__in=ids))
    # Documentos cargados: solo si el nombre identifica a una única persona de la empresa. Los dudosos quedan
    # sin enlace y aparecen en Documentos como "Por asignar".
    fichas, ruts = {}, {}
    for t in Nomina.objects.all():
        clave = (t.empresa_id, ' '.join(t.nombre.lower().split()))
        fichas[clave] = t
        ruts.setdefault(clave, set()).add(t.rut)
    for v in Vinculo.objects.select_related('usuario'):
        nombre = f'{v.usuario.first_name} {v.usuario.last_name}'.strip() or v.usuario.username
        ruts.setdefault((v.empresa_id, ' '.join(nombre.lower().split())), set()).add(v.rut)
    for d in Documento.objects.exclude(origen='FORMATO').exclude(trabajador__in=('', '—')).select_related(
            'carpeta__departamento').iterator():
        clave = (d.carpeta.departamento.empresa_id, ' '.join(d.trabajador.lower().split()))
        if clave in fichas and len(ruts[clave]) == 1:
            d.trabajadores.add(fichas[clave])


class Migration(migrations.Migration):

    dependencies = [
        ('usuarios', '0015_intentos_ultimo_fallo'),
        ('operacion', '0004_cierre_ea3'),
    ]

    operations = [
        migrations.AddField(
            model_name='documento', name='servicio',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT,
                                    related_name='documentos', to='operacion.servicio'),
        ),
        migrations.AddField(
            model_name='documento', name='trabajadores',
            field=models.ManyToManyField(blank=True, related_name='documentos', to='operacion.trabajadornomina'),
        ),
        migrations.RunPython(enlazar, migrations.RunPython.noop, elidable=True),
    ]
