import { useCallback, useState, type CSSProperties } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useApi } from '../api/ApiContext'
import { useUsuario } from '../auth/AuthContext'
import { puedeValidar, puedeVer } from '../auth/permissions'
import { useCarga } from '../hooks/useCarga'
import type { EstadoRegistro, RegistroDetalle, RegistroResumen } from '../types'
import { DetalleRegistro } from '../components/DetalleRegistro'
import { ResolverNegativa } from '../components/ResolverNegativa'
import { CODIGO_NEGATIVA, NOMBRE_DECISION, NOMBRE_ESTADO_REGISTRO } from '../utils/formatos'

/** Bandeja de revisión (pauta, etapa 4): aprobar o rechazar registros con motivo. */
export function Registros() {
  const api = useApi()
  const navegar = useNavigate()
  const usuario = useUsuario()
  const [pagina, setPagina] = useState(1)
  const cargar = useCallback(() => Promise.all([api.paginaRegistros(usuario, pagina), usuario.rol === 'TRABAJADOR' ? Promise.resolve([]) : api.listarFormatos()]), [api, usuario, pagina])
  const { datos, error, cargando, recargar } = useCarga(cargar)
  const [rechazando, setRechazando] = useState<number | null>(null)
  const [motivo, setMotivo] = useState('')
  const [errorAccion, setErrorAccion] = useState<string | null>(null)
  const validador = puedeValidar(usuario.rol)
  const [resolviendo, setResolviendo] = useState<number | null>(null)
  const [detalle, setDetalle] = useState<RegistroDetalle | null>(null)

  async function verDetalle(id: number) {
    setErrorAccion(null)
    try {
      setDetalle(await api.obtenerRegistro(id))
    } catch (e) {
      setErrorAccion((e as Error).message)
    }
  }

  async function validar(r: RegistroResumen, estado: Exclude<EstadoRegistro, 'ENVIADO'>) {
    setErrorAccion(null)
    try {
      await api.validarRegistro(r.id, estado, motivo)
      setRechazando(null)
      setMotivo('')
      recargar()
    } catch (e) {
      setErrorAccion((e as Error).message)
    }
  }

  if (cargando) return <p className="cargando">Cargando…</p>
  if (error) return <p className="error">{error}</p>
  const [{ resultados: registros, paginas }, formatos] = datos!
  // H-24: más recientes primero (ordenado aquí, sin depender del orden del servidor).
  const lista = [...registros].sort((a, b) => (b.creado ?? '').localeCompare(a.creado ?? '') || b.id - a.id)

  return (
    <section>
      <div className="cabecera">
        <h1>{validador ? 'Bandeja de revisión' : 'Mis registros'}</h1>
        {puedeVer(usuario.rol, 'capacitaciones') && <Link className="btn btn-sec" to="/capacitaciones">Capacitaciones</Link>}
        {usuario.rol === 'TRABAJADOR' && <Link className="btn" to="/registros/negativa">Registrar una negativa</Link>}
      </div>
      {lista.length === 0 && <p className="sub-claro">{usuario.rol === 'TRABAJADOR' ? 'Todavía no hay registros en los que participes.' : 'Todavía no hay registros. Se crean al llenar un formato desde “Tareas del día”.'}</p>}
      {errorAccion && <p className="error" role="alert">{errorAccion}</p>}
      <ul className="registros">
        {lista.map((r, i) => {
          const f = formatos.find((x) => x.id === r.formato_id)
          return (
            <li key={r.id} className="tarjeta registro" style={{ '--i': i } as CSSProperties}>
              <div className="registro-cab">
                <div>
                  <span className="eyebrow">{r.codigo} · v{r.version}</span>
                  <strong>{r.formato ?? f?.nombre}</strong>
                  <small>N.º {r.id} · {r.automaticos.fecha} {r.automaticos.hora} · {r.automaticos.usuario}</small>
                </div>
                <span className={`badge reg-${r.estado.toLowerCase()}`}>{NOMBRE_ESTADO_REGISTRO[r.estado]}</span>
              </div>
              {r.estado === 'RECHAZADO' && r.motivo && <p><b>Motivo del rechazo:</b> {r.motivo}</p>}
              {r.tema && <p className="sub-claro">Capacitación: {r.tema}.</p>}
              {r.decision && <p><b>Resolución:</b> {NOMBRE_DECISION[r.decision]}</p>}
              {r.corrige && <p className="sub-claro">Corrige el registro N.º {r.corrige}, del {r.fecha_jornada}.</p>}
              {r.correccion && <p className="sub-claro">Corregido en el registro N.º {r.correccion}.</p>}
              <div className="acciones">
                {r.estado === 'RECHAZADO' && !r.correccion && r.usuario_id === usuario.id && puedeVer(usuario.rol, 'tareas') && (
                  <button className="btn btn-chico" onClick={() => navegar(`/tareas/${r.formato_id}?corrige=${r.id}`)}>Corregir y reenviar</button>
                )}
                <button className="btn btn-sec btn-chico" onClick={() => (detalle?.id === r.id ? setDetalle(null) : verDetalle(r.id))}>
                  {detalle?.id === r.id ? 'Ocultar detalle' : 'Ver detalle'}
                </button>
              </div>
              {detalle?.id === r.id && <DetalleRegistro registro={detalle} />}
              {validador && r.estado === 'ENVIADO' && r.codigo === CODIGO_NEGATIVA && (resolviendo === r.id ? (
                <ResolverNegativa registroId={r.id} onCancelar={() => setResolviendo(null)}
                  onResuelta={() => { setResolviendo(null); setDetalle(null); recargar() }} />
              ) : (
                <div className="acciones"><button className="btn btn-chico" onClick={() => { setResolviendo(r.id); verDetalle(r.id) }}>Evaluar y resolver</button></div>
              ))}
              {validador && r.estado === 'ENVIADO' && r.codigo !== CODIGO_NEGATIVA && (
                rechazando === r.id ? (
                  <div className="rechazo">
                    <label htmlFor={`motivo-${r.id}`}>Motivo del rechazo</label>
                    <textarea id={`motivo-${r.id}`} rows={2} value={motivo} onChange={(e) => setMotivo(e.target.value)} />
                    <div className="acciones">
                      <button className="btn btn-chico btn-peligro" onClick={() => validar(r, 'RECHAZADO')}>Confirmar rechazo</button>
                      <button className="btn btn-sec btn-chico" onClick={() => setRechazando(null)}>Cancelar</button>
                    </div>
                  </div>
                ) : (
                  <div className="acciones">
                    <button className="btn btn-chico" onClick={() => validar(r, 'APROBADO')}>Aprobar</button>
                    <button className="btn btn-sec btn-chico" onClick={() => { setRechazando(r.id); setMotivo('') }}>Rechazar</button>
                  </div>
                )
              )}
              {usuario.rol !== 'TRABAJADOR' && (
                <div className="acciones">
                  <button className="btn btn-sec btn-chico" aria-label={`Descargar PDF del registro ${r.id}`}
                    onClick={() => api.descargarArchivo(`/api/registros/${r.id}/pdf/`, `${r.codigo}_folio${String(r.id).padStart(6, '0')}.pdf`)
                      .catch((e) => setErrorAccion((e as Error).message))}>
                    ⬇ Descargar PDF
                  </button>
                </div>
              )}
            </li>
          )
        })}
      </ul>
      {paginas > 1 && (
        <div className="acciones">
          <button className="btn btn-sec btn-chico" disabled={pagina === 1} onClick={() => setPagina(pagina - 1)}>Anterior</button>
          <span className="sub-claro">Página {pagina} de {paginas}</span>
          <button className="btn btn-sec btn-chico" disabled={pagina >= paginas} onClick={() => setPagina(pagina + 1)}>Siguiente</button>
        </div>
      )}
    </section>
  )
}
