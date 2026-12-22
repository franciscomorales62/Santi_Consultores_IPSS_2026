import { useCallback, type CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { useApi } from '../api/ApiContext'
import { useUsuario } from '../auth/AuthContext'
import { useCarga } from '../hooks/useCarga'
import { NOMBRE_DEPTO } from '../utils/documentos'
import { avanceDiario, hoyIso, NOMBRE_FRECUENCIA, tareasDelDia, type EstadoTarea } from '../utils/formatos'

const TEXTO_ESTADO: Record<EstadoTarea, string> = {
  PENDIENTE: 'Pendiente', ATRASADA: 'Atrasada', HECHA: 'Realizada', A_DEMANDA: 'Cuando corresponda',
}

/** Se pide desde ayer: el día del dispositivo y el del servidor pueden no coincidir. */
const ayer = () => hoyIso(new Date(Date.now() - 24 * 60 * 60 * 1000))

/** App del supervisor: tareas del día (pauta, etapa 3). Solo muestra lo que el administrador publicó. */
export function Tareas() {
  const api = useApi()
  const usuario = useUsuario()
  const cargar = useCallback(
    () => Promise.all([api.listarFormatos(), api.listarRegistros(usuario, ayer()), api.listarServicios(usuario), api.calendario(hoyIso(), hoyIso()), api.listarReinducciones()]),
    [api, usuario],
  )
  const { datos, error, cargando } = useCarga(cargar)
  if (cargando) return <p className="cargando">Cargando…</p>
  if (error) return <p className="error">{error}</p>
  const [formatos, registros, servicios, eventos, reinducciones] = datos!
  // El prevencionista ve los formatos de Prevención; el supervisor, todos los publicados.
  const visibles = usuario.rol === 'PREVENCIONISTA' ? formatos.filter((f) => f.departamento === 'PRP') : formatos
  const tareas = tareasDelDia(visibles, eventos, registros, usuario)
  const variasFaenas = new Set(tareas.map((t) => t.programada?.servicio_id).filter(Boolean)).size > 1
  const avance = avanceDiario(tareas)
  const servicio = servicios.find((s) => s.id === usuario.servicio_id)
  const fecha = new Date().toLocaleDateString('es-CL', { weekday: 'long', day: 'numeric', month: 'long' })

  return (
    <section>
      <div className="hoy">
        <div>
          <span className="eyebrow">Tareas del día · {fecha}</span>
          <h1>Hola, {usuario.nombre.split(' ')[0]}</h1>
          {servicio && <p className="sub-claro">{servicio.nombre} · Mandante {servicio.mandante}</p>}
        </div>
        <div className="anillo" style={{ '--p': avance } as CSSProperties} aria-label={`Avance diario ${avance} por ciento`}>
          <span>{avance}%</span>
          <small>tareas hoy</small>
        </div>
      </div>

      {usuario.rol === 'SUPERVISOR' && servicios.length === 0 && (
        <p className="aviso aviso-error" role="alert">No tienes faenas asignadas. Pide al administrador que te asigne una para poder registrar.</p>
      )}

      {reinducciones.length > 0 && (
        <p className="aviso aviso-error" role="status">
          {reinducciones.length === 1 ? 'Hay 1 reinducción pendiente' : `Hay ${reinducciones.length} reinducciones pendientes`} por una prueba reprobada.{' '}
          <Link to="/capacitaciones">Ver capacitaciones</Link>
        </p>
      )}

      <ul className="tareas">
        {tareas.map((t, i) => (
          <li key={t.clave} className={`tarea tarea-${t.estado.toLowerCase()}`} style={{ '--i': i } as CSSProperties}>
            <Link to={`/tareas/${t.formato.id}${t.programada ? `?servicio=${t.programada.servicio_id}` : ''}`}>
              <span className="tarea-codigo">{t.formato.codigo}</span>
              <strong>{t.formato.nombre}</strong>
              <small>
                {NOMBRE_DEPTO[t.formato.departamento]} · {NOMBRE_FRECUENCIA[t.programada?.frecuencia ?? t.formato.frecuencia]}
                {(t.programada?.hora ?? t.formato.hora_limite) && ` · antes de las ${t.programada?.hora ?? t.formato.hora_limite}`}
                {variasFaenas && t.programada && ` · ${t.programada.servicio}`}
                {t.registrosHoy > 1 && ` · ${t.registrosHoy} registros hoy`}
              </small>
              <span className={`estado-tarea et-${t.estado.toLowerCase()}`}>{TEXTO_ESTADO[t.estado]}</span>
            </Link>
          </li>
        ))}
      </ul>
      {tareas.length === 0 && <p>No hay formatos publicados para tu servicio.</p>}
    </section>
  )
}
