"""Carga los formatos de la pauta (Ola 1 configurada) y, para las empresas de demostración,
servicios y una nómina ficticia. Datos ficticios, iguales a los del frontend."""
import json
from pathlib import Path

from django.core.management.base import BaseCommand
from django.db import transaction

from operacion.models import CarpetaBase, Formato, Servicio, TrabajadorNomina, VersionFormato
from usuarios.models import Empresa

SEMILLA = Path(__file__).resolve().parents[2] / 'semilla_pauta.json'


def calcular_dv(cuerpo):
    suma, m = 0, 2
    for c in reversed(cuerpo):
        suma += int(c) * m
        m = 2 if m == 7 else m + 1
    r = 11 - suma % 11
    return '0' if r == 11 else 'K' if r == 10 else str(r)


class Command(BaseCommand):
    help = 'Carga formatos de la pauta, servicios y nómina ficticia'

    @transaction.atomic
    def handle(self, *args, **opciones):
        semilla = json.loads(SEMILLA.read_text(encoding='utf-8'))
        for f in semilla['formatos']:
            formato, creado = Formato.objects.update_or_create(codigo=f['codigo'], defaults={
                'codigo_ref': f.get('codigo_ref') or '', 'nombre': f['nombre'], 'departamento': f['departamento'],
                'carpeta': CarpetaBase.objects.get(pk=f['carpeta_id']), 'ola': f['ola'], 'captura': f['captura'],
                'frecuencia': f['frecuencia'], 'hora_limite': f.get('hora_limite'), 'llena': f['llena'],
                'firma': f['firma'], 'valida': f['valida'], 'evidencia': f['evidencia'], 'estado': f['estado'],
            })
            for v in f['versiones']:
                VersionFormato.objects.get_or_create(formato=formato, version=v['version'],
                                                     defaults={'autor': v['autor'], 'campos': v['campos']})
        empresas = list(Empresa.objects.order_by('id')[:2])
        servicios = {}
        for s in semilla['servicios']:
            if s['empresa_id'] > len(empresas):
                continue
            servicios[s['id']], _ = Servicio.objects.get_or_create(
                empresa=empresas[s['empresa_id'] - 1], nombre=s['nombre'],
                defaults={'mandante': s['mandante'], 'fecha_inicio': s['fecha_inicio'], 'fecha_termino': s['fecha_termino']})
        for i, t in enumerate(semilla['trabajadores']):
            servicio = servicios.get(t['servicio_id'])
            if servicio is None:
                continue
            cuerpo = str(20000000 + i)
            TrabajadorNomina.objects.get_or_create(empresa=servicio.empresa, rut=f'{cuerpo}-{calcular_dv(cuerpo)}',
                                                   defaults={'servicio': servicio, 'nombre': t['nombre'], 'cargo': t['cargo']})
        # RF_07 y RF_13: requisitos por mandante y calendario de la primera faena de cada empresa.
        from datetime import date, timedelta
        from operacion.models import Requisito, TareaProgramada
        for empresa in empresas:
            s = Servicio.objects.filter(empresa=empresa).first()
            mandante = (s.mandante if s and s.mandante else 'Mandante Demo')
            for nombre, tipo in (('Certificado F30 de antecedentes laborales', 'F30'),
                                 ('Certificado F30-1 de cumplimiento laboral', 'F30-1'),
                                 ('Póliza de seguro de accidentes (Ley 16.744)', 'Seguro'),
                                 ('Reglamento interno de orden, higiene y seguridad', 'RIOHS')):
                Requisito.objects.get_or_create(empresa=empresa, mandante=mandante, tipo_documento=tipo,
                                                defaults={'nombre': nombre, 'dias_aviso': 30})
            if s is None:
                continue
            lunes = date.today() - timedelta(days=date.today().weekday())
            for codigo, frecuencia, hora in (('SC-PRP-CHA-01', 'DIARIA', '08:30'), ('SC-PRP-AST-01', 'DIARIA', '09:00'), ('SC-RRHH-ASI-01', 'DIARIA', '08:00'), ('SC-PRP-EPP-01', 'SEMANAL', '11:00')):
                formato = Formato.objects.filter(codigo=codigo).first() or \
                    Formato.objects.filter(estado=Formato.Estado.PUBLICADO).first()
                if formato and formato.estado == Formato.Estado.PUBLICADO:
                    TareaProgramada.objects.get_or_create(servicio=s, formato=formato, frecuencia=frecuencia,
                                                          defaults={'fecha_inicio': lunes, 'hora': hora})
        # RF_09: una capacitación de ejemplo por empresa, con la prueba que traía la versión 1 del formato.
        from operacion.models import Capacitacion
        cap = next(f for f in semilla['formatos'] if f['codigo'] == 'SC-PRP-CAP-01')['versiones'][0]
        prueba = next(c for c in cap['campos'] if c['tipo'] == 'prueba')
        for empresa in empresas:
            Capacitacion.objects.get_or_create(empresa=empresa, tema='Bloqueo de energía, derecho a negarse y EPP', defaults={
                'contenido': 'Bloqueo y etiquetado, derecho a negarse ante un riesgo grave e inminente y revisión del EPP.',
                'preguntas': prueba['preguntas'], 'puntaje_minimo': prueba['puntaje_minimo']})
        # H-03: cada supervisor y prevencionista de la demo queda asignado a la primera faena de su empresa.
        from operacion.models import AsignacionServicio
        from usuarios.models import VinculoEmpresa
        for v in VinculoEmpresa.objects.filter(usuario__groups__name__in=('Supervisor', 'Prevencionista')).select_related('usuario'):
            s = Servicio.objects.filter(empresa_id=v.empresa_id).first()
            if s:
                AsignacionServicio.objects.get_or_create(usuario=v.usuario, servicio=s)
        # B-03: cada cuenta de trabajador de la demo tiene su ficha en la nómina (se reconoce por el RUT).
        for v in VinculoEmpresa.objects.filter(usuario__groups__name='Trabajador').select_related('usuario'):
            s = Servicio.objects.filter(empresa_id=v.empresa_id).first()
            if s:
                TrabajadorNomina.objects.get_or_create(empresa_id=v.empresa_id, rut=v.rut, defaults={
                    'servicio': s, 'nombre': v.usuario.get_full_name() or v.usuario.username, 'cargo': 'Ayudante'})
        self.stdout.write(f'Formatos: {Formato.objects.count()} · servicios: {Servicio.objects.count()} · '
                          f'nómina: {TrabajadorNomina.objects.count()}')
