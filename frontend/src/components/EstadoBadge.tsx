import type { EstadoRequerido } from '../types'
import { CLASE_ESTADO, ETIQUETA_ESTADO } from '../utils/cumplimiento'

export function EstadoBadge({ estado }: { estado: EstadoRequerido }) {
  return <span className={`badge badge-${CLASE_ESTADO[estado]}`}>{ETIQUETA_ESTADO[estado]}</span>
}
