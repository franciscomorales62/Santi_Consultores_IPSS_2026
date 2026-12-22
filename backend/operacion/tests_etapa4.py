"""Etapa 4 de la hoja de ruta: requisitos (RF_07) y cumplimiento con un solo cálculo (RF_11)."""
import os
from datetime import date, timedelta
from io import StringIO
from unittest.mock import patch

from django.core import mail
from django.core.management import CommandError, call_command
from django.db.models import F
from django.test import override_settings

from usuarios.models import Carpeta, Departamento, Documento

from .models import (
    AsignacionServicio, AvisoVencimiento, CambioEstado, Formato, Registro, Requisito, Servicio, TareaProgramada, TrabajadorNomina,
)
from .tests import PDF, Base

HOY = date.today()
en = lambda dias: HOY + timedelta(days=dias)


class Etapa4Base(Base):
    def setUp(self):
        super().setUp()
        Requisito.objects.all().delete()
        TareaProgramada.objects.all().delete()
        TrabajadorNomina.objects.exclude(pk=self.ficha_trabajador.pk).delete()
        self.faena.mandante = 'Minera Uno'
        self.faena.save()

    def doc(self, tipo, vence=None, fichas=(), empresa=None, dep='RRHH', carpeta='Contratos', **extra):
        d, _ = Departamento.objects.get_or_create(empresa=empresa or self.empresa, codigo=dep)
        c, _ = Carpeta.objects.get_or_create(departamento=d, nombre=carpeta)
        datos = {'nombre': tipo, 'fecha_documento': HOY, 'archivo': 'x', 'nombre_original': 'x.pdf',
                 'tipo_mime': 'application/pdf', 'hash_sha256': '0' * 64, **extra}
        documento = Documento.objects.create(carpeta=c, tipo=tipo, fecha_vencimiento=vence, **datos)
        documento.trabajadores.set(fichas)
        return documento

    def requisito(self, tipo='F30', rol='Administrador del cliente', estado=201, **extra):
        self.como(rol)
        datos = {'empresa_id': self.empresa.pk, 'mandante': 'Minera Uno', 'nombre': f'Requisito {tipo}', 'tipo_documento': tipo, **extra}
        r = self.client.post('/api/requisitos/', datos, format='json')
        self.assertEqual(r.status_code, estado, r.data)
        return r.data

    def panel(self, rol='Administrador del cliente'):
        self.como(rol)
        return self.client.get('/api/cumplimiento/?nivel=panel').data

    def fila(self, rid, rol='Administrador del cliente'):
        self.como(rol)
        return next(r for r in self.client.get('/api/requisitos/').data if r['id'] == rid and r['empresa_id'] == self.empresa.pk)


class EscaneoYReactivacionTests(Etapa4Base):
    def test_b14_un_documento_escaneado_cumple_el_requisito_de_su_tipo(self):
        rid = self.requisito('F30')['id']
        datos = {'empresa_id': self.empresa.pk, 'nombre': 'F30 diciembre', 'departamento': 'RRHH', 'carpeta': 'Contratos', 'archivos': [PDF]}
        sin_tipo = self.client.post('/api/documentos/', datos, format='json')
        self.assertEqual((sin_tipo.status_code, sin_tipo.data['tipo'], self.fila(rid)['estado']), (201, 'Escaneo', 'FALTA'))
        # Los que ya se habían escaneado se pueden clasificar después.
        r = self.client.patch(f'/api/documentos/{sin_tipo.data["id"]}/', {'tipo': 'f30'}, format='json')
        self.assertEqual((r.status_code, self.fila(rid)['estado']), (200, 'VIGENTE'))
        self.assertEqual(self.client.patch(f'/api/documentos/{sin_tipo.data["id"]}/', {'tipo': ' '}, format='json').status_code, 400)
        otro = self.requisito('Seguro')['id']
        self.assertEqual(self.client.post('/api/documentos/', {**datos, 'tipo': 'Seguro'}, format='json').data['tipo'], 'Seguro')
        self.assertEqual(self.fila(otro)['estado'], 'VIGENTE')

    def test_b15_un_requisito_quitado_se_puede_volver_a_crear(self):
        rid = self.requisito('F30')['id']
        self.requisito('f30', estado=400)
        self.assertEqual(self.client.delete(f'/api/requisitos/{rid}/').status_code, 204)
        self.assertEqual(self.client.get('/api/requisitos/').data, [])
        nuevo = self.requisito('F30', nombre='F30 mensual', dias_aviso=10)
        self.assertEqual((nuevo['id'], nuevo['nombre'], nuevo['dias_aviso']), (rid, 'F30 mensual', 10))


class CatalogoTests(Etapa4Base):
    def test_b16_base_legal_solo_la_define_santi_y_rige_en_todas_las_empresas(self):
        self.requisito('RIOHS', base_legal=True, estado=403)
        r = self.requisito('RIOHS', rol='admin', base_legal=True, departamento='RRHH')
        self.assertEqual((r['base_legal'], r['mandante']), (True, ''))
        self.requisito('riohs', rol='admin', base_legal=True, estado=400)
        self.assertEqual({f['empresa_id'] for f in self.client.get('/api/requisitos/').data}, {self.empresa.pk, self.otra.pk})
        self.como('Administrador del cliente')
        self.assertEqual([f['empresa_id'] for f in self.client.get('/api/requisitos/').data], [self.empresa.pk])
        for metodo in (self.client.patch, self.client.delete):
            self.assertEqual(metodo(f'/api/requisitos/{r["id"]}/', {'nombre': 'x'}, format='json').status_code, 403)
        # La misma empresa puede exigir además el mismo tipo para un mandante.
        self.requisito('RIOHS')

    def test_editar_y_validar_campos(self):
        rid = self.requisito('F30')['id']
        url = f'/api/requisitos/{rid}/'
        r = self.client.patch(url, {'departamento': 'RRHH', 'vigencia_dias': 30, 'obligatorio': False}, format='json')
        self.assertEqual((r.data['departamento'], r.data['vigencia_dias'], r.data['obligatorio'], r.data['nombre']),
                         ('RRHH', 30, False, 'Requisito F30'))
        for malo in ({'departamento': 'X'}, {'alcance': 'X'}, {'vigencia_dias': 0}, {'vigencia_dias': 'a'}, {'dias_aviso': 0}, {'nombre': ''}):
            self.assertEqual(self.client.patch(url, malo, format='json').status_code, 400, malo)
        self.assertEqual(Requisito.objects.get(pk=rid).departamento, 'RRHH')
        # Un requisito no obligatorio se muestra, pero no baja el cumplimiento.
        self.assertEqual(self.panel()['empresas'][0]['requeridos'], 0)
        ajeno = Requisito.objects.create(empresa=self.otra, mandante='M', nombre='N', tipo_documento='T')
        self.assertEqual(self.client.patch(f'/api/requisitos/{ajeno.pk}/', {'nombre': 'x'}, format='json').status_code, 404)

    def test_vigencia_en_dias_y_documentos_sin_vencimiento(self):
        rid = self.requisito('Examen', vigencia_dias=365)['id']
        d = self.doc('Examen', fecha_documento=en(-400))
        self.assertEqual((self.fila(rid)['estado'], self.fila(rid)['fecha_vencimiento']), ('VENCIDO', en(-35).isoformat()))
        visto = next(x for x in self.client.get('/api/documentos/').data if x['id'] == d.pk)
        self.assertEqual((visto['estado'], visto['fecha_vencimiento']), ('VENCIDO', en(-35).isoformat()))
        # CA10: sin vigencia configurada no vence nunca.
        self.client.patch(f'/api/requisitos/{rid}/', {'vigencia_dias': None}, format='json')
        self.assertEqual(self.fila(rid)['estado'], 'VIGENTE')

    def test_filtro_por_estado(self):
        self.requisito('F30')
        self.requisito('Seguro')
        self.doc('Seguro')
        estados = lambda e: [r['tipo_documento'] for r in self.client.get(f'/api/requisitos/?estado={e}').data]
        self.assertEqual((estados('FALTA'), estados('VIGENTE')), (['F30'], ['Seguro']))


class ListaPorTrabajadorTests(Etapa4Base):
    def lista(self, rol='Administrador del cliente'):
        self.como(rol)
        return {t['id']: t for t in self.client.get('/api/requisitos/trabajadores/').data}

    def test_ca2_al_asignar_un_trabajador_se_genera_su_lista(self):
        self.requisito('Contrato', rol='admin', base_legal=True, alcance='TRABAJADOR')
        self.requisito('Examen', alcance='TRABAJADOR')
        self.requisito('Altura', mandante='Minera Dos', alcance='TRABAJADOR')
        self.requisito('F30')
        t = self.client.post('/api/trabajadores/', {'servicio_id': self.faena.pk, 'nombre': 'Ana Díaz', 'rut': '15555555-6'}, format='json')
        self.assertEqual(t.status_code, 201, t.data)
        ana = self.lista()[t.data['id']]
        self.assertEqual({(d['tipo_documento'], d['exigido_por'], d['estado']) for d in ana['documentos']},
                         {('Contrato', 'Base legal', 'FALTA'), ('Examen', 'Minera Uno', 'FALTA')})
        self.assertEqual((ana['total'], ana['al_dia']), (2, 0))
        # Al cambiar de faena, cambia lo que se le exige.
        dos = Servicio.objects.create(empresa=self.empresa, nombre='F2', mandante='minera dos ', fecha_inicio=HOY)
        self.client.patch(f'/api/trabajadores/{ana["id"]}/', {'servicio_id': dos.pk}, format='json')
        self.assertEqual({d['tipo_documento'] for d in self.lista()[ana['id']]['documentos']}, {'Contrato', 'Altura'})

    def test_el_documento_de_un_trabajador_no_cubre_a_otro(self):
        otro = TrabajadorNomina.objects.create(empresa=self.empresa, servicio=self.faena, nombre='Otro', rut='15555555-6')
        rid = self.requisito('Contrato', alcance='TRABAJADOR')['id']
        self.doc('Contrato', fichas=[self.ficha_trabajador])
        self.assertEqual(self.fila(rid)['trabajadores'], {'total': 2, 'al_dia': 1})
        self.assertEqual(self.fila(rid)['estado'], 'FALTA')
        lista = self.lista()
        self.assertEqual((lista[self.ficha_trabajador.pk]['al_dia'], lista[otro.pk]['al_dia']), (1, 0))
        propia = self.lista('Trabajador')
        self.assertEqual(list(propia), [self.ficha_trabajador.pk])
        self.como('Trabajador')
        for url in ('/api/requisitos/', f'/api/requisitos/{rid}/historial/'):
            self.assertEqual(self.client.get(url).status_code, 403)

    def test_faena_terminada_y_alcance_del_supervisor(self):
        ajena = Servicio.objects.create(empresa=self.empresa, nombre='Ajena', mandante='Minera Uno', fecha_inicio=en(-90))
        lejano = TrabajadorNomina.objects.create(empresa=self.empresa, servicio=ajena, nombre='Lejano', rut='15555555-6')
        rid = self.requisito('Contrato', alcance='TRABAJADOR')['id']
        self.assertEqual(self.fila(rid)['trabajadores']['total'], 2)
        self.assertNotIn(lejano.pk, self.lista('Supervisor'))
        self.assertNotIn('Lejano', str(self.panel('Supervisor')))
        ajena.fecha_termino = en(-1)
        ajena.save()
        self.assertEqual(self.fila(rid)['trabajadores']['total'], 1)


class UnSoloCalculoTests(Etapa4Base):
    def test_b07_coincide_con_un_calculo_a_mano_en_todas_las_secciones(self):
        self.requisito('F30')                                       # falta
        self.requisito('Seguro')                                    # por vencer: cuenta
        self.requisito('Contrato', alcance='TRABAJADOR')            # 2 trabajadores: 1 al día, 1 falta
        TrabajadorNomina.objects.create(empresa=self.empresa, servicio=self.faena, nombre='Otro', rut='15555555-6')
        self.doc('Seguro', en(10), dep='ADM', carpeta='Seguros')
        self.doc('Seguro', en(-100), dep='ADM', carpeta='Seguros')  # versión anterior: no se cuenta aparte
        self.doc('Contrato', fichas=[self.ficha_trabajador])
        self.doc('Plan', en(-1), dep='OPERACIONES', carpeta='Planes')  # obligatorio y vencido
        Documento.objects.filter(tipo='Plan').update(trabajador='Nombre antiguo')
        self.doc('Nota', en(-1), obligatorio=False)                 # no se exige
        p = self.panel()
        esperado = {'requeridos': 5, 'vigentes': 2, 'por_vencer': 1, 'vencidos': 1, 'faltantes': 2, 'porcentaje': 40, 'semaforo': 'ROJO'}
        self.assertEqual({k: p['empresas'][0][k] for k in esperado}, esperado)
        faena = next(f for f in p['faenas'] if f['id'] == self.faena.pk)['documentos']
        self.assertEqual((faena['requeridos'], faena['vigentes']), (4, 2))
        for nivel in ('departamentos', 'carpetas'):
            self.assertEqual((sum(f['requeridos'] for f in p[nivel]), sum(f['vigentes'] for f in p[nivel])), (5, 2), nivel)
        self.assertEqual(self.client.get('/api/cumplimiento/').data, p['empresas'])
        self.assertEqual([(i['nombre'], i['estado']) for i in p['pendientes']],
                         [('Plan', 'VENCIDO'), ('Requisito Contrato', 'FALTA'), ('Requisito F30', 'FALTA'), ('Requisito Seguro', 'POR_VENCER')])
        self.assertEqual((p['total_pendientes'], p['pendientes'][0]['trabajador']), (4, 'Nombre antiguo'))
        # Las alertas dicen lo mismo: la póliza antigua ya fue reemplazada.
        alertas = self.client.get('/api/alertas/').data
        self.assertEqual({a['titulo'] for a in alertas if a['tipo'] == 'VENCIDO'}, {'Nota', 'Plan'})

    def test_un_registro_por_aprobar_no_esta_vigente(self):
        d = self.doc('Registro', archivo='', origen='FORMATO')
        r = Registro.objects.create(formato=Formato.objects.first(), version=1, empresa=self.empresa, usuario=self.cuentas['Supervisor'],
                                    valores={}, automaticos={}, documento=d)
        estado = lambda: (self.panel()['empresas'][0]['vigentes'], next(x['estado'] for x in self.client.get('/api/documentos/').data))
        self.assertEqual(estado(), (0, 'POR_APROBAR'))
        for nuevo, esperado in (('RECHAZADO', (0, 'RECHAZADO')), ('APROBADO', (1, 'VIGENTE'))):
            r.estado = nuevo
            r.save()
            self.assertEqual(estado(), esperado)

    def test_el_porcentaje_no_se_redondea_a_favor(self):
        from .cumplimiento import porcentaje, semaforo
        self.assertEqual([porcentaje(*x) for x in ((0, 0), (5, 9), (199, 200), (896, 1000), (3, 3))], [100, 55, 99, 89, 100])
        self.assertEqual([semaforo(x) for x in (90, 89, 70, 69)], ['VERDE', 'AMARILLO', 'AMARILLO', 'ROJO'])

    def test_el_trabajador_no_ve_el_panel_y_nivel_desconocido(self):
        self.como('Trabajador')
        self.assertEqual(self.client.get('/api/cumplimiento/?nivel=panel').status_code, 403)
        self.como('Revisor')
        self.assertEqual(self.client.get('/api/cumplimiento/?nivel=x').status_code, 400)


class HistorialTests(Etapa4Base):
    def historial(self, rid):
        self.como('Administrador del cliente')
        return [(c['anterior'], c['nuevo'], c['responsable']) for c in self.client.get(f'/api/requisitos/{rid}/historial/').data]

    def test_ca9_guarda_quien_o_que_proceso_cambio_el_estado(self):
        admin = self.cuentas['Administrador del cliente'].get_full_name()
        rid = self.requisito('Seguro')['id']
        carpeta = self.carpeta('Reportes diarios')
        self.como('Supervisor')
        quien = self.cuentas['Supervisor'].get_full_name()
        r = self.client.post('/api/documentos/', {'empresa_id': self.empresa.pk, 'nombre': 'Póliza', 'departamento': 'OPE', 'tipo': 'Seguro',
                                                  'carpeta': carpeta['nombre'], 'archivos': [PDF], 'fecha_vencimiento': en(90).isoformat()}, format='json')
        self.assertEqual(r.status_code, 201, r.data)
        esperado = [('FALTA', 'VIGENTE', quien), (None, 'FALTA', admin)]
        self.assertEqual(self.historial(rid), esperado)
        # Pasa el tiempo: aunque lo descubra la acción de otra persona, el cambio es del proceso automático.
        Documento.objects.filter(pk=r.data['id']).update(fecha_vencimiento=en(-1))
        self.requisito('Otro')
        esperado.insert(0, ('VIGENTE', 'VENCIDO', 'Proceso automático'))
        self.assertEqual(self.historial(rid), esperado)
        call_command('avisar_vencimientos', stdout=StringIO())
        self.assertEqual(self.historial(rid), esperado)

    def test_el_historial_no_se_ve_desde_otra_empresa(self):
        ajeno = Requisito.objects.create(empresa=self.otra, mandante='M', nombre='N', tipo_documento='T')
        self.como('Administrador del cliente')
        self.assertEqual(self.client.get(f'/api/requisitos/{ajeno.pk}/historial/').status_code, 404)
        legal = self.requisito('RIOHS', rol='admin', base_legal=True)['id']
        self.assertEqual(CambioEstado.objects.filter(requisito=legal).count(), 2)
        self.assertEqual(len(self.historial(legal)), 1)


@override_settings(EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend')
class AvisosTests(Etapa4Base):
    def setUp(self):
        super().setUp()
        parche = patch.dict(os.environ, SANTIAPP_SMTP_HOST='')
        parche.start()
        self.addCleanup(parche.stop)

    def avisar(self):
        antes = len(mail.outbox)
        call_command('avisar_vencimientos', stdout=StringIO())
        return mail.outbox[antes:]

    def test_ca5_avisa_una_sola_vez_a_los_responsables(self):
        self.requisito('Seguro')
        d = self.doc('Seguro', en(15))
        self.doc('Contrato', en(16))
        self.doc('Vencido', en(-1))
        self.doc('Ajeno', en(5), empresa=self.otra)
        correos = self.avisar()
        self.assertEqual({c.to[0] for c in correos}, {self.cuentas[r].email for r in ('Administrador del cliente', 'Prevencionista')})
        self.assertIn('Seguro', correos[0].body)
        for ausente in ('Contrato', 'Vencido', 'Ajeno'):
            self.assertNotIn(ausente, correos[0].body)
        self.assertEqual(self.avisar(), [])
        # Si se corrige el vencimiento, corresponde un aviso nuevo; si se renueva el documento, ninguno.
        Documento.objects.filter(pk=d.pk).update(fecha_vencimiento=F('fecha_vencimiento') - timedelta(days=5))
        self.assertEqual(len(self.avisar()), 2)
        Documento.objects.filter(pk=d.pk).update(fecha_vencimiento=en(3))
        self.doc('Seguro', en(200))
        self.assertEqual(self.avisar(), [])

    def test_el_prevencionista_solo_recibe_lo_de_sus_faenas(self):
        AsignacionServicio.objects.create(usuario=self.cuentas['Prevencionista'], servicio=self.faena)
        ajena = Servicio.objects.create(empresa=self.empresa, nombre='Ajena', fecha_inicio=HOY)
        self.doc('Plan', en(5), servicio=ajena)
        self.assertEqual([c.to[0] for c in self.avisar()], [self.cuentas['Administrador del cliente'].email])

    @override_settings(EMAIL_BACKEND='django.core.mail.backends.smtp.EmailBackend')
    def test_sin_correo_configurado_lo_informa_y_no_marca_avisos(self):
        self.doc('Seguro', en(5))
        with self.assertRaisesMessage(CommandError, 'SANTIAPP_SMTP_HOST'):
            self.avisar()
        self.assertFalse(AvisoVencimiento.objects.exists())
        self.assertTrue(CambioEstado.objects.exists())

    def test_si_el_correo_falla_se_reintenta(self):
        self.doc('Seguro', en(5))
        with patch('django.core.mail.EmailMessage.send', side_effect=OSError), self.assertRaises(CommandError):
            self.avisar()
        self.assertFalse(AvisoVencimiento.objects.exists())
        self.assertEqual(len(self.avisar()), 2)


class MismaProgramacionTests(Etapa4Base):
    def test_b18_una_tarea_de_hoy_se_atrasa_al_pasar_su_hora(self):
        f = Formato.objects.get(codigo='SC-PRP-CHA-01')
        for hora in ('00:00', '23:59'):
            TareaProgramada.objects.create(servicio=self.faena, formato=f, frecuencia='DIARIA', fecha_inicio=HOY, hora=hora)
        self.como('Supervisor')
        eventos = self.client.get(f'/api/calendario/?desde={HOY}&hasta={en(1)}').data
        self.assertEqual([(e['hora'], e['estado']) for e in eventos],
                         [('00:00', 'ATRASADA'), ('23:59', 'PENDIENTE'), ('00:00', 'PENDIENTE'), ('23:59', 'PENDIENTE')])
