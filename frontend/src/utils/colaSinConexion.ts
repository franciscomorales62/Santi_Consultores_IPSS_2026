// RF_16 / RNF_10: cola de registros sin conexión.
// Si no hay señal, el registro se guarda en el dispositivo (IndexedDB; en su defecto localStorage) con un
// identificador único (id_cliente), a nombre de su autor y cifrado con la clave de su cuenta (RNF_01). Al volver la conexión se reenvía; el servidor no duplica un id_cliente.
import { ApiError, type ApiService } from '../api/types'
import type { RegistroInput, Usuario } from '../types'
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

/** Cuenta que tiene la sesión abierta. */
export type Dueno = Pick<Usuario, 'id' | 'clave_local'>

/** Lo que queda en el dispositivo: el contenido va cifrado; el resto solo identifica al autor y el estado. */
interface Guardado extends DatosProtegidos {
  id_cliente: string
  usuario_id?: number
  empresa_id?: number
  estado: EstadoPendiente
  error?: string
  guardado: string
}

const BD = 'santiapp'
const ALMACEN = 'cola_registros'
const CLAVE_LS = 'santiapp.cola_registros'

export function nuevoIdCliente(): string {
  const c = globalThis.crypto
  if (c?.randomUUID) return c.randomUUID()
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

/** Un error de red (sin señal) no es un error del servidor: el fetch falla con TypeError. */
export function esErrorDeRed(e: unknown): boolean {
  return e instanceof TypeError || (typeof navigator !== 'undefined' && navigator.onLine === false)
}

/** La sesión venció: el registro sigue siendo válido y se envía cuando su autor vuelve a ingresar. */
export function esSesionVencida(e: unknown): boolean {
  return e instanceof ApiError && e.status === 401
}

function abrir(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') return resolve(null)
      const req = indexedDB.open(BD, 1)
      req.onupgradeneeded = () => req.result.createObjectStore(ALMACEN, { keyPath: 'id_cliente' })
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
}

function leerLs(): Guardado[] {
  try {
    return JSON.parse(localStorage.getItem(CLAVE_LS) ?? '[]') as Guardado[]
  } catch {
    return []
  }
}
function escribirLs(lista: Guardado[]) {
  try {
    localStorage.setItem(CLAVE_LS, JSON.stringify(lista))
  } catch {
    /* almacenamiento lleno o no disponible */
  }
}

async function transaccion<T>(modo: IDBTransactionMode, accion: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  const db = await abrir()
  if (!db) return null
  return new Promise((resolve) => {
    const req = accion(db.transaction(ALMACEN, modo).objectStore(ALMACEN))
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => resolve(null)
  })
}

async function leerTodos(): Promise<Guardado[]> {
  const desdeBd = await transaccion('readonly', (s) => s.getAll() as IDBRequest<Guardado[]>)
  return desdeBd ?? leerLs()
}

/** Los registros guardados por versiones anteriores ya traían el autor dentro de los datos. */
const duenoDe = (g: Guardado) => g.usuario_id ?? g.datos?.usuario_id
const propios = async (u: Dueno) => (await leerTodos()).filter((g) => duenoDe(g) === u.id)

export async function contarPendientes(u: Dueno): Promise<number> {
  return (await propios(u)).length
}

/** B-06: solo los registros de esta cuenta. Los de otras personas del dispositivo no se leen ni se envían. */
export async function listarPendientes(u: Dueno): Promise<Pendiente[]> {
  return Promise.all((await propios(u)).map(async (g) => {
    const base = { id_cliente: g.id_cliente, estado: g.estado, error: g.error, guardado: g.guardado }
    if (g.datos) return { ...base, datos: g.datos }
    try {
      return { ...base, datos: await descifrar(g, u.clave_local) }
    } catch {
      return { ...base, datos: null, estado: 'ERROR' as const, error: 'No se pudo leer el registro guardado en este dispositivo.' }
    }
  }))
}

async function guardarPendiente(p: Pendiente, u: Dueno): Promise<void> {
  if (!p.datos) return
  const g: Guardado = {
    id_cliente: p.id_cliente, usuario_id: u.id, empresa_id: p.datos.empresa_id, estado: p.estado, error: p.error, guardado: p.guardado,
    ...(await cifrar(p.datos, u.clave_local)),
  }
  const ok = await transaccion('readwrite', (s) => s.put(g))
  if (ok === null) escribirLs([...leerLs().filter((x) => x.id_cliente !== p.id_cliente), g])
  avisar()
}

export async function quitarPendiente(idCliente: string): Promise<void> {
  const ok = await transaccion('readwrite', (s) => s.delete(idCliente))
  if (ok === null) escribirLs(leerLs().filter((x) => x.id_cliente !== idCliente))
  avisar()
}

/** Encola un registro que no se pudo enviar por falta de conexión. */
export async function encolar(datos: RegistroInput, u: Dueno): Promise<Pendiente> {
  const id = datos.id_cliente ?? nuevoIdCliente()
  const p: Pendiente = { id_cliente: id, datos: { ...datos, id_cliente: id }, estado: 'PENDIENTE', guardado: new Date().toISOString() }
  await guardarPendiente(p, u)
  return p
}

let turno: Promise<unknown> = Promise.resolve()

/**
 * Reenvía los registros de la cuenta, de a una sincronización por vez. Devuelve cuántos quedaron sincronizados.
 * `vigente` permite detenerla si la sesión cambia a mitad de camino.
 */
export function sincronizar(api: ApiService, u: Dueno, vigente: () => boolean = () => true): Promise<number> {
  const resultado = turno.then(() => enviarCola(api, u, vigente))
  turno = resultado.catch(() => undefined)
  return resultado
}

async function enviarCola(api: ApiService, u: Dueno, vigente: () => boolean): Promise<number> {
  let enviados = 0
  for (const p of await listarPendientes(u)) {
    if (!vigente()) break
    if (!p.datos) continue
    await guardarPendiente({ ...p, estado: 'SINCRONIZANDO', error: undefined }, u)
    try {
      // Se conserva la fecha y hora de creación en el dispositivo (automaticos.fecha).
      await api.crearRegistro(p.datos)
      await quitarPendiente(p.id_cliente)
      enviados++
    } catch (e) {
      // Sin señal, con la sesión vencida o si entró otra persona: queda pendiente para su autor.
      if (esErrorDeRed(e) || esSesionVencida(e) || !vigente()) {
        await guardarPendiente({ ...p, estado: 'PENDIENTE', error: undefined }, u)
        break
      }
      await guardarPendiente({ ...p, estado: 'ERROR', error: (e as Error).message }, u)
    }
  }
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
