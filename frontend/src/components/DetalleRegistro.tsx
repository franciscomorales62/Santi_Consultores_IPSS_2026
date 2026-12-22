import type { Campo, RegistroDetalle, ValorCampo } from '../types'

function Valor({ campo, valor, nomina }: { campo: Campo; valor: ValorCampo | undefined; nomina: RegistroDetalle['nomina'] }) {
  if (valor === undefined || valor === null || valor === '') return <span className="sub-claro">—</span>
  if (campo.tipo === 'firma') return <img className="firma-detalle" src={String(valor)} alt={`Firma: ${campo.etiqueta}`} />
  if (campo.tipo === 'trabajador') {
    const t = nomina.find((x) => String(x.id) === String(valor))
    return <>{t ? `${t.nombre} · ${t.rut}` : String(valor)}</>
  }
  if ((campo.tipo === 'foto' || campo.tipo === 'escaneo' || campo.tipo === 'adjunto') && Array.isArray(valor)) {
    return <span className="fotos-detalle">{(valor as string[]).map((v, i) => (v.startsWith('data:image/')
      ? <img key={i} src={v} alt={`${campo.etiqueta} ${i + 1}`} /> : <span key={i}>Adjunto {i + 1}</span>))}</span>
  }
  if (typeof valor === 'object') return <code>{JSON.stringify(valor)}</code>
  return <>{String(valor)}</>
}

/** H-10: el validador revisa respuestas, firmas y fotos antes de aprobar o rechazar. */
export function DetalleRegistro({ registro }: { registro: RegistroDetalle }) {
  return (
    <div className="detalle-registro">
      <p>
        <b>Faena:</b> {registro.servicio ?? '—'} · <b>Registró:</b> {registro.usuario} ·{' '}
        <b>Integridad:</b> {registro.integro ? '✔ íntegro (huella SHA-256 coincide)' : '✖ el contenido cambió después de crearse'}
      </p>
      <dl>
        {registro.campos.map((c) => (
          <div key={c.id} className="detalle-campo">
            <dt>{c.etiqueta}</dt>
            <dd>
              {c.tipo === 'tabla' && Array.isArray(registro.valores[c.id]) ? (
                <div style={{ overflowX: 'auto', contain: 'inline-size' }}><table>
                  <thead><tr>{(c.columnas ?? []).map((col) => <th key={col.id}>{col.etiqueta}</th>)}</tr></thead>
                  <tbody>
                    {(registro.valores[c.id] as unknown as Record<string, ValorCampo>[]).map((fila, i) => (
                      <tr key={i}>{(c.columnas ?? []).map((col) => <td key={col.id}><Valor campo={col} valor={fila[col.id]} nomina={registro.nomina} /></td>)}</tr>
                    ))}
                  </tbody>
                </table></div>
              ) : <Valor campo={c} valor={registro.valores[c.id]} nomina={registro.nomina} />}
              {registro.resultado?.[c.id] && (
                <p>Puntaje: {registro.resultado[c.id].puntaje} % · {registro.resultado[c.id].aprobado ? 'Aprobada' : 'Reprobada'}</p>
              )}
            </dd>
          </div>
        ))}
      </dl>
      {registro.hash_sha256 && <p className="sub-claro">Huella: <code>{registro.hash_sha256}</code></p>}
    </div>
  )
}
