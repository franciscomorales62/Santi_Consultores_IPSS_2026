import { useState } from 'react'
import { useApi } from '../api/ApiContext'
import type { DecisionNegativa } from '../types'
import { NOMBRE_DECISION } from '../utils/formatos'
import { FirmaPad } from './campos/FirmaPad'

/** RF_15 CA3: evaluación y decisión del prevencionista sobre una negativa, con su firma. */
export function ResolverNegativa({ registroId, onResuelta, onCancelar }: { registroId: number; onResuelta(): void; onCancelar(): void }) {
  const api = useApi()
  const [decision, setDecision] = useState<DecisionNegativa | ''>('')
  const [evaluacion, setEvaluacion] = useState('')
  const [medidas, setMedidas] = useState('')
  const [firma, setFirma] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)

  async function guardar() {
    if (!decision) return setError('Elige la decisión sobre la tarea')
    if (!evaluacion.trim()) return setError('Describe la evaluación del riesgo')
    if (decision !== 'DETENIDA' && !medidas.trim()) return setError('Indica las medidas con que sigue la tarea')
    if (!firma) return setError('Falta tu firma')
    setError(null)
    setEnviando(true)
    try {
      await api.resolverNegativa(registroId, { decision, evaluacion, medidas, firma })
      onResuelta()
    } catch (e) {
      setError((e as Error).message)
      setEnviando(false)
    }
  }

  return (
    <div className="rechazo">
      <label htmlFor={`decision-${registroId}`}>Decisión sobre la tarea</label>
      <select id={`decision-${registroId}`} value={decision} onChange={(e) => setDecision(e.target.value as DecisionNegativa)}>
        <option value="">Selecciona…</option>
        {Object.entries(NOMBRE_DECISION).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select>
      <label htmlFor={`evaluacion-${registroId}`}>Evaluación del riesgo</label>
      <textarea id={`evaluacion-${registroId}`} rows={3} value={evaluacion} onChange={(e) => setEvaluacion(e.target.value)} />
      <label htmlFor={`medidas-${registroId}`}>Medidas adicionales{decision === 'DETENIDA' && ' (opcional)'}</label>
      <textarea id={`medidas-${registroId}`} rows={2} value={medidas} onChange={(e) => setMedidas(e.target.value)} />
      <span className="etq">Tu firma</span>
      <FirmaPad valor={firma} onCambio={setFirma} etiqueta="Firma de quien resuelve" />
      {error && <p className="error" role="alert">{error}</p>}
      <div className="acciones">
        <button className="btn btn-chico" disabled={enviando} onClick={guardar}>Guardar resolución</button>
        <button className="btn btn-sec btn-chico" onClick={onCancelar}>Cancelar</button>
      </div>
    </div>
  )
}
