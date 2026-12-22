"""IP real del cliente detrás de los proxies de confianza (bitácora RF_12 y límite de ingresos RF_01)."""
import ipaddress

from django.conf import settings


def ip_cliente(request):
    """Cada proxy de confianza agrega una dirección al final de X-Forwarded-For.

    Solo se cree en las últimas NUM_PROXIES: lo que está antes lo puede escribir cualquiera.
    """
    directa = request.META.get('REMOTE_ADDR')
    proxies = settings.REST_FRAMEWORK.get('NUM_PROXIES') or 0
    cadena = [x.strip() for x in request.META.get('HTTP_X_FORWARDED_FOR', '').split(',') if x.strip()]
    if not proxies or not cadena:
        return directa
    try:
        return str(ipaddress.ip_address(cadena[-min(proxies, len(cadena))]))
    except ValueError:
        return directa
