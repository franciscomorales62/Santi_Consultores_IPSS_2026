"""Etapa 6 (B-25, RF_16 CA3): un registro guardado sin señal cuenta para el día en que se hizo."""
from datetime import timedelta

from django.utils import timezone

from .models import Registro, TareaProgramada
from .pdf_registro import generar_pdf, generar_pdf_cierre, nombre_archivo, verificar
from .models import CierreDiario
from .tests_etapa5 import Etapa5, parrafos


class HoraDeCreacionTests(Etapa5):
    def setUp(self):
        super().setUp()
        self.ahora = timezone.localtime()

    def enviar(self, creado, enviado=None, **extra):
        local = timezone.localtime(creado)
        return self.charla(self.uno, automaticos={'fecha': f'{local:%Y-%m-%d}', 'hora': f'{local:%H:%M}', 'momento': creado.isoformat()},
                           enviado=(enviado or timezone.now()).isoformat(), **extra)

    def dia(self, r):
        return r.data['fecha_jornada'] or timezone.localdate().isoformat()

    def test_lo_de_ayer_enviado_hoy_figura_ayer(self):
        ayer = self.ahora.replace(hour=9, minute=15) - timedelta(days=1)
        self.como('Administrador del cliente')
        f = self.charla(self.uno)  # uno de hoy, para comprobar que no se mezclan
        self.assertIsNone(f.data['fecha_jornada'])
        formato = Registro.objects.get(pk=f.data['id']).formato
        TareaProgramada.objects.filter(servicio=self.faena).delete()
        TareaProgramada.objects.create(servicio=self.faena, formato=formato, frecuencia='DIARIA', fecha_inicio=ayer.date(), hora='08:30',
                                       responsable='SUPERVISOR')
        pendientes = lambda: self.client.get(f'/api/cierres/?servicio={self.faena.pk}&fecha={ayer.date()}').data['pendientes']
        self.assertEqual(len(pendientes()), 1)
        r = self.enviar(ayer)
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data['fecha_jornada'], ayer.date().isoformat())
        self.assertEqual((r.data['automaticos']['fecha'], r.data['automaticos']['hora']), (ayer.date().isoformat(), '09:15'))
        self.assertEqual(pendientes(), [])
        eventos = self.client.get(f'/api/calendario/?desde={ayer.date()}&hasta={ayer.date()}').data
        self.assertEqual([e['estado'] for e in eventos], ['CUMPLIDA'])
        reg = Registro.objects.get(pk=r.data['id'])
        # Se conservan las dos horas, en el registro y en el PDF.
        self.assertEqual(timezone.localdate(reg.creado), self.ahora.date())
        self.assertEqual(reg.automaticos['fecha_servidor'][:10], self.ahora.date().isoformat())
        self.assertEqual(reg.documento.fecha_documento, ayer.date())
        self.assertTrue(verificar(reg))
        self.assertIn(f'{ayer:%Y%m%d}', nombre_archivo(reg))
        texto = parrafos(generar_pdf, reg)
        self.assertIn(f'{ayer:%d-%m-%Y} 09:15', texto)
        self.assertIn('Llenado en el dispositivo', texto)
        self.assertNotIn('Hora por revisar', texto)
        cierre = CierreDiario.objects.create(servicio=self.faena, fecha=ayer.date(), estado='COMPLETO', usuario=self.admin, pendientes=[])
        self.assertIn('09:15', parrafos(generar_pdf_cierre, cierre, [reg]))

    def test_un_registro_en_linea_no_cambia(self):
        r = self.enviar(timezone.now())
        self.assertIsNone(r.data['fecha_jornada'])
        self.assertFalse(r.data['automaticos']['revisar_hora'])
        self.assertNotIn('Llenado en el dispositivo', parrafos(generar_pdf, Registro.objects.get(pk=r.data['id'])))

    def test_un_reloj_mal_puesto_no_cambia_el_dia_y_queda_senalado(self):
        # El dispositivo va 3 días adelantado; el registro esperó una hora.
        reloj = timezone.now() + timedelta(days=3)
        r = self.enviar(reloj - timedelta(minutes=1), reloj)
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data['automaticos']['fecha'], timezone.localdate(timezone.now() - timedelta(minutes=1)).isoformat())
        self.assertTrue(r.data['automaticos']['revisar_hora'])
        self.assertIn('Hora por revisar', parrafos(generar_pdf, Registro.objects.get(pk=r.data['id'])))

    def test_rechaza_una_fecha_futura_y_senala_una_muy_antigua(self):
        futuro = timezone.now() + timedelta(days=2)
        r = self.enviar(futuro, timezone.now())
        self.assertEqual(r.status_code, 400)
        self.assertIn('futuro', r.data['detail'])
        r = self.enviar(timezone.now() - timedelta(days=20))
        self.assertTrue(r.data['automaticos']['revisar_hora'])
        self.assertEqual(self.dia(r), (self.ahora - timedelta(days=20)).date().isoformat())
        # Un reloj sin configurar (años de diferencia) queda en el día de llegada.
        r = self.enviar(timezone.now() - timedelta(days=5000))
        self.assertIsNone(r.data['fecha_jornada'])
        self.assertTrue(r.data['automaticos']['revisar_hora'])

    def test_los_pendientes_de_la_version_anterior_usan_su_fecha_y_hora(self):
        ayer = self.ahora - timedelta(days=1)
        r = self.charla(self.uno, automaticos={'fecha': f'{ayer:%Y-%m-%d}', 'hora': '10:20'})
        self.assertEqual(r.data['fecha_jornada'], ayer.date().isoformat())
        for datos in ({}, {'fecha': 'x', 'hora': 'y'}, {'momento': 'x'}, {'momento': '2026-13-45T99:00:00Z'}):
            self.assertEqual(self.charla(self.uno, automaticos=datos, enviado=[1]).status_code, 201)

    def test_reenviar_no_duplica_ni_cambia_la_hora(self):
        ayer = timezone.now() - timedelta(days=1)
        a, b = (self.enviar(ayer, id_cliente='uno-solo') for _ in range(2))
        self.assertEqual((a.status_code, b.status_code, a.data['id']), (201, 200, b.data['id']))
        self.assertEqual(a.data['automaticos'], b.data['automaticos'])
