"""RF_12 CA1: audita los cambios de configuración que no pasan por las vistas de operación.

Registra en la bitácora toda escritura exitosa (POST, PATCH, PUT, DELETE) sobre usuarios, roles,
empresas, carpetas y formatos, incluidas las rutas documentales heredadas (H-20)."""
import re

RUTAS = (
    (re.compile(r'^/api/(?:empresas/\d+/)?usuarios/(\d+)?'), 'usuario'),
    (re.compile(r'^/api/empresas/(\d+)?/?$'), 'empresa'),
    (re.compile(r'^/api/carpetas/(\d+)?'), 'carpeta'),
    (re.compile(r'^/api/formatos/(\d+)?'), 'formato'),
    (re.compile(r'^/api/empresas/\d+/departamentos/'), 'documento_heredado'),
)
ACCION = {'POST': 'CREAR', 'PATCH': 'EDITAR', 'PUT': 'EDITAR', 'DELETE': 'ELIMINAR'}


class AuditoriaMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        respuesta = self.get_response(request)
        if request.method in ACCION and 200 <= respuesta.status_code < 300:
            for patron, objeto in RUTAS:
                m = patron.match(request.path)
                if m:
                    self._registrar(request, objeto, m.group(1) if m.groups() else '')
                    break
        return respuesta

    def _registrar(self, request, objeto, objeto_id):
        usuario = getattr(request, 'user', None)
        if usuario is None or not usuario.is_authenticated:
            return
        from .api_ea3 import auditar
        accion = ACCION[request.method]
        if objeto == 'formato' and request.path.rstrip('/').endswith(('versiones', 'estado')):
            accion = 'VERSIONAR' if request.path.rstrip('/').endswith('versiones') else 'CAMBIAR_ESTADO'
        # La vista puede precisar qué cambió (por ejemplo, el rol anterior y el nuevo).
        datos = {'accion': accion, 'objeto_id': objeto_id or '', 'detalle': request.path, 'empresa': None,
                 **getattr(request, 'auditoria', {})}
        auditar(request, datos['accion'], objeto, datos['objeto_id'], datos['detalle'], datos['empresa'])
