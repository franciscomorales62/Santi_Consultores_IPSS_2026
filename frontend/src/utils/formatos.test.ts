import type { EventoCalendario, Formato, Registro } from '../types'
import { formatosIniciales } from '../api/mock/formatos'
import { avanceDiario, horaActual, hoyIso, tareasDelDia } from './formatos'

const AHORA = new Date(2026, 10, 15, 9, 30) // 15-11-2026 09:30

function registro(formato: Formato, usuario_id = 3, fecha = '2026-11-15'): Registro {
  return {
    id: 1, formato_id: formato.id, codigo: formato.codigo, version: 1, empresa_id: 1, servicio_id: 1, usuario_id, valores: {},
    automaticos: { fecha, hora: '08:00', usuario: 'S', dispositivo: 'x', version_formato: 1, gps: null }, estado: 'ENVIADO',
  }
}

describe('tareas del día', () => {
  const formatos = formatosIniciales()
  const charla = formatos.find((f) => f.codigo === 'SC-PRP-CHA-01')!
  const epp = formatos.find((f) => f.codigo === 'SC-PRP-EPP-01')!
  const reporte = formatos.find((f) => f.codigo === 'SC-OPE-RDA-01')!

  it('formatea fecha y hora locales', () => {
    expect(hoyIso(AHORA)).toBe('2026-11-15')
    expect(horaActual(AHORA)).toBe('09:30')
  })

  const evento = (f: Formato, estado: EventoCalendario['estado'], extra: Partial<EventoCalendario> = {}): EventoCalendario => ({
    id: f.id, tarea_id: f.id, servicio_id: 1, servicio: 'Faena', formato_id: f.id, codigo: f.codigo, formato: f.nombre, frecuencia: 'DIARIA',
    fecha_inicio: '2026-11-01', fecha_fin: null, hora: '09:00', responsable: 'SUPERVISOR', cargos: [], procedimiento: '', documentos: [], documentos_faltantes: [], fecha: '2026-11-15', estado, ...extra,
  })
  const supervisor = { id: 3, rol: 'SUPERVISOR' as const }

  it('solo muestra formatos publicados', () => {
    expect(tareasDelDia(formatos, [], [], supervisor, AHORA)).toHaveLength(8)
    const pausados = formatos.map((f) => ({ ...f, estado: 'PAUSADO' as const }))
    expect(tareasDelDia(pausados, [evento(charla, 'PENDIENTE')], [], supervisor, AHORA)).toHaveLength(0)
  })

  it('B-18: usa el estado y la hora del calendario; lo no programado queda a demanda', () => {
    const tareas = tareasDelDia(formatos, [evento(reporte, 'PENDIENTE', { hora: '18:00' }), evento(charla, 'ATRASADA')], [registro(epp)], supervisor, AHORA)
    expect(tareas.slice(0, 2).map((t) => [t.formato.id, t.estado])).toEqual([[charla.id, 'ATRASADA'], [reporte.id, 'PENDIENTE']])
    expect(tareas[tareas.length - 1]).toMatchObject({ formato: { id: epp.id }, estado: 'HECHA' })
    expect(tareas.filter((t) => t.estado === 'A_DEMANDA')).toHaveLength(5)
  })

  it('no toma tareas de otro responsable ni registros ajenos, de otro día o rechazados', () => {
    const registros = [registro(charla, 99), registro(charla, 3, '2026-11-14'), { ...registro(charla), estado: 'RECHAZADO' as const }]
    const [t] = tareasDelDia(formatos, [evento(charla, 'PENDIENTE', { responsable: 'PREVENCIONISTA' })], registros, supervisor, AHORA).filter((x) => x.formato.id === charla.id)
    expect(t).toMatchObject({ estado: 'A_DEMANDA', registrosHoy: 0 })
  })

  it('la misma tarea en dos faenas aparece dos veces y el avance las cuenta', () => {
    const tareas = tareasDelDia(formatos, [evento(charla, 'CUMPLIDA'), evento(charla, 'PENDIENTE', { tarea_id: 77, servicio_id: 2 })], [registro(charla)], supervisor, AHORA)
    expect(tareas.filter((t) => t.programada).map((t) => [t.programada!.servicio_id, t.registrosHoy])).toEqual([[2, 0], [1, 1]])
    expect(avanceDiario(tareas)).toBe(50)
    expect(avanceDiario([])).toBe(100)
  })
})
