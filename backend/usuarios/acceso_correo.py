from datetime import timedelta

from django.contrib.auth import get_user_model
from django.contrib.auth.hashers import check_password
from django.db import transaction
from django.utils import timezone
from django.conf import settings
from rest_framework import serializers
from rest_framework.exceptions import APIException, AuthenticationFailed
from rest_framework_simplejwt.serializers import TokenObtainPairSerializer
from rest_framework_simplejwt.views import TokenObtainPairView
from rest_framework_simplejwt.tokens import RefreshToken
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import SimpleRateThrottle
from rest_framework.views import APIView

from .models import IntentosAcceso
from .red import ip_cliente
from .vinculos_empresa import correo_normalizado, normalizar_rut


MENSAJE = 'Credenciales no válidas.'
SANTI = 'SANTI'  # selección de la cuenta interna de Santi Consultores (sin empresa cliente)


class ElegirEmpresa(APIException):
    """La persona tiene cuenta en varias empresas con esta contraseña: debe elegir una."""
    status_code = 409
    default_code = 'elegir_empresa'


def seleccion_de(usuario):
    vinculo = getattr(usuario, 'vinculo_empresa', None)
    return vinculo.empresa.rut if vinculo else SANTI


def opcion_de(usuario):
    vinculo = getattr(usuario, 'vinculo_empresa', None)
    return {'seleccion': seleccion_de(usuario),
            'empresa': vinculo.empresa.razon_social if vinculo else 'Santi Consultores',
            'rut': vinculo.empresa.rut if vinculo else ''}


def cuentas_de_correo(correo):
    """Todas las cuentas activas de una persona: la interna de Santi y las de cada empresa cliente."""
    from django.db.models import Q
    usuarios = get_user_model().objects.select_related('vinculo_empresa__empresa')
    return list(usuarios.filter(
        Q(email__iexact=correo, vinculo_empresa__isnull=True)
        | Q(vinculo_empresa__correo=correo, vinculo_empresa__empresa__activa=True)
    ).filter(is_active=True).order_by('pk'))


def cuentas_de_persona(usuario):
    """La cuenta y las demás de la misma persona (mismo correo), en orden fijo para bloquear filas sin interbloqueos."""
    vinculo = getattr(usuario, 'vinculo_empresa', None)
    correo = correo_normalizado((vinculo.correo if vinculo else None) or usuario.email)
    cuentas = {u.pk: u for u in (cuentas_de_correo(correo) if correo else [])}
    cuentas[usuario.pk] = usuario
    return [cuentas[pk] for pk in sorted(cuentas)]


def agregar_cuentas(token, ids):
    """Las cuentas verificadas con la contraseña viajan en el token: permiten cambiar de empresa sin reingresarla."""
    token['cuentas'] = sorted(set(ids))
    return token
LIMITE_INTENTOS = 5
DURACION_BLOQUEO = timedelta(minutes=15)


class AccesoCorreoSerializer(TokenObtainPairSerializer):
    email = serializers.EmailField(required=False, write_only=True)
    rut_empresa = serializers.CharField(required=False, allow_blank=True, max_length=20, write_only=True)

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.fields[self.username_field].required = False

    def elegir_por_clave(self, correo, clave):
        """Sin RUT: entra directo si la contraseña calza con una sola cuenta; si calza con varias, pide elegir."""
        candidatas = cuentas_de_correo(correo)
        if len(candidatas) <= 1:
            return candidatas[0] if candidatas else None
        validas = [u for u in candidatas if check_password(clave, u.password)]
        # B-01: el bloqueo es de la persona, no de una de sus cuentas.
        bloqueada = IntentosAcceso.objects.filter(usuario__in=candidatas, bloqueado_hasta__gt=timezone.now()).exists()
        if len(validas) > 1 and not bloqueada:
            raise ElegirEmpresa({'detail': 'Elige la empresa a la que quieres ingresar.', 'codigo': 'elegir_empresa',
                                 'empresas': [opcion_de(u) for u in validas]})
        # Una sola (o ninguna) coincide, o está bloqueada: sigue el flujo normal, que cuenta intentos y bloquea.
        return validas[0] if validas else candidatas[0]

    def buscar_usuario(self, attrs):
        usuarios = get_user_model().objects.select_related('vinculo_empresa__empresa')
        correo = correo_normalizado(attrs.get('email'))
        rut = attrs.get('rut_empresa')
        if correo:
            if rut:
                if rut.strip().upper() == SANTI:
                    return usuarios.filter(email__iexact=correo, vinculo_empresa__isnull=True).first()
                rut = normalizar_rut(rut)
                return usuarios.filter(
                    vinculo_empresa__correo=correo,
                    vinculo_empresa__empresa__rut=rut,
                    vinculo_empresa__empresa__activa=True,
                ).first()
            if 'password' not in attrs:
                # Sin contraseña (recuperación de clave): solo una cuenta interna inequívoca.
                internos = list(usuarios.filter(email__iexact=correo, vinculo_empresa__isnull=True).order_by('pk')[:2])
                return internos[0] if len(internos) == 1 else None
            return self.elegir_por_clave(correo, attrs['password'])
        if rut or not attrs.get(self.username_field):
            return None
        usuario = usuarios.filter(**{self.username_field: attrs[self.username_field]}).first()
        vinculo = getattr(usuario, 'vinculo_empresa', None)
        if vinculo and not vinculo.empresa.activa:
            return None
        return usuario

    def validate(self, attrs):
        try:
            usuario = self.buscar_usuario(attrs)
        except serializers.ValidationError:
            usuario = None
        if usuario is None:
            # Ejecutar el hasher también cuando no hay una cuenta coincidente.
            get_user_model()().set_password(attrs['password'])
            raise AuthenticationFailed(MENSAJE)
        tokens = None
        bloqueo_confirmado = False
        # B-01: los fallos cuentan para todas las cuentas de la persona, aunque la clave sea distinta en cada empresa.
        persona = cuentas_de_persona(usuario)
        # Cuentas donde calza la clave: podrá cambiar de empresa sin reingresar.
        coinciden = [u.pk for u in persona if check_password(attrs['password'], u.password)]
        with transaction.atomic():
            for cuenta in persona:
                IntentosAcceso.objects.get_or_create(usuario=cuenta)
            filas = list(IntentosAcceso.objects.select_for_update().filter(usuario__in=persona).order_by('usuario_id'))
            ahora = timezone.now()
            if any(f.bloqueado_hasta and f.bloqueado_hasta > ahora for f in filas):
                bloqueo_confirmado = usuario.is_active and usuario.pk in coinciden
            else:
                for f in filas:
                    if f.bloqueado_hasta:
                        f.fallidos, f.bloqueado_hasta = 0, None
                try:
                    tokens = super().validate({
                        self.username_field: getattr(usuario, self.username_field),
                        'password': attrs['password'],
                    })
                except AuthenticationFailed:
                    for f in filas:
                        f.fallidos, f.ultimo_fallo = f.fallidos + 1, ahora
                    if any(f.fallidos >= LIMITE_INTENTOS for f in filas):
                        for f in filas:
                            f.bloqueado_hasta = ahora + DURACION_BLOQUEO
                else:
                    # Solo se reinician las cuentas donde calzó la clave: conocer la de una empresa no puede
                    # servir para seguir probando claves en otra. Los fallos antiguos de las demás caducan.
                    for f in filas:
                        if f.usuario_id in coinciden or (f.ultimo_fallo and f.ultimo_fallo <= ahora - DURACION_BLOQUEO):
                            f.fallidos = 0
                IntentosAcceso.objects.bulk_update(filas, ['fallidos', 'bloqueado_hasta', 'ultimo_fallo'])

        if bloqueo_confirmado:
            _bitacora_acceso(usuario, 'BLOQUEO', self.context.get('request'))
            raise AuthenticationFailed({
                'detail': 'Cuenta bloqueada temporalmente.',
                'codigo': 'cuenta_bloqueada',
            })

        if tokens is None:
            _bitacora_acceso(usuario, 'BLOQUEO' if bloqueo_confirmado else 'INGRESO_FALLIDO', self.context.get('request'))
            raise AuthenticationFailed(MENSAJE)
        _bitacora_acceso(usuario, 'INGRESO', self.context.get('request'))
        ids = [usuario.pk, *(coinciden if attrs.get('email') else [])]
        # Django puede haber actualizado el hash al autenticar: el token lleva una marca de la contraseña vigente.
        usuario.refresh_from_db(fields=['password'])
        refresh = agregar_cuentas(RefreshToken.for_user(usuario), ids)
        return {'refresh': str(refresh), 'access': str(refresh.access_token)}


class CambiarEmpresaView(APIView):
    """Cambia la sesión a otra empresa de la misma persona, sin volver a pedir la contraseña."""
    permission_classes = (IsAuthenticated,)

    def post(self, request):
        permitidas = set((request.auth or {}).get('cuentas', [request.user.pk]))
        seleccion = str(request.data.get('seleccion', '')).strip()
        destino = next((u for u in get_user_model().objects.filter(pk__in=permitidas, is_active=True)
                        .select_related('vinculo_empresa__empresa') if seleccion_de(u) == seleccion
                        and (not hasattr(u, 'vinculo_empresa') or u.vinculo_empresa.empresa.activa)), None)
        if destino is None:
            raise AuthenticationFailed('No tienes acceso a esa empresa.')
        refresh = agregar_cuentas(RefreshToken.for_user(destino), permitidas)
        return Response({'access': str(refresh.access_token), 'refresh': str(refresh)})


class LimiteIngresosFallidos(SimpleRateThrottle):
    """Frena la prueba masiva de claves desde una dirección. Solo cuenta los fallos: un turno completo que
    ingresa a la vez desde la misma red no se ve afectado."""
    scope = 'ingreso_fallido'

    def get_rate(self):
        return settings.LIMITE_INGRESOS_FALLIDOS

    def get_cache_key(self, request, view):
        return self.cache_format % {'scope': self.scope, 'ident': ip_cliente(request)}

    def throttle_success(self):
        return True

    def anotar_fallo(self):
        self.cache.set(self.key, [self.now, *self.history], self.duration)


class AccesoCorreoView(TokenObtainPairView):
    serializer_class = AccesoCorreoSerializer

    def post(self, request, *args, **kwargs):
        limite = LimiteIngresosFallidos()
        if not limite.allow_request(request, self):
            self.throttled(request, limite.wait())
        try:
            return super().post(request, *args, **kwargs)
        except AuthenticationFailed:
            limite.anotar_fallo()
            raise


def _bitacora_acceso(usuario, accion, request=None):
    """RF_12: registra ingresos, fallos y bloqueos en la bitácora inmodificable."""
    from operacion.models import Bitacora
    from operacion.api import CODIGO_ROL
    from usuarios.permisos_empresa import empresa_usuario, rol_de
    try:
        Bitacora.objects.create(
            empresa=empresa_usuario(usuario), usuario=usuario,
            usuario_nombre=usuario.get_full_name().strip() or usuario.username, rol=CODIGO_ROL.get(rol_de(usuario), ''), accion=accion, objeto='sesion',
            objeto_id=str(usuario.pk), ip=ip_cliente(request) if request else None)
    except Exception:  # pragma: no cover
        pass
