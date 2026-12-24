import { useCallback, useState, type FormEvent } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { ApiError } from '../api/types'
import { useApi } from '../api/ApiContext'
import { useAuth, useUsuario } from '../auth/AuthContext'
import { FormularioFormato } from '../components/FormularioFormato'
import { useCarga } from '../hooks/useCarga'
import type { Campo, Capacitacion, DatosAutomaticos, Formato, Registro, RegistroDetalle, Servicio, Trabajador, ValorCampo } from '../types'
import { marcarPendiente, puedeSalir, useAvisoAlSalir } from '../utils/avisoSalida'
import { conCapacitacion, pideCapacitacion } from '../utils/capacitacion'
import { versionActual } from '../utils/constructor'
import { horaActual, hoyIso } from '../utils/formatos'
import { resultadoChecklist, validarRegistro, valoresIniciales, valoresParaCorregir, type Errores, type Valores } from '../utils/validacion'
import { actualizarCopia, leerCopia } from '../utils/copiaLocal'
import { encolar, esErrorDeRed, esSesionVencida, nuevoIdCliente } from '../utils/colaSinConexion'

function dispositivo(): string {
  const ua = navigator.userAgent
  const movil = /Android|iPhone|iPad/i.test(ua)
  return `${movil ? 'Móvil' : 'Computador'} · ${navigator.language}`
}

/** GPS opcional: si el navegador no lo permite, el registro se guarda igual sin coordenadas. */
function obtenerGps(): Promise<string | null> {
  return new Promise((resolve) => {
    try {
      if (!navigator.geolocation) return resolve(null)
      const t = setTimeout(() => resolve(null), 4000)
      navigator.geolocation.getCurrentPosition(
        (p) => { clearTimeout(t); resolve(`${p.coords.latitude.toFixed(5)}, ${p.coords.longitude.toFixed(5)}`) },
        () => { clearTimeout(t); resolve(null) },
        { timeout: 3500 },
      )
    } catch {
      resolve(null)
    }
  })
}

/** Al repetir una prueba reprobada, el asistente y el tipo ya vienen puestos. En una negativa, el trabajador es quien ingresó. */
function iniciales(campos: Campo[], nomina: Trabajador[], trabajadorId: number | null): Valores {
  const v = valoresIniciales(campos, nomina)
  if (!trabajadorId) return v
  for (const c of campos) {
    if (c.tipo === 'trabajador') v[c.id] = String(trabajadorId)
    if (c.tipo === 'tabla' && pideCapacitacion([c])) v[c.id] = [Object.fromEntries((c.columnas ?? []).map((x) => [x.id, x.tipo === 'trabajador' ? String(trabajadorId) : null]))]
    if (c.tipo === 'lista' && c.opciones?.includes('Reinducción')) v[c.id] = 'Reinducción'
  }
  return v
}

function Llenado({ formato, nomina, servicio, original, capacitacion, trabajadorId, tareaId, volver }: {
  formato: Formato; nomina: Trabajador[]; servicio?: Servicio; original?: RegistroDetalle | null
  capacitacion?: Capacitacion; trabajadorId: number | null; volver: string
  /** Tarea del calendario desde la que se abrió. */
  tareaId: number | null
}) {
  const [sinConexion, setSinConexion] = useState(false)
  // RF_16: un identificador por registro; si se reintenta o se sincroniza después, el servidor no lo duplica.
  const [idCliente] = useState(nuevoIdCliente)
  const api = useApi()
  const usuario = useUsuario()
  const { sinConexion: sesionSinConexion } = useAuth()
  const actual = versionActual(formato)!
  const version = { ...actual, campos: conCapacitacion(actual.campos, capacitacion) }
  const [valores, setValores] = useState<Valores>(() => (original ? valoresParaCorregir(version.campos, original.valores) : iniciales(version.campos, nomina, trabajadorId)))
  const [errores, setErrores] = useState<Errores>({})
  const [enviando, setEnviando] = useState(false)
  const [errorApi, setErrorApi] = useState<string | null>(null)
  const [guardado, setGuardado] = useState<Registro | null>(null)

  function cambiar(id: string, valor: ValorCampo) {
    marcarPendiente(true)
    const nuevos = { ...valores, [id]: valor }
    setValores((v) => ({ ...v, [id]: valor }))
    if (!Object.keys(errores).length) return
    // Se quitan los avisos ya resueltos de este campo (también los de sus filas); los demás siguen a la vista.
    const vigentes = validarRegistro(version.campos, nuevos)
    setErrores(Object.fromEntries(Object.entries(errores)
      .map(([k, m]) => [k, k === id || k.startsWith(`${id}.`) || k.startsWith(`${id}__`) ? vigentes[k] : m])
      .filter(([, m]) => m)))
  }

  async function enviar(e: FormEvent) {
    e.preventDefault()
    const encontrados = validarRegistro(version.campos, valores)
    setErrores(encontrados)
    if (Object.keys(encontrados).length) {
      setErrorApi(`Revisa ${Object.keys(encontrados).length} campo(s) marcados en rojo.`)
      return
    }
    setErrorApi(null)
    setEnviando(true)
    try {
      const ahora = new Date()
      const automaticos: DatosAutomaticos = {
        fecha: hoyIso(ahora), hora: horaActual(ahora), usuario: usuario.nombre,
        dispositivo: dispositivo(), version_formato: version.version, gps: await obtenerGps(), momento: ahora.toISOString(),
      }
      const datos = {
        formato_id: formato.id, codigo: formato.codigo, version: version.version, empresa_id: usuario.empresa_id ?? 0,
        // H-03: la faena elegida (o la asignada); sin faena el servidor usa la única asignada.
        servicio_id: servicio?.id ?? 0, usuario_id: usuario.id, valores, automaticos, id_cliente: idCliente,
        ...(original ? { corrige: original.id } : {}),
        ...(capacitacion ? { capacitacion_id: capacitacion.id } : {}),
        ...(tareaId ? { tarea_id: tareaId } : {}),
      }
      if (sesionSinConexion || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
        await encolar(datos, usuario)
        marcarPendiente(false)
        setSinConexion(true)
        return
      }
      try {
        setGuardado(await api.crearRegistro(datos))
        marcarPendiente(false)
        // La copia sin señal pasa a mostrar esta tarea como realizada.
        actualizarCopia(api, usuario, true).catch(() => undefined)
      } catch (err) {
        // Sesión vencida mientras llenaba: el registro queda en el dispositivo y se envía al volver a ingresar.
        if (!esErrorDeRed(err) && !esSesionVencida(err)) throw err
        await encolar(datos, usuario)
        marcarPendiente(false)
        setSinConexion(true)
      }
    } catch (err) {
      // B-10: el servidor indica qué campo falló; se muestra junto a él.
      const delServidor = err instanceof ApiError ? err.datos?.errores as Errores | undefined : undefined
      if (delServidor && Object.keys(delServidor).length) {
        setErrores(delServidor)
        setErrorApi(`Revisa ${Object.keys(delServidor).length} campo(s) marcados en rojo.`)
      } else setErrorApi((err as Error).message)
    } finally {
      setEnviando(false)
    }
  }

  if (sinConexion) {
    return (
      <div className="tarjeta exito" role="status">
        <h2>Guardado sin conexión</h2>
        <p>{formato.codigo} quedó guardado en este dispositivo con la fecha y hora de hoy. Se enviará solo cuando vuelva la señal.</p>
        <p className="ayuda">Puedes ver los <Link to="/pendientes">registros sin enviar</Link> también desde el indicador del menú.</p>
        <Link to={volver} className="btn">{volver === '/registros' ? 'Volver a mis registros' : 'Volver a mis tareas'}</Link>
      </div>
    )
  }

  if (guardado) {
    const sna = version.campos.find((c) => c.tipo === 'sna' && c.criticos?.length)
    const resultado = sna ? resultadoChecklist(sna, guardado.valores[sna.id]) : null
    return (
      <div className="tarjeta exito" role="status">
        <div className="check-animado" aria-hidden><svg viewBox="0 0 52 52"><circle cx="26" cy="26" r="24" /><path d="m15 27 7 7 15-15" /></svg></div>
        <h2>Registro enviado</h2>
        <p>{formato.codigo} v{guardado.version} quedó guardado en la carpeta y pasa a revisión de: {formato.valida || 'el validador'}.</p>
        {resultado && <p className={`resultado resultado-${resultado.toLowerCase()}`}>Resultado del check-list: {resultado.replace('_', ' ')}</p>}
        {Object.entries(guardado.resultado ?? {}).map(([id, r]) => (
          <p key={id} className={`resultado ${r.aprobado ? 'resultado-apto' : 'resultado-no_apto'}`}>
            {r.trabajador_id ? nomina.find((t) => t.id === r.trabajador_id)?.nombre ?? 'Trabajador' : 'Prueba'}: {r.puntaje} % ({r.correctas} de {r.total}) · {r.aprobado ? 'Aprobada' : 'Reprobada: queda reinducción pendiente'}
          </p>
        ))}
        <dl className="automaticos">
          <dt>Fecha</dt><dd>{guardado.automaticos.fecha} {guardado.automaticos.hora}</dd>
          <dt>Registrado por</dt><dd>{guardado.automaticos.usuario}</dd>
          <dt>Dispositivo</dt><dd>{guardado.automaticos.dispositivo}</dd>
          <dt>GPS</dt><dd>{guardado.automaticos.gps ?? 'No disponible'}</dd>
        </dl>
        <Link to={volver} className="btn">{volver === '/registros' ? 'Volver a mis registros' : 'Volver a mis tareas'}</Link>
      </div>
    )
  }

  return (
    <form onSubmit={enviar} noValidate className="llenado">
      <header className="encabezado-formato">
        <div>
          <span className="eyebrow">{formato.codigo} · Versión {version.version}</span>
          <h1>{formato.nombre}</h1>
        </div>
        <dl>
          <dt>Servicio</dt><dd>{servicio?.nombre ?? '—'}</dd>
          <dt>Mandante</dt><dd>{servicio?.mandante ?? '—'}</dd>
          <dt>Registra</dt><dd>{usuario.nombre}</dd>
          <dt>Fecha</dt><dd>{hoyIso()} · automática</dd>
        </dl>
      </header>
      {capacitacion && (
        <div className="tarjeta">
          <h2>{capacitacion.tema}</h2>
          <p>{capacitacion.contenido}</p>
        </div>
      )}
      {original && (
        <p className="aviso aviso-error">
          Corrección del registro N.º {original.id}. Motivo del rechazo: {original.motivo}. Las firmas se piden otra vez.
        </p>
      )}
      <FormularioFormato campos={version.campos} valores={valores} errores={errores} nomina={nomina} onCambio={cambiar} />
      {errorApi && <p className="error sacudir" role="alert" key={errorApi}>{errorApi}</p>}
      <div className="barra-envio">
        <Link to={volver} className="btn btn-sec">Cancelar</Link>
        <button className="btn" type="submit" disabled={enviando}>
          {enviando ? <><span className="spinner" aria-hidden /> Enviando…</> : 'Enviar registro'}
        </button>
      </div>
    </form>
  )
}

/** Pantalla de llenado de cualquier formato publicado (pauta, etapa 3). */
export function LlenarFormato({ codigo }: { codigo?: string }) {
  const { id } = useParams()
  const [parametros] = useSearchParams()
  const corrige = Number(parametros.get('corrige')) || null
  const api = useApi()
  const usuario = useUsuario()
  // El trabajador solo registra su propia negativa: recibe su ficha, no la nómina.
  const esTrabajador = usuario.rol === 'TRABAJADOR'
  const volver = esTrabajador ? '/registros' : '/tareas'
  const { sinConexion } = useAuth()
  const cargar = useCallback(async () => {
    try {
      const datos = await Promise.all([api.listarFormatos(), esTrabajador ? api.requisitosTrabajadores() : api.listarTrabajadores(usuario), api.listarServicios(usuario),
      corrige ? api.obtenerRegistro(corrige) : null, esTrabajador ? Promise.resolve([]) : api.listarCapacitaciones()])
      return [...datos, false] as const
    } catch (e) {
      // RF_16 (B-24): sin señal se llena con la copia del dispositivo. Corregir un rechazado requiere el original.
      const copia = !corrige && (sinConexion || esErrorDeRed(e)) ? await leerCopia(usuario) : null
      if (!copia) throw e
      return [copia.formatos, copia.trabajadores, copia.servicios, null, [], true] as const
    }
  }, [api, usuario, corrige, esTrabajador, sinConexion])
  const { datos, error, cargando } = useCarga(cargar)
  // Al abrir una tarea del calendario, la faena ya viene elegida.
  const [elegida, setElegida] = useState<number | null>(Number(parametros.get('servicio')) || null)
  const [capacitacionId, setCapacitacionId] = useState<number | null>(Number(parametros.get('capacitacion')) || null)
  // F-04: otra faena u otra capacitación abre un formulario nuevo. Si ya hay algo escrito, se pregunta antes.
  useAvisoAlSalir()
  function cambiarDe(que: string, aplicar: () => void) {
    if (puedeSalir(`Si cambias ${que}, se borrará lo que llevas escrito, incluidas las firmas. ¿Quieres cambiarla?`)) aplicar()
  }
  if (cargando) return <p className="cargando">Cargando…</p>
  // Si falla una recarga (por ejemplo, al recuperar la señal), no se pierde lo que se está llenando.
  if (error && !datos) return <p className="error">{error}</p>
  const [formatos, fichas, servicios, original, capacitaciones, sinSenal] = datos!
  // RF_13: quien está de baja no se elige; en una corrección se conserva, porque ya estaba en el registro.
  const nominaTotal: Trabajador[] = original ? fichas : fichas.filter((t) => t.activo !== false)
  const formato = formatos.find((f) => (codigo ? f.codigo === codigo : f.id === Number(id)))
  if (!formato && sinSenal) {
    return <section><h1>Formato no disponible sin señal</h1><p>Sin conexión solo se pueden llenar la charla diaria y la asistencia.</p><Link to={volver}>Volver</Link></section>
  }
  if (!formato || formato.estado !== 'PUBLICADO' || !versionActual(formato)) {
    return <section><h1>Formato no disponible</h1><p>Este formato no está publicado.</p><Link to={volver}>Volver</Link></section>
  }
  if (usuario.rol === 'SUPERVISOR' && servicios.length === 0) {
    return <section><h1>{formato.nombre}</h1><p>No tienes faenas asignadas. Pide al administrador que te asigne una para poder registrar.</p><Link to="/tareas">Volver</Link></section>
  }
  if (esTrabajador && nominaTotal.length === 0) {
    return <section><h1>{formato.nombre}</h1><p>No encontramos tu ficha en la nómina. Pide al administrador que la revise para poder registrar.</p><Link to={volver}>Volver</Link></section>
  }
  const pide = pideCapacitacion(versionActual(formato)!.campos)
  const elegibles = capacitaciones.filter((c) => c.activa)
  const capacitacion = !pide ? undefined
    : original ? capacitaciones.find((c) => c.id === original.capacitacion_id) : elegibles.find((c) => c.id === capacitacionId)
  if (pide && !elegibles.length && !capacitacion) {
    return <section><h1>{formato.nombre}</h1><p>Todavía no hay capacitaciones. Las crea el prevencionista, con su contenido y su prueba.</p><Link to="/capacitaciones">Ir a capacitaciones</Link></section>
  }
  if (original && (original.estado !== 'RECHAZADO' || original.correccion || original.formato_id !== formato.id)) {
    return <section><h1>{formato.nombre}</h1><p>Este registro no se puede corregir: ya fue corregido o no está rechazado.</p><Link to="/registros">Volver</Link></section>
  }
  // H-03: la faena es la asignada; si hay varias (o ninguna asignada), se elige antes de llenar.
  // F-03: el servidor ya envía solo las faenas permitidas. Las de la sesión pueden estar desactualizadas.
  const asignada = servicios.some((s) => s.id === usuario.servicio_id) ? usuario.servicio_id : null
  const servicioId = original?.servicio_id || (elegida ?? asignada ?? (servicios.length === 1 ? servicios[0].id : null))
  const servicio = servicios.find((s) => s.id === servicioId)
  const nomina = servicio ? nominaTotal.filter((t) => t.servicio_id === servicio.id) : nominaTotal
  return (
    <>
      {servicios.length > 1 && !original?.servicio_id && (
        <div className="campo selector-faena">
          <label htmlFor="faena">Faena</label>
          <select id="faena" value={servicioId ?? ''} onChange={(e) => cambiarDe('la faena', () => setElegida(Number(e.target.value) || null))}>
            <option value="">Selecciona la faena…</option>
            {servicios.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}
          </select>
        </div>
      )}
      {pide && !original && (
        <div className="campo selector-faena">
          <label htmlFor="capacitacion">Capacitación</label>
          <select id="capacitacion" value={capacitacion?.id ?? ''} onChange={(e) => cambiarDe('la capacitación', () => setCapacitacionId(Number(e.target.value) || null))}>
            <option value="">Selecciona la capacitación…</option>
            {elegibles.map((c) => <option key={c.id} value={c.id}>{c.tema}</option>)}
          </select>
        </div>
      )}
      {(!pide || capacitacion) && (
        <Llenado key={`${servicioId ?? 0}-${capacitacion?.id ?? 0}`} formato={formato} nomina={nomina} servicio={servicio} original={original}
          capacitacion={capacitacion} volver={volver}
          tareaId={servicioId === Number(parametros.get('servicio')) ? Number(parametros.get('tarea')) || null : null}
          trabajadorId={esTrabajador ? nominaTotal[0].id : Number(parametros.get('trabajador')) || null} />
      )}
    </>
  )
}
