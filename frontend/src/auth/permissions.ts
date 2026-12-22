// Matriz de permisos por rol (RF_02), según la pauta SC-PAU-APP-01, sección 4.
import type { Rol, Usuario } from '../types'

export type Seccion = 'tareas' | 'dashboard' | 'formatos' | 'registros' | 'empresas' | 'usuarios' | 'documentos' | 'requisitos' | 'calendario' | 'bitacora' | 'faenas' | 'cierre' | 'capacitaciones'

export const NOMBRE_ROL: Record<Rol, string> = {
  SUPER_ADMIN: 'Super administrador',
  ADMIN_CLIENTE: 'Administrador del cliente',
  SUPERVISOR: 'Supervisor',
  PREVENCIONISTA: 'Prevencionista',
  TRABAJADOR: 'Trabajador',
  REVISOR: 'Revisor / mandante',
}

export const PERMISOS: Record<Rol, Seccion[]> = {
  SUPER_ADMIN: ['dashboard', 'formatos', 'registros', 'capacitaciones', 'empresas', 'usuarios', 'faenas', 'documentos', 'requisitos', 'calendario', 'cierre', 'bitacora'],
  ADMIN_CLIENTE: ['dashboard', 'formatos', 'registros', 'capacitaciones', 'usuarios', 'faenas', 'documentos', 'requisitos', 'calendario', 'cierre', 'bitacora'],
  SUPERVISOR: ['tareas', 'dashboard', 'registros', 'capacitaciones', 'documentos', 'calendario', 'cierre'],
  PREVENCIONISTA: ['tareas', 'dashboard', 'registros', 'capacitaciones', 'faenas', 'documentos', 'requisitos', 'calendario', 'cierre'],
  TRABAJADOR: ['documentos', 'registros'],
  REVISOR: ['dashboard', 'documentos', 'requisitos', 'bitacora'],
}

export function puedeVer(rol: Rol, seccion: Seccion): boolean {
  return PERMISOS[rol].includes(seccion)
}

/** Aislamiento por empresa (RNF_02): solo el super administrador ve otras empresas. */
export function puedeAccederEmpresa(usuario: Usuario, empresaId: number): boolean {
  return usuario.rol === 'SUPER_ADMIN' || usuario.empresa_id === empresaId
}

/** H-05: los formatos son comunes a todas las empresas; solo Santi Consultores (super administrador) los modifica. */
export function puedeEditarFormatos(rol: Rol): boolean {
  return rol === 'SUPER_ADMIN'
}

/** Quién puede validar registros (bandeja de revisión). */
export function puedeValidar(rol: Rol): boolean {
  return rol === 'SUPER_ADMIN' || rol === 'ADMIN_CLIENTE' || rol === 'PREVENCIONISTA'
}

export function seccionInicial(rol: Rol): Seccion {
  return PERMISOS[rol][0]
}

/** Quién deja observaciones en los documentos (el revisor y quienes validan). */
export function puedeObservar(rol: Rol): boolean {
  return rol === 'REVISOR' || puedeValidar(rol)
}

/** Quién sube documentos escaneados a las carpetas. */
export function puedeCargarDocumentos(rol: Rol): boolean {
  return rol !== 'TRABAJADOR' && rol !== 'REVISOR'
}

/** Quién crea, edita y desactiva usuarios (RF_04). */
export function puedeGestionarUsuarios(rol: Rol): boolean {
  return rol === 'SUPER_ADMIN' || rol === 'ADMIN_CLIENTE'
}

/** Quién crea, renombra y elimina carpetas (RF_05; pauta: carpetas editables). */
export function puedeGestionarCarpetas(rol: Rol): boolean {
  return rol === 'SUPER_ADMIN' || rol === 'ADMIN_CLIENTE'
}

/** Roles que puede asignar cada administrador: el del cliente no puede crear administradores (sin escalar privilegios). */
export function rolesAsignables(rol: Rol): Rol[] {
  if (rol === 'SUPER_ADMIN') return ['SUPER_ADMIN', 'ADMIN_CLIENTE', 'SUPERVISOR', 'PREVENCIONISTA', 'TRABAJADOR', 'REVISOR']
  if (rol === 'ADMIN_CLIENTE') return ['SUPERVISOR', 'PREVENCIONISTA', 'TRABAJADOR', 'REVISOR']
  return []
}

/** RF_07: quién define los requisitos que exige cada mandante. */
export function puedeDefinirRequisitos(rol: Rol): boolean {
  return rol === 'SUPER_ADMIN' || rol === 'ADMIN_CLIENTE'
}

/** RF_13: quién programa tareas en el calendario de faena. */
export function puedeProgramarTareas(rol: Rol): boolean {
  return rol === 'SUPER_ADMIN' || rol === 'ADMIN_CLIENTE' || rol === 'PREVENCIONISTA'
}

/** RF_09: quién crea capacitaciones con su prueba. */
export function puedeCrearCapacitaciones(rol: Rol): boolean {
  return rol === 'SUPER_ADMIN' || rol === 'ADMIN_CLIENTE' || rol === 'PREVENCIONISTA'
}

/** RF_13 CA1: quién crea y edita faenas. */
export function puedeGestionarFaenas(rol: Rol): boolean {
  return rol === 'SUPER_ADMIN' || rol === 'ADMIN_CLIENTE' || rol === 'PREVENCIONISTA'
}

/** H-08: quién administra la nómina y asigna personal a faenas. */
export function puedeGestionarNomina(rol: Rol): boolean {
  return rol === 'SUPER_ADMIN' || rol === 'ADMIN_CLIENTE'
}
