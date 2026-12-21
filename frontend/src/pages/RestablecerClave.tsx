import { useEffect, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useApi } from '../api/ApiContext'

/** H-04 (RF_01 CA4): pantalla del enlace del correo para elegir una contraseña nueva. */
export function RestablecerClave() {
  const api = useApi()
  const [params] = useSearchParams()
  const solicitud = params.get('solicitud') ?? ''
  const [valido, setValido] = useState<boolean | null>(null)
  const [clave, setClave] = useState('')
  const [repetir, setRepetir] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [listo, setListo] = useState(false)

  useEffect(() => {
    api.verificarSolicitud(solicitud).then(() => setValido(true)).catch(() => setValido(false))
  }, [api, solicitud])

  async function enviar(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (clave !== repetir) return setError('Las contraseñas no coinciden')
    try {
      await api.restablecerClave(solicitud, clave)
      setListo(true)
    } catch (err) {
      setError((err as Error).message)
    }
  }

  return (
    <div className="pantalla-acceso simple">
      <form className="tarjeta acceso" onSubmit={enviar} noValidate>
        <span className="eyebrow">Acceso · Recuperación</span>
        <h1>Elige una contraseña nueva</h1>
        {valido === null && <p className="cargando">Verificando el enlace…</p>}
        {valido === false && <p className="error" role="alert">El enlace no es válido o ya venció. Pide uno nuevo.</p>}
        {listo && <p role="status">Contraseña actualizada. Ya puedes iniciar sesión.</p>}
        {valido && !listo && (
          <>
            <label>Contraseña nueva<input type="password" value={clave} onChange={(e) => setClave(e.target.value)} autoComplete="new-password" /></label>
            <label>Repite la contraseña<input type="password" value={repetir} onChange={(e) => setRepetir(e.target.value)} autoComplete="new-password" /></label>
            <p className="ayuda">Al menos 8 caracteres, con letras y números.</p>
            {error && <p className="error" role="alert">{error}</p>}
            <button className="btn btn-cta" type="submit">Guardar contraseña</button>
          </>
        )}
        <Link to={valido === false ? '/recuperar' : '/login'} className="enlace">
          {valido === false ? 'Pedir un enlace nuevo' : 'Volver al inicio de sesión'}
        </Link>
      </form>
    </div>
  )
}
