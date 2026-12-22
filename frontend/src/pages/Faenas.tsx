import { useCallback, useState, type FormEvent } from 'react'
import { useApi } from '../api/ApiContext'
import { useUsuario } from '../auth/AuthContext'
import { ExigidosTrabajador } from '../components/ExigidosTrabajador'
import { useCarga } from '../hooks/useCarga'
import type { ServicioInput } from '../types'

/** H-08 / RF_13 CA1: faenas, nómina y asignación de personal, sin depender de la carga de demostración. */
export function Faenas() {
  const api = useApi()
  const usuario = useUsuario()
  const cargar = useCallback(() => Promise.all([
    api.listarServicios(usuario), api.listarTrabajadores(usuario), api.listarUsuarios(usuario), api.listarAsignaciones(),
    api.listarEmpresas(usuario), api.requisitosTrabajadores(),
  ]), [api, usuario])
  const { datos, error, cargando, recargar } = useCarga(cargar)
  const vacia: ServicioInput = { empresa_id: usuario.empresa_id ?? 0, nombre: '', mandante: '', lugar: '', fecha_inicio: '', fecha_termino: null }
  const [faena, setFaena] = useState<ServicioInput>(vacia)
  const [trab, setTrab] = useState({ servicio_id: 0, nombre: '', rut: '', cargo: '' })
  const [asig, setAsig] = useState({ usuario_id: 0, servicio_id: 0 })
  const [abierto, setAbierto] = useState<number | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [errorAccion, setErrorAccion] = useState<string | null>(null)

  async function accion(f: () => Promise<unknown>, ok: string) {
    setErrorAccion(null)
    setAviso(null)
    try {
      await f()
      setAviso(ok)
      recargar()
    } catch (e) {
      setErrorAccion((e as Error).message)
    }
  }

  if (cargando) return <p className="cargando">Cargando…</p>
  if (error) return <p className="error">{error}</p>
  const [servicios, nomina, usuarios, asignaciones, empresas, exigidos] = datos!
  const sinFaena = usuarios.filter((u) => u.rol === 'SUPERVISOR' && u.activo !== false && !asignaciones.some((a) => a.usuario_id === u.id))
  const personal = usuarios.filter((u) => u.rol === 'SUPERVISOR' || u.rol === 'PREVENCIONISTA')

  return (
    <section>
      <h1>Faenas y nómina</h1>
      {aviso && <p className="exito-texto" role="status">{aviso}</p>}
      {errorAccion && <p className="error" role="alert">{errorAccion}</p>}
      {sinFaena.length > 0 && <p className="aviso aviso-error" role="status">Sin faena asignada, no pueden registrar: {sinFaena.map((u) => u.nombre).join(', ')}.</p>}

      <h2>Faenas</h2>
      <div className="tabla-scroll">
        <table>
          <thead><tr><th>Faena</th><th>Mandante</th><th>Lugar</th><th>Inicio</th><th>Término</th><th>Trabajadores</th></tr></thead>
          <tbody>
            {servicios.map((s) => (
              <tr key={s.id}><td>{s.nombre}</td><td>{s.mandante || '—'}</td><td>{s.lugar || '—'}</td><td>{s.fecha_inicio}</td>
                <td>{s.fecha_termino ?? '—'}</td><td>{nomina.filter((t) => t.servicio_id === s.id).length}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      <form className="tarjeta formulario-linea" onSubmit={(e: FormEvent) => { e.preventDefault(); accion(() => api.crearServicio({ ...faena, fecha_termino: faena.fecha_termino || null }).then(() => setFaena(vacia)), 'Faena creada') }}>
        <h3>Nueva faena</h3>
        {usuario.rol === 'SUPER_ADMIN' && (
          <label>Empresa<select value={faena.empresa_id} onChange={(e) => setFaena({ ...faena, empresa_id: Number(e.target.value) })}>
            <option value={0}>Selecciona…</option>{empresas.map((e) => <option key={e.id} value={e.id}>{e.nombre}</option>)}
          </select></label>
        )}
        <label>Nombre<input value={faena.nombre} onChange={(e) => setFaena({ ...faena, nombre: e.target.value })} /></label>
        <label>Mandante<input value={faena.mandante} onChange={(e) => setFaena({ ...faena, mandante: e.target.value })} /></label>
        <label>Lugar<input value={faena.lugar ?? ''} onChange={(e) => setFaena({ ...faena, lugar: e.target.value })} /></label>
        <label>Inicio<input type="date" value={faena.fecha_inicio} onChange={(e) => setFaena({ ...faena, fecha_inicio: e.target.value })} /></label>
        <label>Término<input type="date" value={faena.fecha_termino ?? ''} onChange={(e) => setFaena({ ...faena, fecha_termino: e.target.value })} /></label>
        <button className="btn btn-chico" type="submit">Crear faena</button>
      </form>

      <h2>Nómina</h2>
      {exigidos.length > 0 && (
        <div className="tabla-scroll">
          <table aria-label="Nómina">
            <thead><tr><th>Trabajador</th><th>RUT</th><th>Faena</th><th>Documentos al día</th><th></th></tr></thead>
            <tbody>
              {exigidos.map((t) => (
                <tr key={t.id}><td>{t.nombre}</td><td>{t.rut}</td><td>{servicios.find((s) => s.id === t.servicio_id)?.nombre ?? '—'}</td><td>{t.al_dia} de {t.total}</td>
                  <td><button className="btn btn-sec btn-chico" onClick={() => setAbierto(abierto === t.id ? null : t.id)} aria-label={`Ver documentos de ${t.nombre}`}>
                    {abierto === t.id ? 'Ocultar documentos' : 'Ver documentos'}</button></td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {exigidos.filter((t) => t.id === abierto).map((t) => <ExigidosTrabajador key={t.id} ficha={t} />)}
      <form className="tarjeta formulario-linea" onSubmit={(e: FormEvent) => { e.preventDefault(); accion(() => api.crearTrabajador(trab).then(() => setTrab({ ...trab, nombre: '', rut: '', cargo: '' })), 'Trabajador agregado') }}>
        <label>Faena<select value={trab.servicio_id} onChange={(e) => setTrab({ ...trab, servicio_id: Number(e.target.value) })}>
          <option value={0}>Selecciona…</option>{servicios.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}
        </select></label>
        <label>Nombre<input value={trab.nombre} onChange={(e) => setTrab({ ...trab, nombre: e.target.value })} /></label>
        <label>RUT<input value={trab.rut} onChange={(e) => setTrab({ ...trab, rut: e.target.value })} /></label>
        <label>Cargo<input value={trab.cargo} onChange={(e) => setTrab({ ...trab, cargo: e.target.value })} /></label>
        <button className="btn btn-chico" type="submit">Agregar trabajador</button>
      </form>

      <h2>Personal asignado a faenas</h2>
      <ul>
        {asignaciones.map((a) => (
          <li key={a.id}>{a.usuario ?? `Usuario ${a.usuario_id}`} → {a.servicio ?? `Faena ${a.servicio_id}`}{' '}
            <button className="btn btn-sec btn-chico" onClick={() => accion(() => api.quitarAsignacion(a.id), 'Asignación quitada')}>Quitar</button></li>
        ))}
      </ul>
      <form className="tarjeta formulario-linea" onSubmit={(e: FormEvent) => { e.preventDefault(); accion(() => api.asignarServicio(asig.usuario_id, asig.servicio_id), 'Persona asignada') }}>
        <label>Persona<select value={asig.usuario_id} onChange={(e) => setAsig({ ...asig, usuario_id: Number(e.target.value) })}>
          <option value={0}>Selecciona…</option>{personal.map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}
        </select></label>
        <label>Faena<select value={asig.servicio_id} onChange={(e) => setAsig({ ...asig, servicio_id: Number(e.target.value) })}>
          <option value={0}>Selecciona…</option>{servicios.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}
        </select></label>
        <button className="btn btn-chico" type="submit">Asignar</button>
      </form>
    </section>
  )
}
