// Textos y colores del estado documental (RF_07) y del semáforo (RF_11). El cálculo lo hace el servidor.
import type { Documento, EstadoRequerido } from '../types'

/** Días antes del vencimiento en que un documento pasa a "por vencer". */
export const DIAS_AVISO = 30

const MS_DIA = 24 * 60 * 60 * 1000

/** Estado que informa el servidor; si no viene, se deduce de las fechas. */
export function estadoDocumento(doc: Documento, hoy: Date = new Date()): EstadoRequerido {
  if (doc.estado) return doc.estado
  if (!doc.fecha_carga) return 'FALTA'
  if (!doc.fecha_vencimiento) return 'VIGENTE'
  const vence = new Date(doc.fecha_vencimiento + 'T00:00:00')
  const base = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate())
  const dias = Math.round((vence.getTime() - base.getTime()) / MS_DIA)
  if (dias < 0) return 'VENCIDO'
  if (dias <= DIAS_AVISO) return 'POR_VENCER'
  return 'VIGENTE'
}

export function semaforo(porcentaje: number): 'VERDE' | 'AMARILLO' | 'ROJO' {
  if (porcentaje >= 90) return 'VERDE'
  if (porcentaje >= 70) return 'AMARILLO'
  return 'ROJO'
}

export const ETIQUETA_ESTADO: Record<EstadoRequerido, string> = {
  VIGENTE: 'Vigente',
  POR_VENCER: 'Por vencer',
  VENCIDO: 'Vencido',
  FALTA: 'Faltante',
  POR_APROBAR: 'Por aprobar',
  RECHAZADO: 'Rechazado',
}

export const CLASE_ESTADO: Record<EstadoRequerido, string> = {
  VIGENTE: 'vigente', POR_VENCER: 'por_vencer', VENCIDO: 'vencido', FALTA: 'faltante', POR_APROBAR: 'por_vencer', RECHAZADO: 'vencido',
}
