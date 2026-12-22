// Copia en memoria de backend/operacion/cumplimiento.py (RF_07 y RF_11), para la demo sin backend.
import type { CumplimientoDocumental, Documento, EstadoRequerido, FilaCumplimiento, ItemExigido, PanelCumplimiento, Requisito, RequisitoCatalogo, Servicio, Trabajador } from '../../types'
import { DIAS_AVISO, semaforo } from '../../utils/cumplimiento'

const CUMPLE: EstadoRequerido[] = ['VIGENTE', 'POR_VENCER']
const ORDEN: EstadoRequerido[] = ['VIGENTE', 'POR_VENCER', 'POR_APROBAR', 'VENCIDO', 'RECHAZADO', 'FALTA']
const PEOR: EstadoRequerido[] = ['FALTA', 'RECHAZADO', 'VENCIDO', 'POR_APROBAR', 'POR_VENCER', 'VIGENTE']
const URGENCIA: EstadoRequerido[] = ['VENCIDO', 'FALTA', 'RECHAZADO', 'POR_APROBAR', 'POR_VENCER']
const igual = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()
export const cumple = (e: EstadoRequerido) => CUMPLE.includes(e)

export function sumarDias(iso: string, n: number) {
  const d = new Date(iso + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

export interface DatosCalculo {
  hoy: string
  empresas: number[]
  requisitos: RequisitoCatalogo[]
  documentos: Documento[]
  trabajadores: Trabajador[]
  servicios: Servicio[]
  /** Estado de revisión del registro que originó un documento. */
  revision(documentoId: number): 'ENVIADO' | 'APROBADO' | 'RECHAZADO' | undefined
}

export function estadoYVence(d: Documento, x: DatosCalculo, vigencia?: number | null, aviso = DIAS_AVISO): [EstadoRequerido, string | null] {
  const vence = d.fecha_vencimiento ?? (vigencia && d.fecha_carga ? sumarDias(d.fecha_carga, vigencia) : null)
  const revision = x.revision(d.id)
  if (revision === 'RECHAZADO') return ['RECHAZADO', vence]
  if (revision === 'ENVIADO') return ['POR_APROBAR', vence]
  if (!d.fecha_carga) return ['FALTA', vence]
  if (!vence) return ['VIGENTE', null]
  if (vence < x.hoy) return ['VENCIDO', vence]
  return [vence <= sumarDias(x.hoy, aviso) ? 'POR_VENCER' : 'VIGENTE', vence]
}

export function vigenciaDe(d: Documento, x: DatosCalculo) {
  const dias = x.requisitos.filter((r) => r.activo && r.vigencia_dias && (r.empresa_id === null || r.empresa_id === d.empresa_id) && igual(r.tipo_documento, d.tipo ?? ''))
    .map((r) => r.vigencia_dias!)
  return dias.length ? Math.min(...dias) : null
}

export function calcular(x: DatosCalculo) {
  const items: ItemExigido[] = []
  const superados = new Set<number>()
  for (const empresa of x.empresas) {
    const docs = x.documentos.filter((d) => d.empresa_id === empresa)
    const faenas = x.servicios.filter((s) => s.empresa_id === empresa && !(s.fecha_termino && s.fecha_termino < x.hoy))
    const nomina = x.trabajadores.filter((t) => t.empresa_id === empresa)
    // RF_13: lo de quien está de baja queda como historial; no se exige ni se avisa.
    const historicos = new Set(docs.filter((d) => d.origen !== 'FORMATO' && d.trabajadores?.length
      && d.trabajadores.every((y) => nomina.find((t) => t.id === y.id)?.activo === false)).map((d) => d.id))
    for (const id of historicos) superados.add(id)
    const cubiertos = new Set<number>()
    for (const r of x.requisitos.filter((q) => q.activo && (q.empresa_id === null || q.empresa_id === empresa))) {
      const candidatos = docs.filter((d) => igual(d.tipo ?? '', r.tipo_documento))
      const suyas = faenas.filter((f) => !r.mandante || igual(f.mandante, r.mandante)).map((f) => f.id)
      const destinos = r.alcance === 'EMPRESA' ? [{ t: null as Trabajador | null, docs: candidatos, faenas: suyas }]
        : nomina.filter((t) => t.activo !== false && suyas.includes(t.servicio_id)).map((t) => ({
          t: t as Trabajador | null, docs: candidatos.filter((d) => d.trabajadores?.some((y) => y.id === t.id)), faenas: [t.servicio_id] }))
      for (const z of destinos) {
        const mejor = z.docs.map((d) => ({ d, e: estadoYVence(d, x, r.vigencia_dias, r.dias_aviso) }))
          .sort((a, b) => ORDEN.indexOf(a.e[0]) - ORDEN.indexOf(b.e[0]) || (b.e[1] ?? '9999').localeCompare(a.e[1] ?? '9999') || b.d.id - a.d.id)[0]
        if (mejor && cumple(mejor.e[0])) for (const d of z.docs) if (d !== mejor.d) superados.add(d.id)
        if (r.obligatorio) for (const d of z.docs) cubiertos.add(d.id)
        items.push({
          clave: z.t ? `R${r.id}:T${z.t.id}` : `R${r.id}:E${empresa}`, tipo: 'REQUISITO', requisito_id: r.id, empresa_id: empresa,
          departamento: mejor?.d.departamento ?? r.departamento, carpeta: mejor?.d.carpeta ?? null, servicio_ids: z.faenas, nombre: r.nombre,
          tipo_documento: r.tipo_documento, exigido_por: r.mandante || 'Base legal', obligatorio: r.obligatorio, trabajador_id: z.t?.id ?? null,
          trabajador: z.t?.nombre ?? '', estado: mejor?.e[0] ?? 'FALTA', fecha_vencimiento: mejor?.e[1] ?? null, documento_id: mejor?.d.id ?? null,
        })
      }
    }
    for (const d of docs.filter((y) => y.obligatorio && !historicos.has(y.id) && !cubiertos.has(y.id))) {
      const [estado, vence] = estadoYVence(d, x, vigenciaDe(d, x))
      const de = nomina.filter((t) => d.trabajadores?.some((y) => y.id === t.id))
      items.push({
        clave: `D${d.id}`, tipo: 'DOCUMENTO', requisito_id: null, empresa_id: empresa, departamento: d.departamento, carpeta: d.carpeta,
        servicio_ids: d.servicio_id ? [d.servicio_id] : [...new Set(de.map((t) => t.servicio_id))], nombre: d.nombre, tipo_documento: d.tipo ?? '',
        exigido_por: null, obligatorio: true, trabajador_id: null, trabajador: d.trabajadores?.length ? de.map((t) => t.nombre).join(', ') : d.trabajador, estado, fecha_vencimiento: vence, documento_id: d.id,
      })
    }
  }
  return { items, superados, exigidos: items.filter((i) => i.obligatorio) }
}

export function fila(items: ItemExigido[]): CumplimientoDocumental {
  const n = (...e: EstadoRequerido[]) => items.filter((i) => e.includes(i.estado)).length
  const vigentes = n(...CUMPLE)
  const porcentaje = items.length ? Math.floor((100 * vigentes) / items.length) : 100
  return { requeridos: items.length, vigentes, por_vencer: n('POR_VENCER'), vencidos: n('VENCIDO'), faltantes: n('FALTA', 'POR_APROBAR', 'RECHAZADO'), porcentaje, semaforo: semaforo(porcentaje) }
}

export function panel(x: DatosCalculo, nombres: Map<number, string>, faenas: (documentos: (id: number) => CumplimientoDocumental) => FilaCumplimiento[],
  justificados: PanelCumplimiento['justificados'] = []): PanelCumplimiento {
  const { exigidos } = calcular(x)
  const carpetas = new Map<string, ItemExigido[]>()
  for (const i of exigidos) {
    const k = JSON.stringify([i.empresa_id, i.departamento, i.carpeta])
    carpetas.set(k, [...(carpetas.get(k) ?? []), i])
  }
  const pendientes = exigidos.filter((i) => i.estado !== 'VIGENTE').sort((a, b) => URGENCIA.indexOf(a.estado) - URGENCIA.indexOf(b.estado)
    || (a.fecha_vencimiento ?? '9999').localeCompare(b.fecha_vencimiento ?? '9999') || a.nombre.localeCompare(b.nombre))
  return {
    empresas: x.empresas.map((e) => ({ empresa_id: e, nombre: nombres.get(e), ...fila(exigidos.filter((i) => i.empresa_id === e)) })),
    departamentos: x.empresas.flatMap((e) => (['PRP', 'RRHH', 'OPE', 'ADM'] as const).map((d) => ({
      empresa_id: e, departamento: d, ...fila(exigidos.filter((i) => i.empresa_id === e && i.departamento === d)) }))),
    carpetas: [...carpetas].map(([k, v]) => { const [empresa_id, departamento, carpeta] = JSON.parse(k); return { empresa_id, departamento, carpeta, ...fila(v) } }),
    faenas: faenas((id) => fila(exigidos.filter((i) => i.servicio_ids.includes(id)))),
    pendientes, total_pendientes: pendientes.length, justificados,
  }
}

export function requisitosConEstado(x: DatosCalculo): Requisito[] {
  const { items } = calcular(x)
  return x.requisitos.filter((r) => r.activo).flatMap((r) => (r.empresa_id === null ? x.empresas : [r.empresa_id]).filter((e) => x.empresas.includes(e)).map((e) => {
    const suyos = items.filter((i) => i.requisito_id === r.id && i.empresa_id === e)
    const peor = [...suyos].sort((a, b) => PEOR.indexOf(a.estado) - PEOR.indexOf(b.estado) || (a.fecha_vencimiento ?? '9999').localeCompare(b.fecha_vencimiento ?? '9999'))[0]
    const porTrabajador = r.alcance === 'TRABAJADOR'
    return {
      ...r, empresa_id: e, base_legal: r.empresa_id === null, estado: peor?.estado ?? 'NO_APLICA' as const, fecha_vencimiento: peor?.fecha_vencimiento ?? null,
      documento_id: porTrabajador ? null : peor?.documento_id ?? null,
      trabajadores: porTrabajador ? { total: suyos.length, al_dia: suyos.filter((i) => cumple(i.estado)).length } : null,
    }
  }))
}
