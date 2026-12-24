// RF_16 (B-24): lo necesario para abrir la app sin señal, guardado y cifrado en el dispositivo.
//  - "acceso": los datos de la cuenta, cifrados con su contraseña. Permite ingresar sin señal; la contraseña no se guarda.
//  - "datos": charla, asistencia, nómina, faenas y tareas de los próximos días, cifrados con la clave de la cuenta.
import { ApiError, type ApiService } from '../api/types'
import type { EventoCalendario, Formato, RegistroResumen, Servicio, Sesion, Trabajador, Usuario } from '../types'
import { aBase64, cifrarCon, claveDesdeContrasena, descifrarCon, desdeBase64, cifrar, descifrar, type DatosProtegidos } from './cifradoLocal'
import { crearAlmacen } from './almacenLocal'
import type { ResumenPendiente } from './colaSinConexion'
import { hoyIso, horaActual, tareasCumplidas } from './formatos'

/** Formatos que se pueden llenar partiendo sin señal (RF_16 CA1): charla diaria y asistencia. */
export const FORMATOS_SIN_SENAL = ['SC-PRP-CHA-01', 'SC-RRHH-ASI-01']
/** Días que sirve la copia desde el último ingreso o actualización con señal. */
export const DIAS_SIN_SENAL = 7
const DIA = 24 * 60 * 60 * 1000

interface Copia {
  id: string
  /** Huella del correo: sirve para encontrar la cuenta sin dejar el correo a la vista. */
  correo?: string
  sal?: string
  iv: string
  cifrado: string
  guardado: string
}
export interface CopiaLocal {
  formatos: Formato[]
  trabajadores: Trabajador[]
  servicios: Servicio[]
  eventos: EventoCalendario[]
  guardado: string
}

const almacen = crearAlmacen<Copia>('santiapp-copia', 'copia', 'id')
const vigente = (c: Copia) => Date.now() - Date.parse(c.guardado) < DIAS_SIN_SENAL * DIA
const conCifrado = () => !!globalThis.crypto?.subtle
/** Quienes llenan charla y asistencia. */
const usaTerreno = (u: Usuario) => u.rol === 'SUPERVISOR' || u.rol === 'PREVENCIONISTA'

async function huellaCorreo(correo: string): Promise<string> {
  return aBase64(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(correo.trim().toLowerCase()))))
}

/** Llave de una persona en este ingreso. No permite recuperar la contraseña. */
export interface LlaveAcceso { correo: string; sal: string; llave: CryptoKey }

export async function crearLlave(correo: string, clave: string): Promise<LlaveAcceso | null> {
  if (!conCifrado()) return null
  const sal = crypto.getRandomValues(new Uint8Array(16))
  return { correo: await huellaCorreo(correo), sal: aBase64(sal), llave: await claveDesdeContrasena(clave, sal) }
}

/** Deja la cuenta lista para ingresar sin señal en este dispositivo. */
export async function guardarAcceso(l: LlaveAcceso, usuario: Usuario): Promise<void> {
  if (!usaTerreno(usuario) || usuario.debe_cambiar_clave) return
  await almacen.poner({ id: `acceso:${usuario.id}`, correo: l.correo, sal: l.sal, guardado: new Date().toISOString(), ...(await cifrarCon(usuario, l.llave)) })
}

/** Ingreso sin señal: abre la copia con la contraseña. La sesión no tiene token; para enviar hay que volver a conectarse. */
export async function abrirSinSenal(correo: string, clave: string, seleccion?: string): Promise<Sesion> {
  const sinCopia = new ApiError('Sin señal. Para ingresar sin conexión, primero entra una vez con señal en este dispositivo.', 0)
  if (!conCifrado()) throw sinCopia
  const huella = await huellaCorreo(correo)
  const copias = (await almacen.todos()).filter((c) => c.correo === huella && c.sal && vigente(c))
  if (!copias.length) throw sinCopia
  const usuarios: Usuario[] = []
  for (const c of copias) {
    try {
      usuarios.push(await descifrarCon<Usuario>(c, await claveDesdeContrasena(clave, desdeBase64(c.sal!))))
    } catch {
      /* otra contraseña */
    }
  }
  if (!usuarios.length) throw new ApiError('Credenciales no válidas.', 401)
  const opcion = (u: Usuario) => u.empresas_disponibles?.find((o) => o.actual)
  const elegido = seleccion ? usuarios.find((u) => opcion(u)?.seleccion === seleccion) : usuarios.length === 1 ? usuarios[0] : undefined
  if (elegido) return { token: '', usuario: elegido, sin_conexion: true }
  const empresas = usuarios.map(opcion).filter((o) => o !== undefined)
  throw new ApiError('Elige la empresa a la que quieres ingresar.', 409, { codigo: 'elegir_empresa', empresas })
}

/** Actualiza la copia cuando hay señal. Sin HTTPS no se guarda, porque quedaría sin cifrar. */
export async function actualizarCopia(api: ApiService, u: Usuario, forzar = false): Promise<void> {
  if (!api.admiteSinConexion || !usaTerreno(u) || !u.clave_local || !conCifrado()) return
  const previa = await almacen.leer(`datos:${u.id}`)
  if (!forzar && previa && Date.now() - Date.parse(previa.guardado) < 10 * 60 * 1000) return
  const momento = Date.now()
  const [formatos, trabajadores, servicios, eventos] = await Promise.all([
    api.listarFormatos(), api.listarTrabajadores(u), api.listarServicios(u), api.calendario(hoyIso(), hoyIso(new Date(momento + (DIAS_SIN_SENAL - 1) * DIA)))])
  const datos: CopiaLocal = {
    formatos: formatos.filter((f) => FORMATOS_SIN_SENAL.includes(f.codigo) && f.estado === 'PUBLICADO').map((f) => ({ ...f, versiones: f.versiones.slice(-1) })),
    trabajadores: trabajadores.filter((t) => t.activo !== false),
    servicios, eventos: eventos.filter((e) => FORMATOS_SIN_SENAL.includes(e.codigo)), guardado: new Date(momento).toISOString(),
  }
  await almacen.poner({ id: `datos:${u.id}`, guardado: datos.guardado, ...(await cifrar(datos, u.clave_local)) } as Copia)
}

export async function leerCopia(u: Usuario): Promise<CopiaLocal | null> {
  try {
    const c = await almacen.leer(`datos:${u.id}`)
    return c && vigente(c) ? await descifrar<CopiaLocal>(c as DatosProtegidos<CopiaLocal>, u.clave_local) : null
  } catch {
    return null
  }
}

/** Tareas de hoy según la copia: lo que espera en el dispositivo ya cuenta como hecho. */
export function tareasSinSenal(copia: CopiaLocal, pendientes: ResumenPendiente[], u: Usuario, ahora = new Date()) {
  const hoy = hoyIso(ahora)
  const hechos = pendientes.filter((p) => p.fecha === hoy)
  const registros = hechos.map((p, i) => ({
    id: -1 - i, formato_id: p.formato_id, codigo: p.codigo, version: 0, empresa_id: u.empresa_id ?? 0, servicio_id: p.servicio_id, usuario_id: u.id, estado: 'ENVIADO' as const,
    automaticos: { fecha: p.fecha, hora: p.hora, usuario: u.nombre, dispositivo: '', version_formato: 0, gps: null },
  })) satisfies RegistroResumen[]
  const deHoy = copia.eventos.filter((e) => e.fecha === hoy)
  const cumplidas = tareasCumplidas(deHoy.filter((e) => e.estado !== 'CUMPLIDA').map((e) => ({ ...e, id: e.tarea_id })), hechos)
  const eventos = deHoy.map((e): EventoCalendario => ({
    ...e, estado: e.estado === 'CUMPLIDA' || cumplidas.has(e.tarea_id) ? 'CUMPLIDA'
      : e.hora <= horaActual(ahora) ? 'ATRASADA' : 'PENDIENTE' }))
  return { registros, eventos }
}
