// RNF_01: los registros pendientes se guardan cifrados (AES-GCM) con una clave que el servidor entrega
// solo con la sesión iniciada: quien use después el mismo dispositivo no puede leerlos.
import type { RegistroInput } from '../types'

export interface DatosProtegidos {
  /** Sin cifrar: registros de versiones anteriores o navegadores sin WebCrypto (páginas sin HTTPS). */
  datos?: RegistroInput
  iv?: string
  cifrado?: string
}

function aBase64(bytes: Uint8Array): string {
  let texto = ''
  // Por partes: una foto supera la cantidad de argumentos que admite fromCharCode.
  for (let i = 0; i < bytes.length; i += 0x8000) texto += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(texto)
}

const desdeBase64 = (texto: string) => Uint8Array.from(atob(texto), (c) => c.charCodeAt(0))

async function claveAes(secreto: string): Promise<CryptoKey> {
  const material = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secreto))
  return crypto.subtle.importKey('raw', material, 'AES-GCM', false, ['encrypt', 'decrypt'])
}

export async function cifrar(datos: RegistroInput, secreto?: string): Promise<DatosProtegidos> {
  // Sin WebCrypto se guarda igual: perder el registro sería peor.
  if (!secreto || !globalThis.crypto?.subtle) return { datos }
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const cifrado = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await claveAes(secreto), new TextEncoder().encode(JSON.stringify(datos)))
  return { iv: aBase64(iv), cifrado: aBase64(new Uint8Array(cifrado)) }
}

export async function descifrar(g: DatosProtegidos, secreto?: string): Promise<RegistroInput> {
  if (g.datos) return g.datos
  if (!g.iv || !g.cifrado || !secreto) throw new Error('Registro ilegible')
  const plano = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: desdeBase64(g.iv) }, await claveAes(secreto), desdeBase64(g.cifrado))
  return JSON.parse(new TextDecoder().decode(plano)) as RegistroInput
}
