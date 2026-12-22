import { useCallback, useEffect, useState } from 'react'
import { useApi } from '../api/ApiContext'
import { useUsuario } from '../auth/AuthContext'
import { useCarga } from '../hooks/useCarga'
import type { CierreDiario as Cierre, EstadoCierre } from '../types'

/** RF_14: cierre diario de faena (completo solo sin pendientes; si no, con observaciones). */
export function CierreDiario() {
  const api = useApi()
  const usuario = useUsuario()
  const cargar = useCallback(() => api.listarServicios(usuario), [api, usuario])
  const { datos: servicios, error, cargando } = useCarga(cargar)
  const [servicioId, setServicioId] = useState<number>(usuario.servicio_id ?? 0)
  const [estado, setEstado] = useState<EstadoCierre | null>(null)
  const [obs, setObs] = useState('')
  const [errorAccion, setErrorAccion] = useState<string | null>(null)

  const sid = servicioId || servicios?.[0]?.id || 0
  const leer = useCallback(() => {
    if (sid) api.estadoCierre(sid).then(setEstado).catch((e) => setErrorAccion((e as Error).message))
  }, [api, sid])
  useEffect(leer, [leer])

  async function cerrar(tipo: 'COMPLETO' | 'CON_OBSERVACIONES') {
    setErrorAccion(null)
    try {
      await api.cerrarDia(sid, tipo, obs)
      setObs('')
      leer()
    } catch (e) {
      setErrorAccion((e as Error).message)
    }
  }

  const descargar = (c: Cierre) => api.descargarArchivo(`/api/cierres/${c.id}/pdf/`, `cierre_${c.fecha.replaceAll('-', '')}_${String(c.id).padStart(6, '0')}.pdf`)
    .catch((e) => setErrorAccion((e as Error).message))

  if (cargando) return <p className="cargando">Cargando…</p>
  if (error) return <p className="error">{error}</p>
  if (!servicios?.length) return <section><h1>Cierre diario</h1><p>No tienes faenas asignadas.</p></section>

  return (
    <section>
      <h1>Cierre diario de faena</h1>
      <label className="campo">Faena
        <select value={sid} onChange={(e) => setServicioId(Number(e.target.value))}>
          {servicios.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}
        </select>
      </label>
      {errorAccion && <p className="error" role="alert">{errorAccion}</p>}
      {estado && (
        <>
          <h2>Hoy ({estado.fecha})</h2>
          {estado.cierre ? (
            <>
            <p className={`badge ${estado.cierre.estado === 'COMPLETO' ? 'reg-aprobado' : 'reg-enviado'}`} role="status">
              Día cerrado {estado.cierre.estado === 'COMPLETO' ? 'completo' : 'con observaciones'} por {estado.cierre.usuario}
            </p>
            <div className="acciones">
              <button className="btn btn-sec btn-chico" onClick={() => descargar(estado.cierre!)}>⬇ Descargar PDF</button>
            </div>
            </>
          ) : (
            <>
              {estado.pendientes.length ? (
                <>
                  <p>Registros obligatorios pendientes ({estado.pendientes.length}):</p>
                  <ul>{estado.pendientes.map((p) => <li key={p.tarea_id}>{p.hora} · {p.codigo} · {p.formato}</li>)}</ul>
                </>
              ) : !estado.programadas ? <p>No hay tareas programadas para hoy: el día solo se puede cerrar con observaciones.</p>
                : <p>Todos los registros programados del día están hechos.</p>}
              <label className="campo">Observaciones del cierre
                <textarea rows={2} value={obs} onChange={(e) => setObs(e.target.value)} />
              </label>
              <div className="acciones">
                <button className="btn" disabled={estado.pendientes.length > 0 || !estado.programadas} onClick={() => cerrar('COMPLETO')}>Cerrar día completo</button>
                <button className="btn btn-sec" onClick={() => cerrar('CON_OBSERVACIONES')}>Cerrar con observaciones</button>
              </div>
            </>
          )}
          {estado.historial.length > 0 && (
            <>
              <h2>Cierres anteriores</h2>
              <ul>{estado.historial.map((c) => (
                <li key={c.id}>{c.fecha} · {c.estado === 'COMPLETO' ? 'Completo' : `Con observaciones: ${c.observaciones}`} · {c.usuario}{' '}
                  <button className="btn btn-sec btn-chico" aria-label={`Descargar PDF del cierre del ${c.fecha}`} onClick={() => descargar(c)}>⬇ PDF</button></li>
              ))}</ul>
            </>
          )}
        </>
      )}
    </section>
  )
}
