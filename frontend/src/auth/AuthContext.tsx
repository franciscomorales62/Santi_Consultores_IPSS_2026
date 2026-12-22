import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { ApiService, TokensSesion } from '../api/types'
import { CLAVE_SESION, EVENTO_SESION_VENCIDA } from '../api'
import { inactivo, registrarActividad, vigilarActividad } from './inactividad'
import type { OpcionEmpresa, Sesion, Usuario } from '../types'
import { empresasPorElegir } from '../api/types'

interface AuthValor {
  usuario: Usuario | null
  iniciarSesion(correo: string, clave: string, rutEmpresa?: string): Promise<Usuario>
  cerrarSesion(): void
  /** Por qué se cerró la sesión sin que la persona lo pidiera (se muestra en el ingreso). */
  motivoCierre: string | null
  /** Tras cambiar la clave inicial, la cuenta ya no queda marcada. */
  claveCambiada(tokens?: TokensSesion | void): void
  /** Cambia a otra empresa de la misma persona sin pedir la contraseña. */
  cambiarEmpresa(seleccion: string): Promise<Usuario>
  /** Empresas por elegir tras autenticarse (la persona trabaja en varias). Null si no hay elección pendiente. */
  empresasPendientes: OpcionEmpresa[] | null
  elegirEmpresa(seleccion: string): Promise<Usuario>
  cancelarEleccion(): void
  /** Tras autenticarse, la persona debe confirmar la empresa antes de entrar (pantalla /elegir-empresa). */
  eligiendoEmpresa: boolean
  pedirEleccion(): void
}

const AuthContext = createContext<AuthValor | null>(null)

function leerSesion(): Sesion | null {
  try {
    sessionStorage.removeItem('santiapp.sesion') // sesión de la versión anterior
    const raw = sessionStorage.getItem(CLAVE_SESION)
    const sesion = raw ? (JSON.parse(raw) as Sesion) : null
    // Una sesión sin la lista de empresas viene de una versión anterior: se vuelve a iniciar sesión.
    if (sesion && sesion.usuario.rol !== 'SUPER_ADMIN' && !sesion.usuario.empresas_disponibles) {
      sessionStorage.removeItem(CLAVE_SESION)
      return null
    }
    if (sesion && inactivo()) {
      sessionStorage.removeItem(CLAVE_SESION)
      return null
    }
    return sesion
  } catch {
    return null
  }
}

function guardarSesion(sesion: Sesion | null) {
  try {
    if (sesion) sessionStorage.setItem(CLAVE_SESION, JSON.stringify(sesion))
    else sessionStorage.removeItem(CLAVE_SESION)
  } catch {
    /* almacenamiento no disponible: la sesión vive solo en memoria */
  }
}

/** Refresh vigente: el adaptador HTTP lo reemplaza en cada renovación. */
function refreshGuardado(): string | undefined {
  try {
    return (JSON.parse(sessionStorage.getItem(CLAVE_SESION) ?? 'null') as Sesion | null)?.refresh
  } catch {
    return undefined
  }
}

export function AuthProvider({ api, children }: { api: ApiService; children: ReactNode }) {
  const [sesion, setSesion] = useState<Sesion | null>(leerSesion)
  // Credenciales ya verificadas mientras la persona elige empresa (solo en memoria, nunca en el almacenamiento).
  const [eligiendo, setEligiendo] = useState(false)
  const [pendiente, setPendiente] = useState<{ correo: string; clave: string; opciones: OpcionEmpresa[] } | null>(null)

  const [motivoCierre, setMotivoCierre] = useState<string | null>(null)

  const iniciarSesion = useCallback(
    async (correo: string, clave: string, rutEmpresa?: string) => {
      try {
        const nueva = await api.login(correo, clave, rutEmpresa)
        registrarActividad()
        setMotivoCierre(null)
        guardarSesion(nueva)
        setSesion(nueva)
        setPendiente(null)
        // Recién autenticado (cuenta de cliente): confirma la empresa en /elegir-empresa antes de entrar.
        // Se marca junto con la sesión para que ninguna redirección se adelante.
        setEligiendo(nueva.usuario.rol !== 'SUPER_ADMIN' && (nueva.usuario.empresas_disponibles?.length ?? 0) > 0)
        return nueva.usuario
      } catch (e) {
        const opciones = empresasPorElegir(e)
        if (opciones) setPendiente({ correo, clave, opciones })
        throw e
      }
    },
    [api],
  )

  const cerrarPor = useCallback((motivo: string | null) => {
    // H-19: el servidor deja el refresh en lista negra (si falla, la sesión local se cierra igual).
    // B-02: se revoca el token guardado, que puede haberse renovado después de iniciar sesión.
    const refresh = refreshGuardado()
    if (refresh) api.salir?.(refresh).catch(() => undefined)
    guardarSesion(null)
    setSesion(null)
    setEligiendo(false)
    setMotivoCierre(motivo)
  }, [api])
  const cerrarSesion = useCallback(() => cerrarPor(null), [cerrarPor])

  // RNF_04 (B-28): 30 minutos sin actividad de la persona cierran la sesión, aunque el panel siga consultando datos.
  const activa = sesion !== null
  useEffect(() => {
    if (!activa) return
    const alVencer = () => cerrarPor('Tu sesión venció. Vuelve a ingresar.')
    window.addEventListener(EVENTO_SESION_VENCIDA, alVencer)
    const dejar = vigilarActividad({
      alExpirar: () => cerrarPor('Cerramos tu sesión tras 30 minutos sin actividad. Vuelve a ingresar.'),
      renovar: () => { api.renovarSesion?.().catch(() => undefined) },
    })
    return () => { window.removeEventListener(EVENTO_SESION_VENCIDA, alVencer); dejar() }
  }, [activa, api, cerrarPor])

  const claveCambiada = useCallback((tokens?: TokensSesion | void) => {
    setSesion((s) => {
      if (!s) return s
      // Conserva el token que haya renovado el adaptador HTTP.
      const actual = leerSesion() ?? s
      const nueva = { ...actual, ...(tokens ?? {}), usuario: { ...s.usuario, debe_cambiar_clave: false } }
      guardarSesion(nueva)
      return nueva
    })
  }, [])


  const cambiarEmpresa = useCallback(
    async (seleccion: string) => {
      const nueva = await api.cambiarEmpresa(seleccion)
      const anterior = refreshGuardado()
      guardarSesion(nueva)
      setSesion(nueva)
      if (anterior && anterior !== nueva.refresh) api.salir?.(anterior).catch(() => undefined)
      return nueva.usuario
    },
    [api],
  )

  const elegirEmpresa = useCallback(
    async (seleccion: string) => {
      let u: Usuario
      if (pendiente) {
        // Varias cuentas con la misma clave: se entra con la elegida.
        u = await iniciarSesion(pendiente.correo, pendiente.clave, seleccion)
      } else if (sesion) {
        const opcion = sesion.usuario.empresas_disponibles?.find((o) => o.seleccion === seleccion)
        u = opcion?.actual ? sesion.usuario : await cambiarEmpresa(seleccion)
      } else {
        throw new Error('Vuelve a iniciar sesión')
      }
      setEligiendo(false)
      return u
    },
    [pendiente, sesion, iniciarSesion, cambiarEmpresa],
  )
  const cancelarEleccion = useCallback(() => {
    setPendiente(null)
    setEligiendo(false)
  }, [])
  const pedirEleccion = useCallback(() => setEligiendo(true), [])

  const valor = useMemo(
    () => ({
      usuario: sesion?.usuario ?? null, iniciarSesion, cerrarSesion, motivoCierre, claveCambiada, cambiarEmpresa,
      empresasPendientes: pendiente?.opciones ?? (eligiendo ? sesion?.usuario.empresas_disponibles ?? null : null),
      elegirEmpresa, cancelarEleccion, eligiendoEmpresa: eligiendo, pedirEleccion,
    }),
    [sesion, iniciarSesion, cerrarSesion, motivoCierre, claveCambiada, cambiarEmpresa, pendiente, eligiendo, elegirEmpresa, cancelarEleccion, pedirEleccion],
  )
  return <AuthContext.Provider value={valor}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthValor {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth debe usarse dentro de AuthProvider')
  return ctx
}

/** Para pantallas que ya están protegidas por RutaProtegida. */
export function useUsuario(): Usuario {
  const { usuario } = useAuth()
  if (!usuario) throw new Error('No hay sesión activa')
  return usuario
}
