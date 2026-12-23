"""Autenticación de la API: con la clave inicial pendiente solo se puede consultar la cuenta y cambiarla (B-05)."""
from django.contrib.auth import get_user_model
from django.db.models import prefetch_related_objects
from rest_framework.exceptions import AuthenticationFailed, PermissionDenied
from rest_framework_simplejwt.authentication import JWTAuthentication
from rest_framework_simplejwt.serializers import TokenRefreshSerializer
from rest_framework_simplejwt.settings import api_settings
from rest_framework_simplejwt.utils import get_md5_hash_password

RUTAS_CLAVE_PENDIENTE = frozenset((
    '/api/auth/yo/', '/api/auth/sesion/', '/api/auth/cambiar-clave/', '/api/auth/cambiar-empresa/',
))


class SesionAutenticacion(JWTAuthentication):
    def authenticate(self, request):
        resultado = super().authenticate(request)
        if resultado:
            # RNF_05: el rol se consulta muchas veces en cada solicitud; se lee una sola vez de la base.
            prefetch_related_objects([resultado[0]], 'groups')
        if resultado and request.path not in RUTAS_CLAVE_PENDIENTE and hasattr(resultado[0], 'clave_inicial'):
            raise PermissionDenied({'detail': 'Debes cambiar tu contraseña inicial antes de continuar.',
                                    'codigo': 'cambiar_clave'})
        return resultado


class RenovarSerializer(TokenRefreshSerializer):
    """Una sesión abierta antes de cambiar la contraseña tampoco se puede renovar."""

    def validate(self, attrs):
        token = self.token_class(attrs['refresh'])
        cuenta = get_user_model().objects.filter(pk=token.get(api_settings.USER_ID_CLAIM)).first()
        if cuenta is None or token.get(api_settings.REVOKE_TOKEN_CLAIM) != get_md5_hash_password(cuenta.password):
            raise AuthenticationFailed('La sesión ya no es válida. Vuelve a ingresar.', 'password_changed')
        return super().validate(attrs)
