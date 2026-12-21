import { fireEvent } from '@testing-library/react'

/** Simula un trazo sobre el lienzo de firma (RF_10: sin trazo no se puede aceptar). */
export function dibujarFirma(contenedor: HTMLElement) {
  const lienzo = contenedor.querySelector('canvas') as HTMLCanvasElement
  fireEvent.pointerDown(lienzo, { clientX: 10, clientY: 10, pointerId: 1 })
  for (let i = 1; i <= 8; i++) fireEvent.pointerMove(lienzo, { clientX: 10 + i * 12, clientY: 10 + i * 4, pointerId: 1 })
  fireEvent.pointerUp(lienzo, { pointerId: 1 })
}
