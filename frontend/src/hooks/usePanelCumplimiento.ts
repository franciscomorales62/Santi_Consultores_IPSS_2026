import { useEffect, useState } from 'react'
import { useApi } from '../api/ApiContext'
import type { PanelCumplimiento } from '../types'

const CADA_MS = 4000

/** RF_11 CA3: relee el panel cada 4 segundos mientras la pestaña está visible, y al volver a ella. */
export function usePanelCumplimiento() {
  const api = useApi()
  const [panel, setPanel] = useState<PanelCumplimiento | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let vivo = true
    let leyendo = false
    const leer = () => {
      if (leyendo || document.visibilityState === 'hidden') return
      leyendo = true
      api.panelCumplimiento()
        .then((p) => { if (vivo) { setPanel(p); setError(null) } })
        .catch((e: Error) => { if (vivo) setError(e.message) })
        .finally(() => { leyendo = false })
    }
    leer()
    const t = setInterval(leer, CADA_MS)
    document.addEventListener('visibilitychange', leer)
    return () => { vivo = false; clearInterval(t); document.removeEventListener('visibilitychange', leer) }
  }, [api])
  return { panel, error }
}
