"""RF_16 CA3: cuándo se llenó un registro. El que se guardó sin señal cuenta para el día en que se hizo, no para el de llegada."""
from datetime import datetime, timedelta

from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework.exceptions import ValidationError

TOLERANCIA = timedelta(minutes=10)
# Pasado este plazo se acepta, pero se señala para revisarlo.
DEMORA_NORMAL = timedelta(days=7)
# Más que esto es un reloj sin configurar: se usa la hora de llegada.
DEMORA_MAXIMA = timedelta(days=365)


def _fecha(texto):
    try:
        f = parse_datetime(str(texto or ''))
    except ValueError:
        return None
    return f if f is not None and timezone.is_aware(f) else None


def _declarada(automaticos):
    """Momento que anotó el dispositivo. Las versiones anteriores de la app solo envían fecha y hora locales."""
    momento = _fecha(automaticos.get('momento'))
    if momento:
        return momento
    try:
        return timezone.make_aware(datetime.strptime(f"{automaticos.get('fecha')} {automaticos.get('hora')}", '%Y-%m-%d %H:%M'))
    except (ValueError, OverflowError):
        return None


def momento_de_creacion(automaticos, enviado, ahora):
    """(momento, revisar). Se mide cuánto esperó el registro en el dispositivo, así un reloj mal puesto no cambia el día."""
    declarado, enviado = _declarada(automaticos), _fecha(enviado)
    if declarado is None:
        return ahora, False
    if enviado and enviado >= declarado:
        momento = ahora - (enviado - declarado)
    else:
        momento = declarado
    if momento > ahora + TOLERANCIA:
        raise ValidationError({'detail': 'La fecha del registro está en el futuro. Revisa la fecha y hora del dispositivo.'})
    momento = min(momento, ahora)
    reloj_corrido = enviado is not None and abs(enviado - ahora) > TOLERANCIA
    if ahora - momento > DEMORA_MAXIMA:
        return ahora, True
    return momento, reloj_corrido or ahora - momento > DEMORA_NORMAL


def anotar(automaticos, momento, revisar, ahora):
    """Deja las dos horas en el registro: la de creación y la de llegada. Si el reloj estaba mal, conserva también lo que marcaba."""
    local = timezone.localtime(momento)
    datos = {**automaticos, 'fecha_servidor': ahora.isoformat(), 'creado': local.isoformat(), 'revisar_hora': revisar}
    if revisar:
        datos['hora_dispositivo'] = f"{automaticos.get('fecha', '')} {automaticos.get('hora', '')}".strip()
    if automaticos.get('fecha') and automaticos.get('hora'):
        datos.update({'fecha': f'{local:%Y-%m-%d}', 'hora': f'{local:%H:%M}'})
    return datos


def creado_en(registro):
    """Hora de creación. En los registros anteriores a este dato, la de llegada."""
    return timezone.localtime(_fecha((registro.automaticos or {}).get('creado')) or registro.creado)


def llego_despues(registro):
    return registro.creado - creado_en(registro) > TOLERANCIA
