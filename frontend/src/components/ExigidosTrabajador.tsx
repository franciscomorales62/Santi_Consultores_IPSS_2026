import type { RequisitosTrabajador } from '../types'
import { EstadoBadge } from './EstadoBadge'

/** RF_07 CA2: documentos que se exigen a un trabajador, con su estado. */
export function ExigidosTrabajador({ ficha }: { ficha: RequisitosTrabajador }) {
  if (ficha.documentos.length === 0) return <p className="sub-claro">No hay documentos exigidos a los trabajadores de esta faena.</p>
  return (
    <div className="tabla-scroll">
      <table aria-label={`Documentos exigidos a ${ficha.nombre}`}>
        <thead><tr><th>Documento</th><th>Tipo</th><th>Exigido por</th><th>Vence</th><th>Estado</th></tr></thead>
        <tbody>
          {ficha.documentos.map((d) => (
            <tr key={d.clave}>
              <td>{d.nombre}{!d.obligatorio && ' (opcional)'}</td><td>{d.tipo_documento}</td><td>{d.exigido_por}</td>
              <td>{d.fecha_vencimiento ?? '—'}</td><td><EstadoBadge estado={d.estado} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
