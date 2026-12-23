// RF_16: almacenamiento del dispositivo (IndexedDB; si el navegador no lo tiene, localStorage).
// Si no se puede guardar, se informa con un error: nunca se da por guardado algo que no quedó.
const abiertas = new Map<string, Promise<IDBDatabase | null>>()

function abrir(bd: string, almacen: string, clave: string): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null)
  let conexion = abiertas.get(bd)
  if (!conexion) {
    conexion = new Promise((resolve, reject) => {
      const req = indexedDB.open(bd, 1)
      req.onupgradeneeded = () => req.result.createObjectStore(almacen, { keyPath: clave })
      req.onsuccess = () => {
        req.result.onclose = () => abiertas.delete(bd)
        resolve(req.result)
      }
      req.onerror = () => reject(req.error ?? new Error('Almacenamiento no disponible'))
    })
    abiertas.set(bd, conexion)
    // Si falló al abrir, el próximo intento vuelve a probar.
    conexion.catch(() => abiertas.delete(bd))
  }
  return conexion
}

export interface Almacen<T> {
  todos(): Promise<T[]>
  leer(id: string): Promise<T | undefined>
  poner(valor: T): Promise<void>
  quitar(id: string): Promise<void>
}

export function crearAlmacen<T extends object>(bd: string, almacen: string, clave: keyof T & string): Almacen<T> {
  const claveLs = `santiapp.${almacen}`
  const leerLs = (): T[] => {
    try {
      return JSON.parse(localStorage.getItem(claveLs) ?? '[]') as T[]
    } catch {
      return []
    }
  }
  const sin = (id: unknown) => leerLs().filter((x) => x[clave] !== id)
  const escribirLs = (lista: T[]) => localStorage.setItem(claveLs, JSON.stringify(lista))

  async function pedir<R>(modo: IDBTransactionMode, accion: (s: IDBObjectStore) => IDBRequest<R>, alternativa: () => R): Promise<R> {
    const db = await abrir(bd, almacen, clave)
    if (!db) return alternativa()
    return new Promise((resolve, reject) => {
      const tx = db.transaction(almacen, modo)
      const req = accion(tx.objectStore(almacen))
      // Recién al completarse la transacción el dato está en el disco (la falta de espacio se detecta ahí).
      tx.oncomplete = () => resolve(req.result)
      tx.onabort = tx.onerror = () => reject(tx.error ?? req.error ?? new Error('No se pudo guardar'))
    })
  }
  return {
    todos: () => pedir('readonly', (s) => s.getAll() as IDBRequest<T[]>, leerLs),
    leer: (id) => pedir('readonly', (s) => s.get(id) as IDBRequest<T | undefined>, () => leerLs().find((x) => x[clave] === id)),
    poner: (valor) => pedir('readwrite', (s) => s.put(valor) as IDBRequest<unknown>, () => escribirLs([...sin(valor[clave]), valor])).then(() => undefined),
    quitar: (id) => pedir('readwrite', (s) => s.delete(id) as IDBRequest<unknown>, () => escribirLs(sin(id))).then(() => undefined),
  }
}
