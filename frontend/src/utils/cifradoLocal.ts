// RNF_01: los registros pendientes se guardan cifrados (AES-GCM) con una clave que el servidor entrega
// solo con la sesión iniciada: quien use después el mismo dispositivo no puede leerlos.
import type { RegistroInput } from '../types'

export interface DatosProtegidos<T = RegistroInput> {
  /** Sin cifrar: registros de versiones anteriores o navegadores sin WebCrypto (páginas sin HTTPS). */
  datos?: T
  iv?: string
  cifrado?: string
}

export function aBase64(bytes: Uint8Array): string {
  let texto = ''
  // Por partes: una foto supera la cantidad de argumentos que admite fromCharCode.
  for (let i = 0; i < bytes.length; i += 0x8000) texto += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(texto)
}

export const desdeBase64 = (texto: string) => Uint8Array.from(atob(texto), (c) => c.charCodeAt(0))

async function claveAes(secreto: string): Promise<CryptoKey> {
  const material = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secreto))
  return crypto.subtle.importKey('raw', material, 'AES-GCM', false, ['encrypt', 'decrypt'])
}

/** Clave a partir de la contraseña (PBKDF2): lenta a propósito, para que no se pueda adivinar probando. */
export async function claveDesdeContrasena(clave: string, sal: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(clave), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: sal, iterations: 600_000 }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}

export async function cifrarCon(datos: unknown, llave: CryptoKey): Promise<{ iv: string; cifrado: string }> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const cifrado = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, llave, new TextEncoder().encode(JSON.stringify(datos)))
  return { iv: aBase64(iv), cifrado: aBase64(new Uint8Array(cifrado)) }
}

export async function descifrarCon<T>(g: { iv: string; cifrado: string }, llave: CryptoKey): Promise<T> {
  const plano = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: desdeBase64(g.iv) }, llave, desdeBase64(g.cifrado))
  return JSON.parse(new TextDecoder().decode(plano)) as T
}

export async function cifrar<T = RegistroInput>(datos: T, secreto?: string): Promise<DatosProtegidos<T>> {
  // Sin WebCrypto se guarda igual: perder el registro sería peor.
  if (!secreto || !globalThis.crypto?.subtle) return { datos }
  return cifrarCon(datos, await claveAes(secreto))
}

export async function descifrar<T = RegistroInput>(g: DatosProtegidos<T>, secreto?: string): Promise<T> {
  if (g.datos) return g.datos
  if (!g.iv || !g.cifrado || !secreto) throw new Error('Registro ilegible')
  return descifrarCon<T>({ iv: g.iv, cifrado: g.cifrado }, await claveAes(secreto))
}
