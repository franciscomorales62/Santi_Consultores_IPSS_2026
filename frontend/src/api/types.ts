import type {
  ArchivoCarga, AsignacionDocumento, CargaMasivaInput, CarpetaInput, ResumenCarga, UsuarioInput,
  Campo, Carpeta, Documento, DocumentoInput, Empresa, EmpresaInput, EstadoFormato, EstadoRegistro, Formato, Registro,
  ObservacionInput, OpcionEmpresa, RegistroInput, Servicio, Sesion, Trabajador, Usuario,
  Alerta, EntradaBitacora, EventoCalendario, Requisito, RequisitoInput, TareaProgramada, TareaProgramadaInput,
  Asignacion, CambioEstado, EstadoCierre, CierreDiario, PanelCumplimiento, RequisitosTrabajador, FiltrosBitacora, PaginaRegistros, RegistroDetalle, RegistroResumen, ServicioInput, TrabajadorInput,
  Capacitacion, CapacitacionInput, Reinduccion, ResolucionInput,
} from '../types'

/** Datos editables de un formato (la configuración de campos va aparte, como versión). */
export type FormatoDatos = Pick<
  Formato,
  'codigo' | 'codigo_ref' | 'nombre' | 'departamento' | 'carpeta_id' | 'ola' | 'captura' | 'frecuencia' | 'hora_limite' | 'llena' | 'firma' | 'valida' | 'evidencia'
>

export const CAMPOS_DATOS_FORMATO = [
  'codigo', 'codigo_ref', 'nombre', 'departamento', 'carpeta_id', 'ola', 'captura', 'frecuencia', 'hora_limite', 'llena', 'firma', 'valida', 'evidencia',
] as const satisfies readonly (keyof FormatoDatos)[]

/** Toma solo los datos editables de la ficha (nunca el estado ni las versiones). */
export function datosDeFormato(f: FormatoDatos): FormatoDatos {
  return Object.fromEntries(CAMPOS_DATOS_FORMATO.map((k) => [k, f[k]])) as unknown as FormatoDatos
}

/** Tokens nuevos tras cambiar la contraseña: las demás sesiones quedan cerradas. */
export interface TokensSesion {
  token: string
  refresh: string
}

/**
 * Contrato entre el frontend y el backend. Lo implementan dos adaptadores:
 * - mockApi: datos ficticios en memoria, para probar sin backend.
 * - httpApi: llama a la API REST de Django.
 * Las pantallas solo conocen esta interfaz (principio de inversión de dependencias).
 */
export interface ApiService {
  /** RF_01: las cuentas de empresas cliente ingresan con su correo y el RUT de la empresa. */
  login(correo: string, clave: string, rutEmpresa?: string): Promise<Sesion>
  recuperarClave(correo: string): Promise<void>
  /** Cambio de contraseña (obligatorio si la cuenta tiene la clave inicial). */
  cambiarClave(actual: string, nueva: string): Promise<TokensSesion | void>
  /** Renueva la sesión mientras la persona sigue trabajando aunque no use la API. Opcional: el mock no lo necesita. */
  renovarSesion?(): Promise<boolean>
  /** RF_16: conviene guardar una copia para trabajar sin señal. La demo no la necesita: no usa la red. */
  admiteSinConexion?: boolean
  /** Cambia la sesión a otra empresa de la misma persona, sin pedir la contraseña. */
  cambiarEmpresa(seleccion: string): Promise<Sesion>

  listarEmpresas(usuario: Usuario): Promise<Empresa[]>
  crearEmpresa(datos: EmpresaInput): Promise<Empresa>
  actualizarEmpresa(id: number, datos: EmpresaInput): Promise<Empresa>
  listarServicios(usuario: Usuario): Promise<Servicio[]>
  listarUsuarios(usuario: Usuario): Promise<Usuario[]>
  /** RF_04: crear y editar usuarios (incluye desactivar y reactivar con `activo`). */
  crearUsuario(usuario: Usuario, datos: UsuarioInput): Promise<Usuario>
  actualizarUsuario(usuario: Usuario, id: number, datos: UsuarioInput): Promise<Usuario>
  listarTrabajadores(usuario: Usuario, servicioId?: number): Promise<Trabajador[]>

  /** Carpetas base de la pauta y, si se indica la empresa, también las propias de esa empresa. */
  listarCarpetas(empresaId?: number): Promise<Carpeta[]>
  /** RF_05: carpetas editables. Solo se elimina una carpeta vacía. */
  crearCarpeta(usuario: Usuario, datos: CarpetaInput): Promise<Carpeta>
  renombrarCarpeta(usuario: Usuario, id: number, nombre: string, empresaId: number): Promise<Carpeta>
  eliminarCarpeta(usuario: Usuario, id: number, empresaId: number): Promise<void>
  listarDocumentos(usuario: Usuario, empresaId?: number): Promise<Documento[]>
  /** Carga un documento escaneado (o subido) en una carpeta. */
  cargarDocumento(usuario: Usuario, datos: DocumentoInput): Promise<Documento>
  /** Indica la faena y los trabajadores de un documento que quedó por asignar. */
  asignarDocumento(usuario: Usuario, documentoId: number, datos: AsignacionDocumento): Promise<Documento>
  /** El revisor deja una observación sobre un documento, opcionalmente con fecha límite. */
  agregarObservacion(usuario: Usuario, documentoId: number, datos: ObservacionInput): Promise<Documento>
  /** RF_06: carga masiva; cada archivo se valida por separado y se informa el resultado. */
  cargarDocumentosMasivo(usuario: Usuario, datos: CargaMasivaInput, archivos: ArchivoCarga[]): Promise<ResumenCarga>
  /** Descarga un archivo de un documento (ruta protegida del backend o data URL). */
  descargarArchivo(ruta: string, nombre: string): Promise<void>

  // Constructor de formatos
  listarFormatos(): Promise<Formato[]>
  crearFormato(datos: FormatoDatos): Promise<Formato>
  actualizarDatosFormato(id: number, datos: FormatoDatos): Promise<Formato>
  /** Guarda la configuración de campos como una versión nueva. */
  guardarVersion(id: number, campos: Campo[], autor: string): Promise<Formato>
  cambiarEstadoFormato(id: number, estado: EstadoFormato): Promise<Formato>

  // Registros (formatos llenados)
  crearRegistro(datos: RegistroInput): Promise<Registro>
  /** Registros sin respuestas ni imágenes; `desde` (AAAA-MM-DD) acota por el día al que corresponden. */
  listarRegistros(usuario: Usuario, desde?: string): Promise<RegistroResumen[]>
  /** Lo mismo, de a 20 por página. */
  paginaRegistros(usuario: Usuario, pagina: number): Promise<PaginaRegistros>
  validarRegistro(id: number, estado: Exclude<EstadoRegistro, 'ENVIADO'>, motivo?: string): Promise<Registro>

  /** RF_15 CA3: el prevencionista evalúa una negativa, decide y firma. */
  resolverNegativa(id: number, datos: ResolucionInput): Promise<Registro>

  // RF_09: capacitaciones y reinducciones
  /** Sin las respuestas correctas; las trae `obtenerCapacitacion`, solo para quien puede crearlas. */
  listarCapacitaciones(): Promise<Capacitacion[]>
  obtenerCapacitacion(id: number): Promise<Capacitacion>
  crearCapacitacion(datos: CapacitacionInput): Promise<Capacitacion>
  activarCapacitacion(id: number, activa: boolean): Promise<Capacitacion>
  listarReinducciones(): Promise<Reinduccion[]>

  // RF_07: requisitos por mandante y alertas de vencimiento
  listarRequisitos(): Promise<Requisito[]>
  crearRequisito(datos: RequisitoInput): Promise<Requisito>
  actualizarRequisito(id: number, datos: RequisitoInput): Promise<Requisito>
  desactivarRequisito(id: number): Promise<void>
  historialRequisito(id: number, empresaId: number): Promise<CambioEstado[]>
  /** Lista de documentos exigidos a cada trabajador; el trabajador recibe solo la suya. */
  requisitosTrabajadores(): Promise<RequisitosTrabajador[]>
  listarAlertas(): Promise<Alerta[]>
  // RF_12: bitácora de auditoría (solo lectura)
  listarBitacora(): Promise<EntradaBitacora[]>
  // RF_13: calendario de faena
  listarTareasProgramadas(): Promise<TareaProgramada[]>
  programarTarea(datos: TareaProgramadaInput): Promise<TareaProgramada>
  eliminarTareaProgramada(id: number): Promise<void>
  calendario(desde: string, hasta: string): Promise<EventoCalendario[]>

  // Cierre EA3 (informe de brechas)
  /** H-19: cierre de sesión en el servidor (revoca el refresh). Opcional: el mock no lo necesita. */
  salir?(refresh: string): Promise<void>
  /** H-04: completar la recuperación con el enlace del correo. */
  verificarSolicitud(solicitud: string): Promise<void>
  restablecerClave(solicitud: string, clave: string): Promise<void>
  /** H-08 / RF_13 CA1: faenas y nómina administrables desde la plataforma. */
  crearServicio(datos: ServicioInput): Promise<Servicio>
  actualizarServicio(id: number, datos: Partial<ServicioInput>): Promise<Servicio>
  crearTrabajador(datos: TrabajadorInput): Promise<Trabajador>
  /** También da de baja (`activo: false`) o reincorpora, sin borrar el historial. */
  actualizarTrabajador(id: number, datos: Partial<TrabajadorInput>): Promise<Trabajador>
  listarAsignaciones(): Promise<Asignacion[]>
  asignarServicio(usuarioId: number, servicioId: number): Promise<Asignacion>
  quitarAsignacion(id: number): Promise<void>
  /** H-10: detalle del registro (valores, firmas, fotos) para el validador. */
  obtenerRegistro(id: number): Promise<RegistroDetalle>
  /** RF_11: todo el panel en una sola lectura, calculado en el servidor. */
  panelCumplimiento(): Promise<PanelCumplimiento>
  /** RF_14: cierre diario de faena. */
  estadoCierre(servicioId: number, fecha?: string): Promise<EstadoCierre>
  cerrarDia(servicioId: number, estado: CierreDiario['estado'], observaciones: string, fecha?: string): Promise<CierreDiario>
  /** RF_12 CA2: bitácora filtrada por usuario y fechas. */
  buscarBitacora(filtros: FiltrosBitacora): Promise<EntradaBitacora[]>
}

export class ApiError extends Error {
  readonly status: number
  /** Cuerpo de la respuesta (por ejemplo, la lista de empresas cuando hay que elegir una). */
  readonly datos?: Record<string, unknown>
  constructor(message: string, status: number, datos?: Record<string, unknown>) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.datos = datos
  }
}

/** La persona tiene cuenta en varias empresas: el login responde 409 con las opciones. */
export function empresasPorElegir(e: unknown): OpcionEmpresa[] | null {
  return e instanceof ApiError && e.status === 409 && Array.isArray(e.datos?.empresas) ? (e.datos!.empresas as OpcionEmpresa[]) : null
}
