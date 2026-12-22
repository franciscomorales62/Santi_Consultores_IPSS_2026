import { useCallback, useState, type FormEvent } from 'react'
import { useApi } from '../api/ApiContext'
import { useUsuario } from '../auth/AuthContext'
import { puedeDefinirRequisitos } from '../auth/permissions'
import { useCarga } from '../hooks/useCarga'
import type { Alerta, CambioEstado, Departamento, Requisito, RequisitoInput } from '../types'
import { CLASE_ESTADO, ETIQUETA_ESTADO } from '../utils/cumplimiento'
import { NOMBRE_DEPTO } from '../utils/documentos'

const TEXTO_ESTADO: Record<Requisito['estado'], string> = { ...ETIQUETA_ESTADO, FALTA: 'Falta', NO_APLICA: 'Sin trabajadores' }
const CLASE_REQUISITO: Record<Requisito['estado'], string> = { ...CLASE_ESTADO, FALTA: 'vencido', NO_APLICA: 'vigente' }
const ALCANCES = { EMPRESA: 'Uno por empresa', TRABAJADOR: 'Uno por cada trabajador' }
const TEXTO_ALERTA: Record<Alerta['tipo'], string> = {
  VENCIDO: 'Vencido', FALTA: 'Falta documento', OBSERVACION: 'Observación vencida', POR_VENCER: 'Por vencer',
  NEGATIVA: 'Negativa a tarea', NO_APTO: 'Trabajador NO APTO', REINDUCCION: 'Reinducción pendiente',
}

/** RF_07: catálogo de requisitos por mandante, su estado y las alertas de vencimiento. */
export function Requisitos() {
  const api = useApi()
  const usuario = useUsuario()
  const define = puedeDefinirRequisitos(usuario.rol)
  const cargar = useCallback(
    () => Promise.all([api.listarRequisitos(), api.listarAlertas(), usuario.rol === 'SUPER_ADMIN' ? api.listarEmpresas(usuario) : Promise.resolve([])]),
    [api, usuario],
  )
  const { datos, error, cargando, recargar } = useCarga(cargar)
  const vacio: RequisitoInput = { empresa_id: usuario.empresa_id ?? 0, base_legal: false, mandante: '', nombre: '', tipo_documento: '',
    departamento: 'ADM', alcance: 'EMPRESA', obligatorio: true, vigencia_dias: null, dias_aviso: 30 }
  const [form, setForm] = useState<RequisitoInput | null>(null)
  const [editando, setEditando] = useState<Requisito | null>(null)
  const [estado, setEstado] = useState<Requisito['estado'] | ''>('')
  const [historial, setHistorial] = useState<{ requisito: Requisito; cambios: CambioEstado[] } | null>(null)
  const [errorHistorial, setErrorHistorial] = useState<string | null>(null)
  const [errorForm, setErrorForm] = useState<string | null>(null)

  if (cargando) return <p className="cargando">Cargando…</p>
  if (error) return <p className="error">{error}</p>
  const [requisitos, alertas, empresas] = datos!
  const cambiar = <K extends keyof RequisitoInput>(k: K, v: RequisitoInput[K]) => setForm((f) => (f ? { ...f, [k]: v } : f))

  async function guardar(e: FormEvent) {
    e.preventDefault()
    if (!form) return
    setErrorForm(null)
    const datos = { ...form, empresa_id: form.empresa_id || empresas[0]?.id || 0 }
    try {
      if (editando) await api.actualizarRequisito(editando.id, datos)
      else await api.crearRequisito(datos)
      cerrar()
      recargar()
    } catch (err) {
      setErrorForm((err as Error).message)
    }
  }

  function abrir(r: Requisito | null) {
    setEditando(r)
    setErrorForm(null)
    setForm(r ? { empresa_id: r.empresa_id, base_legal: r.base_legal, mandante: r.mandante, nombre: r.nombre, tipo_documento: r.tipo_documento,
      departamento: r.departamento, alcance: r.alcance, obligatorio: r.obligatorio, vigencia_dias: r.vigencia_dias, dias_aviso: r.dias_aviso } : vacio)
  }
  function cerrar() {
    setForm(null)
    setEditando(null)
  }

  async function quitar(id: number) {
    await api.desactivarRequisito(id)
    recargar()
  }

  async function verHistorial(r: Requisito) {
    try {
      setHistorial({ requisito: r, cambios: await api.historialRequisito(r.id, r.empresa_id) })
      setErrorHistorial(null)
    } catch (err) {
      setErrorHistorial((err as Error).message)
    }
  }

  const exigidos = requisitos.filter((r) => r.obligatorio && r.estado !== 'NO_APLICA')
  const cumplidos = exigidos.filter((r) => r.estado === 'VIGENTE' || r.estado === 'POR_VENCER').length
  const visibles = requisitos.filter((r) => !estado || r.estado === estado)
  const superAdmin = usuario.rol === 'SUPER_ADMIN'
  const titulo = editando ? 'Editar requisito' : 'Nuevo requisito'
  const nombreEmpresa = (id: number) => empresas.find((e) => e.id === id)?.nombre ?? '—'

  return (
    <section>
      <div className="cabecera">
        <h1>Requisitos y alertas</h1>
        {define && !form && <button className="btn" onClick={() => abrir(null)}>Nuevo requisito</button>}
      </div>

      <h2>Alertas ({alertas.length})</h2>
      {alertas.length === 0 ? <p className="sub-claro">Sin alertas: todo al día.</p> : (
        <ul className="lista-alertas">
          {alertas.map((a, i) => (
            <li key={i} className={`tarjeta alerta alerta-${a.tipo.toLowerCase()}`}>
              <span className={`badge badge-${a.tipo === 'POR_VENCER' ? 'por_vencer' : 'vencido'}`}>{TEXTO_ALERTA[a.tipo]}</span>
              <strong>{a.titulo}</strong>
              <small>{a.detalle}{a.fecha ? ` · ${a.fecha}` : ''}</small>
            </li>
          ))}
        </ul>
      )}

      {form && (
        <form className="tarjeta formulario" onSubmit={guardar} aria-label={titulo} noValidate>
          <h2>{titulo}</h2>
          {superAdmin && !editando && (
            <label className="check"><input type="checkbox" checked={form.base_legal} onChange={(e) => cambiar('base_legal', e.target.checked)} /> Base legal: rige para todas las empresas</label>
          )}
          {superAdmin && !editando && !form.base_legal && (
            <label>Empresa
              <select value={form.empresa_id || empresas[0]?.id || ''} onChange={(e) => cambiar('empresa_id', Number(e.target.value))}>
                {empresas.map((em) => <option key={em.id} value={em.id}>{em.nombre}</option>)}
              </select>
            </label>
          )}
          {!form.base_legal && <label>Mandante<input value={form.mandante} onChange={(e) => cambiar('mandante', e.target.value)} /></label>}
          <label>Requisito<input value={form.nombre} placeholder="Certificado F30" onChange={(e) => cambiar('nombre', e.target.value)} /></label>
          <label>Tipo de documento<input value={form.tipo_documento} placeholder="F30" onChange={(e) => cambiar('tipo_documento', e.target.value)} /></label>
          <label>Departamento
            <select value={form.departamento} onChange={(e) => cambiar('departamento', e.target.value as Departamento)}>
              {Object.entries(NOMBRE_DEPTO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          <label>Se exige
            <select value={form.alcance} onChange={(e) => cambiar('alcance', e.target.value as RequisitoInput['alcance'])}>
              {Object.entries(ALCANCES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          <label>Vigencia en días (opcional)<input type="number" min={1} max={3650} value={form.vigencia_dias ?? ''} placeholder="Sin vencimiento"
            onChange={(e) => cambiar('vigencia_dias', e.target.value ? Number(e.target.value) : null)} /></label>
          <label>Días de aviso<input type="number" min={1} max={365} value={form.dias_aviso} onChange={(e) => cambiar('dias_aviso', Number(e.target.value))} /></label>
          <label className="check"><input type="checkbox" checked={form.obligatorio} onChange={(e) => cambiar('obligatorio', e.target.checked)} /> Cuenta para el cumplimiento</label>
          {errorForm && <p className="error" role="alert">{errorForm}</p>}
          <div className="acciones">
            <button className="btn" type="submit">Guardar requisito</button>
            <button className="btn btn-sec" type="button" onClick={cerrar}>Cancelar</button>
          </div>
        </form>
      )}

      <h2>Requisitos por mandante ({cumplidos}/{exigidos.length} al día)</h2>
      <div className="filtros">
        <select value={estado} onChange={(e) => setEstado(e.target.value as Requisito['estado'] | '')} aria-label="Estado del requisito">
          <option value="">Todos los estados</option>
          {Object.entries(TEXTO_ESTADO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>
      {errorHistorial && <p className="error" role="alert">{errorHistorial}</p>}
      <div className="tabla-scroll">
        <table>
          <thead><tr><th>Mandante</th>{superAdmin && <th>Empresa</th>}<th>Requisito</th><th>Tipo</th><th>Vence</th><th>Estado</th><th>Acciones</th></tr></thead>
          <tbody>
            {visibles.map((r) => (
              <tr key={`${r.id}-${r.empresa_id}`}>
                <td>{r.base_legal ? 'Base legal' : r.mandante}</td>
                {superAdmin && <td>{nombreEmpresa(r.empresa_id)}</td>}
                <td>{r.nombre}{!r.obligatorio && ' (opcional)'}</td>
                <td>{r.tipo_documento}</td>
                <td>{r.fecha_vencimiento ?? '—'}</td>
                <td>
                  <span className={`badge badge-${CLASE_REQUISITO[r.estado]}`}>{TEXTO_ESTADO[r.estado]}</span>
                  {r.trabajadores && r.trabajadores.total > 0 && <small> {r.trabajadores.al_dia} de {r.trabajadores.total} trabajadores</small>}
                </td>
                <td>
                  <div className="acciones">
                    <button className="btn btn-sec btn-chico" onClick={() => verHistorial(r)} aria-label={`Historial de ${r.nombre}`}>Historial</button>
                    {define && (superAdmin || !r.base_legal) && <>
                      <button className="btn btn-sec btn-chico" onClick={() => abrir(r)} aria-label={`Editar ${r.nombre}`}>Editar</button>
                      <button className="btn btn-sec btn-chico" onClick={() => quitar(r.id)} aria-label={`Quitar ${r.nombre}`}>Quitar</button>
                    </>}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="sub-claro">El estado se calcula con el mejor documento del mismo tipo: de la empresa o de cada trabajador, según el requisito.</p>

      {historial && (
        <>
          <h2>Historial de {historial.requisito.nombre}</h2>
          {historial.cambios.length === 0 ? <p>Todavía no hay cambios de estado.</p> : (
            <div className="tabla-scroll">
              <table aria-label="Historial de estados">
                <thead><tr><th>Fecha</th><th>Trabajador</th><th>Antes</th><th>Después</th><th>Documento</th><th>Responsable</th></tr></thead>
                <tbody>
                  {historial.cambios.map((c) => (
                    <tr key={c.id}><td>{new Date(c.fecha).toLocaleString('es-CL')}</td><td>{c.trabajador ?? '—'}</td><td>{c.anterior ? TEXTO_ESTADO[c.anterior] : '—'}</td>
                      <td>{TEXTO_ESTADO[c.nuevo]}</td><td>{c.documento ?? '—'}</td><td>{c.responsable}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <button className="btn btn-sec btn-chico" onClick={() => setHistorial(null)}>Cerrar historial</button>
        </>
      )}
    </section>
  )
}
