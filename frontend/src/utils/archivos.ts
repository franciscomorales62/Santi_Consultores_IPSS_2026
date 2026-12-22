// Validación de archivos para la carga de documentos (RF_06).
// Límites de la EA1: 10 MB por archivo y 50 archivos por lote.
// El tipo se valida por extensión y por el contenido real (firma de los primeros bytes),
// para rechazar, por ejemplo, un .exe renombrado a .pdf.

export const MAX_ARCHIVO_BYTES = 10 * 1024 * 1024
export const MAX_ARCHIVOS_LOTE = 50

type Firma = 'PDF' | 'PNG' | 'JPG' | 'ZIP'

/** Extensiones permitidas y la firma que debe tener su contenido (DOCX y XLSX son ZIP). */
export const TIPOS_PERMITIDOS: Record<string, Firma> = {
  pdf: 'PDF', png: 'PNG', jpg: 'JPG', jpeg: 'JPG', docx: 'ZIP', xlsx: 'ZIP',
}

export function extension(nombre: string): string {
  const i = nombre.lastIndexOf('.')
  return i < 0 ? '' : nombre.slice(i + 1).toLowerCase()
}

/** Primeros bytes de un data URL en base64. */
export function primerosBytes(dataUrl: string, n = 8): number[] {
  const coma = dataUrl.indexOf(',')
  if (coma < 0) return []
  try {
    // Se decodifica un bloque múltiplo de 4 caracteres (base64 válido) que cubre los n bytes.
    const bin = atob(dataUrl.slice(coma + 1, coma + 1 + Math.ceil(n / 3) * 4))
    return Array.from(bin.slice(0, n), (c) => c.charCodeAt(0))
  } catch {
    return []
  }
}

export function firmaDe(bytes: number[]): Firma | null {
  const empieza = (...b: number[]) => b.every((x, i) => bytes[i] === x)
  if (empieza(0x25, 0x50, 0x44, 0x46)) return 'PDF' // %PDF
  if (empieza(0x89, 0x50, 0x4e, 0x47)) return 'PNG'
  if (empieza(0xff, 0xd8, 0xff)) return 'JPG'
  if (empieza(0x50, 0x4b, 0x03, 0x04)) return 'ZIP' // PK..
  return null
}

/** Devuelve el motivo de rechazo, o null si el archivo es válido. */
export function validarArchivo(a: { nombre: string; tamano: number; contenido: string }): string | null {
  const ext = extension(a.nombre)
  const esperado = TIPOS_PERMITIDOS[ext]
  if (!esperado) return `Tipo no permitido (.${ext || 'sin extensión'}). Se aceptan PDF, JPG, PNG, DOCX y XLSX`
  if (a.tamano === 0) return 'El archivo está vacío'
  if (a.tamano > MAX_ARCHIVO_BYTES) return 'Supera el máximo de 10 MB'
  if (firmaDe(primerosBytes(a.contenido)) !== esperado) return `El contenido no corresponde a un archivo .${ext}`
  return null
}

export function leerComoDataUrl(archivo: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const lector = new FileReader()
    lector.onload = () => resolve(String(lector.result))
    lector.onerror = () => reject(new Error(`No se pudo leer ${archivo.name}`))
    lector.readAsDataURL(archivo)
  })
}

/** B-31: contenido de un archivo con su nombre incluido (`data:<tipo>;name=<nombre>;base64,…`). */
export async function leerConNombre(archivo: File): Promise<string> {
  const datos = await leerComoDataUrl(archivo)
  return datos.replace(/;base64,/, () => `;name=${encodeURIComponent(archivo.name)};base64,`)
}

/** Nombre de un archivo guardado con `leerConNombre`; null si no lo trae. */
export function nombreGuardado(dataUrl: string): string | null {
  const nombre = /^data:[^,]*;name=([^;,]*)/.exec(dataUrl)?.[1]
  return nombre ? decodeURIComponent(nombre) : null
}

/** Lado mayor y peso de una foto de evidencia: suficiente para revisar y liviana para enviar desde el celular. */
const LADO_FOTO = 1600
const PESO_FOTO = 400 * 1024

/** B-29: reduce la foto antes de guardarla. Respeta la orientación con que se tomó. */
export async function comprimirFoto(archivo: File): Promise<string> {
  // Navegador sin soporte (o pruebas): se envía tal cual y el servidor la valida.
  if (typeof createImageBitmap !== 'function') return leerComoDataUrl(archivo)
  let imagen: ImageBitmap
  try {
    imagen = await createImageBitmap(archivo)
  } catch {
    throw new Error(`No se pudo leer ${archivo.name}. Usa una foto JPG o PNG.`)
  }
  const escala = Math.min(1, LADO_FOTO / Math.max(imagen.width, imagen.height))
  if (escala === 1 && archivo.size <= PESO_FOTO && /^image\/(jpeg|png)$/.test(archivo.type)) return leerComoDataUrl(archivo)
  const lienzo = document.createElement('canvas')
  lienzo.width = Math.max(1, Math.round(imagen.width * escala))
  lienzo.height = Math.max(1, Math.round(imagen.height * escala))
  const ctx = lienzo.getContext('2d')
  if (!ctx) return leerComoDataUrl(archivo)
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, lienzo.width, lienzo.height)
  ctx.drawImage(imagen, 0, 0, lienzo.width, lienzo.height)
  imagen.close()
  return lienzo.toDataURL('image/jpeg', 0.8)
}

export function formatearTamano(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}
