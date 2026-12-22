import { useCallback, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useApi } from '../api/ApiContext'
import { useUsuario } from '../auth/AuthContext'
import { puedeCrearCapacitaciones, puedeVer } from '../auth/permissions'
import { useCarga } from '../hooks/useCarga'
import type { Capacitacion } from '../types'
import { preguntasDesdeTexto } from '../utils/constructor'
import { CODIGO_CAPACITACION } from '../utils/formatos'

/** RF_09: capacitaciones con su prueba y reinducciones pendientes. */
export function Capacitaciones() {
  const api = useApi()
  const usuario = useUsuario()
  const crea = puedeCrearCapacitaciones(usuario.rol)
  const registra = puedeVer(usuario.rol, 'tareas')
  const superAdmin = usuario.rol === 'SUPER_ADMIN'
  const cargar = useCallback(() => Promise.all([
    api.listarCapacitaciones(), api.listarReinducciones(), api.listarFormatos(), superAdmin ? api.listarEmpresas(usuario) : Promise.resolve([]),
  ]), [api, usuario, superAdmin])
  const { datos, error, cargando, recargar } = useCarga(cargar)
  const vacia = { empresa_id: usuario.empresa_id ?? 0, tema: '', contenido: '', preguntas: '', puntaje_minimo: 70 }
  const [form, setForm] = useState<typeof vacia | null>(null)
  const [detalle, setDetalle] = useState<Capacitacion | null>(null)
  const [errorAccion, setErrorAccion] = useState<string | null>(null)

  if (cargando) return <p className="cargando">Cargando…</p>
  if (error) return <p className="error">{error}</p>
  const [capacitaciones, pendientes, formatos, empresas] = datos!
  const formato = formatos.find((f) => f.codigo === CODIGO_CAPACITACION && f.estado === 'PUBLICADO')
  const puedeRegistrar = registra && !!formato

  async function accion(f: () => Promise<unknown>) {
    setErrorAccion(null)
    try {
      await f()
    } catch (e) {
      setErrorAccion((e as Error).message)
    }
  }
  function guardar(e: FormEvent) {
    e.preventDefault()
    accion(async () => {
      await api.crearCapacitacion({ ...form!, preguntas: preguntasDesdeTexto(form!.preguntas) })
      setForm(null)
      recargar()
    })
  }

  return (
    <section>
      <div className="cabecera">
        <h1>Capacitaciones</h1>
        {crea && !form && <button className="btn" onClick={() => setForm(vacia)}>Nueva capacitación</button>}
      </div>
      {errorAccion && <p className="error" role="alert">{errorAccion}</p>}

      {form && (
        <form className="tarjeta formulario" onSubmit={guardar} aria-label="Nueva capacitación" noValidate>
          <h2>Nueva capacitación</h2>
          {superAdmin && (
            <label>Empresa<select value={form.empresa_id} onChange={(e) => setForm({ ...form, empresa_id: Number(e.target.value) })}>
              <option value={0}>Selecciona…</option>{empresas.map((e) => <option key={e.id} value={e.id}>{e.nombre}</option>)}
            </select></label>
          )}
          <label>Tema<input value={form.tema} onChange={(e) => setForm({ ...form, tema: e.target.value })} /></label>
          <label>Puntaje mínimo para aprobar (%)<input type="number" min={1} max={100} value={form.puntaje_minimo}
            onChange={(e) => setForm({ ...form, puntaje_minimo: Number(e.target.value) })} /></label>
          <label className="campo ancho">Contenido<textarea rows={3} value={form.contenido} onChange={(e) => setForm({ ...form, contenido: e.target.value })} /></label>
          <label className="campo ancho">Preguntas (una por línea: Pregunta | *Correcta | Otra | Otra)
            <textarea rows={5} value={form.preguntas} onChange={(e) => setForm({ ...form, preguntas: e.target.value })} /></label>
          <div className="acciones">
            <button className="btn" type="submit">Guardar capacitación</button>
            <button className="btn btn-sec" type="button" onClick={() => setForm(null)}>Cancelar</button>
          </div>
        </form>
      )}

      <h2>Reinducciones pendientes ({pendientes.length})</h2>
      {pendientes.length === 0 ? <p className="sub-claro">Nadie tiene una prueba reprobada por repetir.</p> : (
        <div className="tabla-scroll">
          <table aria-label="Reinducciones pendientes">
            <thead><tr><th>Trabajador</th><th>Tema</th><th>Puntaje</th><th>Fecha</th><th></th></tr></thead>
            <tbody>
              {pendientes.map((p) => (
                <tr key={`${p.trabajador_id}-${p.tema}`}>
                  <td>{p.trabajador}</td><td>{p.tema}</td><td>{p.puntaje} %</td><td>{p.fecha}</td>
                  <td>{!p.capacitacion_id ? 'Crea una capacitación con este tema' : puedeRegistrar && (
                    <Link className="btn btn-chico" to={`/tareas/${formato.id}?capacitacion=${p.capacitacion_id}&trabajador=${p.trabajador_id}&servicio=${p.servicio_id}`}>Tomar la prueba</Link>
                  )}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h2>Capacitaciones creadas ({capacitaciones.length})</h2>
      {capacitaciones.length === 0 ? <p className="sub-claro">Todavía no hay capacitaciones. Las crea el prevencionista.</p> : (
        <div className="tabla-scroll">
          <table aria-label="Capacitaciones creadas">
            <thead><tr><th>Tema</th><th>Preguntas</th><th>Mínimo</th><th>Creada por</th><th>Estado</th><th></th></tr></thead>
            <tbody>
              {capacitaciones.map((c) => (
                <tr key={c.id}>
                  <td>{c.tema}</td><td>{c.preguntas.length}</td><td>{c.puntaje_minimo} %</td><td>{c.autor}</td>
                  <td><span className={`badge ${c.activa ? 'badge-vigente' : 'badge-por_vencer'}`}>{c.activa ? 'Activa' : 'Retirada'}</span></td>
                  <td><div className="acciones">
                    {c.activa && puedeRegistrar && <Link className="btn btn-chico" to={`/tareas/${formato.id}?capacitacion=${c.id}`}>Registrar realización</Link>}
                    {crea && <button className="btn btn-sec btn-chico" aria-label={`Ver prueba de ${c.tema}`}
                      onClick={() => (detalle?.id === c.id ? setDetalle(null) : accion(async () => setDetalle(await api.obtenerCapacitacion(c.id))))}>
                      {detalle?.id === c.id ? 'Ocultar prueba' : 'Ver prueba'}</button>}
                    {crea && <button className="btn btn-sec btn-chico" onClick={() => accion(async () => { await api.activarCapacitacion(c.id, !c.activa); recargar() })}>
                      {c.activa ? 'Retirar' : 'Volver a usar'}</button>}
                  </div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {detalle && (
        <div className="tarjeta">
          <h3>{detalle.tema}</h3>
          <p>{detalle.contenido}</p>
          {detalle.preguntas.map((q, i) => <p key={i}>{i + 1}. {q.texto} <b>{q.opciones[q.correcta ?? -1]}</b> · {q.opciones.filter((_, j) => j !== q.correcta).join(' · ')}</p>)}
        </div>
      )}
    </section>
  )
}
