from django.conf import settings
from django.test.runner import DiscoverRunner


class EjecutorPruebas(DiscoverRunner):
    """Las pruebas comparten IP y caché: el límite de ingresos solo se activa en las que lo verifican."""

    def setup_test_environment(self, **kwargs):
        super().setup_test_environment(**kwargs)
        settings.LIMITE_INGRESOS_FALLIDOS = '100000/min'
