"""Hallazgos G-01, G-02, G-03 y G-05 de docs_auditoria/INFORME_ipss2.md."""
from datetime import timedelta
from importlib import import_module

from django.apps import apps

from . import pdf_registro
from .models import Bitacora, CierreDiario, Formato, Registro, Requisito, Servicio, TareaProgramada, TrabajadorNomina
from .pdf_registro import generar_pdf, generar_pdf_cierre, huella
from .tests import PNG
from .tests_etapa5 import Etapa5, parrafos


class CierreFinal(Etapa5):
    def setUp(self):
        super().setUp()
        TareaProgramada.objects.all().delete()
        self.formato = Formato.objects.get(codigo='SC-PRP-CHA-01')

    def programar(self, hora='08:00', **extra):
        return TareaProgramada.objects.create(**{'servicio': self.faena, 'formato': self.formato, 'frecuencia': 'DIARIA',
                                                 'fecha_inicio': self.hoy, 'hora': hora, **extra})

    def detalle(self, rid):
        self.como('Prevencionista')
        return self.client.get(f'/api/registros/{rid}/').data

    def calendario(self, dia=None, rol='Supervisor'):
        self.como(rol)
        dia = dia or self.hoy
        return {e['tarea_id']: e['estado'] == 'CUMPLIDA' for e in self.client.get(f'/api/calendario/?desde={dia}&hasta={dia}').data}

    def fila(self):
        self.como('Prevencionista')
        f = next(x for x in self.client.get('/api/cumplimiento/?nivel=faena').data if x['id'] == self.faena.pk)
        return f['requeridos'], f['vigentes']

    def cerrar(self, estado='COMPLETO', **extra):
        self.como('Supervisor')
        return self.client.post('/api/cierres/', {'servicio_id': self.faena.pk, 'estado': estado, **extra}, format='json')


class DatosAlFirmarTests(CierreFinal):
    """G-01."""
    def renombrar(self):
        self.como('Prevencionista')
        r = self.client.patch(f'/api/servicios/{self.faena.pk}/', {'nombre': 'Faena Cambiada', 'mandante': 'Mandante Cambiado'}, format='json')
        self.assertEqual(r.status_code, 200, r.data)
        self.como('admin')
        self.assertEqual(self.client.patch(f'/api/formatos/{self.formato.pk}/', {'nombre': 'Formato Cambiado', 'codigo': 'SC-PRP-XXX-99'},
                                           format='json').status_code, 200)
        self.assertEqual(self.client.patch(f'/api/empresas/{self.empresa.pk}/', {'razon_social': 'Empresa Cambiada'}, format='json').status_code, 200)

    def test_renombrar_no_cambia_lo_ya_firmado(self):
        faena, mandante, nombre = self.faena.nombre, self.faena.mandante, self.formato.nombre
        rid = self.charla(self.uno).data['id']
        self.renombrar()
        d = self.detalle(rid)
        self.assertEqual((d['servicio'], d['codigo'], d['formato'], d['integro']), (faena, 'SC-PRP-CHA-01', nombre, True))
        lista = self.client.get('/api/registros/').data
        self.assertEqual([(r['codigo'], r['formato']) for r in lista if r['id'] == rid], [('SC-PRP-CHA-01', nombre)])
        # La aprobación vuelve a generar el PDF archivado: también conserva los datos.
        self.assertEqual(self.client.post(f'/api/registros/{rid}/validacion/', {'estado': 'APROBADO'}, format='json').status_code, 200)
        registro = Registro.objects.get(pk=rid)
        texto = parrafos(generar_pdf, registro)
        for esperado in (faena, mandante, nombre, 'SC-PRP-CHA-01', 'Montajes Ficticios'):
            self.assertIn(esperado, texto)
        for cambiado in ('Cambiad', 'XXX'):
            self.assertNotIn(cambiado, texto)
        self.assertTrue(pdf_registro.nombre_archivo(registro).startswith('SC-PRP-CHA-01_'))
        cierre = self.cerrar('CON_OBSERVACIONES', observaciones='x').data['id']
        self.assertIn(f'SC-PRP-CHA-01 · {nombre}', parrafos(generar_pdf_cierre, CierreDiario.objects.get(pk=cierre), [registro]))

    def test_un_registro_nuevo_usa_los_nombres_nuevos(self):
        self.renombrar()
        rid = self.llenar('SC-PRP-XXX-99', {'tema': 'Uso de EPP', 'asistentes': [{'trabajador': self.uno.pk, 'firma': PNG}], 'foto': [PNG],
                                           'firma_supervisor': PNG}).data['id']
        d = self.detalle(rid)
        self.assertEqual((d['servicio'], d['formato'], d['integro']), ('Faena Cambiada', 'Formato Cambiado', True))

    def test_alterar_los_datos_guardados_se_detecta(self):
        r = Registro.objects.get(pk=self.charla(self.uno).data['id'])
        r.contexto['mandante'] = 'Otro'
        r.save(update_fields=['contexto'])
        self.assertIs(self.detalle(r.pk)['integro'], False)

    def test_la_bitacora_guarda_los_datos_anteriores_de_la_faena(self):
        nombre, mandante = self.faena.nombre, self.faena.mandante
        self.renombrar()
        detalle = Bitacora.objects.filter(accion='EDITAR', objeto='faena').first().detalle
        self.assertIn(f'nombre: {nombre} → Faena Cambiada', detalle)
        self.assertIn(f'mandante: {mandante} → Mandante Cambiado', detalle)

    def test_la_migracion_completa_los_registros_anteriores_sin_tocar_su_huella(self):
        r = Registro.objects.get(pk=self.charla(self.uno).data['id'])
        r.contexto, r.huella_version = {}, 3
        r.hash_sha256 = huella(r)
        r.save()
        import_module('operacion.migrations.0010_datos_de_la_faena_y_tarea').completar(apps, None)
        despues = Registro.objects.get(pk=r.pk)
        self.assertEqual((despues.contexto['faena'], despues.hash_sha256), (self.faena.nombre, r.hash_sha256))
        self.renombrar()
        d = self.detalle(r.pk)
        self.assertEqual((d['servicio'], d['integro']), (despues.contexto['faena'], True))


class TrabajadoresDeLaFaenaTests(CierreFinal):
    """G-02."""
    def setUp(self):
        super().setUp()
        self.otra = Servicio.objects.create(empresa=self.empresa, nombre='Ajena', fecha_inicio=self.hoy)
        self.ajeno = TrabajadorNomina.objects.create(empresa=self.empresa, servicio=self.otra, nombre='Persona Ajena', rut='9999999-3')

    def test_el_supervisor_no_registra_a_quien_no_es_de_sus_faenas(self):
        r = self.charla(self.uno, self.ajeno)
        self.assertEqual(r.status_code, 400)
        self.assertNotIn('Ajena', str(r.data))
        self.assertFalse(Registro.objects.exists())

    def test_quien_ve_toda_la_empresa_si_puede(self):
        self.assertEqual(self.charla(self.ajeno, rol='Prevencionista').status_code, 201)

    def test_se_corrige_aunque_la_persona_haya_cambiado_de_faena(self):
        rid = self.charla(self.uno).data['id']
        self.como('Prevencionista')
        self.client.post(f'/api/registros/{rid}/validacion/', {'estado': 'RECHAZADO', 'motivo': 'x'}, format='json')
        TrabajadorNomina.objects.filter(pk=self.uno.pk).update(servicio=self.otra)
        self.assertEqual(self.charla(self.uno, self.ajeno, corrige=rid).status_code, 400)
        self.assertEqual(self.charla(self.uno, corrige=rid).status_code, 201)


class TareasDelMismoFormatoTests(CierreFinal):
    """G-03."""
    def test_cada_tarea_pide_su_registro(self):
        manana, tarde = self.programar('08:00'), self.programar('15:00')
        self.charla(self.uno)
        self.assertEqual(self.calendario(), {manana.pk: True, tarde.pk: False})
        self.assertEqual(self.fila(), (2, 1))
        self.assertEqual(self.cerrar().status_code, 400)
        self.charla(self.uno)
        self.assertEqual(self.calendario(), {manana.pk: True, tarde.pk: True})
        self.assertEqual(self.cerrar().status_code, 201)

    def test_el_registro_cumple_la_tarea_que_se_abrio(self):
        prevencion, supervisor = self.programar('08:00', responsable='PREVENCIONISTA'), self.programar('15:00')
        self.charla(self.uno, tarea_id=supervisor.pk)
        self.assertEqual(self.calendario(), {prevencion.pk: False, supervisor.pk: True})
        # Repetir desde la misma tarea completa la que falta.
        self.charla(self.uno, tarea_id=supervisor.pk)
        self.assertEqual(self.calendario(), {prevencion.pk: True, supervisor.pk: True})

    def test_la_correccion_cumple_la_misma_tarea(self):
        manana, tarde = self.programar('08:00'), self.programar('15:00')
        rid = self.charla(self.uno, tarea_id=tarde.pk).data['id']
        self.como('Prevencionista')
        self.client.post(f'/api/registros/{rid}/validacion/', {'estado': 'RECHAZADO', 'motivo': 'x'}, format='json')
        self.assertEqual(self.calendario(), {manana.pk: False, tarde.pk: False})
        self.charla(self.uno, corrige=rid)
        self.assertEqual(self.calendario(), {manana.pk: False, tarde.pk: True})

    def test_una_tarea_que_no_corresponde_se_ignora(self):
        otra = Servicio.objects.create(empresa=self.empresa, nombre='Ajena', fecha_inicio=self.hoy)
        t = self.programar()
        for malo in (self.programar(servicio=otra).pk, 999999, 'x', [1]):
            self.assertEqual(self.charla(self.uno, tarea_id=malo).status_code, 201, malo)
        self.assertFalse(Registro.objects.exclude(tarea=None).exists())
        self.assertTrue(self.calendario()[t.pk])

    def test_el_pendiente_justificado_sigue_hasta_que_se_hace_esa_tarea(self):
        self.programar('08:00')
        self.programar('15:00')
        self.charla(self.uno)
        self.assertEqual(self.cerrar('CON_OBSERVACIONES', observaciones='Lluvia').status_code, 201)
        justificados = lambda: len(self.client.get('/api/cumplimiento/?nivel=panel').data['justificados'])
        self.assertEqual(justificados(), 1)
        self.charla(self.uno)
        self.assertEqual(justificados(), 0)


class QuitarTareaTests(CierreFinal):
    """G-05."""
    def test_quitarla_conserva_los_dias_anteriores(self):
        ayer = self.hoy - timedelta(days=1)
        Servicio.objects.filter(pk=self.faena.pk).update(fecha_inicio=self.hoy - timedelta(days=9))
        t = self.programar(fecha_inicio=self.hoy - timedelta(days=9), documentos=['Permiso de altura'])
        self.assertEqual(self.fila(), (10, 0))
        self.assertEqual(self.client.delete(f'/api/tareas-programadas/{t.pk}/').status_code, 204)
        self.assertEqual(self.fila(), (9, 0))
        self.assertEqual((self.calendario(ayer), self.calendario()), ({t.pk: False}, {}))
        # Ya no figura entre las programadas ni se puede quitar dos veces.
        self.como('Prevencionista')
        self.assertEqual(self.client.get('/api/tareas-programadas/').data, [])
        self.assertEqual(self.client.delete(f'/api/tareas-programadas/{t.pk}/').status_code, 404)

    def test_la_que_aun_no_tiene_historial_se_elimina(self):
        t = self.programar()
        self.como('Prevencionista')
        self.assertEqual(self.client.delete(f'/api/tareas-programadas/{t.pk}/').status_code, 204)
        self.assertFalse(TareaProgramada.objects.exists())

    def test_ya_no_avisa_por_los_documentos_que_pedia(self):
        Requisito.objects.all().delete()
        Servicio.objects.filter(pk=self.faena.pk).update(fecha_termino=self.hoy + timedelta(days=2))
        t = self.programar(frecuencia='UNICA', fecha_inicio=self.hoy - timedelta(days=60), documentos=['Permiso de altura'])
        self.como('Prevencionista')
        aviso = lambda: next(x for x in self.client.get('/api/cumplimiento/?nivel=faena').data if x['id'] == self.faena.pk)['alerta_termino']
        self.assertTrue(aviso())
        self.client.delete(f'/api/tareas-programadas/{t.pk}/')
        self.assertFalse(aviso())
