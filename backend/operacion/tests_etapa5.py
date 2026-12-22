"""Etapa 5: faenas (RF_13), capacitaciones (RF_09), negativa (RF_15) y cierre diario (RF_14)."""
from datetime import date, timedelta
from importlib import import_module
from unittest.mock import patch

from django.apps import apps
from django.core import mail
from django.utils import timezone

from usuarios.models import Documento

from .models import (
    AsignacionServicio, Bitacora, Capacitacion, CierreDiario, Formato, Registro, Requisito, ResolucionNegativa, Servicio, TareaProgramada,
    TrabajadorNomina,
)
from .pdf_registro import generar_pdf, generar_pdf_cierre
from .tests import PDF, PNG, Base
from .tests_cierre import png

PREGUNTAS = [{'texto': '¿Bloquea la energía antes de intervenir?', 'opciones': ['Sí', 'No'], 'correcta': 0},
             {'texto': '¿Puede negarse ante un riesgo grave?', 'opciones': ['No', 'Sí'], 'correcta': 1}]
BUENAS, MALAS = {'0': '0', '1': '1'}, {'0': '1', '1': '0'}


def parrafos(funcion, *args):
    """Texto de los párrafos con que se arma un PDF."""
    from . import pdf_registro
    textos, original = [], pdf_registro.Paragraph
    with patch.object(pdf_registro, 'Paragraph', side_effect=lambda t, *a, **k: textos.append(t) or original(t, *a, **k)):
        contenido = funcion(*args)
    assert contenido.startswith(b'%PDF')
    return ' | '.join(textos)


class Etapa5(Base):
    def setUp(self):
        super().setUp()
        self.hoy = date.today()
        self.uno, self.dos = TrabajadorNomina.objects.filter(servicio=self.faena).exclude(pk=self.ficha_trabajador.pk)[:2]

    def llenar(self, codigo, valores, rol='Supervisor', **extra):
        self.como(rol)
        f = Formato.objects.get(codigo=codigo)
        return self.client.post('/api/registros/', {
            'formato_id': f.pk, 'version': f.versiones.last().version, 'empresa_id': self.empresa.pk, 'servicio_id': self.faena.pk,
            'valores': valores, 'automaticos': {'fecha': self.hoy.isoformat()}, **extra}, format='json')

    def charla(self, *trabajadores, **extra):
        return self.llenar('SC-PRP-CHA-01', {'tema': 'Uso de EPP', 'asistentes': [{'trabajador': t.pk, 'firma': PNG} for t in trabajadores],
                                             'foto': [PNG], 'firma_supervisor': PNG}, **extra)


class FaenasTests(Etapa5):
    """RF_13."""
    def crear_faena(self, rol, **extra):
        self.como(rol)
        return self.client.post('/api/servicios/', {
            'empresa_id': self.empresa.pk, 'nombre': 'Parada de planta', 'mandante': 'Minera Uno', 'lugar': 'Calama',
            'fecha_inicio': '2026-12-01', 'fecha_termino': '2026-12-30', **extra}, format='json')

    def test_ca1_el_prevencionista_crea_y_edita_faenas(self):
        r = self.crear_faena('Prevencionista')
        self.assertEqual((r.status_code, r.data['lugar'], r.data['fecha_termino']), (201, 'Calama', '2026-12-30'))
        r = self.client.patch(f'/api/servicios/{r.data["id"]}/', {'lugar': 'Taltal'}, format='json')
        self.assertEqual((r.status_code, r.data['lugar']), (200, 'Taltal'))
        for rol in ('Supervisor', 'Trabajador', 'Revisor'):
            self.assertEqual(self.crear_faena(rol).status_code, 403, rol)

    def test_ca1_el_prevencionista_con_faenas_asignadas_ve_la_que_crea_y_no_edita_otras(self):
        AsignacionServicio.objects.create(usuario=self.cuentas['Prevencionista'], servicio=self.faena)
        ajena = Servicio.objects.create(empresa=self.empresa, nombre='Ajena', fecha_inicio=self.hoy)
        nueva = self.crear_faena('Prevencionista').data['id']
        self.assertIn(nueva, [s['id'] for s in self.client.get('/api/servicios/').data])
        self.assertEqual(self.client.patch(f'/api/servicios/{ajena.pk}/', {'lugar': 'x'}, format='json').status_code, 404)

    def test_la_nomina_sigue_siendo_del_administrador(self):
        self.como('Prevencionista')
        self.assertEqual(self.client.patch(f'/api/trabajadores/{self.uno.pk}/', {'activo': False}, format='json').status_code, 403)

    def test_ca2_la_tarea_indica_cargos_procedimiento_y_documentos(self):
        self.como('Prevencionista')
        TareaProgramada.objects.all().delete()
        datos = {'servicio_id': self.faena.pk, 'formato_id': Formato.objects.get(codigo='SC-PRP-CHA-01').pk, 'frecuencia': 'UNICA',
                 'fecha_inicio': self.hoy.isoformat(), 'hora': '10:00', 'cargos': ['Soldador', ' Soldador ', 'Rigger', ''],
                 'procedimiento': 'PTS-014 Izaje de cargas', 'documentos': ['Licencia de rigger']}
        r = self.client.post('/api/tareas-programadas/', datos, format='json')
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual((r.data['cargos'], r.data['procedimiento'], r.data['documentos_faltantes']),
                         (['Soldador', 'Rigger'], 'PTS-014 Izaje de cargas', ['Licencia de rigger']))
        self.assertEqual(self.client.post('/api/tareas-programadas/', {**datos, 'cargos': 'Soldador'}, format='json').status_code, 400)
        c = self.client.get(f'/api/carpetas/?empresa={self.empresa.pk}').data[0]
        # Con el documento vigente en la carpeta, la tarea deja de pedirlo.
        r = self.client.post('/api/documentos/', {
            'empresa_id': self.empresa.pk, 'carpeta': c['nombre'], 'departamento': c['departamento'], 'nombre': 'Licencia', 'tipo': 'licencia de rigger',
            'servicio_id': self.faena.pk, 'archivos': [PDF]}, format='json')
        self.assertEqual(r.status_code, 201, r.data)
        evento = self.client.get(f'/api/calendario/?desde={self.hoy}&hasta={self.hoy}').data[0]
        self.assertEqual((evento['cargos'], evento['documentos_faltantes']), (['Soldador', 'Rigger'], []))

    def alerta(self):
        self.como('Supervisor')
        return next(f for f in self.client.get('/api/cumplimiento/?nivel=faena').data if f['id'] == self.faena.pk)

    def test_ca3_alerta_a_3_dias_solo_si_queda_algo_pendiente(self):
        TareaProgramada.objects.all().delete()
        Requisito.objects.all().delete()
        Documento.objects.all().delete()
        self.faena.fecha_termino = self.hoy + timedelta(days=3)
        self.faena.save()
        fila = self.alerta()
        self.assertEqual((fila['dias_restantes'], fila['alerta_termino']), (3, False))
        tarea = TareaProgramada.objects.create(servicio=self.faena, formato=Formato.objects.get(codigo='SC-PRP-CHA-01'),
                                               frecuencia='UNICA', fecha_inicio=self.hoy)
        self.assertTrue(self.alerta()['alerta_termino'])
        charla = self.charla(self.uno).data['id']
        self.assertTrue(self.alerta()['alerta_termino'])  # el registro aún no se aprueba
        self.como('Prevencionista')
        self.client.post(f'/api/registros/{charla}/validacion/', {'estado': 'APROBADO'})
        self.assertFalse(self.alerta()['alerta_termino'])
        TareaProgramada.objects.filter(pk=tarea.pk).update(documentos=['Permiso de altura'])
        self.assertTrue(self.alerta()['alerta_termino'])
        self.faena.fecha_termino = self.hoy + timedelta(days=4)
        self.faena.save()
        self.assertFalse(self.alerta()['alerta_termino'])

    def test_baja_conserva_historial_y_deja_de_exigir(self):
        Requisito.objects.create(empresa=self.empresa, mandante=self.faena.mandante, nombre='Examen', tipo_documento='Examen',
                                 alcance='TRABAJADOR')
        registro = self.charla(self.uno).data['id']
        self.como('Administrador del cliente')
        lista = lambda: [t['id'] for t in self.client.get('/api/requisitos/trabajadores/').data]  # noqa: E731
        self.assertIn(self.uno.pk, lista())
        r = self.client.patch(f'/api/trabajadores/{self.uno.pk}/', {'activo': False}, format='json')
        self.assertEqual((r.status_code, r.data['activo'], r.data['fecha_baja']), (200, False, self.hoy.isoformat()))
        self.assertNotIn(self.uno.pk, lista())
        self.assertTrue(any(t['id'] == self.uno.pk and not t['activo'] for t in self.client.get('/api/trabajadores/').data))
        self.assertEqual(self.client.get(f'/api/registros/{registro}/').data['nomina'][0]['nombre'], self.uno.nombre)
        self.assertTrue(Bitacora.objects.filter(accion='DAR_DE_BAJA', objeto='nomina').exists())
        # Un registro posterior a la baja se rechaza; uno llenado antes sin conexión, no.
        TrabajadorNomina.objects.filter(pk=self.uno.pk).update(fecha_baja=self.hoy - timedelta(days=1))
        self.assertIn('baja', str(self.charla(self.uno).data))
        antes = (self.hoy - timedelta(days=2)).isoformat()
        self.assertEqual(self.charla(self.uno, automaticos={'fecha': antes}).status_code, 201)
        self.como('Administrador del cliente')
        self.assertTrue(self.client.patch(f'/api/trabajadores/{self.uno.pk}/', {'activo': True}, format='json').data['activo'])
        self.assertIn(self.uno.pk, lista())

    def test_documento_vencido_de_alguien_de_baja_no_genera_alerta(self):
        doc = Documento.objects.create(
            carpeta_id=self.carpeta()['id'], nombre='Examen viejo', tipo='Examen', cargado_por=self.admin,
            fecha_documento=self.hoy, fecha_carga=timezone.now(), fecha_vencimiento=self.hoy - timedelta(days=5), obligatorio=True)
        doc.trabajadores.set([self.uno])
        titulos = lambda: [a['titulo'] for a in self.client.get('/api/alertas/').data]  # noqa: E731
        self.assertIn('Examen viejo', titulos())
        TrabajadorNomina.objects.filter(pk=self.uno.pk).update(fecha_baja=self.hoy)
        self.assertNotIn('Examen viejo', titulos())


class CapacitacionTests(Etapa5):
    """RF_09."""
    def crear(self, rol='Prevencionista', **extra):
        self.como(rol)
        return self.client.post('/api/capacitaciones/', {
            'empresa_id': self.empresa.pk, 'tema': 'Bloqueo LOTO', 'contenido': 'Pasos del bloqueo', 'preguntas': PREGUNTAS,
            'puntaje_minimo': 80, **extra}, format='json')

    def rendir(self, capacitacion, *asistentes, **extra):
        return self.llenar('SC-PRP-CAP-01', {
            'tipo': 'Capacitación', 'lugar': 'Casino de faena', 'firma_relator': PNG,
            'asistentes': [{'trabajador': t.pk, 'prueba': p, 'firma': PNG} for t, p in asistentes]}, capacitacion_id=capacitacion, **extra)

    def pendientes(self, rol='Prevencionista'):
        self.como(rol)
        return [(r['trabajador_id'], r['tema'], r['puntaje']) for r in self.client.get('/api/reinducciones/').data]

    def test_ca1_el_prevencionista_crea_contenido_prueba_y_puntaje(self):
        r = self.crear()
        self.assertEqual((r.status_code, r.data['puntaje_minimo'], r.data['contenido']), (201, 80, 'Pasos del bloqueo'))
        self.assertEqual(self.crear('Supervisor').status_code, 403)
        for malo in ({'tema': ' '}, {'contenido': ''}, {'preguntas': []}, {'puntaje_minimo': 0}, {'preguntas': 'x'},
                     {'preguntas': [{'texto': 'a', 'opciones': ['x', 'y']}]}, {'preguntas': [{'texto': '', 'opciones': ['x', 'y'], 'correcta': 0}]}):
            self.assertEqual(self.crear(**malo).status_code, 400, malo)
        self.assertEqual(self.crear(empresa_id=self.otra.pk).status_code, 403)

    def test_ca2_registra_lugar_fecha_y_asistentes(self):
        cap = self.crear().data['id']
        r = self.rendir(cap, (self.uno, BUENAS), (self.dos, MALAS))
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual((r.data['tema'], r.data['valores']['lugar']), ('Bloqueo LOTO', 'Casino de faena'))
        self.assertEqual([x['aprobado'] for x in r.data['resultado'].values()], [True, False])
        self.assertEqual([x['trabajador_id'] for x in r.data['resultado'].values()], [self.uno.pk, self.dos.pk])
        sin_lugar = self.llenar('SC-PRP-CAP-01', {'tipo': 'Capacitación', 'firma_relator': PNG, 'asistentes': []}, capacitacion_id=cap)
        self.assertEqual(set(sin_lugar.data['errores']), {'lugar', 'asistentes'})
        self.assertIn('capacitación', str(self.rendir(None, (self.uno, BUENAS)).data))
        ajena = Capacitacion.objects.filter(empresa=self.otra).first()
        self.assertEqual(self.rendir(ajena.pk, (self.uno, BUENAS)).status_code, 400)

    def test_ca3_reprobar_deja_reinduccion_pendiente_hasta_aprobar(self):
        cap = self.crear().data['id']
        self.rendir(cap, (self.uno, BUENAS), (self.dos, MALAS))
        self.assertEqual(self.pendientes(), [(self.dos.pk, 'Bloqueo LOTO', 0)])
        self.assertEqual(self.pendientes('Supervisor'), [(self.dos.pk, 'Bloqueo LOTO', 0)])
        alertas = [a for a in self.client.get('/api/alertas/').data if a['tipo'] == 'REINDUCCION']
        self.assertIn(self.dos.nombre, alertas[0]['detalle'])
        self.rendir(cap, (self.dos, {'0': '0', '1': '0'}))  # 50 %: sigue bajo el mínimo
        self.assertEqual(self.pendientes(), [(self.dos.pk, 'Bloqueo LOTO', 50)])
        # Se puede aprobar con otra prueba del mismo tema.
        otra = self.crear(tema='bloqueo loto', puntaje_minimo=100).data['id']
        aprobada = self.rendir(otra, (self.dos, BUENAS)).data['id']
        self.assertEqual(self.pendientes(), [])
        # Si ese registro se rechaza, la reinducción vuelve a quedar pendiente.
        self.client.post(f'/api/registros/{aprobada}/validacion/', {'estado': 'RECHAZADO', 'motivo': 'Firma ajena'})
        self.assertEqual(len(self.pendientes()), 1)
        TrabajadorNomina.objects.filter(pk=self.dos.pk).update(fecha_baja=self.hoy)
        self.assertEqual(self.pendientes(), [])

    def test_ca3_incluye_pruebas_de_la_version_anterior(self):
        self.llenar('SC-PRP-CAP-01', {'tema': 'EPP', 'tipo': 'Capacitación', 'trabajador': str(self.uno.pk), 'prueba': {'0': 1, '1': 0, '2': 0},
                                      'firma_trabajador': PNG, 'firma_relator': PNG}, version=1)
        self.assertEqual(self.pendientes(), [(self.uno.pk, 'EPP', 0)])

    def test_ca4_firma_obligatoria_y_respaldo_en_la_carpeta_del_trabajador(self):
        cap = self.crear().data['id']
        datos = {'tipo': 'Capacitación', 'lugar': 'x', 'firma_relator': PNG}
        for firma in (None, png()):
            r = self.llenar('SC-PRP-CAP-01', {**datos, 'asistentes': [{'trabajador': self.uno.pk, 'prueba': BUENAS, 'firma': firma}]}, capacitacion_id=cap)
            self.assertEqual(set(r.data['errores']), {'asistentes.0.firma'})
        rid = self.rendir(cap, (self.ficha_trabajador, BUENAS), (self.dos, MALAS)).data['id']
        texto = parrafos(generar_pdf, Registro.objects.get(pk=rid))
        for esperado in ('Bloqueo LOTO', 'Casino de faena', '100 % (2 de 2) · Aprobada', '0 % (0 de 2) · Reprobada', PREGUNTAS[0]['texto']):
            self.assertIn(esperado, texto)
        self.como('Trabajador')
        documentos = self.client.get('/api/documentos/').data
        self.assertTrue(any('Bloqueo LOTO' in d['nombre'] for d in documentos))
        # Ve su resultado, no el de los demás.
        detalle = self.client.get(f'/api/registros/{rid}/').data
        for datos in (detalle, self.client.get('/api/registros/').data[0]):
            self.assertEqual([x['trabajador_id'] for x in datos['resultado'].values()], [self.ficha_trabajador.pk])
        self.assertEqual(len(detalle['valores']['asistentes']), 1)

    def test_b17_las_respuestas_correctas_no_llegan_a_quien_rinde_o_toma_la_prueba(self):
        cap = self.crear().data['id']
        rid = self.rendir(cap, (self.ficha_trabajador, BUENAS)).data['id']
        for rol in ('Trabajador', 'Supervisor'):
            self.como(rol)
            self.assertNotIn('correcta\'', str(self.client.get('/api/formatos/').data), rol)
            self.assertNotIn('correcta\'', str(self.client.get(f'/api/registros/{rid}/').data), rol)
            self.assertEqual(self.client.get(f'/api/capacitaciones/{cap}/').status_code, 403, rol)
        self.como('Prevencionista')
        self.assertNotIn('correcta\'', str(self.client.get('/api/capacitaciones/').data))
        self.assertIn('correcta', self.client.get(f'/api/capacitaciones/{cap}/').data['preguntas'][0])
        self.como('admin')
        self.assertIn('correcta\'', str(self.client.get('/api/formatos/').data))

    def test_retirar_no_afecta_los_registros_ni_su_huella(self):
        cap = self.crear().data['id']
        rid = self.rendir(cap, (self.uno, MALAS)).data['id']
        self.como('Prevencionista')
        self.assertFalse(self.client.patch(f'/api/capacitaciones/{cap}/', {'activa': False}, format='json').data['activa'])
        self.assertIsNone(self.client.get('/api/reinducciones/').data[0]['capacitacion_id'])
        self.assertTrue(self.client.get(f'/api/registros/{rid}/verificar/').data['integro'])
        Capacitacion.objects.filter(pk=cap).update(puntaje_minimo=10)
        self.assertFalse(self.client.get(f'/api/registros/{rid}/verificar/').data['integro'])

    def test_correccion_conserva_la_capacitacion(self):
        cap = self.crear().data['id']
        rid = self.rendir(cap, (self.uno, BUENAS)).data['id']
        self.como('Prevencionista')
        self.client.post(f'/api/registros/{rid}/validacion/', {'estado': 'RECHAZADO', 'motivo': 'Falta lugar'})
        self.client.patch(f'/api/capacitaciones/{cap}/', {'activa': False}, format='json')
        r = self.rendir(None, (self.uno, BUENAS), corrige=rid)
        self.assertEqual((r.status_code, r.data['capacitacion_id']), (201, cap), r.data)


class NegativaTests(Etapa5):
    """RF_15."""
    def registrar(self, rol='Trabajador', trabajador=None, **extra):
        return self.llenar('SC-PRP-NEG-01', {'trabajador': (trabajador or self.ficha_trabajador).pk, 'tarea': 'Izaje de viga',
                                             'riesgo': 'Viento sobre 50 km/h', 'firma_trabajador': PNG}, rol, **extra)

    def resolver(self, rid, rol='Prevencionista', **extra):
        self.como(rol)
        return self.client.post(f'/api/registros/{rid}/resolucion/', {
            'decision': 'REANUDADA', 'evaluacion': 'Se midió el viento', 'medidas': 'Esperar menos de 30 km/h', 'firma': PNG, **extra}, format='json')

    def test_ca1_el_trabajador_registra_la_suya_sin_foto(self):
        r = self.registrar(servicio_id=None)
        self.assertEqual((r.status_code, r.data['servicio_id']), (201, self.faena.pk), r.data)
        self.assertEqual(self.registrar('Supervisor', self.uno).status_code, 201)
        self.assertEqual(self.registrar(trabajador=self.uno).status_code, 403)
        self.assertEqual(self.charla(self.ficha_trabajador, rol='Trabajador').status_code, 403)
        self.assertEqual(self.registrar('Revisor').status_code, 403)

    def test_ca2_avisa_de_inmediato_al_prevencionista(self):
        rid = self.registrar().data['id']
        self.assertEqual([m.to for m in mail.outbox], [[self.cuentas['Prevencionista'].email]])
        self.assertNotIn('Viento', mail.outbox[0].body)
        self.como('Prevencionista')
        self.assertIn(('NEGATIVA', rid), [(a['tipo'], a.get('registro_id')) for a in self.client.get('/api/alertas/').data])
        with patch('operacion.avisos.EmailMessage.send', side_effect=OSError), self.assertLogs('operacion.avisos', 'ERROR'):
            self.assertEqual(self.registrar().status_code, 201)

    def test_ca3_flujo_completo_registro_aviso_resolucion_y_firma(self):
        rid = self.registrar().data['id']
        r = self.resolver(rid)
        self.assertEqual((r.status_code, r.data['estado'], r.data['decision']), (201, 'APROBADO', 'REANUDADA'), r.data)
        self.assertNotIn('NEGATIVA', [a['tipo'] for a in self.client.get('/api/alertas/').data])
        registro = Registro.objects.get(pk=rid)
        texto = parrafos(generar_pdf, registro)
        for esperado in ('Tarea reanudada con medidas adicionales', 'Se midió el viento', 'Esperar menos de 30 km/h'):
            self.assertIn(esperado, texto)
        self.como('Trabajador')
        detalle = self.client.get(f'/api/registros/{rid}/').data
        self.assertEqual((detalle['resolucion']['decision'], detalle['integro']), ('REANUDADA', True))
        self.assertTrue(detalle['resolucion']['firma'].startswith('data:image/png'))
        ResolucionNegativa.objects.update(decision='DETENIDA')
        self.assertFalse(self.client.get(f'/api/registros/{rid}/').data['integro'])

    def test_ca3_exige_decision_evaluacion_medidas_y_firma(self):
        rid = self.registrar().data['id']
        for malo in ({'decision': 'OTRA'}, {'evaluacion': ' '}, {'medidas': ''}, {'firma': None}, {'firma': png()}):
            self.assertEqual(self.resolver(rid, **malo).status_code, 400, malo)
        for rol in ('Supervisor', 'Trabajador', 'Revisor'):
            self.assertEqual(self.resolver(rid, rol).status_code, 403, rol)
        self.como('Prevencionista')
        for estado in ('APROBADO', 'RECHAZADO'):
            self.assertEqual(self.client.post(f'/api/registros/{rid}/validacion/', {'estado': estado, 'motivo': 'x'}).status_code, 400)
        self.assertEqual(self.resolver(rid, decision='DETENIDA', medidas='').status_code, 201)
        self.assertEqual(self.resolver(rid).status_code, 409)
        otra = self.charla(self.uno).data['id']
        self.assertEqual(self.resolver(otra).status_code, 404)


class CierreTests(Etapa5):
    """RF_14."""
    def setUp(self):
        super().setUp()
        TareaProgramada.objects.all().delete()

    def programar(self):
        return TareaProgramada.objects.create(servicio=self.faena, formato=Formato.objects.get(codigo='SC-PRP-CHA-01'),
                                              frecuencia='DIARIA', fecha_inicio=self.hoy - timedelta(days=1))

    def cerrar(self, estado, obs='', rol='Supervisor', **extra):
        self.como(rol)
        return self.client.post('/api/cierres/', {'servicio_id': self.faena.pk, 'estado': estado, 'observaciones': obs, **extra}, format='json')

    def test_ca1_no_cierra_completo_con_pendientes_ni_sin_tareas(self):
        r = self.cerrar('COMPLETO')
        self.assertEqual(r.status_code, 400)
        self.assertIn('No hay tareas programadas', str(r.data))
        self.programar()
        dia = self.client.get(f'/api/cierres/?servicio={self.faena.pk}').data
        self.assertEqual((dia['programadas'], len(dia['pendientes'])), (1, 1))
        self.assertIn('pendientes', str(self.cerrar('COMPLETO').data))
        self.charla(self.uno)
        self.assertEqual(self.cerrar('COMPLETO').status_code, 201)

    def test_ca2_el_pendiente_justificado_sigue_en_el_panel_hasta_completarse(self):
        self.programar()
        self.assertEqual(self.cerrar('CON_OBSERVACIONES', 'Charla suspendida por lluvia').status_code, 201)
        panel = lambda: self.client.get('/api/cumplimiento/?nivel=panel').data['justificados']  # noqa: E731
        self.assertEqual([(p['codigo'], p['faena'], p['observaciones']) for p in panel()],
                         [('SC-PRP-CHA-01', self.faena.nombre, 'Charla suspendida por lluvia')])
        self.charla(self.uno)
        self.assertEqual(panel(), [])
        self.como('Administrador del cliente')
        ajena = Servicio.objects.create(empresa=self.empresa, nombre='Ajena', fecha_inicio=self.hoy)
        CierreDiario.objects.create(servicio=ajena, fecha=self.hoy, estado='CON_OBSERVACIONES', observaciones='x', usuario=self.admin,
                                    pendientes=[{'tarea_id': 1, 'codigo': 'SC-X', 'formato': 'X', 'hora': '08:00'}])
        self.assertEqual(len(panel()), 1)
        self.como('Supervisor')
        self.assertEqual(panel(), [])

    def test_ca3_pdf_del_cierre_para_el_mandante(self):
        self.programar()
        self.charla(self.uno)
        cid = self.cerrar('CON_OBSERVACIONES', 'Se retiró una cuadrilla').data['id']
        for rol in ('Supervisor', 'Revisor'):
            self.como(rol)
            r = self.client.get(f'/api/cierres/{cid}/pdf/')
            self.assertEqual((r.status_code, r['Content-Type'], r.content[:4]), (200, 'application/pdf', b'%PDF'), rol)
        self.como('Trabajador')
        self.assertEqual(self.client.get(f'/api/cierres/{cid}/pdf/').status_code, 403)
        texto = parrafos(generar_pdf_cierre, CierreDiario.objects.get(pk=cid), list(Registro.objects.all()))
        for esperado in (self.faena.nombre, self.faena.mandante, 'Se retiró una cuadrilla', 'SC-PRP-CHA-01', 'Sin pendientes.'):
            self.assertIn(esperado, texto)
        ajena = CierreDiario.objects.create(servicio=Servicio.objects.filter(empresa=self.otra).first(), fecha=self.hoy, estado='COMPLETO',
                                            observaciones='', usuario=self.admin, pendientes=[])
        self.como('Supervisor')
        self.assertEqual(self.client.get(f'/api/cierres/{ajena.pk}/pdf/').status_code, 404)


class MigracionTests(Etapa5):
    def test_agrega_versiones_sin_tocar_las_anteriores_ni_un_formato_configurado_a_mano(self):
        agregar = import_module('operacion.migrations.0008_versiones_capacitacion_y_negativa').agregar
        cap, neg = (Formato.objects.get(codigo=c) for c in ('SC-PRP-CAP-01', 'SC-PRP-NEG-01'))
        semilla = {f.pk: f.versiones.get(version=2).campos for f in (cap, neg)}
        for f in (cap, neg):
            f.versiones.filter(version=2).delete()
        anterior = neg.versiones.get().campos
        agregar(apps, None)
        for f in (cap, neg):
            self.assertEqual(f.versiones.get(version=2).campos, semilla[f.pk], f.codigo)
        self.assertEqual(neg.versiones.get(version=1).campos, anterior)
        agregar(apps, None)
        self.assertEqual(cap.versiones.count(), 2)
