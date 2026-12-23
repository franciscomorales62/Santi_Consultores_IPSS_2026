"""F-01 (RF_10): quien firmó se conserva como estaba al firmar, aunque su ficha o su cuenta cambien después."""
from importlib import import_module
from unittest.mock import patch

from django.apps import apps

from . import pdf_registro
from .models import Bitacora, Registro
from .tests import PNG
from .tests_etapa3 import Etapa3Base


class IdentidadTests(Etapa3Base):
    def setUp(self):
        super().setUp()
        self.nombre, self.rut = self.companero.nombre, self.companero.rut
        self.rid = self.enviar([self.companero]).data['id']

    def editar_ficha(self):
        self.como('Administrador del cliente')
        r = self.client.patch(f'/api/trabajadores/{self.companero.pk}/', {'nombre': 'Otra Persona', 'rut': '11.111.111-1', 'cargo': 'Otro'}, format='json')
        self.assertEqual(r.status_code, 200, r.data)

    def textos_pdf(self):
        """Textos que se escriben en el PDF del registro."""
        vistos, original = [], pdf_registro._txt
        with patch.object(pdf_registro, '_txt', side_effect=lambda v: vistos.append(str(v)) or original(v)):
            pdf_registro.generar_pdf(Registro.objects.get(pk=self.rid))
        return ' | '.join(vistos)

    def test_editar_la_ficha_no_cambia_quien_firmo(self):
        self.editar_ficha()
        self.como('Prevencionista')
        d = self.client.get(f'/api/registros/{self.rid}/').data
        self.assertEqual([(t['nombre'], t['rut']) for t in d['nomina']], [(self.nombre, self.rut)])
        self.assertTrue(d['integro'])
        self.validar(self.rid, 'APROBADO', '')  # la aprobación vuelve a generar el PDF archivado
        texto = self.textos_pdf()
        self.assertIn(f'{self.nombre} · {self.rut}', texto)
        self.assertNotIn('Otra Persona', texto)

    def test_alterar_la_identidad_guardada_se_detecta(self):
        r = Registro.objects.get(pk=self.rid)
        r.firmantes[str(self.companero.pk)]['nombre'] = 'Otra Persona'
        r.save(update_fields=['firmantes'])
        self.assertIs(self.integro(self.rid), False)

    def test_la_bitacora_guarda_los_datos_anteriores(self):
        self.editar_ficha()
        detalle = Bitacora.objects.filter(accion='EDITAR', objeto='nomina').first().detalle
        self.assertIn(f'nombre: {self.nombre} → Otra Persona', detalle)
        self.assertIn(f'RUT: {self.rut} → 11111111-1', detalle)

    def test_renombrar_las_cuentas_no_cambia_quien_registro_ni_quien_valido(self):
        validador = self.validar(self.rid, 'APROBADO', '')['validado_por']
        autor = Registro.objects.get(pk=self.rid).automaticos['usuario']
        for rol in ('Supervisor', 'Prevencionista'):
            cuenta = self.cuentas[rol]
            cuenta.first_name, cuenta.last_name = 'Cuenta', 'Cambiada'
            cuenta.save()
        self.como('Prevencionista')
        self.assertEqual(self.client.get(f'/api/registros/{self.rid}/').data['validado_por'], validador)
        texto = self.textos_pdf()
        self.assertIn(autor, texto)
        self.assertIn(validador, texto)
        self.assertNotIn('Cuenta Cambiada', texto)
        Registro.objects.filter(pk=self.rid).update(validador_nombre='Otro')
        self.assertIs(self.integro(self.rid), False)

    def test_la_migracion_completa_los_registros_anteriores_sin_tocar_su_huella(self):
        r = Registro.objects.get(pk=self.rid)
        r.firmantes, r.huella_version = {}, 2
        r.hash_sha256 = pdf_registro.huella(r)
        r.save()
        import_module('operacion.migrations.0009_identidad_de_quien_firma').completar(apps, None)
        despues = Registro.objects.get(pk=self.rid)
        self.assertEqual(despues.firmantes[str(self.companero.pk)]['rut'], self.rut)
        self.assertEqual(despues.hash_sha256, r.hash_sha256)
        self.assertTrue(self.integro(self.rid))
        self.editar_ficha()
        self.assertIn(self.nombre, self.textos_pdf())

    def test_la_resolucion_de_una_negativa_conserva_a_quien_la_firmo(self):
        from .models import Formato
        f = Formato.objects.get(codigo='SC-PRP-NEG-01')
        self.como('Supervisor')
        rid = self.client.post('/api/registros/', {
            'formato_id': f.pk, 'version': f.versiones.last().version, 'empresa_id': self.empresa.pk, 'automaticos': {},
            'valores': {'trabajador': self.companero.pk, 'tarea': 'Izaje', 'riesgo': 'Viento', 'firma_trabajador': PNG}}, format='json').data['id']
        self.como('Prevencionista')
        r = self.client.post(f'/api/registros/{rid}/resolucion/', {'decision': 'DETENIDA', 'evaluacion': 'Riesgo real', 'firma': PNG}, format='json')
        self.assertEqual(r.status_code, 201, r.data)
        antes = r.data['resolucion']['usuario']
        self.cuentas['Prevencionista'].first_name = 'Cambiada'
        self.cuentas['Prevencionista'].save()
        d = self.client.get(f'/api/registros/{rid}/').data
        self.assertEqual((d['resolucion']['usuario'], d['integro']), (antes, True))
