// RF_16 / RNF_10: cola de registros sin conexión.
// Si no hay señal, el registro se guarda en el dispositivo (IndexedDB; en su defecto localStorage) con un
// identificador único (id_cliente), a nombre de su autor y cifrado con la clave de su cuenta (RNF_01). Al volver la conexión se reenvía; el servidor no duplica un id_cliente.
import { ApiError, type ApiService } from '../api/types'
import type { RegistroInput, Usuario } from '../types'
import { crearAlmacen } from './almacenLocal'
import { cifrar, descifrar, type DatosProtegidos } from './cifradoLocal'

export type EstadoPendiente = 'PENDIENTE' | 'SINCRONIZANDO' | 'ERROR'
export interface Pendiente {
  id_cliente: string
  /** null si el registro guardado no se puede leer. */
  datos: RegistroInput | null
  estado: EstadoPendiente
  error?: string
  guardado: string
}

/** Lo que se muestra de un pendiente sin descifrarlo: ni respuestas ni nombres. */
export interface ResumenPendiente {
  id_cliente: string
  codigo: string
  formato_id: number
  servicio_id: number
  tarea_id?: number | null
  /** Cuándo se llenó, según el dispositivo. */
  fecha: string
  hora: string
  estado: EstadoPendiente
  error?: string
}

/** Cuenta que tiene la sesión abierta. */
export type Dueno = Pick<Usuario, 'id' | 'clave_local'>

/** Lo que queda en el dispositivo: el contenido va cifrado; el resto solo identifica al autor y el estado. */
interface Guardado extends DatosProtegidos {
  id_cliente: string
  usuario_id?: number
  empresa_id?: number
  resumen?: Pick<ResumenPendiente, 'codigo' | 'formato_id' | 'servicio_id' | 'tarea_id' | 'fecha' | 'hora'>
  estado: EstadoPendiente
  error?: string
  guardado: string
}

const almacen = crearAlmacen<Guardado>('santiapp', 'cola_registros', 'id_cliente')

export function nuevoIdCliente(): string {
  const c = globalThis.crypto
  if (c?.randomUUID) return c.randomUUID()
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

/** Sin señal, el fetch falla con TypeError. También cuenta un servidor que no responde detrás del proxy (502 a 504). */
export function esErrorDeRed(e: unknown): boolean {
  return e instanceof TypeError || (e instanceof ApiError && e.status >= 502 && e.status <= 504) || (typeof navigator !== 'undefined' && navigator.onLine === false)
}

/** La sesión venció: el registro sigue siendo válido y se envía cuando su autor vuelve a ingresar. */
export function esSesionVencida(e: unknown): boolean {
  return e instanceof ApiError && e.status === 401
}

/** Los registros guardados por versiones anteriores ya traían el autor dentro de los datos. */
const duenoDe = (g: Guardado) => g.usuario_id ?? g.datos?.usuario_id
/** En el orden en que se llenaron. */
const propios = async (u: Dueno) => (await almacen.todos()).filter((g) => duenoDe(g) === u.id).sort((a, b) => a.guardado.localeCompare(b.guardado))

export async function contarPendientes(u: Dueno): Promise<number> {
  return (await propios(u)).length
}

async function abrirPendiente(g: Guardado, u: Dueno): Promise<Pendiente> {
  const base = { id_cliente: g.id_cliente, estado: g.estado, error: g.error, guardado: g.guardado }
  try {
    return { ...base, datos: await descifrar(g, u.clave_local) }
  } catch {
    return { ...base, datos: null, estado: 'ERROR', error: 'No se pudo leer el registro guardado en este dispositivo.' }
  }
}

/** B-06: solo los registros de esta cuenta. Los de otras personas del dispositivo no se leen ni se envían. */
export async function listarPendientes(u: Dueno): Promise<Pendiente[]> {
  return Promise.all((await propios(u)).map((g) => abrirPendiente(g, u)))
}

/** B-25: para la lista de pendientes. */
export async function resumirPendientes(u: Dueno): Promise<ResumenPendiente[]> {
  return (await propios(u)).map((g) => {
    const d = g.datos
    const r = g.resumen ?? { codigo: d?.codigo ?? 'Registro', formato_id: d?.formato_id ?? 0, servicio_id: d?.servicio_id ?? 0, fecha: d?.automaticos.fecha ?? g.guardado.slice(0, 10), hora: d?.automaticos.hora ?? '' }
    return { ...r, id_cliente: g.id_cliente, estado: g.estado, error: g.error }
  })
}

async function marcar(g: Guardado, estado: EstadoPendiente, error?: string): Promise<void> {
  await almacen.poner({ ...g, estado, error })
  avisar()
}

export async function quitarPendiente(idCliente: string): Promise<void> {
  await almacen.quitar(idCliente)
  avisar()
}

/** Encola un registro que no se pudo enviar por falta de conexión. Si no queda guardado, falla con un mensaje (B-25). */
export async function encolar(datos: RegistroInput, u: Dueno): Promise<Pendiente> {
  const id = datos.id_cliente ?? nuevoIdCliente()
  const p = { id_cliente: id, datos: { ...datos, id_cliente: id }, estado: 'PENDIENTE' as const, guardado: new Date().toISOString() }
  const { fecha, hora } = datos.automaticos
  try {
    await almacen.poner({
      id_cliente: id, usuario_id: u.id, empresa_id: datos.empresa_id, estado: p.estado, guardado: p.guardado,
      resumen: { codigo: datos.codigo, formato_id: datos.formato_id, servicio_id: datos.servicio_id, tarea_id: datos.tarea_id, fecha, hora },
      ...(await cifrar(p.datos, u.clave_local)),
    })
  } catch {
    throw new Error('Sin señal, y no se pudo guardar el registro en este dispositivo: puede faltar espacio. No cierres esta pantalla: libera espacio o busca señal y vuelve a enviarlo.')
  }
  // Pide al navegador que no borre lo guardado cuando falte espacio.
  globalThis.navigator?.storage?.persist?.().catch(() => undefined)
  avisar()
  return p
}

let turno: Promise<unknown> = Promise.resolve()

/**
 * Reenvía los registros de la cuenta, de a una sincronización por vez. Devuelve cuántos quedaron sincronizados.
 * `vigente` permite detenerla si la sesión cambia a mitad de camino; `elegir`, enviar solo algunos.
 */
export function sincronizar(api: ApiService, u: Dueno, vigente: () => boolean = () => true, elegir: (g: { id_cliente: string; estado: EstadoPendiente }) => boolean = () => true): Promise<number> {
  const resultado = turno.then(() => enviarCola(api, u, vigente, elegir))
  turno = resultado.catch(() => undefined)
  return resultado
}

/** Registros que se envían al mismo tiempo. */
const A_LA_VEZ = 3

async function enviarCola(api: ApiService, u: Dueno, vigente: () => boolean, elegir: (g: Guardado) => boolean): Promise<number> {
  let enviados = 0
  let detener = false
  const cola = (await propios(u)).filter(elegir)
  async function enviarUno(g: Guardado): Promise<void> {
    const { datos, error } = await abrirPendiente(g, u)
    if (!datos) {
      await marcar(g, 'ERROR', error)
      return
    }
    await marcar(g, 'SINCRONIZANDO')
    try {
      // Se conserva la fecha y hora de creación en el dispositivo (automaticos).
      await api.crearRegistro(datos)
      await quitarPendiente(g.id_cliente)
      enviados++
    } catch (e) {
      // Sin señal, con la sesión vencida o si entró otra persona: queda pendiente para su autor.
      if (esErrorDeRed(e) || esSesionVencida(e) || !vigente()) {
        detener = true
        await marcar(g, 'PENDIENTE')
        return
      }
      await marcar(g, 'ERROR', (e as Error).message)
    }
  }
  // RNF_10: de a tres. Uno a uno tarda demasiado, y descifrarlos todos juntos agotaría la memoria del celular.
  const turnar = async () => {
    for (let g = cola.shift(); g && !detener && vigente(); g = cola.shift()) await enviarUno(g)
  }
  await Promise.all(Array.from({ length: A_LA_VEZ }, turnar))
  return enviados
}

type Oyente = () => void
const oyentes = new Set<Oyente>()
export function alCambiarCola(f: Oyente): () => void {
  oyentes.add(f)
  return () => oyentes.delete(f)
}
function avisar() {
  oyentes.forEach((f) => f())
}
