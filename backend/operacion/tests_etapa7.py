"""Etapa 7: parámetros inválidos (B-34), carga de formatos (B-38) y HTTPS detrás del proxy (B-27)."""
import os
import subprocess
import sys
import traceback
from io import StringIO
from unittest.mock import patch

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import CommandError, call_command
from django.db import connection, transaction
from django.test import TestCase, override_settings
from django.test.utils import CaptureQueriesContext
from django.urls import URLPattern, get_resolver
from rest_framework_simplejwt.tokens import RefreshToken

from usuarios.management.commands.cargar_demo import CLAVE_DEMO
from usuarios.models import Documento, Empresa

from .api import carpeta_de_empresa
from .models import Capacitacion, CarpetaBase, Formato, Registro, Requisito, Servicio, TareaProgramada, TrabajadorNomina
from .pdf_registro import generar_pdf
from .tests import PDF, PNG
from .tests_etapa5 import PREGUNTAS, Etapa5

# Lo que puede llegar mal escrito: texto, número enorme o negativo, carácter nulo, lista y objeto.
MALOS = ('abc', 10 ** 30, 'x' * 6000, 'a\x00b', [1], {'a': 1}, None, True)


def rutas_api(patrones=None, prefijo=''):
    for p in patrones if patrones is not None else get_resolver().url_patterns:
        ruta = prefijo + str(p.pattern)
        if isinstance(p, URLPattern):
            if ruta.startswith('api/'):
                yield '/' + ruta.replace('^', '').replace('$', ''), p.callback
        else:
            yield from rutas_api(p.url_patterns, ruta)


class ParametrosInvalidosTests(Etapa5):
    """Ningún dato mal escrito puede terminar en un error 500."""
    def setUp(self):
        super().setUp()
        self.client.raise_request_exception = False
        self.client.force_authenticate(self.admin)

    def sin_falla(self, metodo, url, datos=None):
        # Cada solicitud se deshace: así todas parten de los mismos datos.
        with transaction.atomic():
            r = getattr(self.client, metodo)(url, datos, **({'format': 'json'} if metodo != 'get' else {}))
            transaction.set_rollback(True)
        if r.status_code >= 500:
            origen = traceback.extract_tb(r.exc_info[2])[-1] if r.exc_info else ''
            self.fallas.add(f'{metodo.upper()} {url} · {r.exc_info and r.exc_info[1]!r:.120} · {origen and origen.name}:{origen and origen.lineno}')
        return r

    def test_consultas(self):
        self.fallas = set()
        parametros = ('empresa', 'servicio', 'trabajador', 'desde', 'hasta', 'fecha', 'pagina', 'tamano', 'estado', 'nivel', 'usuario',
                      'accion', 'carpeta', 'departamento', 'tipo')
        rutas = [r for r, _ in rutas_api() if '<' not in r]
        self.assertGreater(len(rutas), 20)
        for ruta in rutas:
            for malo in ('-1', '9' * 30, '2026-99-99'):
                self.sin_falla('get', ruta, {p: malo for p in parametros})
            for p in parametros:
                self.sin_falla('get', ruta, {p: 'a\x00b' if p in ('usuario', 'accion', 'estado') else 'abc'})
        self.assertEqual(self.fallas, set())
        for ruta in ('documentos', 'trabajadores', 'bitacora', 'requisitos', 'registros', 'cierres'):
            p = {'pagina' if ruta == 'registros' else 'servicio' if ruta in ('trabajadores', 'cierres') else 'empresa': 'abc'}
            r = self.client.get(f'/api/{ruta}/', p)
            self.assertEqual(r.status_code, 400, (ruta, r.data))
            self.assertIn('detail', r.data)

    # En tres partes, para que puedan correr en paralelo.
    def test_cuerpos_a(self):
        self.probar_cuerpos(0)

    def test_cuerpos_b(self):
        self.probar_cuerpos(1)

    def test_cuerpos_c(self):
        self.probar_cuerpos(2)

    def probar_cuerpos(self, parte):
        self.fallas = set()
        e, f = self.empresa.pk, Formato.objects.get(codigo='SC-PRP-CHA-01')
        registro = {'formato_id': f.pk, 'version': f.versiones.last().version, 'empresa_id': e, 'servicio_id': self.faena.pk, 'corrige': None,
                    'valores': {'tema': 'Uso de EPP', 'asistentes': [{'trabajador': self.uno.pk, 'firma': PNG}], 'foto': [PNG], 'firma_supervisor': PNG},
                    'automaticos': {'fecha': self.hoy.isoformat()}, 'usuario_id': self.admin.pk, 'enviado': None, 'id_cliente': None}
        r = self.client.post('/api/registros/', registro, format='json')
        self.assertEqual(r.status_code, 201, r.data)
        carpeta = carpeta_de_empresa(self.empresa, 'PRP', 'Contratos')
        documento, negativa = Documento.objects.first(), self.llenar('SC-PRP-NEG-01', {
            'trabajador': self.uno.pk, 'tarea': 'Izaje', 'riesgo': 'Viento', 'firma_trabajador': PNG}, rol='Prevencionista')
        self.client.force_authenticate(self.admin)
        self.assertEqual(negativa.status_code, 201, negativa.data)
        capacitacion = Capacitacion.objects.first()
        formato = {'codigo': 'SC-PRP-ZZZ-01', 'codigo_ref': '', 'nombre': 'N', 'departamento': 'PRP', 'carpeta_id': CarpetaBase.objects.first().pk,
                   'ola': 1, 'captura': ['F'], 'frecuencia': 'DIARIA', 'hora_limite': '08:00', 'llena': '', 'firma': '', 'valida': '', 'evidencia': ''}
        requisito = {'empresa_id': e, 'mandante': 'M', 'nombre': 'N', 'tipo_documento': 'T', 'dias_aviso': 30, 'vigencia_dias': None,
                     'departamento': 'ADM', 'alcance': 'EMPRESA', 'obligatorio': True}
        faena = {'empresa_id': e, 'nombre': 'F', 'mandante': 'M', 'lugar': 'L', 'fecha_inicio': '2026-12-01', 'fecha_termino': '2026-12-30'}
        persona = {'servicio_id': self.faena.pk, 'nombre': 'P', 'rut': '12345678-5', 'cargo': 'C', 'activo': True, 'fecha_ingreso': None}
        tarea = TareaProgramada.objects.first()
        casos = [
            ('post', '/api/registros/', registro),
            ('post', f"/api/registros/{r.data['id']}/validacion/", {'estado': 'RECHAZADO', 'motivo': 'm', 'firma': PNG}),
            ('post', '/api/documentos/', {'empresa_id': e, 'nombre': 'D', 'carpeta': carpeta.pk, 'archivos': [PDF], 'servicio_id': self.faena.pk,
                                          'trabajador': '', 'tipo': 'F30', 'fecha_documento': '2026-12-01', 'fecha_vencimiento': None}),
            ('post', '/api/documentos/carga-masiva/', {'empresa_id': e, 'carpeta_id': carpeta.pk, 'tipo': 'F30', 'fecha_vencimiento': None,
                                                       'servicio_id': self.faena.pk, 'trabajador': '', 'archivos': [{'nombre': 'a.pdf', 'contenido': PDF}]}),
            ('post', '/api/carpetas/', {'empresa_id': e, 'nombre': 'C', 'departamento': 'PRP'}),
            ('patch', f'/api/carpetas/{carpeta.pk}/', {'empresa_id': e, 'nombre': 'C'}),
            ('post', '/api/formatos/', formato), ('patch', f'/api/formatos/{f.pk}/', formato),
            ('post', f'/api/formatos/{f.pk}/versiones/', {'campos': [{'id': 'a', 'etiqueta': 'A', 'tipo': 'texto'}], 'autor': 'x'}),
            ('post', f'/api/formatos/{f.pk}/estado/', {'estado': 'PUBLICADO'}),
            ('post', '/api/requisitos/', requisito), ('patch', f'/api/requisitos/{Requisito.objects.first().pk}/', requisito),
            ('post', '/api/servicios/', faena), ('patch', f'/api/servicios/{self.faena.pk}/', faena),
            ('post', '/api/trabajadores/', persona), ('patch', f'/api/trabajadores/{self.dos.pk}/', persona),
            ('post', '/api/asignaciones/', {'servicio_id': self.faena.pk, 'usuario_id': self.admin.pk}),
            ('post', '/api/tareas-programadas/', {'servicio_id': self.faena.pk, 'formato_id': f.pk, 'frecuencia': 'DIARIA', 'fecha_inicio': '2026-12-01',
                                                  'fecha_fin': None, 'hora': '09:00', 'responsable': 'SUPERVISOR', 'cargos': [], 'documentos': [], 'procedimiento': ''}),
            ('post', '/api/capacitaciones/', {'empresa_id': e, 'tema': 'T', 'contenido': 'C', 'preguntas': PREGUNTAS, 'puntaje_minimo': 70}),
            ('patch', f'/api/capacitaciones/{capacitacion.pk}/', {'activa': True}),
            ('patch', f'/api/documentos/{documento.pk}/', {'nombre': 'D', 'servicio_id': self.faena.pk, 'trabajador': self.uno.pk, 'tipo': 'F30',
                                                           'fecha_vencimiento': '2026-12-30', 'fecha_documento': '2026-12-01'}),
            ('post', f'/api/documentos/{documento.pk}/observaciones/', {'texto': 'x', 'actualizar_hasta': '2026-12-30'}),
            ('post', f"/api/registros/{negativa.data['id']}/resolucion/", {'decision': 'DETENIDA', 'evaluacion': 'e', 'medidas': 'm', 'firma': PNG}),
            ('post', '/api/usuarios/', {'first_name': 'A', 'last_name': 'B', 'email': 'a@b.test', 'rol': 'Supervisor', 'rut': '12345678-5', 'empresa_id': e}),
            ('patch', f"/api/usuarios/{self.cuentas['Revisor'].pk}/", {'first_name': 'A', 'email': 'c@b.test', 'rol': 'Revisor', 'rut': '12345678-5',
                                                                      'empresa_id': e, 'is_active': True}),
            ('post', '/api/empresas/', {'razon_social': 'X', 'rut': '96543210-8', 'contacto': 'c', 'telefono': '', 'activa': True}),
            ('patch', f'/api/empresas/{e}/', {'razon_social': 'X', 'rut': '96543210-8', 'contacto': 'c', 'telefono': '', 'activa': True}),
            ('post', '/api/auth/login/', {'email': 'x@x.test', 'password': 'x', 'empresa_rut': '76111222-8', 'seleccion': ''}),
            ('post', '/api/auth/refresh/', {'refresh': 'x'}), ('post', '/api/auth/salir/', {'refresh': 'x'}),
            ('post', '/api/auth/cambiar-empresa/', {'seleccion': 'x'}), ('post', '/api/auth/recuperar/', {'email': 'x@x.test', 'empresa_rut': '76111222-8'}),
            ('post', '/api/auth/restablecer/', {'solicitud': 'x', 'token': 'x', 'nueva': 'x'}),
            ('post', '/api/auth/verificar-restablecimiento/', {'solicitud': 'x', 'token': 'x'}),
            ('post', '/api/cierres/', {'servicio_id': self.faena.pk, 'fecha': self.hoy.isoformat(), 'estado': 'COMPLETO', 'observaciones': 'x', 'firma': PNG, 'pendientes': []}),
        ]
        for metodo, url, datos in casos[parte::3]:
            self.assertNotEqual(self.sin_falla(metodo, url, datos).status_code, 404, url)
            for clave in datos:
                for malo in MALOS:
                    self.sin_falla(metodo, url, {**datos, clave: malo})
            for clave in ('fecha', 'momento', 'hora') if 'automaticos' in datos else ():
                for malo in MALOS:
                    self.sin_falla(metodo, url, {**datos, 'automaticos': {clave: malo}})
            for cuerpo in ([1], 'x', 3):
                if self.sin_falla(metodo, url, cuerpo).status_code not in (400, 429, 500) and 'salir' not in url:
                    self.fallas.add(f'{url} acepta {cuerpo!r}')
        for clave in list(registro['valores'])[parte::3]:
            for malo in (*MALOS, [{'trabajador': [1], 'firma': 3}], [None]):
                self.sin_falla('post', '/api/registros/', {**registro, 'valores': {**registro['valores'], clave: malo}})
        self.assertEqual(self.fallas, set())

    def test_mensajes(self):
        f = Formato.objects.get(codigo='SC-PRP-CHA-01')
        r = self.client.patch(f'/api/formatos/{f.pk}/', {'departamento': 'NADA'}, format='json')
        self.assertEqual(r.status_code, 400)
        f.refresh_from_db()
        self.assertEqual(f.departamento, 'PRP')
        self.assertEqual(self.client.patch(f'/api/formatos/{f.pk}/', {'nombre': 'Charla'}, format='json').status_code, 200)
        r = self.client.post('/api/documentos/carga-masiva/', {
            'empresa_id': self.empresa.pk, 'carpeta_id': carpeta_de_empresa(self.empresa, 'PRP', 'Contratos').pk, 'tipo': 'F30',
            'archivos': [SimpleUploadedFile('grande.pdf', b'%PDF-1.4' + b'0' * (10 * 1024 * 1024))]}, format='multipart')
        self.assertIn('10 MB', str(r.data))
        self.assertNotIn('20 MiB', str(r.data))

    def test_un_texto_muy_largo_no_impide_el_pdf(self):
        largo = 'Se detiene el izaje por viento y se revisa el área. ' * 200
        n = self.llenar('SC-PRP-NEG-01', {'trabajador': self.uno.pk, 'tarea': 'Izaje', 'riesgo': largo, 'firma_trabajador': PNG}, rol='Prevencionista')
        r = self.client.post(f"/api/registros/{n.data['id']}/resolucion/", {'decision': 'REANUDADA', 'evaluacion': largo, 'medidas': largo, 'firma': PNG}, format='json')
        self.assertIn(r.status_code, (200, 201), r.data)
        self.assertTrue(generar_pdf(Registro.objects.get(pk=n.data['id'])).startswith(b'%PDF'))

    def test_una_falla_del_programa_no_se_disfraza_de_error_de_datos(self):
        from config.api_errores import manejar
        self.assertIsNone(manejar(ValueError('otra cosa'), {}))
        self.assertIsNone(manejar(TypeError("'NoneType' object is not iterable"), {}))


class RendimientoTests(Etapa5):
    def test_las_listas_no_consultan_la_base_por_cada_fila(self):
        """RNF_05: antes, cada documento o registro volvía a preguntar el rol de la persona."""
        cuenta = self.cuentas['Administrador del cliente']
        self.client.force_authenticate(None)
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {RefreshToken.for_user(cuenta).access_token}')
        carpeta = carpeta_de_empresa(self.empresa, 'PRP', 'Contratos')
        f = Formato.objects.get(codigo='SC-PRP-CHA-01')

        def consultas(ruta):
            with CaptureQueriesContext(connection) as q:
                self.assertEqual(self.client.get(ruta).status_code, 200)
            return len(q)

        def crear(n):
            for i in range(n):
                Documento.objects.create(carpeta=carpeta, nombre=f'D{i}', tipo='F30', fecha_documento=self.hoy, cargado_por=self.admin)
                Registro.objects.create(formato=f, version=1, empresa=self.empresa, servicio=self.faena, usuario=self.admin, valores={}, automaticos={})
        rutas = ('/api/documentos/', '/api/registros/', '/api/alertas/', '/api/cumplimiento/?nivel=panel')
        crear(2)
        antes = [consultas(r) for r in rutas]
        crear(15)
        self.assertEqual([consultas(r) for r in rutas], antes)


class CargarFormatosTests(TestCase):
    def cargar(self, comando='cargar_formatos'):
        salida = StringIO()
        call_command(comando, stdout=salida)
        return salida.getvalue()

    def test_carga_solo_los_formatos(self):
        Empresa.objects.create(razon_social='Real', rut='76111222-8', contacto='c')
        self.assertIn('Formatos creados: 27', self.cargar())
        self.assertEqual(Formato.objects.count(), 27)
        self.assertTrue(Formato.objects.get(codigo='SC-PRP-CHA-01').versiones.exists())
        for modelo in (Servicio, TrabajadorNomina, Requisito, TareaProgramada, Registro):
            self.assertFalse(modelo.objects.exists(), modelo)
        self.assertEqual(get_user_model().objects.count(), 0)

    def test_repetirlo_no_pisa_los_cambios_de_la_administracion(self):
        self.cargar()
        f = Formato.objects.get(codigo='SC-PRP-CHA-01')
        f.nombre, f.estado = 'Charla de la mañana', 'BORRADOR'
        f.save()
        Formato.objects.filter(codigo='SC-PRP-AST-01').delete()
        for comando in ('cargar_formatos', 'cargar_operacion_demo'):
            self.cargar(comando)
            f.refresh_from_db()
            self.assertEqual((f.nombre, f.estado, f.versiones.count()), ('Charla de la mañana', 'BORRADOR', 1))
        self.assertEqual(Formato.objects.count(), 27)


@override_settings(SECURE_SSL_REDIRECT=True, SECURE_PROXY_SSL_HEADER=('HTTP_X_FORWARDED_PROTO', 'https'))
class HttpsTests(TestCase):
    """B-27: con el protocolo que informa el proxy, la API responde sin redirigir."""
    def test_sin_redireccion_repetida(self):
        self.assertEqual(self.client.get('/api/auth/yo/', HTTP_X_FORWARDED_PROTO='https').status_code, 401)
        self.assertEqual(self.client.get('/api/auth/yo/', HTTP_X_FORWARDED_PROTO='http').status_code, 301)

    def test_no_se_publica_con_la_clave_de_ejemplo(self):
        """RNF_01: la clave de .env.example está en el repositorio."""
        def cargar(clave):
            entorno = {**os.environ, 'DJANGO_HTTPS': 'true', 'DJANGO_SECRET_KEY': clave}
            return subprocess.run([sys.executable, '-c', 'import config.settings'], cwd=settings.BASE_DIR, env=entorno, capture_output=True, text=True)
        mala = cargar('cambiar-por-una-clave-larga-y-aleatoria')
        self.assertNotEqual(mala.returncode, 0)
        self.assertIn('DJANGO_SECRET_KEY', mala.stderr)
        self.assertEqual(cargar('otra-clave-propia-0123456789').returncode, 0)

    def test_la_demo_publicada_exige_una_clave_propia(self):
        """RNF_01: la contraseña de las cuentas ficticias está en el repositorio."""
        usuarios = get_user_model().objects
        with patch.dict(os.environ, {'DJANGO_HTTPS': 'true', 'SANTIAPP_CLAVE_DEMO': ''}):
            with self.assertRaisesMessage(CommandError, 'SANTIAPP_CLAVE_DEMO'):
                call_command('cargar_demo', stdout=StringIO())
        self.assertFalse(usuarios.filter(username='admin_santi').exists())
        with patch.dict(os.environ, {'DJANGO_HTTPS': 'true', 'SANTIAPP_CLAVE_DEMO': 'Otra-Clave-77'}):
            call_command('cargar_demo', stdout=StringIO())
        cuenta = usuarios.get(username='admin_santi')
        self.assertTrue(cuenta.check_password('Otra-Clave-77'))
        self.assertFalse(cuenta.check_password(CLAVE_DEMO))
