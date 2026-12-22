// RF_09: la prueba de una capacitación se pone en el formato al llenarlo (igual que backend/operacion/reglas.py).
import type { Campo, Capacitacion, PreguntaPrueba, Registro, ResultadoPrueba } from '../types'

type Prueba = Pick<Capacitacion, 'preguntas' | 'puntaje_minimo'>

const enPruebas = (campos: Campo[], cambio: (c: Campo) => Campo): Campo[] =>
  campos.map((c) => (c.tipo === 'prueba' ? cambio(c) : c.columnas ? { ...c, columnas: enPruebas(c.columnas, cambio) } : c))

export const pideCapacitacion = (campos: Campo[]): boolean =>
  campos.some((c) => (c.tipo === 'prueba' && c.de_capacitacion) || pideCapacitacion(c.columnas ?? []))

export const conCapacitacion = (campos: Campo[], cap?: Prueba | null): Campo[] =>
  (cap ? enPruebas(campos, (c) => (c.de_capacitacion ? { ...c, preguntas: cap.preguntas, puntaje_minimo: cap.puntaje_minimo } : c)) : campos)

/** B-17: la alternativa correcta no se envía a quien rinde o toma la prueba. */
export const preguntasSinRespuesta = (preguntas: PreguntaPrueba[]) => preguntas.map(({ texto, opciones }) => ({ texto, opciones }))
export const sinRespuestas = (campos: Campo[]) =>
  enPruebas(campos, (c) => (c.preguntas ? { ...c, preguntas: preguntasSinRespuesta(c.preguntas) } : c))

/** Resultado por prueba; en una tabla de asistentes, uno por fila con quien la rindió. Solo lo usa la demo: en la app lo calcula el servidor. */
export function resultadosPrueba(campos: Campo[], valores: Registro['valores']): Record<string, ResultadoPrueba> {
  const corregir = (c: Campo, v: unknown): ResultadoPrueba => {
    const preguntas = c.preguntas ?? []
    const correctas = preguntas.filter((q, i) => String((v as Record<string, string> | null)?.[String(i)]) === String(q.correcta)).length
    const puntaje = preguntas.length ? Math.round((100 * correctas) / preguntas.length) : 0
    return { puntaje, correctas, total: preguntas.length, aprobado: puntaje >= (c.puntaje_minimo ?? 70) }
  }
  const r: Record<string, ResultadoPrueba> = {}
  for (const c of campos) {
    if (c.tipo === 'prueba') r[c.id] = corregir(c, valores[c.id])
    const persona = c.columnas?.find((x) => x.tipo === 'trabajador')?.id ?? ''
    for (const col of c.columnas?.filter((x) => x.tipo === 'prueba') ?? []) {
      ((valores[c.id] ?? []) as Record<string, unknown>[]).forEach((fila, i) => {
        r[`${c.id}.${i}.${col.id}`] = { ...corregir(col, fila[col.id]), trabajador_id: Number(fila[persona]) || null }
      })
    }
  }
  return r
}
