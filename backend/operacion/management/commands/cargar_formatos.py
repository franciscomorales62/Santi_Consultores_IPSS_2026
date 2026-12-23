"""B-38: carga los formatos de la pauta en una instalación real, sin faenas ni trabajadores ficticios.

Se puede repetir: solo crea los formatos que faltan. Los existentes no se tocan, porque pueden tener cambios
de la administración (nombre, estado, versiones).
"""
import json
from pathlib import Path

from django.core.management.base import BaseCommand
from django.db import transaction

from operacion.models import CarpetaBase, Formato, VersionFormato

SEMILLA = Path(__file__).resolve().parents[2] / 'semilla_pauta.json'


def leer_semilla():
    return json.loads(SEMILLA.read_text(encoding='utf-8'))


@transaction.atomic
def crear_formatos(formatos):
    """Devuelve los códigos creados."""
    creados = []
    for f in formatos:
        formato, creado = Formato.objects.get_or_create(codigo=f['codigo'], defaults={
            'codigo_ref': f.get('codigo_ref') or '', 'nombre': f['nombre'], 'departamento': f['departamento'],
            'carpeta': CarpetaBase.objects.get(pk=f['carpeta_id']), 'ola': f['ola'], 'captura': f['captura'],
            'frecuencia': f['frecuencia'], 'hora_limite': f.get('hora_limite'), 'llena': f['llena'],
            'firma': f['firma'], 'valida': f['valida'], 'evidencia': f['evidencia'], 'estado': f['estado'],
        })
        if creado:
            VersionFormato.objects.bulk_create(
                VersionFormato(formato=formato, version=v['version'], autor=v['autor'], campos=v['campos']) for v in f['versiones'])
            creados.append(formato.codigo)
    return creados


class Command(BaseCommand):
    help = 'Carga los formatos de la pauta que falten, sin datos ficticios ni cambios en los existentes'

    def handle(self, *args, **opciones):
        creados = crear_formatos(leer_semilla()['formatos'])
        self.stdout.write(f'Formatos creados: {len(creados)} · ya existían, sin cambios: {Formato.objects.count() - len(creados)}')
        sin = Formato.objects.filter(estado=Formato.Estado.SIN_CONFIGURAR).count()
        if sin:
            self.stdout.write(f'Por configurar en "Formatos" antes de usarlos: {sin}')
