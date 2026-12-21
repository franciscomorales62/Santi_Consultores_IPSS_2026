// RF_16 / RNF_10: cola de registros sin conexión.
// Si no hay señal, el registro se guarda en el dispositivo (IndexedDB; en su defecto localStorage) con un
// identificador único (id_cliente). Al volver la conexión se reenvía; el servidor no duplica un id_cliente.
import type { ApiService } from '../api/types'
import type { RegistroInput } from '../types'

export type EstadoPendiente = 'PENDIENTE' | 'SINCRONIZANDO' | 'ERROR'
export interface Pendiente {
  id_cliente: string
  datos: RegistroInput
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

function leerLs(): Pendiente[] {
  try {
    return JSON.parse(localStorage.getItem(CLAVE_LS) ?? '[]') as Pendiente[]
  } catch {
    return []
  }
}
function escribirLs(lista: Pendiente[]) {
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

export async function listarPendientes(): Promise<Pendiente[]> {
  const desdeBd = await transaccion('readonly', (s) => s.getAll() as IDBRequest<Pendiente[]>)
  return desdeBd ?? leerLs()
}

export async function guardarPendiente(p: Pendiente): Promise<void> {
  const ok = await transaccion('readwrite', (s) => s.put(p))
  if (ok === null) escribirLs([...leerLs().filter((x) => x.id_cliente !== p.id_cliente), p])
  avisar()
}

export async function quitarPendiente(idCliente: string): Promise<void> {
  const ok = await transaccion('readwrite', (s) => s.delete(idCliente))
  if (ok === null) escribirLs(leerLs().filter((x) => x.id_cliente !== idCliente))
  avisar()
}

/** Encola un registro que no se pudo enviar por falta de conexión. */
export async function encolar(datos: RegistroInput): Promise<Pendiente> {
  const p: Pendiente = { id_cliente: datos.id_cliente ?? nuevoIdCliente(), datos, estado: 'PENDIENTE', guardado: new Date().toISOString() }
  p.datos = { ...datos, id_cliente: p.id_cliente }
  await guardarPendiente(p)
  return p
}

let sincronizando = false

/** Reenvía la cola. Devuelve cuántos registros quedaron sincronizados. */
export async function sincronizar(api: ApiService): Promise<number> {
  if (sincronizando) return 0
  sincronizando = true
  let enviados = 0
  try {
    for (const p of await listarPendientes()) {
      await guardarPendiente({ ...p, estado: 'SINCRONIZANDO' })
      try {
        // Se conserva la fecha y hora de creación en el dispositivo (automaticos.fecha).
        await api.crearRegistro(p.datos)
        await quitarPendiente(p.id_cliente)
        enviados++
      } catch (e) {
        if (esErrorDeRed(e)) {
          await guardarPendiente({ ...p, estado: 'PENDIENTE' })
          break
        }
        await guardarPendiente({ ...p, estado: 'ERROR', error: (e as Error).message })
      }
    }
  } finally {
    sincronizando = false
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
