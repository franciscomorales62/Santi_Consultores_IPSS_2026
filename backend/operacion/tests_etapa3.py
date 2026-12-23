"""Etapa 3 de la hoja de ruta: firma, formularios, corrección de rechazados, huella ampliada y listas livianas."""
import base64
import io
import json
import tempfile
from datetime import date, timedelta
from pathlib import Path

from django.test import SimpleTestCase, override_settings
from django.utils import timezone
from PIL import Image

from usuarios.models import Documento

from .models import Bitacora, Formato, Registro, TareaProgramada
from .reglas import error_adjuntos, error_firma, error_fotos, validar_registro
from .tests import PDF, PNG
from .tests_etapa2 import Etapa2Base

HOY = date.today()


def imagen(tamano=(60, 20), formato='PNG', tipo='image/png', color=0, modo='L'):
    b = io.BytesIO()
    Image.new(modo, tamano, color).save(b, formato)
    return f'data:{tipo};base64,' + base64.b64encode(b.getvalue()).decode()


def adjunto(nombre='informe.pdf', contenido=b'%PDF-1.4\nx\n%%EOF', tipo='application/pdf'):
    return f'data:{tipo};name={nombre};base64,' + base64.b64encode(contenido).decode()


class ReglasTests(SimpleTestCase):
    def test_b11_la_firma_tiene_dimensiones_maximas(self):
        self.assertIsNone(error_firma(imagen((520, 160))))
        # El segundo supera también el límite de Pillow, que antes terminaba en un error 500.
        for tamano in ((8000, 8000), (14000, 14000)):
            self.assertIsNotNone(error_firma(imagen(tamano, modo='1')))
        self.assertIn('grande', error_firma(imagen((8000, 8000), modo='1')))

    def test_b10_minimo_de_trazo(self):
        def con_puntos(n):
            img = Image.new('RGBA', (520, 160), (0, 0, 0, 0))
            for x in range(n):
                img.putpixel((x, 5), (4, 50, 74, 255))
            b = io.BytesIO()
            img.save(b, 'PNG')
            return 'data:image/png;base64,' + base64.b64encode(b.getvalue()).decode()
        self.assertIn('vacía', error_firma(con_puntos(29)))
        self.assertIsNone(error_firma(con_puntos(30)))

    def test_b09_presente_firma_y_ausente_no(self):
        campos = [{'id': 'a', 'etiqueta': 'A', 'tipo': 'tabla', 'columnas': [
            {'id': 'e', 'etiqueta': 'E', 'tipo': 'lista', 'obligatorio': True, 'opciones': ['Presente', 'Ausente', 'Licencia']},
            {'id': 'f', 'etiqueta': 'F', 'tipo': 'firma', 'obligatorio': False}]}]
        filas = [{'e': 'Presente'}, {'e': 'Presente', 'f': PNG}, {'e': 'Ausente'}, {'e': 'Ausente', 'f': PNG}, {'e': 'Licencia'}]
        e = validar_registro(campos, {'a': filas})
        self.assertEqual(set(e), {'a.0.f', 'a.3.f'})
        self.assertEqual(e['a.0.f'], 'Falta la firma')

    def test_b32_fotos_reales(self):
        jpg = imagen(formato='JPEG', tipo='image/jpeg')
        self.assertIsNone(error_fotos([PNG, jpg]))
        for malo in ('x', 'foto.jpg', 'data:image/png;base64,roto', PDF, 5):
            self.assertIsNotNone(error_fotos([PNG, malo]), malo)
        self.assertIsNone(error_fotos([jpg, PDF], admite_pdf=True))

    def test_b32_listas_y_respuestas(self):
        campos = [{'id': 'l', 'tipo': 'lista', 'opciones': ['A', 'B']}, {'id': 'c', 'tipo': 'checklist', 'opciones': ['A', 'B']},
                  {'id': 's', 'tipo': 'sna', 'items': ['Guarda'], 'no_exige_evidencia': True}]
        self.assertEqual(validar_registro(campos, {'l': 'A', 'c': ['A', 'B'], 's': {'Guarda': 'NA'}}), {})
        self.assertEqual(validar_registro(campos, {'l': '', 'c': [], 's': {}}), {})
        for r in ('no', 'QUIZAS', None):
            self.assertEqual(set(validar_registro(campos, {'l': 'C', 'c': ['A', 'Z'], 's': {'Guarda': r}})), {'l', 'c', 's'})
        self.assertIn('s', validar_registro(campos, {'s': {'Inventado': 'SI'}}))
        # La evidencia de un ítem en NO también debe ser una foto.
        e = validar_registro(campos, {'s': {'Guarda': 'NO'}, 's__obs': 'suelta', 's__fotos': ['x']})
        self.assertEqual(set(e), {'s__fotos'})

    def test_b31_los_adjuntos_traen_su_contenido(self):
        self.assertIsNone(error_adjuntos([adjunto(), adjunto('plano%20A.png', base64.b64decode(PNG.split(',')[1]), 'image/png')]))
        self.assertIn('contenido', error_adjuntos(['informe.pdf']))
        self.assertIn('no es válido', error_adjuntos([adjunto('virus.exe')]))
        self.assertIn('no es válido', error_adjuntos([adjunto('falso.png')]))
        self.assertIn('10 MB', error_adjuntos([adjunto(contenido=b'%PDF-1.4\n' + b'x' * (6 * 1024 * 1024) + b'\n%%EOF')] * 2))


class Etapa3Base(Etapa2Base):
    def setUp(self):
        super().setUp()
        carpeta = tempfile.TemporaryDirectory()
        self.addCleanup(carpeta.cleanup)
        ajuste = override_settings(MEDIA_ROOT=carpeta.name)
        ajuste.enable()
        self.addCleanup(ajuste.disable)
        self.media = Path(carpeta.name)

    def validar(self, rid, estado='RECHAZADO', motivo='Foto borrosa', rol='Prevencionista'):
        self.como(rol)
        r = self.client.post(f'/api/registros/{rid}/validacion/', {'estado': estado, 'motivo': motivo}, format='json')
        self.assertEqual(r.status_code, 200, r.data)
        return r.data

    def rechazado(self):
        rid = self.enviar([self.companero]).data['id']
        self.validar(rid)
        return rid

    def integro(self, rid):
        self.como('Prevencionista')
        return self.client.get(f'/api/registros/{rid}/verificar/').data['integro']


class AsistenciaTests(Etapa3Base):
    def test_b09_en_el_formato_de_asistencia_ya_publicado(self):
        f = Formato.objects.get(codigo='SC-RRHH-ASI-01')
        self.como('Supervisor')

        def enviar(fila):
            return self.client.post('/api/registros/', {
                'formato_id': f.pk, 'version': 1, 'empresa_id': self.empresa.pk, 'automaticos': {},
                'valores': {'turno': 'Día', 'asistencia': [{'trabajador': self.companero.pk, **fila}]}}, format='json')
        r = enviar({'estado': 'Presente'})
        self.assertEqual((r.status_code, r.data['errores']), (400, {'asistencia.0.firma': 'Falta la firma'}))
        self.assertEqual(enviar({'estado': 'Ausente'}).status_code, 201)
        self.assertEqual(enviar({'estado': 'Presente', 'firma': PNG}).status_code, 201)


class CorreccionTests(Etapa3Base):
    def setUp(self):
        super().setUp()
        TareaProgramada.objects.all().delete()
        TareaProgramada.objects.create(servicio=self.faena, formato=self.charla, frecuencia='DIARIA', hora='23:59',
                                       fecha_inicio=HOY - timedelta(days=3))

    def estado_dia(self, dia=HOY):
        self.como('Supervisor')
        r = self.client.get(f'/api/calendario/?desde={dia}&hasta={dia}').data
        pendientes = self.client.get(f'/api/cierres/?servicio={self.faena.pk}&fecha={dia}').data['pendientes']
        return r[0]['estado'], len(pendientes)

    def faena_cumplidas(self):
        self.como('Administrador del cliente')
        return next(f for f in self.client.get('/api/cumplimiento/?nivel=faena').data if f['id'] == self.faena.pk)['vigentes']

    def test_b08_el_rechazado_vuelve_a_quedar_pendiente_y_se_corrige(self):
        rid = self.enviar([self.companero]).data['id']
        self.assertEqual((self.estado_dia(), self.faena_cumplidas()), (('CUMPLIDA', 0), 1))
        self.validar(rid)
        self.assertEqual((self.estado_dia(), self.faena_cumplidas()), (('PENDIENTE', 1), 0))
        self.como('Supervisor')
        cierre = self.client.post('/api/cierres/', {'servicio_id': self.faena.pk, 'estado': 'COMPLETO'}, format='json')
        self.assertEqual(cierre.status_code, 400)
        original = Registro.objects.get(pk=rid)
        r = self.enviar([self.companero], corrige=rid)
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual((r.data['corrige'], r.data['estado']), (rid, 'ENVIADO'))
        self.assertEqual((self.estado_dia(), self.faena_cumplidas()), (('CUMPLIDA', 0), 1))
        # El original se conserva tal cual, con su motivo, y deja de ser exigible.
        despues = Registro.objects.get(pk=rid)
        for campo in ('valores', 'automaticos', 'estado', 'motivo', 'hash_sha256', 'hash_validacion'):
            self.assertEqual(getattr(original, campo), getattr(despues, campo))
        self.assertTrue(self.integro(rid))
        self.assertFalse(despues.documento.obligatorio)
        self.assertTrue(Bitacora.objects.filter(accion='CORREGIR', objeto_id=str(r.data['id'])).exists())
        lista = {x['id']: x for x in self.client.get('/api/registros/').data}
        self.assertEqual((lista[rid]['correccion'], lista[rid]['motivo'], lista[rid]['validado_por']),
                         (r.data['id'], 'Foto borrosa', self.cuentas['Prevencionista'].get_full_name()))

    def test_la_correccion_cuenta_para_el_dia_del_original(self):
        ayer = HOY - timedelta(days=1)
        rid = self.rechazado()
        Registro.objects.filter(pk=rid).update(creado=timezone.now() - timedelta(days=1))
        self.assertEqual(self.estado_dia(ayer), ('ATRASADA', 1))
        r = self.enviar([self.companero], corrige=rid)
        self.assertEqual(r.data['fecha_jornada'], ayer.isoformat())
        self.assertEqual(self.estado_dia(ayer), ('CUMPLIDA', 0))
        self.assertEqual(self.estado_dia(HOY), ('PENDIENTE', 1))
        # Si la corrección también se rechaza, se corrige esa y conserva el día.
        self.validar(r.data['id'])
        r2 = self.enviar([self.companero], corrige=r.data['id'])
        self.assertEqual((r2.status_code, r2.data['fecha_jornada']), (201, ayer.isoformat()))

    def test_quien_puede_corregir_y_cuando(self):
        rid = self.enviar([self.companero]).data['id']
        self.assertEqual(self.enviar([self.companero], corrige=rid).status_code, 409)
        self.validar(rid)
        self.assertEqual(self.enviar([self.companero], rol='Prevencionista', corrige=rid).status_code, 403)
        self.assertEqual(self.enviar([self.companero], corrige=999999).status_code, 404)
        asistencia = Formato.objects.get(codigo='SC-RRHH-ASI-01')
        self.assertEqual(self.enviar([self.companero], corrige=rid, formato_id=asistencia.pk, version=1).status_code, 400)
        self.assertEqual(self.enviar([self.companero], corrige=rid, servicio_id=self.ajena.pk).data['servicio_id'], self.faena.pk)
        self.assertEqual(self.enviar([self.companero], corrige=rid).status_code, 409)

    def test_la_correccion_no_baja_el_cumplimiento_para_siempre(self):
        def pct():
            self.como('Administrador del cliente')
            return next(f for f in self.client.get('/api/cumplimiento/?nivel=departamento').data if f['departamento'] == 'PRP')
        rid = self.rechazado()
        self.assertEqual((pct()['requeridos'], pct()['vigentes']), (1, 0))
        nuevo = self.enviar([self.companero], corrige=rid).data['id']
        self.validar(nuevo, 'APROBADO', '')
        self.assertEqual((pct()['requeridos'], pct()['vigentes']), (1, 1))


class HuellaTests(Etapa3Base):
    def test_b26_detecta_el_cambio_de_cualquier_dato_protegido(self):
        rid = self.enviar([self.companero]).data['id']
        self.assertTrue(self.integro(rid))
        original = Registro.objects.filter(pk=rid).values().get()
        cambios = {'usuario_id': self.cuentas['Prevencionista'].pk, 'servicio_id': self.ajena.pk, 'version': 7,
                   'creado': timezone.now() - timedelta(days=2), 'fecha_jornada': HOY, 'resultado': {'x': 1},
                   'automaticos': {}, 'valores': {'tema': 'otro'}, 'estado': 'APROBADO', 'firmantes': {},
                   'formato_id': Formato.objects.exclude(pk=self.charla.pk).first().pk, 'huella_version': 1}
        for campo, valor in cambios.items():
            Registro.objects.filter(pk=rid).update(**{campo: valor})
            self.assertIs(self.integro(rid), False, campo)
            Registro.objects.filter(pk=rid).update(**{campo: original[campo]})
        self.assertIs(self.integro(rid), True)

    def test_la_validacion_tambien_queda_protegida(self):
        rid = self.rechazado()
        self.assertTrue(self.integro(rid))
        for cambio in ({'estado': 'APROBADO'}, {'motivo': 'otro'}, {'estado': 'ENVIADO'}, {'hash_validacion': ''}):
            antes = Registro.objects.filter(pk=rid).values(*cambio).get()
            Registro.objects.filter(pk=rid).update(**cambio)
            self.assertIs(self.integro(rid), False, cambio)
            Registro.objects.filter(pk=rid).update(**antes)

    def test_registros_anteriores(self):
        from .pdf_registro import generar_pdf, huella
        r = self.registro(self.faena)
        self.assertIsNone(self.integro(r.pk))
        self.assertIsNone(self.client.get(f'/api/registros/{r.pk}/').data['integro'])
        self.assertTrue(generar_pdf(r).startswith(b'%PDF'))
        self.validar(r.pk, 'APROBADO', '')
        self.assertIsNone(self.integro(r.pk))
        self.assertEqual(Registro.objects.get(pk=r.pk).hash_sha256, '')
        # Con la huella anterior sigue íntegro, también si ya estaba validado.
        v1 = self.registro(self.faena)
        Registro.objects.filter(pk=v1.pk).update(hash_sha256=huella(v1), estado='APROBADO')
        self.assertTrue(self.integro(v1.pk))

    def test_un_documento_escaneado_no_descarta_archivos_en_silencio(self):
        self.assertEqual(self.cargar(archivos=[PDF, PDF]).status_code, 400)
        self.assertEqual(self.cargar(archivos=[PDF.replace(';base64', ';name=anexo%20A.pdf;base64')]).status_code, 201)

    def test_archivo_cargado_alterado_no_se_entrega(self):
        d = self.cargar().data
        ruta = d['archivos'][0]
        self.assertEqual(self.client.get(ruta).status_code, 200)
        archivo = self.media / Documento.objects.get(pk=d['id']).archivo.name
        archivo.chmod(0o600)
        archivo.write_bytes(b'%PDF-1.4 cambiado')
        r = self.client.get(ruta)
        self.assertEqual(r.status_code, 409)
        self.assertIn('alterado', str(r.data['detail']))
        self.assertTrue(Bitacora.objects.filter(accion='ALTERADO', objeto_id=str(d['id'])).exists())


class ArchivoDelRegistroTests(Etapa3Base):
    def test_b12_el_pdf_queda_archivado_y_se_actualiza_al_validar(self):
        rid = self.enviar([self.companero]).data['id']
        doc = Registro.objects.get(pk=rid).documento
        primero = doc.archivo.name
        self.assertTrue((self.media / primero).read_bytes().startswith(b'%PDF'))
        self.assertEqual((doc.tipo_mime, doc.nombre_original.endswith(f'folio{rid:06d}.pdf')), ('application/pdf', True))
        self.validar(rid, 'APROBADO', '')
        doc.refresh_from_db()
        self.assertNotEqual(doc.archivo.name, primero)
        self.assertFalse((self.media / primero).exists())
        r = self.client.get(f'/api/documentos/{doc.pk}/descargar/')
        self.assertEqual(b''.join(r.streaming_content), (self.media / doc.archivo.name).read_bytes())
        # Si el archivo falta o fue alterado, se genera de nuevo desde el registro.
        archivo = self.media / doc.archivo.name
        archivo.chmod(0o600)
        archivo.write_bytes(b'otro')
        self.assertTrue(self.client.get(f'/api/documentos/{doc.pk}/descargar/').content.startswith(b'%PDF'))
        archivo.unlink()
        self.assertTrue(self.client.get(f'/api/documentos/{doc.pk}/descargar/').content.startswith(b'%PDF'))

    def test_el_trabajador_sigue_sin_descargar_el_pdf_de_la_cuadrilla(self):
        rid = self.enviar([self.ficha_trabajador, self.companero]).data['id']
        self.como('Trabajador')
        d = self.client.get('/api/documentos/').data[0]
        self.assertEqual(d['archivos'], [])
        self.assertEqual(self.client.get(f'/api/documentos/{d["id"]}/descargar/').status_code, 403)
        self.assertEqual(self.client.get(f'/api/registros/{rid}/pdf/').status_code, 403)

    def test_pdf_de_todos_los_tipos_de_campo(self):
        from .pdf_registro import _celda
        campo = {'tipo': 'sna', 'items': ['Guarda', 'Cable'], 'criticos': ['Guarda']}
        t = _celda(campo, {'Cable': 'NO', 'Guarda': 'SI'}, {})
        self.assertEqual([[c.text for c in f] for f in t._cellvalues], [['1. Guarda *', 'Sí'], ['2. Cable', 'No']])
        p = _celda({'tipo': 'prueba', 'preguntas': [{'texto': '¿Q?', 'opciones': ['a', 'b']}]}, {'0': 1}, {})
        self.assertEqual(p._cellvalues[0][1].text, 'b')
        a = _celda({'tipo': 'adjunto'}, [adjunto(), 'viejo.pdf'], {})
        self.assertEqual([f[0].text for f in a._cellvalues], ['Adjunto: informe.pdf', 'Adjunto: viejo.pdf (sin contenido guardado)'])


class ListasLivianasTests(Etapa3Base):
    def test_b29_veinte_registros_con_foto_pesan_menos_de_un_mega(self):
        foto = 'data:image/jpeg;base64,' + 'A' * 2_000_000
        for _ in range(23):
            Registro.objects.create(formato=self.charla, version=1, empresa=self.empresa, servicio=self.faena,
                                    usuario=self.cuentas['Supervisor'], valores={'foto': [foto]}, automaticos={'usuario': 'x'})
        self.como('Supervisor')
        r = self.client.get('/api/registros/?pagina=1')
        self.assertLess(len(json.dumps(r.data)), 1024 * 1024)
        self.assertEqual((r.data['total'], r.data['pagina'], r.data['paginas'], len(r.data['resultados'])), (23, 1, 2, 20))
        self.assertNotIn('valores', r.data['resultados'][0])
        segunda = self.client.get('/api/registros/?pagina=2').data['resultados']
        self.assertEqual(len({x['id'] for x in r.data['resultados'] + segunda}), 23)
        self.assertEqual(self.client.get('/api/registros/?pagina=9').data['resultados'], [])
        for malo in ('pagina=0', 'pagina=x', 'pagina=1&tamano=1000', 'desde=ayer'):
            self.assertEqual(self.client.get(f'/api/registros/?{malo}').status_code, 400, malo)
        # Sin página (tareas del día) también viene sin fotos, y se puede acotar por fecha.
        self.assertNotIn('valores', self.client.get(f'/api/registros/?desde={HOY}').data[0])
        self.assertEqual(self.client.get(f'/api/registros/?desde={HOY + timedelta(days=1)}').data, [])
        # El detalle sí trae las fotos.
        self.assertIn('foto', self.client.get(f'/api/registros/{segunda[0]["id"]}/').data['valores'])

    def test_documentos_no_lee_las_fotos_de_los_registros(self):
        from django.db import connection
        from django.test.utils import CaptureQueriesContext
        self.enviar([self.companero])
        self.como('Administrador del cliente')
        with CaptureQueriesContext(connection) as consultas:
            self.assertEqual(self.client.get('/api/documentos/').status_code, 200)
        self.assertFalse([q for q in consultas if '"operacion_registro"."valores"' in q['sql']])
