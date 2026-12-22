import type { Carpeta, Departamento, Documento } from '../types'

export const NOMBRE_DEPTO: Record<Departamento, string> = {
  PRP: 'Prevención de Riesgos',
  RRHH: 'RRHH y Relaciones Laborales',
  OPE: 'Operaciones',
  ADM: 'Administración General',
}

/** Agrupa por departamento y carpeta (RF_05). Con `carpetas`, también aparecen las carpetas vacías. */
export function agruparDocumentos(docs: Documento[], carpetas: Carpeta[] = []) {
  const grupos = new Map<Departamento, Map<string, Documento[]>>()
  for (const c of [...carpetas].sort((a, b) => a.orden - b.orden)) {
    const m = grupos.get(c.departamento) ?? new Map<string, Documento[]>()
    if (!m.has(c.nombre)) m.set(c.nombre, [])
    grupos.set(c.departamento, m)
  }
  for (const d of docs) {
    const carpetas = grupos.get(d.departamento) ?? new Map<string, Documento[]>()
    carpetas.set(d.carpeta, [...(carpetas.get(d.carpeta) ?? []), d])
    grupos.set(d.departamento, carpetas)
  }
  return grupos
}

export interface FiltrosExtra {
  tipo?: string
  /** Rango de fecha de carga, en formato AAAA-MM-DD (ambos extremos incluidos). */
  desde?: string
  hasta?: string
  /** RF_05 CA3: búsqueda por faena y por trabajador. */
  servicio?: number | ''
  trabajador?: number | typeof POR_ASIGNAR | ''
}

export const POR_ASIGNAR = 'POR_ASIGNAR'

/** Texto corto para la lista: un registro puede reunir a toda la cuadrilla. */
export function resumenTrabajadores(d: Documento) {
  const n = d.trabajadores?.length ?? 0
  return n > 2 ? `${d.trabajadores![0].nombre} y ${n - 1} más` : d.trabajador
}

/** Faenas y trabajadores presentes en los documentos, para los filtros. */
export function opcionesFiltro(docs: Documento[]) {
  const orden = (m: Map<number, string>) => [...m].sort((a, b) => a[1].localeCompare(b[1])).map(([id, nombre]) => ({ id, nombre }))
  const faenas = new Map<number, string>(), trabajadores = new Map<number, string>()
  for (const d of docs) {
    if (d.servicio_id) faenas.set(d.servicio_id, d.servicio ?? `Faena ${d.servicio_id}`)
    for (const t of d.trabajadores ?? []) trabajadores.set(t.id, t.nombre)
  }
  return { faenas: orden(faenas), trabajadores: orden(trabajadores), porAsignar: docs.some((d) => d.por_asignar) }
}

export function filtrarDocumentos(docs: Documento[], texto: string, depto: Departamento | '', extra: FiltrosExtra = {}) {
  const t = texto.trim().toLowerCase()
  return docs.filter(
    (d) =>
      (!depto || d.departamento === depto) &&
      (!t || `${d.nombre} ${d.trabajador} ${d.carpeta} ${d.tipo ?? ''}`.toLowerCase().includes(t)) &&
      (!extra.tipo || d.tipo === extra.tipo) &&
      (!extra.servicio || d.servicio_id === extra.servicio) &&
      (!extra.trabajador || (extra.trabajador === POR_ASIGNAR ? !!d.por_asignar : !!d.trabajadores?.some((t) => t.id === extra.trabajador))) &&
      (!extra.desde || (!!d.fecha_carga && d.fecha_carga >= extra.desde)) &&
      (!extra.hasta || (!!d.fecha_carga && d.fecha_carga <= extra.hasta)),
  )
}

/** Tipos de documento presentes, para el filtro (RF_05). */
export function tiposDocumento(docs: Documento[]) {
  return [...new Set(docs.map((d) => d.tipo).filter((t): t is string => !!t))].sort()
}
