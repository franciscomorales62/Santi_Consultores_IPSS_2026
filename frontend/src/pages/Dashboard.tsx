import { useState, type CSSProperties, type KeyboardEvent } from 'react'
import type { CumplimientoDocumental, Departamento, FilaDocumental, ItemExigido } from '../types'
import { useUsuario } from '../auth/AuthContext'
import { EstadoBadge } from '../components/EstadoBadge'
import { usePanelCumplimiento } from '../hooks/usePanelCumplimiento'
import { NOMBRE_DEPTO } from '../utils/documentos'

const TEXTO_SEMAFORO = { VERDE: 'Al día', AMARILLO: 'Con alertas', ROJO: 'Crítico' }

/** Parte del cumplimiento elegida al tocar una barra: filtra "Pendientes". */
interface Filtro {
  texto: string
  empresa_id?: number
  departamento?: Departamento
  carpeta?: string | null
  servicio_id?: number
}

const cumpleFiltro = (i: ItemExigido, f: Filtro) => (f.empresa_id === undefined || i.empresa_id === f.empresa_id)
  && (f.departamento === undefined || i.departamento === f.departamento)
  && (f.carpeta === undefined || i.carpeta === f.carpeta)
  && (f.servicio_id === undefined || i.servicio_ids.includes(f.servicio_id))

/** Barra de progreso que se puede tocar para ver qué falta (RF_11 CA4). */
function Barra({ r, de, onElegir }: { r: CumplimientoDocumental; de: string; onElegir(): void }) {
  const tecla = (e: KeyboardEvent) => {
    if (e.key !== 'Enter' && e.key !== ' ') return
    e.preventDefault()
    onElegir()
  }
  return (
    <div className="barra-progreso" role="button" tabIndex={0} style={{ cursor: 'pointer' }} title="Ver qué falta"
      aria-label={`Ver pendientes de ${de}`} onClick={onElegir} onKeyDown={tecla}>
      <span style={{ width: `${r.porcentaje}%` }} />
    </div>
  )
}

function Indicador({ titulo, r, i, onElegir }: { titulo: string; r: CumplimientoDocumental; i: number; onElegir(): void }) {
  return (
    <div className={`tarjeta indicador semaforo-${r.semaforo.toLowerCase()}`} style={{ '--i': i } as CSSProperties}>
      <div className="indicador-cab">
        <h3>{titulo}</h3>
        <span className="semaforo-txt"><i className="punto" />{TEXTO_SEMAFORO[r.semaforo]}</span>
      </div>
      <div className="porcentaje" aria-label={`Cumplimiento ${r.porcentaje} por ciento`}>{r.porcentaje}%</div>
      <Barra r={r} de={titulo} onElegir={onElegir} />
      <ul className="conteos">
        <li><b>{r.vigentes}</b> vigentes</li>
        <li><b>{r.por_vencer}</b> por vencer</li>
        <li><b>{r.vencidos}</b> vencidos</li>
        <li><b>{r.faltantes}</b> faltantes</li>
      </ul>
    </div>
  )
}

function TablaDetalle({ etiqueta, filas, nombre, onElegir }: {
  etiqueta: string; filas: FilaDocumental[]; nombre(f: FilaDocumental): string; onElegir(f: FilaDocumental): void
}) {
  return (
    <div className="tabla-scroll">
      <table aria-label={`Detalle por ${etiqueta.toLowerCase()}`}>
        <thead><tr><th>{etiqueta}</th><th>Vigentes</th><th>Requeridos</th><th>%</th><th>Avance</th></tr></thead>
        <tbody>
          {filas.map((f) => (
            <tr key={nombre(f)}>
              <td>{nombre(f)}</td><td>{f.vigentes}</td><td>{f.requeridos}</td><td>{f.porcentaje}%</td>
              <td><Barra r={f} de={nombre(f)} onElegir={() => onElegir(f)} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

const nombreCarpeta = (f: FilaDocumental) => `${f.departamento} · ${f.carpeta ?? 'Documentos por cargar'}`

/** RF_11: cumplimiento por empresa, departamento, carpeta y faena. Todo sale de un solo cálculo del servidor. */
export function Dashboard() {
  const usuario = useUsuario()
  const { panel, error } = usePanelCumplimiento()
  const [detalle, setDetalle] = useState<number | null>(null)
  const [filtro, setFiltro] = useState<Filtro | null>(null)

  if (!panel) return error ? <p className="error">{error}</p> : <p>Cargando…</p>

  const varias = usuario.rol === 'SUPER_ADMIN'
  const pendientes = filtro ? panel.pendientes.filter((i) => cumpleFiltro(i, filtro)) : panel.pendientes
  const total = filtro ? pendientes.length : panel.total_pendientes
  const nombreEmpresa = (id: number) => panel.empresas.find((e) => e.empresa_id === id)?.nombre ?? '—'
  function elegir(f: Filtro) {
    setFiltro(f)
    document.getElementById('pendientes')?.scrollIntoView?.({ behavior: 'smooth' })
  }
  const elegirEmpresa = (f: FilaDocumental) => {
    setDetalle(f.empresa_id)
    elegir({ texto: f.nombre ?? '', empresa_id: f.empresa_id })
  }

  return (
    <section>
      <h1>Cumplimiento documental</h1>
      <div className="grilla">
        {panel.empresas.map((e, i) => <Indicador key={e.empresa_id} i={i} titulo={e.nombre ?? ''} r={e} onElegir={() => elegirEmpresa(e)} />)}
      </div>

      {panel.empresas.length > 0 && (
        <>
          <h2>Indicador de cumplimiento (vigentes ÷ requeridos)</h2>
          <div className="tabla-scroll">
            <table>
              <thead><tr><th>Empresa</th><th>Vigentes</th><th>Requeridos</th><th>%</th><th>Semáforo</th><th></th></tr></thead>
              <tbody>
                {panel.empresas.map((f) => (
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
          <p className="sub-claro">Los documentos por vencer todavía cuentan como vigentes. Toca una barra para ver qué falta.</p>
        </>
      )}
      {detalle !== null && (
        <>
          <TablaDetalle etiqueta="Departamento" filas={panel.departamentos.filter((d) => d.empresa_id === detalle)} nombre={(d) => NOMBRE_DEPTO[d.departamento!]}
            onElegir={(d) => elegir({ texto: NOMBRE_DEPTO[d.departamento!], empresa_id: detalle, departamento: d.departamento })} />
          <TablaDetalle etiqueta="Carpeta" filas={panel.carpetas.filter((c) => c.empresa_id === detalle)} nombre={nombreCarpeta}
            onElegir={(c) => elegir({ texto: nombreCarpeta(c), empresa_id: detalle, departamento: c.departamento, carpeta: c.carpeta })} />
        </>
      )}
      {panel.faenas.length > 0 && (
        <>
          <h2>Avance de faenas (tareas programadas cumplidas)</h2>
          <div className="tabla-scroll">
            <table>
              <thead><tr><th>Faena</th><th>Cumplidas</th><th>Programadas</th><th>%</th><th>Días restantes</th><th>Documentos vigentes</th><th>Avance documental</th></tr></thead>
              <tbody>
                {panel.faenas.map((f) => (
                  <tr key={f.id} className={f.alerta_termino ? 'fila-alerta' : ''}>
                    <td>{f.nombre}</td><td>{f.vigentes}</td><td>{f.requeridos}</td><td>{f.porcentaje}%</td>
                    <td>{f.dias_restantes ?? '—'}{f.alerta_termino ? ' · ¡faltan 3 días o menos!' : ''}</td>
                    <td>{f.documentos.vigentes} de {f.documentos.requeridos} ({f.documentos.porcentaje}%)</td>
                    <td><Barra r={f.documentos} de={f.nombre} onElegir={() => elegir({ texto: f.nombre, servicio_id: f.id })} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {panel.justificados.length > 0 && (
        <>
          <h2>Pendientes justificados en el cierre diario ({panel.justificados.length})</h2>
          <div className="tabla-scroll">
            <table aria-label="Pendientes justificados">
              <thead><tr><th>Fecha</th><th>Faena</th><th>Registro pendiente</th><th>Justificación</th></tr></thead>
              <tbody>
                {panel.justificados.map((p) => (
                  <tr key={`${p.cierre_id}-${p.codigo}`}><td>{p.fecha}</td><td>{p.faena}</td><td>{p.codigo} · {p.formato}</td><td>{p.observaciones}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <h2 id="pendientes">Pendientes ({total})</h2>
      {filtro && (
        <p className="sub-claro">Solo {filtro.texto} · <button type="button" className="btn-texto" onClick={() => setFiltro(null)}>Ver todos</button></p>
      )}
      {pendientes.length === 0 ? (
        <p>No hay documentos pendientes.</p>
      ) : (
        <div className="tabla-scroll">
          <table>
            <thead>
              <tr><th>Documento</th><th>Trabajador</th>{varias && <th>Empresa</th>}<th>Vence</th><th>Estado</th></tr>
            </thead>
            <tbody>
              {pendientes.map((d, i) => (
                <tr key={d.clave + d.empresa_id} className="fila-entra" style={{ '--i': Math.min(i, 20) } as CSSProperties}>
                  <td>{d.nombre}</td>
                  <td>{d.trabajador || '—'}</td>
                  {varias && <td>{nombreEmpresa(d.empresa_id)}</td>}
                  <td>{d.fecha_vencimiento ?? '—'}</td>
                  <td><EstadoBadge estado={d.estado} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {panel.total_pendientes > panel.pendientes.length && (
        <p className="sub-claro">Se muestran los {panel.pendientes.length} más urgentes de {panel.total_pendientes}.</p>
      )}
    </section>
  )
}
