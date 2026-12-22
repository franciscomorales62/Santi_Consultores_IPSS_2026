"""Etapa 2 de la hoja de ruta: documentos por trabajador y faena, alcance del supervisor y rutas heredadas."""
from datetime import date, timedelta
from importlib import import_module

from django.apps import apps
from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group

from usuarios.models import Carpeta, Documento, VinculoEmpresa

from .models import AsignacionServicio, Bitacora, Formato, Registro, Servicio, TareaProgramada, TrabajadorNomina
from .tests import PDF, PNG, Base

HOY = date.today()


class Etapa2Base(Base):
    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        cls.ajena = Servicio.objects.create(empresa=cls.empresa, nombre='Faena ajena', fecha_inicio=HOY)
        # Homónimo del trabajador de prueba, en otra faena y con otro RUT.
        cls.homonimo = TrabajadorNomina.objects.create(empresa=cls.empresa, servicio=cls.ajena, nombre='Trabajador Prueba',
                                                       rut='15111111-1')
        cls.companero = TrabajadorNomina.objects.filter(servicio=cls.faena).exclude(pk=cls.ficha_trabajador.pk).first()
        cls.charla = Formato.objects.get(codigo='SC-PRP-CHA-01')

    def ids(self, rol, ruta, campo='id'):
        self.como(rol)
        r = self.client.get(ruta)
        self.assertEqual(r.status_code, 200, r.data)
        return {x[campo] for x in r.data}

    def documento(self, nombre='Examen', servicio=None, fichas=(), **extra):
        carpeta = Carpeta.objects.filter(departamento__empresa=self.empresa).first() or Carpeta.objects.create(
            departamento=self.empresa.departamentos.first(), nombre='Exámenes')
        d = Documento.objects.create(carpeta=carpeta, nombre=nombre, tipo='Examen', fecha_documento=HOY, servicio=servicio, **extra)
        d.trabajadores.set(fichas)
        return d

    def registro(self, servicio, usuario='Prevencionista', fichas=()):
        return Registro.objects.create(
            formato=self.charla, version=1, empresa=self.empresa, servicio=servicio, usuario=self.cuentas[usuario],
            valores={'asistentes': [{'trabajador': f.pk, 'firma': PNG} for f in fichas]}, automaticos={'usuario': 'x'})

    def enviar(self, fichas, rol='Supervisor', **extra):
        self.como(rol)
        return self.client.post('/api/registros/', {
            'formato_id': self.charla.pk, 'version': self.charla.versiones.last().version, 'empresa_id': self.empresa.pk,
            'valores': {'tema': 'Uso de EPP', 'asistentes': [{'trabajador': f.pk, 'firma': PNG} for f in fichas],
                        'foto': [PNG], 'firma_supervisor': PNG}, 'automaticos': {}, **extra}, format='json')

    def cargar(self, rol='Administrador del cliente', **extra):
        self.como(rol)
        return self.client.post('/api/documentos/', {
            'empresa_id': self.empresa.pk, 'nombre': 'Anexo', 'departamento': 'RRHH', 'carpeta': 'Carpeta de ingreso',
            'archivos': [PDF], **extra}, format='json')


class DocumentosPorTrabajadorTests(Etapa2Base):
    def test_b03_dos_personas_con_el_mismo_nombre_no_comparten_documentos(self):
        otro = get_user_model().objects.create_user('homonimo', first_name='Trabajador', last_name='Prueba')
        otro.groups.add(Group.objects.get(name='Trabajador'))
        VinculoEmpresa.objects.create(usuario=otro, empresa=self.empresa, rut='15111111-1', correo='h@op.test')
        self.cuentas['Homónimo'] = otro
        mio = self.documento('Mío', fichas=[self.ficha_trabajador])
        suyo = self.documento('Suyo', fichas=[self.homonimo])
        self.documento('Dudoso', trabajador='Trabajador Prueba')
        self.assertEqual(self.ids('Trabajador', '/api/documentos/'), {mio.pk})
        self.assertEqual(self.client.get(f'/api/documentos/{suyo.pk}/descargar/').status_code, 404)
        self.assertEqual(self.ids('Homónimo', '/api/documentos/'), {suyo.pk})
        # El nombre repetido no basta para elegir a quién pertenece.
        self.assertEqual(self.cargar(trabajador='Trabajador Prueba').status_code, 400)

    def test_b13_carga_individual_y_masiva_con_faena_y_varios_trabajadores(self):
        ids = [self.ficha_trabajador.pk, self.companero.pk]
        r = self.cargar(servicio_id=self.faena.pk, trabajadores_ids=ids)
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual((r.data['servicio_id'], {t['id'] for t in r.data['trabajadores']}), (self.faena.pk, set(ids)))
        carpeta = self.carpeta()
        self.como('Supervisor')
        from django.core.files.uploadedfile import SimpleUploadedFile
        r2 = self.client.post('/api/documentos/carga-masiva/', {
            'empresa_id': self.empresa.pk, 'carpeta_id': carpeta['id'], 'tipo': 'Certificado', 'servicio_id': self.faena.pk,
            'trabajadores_ids': ids, 'archivos': [SimpleUploadedFile('a.pdf', b'%PDF-1.4\nx\n%%EOF', 'application/pdf')]})
        self.assertEqual(r2.status_code, 200, r2.data)
        self.assertEqual({t['id'] for t in r2.data['guardados'][0]['trabajadores']}, set(ids))
        general = self.documento('General')
        todos = {r.data['id'], r2.data['guardados'][0]['id']}
        self.assertEqual(self.ids('Revisor', f'/api/documentos/?servicio={self.faena.pk}'), todos)
        self.assertEqual(self.ids('Revisor', f'/api/documentos/?trabajador={self.companero.pk}'), todos)
        self.assertIn(general.pk, self.ids('Revisor', '/api/documentos/'))
        self.assertEqual(self.client.get('/api/documentos/?servicio=x').status_code, 400)
        # Cada trabajador ve su nombre, no el de su compañero.
        self.como('Trabajador')
        for d in self.client.get('/api/documentos/').data:
            self.assertEqual((d['trabajador'], len(d['trabajadores'])), ('Trabajador Prueba', 1))

    def test_rechaza_faenas_y_fichas_de_otra_empresa_o_no_asignadas(self):
        externa = Servicio.objects.filter(empresa=self.otra).first()
        self.assertEqual(self.cargar(servicio_id=externa.pk).status_code, 400)
        self.assertEqual(self.cargar(trabajadores_ids=[externa.trabajadores.first().pk]).status_code, 400)
        self.assertEqual(self.cargar(trabajadores_ids=['x']).status_code, 400)
        self.assertEqual(self.cargar('Supervisor', servicio_id=self.ajena.pk).status_code, 403)
        self.assertEqual(self.cargar('Supervisor', trabajadores_ids=[self.homonimo.pk]).status_code, 400)

    def test_b12_el_registro_queda_en_los_documentos_de_quienes_participaron(self):
        r = self.enviar([self.ficha_trabajador, self.companero])
        self.assertEqual(r.status_code, 201, r.data)
        doc = Registro.objects.get(pk=r.data['id']).documento
        self.assertEqual((doc.servicio, set(doc.trabajadores.all())), (self.faena, {self.ficha_trabajador, self.companero}))
        self.como('Administrador del cliente')
        j = next(d for d in self.client.get('/api/documentos/').data if d['id'] == doc.pk)
        descarga = self.client.get(j['archivos'][0])
        self.assertEqual((descarga.status_code, descarga['Content-Type']), (200, 'application/pdf'))
        # El trabajador lo encuentra; el respaldo de toda la cuadrilla no es suyo.
        self.assertEqual(self.ids('Trabajador', '/api/documentos/'), {doc.pk})
        self.assertEqual(self.client.get('/api/documentos/').data[0]['archivos'], [])
        self.assertEqual(self.client.get(f'/api/documentos/{doc.pk}/descargar/').status_code, 403)

    def test_b19_el_trabajador_ve_solo_su_parte_del_registro(self):
        rid = self.enviar([self.ficha_trabajador, self.companero]).data['id']
        ajeno = self.enviar([self.companero]).data['id']
        self.como('Trabajador')
        lista = self.client.get('/api/registros/').data
        detalle = self.client.get(f'/api/registros/{rid}/').data
        self.assertEqual([r['id'] for r in lista], [rid])
        self.assertNotIn('valores', lista[0])
        self.assertEqual([f['trabajador'] for f in detalle['valores']['asistentes']], [self.ficha_trabajador.pk])
        self.assertEqual([t['id'] for t in detalle['nomina']], [self.ficha_trabajador.pk])
        self.assertTrue(detalle['integro'])
        self.assertEqual(self.client.get(f'/api/registros/{ajeno}/').status_code, 404)

    def test_asignar_un_documento_pendiente(self):
        d = self.documento('Dudoso', trabajador='Trabajador Prueba')
        url = f'/api/documentos/{d.pk}/'
        self.como('Prevencionista')
        self.assertEqual(self.client.patch(url, {'trabajadores_ids': []}, format='json').status_code, 403)
        self.como('Administrador del cliente')
        self.assertTrue(self.client.get('/api/documentos/').data[0]['por_asignar'])
        r = self.client.patch(url, {'trabajadores_ids': [self.ficha_trabajador.pk], 'servicio_id': self.faena.pk}, format='json')
        self.assertEqual((r.status_code, r.data['por_asignar'], r.data['servicio_id']), (200, False, self.faena.pk))
        self.assertTrue(Bitacora.objects.filter(accion='ASIGNAR', objeto='documento', objeto_id=str(d.pk)).exists())
        self.assertEqual(self.ids('Trabajador', '/api/documentos/'), {d.pk})
        # Sin trabajadores pasa a ser un documento de la empresa y deja de estar pendiente.
        self.como('Administrador del cliente')
        self.assertFalse(self.client.patch(url, {'trabajadores_ids': []}, format='json').data['por_asignar'])
        self.assertEqual(self.ids('Trabajador', '/api/documentos/'), set())

    def test_la_migracion_enlaza_solo_lo_que_es_seguro(self):
        unico = self.documento('Único', trabajador=f' {self.companero.nombre.upper()} ')
        dudoso = self.documento('Dudoso', trabajador='Trabajador Prueba')
        # Una cuenta con el mismo nombre y otro RUT también vuelve dudoso el dato.
        solo_ficha = TrabajadorNomina.objects.create(empresa=self.empresa, servicio=self.faena, nombre='Revisor Prueba', rut='17111111-1')
        cuenta = self.documento('Cuenta', trabajador=solo_ficha.nombre)
        externo = self.documento('Externo', trabajador='Nadie')
        r = self.registro(self.faena, fichas=[self.companero])
        r.documento = self.documento('Registro', trabajador='Supervisor Prueba', origen='FORMATO')
        r.save()
        import_module('usuarios.migrations.0016_documento_faena_trabajadores').enlazar(apps, None)
        self.assertEqual(list(unico.trabajadores.all()), [self.companero])
        for d in (dudoso, cuenta, externo):
            self.assertFalse(d.trabajadores.exists(), d.nombre)
        doc = Documento.objects.get(pk=r.documento_id)
        self.assertEqual((doc.servicio, list(doc.trabajadores.all())), (self.faena, [self.companero]))


class AlcancePorFaenaTests(Etapa2Base):
    def test_b04_el_supervisor_no_recibe_nada_de_otra_faena(self):
        tarea = TareaProgramada.objects.create(servicio=self.ajena, formato=self.charla, frecuencia='DIARIA', fecha_inicio=HOY)
        reg = self.registro(self.ajena)
        vence = HOY + timedelta(days=3)
        docs = [self.documento('Faena', self.ajena, fecha_vencimiento=vence),
                self.documento('Ficha', fichas=[self.homonimo], fecha_vencimiento=vence),
                self.documento('Dudoso', trabajador='Trabajador Prueba', fecha_vencimiento=vence)]
        visible = self.documento('Empresa', fecha_vencimiento=vence)
        self.assertEqual(self.ids('Supervisor', '/api/servicios/'), {self.faena.pk})
        self.assertEqual(self.ids('Supervisor', '/api/trabajadores/', 'servicio_id'), {self.faena.pk})
        self.assertEqual(self.ids('Supervisor', f'/api/trabajadores/?servicio={self.ajena.pk}'), set())
        self.assertNotIn(self.ajena.pk, self.ids('Supervisor', '/api/tareas-programadas/', 'servicio_id'))
        self.assertNotIn(self.ajena.pk, self.ids('Supervisor', '/api/calendario/', 'servicio_id'))
        self.assertNotIn(self.ajena.pk, self.ids('Supervisor', '/api/cumplimiento/?nivel=faena'))
        self.assertEqual(self.ids('Supervisor', '/api/registros/'), set())
        self.assertEqual(self.ids('Supervisor', '/api/documentos/'), {visible.pk})
        alertas = self.ids('Supervisor', '/api/alertas/', 'documento_id')
        self.assertIn(visible.pk, alertas)
        self.assertFalse(alertas & {d.pk for d in docs})
        for url in (f'/api/registros/{reg.pk}/', f'/api/registros/{reg.pk}/pdf/', f'/api/registros/{reg.pk}/verificar/',
                    f'/api/documentos/{docs[0].pk}/descargar/'):
            self.assertEqual(self.client.get(url).status_code, 404, url)
        self.assertEqual(self.client.get(f'/api/cierres/?servicio={self.ajena.pk}').status_code, 400)
        self.assertEqual(self.enviar([self.companero], servicio_id=self.ajena.pk).status_code, 403)
        self.assertEqual(self.client.get('/api/cumplimiento/').data[0]['requeridos'],
                         1 + self.empresa.requisitos.filter(activo=True).count())
        # El administrador sigue viendo todo.
        self.assertIn(tarea.pk, self.ids('Administrador del cliente', '/api/tareas-programadas/'))
        self.assertEqual(len(self.ids('Administrador del cliente', '/api/documentos/')), 4)

    def test_supervisor_sin_faenas_no_ve_ninguna_ni_puede_enviar(self):
        AsignacionServicio.objects.all().delete()
        for ruta in ('servicios', 'trabajadores', 'registros', 'tareas-programadas', 'calendario'):
            self.assertEqual(self.ids('Supervisor', f'/api/{ruta}/'), set(), ruta)
        r = self.enviar([self.companero])
        self.assertEqual(r.status_code, 403)
        self.assertIn('faenas asignadas', str(r.data))

    def test_con_varias_faenas_debe_elegir_una(self):
        AsignacionServicio.objects.create(usuario=self.cuentas['Supervisor'], servicio=self.ajena)
        self.assertEqual(self.enviar([self.companero]).status_code, 400)
        self.assertEqual(self.enviar([self.companero], servicio_id=self.faena.pk).status_code, 201)

    def test_prevencionista_asignado_se_limita_a_sus_faenas_y_conserva_los_avisos_sin_faena(self):
        ajeno, sin_faena = self.registro(self.ajena, 'Supervisor'), self.registro(None, 'Administrador del cliente')
        self.assertEqual(self.ids('Prevencionista', '/api/registros/'), {ajeno.pk, sin_faena.pk})
        AsignacionServicio.objects.create(usuario=self.cuentas['Prevencionista'], servicio=self.faena)
        self.assertEqual(self.ids('Prevencionista', '/api/registros/'), {sin_faena.pk})
        self.assertEqual(self.client.post(f'/api/registros/{ajeno.pk}/validacion/', {'estado': 'APROBADO'}).status_code, 404)
        self.assertEqual(self.client.post('/api/tareas-programadas/', {
            'servicio_id': self.ajena.pk, 'formato_id': self.charla.pk, 'frecuencia': 'DIARIA',
            'fecha_inicio': HOY.isoformat()}, format='json').status_code, 400)


class RutasHeredadasTests(Etapa2Base):
    def test_b37_no_modifica_la_estructura_base_y_deja_rastro_de_las_descargas(self):
        base = Carpeta.objects.get(pk=self.carpeta()['id'])
        propia = Carpeta.objects.create(departamento=base.departamento, nombre='Propia')
        ruta = f'/api/empresas/{self.empresa.pk}/departamentos/{base.departamento_id}/carpetas/'
        self.como('Administrador del cliente')
        self.assertEqual(self.client.patch(f'{ruta}{base.pk}/', {'nombre': 'X'}, format='json').status_code, 403)
        self.assertEqual(self.client.delete(f'{ruta}{base.pk}/').status_code, 403)
        self.assertEqual(self.client.patch(f'{ruta}{propia.pk}/', {'nombre': 'Y'}, format='json').status_code, 200)
        doc = self.cargar().data
        d = Documento.objects.get(pk=doc['id'])
        r = self.client.get(f'/api/empresas/{self.empresa.pk}/departamentos/{d.carpeta.departamento_id}/carpetas/'
                            f'{d.carpeta_id}/documentos/{d.pk}/descargar/')
        self.assertEqual(r.status_code, 200)
        self.assertTrue(Bitacora.objects.filter(accion='DESCARGAR', objeto_id=str(d.pk)).exists())

    def test_la_lista_heredada_respeta_las_faenas_del_prevencionista(self):
        AsignacionServicio.objects.create(usuario=self.cuentas['Prevencionista'], servicio=self.faena)
        ajeno = self.documento('Ajeno', self.ajena)
        propio = self.documento('Propio', self.faena)
        c = ajeno.carpeta
        self.assertEqual(self.ids('Prevencionista', f'/api/empresas/{self.empresa.pk}/departamentos/{c.departamento_id}'
                                                    f'/carpetas/{c.pk}/documentos/'), {propio.pk})
