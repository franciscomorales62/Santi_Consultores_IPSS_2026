import { useCallback, useEffect, useState } from 'react'
import { useApi } from '../api/ApiContext'
import { useAuth, useUsuario } from '../auth/AuthContext'
import { alCambiarCola, quitarPendiente, resumirPendientes, sincronizar, type EstadoPendiente, type ResumenPendiente } from '../utils/colaSinConexion'

const ESTADO: Record<EstadoPendiente, [string, string]> = {
  PENDIENTE: ['Por enviar', 'por_vencer'], SINCRONIZANDO: ['Enviando', 'por_vencer'], ERROR: ['Con error', 'vencido'],
}

/** RF_16 (B-25): registros guardados en este dispositivo que aún no llegan al servidor. */
export function Pendientes() {
  const api = useApi()
  const usuario = useUsuario()
  const { sinConexion } = useAuth()
  const [lista, setLista] = useState<ResumenPendiente[] | null>(null)
  const [enviando, setEnviando] = useState(false)
  const [mensaje, setMensaje] = useState<string | null>(null)
  const leer = useCallback(() => { resumirPendientes(usuario).then(setLista).catch((e: Error) => setMensaje(e.message)) }, [usuario])
  useEffect(() => {
    leer()
    return alCambiarCola(leer)
  }, [leer])

  async function reintentar(id?: string) {
    setMensaje(null)
    setEnviando(true)
    try {
      const n = await sincronizar(api, usuario, () => true, (g) => !id || g.id_cliente === id)
      const quedan = await resumirPendientes(usuario)
      const sinSenal = quedan.some((p) => p.estado === 'PENDIENTE' && (!id || p.id_cliente === id))
      setMensaje(n ? `${n === 1 ? 'Se envió 1 registro' : `Se enviaron ${n} registros`}.` : sinSenal ? 'Todavía no hay conexión con el servidor. Los registros siguen guardados.' : 'El servidor no aceptó el envío. Revisa el motivo en la lista.')
    } catch (e) {
      setMensaje((e as Error).message)
    } finally {
      setEnviando(false)
    }
  }
  async function descartar(p: ResumenPendiente) {
    if (!window.confirm(`¿Descartar ${p.codigo} del ${p.fecha}? Se borrará de este dispositivo sin haberse enviado y no se podrá recuperar.`)) return
    try {
      await quitarPendiente(p.id_cliente)
    } catch (e) {
      setMensaje((e as Error).message)
    }
  }

  return (
    <section>
      <div className="cabecera">
        <h1>Registros sin enviar</h1>
        {!!lista?.length && !sinConexion && <button className="btn" disabled={enviando} onClick={() => reintentar()}>{enviando ? 'Enviando…' : 'Reintentar todos'}</button>}
      </div>
      {mensaje && <p className="sub-claro" role="status">{mensaje}</p>}
      {sinConexion && <p className="sub-claro">Ingresaste sin señal. Se enviarán solos cuando vuelva la conexión.</p>}
      {lista?.length === 0 && <p className="sub-claro">No hay registros pendientes: todo llegó al servidor.</p>}
      <div role="list" aria-label="Registros sin enviar">
        {lista?.map((p) => (
          <article key={p.id_cliente} className="tarjeta" role="listitem">
            <div className="cabecera">
              <span><b>{p.codigo}</b> · {p.fecha} {p.hora}</span>
              <span className={`badge badge-${ESTADO[p.estado][1]}`}>{ESTADO[p.estado][0]}</span>
            </div>
            {p.error && <p>{p.error}</p>}
            <div className="acciones">
              {!sinConexion && <button className="btn btn-chico" disabled={enviando} aria-label={`Reintentar ${p.codigo} de las ${p.hora}`} onClick={() => reintentar(p.id_cliente)}>Reintentar</button>}
              {p.estado === 'ERROR' && <button className="btn btn-sec btn-chico" disabled={enviando} aria-label={`Descartar ${p.codigo} de las ${p.hora}`} onClick={() => descartar(p)}>Descartar</button>}
            </div>
          </article>
        ))}
      </div>
    </section>
  )
}
