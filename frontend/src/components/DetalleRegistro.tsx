import type { Campo, RegistroDetalle, ResultadoPrueba, ValorCampo } from '../types'
import { nombreGuardado } from '../utils/archivos'
import { NOMBRE_DECISION } from '../utils/formatos'
import { clave } from '../utils/validacion'

const RESPUESTA: Record<string, string> = { SI: 'Sí', NO: 'No', NA: 'N.A.' }
const INTEGRIDAD = (integro: boolean | null) => (integro === null ? '— sin huella: el registro es anterior a esta comprobación'
  : integro ? '✔ íntegro (huella SHA-256 coincide)' : '✖ el contenido cambió después de crearse')

function Adjunto({ valor, n }: { valor: string; n: number }) {
  if (!valor.startsWith('data:')) return <span>{valor} (sin contenido guardado)</span>
  const nombre = nombreGuardado(valor) ?? `Documento ${n}.pdf`
  return <a href={valor} download={nombre}>📎 {nombre}</a>
}

function Valor({ campo, valor, nomina }: { campo: Campo; valor: ValorCampo | undefined; nomina: RegistroDetalle['nomina'] }) {
  if (valor === undefined || valor === null || valor === '') return <span className="sub-claro">—</span>
  if (campo.tipo === 'firma') return <img className="firma-detalle" src={String(valor)} alt={`Firma: ${campo.etiqueta}`} />
  if (campo.tipo === 'trabajador') {
    const t = nomina.find((x) => String(x.id) === String(valor))
    return <>{t ? `${t.nombre} · ${t.rut}` : String(valor)}</>
  }
  if ((campo.tipo === 'foto' || campo.tipo === 'escaneo' || campo.tipo === 'adjunto') && Array.isArray(valor)) {
    if (!valor.length) return <span className="sub-claro">—</span>
    return <span className="fotos-detalle">{(valor as string[]).map((v, i) => (campo.tipo !== 'adjunto' && v.startsWith('data:image/')
      ? <img key={i} src={v} alt={`${campo.etiqueta} ${i + 1}`} /> : <Adjunto key={i} valor={v} n={i + 1} />))}</span>
  }
  if (campo.tipo === 'checklist' && Array.isArray(valor)) return <>{valor.length ? (valor as string[]).join(', ') : '—'}</>
  if (campo.tipo === 'sna' && typeof valor === 'object') {
    const r = valor as Record<string, string>
    return (
      <div className="sna">
        {(campo.items ?? Object.keys(r)).map((item, i) => (
          <div key={item} className={`sna-fila ${r[item] === 'NO' ? 'en-no' : ''}`}>
            <span className="sna-item"><b>{i + 1}.</b> {item} {campo.criticos?.includes(item) && <span className="critico" title="Ítem crítico">★</span>}</span>
            <strong>{RESPUESTA[r[item]] ?? '—'}</strong>
          </div>
        ))}
      </div>
    )
  }
  if (campo.tipo === 'prueba' && typeof valor === 'object') {
    const r = valor as Record<string, unknown>
    return <>{(campo.preguntas ?? []).map((q, i) => <p key={i}>{i + 1}. {q.texto} <b>{q.opciones[Number(r[String(i)])] ?? '—'}</b></p>)}</>
  }
  if (typeof valor === 'object') return <code>{JSON.stringify(valor)}</code>
  return <>{String(valor)}</>
}

const Puntaje = ({ r }: { r?: ResultadoPrueba }) => (r ? <p>Puntaje: {r.puntaje} % · {r.aprobado ? 'Aprobada' : 'Reprobada'}</p> : null)

/** Se busca por trabajador y no por fila: quien ve solo la suya recibe las filas ya filtradas. */
function resultadoDe(registro: RegistroDetalle, tabla: Campo, col: Campo, fila: Record<string, ValorCampo>) {
  const persona = tabla.columnas?.find((x) => x.tipo === 'trabajador')
  return Object.entries(registro.resultado ?? {}).find(([k, r]) => k.startsWith(`${tabla.id}.`) && k.endsWith(`.${col.id}`)
    && String(r.trabajador_id) === String(persona && fila[persona.id]))?.[1]
}

/** H-10: el validador revisa respuestas, firmas y fotos antes de aprobar o rechazar. */
export function DetalleRegistro({ registro }: { registro: RegistroDetalle }) {
  return (
    <div className="detalle-registro">
      <p>
        <b>Faena:</b> {registro.servicio ?? '—'} · <b>Registró:</b> {registro.usuario} ·{' '}
        <b>Integridad:</b> {INTEGRIDAD(registro.integro)}
        {registro.tema && <><b>Capacitación:</b> {registro.tema} · </>}
        {registro.validado_por && <> · <b>Validó:</b> {registro.validado_por}</>}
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
                      <tr key={i}>{(c.columnas ?? []).map((col) => <td key={col.id}><Valor campo={col} valor={fila[col.id]} nomina={registro.nomina} />{col.tipo === 'prueba' && <Puntaje r={resultadoDe(registro, c, col, fila)} />}</td>)}</tr>
                    ))}
                  </tbody>
                </table></div>
              ) : <Valor campo={c} valor={registro.valores[c.id]} nomina={registro.nomina} />}
              {!!registro.valores[clave.obs(c.id)] && <p><b>Observación:</b> {String(registro.valores[clave.obs(c.id)])}</p>}
              {Array.isArray(registro.valores[clave.fotos(c.id)]) && (
                <Valor campo={{ ...c, tipo: 'foto', etiqueta: `Evidencia: ${c.etiqueta}` }} valor={registro.valores[clave.fotos(c.id)]} nomina={registro.nomina} />
              )}
              <Puntaje r={registro.resultado?.[c.id]} />
            </dd>
          </div>
        ))}
        {registro.resolucion && (
          <div className="detalle-campo">
            <dt>Resolución del prevencionista</dt>
            <dd>
              <p><b>{NOMBRE_DECISION[registro.resolucion.decision]}</b> · {registro.resolucion.usuario} · {new Date(registro.resolucion.fecha).toLocaleString('es-CL')}</p>
              <p><b>Evaluación:</b> {registro.resolucion.evaluacion}</p>
              {registro.resolucion.medidas && <p><b>Medidas:</b> {registro.resolucion.medidas}</p>}
              <img className="firma-detalle" src={registro.resolucion.firma} alt="Firma: Resolución" />
            </dd>
          </div>
        )}
      </dl>
      {registro.automaticos.creado && registro.creado && Date.parse(registro.creado) - Date.parse(registro.automaticos.creado) > 10 * 60 * 1000 && (
        <p className="sub-claro">Llenado sin conexión. Llegó al servidor el {new Date(registro.creado).toLocaleString('es-CL')}.</p>
      )}
      {registro.automaticos.revisar_hora && <p className="sub-claro"><b>Hora por revisar:</b> la del dispositivo no coincidía con la del servidor, o el registro tardó más de 7 días en llegar.</p>}
      {registro.hash_sha256 && <p className="sub-claro">Huella: <code style={{ whiteSpace: 'normal', overflowWrap: 'anywhere' }}>{registro.hash_sha256}</code></p>}
    </div>
  )
}
