"""Modelo de la pauta SC-PAU-APP-01: cliente → servicio → carpeta → formato → versión → campo → registro.

La configuración de campos de cada versión y los valores de cada registro se guardan como JSON
(JSONField de PostgreSQL): agregar un formato nuevo no requiere migraciones ni programar.
"""
from django.conf import settings
from django.db import models

from usuarios.models import Documento, Empresa

DEPARTAMENTOS = (('PRP', 'Prevención de Riesgos'), ('RRHH', 'RRHH y Relaciones Laborales'),
                 ('OPE', 'Operaciones'), ('ADM', 'Administración General'))
# Códigos del frontend (pauta) ↔ códigos de usuarios.Departamento.
A_CODIGO_BACKEND = {'PRP': 'PREVENCION', 'RRHH': 'RRHH', 'OPE': 'OPERACIONES', 'ADM': 'ADMINISTRACION'}
A_CODIGO_PAUTA = {v: k for k, v in A_CODIGO_BACKEND.items()}


class CarpetaBase(models.Model):
    """Carpeta de la estructura base de la pauta, común a todas las empresas."""
    departamento = models.CharField(max_length=4, choices=DEPARTAMENTOS)
    nombre = models.CharField(max_length=120)
    orden = models.PositiveSmallIntegerField(default=0)

    class Meta:
        ordering = ('orden', 'id')
        constraints = [models.UniqueConstraint(fields=('departamento', 'nombre'), name='carpeta_base_unica')]


class Servicio(models.Model):
    empresa = models.ForeignKey(Empresa, on_delete=models.PROTECT, related_name='servicios')
    nombre = models.CharField(max_length=180)
    mandante = models.CharField(max_length=180, blank=True, default='')
    lugar = models.CharField(max_length=180, blank=True, default='')
    fecha_inicio = models.DateField()
    fecha_termino = models.DateField(null=True, blank=True)

    class Meta:
        ordering = ('id',)


class TrabajadorNomina(models.Model):
    empresa = models.ForeignKey(Empresa, on_delete=models.PROTECT, related_name='nomina')
    servicio = models.ForeignKey(Servicio, on_delete=models.PROTECT, related_name='trabajadores')
    nombre = models.CharField(max_length=180)
    rut = models.CharField(max_length=12)
    cargo = models.CharField(max_length=120, blank=True, default='')
    # RF_13: de baja no se le exigen documentos ni se elige en registros nuevos; su historial se conserva.
    fecha_baja = models.DateField(null=True, blank=True)

    class Meta:
        ordering = ('nombre', 'id')
        constraints = [models.UniqueConstraint(fields=('empresa', 'rut'), name='nomina_rut_unico_por_empresa')]


class Formato(models.Model):
    class Estado(models.TextChoices):
        SIN_CONFIGURAR = 'SIN_CONFIGURAR'
        BORRADOR = 'BORRADOR'
        PUBLICADO = 'PUBLICADO'
        PAUSADO = 'PAUSADO'
        RETIRADO = 'RETIRADO'

    codigo = models.CharField(max_length=20, unique=True)
    codigo_ref = models.CharField(max_length=60, blank=True, default='')
    nombre = models.CharField(max_length=180)
    departamento = models.CharField(max_length=4, choices=DEPARTAMENTOS)
    carpeta = models.ForeignKey(CarpetaBase, on_delete=models.PROTECT, related_name='formatos')
    ola = models.PositiveSmallIntegerField(default=1)
    captura = models.JSONField(default=list)
    frecuencia = models.CharField(max_length=20, default='POR_EVENTO')
    hora_limite = models.CharField(max_length=5, null=True, blank=True)
    llena = models.CharField(max_length=120, blank=True, default='')
    firma = models.CharField(max_length=180, blank=True, default='')
    valida = models.CharField(max_length=120, blank=True, default='')
    evidencia = models.CharField(max_length=180, blank=True, default='')
    estado = models.CharField(max_length=15, choices=Estado.choices, default=Estado.SIN_CONFIGURAR)

    class Meta:
        ordering = ('id',)


class VersionFormato(models.Model):
    """Versión inmutable: guardar cambios crea la siguiente; los registros conservan la suya."""
    formato = models.ForeignKey(Formato, on_delete=models.CASCADE, related_name='versiones')
    version = models.PositiveIntegerField()
    fecha = models.DateTimeField(auto_now_add=True)
    autor = models.CharField(max_length=180)
    campos = models.JSONField()

    class Meta:
        ordering = ('version',)
        constraints = [models.UniqueConstraint(fields=('formato', 'version'), name='version_formato_unica')]


class Capacitacion(models.Model):
    """RF_09 CA1: contenido y prueba que crea el prevencionista. No se edita: los registros dependen de sus preguntas."""
    empresa = models.ForeignKey(Empresa, on_delete=models.PROTECT, related_name='capacitaciones')
    tema = models.CharField(max_length=180)
    contenido = models.TextField()
    preguntas = models.JSONField()
    puntaje_minimo = models.PositiveSmallIntegerField(default=70)
    autor = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, null=True, related_name='+')
    creado = models.DateTimeField(auto_now_add=True)
    activa = models.BooleanField(default=True)

    class Meta:
        ordering = ('tema', 'id')


class Registro(models.Model):
    class Estado(models.TextChoices):
        ENVIADO = 'ENVIADO'
        APROBADO = 'APROBADO'
        RECHAZADO = 'RECHAZADO'

    formato = models.ForeignKey(Formato, on_delete=models.PROTECT, related_name='registros')
    version = models.PositiveIntegerField()
    empresa = models.ForeignKey(Empresa, on_delete=models.PROTECT, related_name='registros')
    servicio = models.ForeignKey(Servicio, on_delete=models.PROTECT, null=True, blank=True)
    usuario = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name='registros')
    valores = models.JSONField()
    automaticos = models.JSONField()
    estado = models.CharField(max_length=10, choices=Estado.choices, default=Estado.ENVIADO)
    motivo = models.TextField(blank=True, default='')
    validado_por = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, null=True, blank=True,
                                     related_name='registros_validados')
    fecha_validacion = models.DateTimeField(null=True, blank=True)
    creado = models.DateTimeField(auto_now_add=True)
    documento = models.OneToOneField(Documento, on_delete=models.SET_NULL, null=True, blank=True, related_name='registro')
    # RNF_03: huella SHA-256 guardada al crear el registro (permite detectar alteraciones posteriores).
    hash_sha256 = models.CharField(max_length=64, blank=True, default='')
    # B-26: qué datos cubre la huella (1: valores y datos automáticos; 2: además autor, empresa, faena, versión y fecha;
    # 3: además la identidad de quienes firman y de quien valida; 4: además `contexto`).
    huella_version = models.PositiveSmallIntegerField(default=1)
    # RF_10 (F-01): nombre, RUT y cargo que tenía cada trabajador al enviar el registro, por id de su ficha.
    firmantes = models.JSONField(default=dict, blank=True)
    validador_nombre = models.CharField(max_length=310, blank=True, default='')
    # RF_10 (G-01): empresa, faena, mandante y formato como se llamaban al enviar el registro.
    contexto = models.JSONField(default=dict, blank=True)
    # RF_14 (G-03): tarea programada desde la que se llenó. Vacío si no se partió de una.
    tarea = models.ForeignKey('TareaProgramada', on_delete=models.SET_NULL, null=True, blank=True, related_name='registros')
    # Huella de la aprobación o el rechazo: estado, motivo, validador y fecha.
    hash_validacion = models.CharField(max_length=64, blank=True, default='')
    # B-08: registro rechazado que este corrige. El original se conserva sin cambios.
    corrige = models.OneToOneField('self', on_delete=models.PROTECT, null=True, blank=True, related_name='correccion')
    # Día al que corresponde, si no es el de envío (una corrección cuenta para el día del original).
    fecha_jornada = models.DateField(null=True, blank=True)
    # RF_16: identificador generado en el navegador; evita duplicar un registro al sincronizar sin conexión.
    id_cliente = models.CharField(max_length=40, null=True, blank=True, unique=True)
    # RF_09: resultado calculado en el servidor para los campos de prueba (puntaje, aprobado).
    resultado = models.JSONField(default=dict, blank=True)
    # RF_09: capacitación cuya prueba se rindió en este registro.
    capacitacion = models.ForeignKey(Capacitacion, on_delete=models.PROTECT, null=True, blank=True, related_name='registros')

    class Meta:
        ordering = ('-creado', '-id')

    def contexto_actual(self):
        s = self.servicio
        return {'codigo': self.formato.codigo, 'formato': self.formato.nombre, 'empresa': self.empresa.razon_social, 'rut': self.empresa.rut,
                'faena': s.nombre if s else None, 'mandante': s.mandante if s else None}

    def al_firmar(self):
        """Los datos con que se muestra el registro: los del momento de la firma, aunque después cambien."""
        return self.contexto or self.contexto_actual()


class ResolucionNegativa(models.Model):
    """RF_15 CA3: evaluación del prevencionista y decisión sobre la tarea que un trabajador se negó a realizar."""
    class Decision(models.TextChoices):
        DETENIDA = 'DETENIDA'
        MODIFICADA = 'MODIFICADA'
        REANUDADA = 'REANUDADA'

    registro = models.OneToOneField(Registro, on_delete=models.PROTECT, related_name='resolucion')
    decision = models.CharField(max_length=10, choices=Decision.choices)
    evaluacion = models.TextField()
    medidas = models.TextField(blank=True, default='')
    firma = models.TextField()
    usuario = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name='+')
    fecha = models.DateTimeField()


class Observacion(models.Model):
    """Observación condicionante del revisor sobre un documento (reunión 23-11-2026)."""
    documento = models.ForeignKey(Documento, on_delete=models.CASCADE, related_name='observaciones')
    autor = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    rol = models.CharField(max_length=40)
    texto = models.TextField()
    fecha = models.DateTimeField(auto_now_add=True)
    actualizar_hasta = models.DateField(null=True, blank=True)

    class Meta:
        ordering = ('fecha', 'id')


class Requisito(models.Model):
    """RF_07: catálogo de documentos exigidos. Sin empresa ni mandante es la base legal, común a todas."""
    class Alcance(models.TextChoices):
        EMPRESA = 'EMPRESA'
        TRABAJADOR = 'TRABAJADOR'

    empresa = models.ForeignKey(Empresa, on_delete=models.PROTECT, null=True, blank=True, related_name='requisitos')
    mandante = models.CharField(max_length=180, blank=True, default='')
    nombre = models.CharField(max_length=180)
    tipo_documento = models.CharField(max_length=100)
    departamento = models.CharField(max_length=4, choices=DEPARTAMENTOS, default='ADM')
    # EMPRESA: un documento para toda la empresa. TRABAJADOR: uno por cada trabajador de sus faenas.
    alcance = models.CharField(max_length=10, choices=Alcance.choices, default=Alcance.EMPRESA)
    obligatorio = models.BooleanField(default=True)
    # Si el documento no indica su vencimiento, vence a los días indicados desde su fecha.
    vigencia_dias = models.PositiveSmallIntegerField(null=True, blank=True)
    dias_aviso = models.PositiveSmallIntegerField(default=30)
    activo = models.BooleanField(default=True)

    class Meta:
        ordering = ('mandante', 'nombre', 'id')
        constraints = [models.UniqueConstraint(fields=('empresa', 'mandante', 'tipo_documento'), name='requisito_unico'),
                       models.UniqueConstraint(fields=('tipo_documento',), condition=models.Q(empresa=None),
                                               name='requisito_base_legal_unico')]


class CambioEstado(models.Model):
    """RF_07 CA9: historial de estados de cada requisito o documento exigido."""
    empresa = models.ForeignKey(Empresa, on_delete=models.PROTECT, related_name='cambios_estado')
    clave = models.CharField(max_length=40)
    requisito = models.ForeignKey(Requisito, on_delete=models.SET_NULL, null=True, blank=True, related_name='cambios')
    trabajador = models.ForeignKey(TrabajadorNomina, on_delete=models.SET_NULL, null=True, blank=True)
    documento = models.ForeignKey(Documento, on_delete=models.SET_NULL, null=True, blank=True, related_name='cambios_estado')
    anterior = models.CharField(max_length=12, blank=True, default='')
    nuevo = models.CharField(max_length=12)
    fecha = models.DateTimeField(auto_now_add=True)
    usuario = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True)
    responsable = models.CharField(max_length=180)

    class Meta:
        ordering = ('-id',)
        indexes = [models.Index(fields=('empresa', 'clave', '-id'), name='cambio_estado_ultimo')]


class AvisoVencimiento(models.Model):
    """RF_07 CA5: correo ya enviado. Si el documento cambia de vencimiento, se vuelve a avisar."""
    documento = models.ForeignKey(Documento, on_delete=models.CASCADE, related_name='avisos')
    usuario = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='+')
    fecha_vencimiento = models.DateField()
    enviado = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=('documento', 'usuario', 'fecha_vencimiento'), name='aviso_unico')]


class TareaProgramada(models.Model):
    """RF_13: calendarización de un formato en un servicio (faena)."""
    class Frecuencia(models.TextChoices):
        UNICA = 'UNICA'
        DIARIA = 'DIARIA'
        SEMANAL = 'SEMANAL'

    servicio = models.ForeignKey(Servicio, on_delete=models.PROTECT, related_name='tareas')
    formato = models.ForeignKey(Formato, on_delete=models.PROTECT, related_name='tareas')
    frecuencia = models.CharField(max_length=7, choices=Frecuencia.choices)
    fecha_inicio = models.DateField()
    fecha_fin = models.DateField(null=True, blank=True)
    hora = models.CharField(max_length=5, default='09:00')
    responsable = models.CharField(max_length=20, default='SUPERVISOR')
    # RF_13 CA2: cargos que intervienen, procedimiento de trabajo y tipos de documento que exige la tarea.
    cargos = models.JSONField(default=list, blank=True)
    procedimiento = models.CharField(max_length=180, blank=True, default='')
    documentos = models.JSONField(default=list, blank=True)
    # G-05: desde este día ya no se exige. Los días anteriores siguen contando en el calendario y el avance.
    quitada = models.DateField(null=True, blank=True)

    class Meta:
        ordering = ('fecha_inicio', 'hora', 'id')


class Bitacora(models.Model):
    """RF_12: registro de auditoría inmodificable (solo inserción; PostgreSQL bloquea UPDATE y DELETE)."""
    fecha = models.DateTimeField(auto_now_add=True)
    empresa = models.ForeignKey(Empresa, on_delete=models.PROTECT, null=True, blank=True)
    usuario = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, null=True, blank=True)
    usuario_nombre = models.CharField(max_length=180)
    rol = models.CharField(max_length=20, blank=True, default='')
    accion = models.CharField(max_length=40)
    objeto = models.CharField(max_length=60)
    objeto_id = models.CharField(max_length=40, blank=True, default='')
    detalle = models.TextField(blank=True, default='')
    ip = models.GenericIPAddressField(null=True, blank=True)

    class Meta:
        ordering = ('-fecha', '-id')

    def save(self, *args, **kwargs):
        if self.pk:
            raise ValueError('La bitácora no se modifica')
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise ValueError('La bitácora no se elimina')


class AsignacionServicio(models.Model):
    """RF_02 CA4 / RF_13: faenas a las que está asignado un usuario (supervisor, prevencionista)."""
    usuario = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='asignaciones')
    servicio = models.ForeignKey(Servicio, on_delete=models.CASCADE, related_name='asignaciones')

    class Meta:
        ordering = ('id',)
        constraints = [models.UniqueConstraint(fields=('usuario', 'servicio'), name='asignacion_unica')]


class CierreDiario(models.Model):
    """RF_14: cierre del día de una faena (completo o con observaciones)."""
    class Estado(models.TextChoices):
        COMPLETO = 'COMPLETO'
        CON_OBSERVACIONES = 'CON_OBSERVACIONES'

    servicio = models.ForeignKey(Servicio, on_delete=models.PROTECT, related_name='cierres')
    fecha = models.DateField()
    estado = models.CharField(max_length=20, choices=Estado.choices)
    observaciones = models.TextField(blank=True, default='')
    pendientes = models.JSONField(default=list, blank=True)
    usuario = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    creado = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ('-fecha', '-id')
        constraints = [models.UniqueConstraint(fields=('servicio', 'fecha'), name='cierre_unico_por_dia')]
