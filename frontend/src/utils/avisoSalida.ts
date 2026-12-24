// G-04: aviso antes de abandonar un formulario con datos sin enviar.
import { useEffect } from 'react'

const TEXTO = 'Si sales, se borrará lo que llevas escrito, incluidas las firmas. ¿Quieres salir?'
let pendiente = false

/** Avisa si hay algo escrito que todavía no se envía ni se guarda. */
export function marcarPendiente(hay: boolean): void {
  pendiente = hay
}

/** Pregunta solo si hay algo escrito. Al aceptar, no se vuelve a preguntar. */
export function puedeSalir(texto = TEXTO): boolean {
  if (pendiente && !window.confirm(texto)) return false
  pendiente = false
  return true
}

// Posición en el historial: la anota el enrutador. Permite volver al formulario si se dice que no.
const posicion = () => (window.history.state as { idx?: number } | null)?.idx
let formulario: { posicion?: number } | null = null
let volviendo = false

// Se registra al cargar la aplicación y no al abrir el formulario: así recibe el botón Atrás antes que el enrutador,
// que si no cambia de página sin dar tiempo a preguntar.
window.addEventListener('popstate', (e) => {
  if (volviendo) {
    volviendo = false
    e.stopImmediatePropagation()
    return
  }
  if (!formulario || puedeSalir()) return
  e.stopImmediatePropagation()
  volviendo = true
  const aqui = formulario.posicion
  const nueva = posicion()
  window.history.go(aqui !== undefined && nueva !== undefined && nueva !== aqui ? aqui - nueva : -1)
})

/** Mientras el formulario está abierto, cubre los enlaces, el botón Atrás y el cierre o la recarga de la página. */
export function useAvisoAlSalir(): void {
  useEffect(() => {
    formulario = { posicion: posicion() }
    function alCerrar(e: BeforeUnloadEvent) {
      if (pendiente) e.preventDefault()
    }
    function alTocar(e: MouseEvent) {
      const enlace = e.target instanceof Element ? e.target.closest('a[href]') : null
      const otraPestana = e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey
      if (!enlace || otraPestana || enlace.hasAttribute('download') || enlace.getAttribute('target') === '_blank') return
      if (!puedeSalir()) {
        e.preventDefault()
        e.stopPropagation()
      }
    }
    window.addEventListener('beforeunload', alCerrar)
    document.addEventListener('click', alTocar, true)
    return () => {
      pendiente = false
      formulario = null
      window.removeEventListener('beforeunload', alCerrar)
      document.removeEventListener('click', alTocar, true)
    }
  }, [])
}
