"""RF_07 CA5 y CA9: proceso diario.

Anota los cambios de estado que ocurren solo por el paso del tiempo y avisa por correo, 15 días antes, los documentos
por vencer. Cada persona recibe un solo aviso por documento y vencimiento, aunque el comando se ejecute varias veces.

    docker compose -f compose.produccion.yml exec -T backend python manage.py avisar_vencimientos
"""
import os
from datetime import date, timedelta

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.mail import EmailMessage
from django.core.management.base import BaseCommand, CommandError
from django.db import connection

from operacion.api import documentos_visibles
from operacion.cumplimiento import CUMPLE, Calculo, registrar_cambios
from operacion.models import AvisoVencimiento
from usuarios.models import Empresa
from usuarios.permisos_empresa import GERENTE, PREVENCIONISTA
from usuarios.recuperacion_clave import correo_saliente

DIAS = 15
CANDADO = 7_150_015


def por_avisar(calculo, hoy):
    """Documentos que vencen dentro del plazo y que no fueron reemplazados por uno más nuevo."""
    for d in calculo.documentos.values():
        estado, vence = calculo.estado(d)
        if d['id'] not in calculo.superados and estado in CUMPLE and vence and hoy <= vence <= hoy + timedelta(days=DIAS):
            yield d, vence


class Command(BaseCommand):
    help = 'Avisa por correo los documentos que vencen en 15 días o menos y actualiza el historial de estados'

    def handle(self, *args, **opciones):
        with connection.cursor() as c:
            c.execute('SELECT pg_try_advisory_lock(%s)', [CANDADO])
            if not c.fetchone()[0]:
                raise CommandError('El proceso ya se está ejecutando')
            try:
                self.ejecutar(date.today())
            finally:
                c.execute('SELECT pg_advisory_unlock(%s)', [CANDADO])

    def ejecutar(self, hoy):
        enviados = cambios = 0
        # Sin servidor de correo igual se actualiza el historial; los avisos quedan pendientes para cuando exista.
        hay_correo = bool(os.environ.get('SANTIAPP_SMTP_HOST')) or 'smtp' not in settings.EMAIL_BACKEND
        sin_enviar = False
        fallas = []
        for empresa in Empresa.objects.filter(activa=True):
            calculo = Calculo([empresa], hoy=hoy)
            cambios += registrar_cambios([empresa], calculo=calculo)
            proximos = list(por_avisar(calculo, hoy))
            if not proximos:
                continue
            for persona in get_user_model().objects.filter(
                    is_active=True, vinculo_empresa__empresa=empresa, groups__name__in=(GERENTE, PREVENCIONISTA)).exclude(email='').distinct():
                visibles = set(documentos_visibles(persona).order_by().values_list('id', flat=True))
                avisados = set(AvisoVencimiento.objects.filter(usuario=persona).values_list('documento_id', 'fecha_vencimiento'))
                suyos = [(d, v) for d, v in proximos if d['id'] in visibles and (d['id'], v) not in avisados]
                if not suyos:
                    continue
                if not hay_correo:
                    sin_enviar = True
                    continue
                try:
                    self.enviar(persona, empresa, sorted(suyos, key=lambda x: (x[1], x[0]['nombre'])))
                except Exception as e:  # el resto de las personas igual recibe su aviso; este se reintenta mañana
                    fallas.append(f'usuario {persona.pk}: {type(e).__name__}')
                    continue
                AvisoVencimiento.objects.bulk_create(
                    [AvisoVencimiento(documento_id=d['id'], usuario=persona, fecha_vencimiento=v) for d, v in suyos])
                enviados += 1
        self.stdout.write(f'Correos enviados: {enviados} · cambios de estado: {cambios}')
        if sin_enviar:
            raise CommandError('Hay avisos por enviar, pero falta configurar SANTIAPP_SMTP_HOST')
        if fallas:
            raise CommandError('No se pudo avisar a ' + '; '.join(fallas))

    @staticmethod
    def enviar(persona, empresa, documentos):
        lineas = '\n'.join(f'- {d["nombre"]} ({d["tipo"]}): vence el {v:%d-%m-%Y}' for d, v in documentos)
        url = os.environ.get('SANTIAPP_PUBLIC_URL', '')
        n = len(documentos)
        EmailMessage(
            f'SantiApp: {n} documento{"s" if n > 1 else ""} por vencer',
            f'Hola {persona.first_name or persona.username}:\n\nEstos documentos de {empresa.razon_social} vencen en {DIAS} días o menos:\n\n'
            f'{lineas}\n\nCarga la versión nueva en SantiApp para mantener el cumplimiento.\n{url}',
            os.environ.get('SANTIAPP_SMTP_REMITENTE') or settings.DEFAULT_FROM_EMAIL, [persona.email],
            connection=correo_saliente()).send()
