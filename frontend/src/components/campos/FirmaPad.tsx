import { useEffect, useRef, useState, type PointerEvent } from 'react'

const MIN_PUNTOS = 5
/** B-10: mismo mínimo de trazo que exige el servidor (backend/operacion/reglas.py). */
const MIN_PIXELES_TINTA = 30

/** Píxeles dibujados, contados igual que en el servidor. Null si el navegador no permite leer el lienzo. */
function pixelesDeTinta(lienzo: HTMLCanvasElement | null): number | null {
  const ctx = lienzo?.getContext?.('2d')
  if (!lienzo || !ctx?.getImageData) return null
  const p = ctx.getImageData(0, 0, lienzo.width, lienzo.height).data
  let n = 0
  for (let i = 0; i < p.length; i += 4) {
    if (p[i + 3] > 40 && 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2] < 200) n++
  }
  return n
}

/** Firma en pantalla (captura Fi). Guarda la firma como imagen PNG en base64. */
export function FirmaPad({ valor, onCambio, etiqueta }: { valor: string | null; onCambio(v: string | null): void; etiqueta: string }) {
  const lienzo = useRef<HTMLCanvasElement>(null)
  const dibujando = useRef(false)
  const [abierta, setAbierta] = useState(false)
  // H-01: cuántos puntos se dibujaron; sin trazo no se puede aceptar la firma.
  const [puntos, setPuntos] = useState(0)
  const [corta, setCorta] = useState(false)

  useEffect(() => {
    const c = lienzo.current
    const ctx = c?.getContext?.('2d')
    if (!c || !ctx) return
    ctx.lineWidth = 2.2
    ctx.lineCap = 'round'
    ctx.strokeStyle = '#04324a'
  }, [abierta])

  /** H-02: escalas independientes en X e Y (en celular el ancho visible cambia, el alto no). */
  function punto(e: PointerEvent<HTMLCanvasElement>) {
    const c = e.currentTarget
    const r = c.getBoundingClientRect()
    const sx = c.width / (r.width || c.width)
    const sy = c.height / (r.height || c.height)
    return [(e.clientX - r.left) * sx, (e.clientY - r.top) * sy] as const
  }
  function inicio(e: PointerEvent<HTMLCanvasElement>) {
    const ctx = e.currentTarget.getContext?.('2d')
    dibujando.current = true
    e.currentTarget.setPointerCapture?.(e.pointerId)
    ctx?.beginPath()
    ctx?.moveTo(...punto(e))
  }
  function mover(e: PointerEvent<HTMLCanvasElement>) {
    if (!dibujando.current) return
    const ctx = e.currentTarget.getContext?.('2d')
    ctx?.lineTo(...punto(e))
    ctx?.stroke()
    setPuntos((n) => n + 1)
    setCorta(false)
  }
  function fin() {
    dibujando.current = false
  }
  function limpiar() {
    const c = lienzo.current
    try {
      c?.getContext?.('2d')?.clearRect(0, 0, c.width, c.height)
    } catch {
      /* lienzo sin contexto 2D (pruebas) */
    }
    setPuntos(0)
  }
  function aceptar() {
    if (puntos < MIN_PUNTOS) return
    const tinta = pixelesDeTinta(lienzo.current)
    if (tinta !== null && tinta < MIN_PIXELES_TINTA) return setCorta(true)
    onCambio(lienzo.current?.toDataURL('image/png') ?? null)
    setAbierta(false)
    setPuntos(0)
  }

  if (valor) {
    return (
      <div className="firma-hecha">
        <img src={valor} alt={`Firma: ${etiqueta}`} />
        <button type="button" className="btn btn-sec btn-chico" onClick={() => onCambio(null)}>Borrar firma</button>
      </div>
    )
  }
  if (!abierta) {
    return <button type="button" className="btn btn-sec btn-chico firma-boton" onClick={() => setAbierta(true)}>✍ Firmar</button>
  }
  return (
    <div className="firma-pad">
      <canvas
        ref={lienzo} width={520} height={160} aria-label={`Área de firma: ${etiqueta}`}
        onPointerDown={inicio} onPointerMove={mover} onPointerUp={fin} onPointerLeave={fin}
      />
      <div className="acciones">
        <button type="button" className="btn btn-chico" onClick={aceptar} disabled={puntos < MIN_PUNTOS}>Aceptar firma</button>
        <button type="button" className="btn btn-sec btn-chico" onClick={limpiar}>Limpiar</button>
        <button type="button" className="btn btn-sec btn-chico" onClick={() => { setAbierta(false); setPuntos(0) }}>Cancelar</button>
      </div>
      {puntos < MIN_PUNTOS && <p className="ayuda">Dibuja tu firma con el dedo o el mouse para poder aceptarla.</p>}
      {corta && <span className="error" role="alert">La firma es muy corta: dibújala completa.</span>}
    </div>
  )
}
