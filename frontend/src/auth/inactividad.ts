// RNF_04: cierre de la sesión tras 30 minutos sin actividad real (toques, teclado o desplazamiento).
// Las consultas automáticas de las pantallas no cuentan como actividad.
export const LIMITE_INACTIVIDAD = 30 * 60 * 1000
/** Con la persona activa, la sesión se renueva cada 10 minutos aunque no llame a la API (formularios largos). */
export const CADA_RENOVACION = 10 * 60 * 1000
const REVISION = 15 * 1000
const CLAVE = 'santiapp.actividad'
const EVENTOS = ['pointerdown', 'keydown', 'touchstart', 'wheel', 'scroll'] as const

// Copia en memoria por si el almacenamiento no está disponible.
let ultima: number | null = null

export function registrarActividad(): void {
  ultima = Date.now()
  try {
    sessionStorage.setItem(CLAVE, String(ultima))
  } catch {
    /* almacenamiento no disponible */
  }
}

function ultimaActividad(): number | null {
  try {
    const guardada = Number(sessionStorage.getItem(CLAVE))
    if (guardada) return guardada
  } catch {
    /* almacenamiento no disponible */
  }
  return ultima
}

export function inactivo(): boolean {
  const u = ultimaActividad()
  return u !== null && Date.now() - u >= LIMITE_INACTIVIDAD
}

export function vigilarActividad({ alExpirar, renovar }: { alExpirar(): void; renovar(): void }): () => void {
  if (ultimaActividad() === null) registrarActividad()
  let renovada = Date.now()

  function revisar() {
    if (inactivo()) return alExpirar()
    // Solo se renueva si hubo actividad después de la última renovación.
    if (Date.now() - renovada >= CADA_RENOVACION && (ultimaActividad() ?? 0) > renovada) {
      renovada = Date.now()
      renovar()
    }
  }
  function alActuar() {
    // Al despertar el equipo, el primer toque no puede revivir una sesión ya vencida.
    if (inactivo()) return alExpirar()
    registrarActividad()
  }
  const t = setInterval(revisar, REVISION)
  EVENTOS.forEach((e) => window.addEventListener(e, alActuar, { passive: true, capture: true }))
  document.addEventListener('visibilitychange', revisar)
  return () => {
    clearInterval(t)
    EVENTOS.forEach((e) => window.removeEventListener(e, alActuar, { capture: true }))
    document.removeEventListener('visibilitychange', revisar)
  }
}
