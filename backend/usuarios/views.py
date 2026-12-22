from django.db import transaction
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import Empresa
from .permisos_empresa import (
    empresa_gerente, es_administrador_santi, rol_de, roles_asignables, usuarios_visibles,
)
from django.contrib.auth import get_user_model
from rest_framework.generics import ListCreateAPIView
from rest_framework.permissions import (
    IsAuthenticated,
    BasePermission,
)

from .serializers import (
    UsuarioSerializer,
    CrearUsuarioSerializer,
)

User = get_user_model()


class EsAdministradorSantiApp(BasePermission):
    def has_permission(self, request, view):
        return es_administrador_santi(request.user)


class PuedeGestionarUsuarios(BasePermission):
    def has_permission(self, request, view):
        return es_administrador_santi(request.user) or empresa_gerente(request.user) is not None


class ContextoUsuariosView(APIView):
    permission_classes = (IsAuthenticated, PuedeGestionarUsuarios)

    def get(self, request):
        admin = es_administrador_santi(request.user)
        empresa = None if admin else empresa_gerente(request.user)
        if not admin and empresa is None:
            raise PermissionDenied('Tu empresa no está disponible.')
        empresas = Empresa.objects.values('id', 'razon_social', 'activa')
        return Response({
            'roles_creacion': roles_asignables(request.user),
            'empresa_fija': empresa.pk if empresa else None,
            'empresas': list(empresas if admin else empresas.filter(pk=empresa.pk)),
            'admin_santi': admin,
        })


def resumen_cuenta(cuenta):
    vinculo = getattr(cuenta, 'vinculo_empresa', None)
    return {'rol': rol_de(cuenta) or 'sin rol', 'estado': 'activa' if cuenta.is_active else 'inactiva',
            'nombre': cuenta.get_full_name(), 'correo': cuenta.email,
            'empresa': vinculo.empresa.razon_social if vinculo else 'sin empresa', 'RUT': vinculo.rut if vinculo else ''}


def detalle_cambios(antes, despues, cuenta):
    cambios = [k for k in antes if antes[k] != despues[k]]
    accion = 'CAMBIAR_ROL' if 'rol' in cambios else 'CAMBIAR_ESTADO' if 'estado' in cambios else 'EDITAR'
    texto = '; '.join(f'{k}: {antes[k] or "vacío"} → {despues[k] or "vacío"}' for k in cambios) or 'sin cambios'
    vinculo = getattr(cuenta, 'vinculo_empresa', None)
    return {'accion': accion, 'objeto_id': cuenta.pk, 'empresa': vinculo.empresa if vinculo else None,
            'detalle': f'{despues["nombre"] or cuenta.username} · {texto}'}


class ListaUsuariosView(ListCreateAPIView):
    def perform_create(self, serializer):
        cuenta = serializer.save()
        vinculo = getattr(cuenta, 'vinculo_empresa', None)
        self.request._request.auditoria = {
            'objeto_id': cuenta.pk, 'empresa': vinculo.empresa if vinculo else None,
            'detalle': f'{cuenta.get_full_name() or cuenta.username} · rol: {rol_de(cuenta)}'}

    permission_classes = [
        IsAuthenticated,
        PuedeGestionarUsuarios,
    ]

    def get_serializer_class(self):
        if self.request.method == 'POST':
            return CrearUsuarioSerializer
        return UsuarioSerializer

    def get_queryset(self):
        usuarios = (
            User.objects
            .prefetch_related('groups')
            .select_related('vinculo_empresa__empresa')
            .order_by('id')
        )
        return usuarios_visibles(usuarios, self.request.user)


from rest_framework.generics import RetrieveUpdateAPIView
from .serializers import EditarUsuarioSerializer


class DetalleUsuarioView(RetrieveUpdateAPIView):
    @transaction.atomic
    def update(self, request, *args, **kwargs):
        antes = resumen_cuenta(self.get_object())
        respuesta = super().update(request, *args, **kwargs)
        cuenta = User.objects.select_related('vinculo_empresa__empresa').get(pk=kwargs['pk'])
        # RF_12 CA1 (B-20): la bitácora indica qué cambió, no solo que hubo una edición.
        request._request.auditoria = detalle_cambios(antes, resumen_cuenta(cuenta), cuenta)
        return respuesta
    serializer_class = EditarUsuarioSerializer

    permission_classes = [
        IsAuthenticated,
        PuedeGestionarUsuarios,
    ]

    http_method_names = [
        'get',
        'patch',
        'head',
        'options',
    ]

    def get_queryset(self):
        usuarios = (
            User.objects
            .prefetch_related('groups')
            .select_related('vinculo_empresa__empresa')
            .order_by('id')
        )

        usuarios = usuarios_visibles(usuarios, self.request.user)
        if self.request.method == 'PATCH':
            return usuarios.select_for_update(of=('self',))
        return usuarios
