import { useCallback, useMemo, useState, type FormEvent } from 'react'
import { useApi } from '../api/ApiContext'
import { useUsuario } from '../auth/AuthContext'
import { NOMBRE_ROL, puedeCargarDocumentos, puedeGestionarCarpetas, puedeObservar } from '../auth/permissions'
import { FotoInput } from '../components/campos/FotoInput'
import { EstadoBadge } from '../components/EstadoBadge'
import { ExigidosTrabajador } from '../components/ExigidosTrabajador'
import { useCarga } from '../hooks/useCarga'
import type { ArchivoCarga, Carpeta, Departamento, Documento, EstadoRequerido, ResumenCarga, Servicio, Trabajador } from '../types'
import { agruparDocumentos, filtrarDocumentos, NOMBRE_DEPTO, opcionesFiltro, POR_ASIGNAR, resumenTrabajadores, tiposDocumento } from '../utils/documentos'
import { formatearTamano, MAX_ARCHIVO_BYTES, MAX_ARCHIVOS_LOTE } from '../utils/archivos'
import { ETIQUETA_ESTADO, estadoDocumento } from '../utils/cumplimiento'

/** RF_05 CA4: faena y uno o varios trabajadores del documento. */
function FaenaYTrabajadores({ id, faenas, nomina, faena, elegidos, onFaena, onElegidos }: {
  id: string; faenas: Servicio[]; nomina: Trabajador[]; faena: number | ''; elegidos: number[]
  onFaena(f: number | ''): void; onElegidos(ids: number[]): void
}) {
  const disponibles = nomina.filter((t) => !elegidos.includes(t.id) && (faena === '' || t.servicio_id === faena))
  return (
    <>
      <div className="campo">
        <label htmlFor={`${id}-faena`}>Faena (opcional)</label>
        <select id={`${id}-faena`} value={faena} onChange={(e) => onFaena(e.target.value ? Number(e.target.value) : '')}>
          <option value="">— Todas las faenas —</option>
          {faenas.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}
        </select>
      </div>
      <div className="campo">
        <label htmlFor={`${id}-trab`}>Trabajador (opcional)</label>
        <select id={`${id}-trab`} value="" onChange={(e) => e.target.value && onElegidos([...elegidos, Number(e.target.value)])}>
          <option value="">{elegidos.length ? 'Agregar otro trabajador…' : '— Documento de la empresa —'}</option>
          {disponibles.map((t) => <option key={t.id} value={t.id}>{t.nombre} · {t.rut}</option>)}
        </select>
        {nomina.filter((t) => elegidos.includes(t.id)).map((t) => (
          <small key={t.id}>
            {t.nombre} · {t.rut}{' '}
            <button type="button" className="btn-texto" aria-label={`Quitar a ${t.nombre}`} onClick={() => onElegidos(elegidos.filter((x) => x !== t.id))}>Quitar</button>
          </small>
        ))}
      </div>
    </>
  )
}

const TIPOS_COMUNES = ['Contrato', 'Certificado', 'Examen', 'Capacitación', 'Registro', 'Remuneraciones', 'Plan']

/** Tipo del documento: con el mismo tipo que un requisito, el documento lo cumple (B-14). */
function TipoDocumento({ id, tipos, valor, onCambio }: { id: string; tipos: string[]; valor: string; onCambio(t: string): void }) {
  return (
    <div className="campo">
      <label htmlFor={id}>Tipo de documento</label>
      <input id={id} list={`${id}-lista`} placeholder="Contrato, Certificado, Examen…" value={valor} onChange={(e) => onCambio(e.target.value)} />
      <datalist id={`${id}-lista`}>{[...new Set([...tipos, ...TIPOS_COMUNES])].map((t) => <option key={t} value={t} />)}</datalist>
    </div>
  )
}

/** Formulario para subir un documento en papel escaneado (captura E de la pauta). */
function CargaEscaneo({ carpetas, nomina, faenas, tipos, empresaId, onListo, onCancelar }: {
  carpetas: Carpeta[]; nomina: Trabajador[]; faenas: Servicio[]; tipos: string[]; empresaId: number; onListo(): void; onCancelar(): void
}) {
  const api = useApi()
  const usuario = useUsuario()
  const [carpetaId, setCarpetaId] = useState<number | ''>('')
  const [nombre, setNombre] = useState('')
  const [tipo, setTipo] = useState('')
  const [faena, setFaena] = useState<number | ''>('')
  const [elegidos, setElegidos] = useState<number[]>([])
  const [vence, setVence] = useState('')
  const [obligatorio, setObligatorio] = useState(true)
  const [archivos, setArchivos] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)

  async function enviar(e: FormEvent) {
    e.preventDefault()
    const carpeta = carpetas.find((c) => c.id === carpetaId)
    if (!carpeta) return setError('Elige la carpeta de destino')
    if (!nombre.trim()) return setError('Indica el nombre del documento')
    if (!tipo.trim()) return setError('Indica el tipo de documento')
    if (!archivos.length) return setError('Escanea o adjunta el documento')
    try {
      await api.cargarDocumento(usuario, {
        empresa_id: empresaId, nombre, tipo, departamento: carpeta.departamento, carpeta: carpeta.nombre,
        servicio_id: faena || null, trabajadores_ids: elegidos, fecha_vencimiento: vence || null, obligatorio, archivos,
      })
      onListo()
    } catch (err) {
      setError((err as Error).message)
    }
  }

  return (
    <form className="tarjeta formulario carga" onSubmit={enviar} noValidate aria-label="Subir documento escaneado">
      <span className="etiqueta-inclinada">Escaneo · captura E</span>
      <div className="campo">
        <label htmlFor="esc-carpeta">Carpeta de destino</label>
        <select id="esc-carpeta" value={carpetaId} onChange={(e) => setCarpetaId(e.target.value ? Number(e.target.value) : '')}>
          <option value="">Selecciona…</option>
          {(Object.keys(NOMBRE_DEPTO) as Departamento[]).map((d) => (
            <optgroup key={d} label={NOMBRE_DEPTO[d]}>
              {carpetas.filter((c) => c.departamento === d).map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
            </optgroup>
          ))}
        </select>
      </div>
      <div className="campo">
        <label htmlFor="esc-nombre">Nombre del documento</label>
        <input id="esc-nombre" placeholder="Contrato de trabajo" value={nombre} onChange={(e) => setNombre(e.target.value)} />
      </div>
      <TipoDocumento id="esc-tipo" tipos={tipos} valor={tipo} onCambio={setTipo} />
      <FaenaYTrabajadores id="esc" faenas={faenas} nomina={nomina} faena={faena} elegidos={elegidos} onFaena={setFaena} onElegidos={setElegidos} />
      <div className="campo">
        <label htmlFor="esc-vence">Vence el (opcional)</label>
        <input id="esc-vence" type="date" value={vence} onChange={(e) => setVence(e.target.value)} />
      </div>
      <label className="check"><input type="checkbox" checked={obligatorio} onChange={(e) => setObligatorio(e.target.checked)} /> Cuenta para el cumplimiento</label>
      <div className="campo ancho">
        <span className="etq-campo">Documento</span>
        <FotoInput valor={archivos} onCambio={setArchivos} etiqueta="Documento escaneado" modo="escaneo" />
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="acciones">
        <button className="btn" type="submit">Guardar en la carpeta</button>
        <button className="btn btn-sec" type="button" onClick={onCancelar}>Cancelar</button>
      </div>
    </form>
  )
}

/** Observaciones de un documento y formulario para agregar una (revisor y validadores). */
function Observaciones({ doc, onCambio }: { doc: Documento; onCambio(): void }) {
  const api = useApi()
  const usuario = useUsuario()
  const [abierta, setAbierta] = useState(false)
  const [texto, setTexto] = useState('')
  const [hasta, setHasta] = useState('')
  const [error, setError] = useState<string | null>(null)
  const obs = doc.observaciones ?? []

  async function guardar() {
    try {
      await api.agregarObservacion(usuario, doc.id, { texto, actualizar_hasta: hasta || null })
      setTexto('')
      setHasta('')
      setAbierta(false)
      setError(null)
      onCambio()
    } catch (e) {
      setError((e as Error).message)
    }
  }

  return (
    <div className="observaciones">
      {obs.map((o) => (
        <p key={o.id} className="observacion">
          <b>{o.autor}</b> <small>({NOMBRE_ROL[o.rol]})</small>: {o.texto}
          {o.actualizar_hasta && <span className="condicion">Actualizar hasta {o.actualizar_hasta}</span>}
        </p>
      ))}
      {puedeObservar(usuario.rol) && (abierta ? (
        <div className="obs-form">
          <label htmlFor={`obs-${doc.id}`}>Observación</label>
          <textarea id={`obs-${doc.id}`} rows={2} value={texto} onChange={(e) => setTexto(e.target.value)} />
          <label htmlFor={`obs-hasta-${doc.id}`}>Actualizar hasta (opcional)</label>
          <input id={`obs-hasta-${doc.id}`} type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} />
          {error && <span className="error" role="alert">{error}</span>}
          <div className="acciones">
            <button type="button" className="btn btn-chico" onClick={guardar}>Guardar observación</button>
            <button type="button" className="btn btn-sec btn-chico" onClick={() => setAbierta(false)}>Cancelar</button>
          </div>
        </div>
      ) : (
        <button type="button" className="btn-texto" onClick={() => setAbierta(true)} aria-label={`Observar ${doc.nombre}`}>+ Observación</button>
      ))}
    </div>
  )
}

/** B-03: el documento nombra a alguien, pero hay que indicar a qué ficha de la nómina corresponde. */
function PorAsignar({ doc, faenas, nomina, onCambio }: { doc: Documento; faenas: Servicio[]; nomina: Trabajador[]; onCambio(): void }) {
  const api = useApi()
  const usuario = useUsuario()
  const [abierta, setAbierta] = useState(false)
  const [faena, setFaena] = useState<number | ''>(doc.servicio_id ?? '')
  const [elegidos, setElegidos] = useState<number[]>([])
  const [error, setError] = useState<string | null>(null)

  async function guardar() {
    try {
      await api.asignarDocumento(usuario, doc.id, { servicio_id: faena || null, trabajadores_ids: elegidos })
      onCambio()
    } catch (e) {
      setError((e as Error).message)
    }
  }

  if (!abierta) return <button type="button" className="btn-texto" onClick={() => setAbierta(true)} aria-label={`Asignar trabajador a ${doc.nombre}`}>Asignar trabajador</button>
  return (
    <div className="obs-form">
      <FaenaYTrabajadores id={`asig-${doc.id}`} faenas={faenas} nomina={nomina} faena={faena} elegidos={elegidos} onFaena={setFaena} onElegidos={setElegidos} />
      {error && <span className="error" role="alert">{error}</span>}
      <div className="acciones">
        <button type="button" className="btn btn-chico" onClick={guardar}>Guardar asignación</button>
        <button type="button" className="btn btn-sec btn-chico" onClick={() => setAbierta(false)}>Cancelar</button>
      </div>
    </div>
  )
}

/** B-14: los documentos escaneados antes de pedir el tipo no cumplen ningún requisito hasta indicarlo. */
function IndicarTipo({ doc, tipos, onCambio }: { doc: Documento; tipos: string[]; onCambio(): void }) {
  const api = useApi()
  const usuario = useUsuario()
  const [abierta, setAbierta] = useState(false)
  const [tipo, setTipo] = useState('')
  const [error, setError] = useState<string | null>(null)

  async function guardar() {
    try {
      await api.asignarDocumento(usuario, doc.id, { tipo })
      onCambio()
    } catch (e) {
      setError((e as Error).message)
    }
  }

  if (!abierta) return <button type="button" className="btn-texto" onClick={() => setAbierta(true)} aria-label={`Indicar tipo de ${doc.nombre}`}>Indicar tipo</button>
  return (
    <div className="obs-form">
      <TipoDocumento id={`tipo-${doc.id}`} tipos={tipos} valor={tipo} onCambio={setTipo} />
      {error && <span className="error" role="alert">{error}</span>}
      <div className="acciones">
        <button type="button" className="btn btn-chico" onClick={guardar}>Guardar tipo</button>
        <button type="button" className="btn btn-sec btn-chico" onClick={() => setAbierta(false)}>Cancelar</button>
      </div>
    </div>
  )
}

function leerArchivo(f: File): Promise<ArchivoCarga> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve({ nombre: f.name, tipo_mime: f.type, tamano: f.size, contenido: String(r.result) })
    r.onerror = () => reject(new Error(`No se pudo leer ${f.name}`))
    r.readAsDataURL(f)
  })
}

const opcionesCarpetas = (carpetas: Carpeta[]) => (Object.keys(NOMBRE_DEPTO) as Departamento[]).map((d) => (
  <optgroup key={d} label={NOMBRE_DEPTO[d]}>
    {carpetas.filter((c) => c.departamento === d).map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
  </optgroup>
))

/** RF_06: carga masiva de archivos a una carpeta, con validación por archivo y resumen del lote. */
function CargaMasiva({ carpetas, nomina, faenas, tipos, empresaId, onListo, onCancelar }: {
  carpetas: Carpeta[]; nomina: Trabajador[]; faenas: Servicio[]; tipos: string[]; empresaId: number; onListo(r: ResumenCarga): void; onCancelar(): void
}) {
  const api = useApi()
  const usuario = useUsuario()
  const [carpetaId, setCarpetaId] = useState<number | ''>('')
  const [tipo, setTipo] = useState('')
  const [vence, setVence] = useState('')
  const [faena, setFaena] = useState<number | ''>('')
  const [elegidos, setElegidos] = useState<number[]>([])
  const [archivos, setArchivos] = useState<File[]>([])
  const [error, setError] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)

  async function enviar(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (!carpetaId) return setError('Elige la carpeta de destino')
    if (!tipo.trim()) return setError('Indica el tipo de documento')
    if (!archivos.length) return setError('Selecciona al menos un archivo')
    if (archivos.length > MAX_ARCHIVOS_LOTE) return setError(`Máximo ${MAX_ARCHIVOS_LOTE} archivos por carga`)
    setEnviando(true)
    try {
      const leidos = await Promise.all(archivos.map(leerArchivo))
      onListo(await api.cargarDocumentosMasivo(usuario, {
        empresa_id: empresaId, carpeta_id: carpetaId, tipo, fecha_vencimiento: vence || null, servicio_id: faena || null, trabajadores_ids: elegidos,
      }, leidos))
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setEnviando(false)
    }
  }

  return (
    <form className="tarjeta formulario carga" onSubmit={enviar} noValidate aria-label="Carga masiva de documentos">
      <span className="etiqueta-inclinada">Carga masiva · RF_06</span>
      <div className="campo">
        <label htmlFor="cm-carpeta">Carpeta de destino</label>
        <select id="cm-carpeta" value={carpetaId} onChange={(e) => setCarpetaId(e.target.value ? Number(e.target.value) : '')}>
          <option value="">Selecciona…</option>
          {opcionesCarpetas(carpetas)}
        </select>
      </div>
      <TipoDocumento id="cm-tipo" tipos={tipos} valor={tipo} onCambio={setTipo} />
      <div className="campo">
        <label htmlFor="cm-vence">Vence el (opcional)</label>
        <input id="cm-vence" type="date" value={vence} onChange={(e) => setVence(e.target.value)} />
      </div>
      <FaenaYTrabajadores id="cm" faenas={faenas} nomina={nomina} faena={faena} elegidos={elegidos} onFaena={setFaena} onElegidos={setElegidos} />
      <div className="campo ancho">
        <label htmlFor="cm-archivos">Archivos</label>
        <input id="cm-archivos" type="file" multiple accept=".pdf,.jpg,.jpeg,.png,.docx,.xlsx"
          onChange={(e) => setArchivos(Array.from(e.target.files ?? []))} />
        <small className="ayuda">PDF, JPG, PNG, DOCX o XLSX · hasta {formatearTamano(MAX_ARCHIVO_BYTES)} por archivo · máximo {MAX_ARCHIVOS_LOTE} por carga.</small>
        {archivos.length > 0 && <small>{archivos.length} archivo(s) seleccionado(s)</small>}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="acciones">
        <button className="btn" type="submit" disabled={enviando}>{enviando ? 'Subiendo…' : 'Subir archivos'}</button>
        <button className="btn btn-sec" type="button" onClick={onCancelar}>Cancelar</button>
      </div>
    </form>
  )
}

/** RF_05: crear una carpeta propia de la empresa en un departamento. */
function NuevaCarpeta({ empresaId, onListo, onCancelar }: { empresaId: number; onListo(nombre: string): void; onCancelar(): void }) {
  const api = useApi()
  const usuario = useUsuario()
  const [depto, setDepto] = useState<Departamento>('PRP')
  const [nombre, setNombre] = useState('')
  const [error, setError] = useState<string | null>(null)
  async function enviar(e: FormEvent) {
    e.preventDefault()
    try {
      await api.crearCarpeta(usuario, { empresa_id: empresaId, departamento: depto, nombre })
      onListo(nombre.trim())
    } catch (err) {
      setError((err as Error).message)
    }
  }
  return (
    <form className="tarjeta formulario carga" onSubmit={enviar} noValidate aria-label="Nueva carpeta">
      <div className="campo">
        <label htmlFor="nc-depto">Departamento de la carpeta</label>
        <select id="nc-depto" value={depto} onChange={(e) => setDepto(e.target.value as Departamento)}>
          {Object.entries(NOMBRE_DEPTO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>
      <div className="campo">
        <label htmlFor="nc-nombre">Nombre de la carpeta</label>
        <input id="nc-nombre" value={nombre} onChange={(e) => setNombre(e.target.value)} />
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="acciones">
        <button className="btn" type="submit">Crear carpeta</button>
        <button className="btn btn-sec" type="button" onClick={onCancelar}>Cancelar</button>
      </div>
    </form>
  )
}

type Panel = null | 'escaneo' | 'masiva' | 'carpeta'

/** RF_05 (estructura por empresa y departamento, carpetas y búsqueda), RF_06 (carga) y RF_07 (estado y vencimiento). */
export function Documentos() {
  const api = useApi()
  const usuario = useUsuario()
  const [empresaSel, setEmpresaSel] = useState<number | ''>(usuario.empresa_id ?? '')
  const cargar = useCallback(
    () => Promise.all([
      api.listarDocumentos(usuario), api.listarCarpetas(empresaSel === '' ? undefined : empresaSel),
      api.listarEmpresas(usuario),
      // B-41: la nómina solo se usa al cargar; el trabajador no tiene acceso a ella y su pantalla quedaba vacía.
      puedeCargarDocumentos(usuario.rol) ? api.listarTrabajadores(usuario) : Promise.resolve([]),
      puedeCargarDocumentos(usuario.rol) ? api.listarServicios(usuario) : Promise.resolve([]),
      puedeCargarDocumentos(usuario.rol) ? api.listarRequisitos() : Promise.resolve([]),
      usuario.rol === 'TRABAJADOR' ? api.requisitosTrabajadores() : Promise.resolve([]),
    ]),
    [api, usuario, empresaSel],
  )
  const { datos, error, cargando, recargar } = useCarga(cargar, String(empresaSel))
  const [texto, setTexto] = useState('')
  const [depto, setDepto] = useState<Departamento | ''>('')
  const [tipo, setTipo] = useState('')
  const [estado, setEstado] = useState<EstadoRequerido | ''>('')
  const [desde, setDesde] = useState('')
  const [hasta, setHasta] = useState('')
  const [faena, setFaena] = useState<number | ''>('')
  const [trabajador, setTrabajador] = useState<number | typeof POR_ASIGNAR | ''>('')
  const [panel, setPanel] = useState<Panel>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [resumen, setResumen] = useState<ResumenCarga | null>(null)

  const docsEmpresa = useMemo(() => (datos?.[0] ?? []).filter((d) => empresaSel === '' || d.empresa_id === empresaSel), [datos, empresaSel])
  const hayFiltro = !!(texto.trim() || tipo || estado || desde || hasta || faena || trabajador)
  const opciones = useMemo(() => opcionesFiltro(docsEmpresa), [docsEmpresa])
  const grupos = useMemo(() => {
    const filtrados = filtrarDocumentos(docsEmpresa, texto, depto, { tipo, desde, hasta, servicio: faena, trabajador })
      .filter((d) => !estado || estadoDocumento(d) === estado)
    // Sin filtros de contenido se muestra la estructura completa, incluidas las carpetas vacías.
    const carpetas = !hayFiltro && empresaSel !== '' ? (datos?.[1] ?? []).filter((c) => !depto || c.departamento === depto) : []
    return agruparDocumentos(filtrados, carpetas)
  }, [docsEmpresa, datos, texto, depto, tipo, estado, desde, hasta, faena, trabajador, hayFiltro, empresaSel])

  const carpetas = datos?.[1] ?? []
  const gestiona = puedeGestionarCarpetas(usuario.rol) && empresaSel !== ''
  const editableCarpeta = (c: Carpeta) => gestiona && (c.empresa_id != null || usuario.rol === 'SUPER_ADMIN')
  const buscarCarpeta = (dep: Departamento, nombre: string) =>
    carpetas.find((c) => c.departamento === dep && c.nombre === nombre && c.empresa_id != null) ?? carpetas.find((c) => c.departamento === dep && c.nombre === nombre)

  function abrir(p: Panel) {
    setPanel(p)
    setAviso(null)
    setResumen(null)
  }

  async function renombrar(c: Carpeta) {
    const nombre = window.prompt('Nuevo nombre de la carpeta', c.nombre)
    if (!nombre || nombre.trim() === c.nombre || empresaSel === '') return
    try {
      await api.renombrarCarpeta(usuario, c.id, nombre, empresaSel)
      setAviso(`Carpeta renombrada a ${nombre.trim()}`)
      recargar()
    } catch (e) {
      setAviso((e as Error).message)
    }
  }

  async function eliminar(c: Carpeta) {
    if (empresaSel === '' || !window.confirm(`¿Eliminar la carpeta ${c.nombre}?`)) return
    try {
      await api.eliminarCarpeta(usuario, c.id, empresaSel)
      setAviso(`Carpeta ${c.nombre} eliminada`)
      recargar()
    } catch (e) {
      setAviso((e as Error).message)
    }
  }

  const empresas = datos?.[2] ?? []
  const puedeCargar = puedeCargarDocumentos(usuario.rol) && empresaSel !== ''
  const deEmpresa = (id: number) => ({ nomina: (datos?.[3] ?? []).filter((t) => t.empresa_id === id), faenas: (datos?.[4] ?? []).filter((s) => s.empresa_id === id),
    tipos: (datos?.[5] ?? []).filter((r) => r.empresa_id === id).map((r) => r.tipo_documento) })

  return (
    <section>
      <div className="cabecera">
        <h1>Documentos</h1>
        {!panel && (
          <div className="acciones">
            {puedeCargar && <button className="btn" onClick={() => abrir('masiva')}>⇪ Carga masiva</button>}
            {puedeCargar && <button className="btn btn-sec" onClick={() => abrir('escaneo')}>📄 Subir documento escaneado</button>}
            {gestiona && <button className="btn btn-sec" onClick={() => abrir('carpeta')}>+ Nueva carpeta</button>}
          </div>
        )}
      </div>

      {usuario.empresa_id === null && (
        <div className="filtros">
          <select value={empresaSel} onChange={(e) => { setEmpresaSel(e.target.value ? Number(e.target.value) : ''); setPanel(null); setFaena(''); setTrabajador('') }} aria-label="Empresa">
            <option value="">Todas las empresas</option>
            {empresas.map((e) => <option key={e.id} value={e.id}>{e.nombre}</option>)}
          </select>
          {empresaSel === '' && <small className="ayuda">Elige una empresa para ver su estructura de carpetas y cargar documentos.</small>}
        </div>
      )}

      {aviso && <p className="aviso aviso-ok" role="status">{aviso}</p>}
      {resumen && (
        <div className="tarjeta resumen-carga" role="status" aria-label="Resumen de la carga">
          <strong>{resumen.guardados.length} de {resumen.recibidos} archivo(s) guardado(s)</strong>
          {resumen.rechazados.length > 0 && (
            <ul>{resumen.rechazados.map((r) => <li key={r.archivo}><b>{r.archivo}</b>: {r.motivo}</li>)}</ul>
          )}
        </div>
      )}
      {panel === 'escaneo' && datos && empresaSel !== '' && (
        <CargaEscaneo carpetas={carpetas} {...deEmpresa(empresaSel)} empresaId={empresaSel} onCancelar={() => setPanel(null)}
          onListo={() => { setPanel(null); setAviso('Documento guardado en la carpeta'); recargar() }} />
      )}
      {panel === 'masiva' && empresaSel !== '' && (
        <CargaMasiva carpetas={carpetas} {...deEmpresa(empresaSel)} empresaId={empresaSel} onCancelar={() => setPanel(null)}
          onListo={(r) => { setPanel(null); setResumen(r); recargar() }} />
      )}
      {panel === 'carpeta' && empresaSel !== '' && (
        <NuevaCarpeta empresaId={empresaSel} onCancelar={() => setPanel(null)}
          onListo={(n) => { setPanel(null); setAviso(`Carpeta ${n} creada`); recargar() }} />
      )}

      <div className="filtros">
        <input className="buscador" placeholder="Buscar documento, trabajador o carpeta" value={texto} onChange={(e) => setTexto(e.target.value)} aria-label="Buscar documento" />
        <select value={depto} onChange={(e) => setDepto(e.target.value as Departamento | '')} aria-label="Departamento">
          <option value="">Todos los departamentos</option>
          {Object.entries(NOMBRE_DEPTO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select value={tipo} onChange={(e) => setTipo(e.target.value)} aria-label="Tipo de documento">
          <option value="">Todos los tipos</option>
          {tiposDocumento(docsEmpresa).map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        <select value={estado} onChange={(e) => setEstado(e.target.value as EstadoRequerido | '')} aria-label="Estado">
          <option value="">Todos los estados</option>
          {Object.entries(ETIQUETA_ESTADO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        {usuario.rol !== 'TRABAJADOR' && (
          <>
            <select value={faena} onChange={(e) => setFaena(e.target.value ? Number(e.target.value) : '')} aria-label="Faena">
              <option value="">Todas las faenas</option>
              {opciones.faenas.map((f) => <option key={f.id} value={f.id}>{f.nombre}</option>)}
            </select>
            <select value={trabajador} aria-label="Trabajador"
              onChange={(e) => setTrabajador(e.target.value === POR_ASIGNAR ? POR_ASIGNAR : e.target.value ? Number(e.target.value) : '')}>
              <option value="">Todos los trabajadores</option>
              {opciones.porAsignar && <option value={POR_ASIGNAR}>Por asignar</option>}
              {opciones.trabajadores.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
            </select>
          </>
        )}
        <label className="filtro-fecha">Cargado desde<input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} /></label>
        <label className="filtro-fecha">Cargado hasta<input type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} /></label>
      </div>

      {cargando && <p>Cargando…</p>}
      {error && <p className="error">{error}</p>}
      {(datos?.[6] ?? []).map((t) => (
        <div key={t.id} className="tarjeta depto">
          <h2>Documentos que debes tener al día ({t.al_dia} de {t.total})</h2>
          <ExigidosTrabajador ficha={t} />
        </div>
      ))}
      {datos && grupos.size === 0 && <p>No se encontraron documentos.</p>}

      {[...grupos].map(([dep, carpetasDep]) => (
        <div key={dep} className="tarjeta depto">
          <h2>{NOMBRE_DEPTO[dep]}</h2>
          {[...carpetasDep].map(([carpeta, docs]) => {
            const c = buscarCarpeta(dep, carpeta)
            return (
              <details key={carpeta} open>
                <summary>
                  📁 {carpeta} <small>({docs.length})</small>
                  {c && editableCarpeta(c) && (
                    <span className="acciones-carpeta">
                      <button type="button" className="btn-texto" onClick={() => renombrar(c)} aria-label={`Renombrar carpeta ${carpeta}`}>Renombrar</button>
                      <button type="button" className="btn-texto" onClick={() => eliminar(c)} aria-label={`Eliminar carpeta ${carpeta}`}>Eliminar</button>
                    </span>
                  )}
                </summary>
                {docs.length === 0 ? <p className="vacia">Carpeta vacía</p> : (
                  <ul className="lista-docs">
                    {docs.map((d) => (
                      <li key={d.id}>
                        <div className="doc-fila">
                          <span>
                            <strong>{d.nombre}</strong>
                            <small>
                              {d.tipo ? `${d.tipo} · ` : ''}{resumenTrabajadores(d)}
                              {d.fecha_vencimiento ? ` · vence ${d.fecha_vencimiento}` : ''}
                              {d.origen === 'ESCANEO' && ' · escaneado'}
                              {d.fecha_carga ? ` · cargado ${d.fecha_carga}` : ''}
                              {d.tamano_bytes ? ` · ${formatearTamano(d.tamano_bytes)}` : ''}
                              {d.servicio ? ` · ${d.servicio}` : ''}
                            </small>
                          </span>
                          <span className="doc-estados">
                            {d.archivos?.[0]?.startsWith('data:') && (
                              <a className="btn-texto" href={d.archivos[0]} download={d.nombre_original ?? d.nombre} aria-label={`Descargar ${d.nombre}`}>⇩ Descargar</a>
                            )}
                            {d.archivos?.[0]?.startsWith('/api/') && (
                              <button type="button" className="btn-texto" aria-label={`Descargar ${d.nombre}`}
                                onClick={() => api.descargarArchivo(d.archivos![0], d.nombre_original ?? d.nombre).catch((e) => setAviso((e as Error).message))}>
                                ⇩ Descargar
                              </button>
                            )}
                            {(d.observaciones?.length ?? 0) > 0 && <span className="badge badge-obs">Observado</span>}
                            <EstadoBadge estado={estadoDocumento(d)} />
                          </span>
                        </div>
                        <Observaciones doc={d} onCambio={recargar} />
                        {d.tipo === 'Escaneo' && puedeGestionarCarpetas(usuario.rol) && <IndicarTipo doc={d} tipos={deEmpresa(d.empresa_id).tipos} onCambio={recargar} />}
                        {d.por_asignar && puedeGestionarCarpetas(usuario.rol) && <PorAsignar doc={d} {...deEmpresa(d.empresa_id)} onCambio={recargar} />}
                      </li>
                    ))}
                  </ul>
                )}
              </details>
            )
          })}
        </div>
      ))}
    </section>
  )
}
