"""RF_15 CA2: aviso inmediato al prevencionista. La alerta de la plataforma existe siempre; el correo, si hay servidor."""
import logging
import os

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.mail import EmailMessage

from usuarios.permisos_empresa import PREVENCIONISTA
from usuarios.recuperacion_clave import correo_saliente

log = logging.getLogger(__name__)


def avisar_negativa(registro):
    """Correo a los prevencionistas que pueden ver el registro. Si falla, la negativa igual queda guardada."""
    if not os.environ.get('SANTIAPP_SMTP_HOST') and 'smtp' in settings.EMAIL_BACKEND:
        return 0
    from .api import registros_visibles
    enviados = 0
    try:
        conexion = correo_saliente()
        for persona in get_user_model().objects.filter(is_active=True, vinculo_empresa__empresa=registro.empresa,
                                                       groups__name=PREVENCIONISTA).exclude(email='').distinct():
            if registros_visibles(persona).filter(pk=registro.pk).exists():
                enviados += EmailMessage(
                    f'SantiApp: negativa a realizar una tarea (folio {registro.pk})',
                    f'Hola {persona.first_name or persona.username}:\n\nSe registró una negativa a realizar una tarea en '
                    f'{registro.servicio.nombre if registro.servicio else registro.empresa.razon_social}. '
                    'Revísala y registra tu resolución en SantiApp.\n' + os.environ.get('SANTIAPP_PUBLIC_URL', ''),
                    os.environ.get('SANTIAPP_SMTP_REMITENTE') or settings.DEFAULT_FROM_EMAIL, [persona.email],
                    connection=conexion).send()
    except Exception:
        log.exception('RF_15: no se pudo enviar el aviso de la negativa %s', registro.pk)
    return enviados
