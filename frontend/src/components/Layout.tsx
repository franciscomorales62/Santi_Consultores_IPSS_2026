import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useApi } from '../api/ApiContext'
import { alCambiarCola, contarPendientes, sincronizar } from '../utils/colaSinConexion'
import { puedeSalir } from '../utils/avisoSalida'
import { actualizarCopia } from '../utils/copiaLocal'
import { LogoMarca } from './Iconos'
import { useAuth, useUsuario } from '../auth/AuthContext'
import { NOMBRE_ROL, puedeVer, seccionInicial, type Seccion } from '../auth/permissions'
import { MODO_DEMO } from '../api'

const MENU: { seccion: Seccion; ruta: string; texto: string }[] = [
  { seccion: 'tareas', ruta: '/tareas', texto: 'Tareas del día' },
  { seccion: 'dashboard', ruta: '/dashboard', texto: 'Cumplimiento' },
  { seccion: 'formatos', ruta: '/formatos', texto: 'Formatos' },
  { seccion: 'registros', ruta: '/registros', texto: 'Registros' },
  { seccion: 'empresas', ruta: '/empresas', texto: 'Clientes' },
  { seccion: 'usuarios', ruta: '/usuarios', texto: 'Usuarios' },
  { seccion: 'documentos', ruta: '/documentos', texto: 'Documentos' },
  { seccion: 'requisitos', ruta: '/requisitos', texto: 'Requisitos y alertas' },
  { seccion: 'calendario', ruta: '/calendario', texto: 'Calendario' },
  { seccion: 'cierre', ruta: '/cierre', texto: 'Cierre diario' },
  { seccion: 'faenas', ruta: '/faenas', texto: 'Faenas y nómina' },
  { seccion: 'bitacora', ruta: '/bitacora', texto: 'Bitácora' },
]

/** RF_16: muestra los registros guardados sin conexión y los envía al volver la señal. */
function IndicadorCola() {
  const api = useApi()
  const usuario = useUsuario()
  const { sinConexion, debeIngresar, pedirIngreso } = useAuth()
  const { pathname } = useLocation()
  const [pendientes, setPendientes] = useState(0)
  const [enLinea, setEnLinea] = useState(typeof navigator === 'undefined' ? true : navigator.onLine !== false)
  useEffect(() => {
    // B-06: solo se cuentan y se envían los registros de quien tiene la sesión abierta.
    let vigente = true
    const contar = () => { contarPendientes(usuario).then((n) => { if (vigente) setPendientes(n) }).catch(() => undefined) }
    // Al ingresar sin señal no hay sesión con el servidor: se envía cuando se recupera.
    const enviar = (soloPendientes = false) => {
      if (sinConexion) return
      sincronizar(api, usuario, () => vigente, (g) => !soloPendientes || g.estado !== 'ERROR').catch(() => undefined).finally(contar)
      actualizarCopia(api, usuario).catch(() => undefined)
    }
    const alVolver = () => { setEnLinea(true); enviar() }
    const alPerder = () => setEnLinea(false)
    contar()
    if (navigator.onLine !== false) enviar()
    const quitar = alCambiarCola(contar)
    // El servidor puede haber fallado sin que se perdiera la señal: el navegador no avisa cuando se recupera.
    const t = setInterval(() => { if (navigator.onLine !== false) enviar(true) }, 60 * 1000)
    window.addEventListener('online', alVolver)
    window.addEventListener('offline', alPerder)
    return () => { vigente = false; clearInterval(t); quitar(); window.removeEventListener('online', alVolver); window.removeEventListener('offline', alPerder) }
  }, [api, usuario, sinConexion])
  // No se interrumpe a quien está llenando un formulario: se le pide ingresar al salir de él.
  const llenando = /^\/tareas\/.|^\/registros\/negativa/.test(pathname)
  useEffect(() => { if (debeIngresar && !llenando) pedirIngreso() }, [debeIngresar, llenando, pedirIngreso])
  const conectado = enLinea && !sinConexion
  if (conectado && pendientes === 0) return null
  return (
    <span role="status"><Link to="/pendientes" className="chip-cola" style={{ textDecoration: 'none' }}
      title={`${conectado ? '' : 'Sin conexión: los registros se guardan en este dispositivo. '}Ver los registros sin enviar`}>
      {pendientes ? `${pendientes} sin enviar` : 'Sin conexión'}
    </Link></span>
  )
}

export function Layout() {
  const usuario = useUsuario()
  const { cerrarSesion, cambiarEmpresa } = useAuth()
  const opciones = usuario.empresas_disponibles ?? []
  const actual = opciones.find((o) => o.actual)?.seleccion ?? ''

  async function elegirEmpresa(seleccion: string) {
    if (!puedeSalir()) return
    const u = await cambiarEmpresa(seleccion)
    navigate(`/${seccionInicial(u.rol)}`, { replace: true })
  }
  const navigate = useNavigate()
  const { pathname } = useLocation()

  function salir() {
    if (!puedeSalir()) return
    cerrarSesion()
    navigate('/login', { replace: true })
  }

  return (
    <div className="app">
      <div className="franja">
        <span>Santi Consultores · Profesionales a tu medida</span>
        <span>Prevención · RRHH · Operaciones</span>
      </div>
      <header className="barra">
        <div className="marca">
          <LogoMarca variante="azul" />
          <span className="marca-app">SantiApp</span>
          {MODO_DEMO && <span className="chip-demo">Datos de prueba</span>}
          <IndicadorCola />
        </div>
        <nav className="menu" aria-label="Principal">
          {MENU.filter((m) => puedeVer(usuario.rol, m.seccion)).map((m) => (
            <NavLink key={m.ruta} to={m.ruta}>
              {m.texto}
            </NavLink>
          ))}
        </nav>
        <div className="perfil">
          <span className="avatar" aria-hidden>{usuario.nombre.charAt(0)}</span>
          <div>
            <strong>{usuario.nombre}</strong>
            <small>{NOMBRE_ROL[usuario.rol]}</small>
            {opciones.length > 1 && (
              <select className="selector-empresa" aria-label="Cambiar empresa" value={actual}
                onChange={(e) => elegirEmpresa(e.target.value)}>
                {opciones.map((o) => <option key={o.seleccion} value={o.seleccion}>{o.empresa}</option>)}
              </select>
            )}
          </div>
          <button className="btn btn-sec" onClick={salir}>
            Cerrar sesión
          </button>
        </div>
      </header>
      {/* key: cada cambio de ruta reinicia la animación de entrada */}
      <main className="contenido entrada" key={pathname}>
        <Outlet />
      </main>
    </div>
  )
}
