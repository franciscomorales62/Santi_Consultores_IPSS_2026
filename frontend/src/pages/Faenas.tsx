import { useCallback, useState, type FormEvent } from 'react'
import { useApi } from '../api/ApiContext'
import { useUsuario } from '../auth/AuthContext'
import { puedeGestionarNomina } from '../auth/permissions'
import { ExigidosTrabajador } from '../components/ExigidosTrabajador'
import { useCarga } from '../hooks/useCarga'
import type { Servicio, ServicioInput, Trabajador } from '../types'

/** H-08 / RF_13 CA1: faenas, nómina y asignación de personal, sin depender de la carga de demostración. */
export function Faenas() {
  const api = useApi()
  const usuario = useUsuario()
  // RF_13 CA1: el prevencionista crea y edita faenas; la nómina y las asignaciones son del administrador.
  const admin = puedeGestionarNomina(usuario.rol)
  const cargar = useCallback(() => Promise.all([
    api.listarServicios(usuario), api.listarTrabajadores(usuario), admin ? api.listarUsuarios(usuario) : Promise.resolve([]),
    admin ? api.listarAsignaciones() : Promise.resolve([]), api.listarEmpresas(usuario), api.requisitosTrabajadores(),
  ]), [api, usuario, admin])
  const { datos, error, cargando, recargar } = useCarga(cargar)
  const vacia: ServicioInput = { empresa_id: usuario.empresa_id ?? 0, nombre: '', mandante: '', lugar: '', fecha_inicio: '', fecha_termino: null }
  const [faena, setFaena] = useState<ServicioInput>(vacia)
  const [editaFaena, setEditaFaena] = useState<number | null>(null)
  const fichaVacia = { servicio_id: 0, nombre: '', rut: '', cargo: '' }
  const [trab, setTrab] = useState(fichaVacia)
  const [editaTrab, setEditaTrab] = useState<number | null>(null)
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

  function editarFaena(s: Servicio | null) {
    setEditaFaena(s?.id ?? null)
    setFaena(s ? { empresa_id: s.empresa_id, nombre: s.nombre, mandante: s.mandante, lugar: s.lugar ?? '', fecha_inicio: s.fecha_inicio, fecha_termino: s.fecha_termino } : vacia)
  }
  function editarTrabajador(t: Trabajador | null) {
    setEditaTrab(t?.id ?? null)
    setTrab(t ? { servicio_id: t.servicio_id, nombre: t.nombre, rut: t.rut, cargo: t.cargo } : fichaVacia)
  }
  function guardarFaena(e: FormEvent) {
    e.preventDefault()
    const datos = { ...faena, fecha_termino: faena.fecha_termino || null }
    accion(() => (editaFaena ? api.actualizarServicio(editaFaena, datos) : api.crearServicio(datos)).then(() => editarFaena(null)), editaFaena ? 'Faena actualizada' : 'Faena creada')
  }
  function guardarTrabajador(e: FormEvent) {
    e.preventDefault()
    if (editaTrab) accion(() => api.actualizarTrabajador(editaTrab, trab).then(() => editarTrabajador(null)), 'Trabajador actualizado')
    else accion(() => api.crearTrabajador(trab).then(() => setTrab({ ...trab, nombre: '', rut: '', cargo: '' })), 'Trabajador agregado')
  }

  if (cargando) return <p className="cargando">Cargando…</p>
  if (error) return <p className="error">{error}</p>
  const [servicios, nomina, usuarios, asignaciones, empresas, exigidos] = datos!
  const fichaDe = (id: number) => exigidos.find((x) => x.id === id)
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
          <thead><tr><th>Faena</th><th>Mandante</th><th>Lugar</th><th>Inicio</th><th>Término</th><th>Trabajadores</th><th></th></tr></thead>
          <tbody>
            {servicios.map((s) => (
              <tr key={s.id}><td>{s.nombre}</td><td>{s.mandante || '—'}</td><td>{s.lugar || '—'}</td><td>{s.fecha_inicio}</td>
                <td>{s.fecha_termino ?? '—'}</td><td>{nomina.filter((t) => t.servicio_id === s.id && t.activo !== false).length}</td>
                <td><button className="btn btn-sec btn-chico" aria-label={`Editar ${s.nombre}`} onClick={() => editarFaena(s)}>Editar</button></td></tr>
            ))}
          </tbody>
        </table>
      </div>
      <form className="tarjeta formulario-linea" aria-label={editaFaena ? 'Editar faena' : 'Nueva faena'} onSubmit={guardarFaena}>
        <h3>{editaFaena ? 'Editar faena' : 'Nueva faena'}</h3>
        {usuario.rol === 'SUPER_ADMIN' && !editaFaena && (
          <label>Empresa<select value={faena.empresa_id} onChange={(e) => setFaena({ ...faena, empresa_id: Number(e.target.value) })}>
            <option value={0}>Selecciona…</option>{empresas.map((e) => <option key={e.id} value={e.id}>{e.nombre}</option>)}
          </select></label>
        )}
        <label>Nombre<input value={faena.nombre} onChange={(e) => setFaena({ ...faena, nombre: e.target.value })} /></label>
        <label>Mandante<input value={faena.mandante} onChange={(e) => setFaena({ ...faena, mandante: e.target.value })} /></label>
        <label>Lugar<input value={faena.lugar ?? ''} onChange={(e) => setFaena({ ...faena, lugar: e.target.value })} /></label>
        <label>Inicio<input type="date" value={faena.fecha_inicio} onChange={(e) => setFaena({ ...faena, fecha_inicio: e.target.value })} /></label>
        <label>Término<input type="date" value={faena.fecha_termino ?? ''} onChange={(e) => setFaena({ ...faena, fecha_termino: e.target.value })} /></label>
        <button className="btn btn-chico" type="submit">{editaFaena ? 'Guardar cambios' : 'Crear faena'}</button>
        {editaFaena && <button className="btn btn-sec btn-chico" type="button" onClick={() => editarFaena(null)}>Cancelar</button>}
      </form>

      <h2>Nómina</h2>
      {nomina.length > 0 && (
        <div className="tabla-scroll">
          <table aria-label="Nómina">
            <thead><tr><th>Trabajador</th><th>RUT</th><th>Cargo</th><th>Faena</th><th>Documentos al día</th><th></th></tr></thead>
            <tbody>
              {nomina.map((t) => (
                <tr key={t.id}><td>{t.nombre}</td><td>{t.rut}</td><td>{t.cargo || '—'}</td><td>{servicios.find((s) => s.id === t.servicio_id)?.nombre ?? '—'}</td><td>{t.activo === false ? `De baja desde el ${t.fecha_baja}` : `${fichaDe(t.id)?.al_dia ?? 0} de ${fichaDe(t.id)?.total ?? 0}`}</td>
                  <td><div className="acciones">
                    {t.activo !== false && <button className="btn btn-sec btn-chico" onClick={() => setAbierto(abierto === t.id ? null : t.id)} aria-label={`Ver documentos de ${t.nombre}`}>
                      {abierto === t.id ? 'Ocultar documentos' : 'Ver documentos'}</button>}
                    {admin && t.activo !== false && <button className="btn btn-sec btn-chico" aria-label={`Editar a ${t.nombre}`} onClick={() => editarTrabajador(t)}>Editar</button>}
                    {admin && <button className="btn btn-sec btn-chico" aria-label={`${t.activo === false ? 'Reincorporar' : 'Dar de baja'} a ${t.nombre}`}
                      onClick={() => accion(() => api.actualizarTrabajador(t.id, { activo: t.activo === false }), t.activo === false ? 'Trabajador reincorporado' : 'Trabajador dado de baja. Sus registros y documentos se conservan.')}>
                      {t.activo === false ? 'Reincorporar' : 'Dar de baja'}</button>}
                  </div></td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {exigidos.filter((t) => t.id === abierto).map((t) => <ExigidosTrabajador key={t.id} ficha={t} />)}
      {admin && <form className="tarjeta formulario-linea" aria-label={editaTrab ? 'Editar trabajador' : 'Agregar trabajador'} onSubmit={guardarTrabajador}>
        {editaTrab && <h3>Editar trabajador</h3>}
        <label>Faena<select value={trab.servicio_id} onChange={(e) => setTrab({ ...trab, servicio_id: Number(e.target.value) })}>
          <option value={0}>Selecciona…</option>{servicios.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}
        </select></label>
        <label>Nombre<input value={trab.nombre} onChange={(e) => setTrab({ ...trab, nombre: e.target.value })} /></label>
        <label>RUT<input value={trab.rut} onChange={(e) => setTrab({ ...trab, rut: e.target.value })} /></label>
        <label>Cargo<input value={trab.cargo} onChange={(e) => setTrab({ ...trab, cargo: e.target.value })} /></label>
        <button className="btn btn-chico" type="submit">{editaTrab ? 'Guardar cambios' : 'Agregar trabajador'}</button>
        {editaTrab && <button className="btn btn-sec btn-chico" type="button" onClick={() => editarTrabajador(null)}>Cancelar</button>}
      </form>}

      {admin && <>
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
      </>}
    </section>
  )
}
