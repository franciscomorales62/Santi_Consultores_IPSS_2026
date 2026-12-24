// Tipos del dominio SantiApp. Los nombres de campo siguen el modelo Django
// (snake_case) para que la API se consuma sin transformaciones.
//
// Modelo genérico definido en la pauta SC-PAU-APP-01 (etapa 0):
//   cliente → servicio → carpeta → formato → versión → campo → registro → evidencia

/** Roles de la pauta SC-PAU-APP-01, sección 4. */
export type Rol =
  | 'SUPER_ADMIN'
  | 'ADMIN_CLIENTE'
  | 'SUPERVISOR'
  | 'PREVENCIONISTA'
  | 'TRABAJADOR'
  | 'REVISOR'

export interface Usuario {
  id: number
  nombre: string
  correo: string
  rol: Rol
  /** null solo para el Super administrador de Santi Consultores (ve todas las empresas). */
  empresa_id: number | null
  /** Servicio o faena asignada (supervisor, prevencionista, trabajador). */
  servicio_id?: number | null
  /** H-03: todas las faenas asignadas (si hay más de una, se elige al llenar). */
  servicios_ids?: number[]
  /** RUT de la persona; único dentro de cada empresa (RF_04). */
  rut?: string
  activo?: boolean
  /** La cuenta usa la clave inicial (1234) y debe cambiarla antes de seguir. */
  debe_cambiar_clave?: boolean
  /** Empresas donde la misma persona tiene cuenta (mismo correo y clave): puede cambiar sin reingresar. */
  empresas_disponibles?: OpcionEmpresa[]
  /** RNF_01: secreto de la cuenta para cifrar en el dispositivo los registros pendientes de envío. */
  clave_local?: string
}

export type UsuarioInput = Required<Pick<Usuario, 'nombre' | 'correo' | 'rut' | 'rol' | 'empresa_id' | 'activo'>> & { servicio_id?: number | null }

/** Cliente (RF_03), igual a la tabla empresas_empresa del backend. */
export interface Empresa {
  id: number
  nombre: string
  rut: string
  correo: string
  telefono: string
  activo: boolean
  fecha_creacion: string
}

export type EmpresaInput = Omit<Empresa, 'id' | 'fecha_creacion'>

/** Servicio, faena u orden de trabajo de un cliente. */
export interface Servicio {
  id: number
  empresa_id: number
  nombre: string
  mandante: string
  lugar?: string
  fecha_inicio: string
  fecha_termino: string | null
}

export type ServicioInput = Omit<Servicio, 'id'>
export type TrabajadorInput = Omit<Trabajador, 'id' | 'empresa_id' | 'fecha_baja'>

export interface Asignacion {
  id: number
  usuario_id: number
  servicio_id: number
  usuario?: string
  servicio?: string
}

/** Trabajador de la nómina de un cliente (se selecciona en los formatos). */
export interface Trabajador {
  id: number
  empresa_id: number
  servicio_id: number
  nombre: string
  rut: string
  cargo: string
  /** RF_13: de baja no se elige en registros nuevos ni se le exigen documentos; su historial se conserva. */
  activo?: boolean
  fecha_baja?: string | null
}

/** Áreas de la codificación SC-[ÁREA]-[TIPO]-[N°]. */
export type Departamento = 'PRP' | 'RRHH' | 'OPE' | 'ADM'

export interface Carpeta {
  id: number
  departamento: Departamento
  nombre: string
  orden: number
  /** null = carpeta base de la pauta, común a todas las empresas; con valor = carpeta propia de una empresa. */
  empresa_id?: number | null
}

export interface CarpetaInput {
  empresa_id: number
  departamento: Departamento
  nombre: string
}

// ---------------------------------------------------------------------------
// Formatos configurables
// ---------------------------------------------------------------------------

/** Tipos de campo que exige el constructor (pauta, sección 4). */
export type TipoCampo =
  | 'texto'
  | 'texto_largo'
  | 'numero'
  | 'fecha'
  | 'hora'
  | 'lista'
  | 'sna'
  | 'checklist'
  | 'foto'
  | 'firma'
  | 'adjunto'
  | 'trabajador'
  | 'tabla'
  | 'escaneo'
  | 'prueba'

/** RF_09: pregunta de selección múltiple de una prueba de capacitación. */
export interface PreguntaPrueba {
  texto: string
  opciones: string[]
  /** Índice de la alternativa correcta. El servidor solo la envía a quien edita la prueba. */
  correcta?: number
}

/** RF_09: contenido y prueba que crea el prevencionista. */
export interface Capacitacion {
  id: number
  empresa_id: number
  tema: string
  contenido: string
  preguntas: PreguntaPrueba[]
  puntaje_minimo: number
  activa: boolean
  autor: string
  creado: string
}
export type CapacitacionInput = Pick<Capacitacion, 'empresa_id' | 'tema' | 'contenido' | 'preguntas' | 'puntaje_minimo'>

/** RF_09 CA3: la última prueba de ese tema está reprobada. `capacitacion_id`: con cuál se puede repetir. */
export interface Reinduccion {
  empresa_id: number
  trabajador_id: number
  trabajador: string
  servicio_id: number
  tema: string
  puntaje: number
  registro_id: number
  fecha: string
  capacitacion_id: number | null
}

export interface ResultadoPrueba {
  puntaje: number
  correctas: number
  total: number
  aprobado: boolean
  /** En una lista de asistentes, quién la rindió. */
  trabajador_id?: number | null
}

export interface Campo {
  id: string
  etiqueta: string
  tipo: TipoCampo
  obligatorio: boolean
  ayuda?: string
  /** lista y checklist: opciones a elegir. */
  opciones?: string[]
  /** sna: preguntas que se responden Sí / No / N.A. */
  items?: string[]
  /** sna: preguntas críticas (si son No, el resultado es NO APTO). */
  criticos?: string[]
  /** sna: regla de la pauta "si una respuesta es No, exigir foto y observación". */
  no_exige_evidencia?: boolean
  /** numero: rango permitido. */
  min?: number
  max?: number
  /** foto: cantidad mínima de fotos. */
  min_fotos?: number
  /** prueba (RF_09): preguntas de selección múltiple y puntaje mínimo para aprobar (0–100). */
  preguntas?: PreguntaPrueba[]
  puntaje_minimo?: number
  /** prueba: las preguntas se toman de la capacitación elegida al llenar. */
  de_capacitacion?: boolean
  /** tabla: columnas (sin tablas anidadas) y mínimo de filas. */
  columnas?: Campo[]
  min_filas?: number
  /** tabla con columna trabajador: precarga toda la nómina del servicio. */
  precargar_nomina?: boolean
}

export type Captura = 'F' | 'E' | 'Fo' | 'Fi'
export type Frecuencia = 'DIARIA' | 'SEMANAL' | 'MENSUAL' | 'POR_EVENTO' | 'POR_TAREA' | 'POR_INGRESO' | 'POR_SERVICIO' | 'SEGUN_PROGRAMA'
export type EstadoFormato = 'SIN_CONFIGURAR' | 'BORRADOR' | 'PUBLICADO' | 'PAUSADO' | 'RETIRADO'

export interface VersionFormato {
  version: number
  fecha: string
  autor: string
  campos: Campo[]
}

export interface Formato {
  id: number
  codigo: string
  /** Código interno de Santi Consultores en el formato original (p. ej. CL-HER-05, R-30-SC-SSOMA). */
  codigo_ref?: string
  nombre: string
  departamento: Departamento
  carpeta_id: number
  ola: 1 | 2 | 3
  captura: Captura[]
  frecuencia: Frecuencia
  hora_limite: string | null
  llena: string
  firma: string
  valida: string
  evidencia: string
  estado: EstadoFormato
  /** Historial: los registros guardan la versión con que se llenaron. */
  versiones: VersionFormato[]
}

/** Datos que agrega el sistema; el usuario no los escribe (pauta, sección 2). */
export interface DatosAutomaticos {
  fecha: string
  hora: string
  usuario: string
  dispositivo: string
  version_formato: number
  gps: string | null
  /** RF_16 CA3: instante en que se llenó, según el dispositivo. */
  momento?: string
  /** Los pone el servidor: cuándo se llenó, cuándo llegó y si la hora del dispositivo no es confiable. */
  creado?: string
  fecha_servidor?: string
  revisar_hora?: boolean
}

export type ValorCampo =
  | string
  | number
  | null
  | string[]
  | Record<string, 'SI' | 'NO' | 'NA'>
  | Record<string, unknown>[]

export type EstadoRegistro = 'ENVIADO' | 'APROBADO' | 'RECHAZADO'

/** RF_15 CA3: resolución de una negativa a realizar una tarea. */
export type DecisionNegativa = 'DETENIDA' | 'MODIFICADA' | 'REANUDADA'
export interface ResolucionInput {
  decision: DecisionNegativa
  evaluacion: string
  medidas: string
  firma: string
}
export interface ResolucionNegativa extends ResolucionInput {
  usuario: string
  fecha: string
}

export interface Registro {
  id: number
  /** Nombre del formato (lo envía el servidor). */
  formato?: string
  formato_id: number
  codigo: string
  version: number
  empresa_id: number
  servicio_id: number
  usuario_id: number
  /** Valores por id de campo. La evidencia de un ítem en NO va en `<id>__obs` y `<id>__fotos`. */
  valores: Record<string, ValorCampo>
  automaticos: DatosAutomaticos
  estado: EstadoRegistro
  motivo?: string | null
  /** RNF_03: huella guardada al crear. */
  hash_sha256?: string | null
  /** RF_09: puntaje calculado en el servidor por campo de prueba. */
  resultado?: Record<string, ResultadoPrueba>
  /** RF_09: capacitación cuya prueba se rindió. */
  capacitacion_id?: number | null
  /** RF_14: tarea programada desde la que se llenó. */
  tarea_id?: number | null
  tema?: string | null
  /** RF_15: decisión del prevencionista, si el registro es una negativa ya resuelta. */
  decision?: DecisionNegativa | null
  /** RF_16: identificador generado en el dispositivo (evita duplicados al sincronizar). */
  id_cliente?: string | null
  creado?: string | null
  /** B-08: registro rechazado que este corrige, y el que corrige a este. */
  corrige?: number | null
  correccion?: number | null
  /** Día al que corresponde una corrección (el del registro original). */
  fecha_jornada?: string | null
  validado_por?: string | null
}

/** B-29: registro en las listas, sin respuestas, firmas ni fotos. */
export type RegistroResumen = Omit<Registro, 'valores'>
export interface PaginaRegistros {
  total: number
  pagina: number
  paginas: number
  resultados: RegistroResumen[]
}

export type RegistroInput = Omit<Registro, 'id' | 'estado' | 'formato' | 'correccion' | 'fecha_jornada' | 'validado_por' | 'tema' | 'decision'>

/** H-10: detalle de un registro para revisarlo antes de aprobar. */
export interface RegistroDetalle extends Registro {
  formato: string
  campos: Campo[]
  servicio: string | null
  usuario: string
  nomina: Trabajador[]
  resolucion?: ResolucionNegativa | null
  /** null: el registro es anterior a la huella. */
  integro: boolean | null
}

/** RF_07: estado de un documento o requisito. POR_APROBAR y RECHAZADO: el registro que lo originó no está aprobado. */
export type EstadoRequerido = 'FALTA' | 'RECHAZADO' | 'POR_APROBAR' | 'VENCIDO' | 'POR_VENCER' | 'VIGENTE'

/** RF_11: cumplimiento calculado en el servidor. `vigentes` incluye los que están por vencer. */
export interface CumplimientoDocumental {
  requeridos: number
  vigentes: number
  por_vencer: number
  vencidos: number
  faltantes: number
  porcentaje: number
  semaforo: 'VERDE' | 'AMARILLO' | 'ROJO'
}
export interface FilaDocumental extends CumplimientoDocumental {
  empresa_id: number
  nombre?: string
  departamento?: Departamento
  /** null: requisitos que todavía no tienen documento. */
  carpeta?: string | null
}
/** Avance de las tareas de una faena y, en `documentos`, su cumplimiento documental. */
export interface FilaCumplimiento {
  id: number
  empresa_id: number
  nombre: string
  requeridos: number
  vigentes: number
  porcentaje: number
  semaforo: 'VERDE' | 'AMARILLO' | 'ROJO'
  dias_restantes?: number | null
  alerta_termino?: boolean
  documentos: CumplimientoDocumental
}
/** Algo que se exige: un requisito (de la empresa o de un trabajador) o un documento obligatorio. */
export interface ItemExigido {
  clave: string
  tipo: 'REQUISITO' | 'DOCUMENTO'
  requisito_id: number | null
  empresa_id: number
  departamento: Departamento
  carpeta: string | null
  servicio_ids: number[]
  nombre: string
  tipo_documento: string
  exigido_por: string | null
  obligatorio: boolean
  trabajador_id: number | null
  trabajador: string
  estado: EstadoRequerido
  fecha_vencimiento: string | null
  documento_id: number | null
}
export interface PanelCumplimiento {
  empresas: FilaDocumental[]
  departamentos: FilaDocumental[]
  carpetas: FilaDocumental[]
  faenas: FilaCumplimiento[]
  pendientes: ItemExigido[]
  total_pendientes: number
  /** RF_14 CA2: pendientes de cierres con observaciones que siguen sin completarse. */
  justificados: PendienteJustificado[]
}
export interface PendienteJustificado {
  cierre_id: number
  servicio_id: number
  faena: string
  fecha: string
  codigo: string
  formato: string
  observaciones: string
}

/** RF_14: cierre diario de faena. */
export interface PendienteDia { tarea_id: number; codigo: string; formato: string; hora: string }
export interface CierreDiario {
  id: number
  servicio_id: number
  fecha: string
  estado: 'COMPLETO' | 'CON_OBSERVACIONES'
  observaciones: string
  pendientes: PendienteDia[]
  usuario: string
  creado: string
}
export interface EstadoCierre {
  servicio_id: number
  fecha: string
  /** Tareas programadas ese día; sin ninguna no se cierra como completo. */
  programadas: number
  pendientes: PendienteDia[]
  cierre: CierreDiario | null
  historial: CierreDiario[]
}

/** RF_12 CA2: filtros de la bitácora. */
export interface FiltrosBitacora { empresa?: string; usuario?: string; desde?: string; hasta?: string; accion?: string }

// ---------------------------------------------------------------------------
// Documentos y cumplimiento
// ---------------------------------------------------------------------------

/** Observación que deja un revisor sobre un documento (reunión con la clienta, 23-11-2026). */
export interface Observacion {
  id: number
  autor: string
  rol: Rol
  texto: string
  fecha: string
  /** Condición: el documento debe actualizarse hasta esta fecha. */
  actualizar_hasta: string | null
}

export type OrigenDocumento = 'CARGA' | 'ESCANEO' | 'FORMATO'

/** Documento de una carpeta (RF_05 y RF_07). Los registros de formatos también generan uno. */
export interface Documento {
  id: number
  empresa_id: number
  nombre: string
  departamento: Departamento
  carpeta: string
  /** Nombres de los trabajadores, para mostrar y buscar; '—' si es de la empresa. */
  trabajador: string
  /** RF_05 CA4: fichas de la nómina y faena a las que pertenece. */
  trabajadores?: { id: number; nombre: string }[]
  servicio_id?: number | null
  servicio?: string | null
  /** B-03: nombra a alguien, pero falta indicar a qué ficha de la nómina corresponde. */
  por_asignar?: boolean
  fecha_carga: string | null
  fecha_vencimiento: string | null
  obligatorio: boolean
  /** Calculado en el servidor. */
  estado?: EstadoRequerido
  origen?: OrigenDocumento
  /** Clasificación del documento (contrato, certificado, registro…), usada en la búsqueda (RF_05). */
  tipo?: string
  nombre_original?: string
  tamano_bytes?: number
  /** Archivos del documento escaneado (imágenes en base64 o nombres de PDF). */
  archivos?: string[]
  observaciones?: Observacion[]
}

/** Datos para cargar un documento escaneado en una carpeta. */
export interface DocumentoInput {
  empresa_id: number
  nombre: string
  departamento: Departamento
  carpeta: string
  /** Permite que el documento cumpla el requisito de ese tipo. */
  tipo?: string
  fecha_vencimiento: string | null
  obligatorio: boolean
  archivos: string[]
  servicio_id?: number | null
  trabajadores_ids?: number[]
}

export type AsignacionDocumento = Partial<Pick<DocumentoInput, 'servicio_id' | 'trabajadores_ids' | 'tipo'>>

/** Archivo leído en el navegador para la carga masiva (RF_06). */
export interface ArchivoCarga {
  nombre: string
  tipo_mime: string
  tamano: number
  /** Contenido como data URL; el servidor revisa la firma real del archivo. */
  contenido: string
}

export interface CargaMasivaInput {
  empresa_id: number
  carpeta_id: number
  tipo: string
  fecha_vencimiento: string | null
  servicio_id?: number | null
  trabajadores_ids?: number[]
}

export interface ResumenCarga {
  recibidos: number
  guardados: Documento[]
  rechazados: { archivo: string; motivo: string }[]
}

export interface ObservacionInput {
  texto: string
  actualizar_hasta: string | null
}

/** Empresa a la que una persona puede ingresar. `seleccion` es el RUT de la empresa o "SANTI". */
export interface OpcionEmpresa {
  seleccion: string
  empresa: string
  rut: string
  actual?: boolean
}

export interface Sesion {
  token: string
  /** Token para renovar el de acceso (dura 15 minutos en el backend). */
  refresh?: string
  usuario: Usuario
  /** RF_16: se ingresó sin señal con la copia del dispositivo. No tiene token: permite llenar, no enviar. */
  sin_conexion?: boolean
}

// RF_07: requisitos por mandante y alertas
export interface RequisitoInput {
  empresa_id: number
  /** Común a todas las empresas; solo la define Santi Consultores. */
  base_legal: boolean
  mandante: string
  nombre: string
  tipo_documento: string
  departamento: Departamento
  /** Un documento para la empresa, o uno por cada trabajador de sus faenas. */
  alcance: 'EMPRESA' | 'TRABAJADOR'
  obligatorio: boolean
  /** Vence a los días indicados si el documento no trae su propia fecha. */
  vigencia_dias: number | null
  dias_aviso: number
}
/** Requisito guardado; sin empresa es de la base legal. */
export type RequisitoCatalogo = Omit<RequisitoInput, 'empresa_id' | 'base_legal'> & { id: number; empresa_id: number | null; activo: boolean }
export interface Requisito extends RequisitoInput {
  id: number
  activo: boolean
  /** NO_APLICA: se exige por trabajador y no hay ninguno en sus faenas. */
  estado: EstadoRequerido | 'NO_APLICA'
  documento_id: number | null
  fecha_vencimiento: string | null
  trabajadores: { total: number; al_dia: number } | null
}
/** RF_07 CA9: cambio de estado de un requisito. */
export interface CambioEstado {
  id: number
  fecha: string
  trabajador: string | null
  documento: string | null
  anterior: EstadoRequerido | null
  nuevo: EstadoRequerido
  responsable: string
}
/** RF_07 CA2: documentos exigidos a un trabajador por la base legal y el mandante de su faena. */
export interface RequisitosTrabajador extends Trabajador {
  total: number
  al_dia: number
  documentos: ItemExigido[]
}
export interface Alerta {
  tipo: 'VENCIDO' | 'FALTA' | 'OBSERVACION' | 'POR_VENCER' | 'NEGATIVA' | 'NO_APTO' | 'REINDUCCION'
  registro_id?: number
  empresa_id: number
  documento_id: number | null
  titulo: string
  fecha: string | null
  detalle: string
}

// RF_12: bitácora de auditoría
export interface EntradaBitacora {
  id: number
  fecha: string
  empresa_id: number | null
  usuario: string
  rol: string
  accion: string
  objeto: string
  objeto_id: string
  detalle: string
}

// RF_13: calendario de faena
export type FrecuenciaTarea = 'UNICA' | 'DIARIA' | 'SEMANAL'
export interface TareaProgramada {
  id: number
  servicio_id: number
  servicio: string
  formato_id: number
  codigo: string
  formato: string
  frecuencia: FrecuenciaTarea
  fecha_inicio: string
  fecha_fin: string | null
  hora: string
  responsable: 'SUPERVISOR' | 'PREVENCIONISTA'
  /** RF_13 CA2: quiénes intervienen, con qué procedimiento y qué tipos de documento se exigen. */
  cargos: string[]
  procedimiento: string
  documentos: string[]
  /** De los exigidos, los que no están vigentes en la faena ni en la empresa. */
  documentos_faltantes: string[]
}
export type TareaProgramadaInput = Pick<TareaProgramada, 'servicio_id' | 'formato_id' | 'frecuencia' | 'fecha_inicio' | 'hora' | 'responsable'> & { fecha_fin?: string | null } & Partial<Pick<TareaProgramada, 'cargos' | 'procedimiento' | 'documentos'>>
export interface EventoCalendario extends TareaProgramada {
  tarea_id: number
  fecha: string
  estado: 'PENDIENTE' | 'CUMPLIDA' | 'ATRASADA'
}
