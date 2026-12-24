// Utilidades de presentación y de agenda de los formatos.
import type { Captura, DecisionNegativa, EstadoFormato, EstadoRegistro, EventoCalendario, Formato, Frecuencia, FrecuenciaTarea, RegistroResumen, Usuario } from '../types'

export const NOMBRE_FRECUENCIA: Record<Frecuencia | FrecuenciaTarea, string> = {
  UNICA: 'Única vez',
  DIARIA: 'Diaria',
  SEMANAL: 'Semanal',
  MENSUAL: 'Mensual',
  POR_EVENTO: 'Por evento',
  POR_TAREA: 'Por tarea',
  POR_INGRESO: 'Por ingreso',
  POR_SERVICIO: 'Por servicio',
  SEGUN_PROGRAMA: 'Según programa',
}

export const NOMBRE_CAPTURA: Record<Captura, string> = { F: 'Formulario', E: 'Escaneo', Fo: 'Foto', Fi: 'Firma' }

export const NOMBRE_ESTADO_FORMATO: Record<EstadoFormato, string> = {
  SIN_CONFIGURAR: 'Sin configurar',
  BORRADOR: 'Borrador',
  PUBLICADO: 'Publicado',
  PAUSADO: 'Pausado',
  RETIRADO: 'Retirado',
}

export const NOMBRE_ESTADO_REGISTRO: Record<EstadoRegistro, string> = {
  ENVIADO: 'Por revisar',
  APROBADO: 'Aprobado',
  RECHAZADO: 'Rechazado',
}

export function hoyIso(fecha = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${fecha.getFullYear()}-${p(fecha.getMonth() + 1)}-${p(fecha.getDate())}`
}

export function horaActual(fecha = new Date()): string {
  return fecha.toTimeString().slice(0, 5)
}

export type EstadoTarea = 'HECHA' | 'PENDIENTE' | 'ATRASADA' | 'A_DEMANDA'

export interface Tarea {
  clave: string
  formato: Formato
  estado: EstadoTarea
  registrosHoy: number
  /** Solo en las tareas programadas en el calendario. */
  programada?: EventoCalendario
}

/**
 * Tareas del día (RF_11 CA5, B-18): las que el calendario programa hoy para el rol, con el estado que ahí figura,
 * y el resto de los formatos publicados, disponibles "a demanda" o ya hechos por el usuario.
 */
/** Formatos con un flujo propio (los mismos códigos que usa el servidor). */
export const CODIGO_CAPACITACION = 'SC-PRP-CAP-01'
export const CODIGO_NEGATIVA = 'SC-PRP-NEG-01'
export const NOMBRE_DECISION: Record<DecisionNegativa, string> = {
  DETENIDA: 'Tarea detenida', MODIFICADA: 'Tarea modificada', REANUDADA: 'Tarea reanudada con medidas adicionales',
}

/** RF_14 (G-03): tareas de un mismo día ya hechas. Cada registro cumple una sola: la que se abrió para llenarlo o, si no
 * se partió de una o esa ya tenía registro, la primera que falte de su formato en la faena. Igual que en el servidor. */
export function tareasCumplidas(
  tareas: { id: number; formato_id: number; servicio_id: number; hora: string }[],
  registros: { formato_id: number; servicio_id: number; tarea_id?: number | null }[],
): Set<number> {
  const hechas = new Set<number>()
  const sueltos = registros.filter((r) => {
    const t = tareas.find((x) => x.id === r.tarea_id && x.formato_id === r.formato_id && x.servicio_id === r.servicio_id)
    if (!t || hechas.has(t.id)) return true
    hechas.add(t.id)
    return false
  })
  const enOrden = [...tareas].sort((a, b) => a.hora.localeCompare(b.hora) || a.id - b.id)
  for (const r of sueltos) {
    const libre = enOrden.find((t) => !hechas.has(t.id) && t.formato_id === r.formato_id && t.servicio_id === r.servicio_id)
    if (libre) hechas.add(libre.id)
  }
  return hechas
}

export function tareasDelDia(formatos: Formato[], eventos: EventoCalendario[], registros: RegistroResumen[], usuario: Pick<Usuario, 'id' | 'rol'>, ahora = new Date()): Tarea[] {
  const hoy = hoyIso(ahora)
  const publicados = formatos.filter((f) => f.estado === 'PUBLICADO')
  const suyos = eventos.filter((e) => e.fecha === hoy && (usuario.rol === 'PREVENCIONISTA' || usuario.rol === 'SUPERVISOR' ? e.responsable === usuario.rol : true))
  const hechos = (f: Formato, servicio?: number) => registros.filter(
    (r) => r.formato_id === f.id && r.estado !== 'RECHAZADO' && (r.fecha_jornada ?? r.automaticos.fecha) === hoy
      && (servicio === undefined ? r.usuario_id === usuario.id : r.servicio_id === servicio),
  ).length
  const programadas = suyos.flatMap((e): Tarea[] => {
    const formato = publicados.find((f) => f.id === e.formato_id)
    return formato ? [{ clave: `t${e.tarea_id}`, formato, programada: e, registrosHoy: hechos(formato, e.servicio_id), estado: e.estado === 'CUMPLIDA' ? 'HECHA' : e.estado }] : []
  })
  const libres = publicados.filter((f) => !programadas.some((t) => t.formato.id === f.id)).map((formato): Tarea => {
    const registrosHoy = hechos(formato)
    return { clave: `f${formato.id}`, formato, registrosHoy, estado: registrosHoy > 0 ? 'HECHA' : 'A_DEMANDA' }
  })
  return [...programadas, ...libres].sort((a, b) => orden(a.estado) - orden(b.estado) || (a.programada?.hora ?? '').localeCompare(b.programada?.hora ?? ''))
}

function orden(e: EstadoTarea) {
  return { ATRASADA: 0, PENDIENTE: 1, A_DEMANDA: 2, HECHA: 3 }[e]
}

/** Porcentaje de las tareas programadas para hoy que ya están hechas. */
export function avanceDiario(tareas: Tarea[]): number {
  const programadas = tareas.filter((t) => t.programada)
  if (!programadas.length) return 100
  return Math.floor((programadas.filter((t) => t.estado === 'HECHA').length / programadas.length) * 100)
}
