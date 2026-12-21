import { useCallback, useEffect, useState, type CSSProperties } from 'react'
import type { FilaCumplimiento } from '../types'
import { useApi } from '../api/ApiContext'
import { useUsuario } from '../auth/AuthContext'
import { EstadoBadge } from '../components/EstadoBadge'
import { useCarga } from '../hooks/useCarga'
import { estadoDocumento, resumirCumplimiento, type ResumenCumplimiento } from '../utils/cumplimiento'

const TEXTO_SEMAFORO = { VERDE: 'Al día', AMARILLO: 'Con alertas', ROJO: 'Crítico' }

function Indicador({ titulo, r, i }: { titulo: string; r: ResumenCumplimiento; i: number }) {
  return (
    <div className={`tarjeta indicador semaforo-${r.semaforo.toLowerCase()}`} style={{ '--i': i } as CSSProperties}>
      <div className="indicador-cab">
        <h3>{titulo}</h3>
        <span className="semaforo-txt"><i className="punto" />{TEXTO_SEMAFORO[r.semaforo]}</span>
      </div>
      <div className="porcentaje" aria-label={`Cumplimiento ${r.porcentaje} por ciento`}>{r.porcentaje}%</div>
      <div className="barra-progreso"><span style={{ width: `${r.porcentaje}%` }} /></div>
      <ul className="conteos">
        <li><b>{r.vigentes}</b> vigentes</li>
        <li><b>{r.porVencer}</b> por vencer</li>
        <li><b>{r.vencidos}</b> vencidos</li>
        <li><b>{r.faltantes}</b> faltantes</li>
      </ul>
    </div>
  )
}

/**
 * RF_11 CA1, CA3 y CA4 (H-14): indicador oficial calculado en el servidor (vigentes ÷ requeridos, incluidos
 * los requisitos sin documento), con detalle por departamento y por faena, actualizado cada 5 segundos.
 */
function CumplimientoServidor() {
  const api = useApi()
  const [filas, setFilas] = useState<{ empresa: FilaCumplimiento[]; dep: FilaCumplimiento[]; faena: FilaCumplimiento[] } | null>(null)
  const [detalle, setDetalle] = useState<number | null>(null)
  useEffect(() => {
    let vivo = true
    const leer = () => Promise.all([api.cumplimiento('empresa'), api.cumplimiento('departamento'), api.cumplimiento('faena')])
      .then(([empresa, dep, faena]) => { if (vivo) setFilas({ empresa, dep, faena }) })
      .catch(() => undefined)
    leer()
    const t = setInterval(leer, 5000)
    return () => { vivo = false; clearInterval(t) }
  }, [api])
  if (!filas || filas.empresa.length === 0) return null
  return (
    <>
      <h2>Indicador de cumplimiento (vigentes ÷ requeridos)</h2>
      <div className="tabla-scroll">
        <table>
          <thead><tr><th>Empresa</th><th>Vigentes</th><th>Requeridos</th><th>%</th><th>Semáforo</th><th></th></tr></thead>
          <tbody>
            {filas.empresa.map((f) => (
              <tr key={f.empresa_id}>
                <td>{f.nombre}</td><td>{f.vigentes}</td><td>{f.requeridos}</td><td><b>{f.porcentaje}%</b></td>
                <td><span className={`badge semaforo-${f.semaforo.toLowerCase()}`}>{TEXTO_SEMAFORO[f.semaforo]}</span></td>
                <td><button className="btn btn-sec btn-chico" onClick={() => setDetalle(detalle === f.empresa_id ? null : f.empresa_id)}>
                  {detalle === f.empresa_id ? 'Ocultar detalle' : 'Ver detalle'}</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {detalle !== null && (
        <div className="tabla-scroll">
          <table aria-label="Detalle por departamento">
            <thead><tr><th>Departamento</th><th>Vigentes</th><th>Requeridos</th><th>%</th></tr></thead>
            <tbody>
              {filas.dep.filter((d) => d.empresa_id === detalle).map((d) => (
                <tr key={d.departamento}><td>{d.departamento}</td><td>{d.vigentes}</td><td>{d.requeridos}</td><td>{d.porcentaje}%</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {filas.faena.length > 0 && (
        <>
          <h2>Avance de faenas (tareas programadas cumplidas)</h2>
          <div className="tabla-scroll">
            <table>
              <thead><tr><th>Faena</th><th>Cumplidas</th><th>Programadas</th><th>%</th><th>Días restantes</th></tr></thead>
              <tbody>
                {filas.faena.map((f) => (
                  <tr key={f.id} className={f.alerta_termino ? 'fila-alerta' : ''}>
                    <td>{f.nombre}</td><td>{f.vigentes}</td><td>{f.requeridos}</td><td>{f.porcentaje}%</td>
                    <td>{f.dias_restantes ?? '—'}{f.alerta_termino ? ' · ¡faltan 3 días o menos!' : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  )
}

/** RF_11: dashboard de cumplimiento con semáforo y tareas pendientes. */
export function Dashboard() {
  const api = useApi()
  const usuario = useUsuario()
  const cargar = useCallback(
    () => Promise.all([api.listarEmpresas(usuario), api.listarDocumentos(usuario)]),
    [api, usuario],
  )
  const { datos, error, cargando } = useCarga(cargar)

  if (cargando) return <p>Cargando…</p>
  if (error) return <p className="error">{error}</p>
  const [empresas, documentos] = datos!

  const pendientes = documentos
    .filter((d) => d.obligatorio && estadoDocumento(d) !== 'VIGENTE')
    .sort((a, b) => (a.fecha_vencimiento ?? '').localeCompare(b.fecha_vencimiento ?? ''))
  const nombreEmpresa = (id: number) => empresas.find((e) => e.id === id)?.nombre ?? '—'

  return (
    <section>
      <h1>Cumplimiento documental</h1>
      <div className="grilla">
        {empresas.filter((e) => e.activo).map((e, i) => (
          <Indicador key={e.id} i={i} titulo={e.nombre} r={resumirCumplimiento(documentos.filter((d) => d.empresa_id === e.id))} />
        ))}
      </div>

      <CumplimientoServidor />

      <h2>Pendientes ({pendientes.length})</h2>
      {pendientes.length === 0 ? (
        <p>No hay documentos pendientes.</p>
      ) : (
        <div className="tabla-scroll">
          <table>
            <thead>
              <tr><th>Documento</th><th>Trabajador</th>{usuario.rol === 'SUPER_ADMIN' && <th>Empresa</th>}<th>Vence</th><th>Estado</th></tr>
            </thead>
            <tbody>
              {pendientes.map((d, i) => (
                <tr key={d.id} className="fila-entra" style={{ '--i': i } as CSSProperties}>
                  <td>{d.nombre}</td>
                  <td>{d.trabajador}</td>
                  {usuario.rol === 'SUPER_ADMIN' && <td>{nombreEmpresa(d.empresa_id)}</td>}
                  <td>{d.fecha_vencimiento ?? '—'}</td>
                  <td><EstadoBadge estado={estadoDocumento(d)} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
