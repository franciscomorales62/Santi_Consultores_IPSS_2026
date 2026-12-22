// Motor de reglas de los formatos (pauta SC-PAU-APP-01, sección 4 "Reglas del formato").
// Funciones puras: reciben la configuración del formato y los valores, y devuelven errores.
// No dependen de React, por eso se prueban de forma aislada.
import type { Campo, ValorCampo } from '../types'

export type Respuesta = 'SI' | 'NO' | 'NA'
export type Valores = Record<string, ValorCampo>
export type Errores = Record<string, string>

export const clave = {
  obs: (id: string) => `${id}__obs`,
  fotos: (id: string) => `${id}__fotos`,
}

export function estaVacio(campo: Campo, valor: ValorCampo | undefined): boolean {
  if (valor === undefined || valor === null || valor === '') return true
  if (Array.isArray(valor)) return valor.length === 0
  if (campo.tipo === 'prueba' && typeof valor === 'object') return Object.keys(valor as object).length === 0
  if (campo.tipo === 'sna' && typeof valor === 'object') {
    const r = valor as Record<string, Respuesta>
    return (campo.items ?? []).some((item) => !r[item])
  }
  return false
}

function validarSimple(campo: Campo, valor: ValorCampo | undefined): string | null {
  if (campo.obligatorio && estaVacio(campo, valor)) {
    return campo.tipo === 'sna' ? 'Responde todos los ítems' : campo.tipo === 'firma' ? 'Falta la firma' : 'Campo obligatorio'
  }
  if (campo.tipo === 'numero' && valor !== null && valor !== undefined && valor !== '') {
    const n = Number(valor)
    if (Number.isNaN(n)) return 'Debe ser un número'
    if (campo.min !== undefined && n < campo.min) return `Mínimo ${campo.min}`
    if (campo.max !== undefined && n > campo.max) return `Máximo ${campo.max}`
  }
  if (campo.tipo === 'prueba' && !estaVacio(campo, valor)) {
    const r = (valor && typeof valor === 'object' && !Array.isArray(valor) ? valor : {}) as Record<string, string>
    if (Object.values(r).filter((x) => x !== '' && x !== undefined).length < (campo.preguntas ?? []).length) return 'Responde todas las preguntas'
  }
  if ((campo.tipo === 'foto' || campo.tipo === 'escaneo') && campo.min_fotos && !estaVacio(campo, valor)) {
    const n = Array.isArray(valor) ? valor.length : 0
    if (n < campo.min_fotos) return campo.tipo === 'escaneo' ? `Se requieren al menos ${campo.min_fotos} documentos` : `Se requieren al menos ${campo.min_fotos} fotos`
  }
  return null
}

/**
 * B-09: en una lista de asistencia, quien está "Presente" firma y un "Ausente" no.
 * Rige para cualquier tabla con una lista que ofrezca "Presente", también en las versiones ya publicadas.
 */
function errorAsistencia(columnas: Campo[], col: Campo, fila: Record<string, ValorCampo>): string | null {
  if (col.tipo !== 'firma') return null
  const lista = columnas.find((c) => c.tipo === 'lista' && c.opciones?.includes('Presente'))
  const estado = lista && fila[lista.id]
  const firmada = !estaVacio(col, fila[col.id])
  if (estado === 'Presente' && !firmada) return 'Falta la firma'
  if (estado === 'Ausente' && firmada) return 'Un ausente no firma: borra la firma o cambia la asistencia'
  return null
}

/** Ítems respondidos con NO en un campo Sí/No/N.A. */
export function itemsEnNo(valor: ValorCampo | undefined): string[] {
  if (!valor || typeof valor !== 'object' || Array.isArray(valor)) return []
  return Object.entries(valor as Record<string, Respuesta>).filter(([, r]) => r === 'NO').map(([i]) => i)
}

/**
 * Valida un registro completo contra la versión del formato.
 * Devuelve un error por id de campo (o `<tabla>.<fila>.<columna>` dentro de tablas).
 */
export function validarRegistro(campos: Campo[], valores: Valores): Errores {
  const errores: Errores = {}

  for (const campo of campos) {
    const valor = valores[campo.id]

    if (campo.tipo === 'tabla') {
      const filas = (Array.isArray(valor) ? valor : []) as Record<string, ValorCampo>[]
      const min = campo.min_filas ?? (campo.obligatorio ? 1 : 0)
      if (filas.length < min) errores[campo.id] = min === 1 ? 'Agrega al menos una fila' : `Agrega al menos ${min} filas`
      const vistos = new Set<string>()
      filas.forEach((fila, i) => {
        for (const col of campo.columnas ?? []) {
          let e = validarSimple(col, fila[col.id]) ?? errorAsistencia(campo.columnas ?? [], col, fila)
          // B-33: se avisa al llenar, no recién al sincronizar.
          if (!e && col.tipo === 'trabajador' && !estaVacio(col, fila[col.id])) {
            const quien = `${col.id}:${String(fila[col.id])}`
            if (vistos.has(quien)) e = 'Este trabajador ya está en la lista'
            vistos.add(quien)
          }
          if (e) errores[`${campo.id}.${i}.${col.id}`] = e
        }
      })
      continue
    }

    const e = validarSimple(campo, valor)
    if (e) errores[campo.id] = e

    // Regla de la pauta: si una respuesta es "No", exigir foto y observación.
    if (campo.tipo === 'sna' && campo.no_exige_evidencia && itemsEnNo(valor).length > 0) {
      const obs = valores[clave.obs(campo.id)]
      const fotos = valores[clave.fotos(campo.id)]
      if (!obs || String(obs).trim() === '') errores[clave.obs(campo.id)] = 'Hay ítems en NO: describe la observación'
      if (!Array.isArray(fotos) || fotos.length === 0) errores[clave.fotos(campo.id)] = 'Hay ítems en NO: agrega una foto de evidencia'
    }
  }
  return errores
}

export type Resultado = 'APTO' | 'OBS' | 'NO_APTO'

/** Resultado de un check-list (CL-HER-05): un crítico en NO deja el equipo fuera de servicio. */
export function resultadoChecklist(campo: Campo, valor: ValorCampo | undefined): Resultado {
  const enNo = itemsEnNo(valor)
  if (enNo.some((i) => campo.criticos?.includes(i))) return 'NO_APTO'
  return enNo.length > 0 ? 'OBS' : 'APTO'
}

/** Valor inicial de cada campo al abrir un formato. */
export function valoresIniciales(campos: Campo[], nomina: { id: number }[] = []): Valores {
  const v: Valores = {}
  for (const c of campos) {
    if (c.tipo === 'tabla') {
      v[c.id] = c.precargar_nomina
        ? nomina.map((t) => Object.fromEntries((c.columnas ?? []).map((col) => [col.id, col.tipo === 'trabajador' ? String(t.id) : null])))
        : []
    } else if (c.tipo === 'checklist' || c.tipo === 'foto' || c.tipo === 'escaneo' || c.tipo === 'adjunto') v[c.id] = []
    else if (c.tipo === 'sna') v[c.id] = {}
    else v[c.id] = c.tipo === 'numero' ? null : ''
  }
  return v
}

/**
 * B-08: valores con que se abre la corrección de un registro rechazado. Las firmas no se copian: respaldan el
 * contenido que se firmó, así que se piden otra vez.
 */
export function valoresParaCorregir(campos: Campo[], original: Valores): Valores {
  const v = valoresIniciales(campos)
  for (const c of campos) {
    const previo = original[c.id]
    if (previo === undefined || previo === null || c.tipo === 'firma') continue
    if (c.tipo === 'tabla') {
      v[c.id] = (Array.isArray(previo) ? previo as Record<string, ValorCampo>[] : [])
        .map((fila) => Object.fromEntries((c.columnas ?? []).map((col) => [col.id, col.tipo === 'firma' ? null : fila[col.id] ?? null])))
    } else if (c.tipo === 'sna') {
      v[c.id] = Object.fromEntries(Object.entries(previo as Record<string, Respuesta>).filter(([item]) => c.items?.includes(item)))
      for (const k of [clave.obs(c.id), clave.fotos(c.id)]) if (original[k]) v[k] = original[k]
    } else if (c.tipo === 'adjunto' && Array.isArray(previo)) {
      // Los registros antiguos guardaron solo el nombre del adjunto.
      v[c.id] = (previo as string[]).filter((a) => String(a).startsWith('data:'))
    } else v[c.id] = previo
  }
  return v
}
