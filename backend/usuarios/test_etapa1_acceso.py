"""Etapa 1 de la hoja de ruta: bloqueo por persona, clave inicial, sesiones y auditoría (B-01, B-02, B-05, B-20)."""
from datetime import timedelta
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.core.cache import cache
from django.test import RequestFactory, override_settings
from django.utils import timezone
from rest_framework.test import APITestCase

from operacion.models import Bitacora

from .models import ClaveInicial, Empresa, IntentosAcceso, VinculoEmpresa
from .red import ip_cliente


@override_settings(PASSWORD_HASHERS=['django.contrib.auth.hashers.MD5PasswordHasher'])
class Base(APITestCase):
    correo = 'persona@etapa1.test'
    clave_a, clave_b = 'Montaje2026Norte', 'Faena2026Sur'

    def setUp(self):
        cache.clear()
        self.a = Empresa.objects.create(razon_social='Empresa A', rut='12345678-5', contacto='A')
        self.b = Empresa.objects.create(razon_social='Empresa B', rut='11111111-1', contacto='B')
        self.ua = self.cuenta('persona_a', self.a, self.clave_a)
        self.ub = self.cuenta('persona_b', self.b, self.clave_b)

    def cuenta(self, username, empresa, clave, rol='Supervisor', correo=None, rut='22222222-2'):
        correo = correo or self.correo
        u = get_user_model().objects.create_user(username, email=correo, password=clave, first_name=username)
        u.groups.add(Group.objects.get(name=rol))
        VinculoEmpresa.objects.create(usuario=u, empresa=empresa, rut=rut, correo=correo)
        return u

    def entrar(self, clave, correo=None, **datos):
        return self.client.post('/api/auth/login/', {'email': correo or self.correo, 'password': clave, **datos}, format='json')

    def con(self, access):
        self.client.credentials(HTTP_AUTHORIZATION='Bearer ' + access)


class BloqueoPorPersonaTests(Base):
    def test_no_se_elude_con_la_cuenta_de_otra_empresa(self):
        for _ in range(5):
            self.assertEqual(self.entrar('incorrecta').status_code, 401)
        for clave in (self.clave_a, self.clave_b):
            r = self.entrar(clave)
            self.assertEqual((r.status_code, r.data.get('codigo')), (401, 'cuenta_bloqueada'))

    def test_alternar_empresas_no_reparte_los_intentos(self):
        for i in range(5):
            self.entrar('incorrecta', rut_empresa=(self.a if i % 2 else self.b).rut)
        self.assertEqual(self.entrar(self.clave_b, rut_empresa=self.b.rut).data.get('codigo'), 'cuenta_bloqueada')

    def test_conocer_la_clave_de_una_empresa_no_reinicia_los_intentos_de_la_otra(self):
        for _ in range(4):
            self.entrar('incorrecta')
        self.assertEqual(self.entrar(self.clave_a).status_code, 200)
        self.entrar('incorrecta')
        self.assertEqual(self.entrar(self.clave_b).data.get('codigo'), 'cuenta_bloqueada')

    def test_los_fallos_antiguos_de_otra_cuenta_caducan_al_ingresar(self):
        for _ in range(4):
            self.entrar('incorrecta')
        with patch('usuarios.acceso_correo.timezone.now', return_value=timezone.now() + timedelta(minutes=16)):
            self.assertEqual(self.entrar(self.clave_a).status_code, 200)
        self.assertEqual(set(IntentosAcceso.objects.values_list('fallidos', flat=True)), {0})

    @override_settings(LIMITE_INGRESOS_FALLIDOS='3/min')
    def test_limite_de_fallos_por_direccion_sin_afectar_ingresos_correctos(self):
        for _ in range(5):
            self.assertEqual(self.entrar(self.clave_a).status_code, 200)
        for i in range(3):
            self.assertEqual(self.entrar('x', correo=f'nadie{i}@x.test').status_code, 401)
        self.assertEqual(self.entrar('x', correo='nadie9@x.test').status_code, 429)
        # La dirección que escribe el propio cliente no sirve para eludirlo.
        r = self.client.post('/api/auth/login/', {'email': 'n@x.test', 'password': 'x'}, format='json',
                             HTTP_X_FORWARDED_FOR='9.9.9.9, 127.0.0.1')
        self.assertEqual(r.status_code, 429)


class SesionTests(Base):
    def test_cambiar_la_clave_cierra_las_demas_sesiones(self):
        otra, actual = self.entrar(self.clave_a).data, self.entrar(self.clave_a).data
        self.con(actual['access'])
        r = self.client.post('/api/auth/cambiar-clave/', {'clave_actual': self.clave_a, 'clave_nueva': 'Nueva2026Este'})
        self.assertEqual(r.status_code, 200, r.data)
        self.con(r.data['access'])
        self.assertEqual(self.client.get('/api/auth/yo/').status_code, 200)
        self.con(otra['access'])
        self.assertEqual(self.client.get('/api/auth/yo/').status_code, 401)
        self.client.credentials()
        self.assertEqual(self.client.post('/api/auth/refresh/', {'refresh': otra['refresh']}).status_code, 401)
        self.assertEqual(self.client.post('/api/auth/refresh/', {'refresh': r.data['refresh']}).status_code, 200)
        self.assertTrue(Bitacora.objects.filter(accion='CAMBIAR_CLAVE', usuario=self.ua).exists())

    def test_salir_impide_renovar(self):
        t = self.entrar(self.clave_a).data
        nuevo = self.client.post('/api/auth/refresh/', {'refresh': t['refresh']}).data
        self.client.post('/api/auth/salir/', {'refresh': nuevo['refresh']})
        for refresh in (t['refresh'], nuevo['refresh']):
            self.assertEqual(self.client.post('/api/auth/refresh/', {'refresh': refresh}).status_code, 401)

    def test_restablecer_por_correo_cierra_sesiones_y_quita_la_clave_inicial(self):
        from .recuperacion_clave import SELLO, default_token_generator, signing
        ClaveInicial.objects.create(usuario=self.ua)
        t = self.entrar(self.clave_a).data
        solicitud = signing.dumps({'uid': str(self.ua.pk), 'token': default_token_generator.make_token(
            get_user_model().objects.get(pk=self.ua.pk))}, salt=SELLO)
        r = self.client.post('/api/auth/restablecer/', {'solicitud': solicitud, 'password': 'Nueva2026Oeste'})
        self.assertEqual(r.status_code, 200, r.data)
        self.assertFalse(ClaveInicial.objects.exists())
        self.assertEqual(self.client.post('/api/auth/refresh/', {'refresh': t['refresh']}).status_code, 401)
        self.assertTrue(Bitacora.objects.filter(accion='RESTABLECER_CLAVE', usuario=self.ua).exists())


class ClaveInicialEnApiTests(Base):
    def test_la_api_rechaza_todo_hasta_cambiar_la_clave(self):
        ClaveInicial.objects.create(usuario=self.ua)
        self.con(self.entrar(self.clave_a).data['access'])
        self.assertTrue(self.client.get('/api/auth/yo/').data['debe_cambiar_clave'])
        for ruta in ('documentos', 'registros', 'trabajadores', 'servicios', 'formatos', 'calendario', 'cumplimiento'):
            r = self.client.get(f'/api/{ruta}/')
            self.assertEqual((r.status_code, r.data.get('codigo')), (403, 'cambiar_clave'), ruta)
        self.assertEqual(self.client.post('/api/registros/', {}, format='json').status_code, 403)
        r = self.client.post('/api/auth/cambiar-clave/', {'clave_actual': self.clave_a, 'clave_nueva': 'Nueva2026Este'})
        self.con(r.data['access'])
        self.assertEqual(self.client.get('/api/documentos/').status_code, 200)


class AuditoriaTests(Base):
    def test_el_cambio_de_rol_indica_el_anterior_y_el_nuevo(self):
        admin = get_user_model().objects.create_superuser('raiz', 'raiz@x.test', 'x')
        self.client.force_authenticate(admin)
        self.assertEqual(self.client.patch(f'/api/usuarios/{self.ua.pk}/', {'rol': 'Prevencionista'}, format='json').status_code, 200)
        b = Bitacora.objects.first()
        self.assertEqual((b.accion, b.objeto_id, b.empresa), ('CAMBIAR_ROL', str(self.ua.pk), self.a))
        self.assertIn('Supervisor → Prevencionista', b.detalle)
        self.client.patch(f'/api/usuarios/{self.ua.pk}/', {'is_active': False}, format='json')
        self.assertEqual(Bitacora.objects.first().accion, 'CAMBIAR_ESTADO')

    def test_ip_real_detras_del_proxy(self):
        def ip(xff=None):
            return ip_cliente(RequestFactory().get('/', REMOTE_ADDR='10.0.0.2', **({'HTTP_X_FORWARDED_FOR': xff} if xff else {})))
        self.assertEqual(ip(), '10.0.0.2')
        self.assertEqual(ip('200.1.2.3'), '200.1.2.3')
        self.assertEqual(ip('6.6.6.6, 200.1.2.3'), '200.1.2.3')
        self.assertEqual(ip('no-es-ip'), '10.0.0.2')


class AutoriaTests(Base):
    def test_no_acepta_un_registro_pendiente_de_otra_cuenta(self):
        self.con(self.entrar(self.clave_a).data['access'])
        r = self.client.post('/api/registros/', {'empresa_id': self.a.pk, 'usuario_id': self.ub.pk}, format='json')
        self.assertEqual(r.status_code, 409, r.data)
        r = self.client.post('/api/registros/', {'empresa_id': self.a.pk, 'usuario_id': self.ua.pk}, format='json')
        self.assertEqual(r.status_code, 404)  # Pasa el control de autoría y sigue a buscar el formato.
