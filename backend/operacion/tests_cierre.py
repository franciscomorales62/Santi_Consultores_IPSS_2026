"""Pruebas del cierre EA3: correcciones del informe de brechas (H-01 a H-22) y RF_09, RF_14, RF_15, RF_16."""
import base64
import io
import os
from datetime import date, timedelta
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.core import mail
from django.core.cache import cache
from django.test import override_settings
from PIL import Image
from rest_framework.test import APITestCase

from usuarios.models import VinculoEmpresa

from .models import AsignacionServicio, CierreDiario, Formato, Registro, Servicio, TareaProgramada, TrabajadorNomina
from .reglas import corregir_prueba, error_firma, validar_registro
from .tests import PNG, Base


def png(color=(0, 0, 0, 0), tamano=(60, 20)):
    b = io.BytesIO()
    Image.new('RGBA', tamano, color).save(b, 'PNG')
    return 'data:image/png;base64,' + base64.b64encode(b.getvalue()).decode()


class FirmaCanvasTests(APITestCase):
    """RF_10 (firma dibujada en canvas) · H-01."""

    def test_rechaza_lienzo_vacio_transparente_o_blanco(self):
        self.assertIn('vacía', error_firma(png()))
        self.assertIn('vacía', error_firma(png((255, 255, 255, 255))))

    def test_rechaza_lo_que_no_es_png_y_acepta_trazo(self):
        self.assertIn('PNG', error_firma('data:image/jpeg;base64,AAAA'))
        self.assertIn('válida', error_firma('data:image/png;base64,no-es-base64!!'))
        self.assertIsNone(error_firma(PNG))

    def test_validacion_del_registro_usa_la_regla(self):
        campos = [{'id': 'f', 'etiqueta': 'F', 'tipo': 'firma', 'obligatorio': True}]
        self.assertEqual(validar_registro(campos, {'f': png()}), {'f': 'La firma está vacía: dibuja tu firma'})
        self.assertEqual(validar_registro(campos, {'f': PNG}), {})


class PruebaRF09Tests(APITestCase):
    campo = {'id': 'p', 'tipo': 'prueba', 'puntaje_minimo': 70,
             'preguntas': [{'texto': 'a', 'opciones': ['x', 'y'], 'correcta': 0},
                           {'texto': 'b', 'opciones': ['x', 'y'], 'correcta': 1},
                           {'texto': 'c', 'opciones': ['x', 'y'], 'correcta': 1}]}

    def test_puntaje_y_aprobacion_en_el_servidor(self):
        self.assertEqual(corregir_prueba(self.campo, {'0': 0, '1': 1, '2': 1})['aprobado'], True)
        r = corregir_prueba(self.campo, {'0': 0, '1': 0, '2': 0})
        self.assertEqual((r['puntaje'], r['aprobado']), (33, False))

    def test_exige_responder_todo(self):
        self.assertEqual(validar_registro([{**self.campo, 'obligatorio': True}], {'p': {'0': 0}}),
                         {'p': 'Responde todas las preguntas'})


class RegistrosCierreTests(Base):
    def setUp(self):
        super().setUp()
        self.servicio = Servicio.objects.filter(empresa=self.empresa).first()
        self.nomina = list(TrabajadorNomina.objects.filter(empresa=self.empresa)[:2])
        self.ajena = TrabajadorNomina.objects.filter(empresa=self.otra).first()
        self.charla = Formato.objects.get(codigo='SC-PRP-CHA-01')

    def valores_charla(self, asistentes):
        return {'tema': 'Uso de EPP', 'asistentes': [{'trabajador': t, 'firma': PNG} for t in asistentes],
                'foto': [PNG], 'firma_supervisor': PNG}

    def enviar(self, valores, formato=None, rol='Supervisor', **extra):
        self.como(rol)
        f = formato or self.charla
        return self.client.post('/api/registros/', {
            'formato_id': f.pk, 'version': f.versiones.order_by('-version').first().version, 'empresa_id': self.empresa.pk,
            'valores': valores, 'automaticos': {'fecha': '2026-12-20'}, **extra}, format='json')

    def test_h06_rechaza_trabajadores_de_otra_empresa(self):
        r = self.enviar(self.valores_charla([self.ajena.pk]))
        self.assertEqual(r.status_code, 400)
        self.assertIn('nómina', str(r.data))

    def test_h12_rechaza_asistentes_duplicados(self):
        t = self.nomina[0].pk
        r = self.enviar(self.valores_charla([t, t]))
        self.assertEqual(r.status_code, 400)
        self.assertIn('ya está en la lista', str(r.data))

    def test_h09_validacion_unica(self):
        rid = self.enviar(self.valores_charla([self.nomina[0].pk])).data['id']
        self.como('Prevencionista')
        url = f'/api/registros/{rid}/validacion/'
        self.assertEqual(self.client.post(url, {'estado': 'APROBADO'}).status_code, 200)
        self.assertEqual(self.client.post(url, {'estado': 'RECHAZADO', 'motivo': 'x'}).status_code, 409)

    def test_h07_huella_guardada_detecta_alteraciones(self):
        rid = self.enviar(self.valores_charla([self.nomina[0].pk])).data['id']
        self.como('Prevencionista')
        r = self.client.get(f'/api/registros/{rid}/verificar/').data
        self.assertTrue(r['integro'])
        self.assertEqual(len(r['hash_guardado']), 64)
        Registro.objects.filter(pk=rid).update(valores={'tema': 'alterado'})
        r = self.client.get(f'/api/registros/{rid}/verificar/').data
        self.assertFalse(r['integro'])
        self.assertNotEqual(r['hash_guardado'], r['hash_actual'])

    def test_h03_asocia_la_faena_asignada_y_el_calendario_la_marca_cumplida(self):
        sup = self.cuentas['Supervisor']
        AsignacionServicio.objects.get_or_create(usuario=sup, servicio=self.servicio)
        TareaProgramada.objects.all().delete()
        TareaProgramada.objects.create(servicio=self.servicio, formato=self.charla, frecuencia='DIARIA',
                                       fecha_inicio=date.today() - timedelta(days=1))
        self.como('Supervisor')
        self.assertEqual(self.client.get('/api/auth/yo/').data['servicio_id'], self.servicio.pk)
        r = self.enviar(self.valores_charla([self.nomina[0].pk]))
        self.assertEqual(r.data['servicio_id'], self.servicio.pk)
        hoy = date.today().isoformat()
        eventos = self.client.get(f'/api/calendario/?desde={hoy}&hasta={hoy}').data
        self.assertEqual([e['estado'] for e in eventos], ['CUMPLIDA'])

    def test_rf16_id_cliente_no_duplica_al_sincronizar(self):
        v = self.valores_charla([self.nomina[0].pk])
        r1 = self.enviar(v, id_cliente='8b1c-uuid-1')
        r2 = self.enviar(v, id_cliente='8b1c-uuid-1')
        self.assertEqual((r1.status_code, r2.status_code), (201, 200))
        self.assertEqual(r1.data['id'], r2.data['id'])
        self.assertEqual(Registro.objects.filter(id_cliente='8b1c-uuid-1').count(), 1)

    def test_rf09_capacitacion_guarda_resultado(self):
        cap = Formato.objects.get(codigo='SC-PRP-CAP-01')
        valores = {'tema': 'LOTO', 'tipo': 'Reinducción', 'trabajador': self.nomina[0].pk,
                   'prueba': {'0': 0, '1': 0, '2': 0}, 'firma_trabajador': PNG, 'firma_relator': PNG}
        r = self.enviar(valores, formato=cap, version=1)  # versión anterior: la prueba venía en el formato
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data['resultado']['prueba']['aprobado'], False)

    def test_rf15_negativa_y_no_apto_avisan_al_prevencionista(self):
        neg = Formato.objects.get(codigo='SC-PRP-NEG-01')
        self.enviar({'trabajador': self.nomina[0].pk, 'tarea': 'Izaje', 'riesgo': 'Viento fuerte', 'fotos': [PNG],
                     'firma_trabajador': PNG, 'firma_supervisor': PNG}, formato=neg)
        apt = Formato.objects.get(codigo='SC-PRP-APT-01')
        items = {i: 'SI' for i in apt.versiones.first().campos[1]['items']}
        self.enviar({'trabajador': self.nomina[1].pk, 'estado': items, 'apto': 'NO APTO', 'firma_trabajador': PNG}, formato=apt)
        self.como('Prevencionista')
        tipos = [a['tipo'] for a in self.client.get('/api/alertas/').data]
        self.assertIn('NEGATIVA', tipos)
        self.assertIn('NO_APTO', tipos)

    def test_pdf_no_muestra_nomina_ajena(self):
        from .pdf_registro import _trabajador
        self.assertEqual(_trabajador(str(self.ajena.pk), {'__empresa': self.empresa.pk}), str(self.ajena.pk))

    def test_detalle_del_registro_para_el_validador(self):
        rid = self.enviar(self.valores_charla([self.nomina[0].pk])).data['id']
        self.como('Prevencionista')
        r = self.client.get(f'/api/registros/{rid}/')
        self.assertEqual(r.status_code, 200)
        self.assertTrue(r.data['integro'])
        self.assertTrue(r.data['campos'])


class AislamientoYRolTests(Base):
    def test_h05_admin_del_cliente_no_modifica_formatos(self):
        self.como('Administrador del cliente')
        fid = Formato.objects.get(codigo='SC-PRP-CHA-01').pk
        self.assertEqual(self.client.post(f'/api/formatos/{fid}/estado/', {'estado': 'RETIRADO'}).status_code, 403)
        self.assertEqual(Formato.objects.get(pk=fid).estado, 'PUBLICADO')

    def test_h13_trabajador_no_consulta_datos_de_la_empresa(self):
        self.como('Trabajador')
        for url in ('/api/trabajadores/', '/api/alertas/', '/api/requisitos/', '/api/calendario/',
                    '/api/tareas-programadas/', '/api/cumplimiento/'):
            self.assertEqual(self.client.get(url).status_code, 403, url)
        self.assertEqual(self.client.get('/api/registros/').data, [])


class FaenasYNominaTests(Base):
    def test_crud_faena_nomina_y_asignacion(self):
        self.como('Administrador del cliente')
        r = self.client.post('/api/servicios/', {'empresa_id': self.empresa.pk, 'nombre': 'Aguas Blancas',
                                                 'mandante': 'Codelco', 'lugar': 'Antofagasta',
                                                 'fecha_inicio': '2026-12-01', 'fecha_termino': '2026-12-30'}, format='json')
        self.assertEqual(r.status_code, 201, r.data)
        sid = r.data['id']
        self.assertEqual(self.client.patch(f'/api/servicios/{sid}/', {'lugar': 'Taltal'}, format='json').data['lugar'], 'Taltal')
        r = self.client.post('/api/trabajadores/', {'servicio_id': sid, 'nombre': 'Juan Pérez', 'rut': '12.345.678-5',
                                                    'cargo': 'Soldador'}, format='json')
        self.assertEqual((r.status_code, r.data['rut']), (201, '12345678-5'))
        self.assertEqual(self.client.post('/api/trabajadores/', {'servicio_id': sid, 'nombre': 'X', 'rut': '12345678-5'},
                                          format='json').status_code, 400)
        r = self.client.post('/api/asignaciones/', {'servicio_id': sid, 'usuario_id': self.cuentas['Supervisor'].pk}, format='json')
        self.assertEqual(r.status_code, 201)
        self.como('Supervisor')
        self.assertEqual([s['id'] for s in self.client.get('/api/servicios/').data], [self.faena.pk, sid])
        self.assertEqual(self.client.post('/api/servicios/', {'empresa_id': self.empresa.pk, 'nombre': 'X',
                                                              'fecha_inicio': '2026-12-01'}, format='json').status_code, 403)

    def test_no_crea_faena_en_otra_empresa(self):
        self.como('Administrador del cliente')
        r = self.client.post('/api/servicios/', {'empresa_id': self.otra.pk, 'nombre': 'X', 'fecha_inicio': '2026-12-01'},
                             format='json')
        self.assertEqual(r.status_code, 403)


class CumplimientoYCierreTests(Base):
    def setUp(self):
        super().setUp()
        self.servicio = Servicio.objects.filter(empresa=self.empresa).first()

    def test_cumplimiento_cuenta_requisitos_faltantes(self):
        self.como('Administrador del cliente')
        filas = self.client.get('/api/cumplimiento/').data
        fila = next(f for f in filas if f['empresa_id'] == self.empresa.pk)
        # La demo trae 4 requisitos sin documento: la empresa no puede verse al 100 %.
        self.assertLess(fila['porcentaje'], 100)
        self.assertEqual(fila['semaforo'], 'ROJO')
        self.assertTrue(self.client.get('/api/cumplimiento/?nivel=faena').data)
        self.assertEqual(len([f for f in self.client.get('/api/cumplimiento/?nivel=departamento').data
                              if f['empresa_id'] == self.empresa.pk]), 4)

    def test_cierre_diario_completo_bloqueado_con_pendientes(self):
        TareaProgramada.objects.all().delete()
        TareaProgramada.objects.create(servicio=self.servicio, formato=Formato.objects.get(codigo='SC-PRP-CHA-01'),
                                       frecuencia='DIARIA', fecha_inicio=date.today())
        self.como('Supervisor')
        r = self.client.get(f'/api/cierres/?servicio={self.servicio.pk}')
        self.assertEqual(len(r.data['pendientes']), 1)
        r = self.client.post('/api/cierres/', {'servicio_id': self.servicio.pk, 'estado': 'COMPLETO'}, format='json')
        self.assertEqual(r.status_code, 400)
        r = self.client.post('/api/cierres/', {'servicio_id': self.servicio.pk, 'estado': 'CON_OBSERVACIONES',
                                               'observaciones': 'Charla suspendida por lluvia'}, format='json')
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(CierreDiario.objects.get().pendientes[0]['codigo'], 'SC-PRP-CHA-01')
        self.assertEqual(self.client.post('/api/cierres/', {'servicio_id': self.servicio.pk, 'estado': 'CON_OBSERVACIONES',
                                                            'observaciones': 'x'}, format='json').status_code, 400)


class BitacoraFiltrosTests(Base):
    def test_rf12_filtra_por_usuario_y_fechas(self):
        self.como('Administrador del cliente')
        self.client.post('/api/servicios/', {'empresa_id': self.empresa.pk, 'nombre': 'F1', 'fecha_inicio': '2026-12-01'},
                         format='json')
        hoy = date.today().isoformat()
        r = self.client.get(f'/api/bitacora/?desde={hoy}&hasta={hoy}&usuario=Administrador')
        self.assertTrue(any(b['objeto'] == 'faena' for b in r.data))
        ayer = (date.today() - timedelta(days=1)).isoformat()
        self.assertEqual(self.client.get(f'/api/bitacora/?hasta={ayer}').data, [])


@override_settings(EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend',
                   CACHES={'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache', 'LOCATION': 'rec-ea3'}},
                   SANTIAPP_PUBLIC_URL='https://santiapp.example.test/')
class RecuperacionEmpresaTests(Base):
    def test_h04_cuenta_de_empresa_cliente_recibe_enlace_con_ruta_del_frontend(self):
        cache.clear()
        with patch.dict(os.environ, SANTIAPP_PUBLIC_URL='', SANTIAPP_SMTP_HOST=''):
            r = self.client.post('/api/auth/recuperar/', {'email': self.cuentas['Supervisor'].email}, format='json')
        self.assertEqual(r.status_code, 202)
        self.assertEqual(len(mail.outbox), 1)
        self.assertIn('#/restablecer?solicitud=', mail.outbox[0].body)


__all__ = ['get_user_model', 'Group', 'VinculoEmpresa']


class AuditoriaYSesionTests(Base):
    def test_rf12_audita_cambios_de_formatos(self):
        from .models import Bitacora
        self.como('admin')
        fid = Formato.objects.get(codigo='SC-PRP-PTC-01').pk
        self.client.patch(f'/api/formatos/{fid}/', {'nombre': 'Permiso crítico'}, format='json')
        self.assertTrue(Bitacora.objects.filter(objeto='formato', accion='EDITAR', objeto_id=str(fid)).exists())

    def test_h19_salir_invalida_el_refresh(self):
        from rest_framework_simplejwt.tokens import RefreshToken
        refresh = str(RefreshToken.for_user(self.cuentas['Supervisor']))
        self.assertEqual(self.client.post('/api/auth/salir/', {'refresh': refresh}, format='json').status_code, 204)
        self.assertEqual(self.client.post('/api/auth/refresh/', {'refresh': refresh}, format='json').status_code, 401)
