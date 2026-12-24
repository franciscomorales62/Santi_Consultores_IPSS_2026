import type { ApiService } from '../types'
import { ApiError, datosDeFormato } from '../types'
import type {
  Alerta, Campo, Carpeta, Documento, Empresa, EmpresaInput, EntradaBitacora, EventoCalendario, Formato, Registro, RequisitoCatalogo, RequisitoInput, TareaProgramada, Usuario,
  UsuarioInput, Asignacion, CambioEstado, Capacitacion, CierreDiario, Reinduccion, ResolucionNegativa, ResultadoPrueba, Servicio, Trabajador,
} from '../../types'
import {
  puedeAccederEmpresa, puedeCargarDocumentos, puedeCrearCapacitaciones, puedeGestionarCarpetas, puedeGestionarFaenas, puedeGestionarNomina, puedeGestionarUsuarios, puedeObservar, puedeValidar,
  rolesAsignables,
} from '../../auth/permissions'
import { MAX_ARCHIVOS_LOTE, validarArchivo } from '../../utils/archivos'
import { formatearRut, limpiarRut, validarRut } from '../../utils/rut'
import { agregarVersion, PATRON_CODIGO, validarConfiguracion, versionActual } from '../../utils/constructor'
import { semaforo } from '../../utils/cumplimiento'
import { conCapacitacion, pideCapacitacion, preguntasSinRespuesta, resultadosPrueba, sinRespuestas } from '../../utils/capacitacion'
import { CODIGO_NEGATIVA, horaActual, hoyIso, tareasCumplidas } from '../../utils/formatos'
import { validarRegistro as validarValores } from '../../utils/validacion'
import {
  CLAVE_DEMO, CLAVE_INICIAL, documentosIniciales, empresasIniciales, serviciosIniciales, trabajadoresIniciales, usuariosIniciales,
} from './data'
import { calcular, cumple, estadoYVence, panel, requisitosConEstado, sumarDias, vigenciaDe, type DatosCalculo } from './cumplimiento'
import { capacitacionDemo, carpetasIniciales, formatosIniciales } from './formatos'

/** Implementación en memoria del contrato de la API, para pruebas sin backend. */
export function crearMockApi(retardoMs = 250): ApiService {
  let empresas: Empresa[] = empresasIniciales.map((e) => ({ ...e }))
  let usuarios: Usuario[] = usuariosIniciales.map((u) => ({ ...u }))
  // Sesión de la demo: cuenta actual y cuentas de la misma persona verificadas con la clave.
  let sesionActual = 0
  let cuentasVerificadas: number[] = []
  const seleccionDe = (u: Usuario) => (u.empresa_id === null ? 'SANTI' : limpiarRut(empresas.find((e) => e.id === u.empresa_id)?.rut ?? ''))
  const opcionDe = (u: Usuario) => {
    const e = empresas.find((x) => x.id === u.empresa_id)
    return { seleccion: seleccionDe(u), empresa: e?.nombre ?? 'Santi Consultores', rut: e?.rut ?? '' }
  }
  function sesionDe(u: Usuario, verificadas: number[]) {
    sesionActual = u.id
    cuentasVerificadas = [...new Set([u.id, ...verificadas])]
    const disponibles = usuarios.filter((x) => cuentasVerificadas.includes(x.id)).map((x) => ({ ...opcionDe(x), actual: x.id === u.id }))
    return { token: `mock-token-${u.id}`, usuario: { ...u, empresas_disponibles: disponibles } }
  }
  let carpetas: Carpeta[] = carpetasIniciales.map((c) => ({ ...c, empresa_id: null }))
  /** Intentos fallidos de inicio de sesión por usuario (RF_01: bloqueo de 15 min tras 5 fallos). */
  const intentos = new Map<number, { fallidos: number; bloqueadoHasta: number }>()
  let formatos: Formato[] = formatosIniciales()
  let registros: Registro[] = []
  // Copias editables (H-08: faenas y nómina se administran desde la plataforma).
  const servicios = serviciosIniciales.map((x) => ({ ...x }))
  const trabajadores = trabajadoresIniciales.map((x) => ({ ...x }))
  const documentos: Documento[] = documentosIniciales().map((d) => ({
    ...d, trabajadores: trabajadores.filter((t) => t.empresa_id === d.empresa_id && t.nombre === d.trabajador).map(({ id, nombre }) => ({ id, nombre })),
  }))
  const asignaciones: Asignacion[] = usuarios.filter((u) => u.servicio_id && (u.rol === 'SUPERVISOR' || u.rol === 'PREVENCIONISTA'))
    .map((u, i) => ({ id: i + 1, usuario_id: u.id, servicio_id: u.servicio_id!, usuario: u.nombre, servicio: servicios.find((s) => s.id === u.servicio_id)?.nombre }))
  /** RF_02 CA4: el supervisor (y el prevencionista con asignación) trabaja solo con sus faenas. */
  const limitado = (u: Usuario) => u.rol === 'SUPERVISOR' || (u.rol === 'PREVENCIONISTA' && asignaciones.some((a) => a.usuario_id === u.id))
  const faenaVisible = (u: Usuario, id: number) => puedeAccederEmpresa(u, empresaDeServicio(id))
    && (!limitado(u) || asignaciones.some((a) => a.usuario_id === u.id && a.servicio_id === id))
  const fichasDe = (u: Usuario) => trabajadores.filter((t) => t.empresa_id === u.empresa_id && limpiarRut(t.rut) === limpiarRut(u.rut ?? '')).map((t) => t.id)
  /** Datos de faena y trabajadores de una carga, con los nombres que muestra la lista. */
  const vinculosDocumento = (u: Usuario, empresaId: number, d: { servicio_id?: number | null; trabajadores_ids?: number[] }) => {
    if (d.servicio_id && empresaDeServicio(d.servicio_id) !== empresaId) throw new ApiError('El servicio no pertenece a la empresa', 400)
    if (d.servicio_id && !faenaVisible(u, d.servicio_id)) throw new ApiError('No tienes asignada esa faena', 403)
    const ids = d.trabajadores_ids ?? []
    const fichas = trabajadores.filter((t) => ids.includes(t.id) && t.empresa_id === empresaId && faenaVisible(u, t.servicio_id))
    if (fichas.length !== ids.length) throw new ApiError('Hay trabajadores que no pertenecen a la nómina de tus faenas', 400)
    return { servicio_id: d.servicio_id ?? null, servicio: servicios.find((s) => s.id === d.servicio_id)?.nombre ?? null, por_asignar: false,
      trabajador: fichas.map((t) => t.nombre).join(', ') || '—', trabajadores: fichas.map(({ id, nombre }) => ({ id, nombre })) }
  }
  const cierres: CierreDiario[] = []
  // RF_09 y RF_15
  const capacitaciones: Capacitacion[] = [1, 2].map((empresa_id, i) => ({ ...structuredClone(capacitacionDemo), id: i + 1, empresa_id, activa: true, autor: 'Santi Consultores', creado: new Date().toISOString() }))
  const resoluciones = new Map<number, ResolucionNegativa>()
  const vistaCapacitacion = (c: Capacitacion): Capacitacion => ({ ...c, preguntas: preguntasSinRespuesta(c.preguntas) })
  function capacitacionPropia(id: number) {
    const u = usuarioActual()
    if (!puedeCrearCapacitaciones(u.rol)) throw new ApiError('Tu rol no puede crear capacitaciones', 403)
    const c = capacitaciones.find((x) => x.id === id && puedeAccederEmpresa(u, x.empresa_id))
    if (!c) throw new ApiError('Capacitación no encontrada', 404)
    return c
  }
  /** RF_09 CA3: la última prueba de cada persona por tema; pendiente mientras esté reprobada. */
  function reinducciones(u: Usuario): Reinduccion[] {
    const ultimas = new Map<string, { r: Registro; p: ResultadoPrueba; t: Trabajador; tema: string }>()
    for (const r of registros.filter((x) => x.estado !== 'RECHAZADO')) {
      for (const p of Object.values(r.resultado ?? {})) {
        const t = trabajadores.find((x) => x.id === Number(p.trabajador_id ?? r.valores.trabajador))
        const tema = r.tema ?? String(r.valores.tema ?? '')
        if (t && t.activo !== false && faenaVisible(u, t.servicio_id)) ultimas.set(`${t.id}:${tema.trim().toLowerCase()}`, { r, p, t, tema })
      }
    }
    return [...ultimas.values()].filter((x) => !x.p.aprobado).map(({ r, p, t, tema }) => ({
      empresa_id: r.empresa_id, trabajador_id: t.id, trabajador: t.nombre, servicio_id: t.servicio_id, tema, puntaje: p.puntaje, registro_id: r.id,
      fecha: r.automaticos.fecha, capacitacion_id: capacitaciones.find((c) => c.activa && c.empresa_id === r.empresa_id
        && c.tema.trim().toLowerCase() === tema.trim().toLowerCase())?.id ?? null }))
  }

  // RF_07, RF_12 y RF_13 (datos de la demo sin backend)
  const idsParticipantes = (campos: Campo[], valores: Registro['valores']) => campos.flatMap((c) => {
    const v = valores[c.id]
    if (c.tipo === 'trabajador') return v ? [Number(v)] : []
    if (c.tipo !== 'tabla' || !Array.isArray(v)) return []
    const cols = (c.columnas ?? []).filter((x) => x.tipo === 'trabajador')
    return (v as Record<string, unknown>[]).flatMap((fila) => cols.map((x) => Number(fila[x.id]))).filter(Boolean)
  })
  const camposDe = (r: Registro) => formatos.find((f) => f.id === r.formato_id)?.versiones.find((v) => v.version === r.version)?.campos ?? []
  /** Cada trabajador ve su resultado, no el de los demás. */
  const resultadoPara = (u: Usuario, r: Registro) => (u.rol !== 'TRABAJADOR' ? r.resultado : Object.fromEntries(
    Object.entries(r.resultado ?? {}).filter(([, p]) => !p.trabajador_id || fichasDe(u).includes(p.trabajador_id))))
  /** RF_08 CA4: el registro queda en los documentos de quienes participaron. */
  const participantes = (campos: Campo[], r: Pick<Registro, 'valores' | 'servicio_id'>) => {
    const fichas = trabajadores.filter((t) => idsParticipantes(campos, r.valores).includes(t.id))
    return { trabajador: fichas.map((t) => t.nombre).join(', ') || '—', trabajadores: fichas.map(({ id, nombre }) => ({ id, nombre })),
      servicio_id: r.servicio_id || null, servicio: servicios.find((s) => s.id === r.servicio_id)?.nombre ?? null }
  }
  const documentoDe = new Map<number, number>()
  const diaDe = (r: Registro) => r.fecha_jornada ?? r.automaticos.fecha
  /** B-08: un registro rechazado no da la tarea por hecha. */
  const cumplida = (t: TareaProgramada, dia: string) => tareasCumplidas(tareas.filter((x) => ocurreEl(x, dia)),
    registros.filter((r) => r.estado !== 'RECHAZADO' && diaDe(r) === dia)).has(t.id)
  /** G-05: desde qué día dejó de exigirse cada tarea quitada. */
  const quitadas = new Map<number, string>()
  const usuarioActual = () => usuarios.find((u) => u.id === sesionActual) ?? usuarios[0]
  const lunes = (() => { const d = new Date(); const dia = (d.getDay() + 6) % 7; return sumarDias(d.toISOString().slice(0, 10), -dia) })()
  const empresaDeServicio = (id: number) => servicios.find((s) => s.id === id)?.empresa_id ?? -1
  const ocurreEl = (t: TareaProgramada, dia: string) => {
    if (dia < t.fecha_inicio || (t.fecha_fin && dia > t.fecha_fin) || dia >= (quitadas.get(t.id) ?? '9999')) return false
    if (t.frecuencia === 'UNICA') return dia === t.fecha_inicio
    if (t.frecuencia === 'SEMANAL') return new Date(dia + 'T12:00:00Z').getUTCDay() === new Date(t.fecha_inicio + 'T12:00:00Z').getUTCDay()
    return true
  }
  const requisitos: RequisitoCatalogo[] = [
    ['Certificado F30 de antecedentes laborales', 'F30'], ['Póliza de seguro de accidentes (Ley 16.744)', 'Seguro'],
    ['Reglamento interno de orden, higiene y seguridad', 'RIOHS'],
  ].map(([nombre, tipo], i) => ({ id: i + 1, empresa_id: 1, mandante: 'Minera Andina Demo', nombre, tipo_documento: tipo, departamento: 'ADM' as const,
    alcance: 'EMPRESA' as const, obligatorio: true, vigencia_dias: null, dias_aviso: 30, activo: true }))
  /** Lo que `u` puede ver, para el cálculo único de cumplimiento. */
  const datosDe = (u: Usuario): DatosCalculo => ({
    hoy: hoyIso(), empresas: empresas.filter((e) => puedeAccederEmpresa(u, e.id)).map((e) => e.id), requisitos, servicios,
    documentos: documentos.filter((d) => documentoVisible(u, d)),
    trabajadores: trabajadores.filter((t) => (u.rol === 'TRABAJADOR' ? fichasDe(u).includes(t.id) : faenaVisible(u, t.servicio_id))),
    revision: (id) => registros.find((r) => documentoDe.get(r.id) === id)?.estado,
  })
  const documentoVisible = (u: Usuario, d: Documento) => puedeAccederEmpresa(u, d.empresa_id) && (u.rol === 'TRABAJADOR'
    ? !!d.trabajadores?.some((t) => fichasDe(u).includes(t.id))
    : !limitado(u) || (d.servicio_id ? faenaVisible(u, d.servicio_id) : !d.trabajadores?.length
      || d.trabajadores.some((x) => trabajadores.some((t) => t.id === x.id && faenaVisible(u, t.servicio_id)))))
  const cambios: (CambioEstado & { clave: string; requisito_id: number | null; empresa_id: number; documento_id: number | null })[] = []
  /** RF_07 CA9: anota los estados que cambiaron con la última acción. */
  function anotarCambios() {
    const todos: Usuario = { ...usuarios[0], rol: 'SUPER_ADMIN', empresa_id: null }
    for (const i of calcular(datosDe(todos)).exigidos) {
      const previo = cambios.findLast((c) => c.clave === i.clave)
      if (previo?.nuevo === i.estado && previo.documento_id === i.documento_id) continue
      cambios.push({ id: cambios.length + 1, fecha: new Date().toISOString(), clave: i.clave, requisito_id: i.requisito_id, empresa_id: i.empresa_id,
        trabajador: i.trabajador_id ? i.trabajador : null, documento_id: i.documento_id, documento: documentos.find((d) => d.id === i.documento_id)?.nombre ?? null,
        anterior: previo?.nuevo ?? null, nuevo: i.estado, responsable: usuarios.find((u) => u.id === sesionActual)?.nombre ?? 'Proceso automático' })
    }
  }
  function validarRequisito(u: Usuario, d: RequisitoInput, id?: number) {
    if (u.rol !== 'SUPER_ADMIN' && u.rol !== 'ADMIN_CLIENTE') throw new ApiError('Tu rol no puede definir requisitos', 403)
    if (d.base_legal && u.rol !== 'SUPER_ADMIN') throw new ApiError('Solo Santi Consultores define la base legal común', 403)
    if (!d.base_legal && !puedeAccederEmpresa(u, d.empresa_id)) throw new ApiError('No tienes acceso a esa empresa', 403)
    const datos = { ...d, empresa_id: d.base_legal ? null : d.empresa_id, mandante: d.base_legal ? '' : d.mandante.trim(), nombre: d.nombre.trim(), tipo_documento: d.tipo_documento.trim() }
    if (!datos.nombre || !datos.tipo_documento || (!d.base_legal && !datos.mandante)) {
      throw new ApiError(d.base_legal ? 'Indica el nombre y el tipo de documento' : 'Indica mandante, nombre y tipo de documento', 400)
    }
    if (!(d.dias_aviso >= 1 && d.dias_aviso <= 365)) throw new ApiError('Los días de aviso deben estar entre 1 y 365', 400)
    if (d.vigencia_dias !== null && !(d.vigencia_dias >= 1 && d.vigencia_dias <= 3650)) throw new ApiError('La vigencia debe estar entre 1 y 3650 días', 400)
    const previo = requisitos.find((r) => r.id !== id && r.empresa_id === datos.empresa_id && r.mandante.toLowerCase() === datos.mandante.toLowerCase()
      && r.tipo_documento.toLowerCase() === datos.tipo_documento.toLowerCase())
    if (previo && (previo.activo || id)) throw new ApiError('Ese mandante ya exige ese tipo de documento', 400)
    const { base_legal: _, ...resto } = datos
    return { resto, previo }
  }
  const conEstado = (u: Usuario, id: number) => requisitosConEstado(datosDe(u)).find((r) => r.id === id)!
  const bitacora: EntradaBitacora[] = []
  function auditar(accion: string, objeto: string, detalle: string, empresaId: number | null) {
    const u = usuarios.find((x) => x.id === sesionActual)
    bitacora.push({ id: bitacora.length + 1, fecha: new Date().toISOString(), empresa_id: empresaId, usuario: u?.nombre ?? 'anónimo',
      rol: u?.rol ?? '', accion, objeto, objeto_id: '', detalle })
  }
  const tareas: TareaProgramada[] = formatos.filter((f) => f.estado === 'PUBLICADO').slice(0, 3).map((f, i) => ({
    id: i + 1, servicio_id: serviciosIniciales[0].id, servicio: serviciosIniciales[0].nombre, formato_id: f.id, codigo: f.codigo,
    formato: f.nombre, frecuencia: 'DIARIA', fecha_inicio: lunes, fecha_fin: null, hora: f.hora_limite ?? '09:00', responsable: 'SUPERVISOR',
    cargos: [], procedimiento: '', documentos: [], documentos_faltantes: [],
  }))
  /** RF_13 CA2: documentos que pide una tarea y no están vigentes en la faena ni en la empresa. */
  const faltantes = (t: TareaProgramada) => {
    const x = datosDe({ ...usuarios[0], rol: 'SUPER_ADMIN', empresa_id: null })
    return t.documentos.filter((tipo) => !x.documentos.some((d) => d.empresa_id === empresaDeServicio(t.servicio_id) && (!d.servicio_id || d.servicio_id === t.servicio_id)
      && (d.tipo ?? '').trim().toLowerCase() === tipo.trim().toLowerCase() && cumple(estadoYVence(d, x, vigenciaDe(d, x))[0])))
  }
  const conFaltantes = (t: TareaProgramada) => ({ ...t, documentos_faltantes: faltantes(t) })

  const esperar = <T>(valor: T): Promise<T> =>
    new Promise((resolve) => setTimeout(() => resolve(structuredClone(valor)), retardoMs))

  const buscarFormato = (id: number) => {
    const f = formatos.find((x) => x.id === id)
    if (!f) throw new ApiError('Formato no encontrado', 404)
    return f
  }
  const reemplazar = (f: Formato) => {
    formatos = formatos.map((x) => (x.id === f.id ? f : x))
    return esperar(f)
  }

  function validarEmpresa(datos: EmpresaInput, idActual?: number) {
    if (!datos.nombre.trim()) throw new ApiError('El nombre es obligatorio', 400)
    if (!validarRut(datos.rut)) throw new ApiError('El RUT no es válido', 400)
    const repetido = empresas.some((e) => limpiarRut(e.rut) === limpiarRut(datos.rut) && e.id !== idActual)
    if (repetido) throw new ApiError('Ya existe una empresa con ese RUT', 400)
  }

  function validarUsuario(solicitante: Usuario, d: UsuarioInput, idActual?: number) {
    if (!puedeGestionarUsuarios(solicitante.rol)) throw new ApiError('Tu rol no puede gestionar usuarios', 403)
    if (!rolesAsignables(solicitante.rol).includes(d.rol)) throw new ApiError('No puedes asignar ese rol', 403)
    if (solicitante.rol !== 'SUPER_ADMIN' && d.empresa_id !== solicitante.empresa_id) throw new ApiError('Solo puedes gestionar usuarios de tu empresa', 403)
    if ((d.rol === 'SUPER_ADMIN') !== (d.empresa_id === null)) throw new ApiError('Solo el super administrador no pertenece a una empresa', 400)
    if (!d.nombre.trim()) throw new ApiError('Indica el nombre', 400)
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.correo.trim())) throw new ApiError('Correo no válido', 400)
    if (!validarRut(d.rut)) throw new ApiError('El RUT de la persona no es válido', 400)
    const misma = usuarios.filter((u) => u.empresa_id === d.empresa_id && u.id !== idActual)
    if (misma.some((u) => u.rut && limpiarRut(u.rut) === limpiarRut(d.rut))) throw new ApiError('Ya existe un usuario con ese RUT en la empresa', 400)
    if (misma.some((u) => u.correo === d.correo.trim().toLowerCase())) throw new ApiError('Ya existe un usuario con ese correo en la empresa', 400)
  }

  function carpetaRepetida(nombre: string, departamento: Carpeta['departamento'], empresaId: number, idActual?: number) {
    return carpetas.some((c) => c.id !== idActual && c.departamento === departamento
      && (c.empresa_id === null || c.empresa_id === empresaId) && c.nombre.toLowerCase() === nombre.toLowerCase())
  }

  /** Las carpetas base solo las modifica el super administrador; las propias, también el administrador de esa empresa. */
  function carpetaEditable(usuario: Usuario, id: number, empresaId: number) {
    const c = carpetas.find((x) => x.id === id)
    if (!c) throw new ApiError('Carpeta no encontrada', 404)
    if (!puedeGestionarCarpetas(usuario.rol) || !puedeAccederEmpresa(usuario, empresaId)) throw new ApiError('Tu rol no puede gestionar carpetas', 403)
    if (c.empresa_id === null ? usuario.rol !== 'SUPER_ADMIN' : c.empresa_id !== empresaId) {
      throw new ApiError('Esta carpeta es parte de la estructura base; solo Santi Consultores puede modificarla', 403)
    }
    return c
  }

  function validarCodigo(codigo: string, idActual?: number) {
    if (!PATRON_CODIGO.test(codigo)) throw new ApiError('Código inválido: use SC-[ÁREA]-[TIPO]-[N°]', 400)
    if (formatos.some((f) => f.codigo === codigo && f.id !== idActual)) throw new ApiError('Ya existe un formato con ese código', 400)
  }

  return {
    async login(correo, clave, rutEmpresa) {
      const incorrecto = new ApiError('Correo o contraseña incorrectos', 401)
      const c = correo.trim().toLowerCase()
      const claveDe = (u: Usuario) => (u.debe_cambiar_clave ? CLAVE_INICIAL : CLAVE_DEMO)
      const candidatas = usuarios.filter((u) => u.correo === c && u.activo !== false)
      let usuario: Usuario | undefined
      if (rutEmpresa) {
        usuario = candidatas.find((u) => seleccionDe(u) === (rutEmpresa === 'SANTI' ? 'SANTI' : limpiarRut(rutEmpresa)))
      } else if (candidatas.length > 1) {
        // Ingreso con correo y clave: si la persona está en varias empresas, elige una.
        const validas = candidatas.filter((u) => clave === claveDe(u))
        if (validas.length > 1) {
          throw new ApiError('Elige la empresa a la que quieres ingresar.', 409, { codigo: 'elegir_empresa', empresas: validas.map(opcionDe) })
        }
        usuario = validas[0] ?? candidatas[0]
      } else {
        usuario = usuarios.find((u) => u.correo === c)
      }
      if (!usuario) throw incorrecto
      const ahora = Date.now()
      const reg = intentos.get(usuario.id) ?? { fallidos: 0, bloqueadoHasta: 0 }
      if (reg.bloqueadoHasta > ahora) {
        throw new ApiError('Cuenta bloqueada temporalmente por intentos fallidos. Intenta nuevamente en 15 minutos.', 423)
      }
      const claveValida = usuario.debe_cambiar_clave ? clave === CLAVE_INICIAL : clave === CLAVE_DEMO
      if (!claveValida || usuario.activo === false) {
        reg.fallidos = reg.bloqueadoHasta && reg.bloqueadoHasta <= ahora ? 1 : reg.fallidos + 1
        reg.bloqueadoHasta = reg.fallidos >= 5 ? ahora + 15 * 60 * 1000 : 0
        intentos.set(usuario.id, reg)
        if (reg.bloqueadoHasta) throw new ApiError('Cuenta bloqueada temporalmente por intentos fallidos. Intenta nuevamente en 15 minutos.', 423)
        throw incorrecto
      }
      intentos.delete(usuario.id)
      return esperar(sesionDe(usuario, usuarios.filter((u) => u.correo === c && clave === claveDe(u)).map((u) => u.id)))
    },

    async cambiarEmpresa(seleccion) {
      const actual = usuarios.find((u) => u.id === sesionActual)
      const destino = usuarios.find((u) => cuentasVerificadas.includes(u.id) && seleccionDe(u) === seleccion)
      if (!actual || !destino) throw new ApiError('No tienes acceso a esa empresa', 401)
      return esperar(sesionDe(destino, cuentasVerificadas))
    },

    async cambiarClave(actual, nueva) {
      if (actual !== CLAVE_DEMO && actual !== CLAVE_INICIAL) throw new ApiError('La contraseña actual no es correcta', 400)
      if (nueva.length < 8 || !/[a-zA-Z]/.test(nueva) || !/\d/.test(nueva)) {
        throw new ApiError('La contraseña debe tener al menos 8 caracteres, con letras y números', 400)
      }
      return esperar(undefined)
    },

    async recuperarClave(correo) {
      if (!correo.includes('@')) throw new ApiError('Correo no válido', 400)
      // Por seguridad la respuesta es la misma exista o no el correo.
      return esperar(undefined)
    },

    async listarEmpresas(usuario) {
      return esperar(empresas.filter((e) => puedeAccederEmpresa(usuario, e.id)))
    },

    async crearEmpresa(datos) {
      validarEmpresa(datos)
      const nueva: Empresa = {
        ...datos, rut: formatearRut(datos.rut),
        id: Math.max(0, ...empresas.map((e) => e.id)) + 1, fecha_creacion: new Date().toISOString(),
      }
      empresas = [...empresas, nueva]
      return esperar(nueva)
    },

    async actualizarEmpresa(id, datos) {
      const actual = empresas.find((e) => e.id === id)
      if (!actual) throw new ApiError('Empresa no encontrada', 404)
      validarEmpresa(datos, id)
      const editada: Empresa = { ...actual, ...datos, rut: formatearRut(datos.rut) }
      empresas = empresas.map((e) => (e.id === id ? editada : e))
      return esperar(editada)
    },

    async listarServicios(usuario) {
      return esperar(servicios.filter((s) => faenaVisible(usuario, s.id)))
    },

    async listarUsuarios(usuario) {
      return esperar(usuarios.filter((u) => usuario.rol === 'SUPER_ADMIN' || u.empresa_id === usuario.empresa_id))
    },

    async crearUsuario(usuario, datos) {
      validarUsuario(usuario, datos)
      const nuevo: Usuario = { ...datos, correo: datos.correo.trim().toLowerCase(), rut: formatearRut(datos.rut), id: Math.max(0, ...usuarios.map((u) => u.id)) + 1, debe_cambiar_clave: true }
      usuarios = [...usuarios, nuevo]
      return esperar(nuevo)
    },

    async actualizarUsuario(usuario, id, datos) {
      const actual = usuarios.find((u) => u.id === id)
      if (!actual || !puedeAccederEmpresa(usuario, actual.empresa_id ?? -1) && usuario.rol !== 'SUPER_ADMIN') throw new ApiError('Usuario no encontrado', 404)
      if (id === usuario.id && !datos.activo) throw new ApiError('No puedes desactivar tu propia cuenta', 400)
      validarUsuario(usuario, datos, id)
      const editado: Usuario = { ...actual, ...datos, correo: datos.correo.trim().toLowerCase(), rut: formatearRut(datos.rut) }
      usuarios = usuarios.map((u) => (u.id === id ? editado : u))
      return esperar(editado)
    },

    async listarTrabajadores(usuario, servicioId) {
      return esperar(
        trabajadores.filter(
          (t) => faenaVisible(usuario, t.servicio_id) && (!servicioId || t.servicio_id === servicioId),
        ),
      )
    },

    async listarCarpetas(empresaId) {
      return esperar(carpetas.filter((c) => c.empresa_id === null || (empresaId !== undefined && c.empresa_id === empresaId)))
    },

    async crearCarpeta(usuario, datos) {
      if (!puedeGestionarCarpetas(usuario.rol) || !puedeAccederEmpresa(usuario, datos.empresa_id)) throw new ApiError('Tu rol no puede gestionar carpetas', 403)
      const nombre = datos.nombre.trim()
      if (!nombre) throw new ApiError('Escribe el nombre de la carpeta', 400)
      if (carpetaRepetida(nombre, datos.departamento, datos.empresa_id)) throw new ApiError('Ya existe una carpeta con ese nombre en el departamento', 400)
      const nueva: Carpeta = { id: Math.max(0, ...carpetas.map((c) => c.id)) + 1, departamento: datos.departamento, nombre, orden: 99, empresa_id: datos.empresa_id }
      carpetas = [...carpetas, nueva]
      return esperar(nueva)
    },

    async renombrarCarpeta(usuario, id, nombre, empresaId) {
      const c = carpetaEditable(usuario, id, empresaId)
      const limpio = nombre.trim()
      if (!limpio) throw new ApiError('Escribe el nombre de la carpeta', 400)
      if (carpetaRepetida(limpio, c.departamento, empresaId, id)) throw new ApiError('Ya existe una carpeta con ese nombre en el departamento', 400)
      // Los documentos apuntan a la carpeta por nombre: se actualizan en el mismo cambio.
      for (const d of documentos) if (d.carpeta === c.nombre && d.departamento === c.departamento && (c.empresa_id === null || d.empresa_id === empresaId)) d.carpeta = limpio
      const editada = { ...c, nombre: limpio }
      carpetas = carpetas.map((x) => (x.id === id ? editada : x))
      return esperar(editada)
    },

    async eliminarCarpeta(usuario, id, empresaId) {
      const c = carpetaEditable(usuario, id, empresaId)
      const usada = documentos.some((d) => d.carpeta === c.nombre && d.departamento === c.departamento && (c.empresa_id === null || d.empresa_id === empresaId))
      if (usada) throw new ApiError('La carpeta tiene documentos; solo se puede eliminar vacía', 409)
      carpetas = carpetas.filter((x) => x.id !== id)
      return esperar(undefined)
    },

    async listarDocumentos(usuario, empresaId) {
      const x = datosDe(usuario)
      // El trabajador ve solo sus propios documentos (pauta, sección 4), con su nombre.
      const fichas = fichasDe(usuario)
      const propios = x.documentos.map((d) => {
        const [estado, fecha_vencimiento] = estadoYVence(d, x, vigenciaDe(d, x))
        return { ...d, estado, fecha_vencimiento, ...(usuario.rol === 'TRABAJADOR'
          ? { trabajador: usuario.nombre, trabajadores: d.trabajadores!.filter((t) => fichas.includes(t.id)) } : {}) }
      })
      return esperar(empresaId ? propios.filter((d) => d.empresa_id === empresaId) : propios)
    },

    async cargarDocumento(usuario, datos) {
      if (!puedeCargarDocumentos(usuario.rol)) throw new ApiError('Tu rol no puede cargar documentos', 403)
      if (!puedeAccederEmpresa(usuario, datos.empresa_id)) throw new ApiError('No tienes acceso a esa empresa', 403)
      if (!datos.nombre.trim()) throw new ApiError('Indica el nombre del documento', 400)
      if (!datos.carpeta) throw new ApiError('Elige la carpeta de destino', 400)
      if (!datos.archivos.length) throw new ApiError('Adjunta el documento escaneado', 400)
      const doc: Documento = {
        ...datos, ...vinculosDocumento(usuario, datos.empresa_id, datos), id: Math.max(0, ...documentos.map((d) => d.id)) + 1, nombre: datos.nombre.trim(),
        fecha_carga: new Date().toISOString().slice(0, 10), origen: 'ESCANEO', observaciones: [], tipo: datos.tipo?.trim() || 'Escaneo',
      }
      documentos.push(doc)
      anotarCambios()
      return esperar(doc)
    },

    async asignarDocumento(usuario, documentoId, datos) {
      if (usuario.rol !== 'SUPER_ADMIN' && usuario.rol !== 'ADMIN_CLIENTE') throw new ApiError('Tu rol no puede asignar documentos', 403)
      const doc = documentos.find((d) => d.id === documentoId)
      if (!doc || !puedeAccederEmpresa(usuario, doc.empresa_id)) throw new ApiError('Documento no encontrado', 404)
      if (datos.tipo !== undefined && !datos.tipo.trim()) throw new ApiError('Indica el tipo de documento', 400)
      Object.assign(doc, datos.trabajadores_ids ? vinculosDocumento(usuario, doc.empresa_id, datos) : {}, datos.tipo ? { tipo: datos.tipo.trim() } : {})
      anotarCambios()
      return esperar(doc)
    },

    async cargarDocumentosMasivo(usuario, datos, archivos) {
      if (!puedeCargarDocumentos(usuario.rol) || !puedeAccederEmpresa(usuario, datos.empresa_id)) throw new ApiError('Tu rol no puede cargar documentos', 403)
      if (!archivos.length) throw new ApiError('Selecciona al menos un archivo', 400)
      if (archivos.length > MAX_ARCHIVOS_LOTE) throw new ApiError(`Máximo ${MAX_ARCHIVOS_LOTE} archivos por carga`, 400)
      const carpeta = carpetas.find((c) => c.id === datos.carpeta_id && (c.empresa_id === null || c.empresa_id === datos.empresa_id))
      if (!carpeta) throw new ApiError('Elige la carpeta de destino', 400)
      if (!datos.tipo.trim()) throw new ApiError('Indica el tipo de documento', 400)
      const vinculos = vinculosDocumento(usuario, datos.empresa_id, datos)
      const guardados: Documento[] = []
      const rechazados: { archivo: string; motivo: string }[] = []
      for (const a of archivos) {
        const motivo = validarArchivo(a)
        if (motivo) { rechazados.push({ archivo: a.nombre, motivo }); continue }
        const doc: Documento = {
          id: Math.max(0, ...documentos.map((d) => d.id)) + 1, empresa_id: datos.empresa_id,
          nombre: a.nombre.replace(/\.[^.]+$/, ''), nombre_original: a.nombre, tamano_bytes: a.tamano,
          departamento: carpeta.departamento, carpeta: carpeta.nombre, ...vinculos, tipo: datos.tipo.trim(),
          fecha_carga: new Date().toISOString().slice(0, 10), fecha_vencimiento: datos.fecha_vencimiento,
          obligatorio: true, origen: 'CARGA', archivos: [a.contenido], observaciones: [],
        }
        documentos.push(doc)
        guardados.push(doc)
      }
      if (!guardados.length) throw new ApiError(`Ningún archivo es válido: ${rechazados[0].motivo}`, 400)
      anotarCambios()
      return esperar({ recibidos: archivos.length, guardados, rechazados })
    },

    async descargarArchivo(ruta, nombre) {
      const a = document.createElement('a')
      a.href = ruta
      a.download = nombre
      a.click()
      return esperar(undefined)
    },

    async agregarObservacion(usuario, documentoId, datos) {
      if (!puedeObservar(usuario.rol)) throw new ApiError('Tu rol no puede dejar observaciones', 403)
      const doc = documentos.find((d) => d.id === documentoId)
      if (!doc || !puedeAccederEmpresa(usuario, doc.empresa_id)) throw new ApiError('Documento no encontrado', 404)
      if (!datos.texto.trim()) throw new ApiError('Escribe la observación', 400)
      const obs = {
        id: Date.now(), autor: usuario.nombre, rol: usuario.rol, texto: datos.texto.trim(),
        fecha: new Date().toISOString(), actualizar_hasta: datos.actualizar_hasta || null,
      }
      doc.observaciones = [...(doc.observaciones ?? []), obs]
      return esperar(doc)
    },

    async listarFormatos() {
      if (usuarioActual().rol === 'SUPER_ADMIN') return esperar(formatos)
      return esperar(formatos.map((f) => ({ ...f, versiones: f.versiones.map((v) => ({ ...v, campos: sinRespuestas(v.campos) })) })))
    },

    async crearFormato(datos) {
      validarCodigo(datos.codigo)
      const nuevo: Formato = {
        ...datosDeFormato(datos), id: Math.max(0, ...formatos.map((f) => f.id)) + 1, estado: 'SIN_CONFIGURAR', versiones: [],
      }
      formatos = [...formatos, nuevo]
      return esperar(nuevo)
    },

    async actualizarDatosFormato(id, datos) {
      const f = buscarFormato(id)
      validarCodigo(datos.codigo, id)
      return reemplazar({ ...f, ...datosDeFormato(datos) })
    },

    async guardarVersion(id, campos, autor) {
      const f = buscarFormato(id)
      const errores = validarConfiguracion(f, campos)
      if (errores.length) throw new ApiError(errores[0], 400)
      return reemplazar(agregarVersion(f, campos, autor))
    },

    async cambiarEstadoFormato(id, estado) {
      const f = buscarFormato(id)
      if (estado === 'PUBLICADO' && !versionActual(f)) throw new ApiError('Configura los campos antes de publicar', 400)
      return reemplazar({ ...f, estado })
    },

    async crearRegistro(datos) {
      const f = buscarFormato(datos.formato_id)
      if (f.estado !== 'PUBLICADO') throw new ApiError('El formato no está publicado', 400)
      const version = f.versiones.find((v) => v.version === datos.version)
      if (!version) throw new ApiError('Versión de formato inexistente', 400)
      const u = usuarioActual()
      if (u.rol === 'TRABAJADOR' && f.codigo !== CODIGO_NEGATIVA) throw new ApiError('Tu rol solo puede registrar una negativa a realizar una tarea', 403)
      const previa = registros.find((r) => r.id === datos.corrige)?.capacitacion_id ?? datos.capacitacion_id
      const capacitacion = pideCapacitacion(version.campos) ? capacitaciones.find((c) => c.id === previa && c.empresa_id === datos.empresa_id) : undefined
      if (pideCapacitacion(version.campos) && !capacitacion) throw new ApiError('Elige la capacitación que se realizó', 400)
      const campos = conCapacitacion(version.campos, capacitacion)
      // El backend vuelve a validar: no confía en la validación del navegador.
      const errores = validarValores(campos, datos.valores)
      if (Object.keys(errores).length) throw new ApiError('El registro tiene campos incompletos', 400, { errores })

      const usados = idsParticipantes(campos, datos.valores)
      if (u.rol === 'TRABAJADOR' && usados.some((id) => !fichasDe(u).includes(id))) throw new ApiError('Solo puedes registrar tu propia negativa', 403)
      const deBaja = trabajadores.filter((t) => usados.includes(t.id) && t.fecha_baja && t.fecha_baja < datos.automaticos.fecha)
      if (deBaja.length && !datos.corrige) throw new ApiError(`De baja en la nómina: ${deBaja.map((t) => t.nombre).join(', ')}`, 400)

      if (datos.id_cliente) {
        const previo = registros.find((r) => r.id_cliente === datos.id_cliente)
        if (previo) return esperar(previo)
      }
      const original = datos.corrige ? registros.find((r) => r.id === datos.corrige) : undefined
      if (datos.corrige) {
        if (!original) throw new ApiError('El registro que quieres corregir no existe', 404)
        if (original.estado !== 'RECHAZADO') throw new ApiError('Solo se corrige un registro rechazado', 409)
        if (original.correccion) throw new ApiError('Este registro ya fue corregido', 409)
      }
      const registro: Registro = { ...datos, capacitacion_id: capacitacion?.id ?? null, tema: capacitacion?.tema ?? null, decision: null,
        resultado: resultadosPrueba(campos, datos.valores), id: registros.length + 1, estado: 'ENVIADO', creado: new Date().toISOString(),
        fecha_jornada: original ? original.fecha_jornada ?? original.automaticos.fecha : null, tarea_id: original ? original.tarea_id : datos.tarea_id }
      registros = [...registros.map((r) => (r.id === original?.id ? { ...r, correccion: registro.id } : r)), registro]
      const docOriginal = documentos.find((d) => original && d.id === documentoDe.get(original.id))
      if (docOriginal) docOriginal.obligatorio = false
      documentoDe.set(registro.id, documentos.length + 100)
      // El registro queda guardado en la carpeta del formato.
      const carpeta = carpetas.find((c) => c.id === f.carpeta_id)
      documentos.push({
        id: documentos.length + 100, empresa_id: datos.empresa_id, nombre: `${f.codigo} · ${f.nombre}${capacitacion ? ` · ${capacitacion.tema}` : ''}`,
        departamento: f.departamento, carpeta: carpeta?.nombre ?? 'Sin carpeta', ...participantes(version.campos, datos),
        fecha_carga: datos.automaticos.fecha, fecha_vencimiento: null, obligatorio: true, origen: 'FORMATO',
      })
      return esperar(registro)
    },

    async listarRegistros(usuario, desde) {
      const fichas = fichasDe(usuario)
      return esperar(registros.filter((r) => puedeAccederEmpresa(usuario, r.empresa_id)
        && (usuario.rol !== 'TRABAJADOR' || idsParticipantes(camposDe(r), r.valores).some((id) => fichas.includes(id)))
        && (!limitado(usuario) || !r.servicio_id || faenaVisible(usuario, r.servicio_id)) && (!desde || diaDe(r) >= desde))
        .map(({ valores, ...r }) => ({ ...r, resultado: resultadoPara(usuario, { ...r, valores }), formato: buscarFormato(r.formato_id).nombre })))
    },
    async paginaRegistros(usuario, pagina) {
      const todos = (await this.listarRegistros(usuario)).sort((a, b) => b.id - a.id)
      return { total: todos.length, pagina, paginas: Math.max(1, Math.ceil(todos.length / 20)), resultados: todos.slice((pagina - 1) * 20, pagina * 20) }
    },

    async validarRegistro(id, estado, motivo) {
      const r = registros.find((x) => x.id === id)
      if (!r) throw new ApiError('Registro no encontrado', 404)
      if (estado === 'RECHAZADO' && !motivo?.trim()) throw new ApiError('Indica el motivo del rechazo', 400)
      if (r.codigo === CODIGO_NEGATIVA) throw new ApiError('Una negativa no se aprueba ni se rechaza: registra tu evaluación y la resolución', 400)
      if (r.estado !== 'ENVIADO') throw new ApiError('El registro ya fue validado', 409)
      const actualizado: Registro = { ...r, estado, motivo: motivo?.trim() || null, validado_por: usuarioActual().nombre }
      registros = registros.map((x) => (x.id === id ? actualizado : x))
      auditar(estado, 'registro', motivo ?? '', r.empresa_id)
      return esperar(actualizado)
    },

    async resolverNegativa(id, datos) {
      const u = usuarioActual()
      if (!puedeValidar(u.rol)) throw new ApiError('Tu rol no puede resolver una negativa', 403)
      const r = registros.find((x) => x.id === id && x.codigo === CODIGO_NEGATIVA)
      if (!r) throw new ApiError('Negativa no encontrada', 404)
      if (!datos.evaluacion.trim()) throw new ApiError('Describe la evaluación del riesgo', 400)
      if (datos.decision !== 'DETENIDA' && !datos.medidas.trim()) throw new ApiError('Indica las medidas con que sigue la tarea', 400)
      if (!datos.firma) throw new ApiError('Falta tu firma', 400)
      if (r.estado !== 'ENVIADO') throw new ApiError('La negativa ya fue resuelta', 409)
      resoluciones.set(id, { ...datos, usuario: u.nombre, fecha: new Date().toISOString() })
      const resuelta: Registro = { ...r, estado: 'APROBADO', validado_por: u.nombre, decision: datos.decision }
      registros = registros.map((x) => (x.id === id ? resuelta : x))
      auditar('RESOLVER', 'negativa', `${datos.decision}: ${datos.evaluacion}`, r.empresa_id)
      return esperar(resuelta)
    },

    // RF_09: capacitaciones y reinducciones
    async listarCapacitaciones() {
      const u = usuarioActual()
      if (u.rol === 'TRABAJADOR') throw new ApiError('Tu rol no tiene acceso a esta información', 403)
      return esperar(capacitaciones.filter((c) => puedeAccederEmpresa(u, c.empresa_id)).map(vistaCapacitacion))
    },
    async obtenerCapacitacion(id) {
      return esperar(capacitacionPropia(id))
    },
    async crearCapacitacion(datos) {
      const u = usuarioActual()
      if (!puedeCrearCapacitaciones(u.rol)) throw new ApiError('Tu rol no puede crear capacitaciones', 403)
      if (!puedeAccederEmpresa(u, datos.empresa_id) || !datos.empresa_id) throw new ApiError('Indica la empresa', 400)
      if (!datos.tema.trim() || !datos.contenido.trim()) throw new ApiError('Indica el tema y el contenido de la capacitación', 400)
      const errores = validarConfiguracion({ codigo: 'SC-PRP-CAP-01', nombre: 'Prueba' }, [{ id: 'prueba', etiqueta: 'Prueba', tipo: 'prueba', obligatorio: true, preguntas: datos.preguntas }])
      if (errores.length) throw new ApiError(errores.join('; '), 400)
      if (!(datos.puntaje_minimo > 0 && datos.puntaje_minimo <= 100)) throw new ApiError('"Prueba": el puntaje mínimo debe estar entre 1 y 100', 400)
      const c: Capacitacion = { ...datos, id: capacitaciones.length + 1, activa: true, autor: u.nombre, creado: new Date().toISOString() }
      capacitaciones.push(c)
      auditar('CREAR', 'capacitacion', c.tema, c.empresa_id)
      return esperar(c)
    },
    async activarCapacitacion(id, activa) {
      const c = capacitacionPropia(id)
      c.activa = activa
      auditar(activa ? 'REACTIVAR' : 'RETIRAR', 'capacitacion', c.tema, c.empresa_id)
      return esperar(c)
    },
    async listarReinducciones() {
      return esperar(reinducciones(usuarioActual()))
    },

    // RF_07: requisitos por mandante y alertas
    async listarRequisitos() {
      return esperar(requisitosConEstado(datosDe(usuarioActual())))
    },
    async crearRequisito(datos) {
      const u = usuarioActual()
      const { resto, previo } = validarRequisito(u, datos)
      const r = { ...resto, id: previo?.id ?? Math.max(0, ...requisitos.map((x) => x.id)) + 1, activo: true }
      if (previo) Object.assign(previo, r)
      else requisitos.push(r)
      auditar(previo ? 'REACTIVAR' : 'CREAR', 'requisito', r.nombre, r.empresa_id)
      anotarCambios()
      return esperar(conEstado(u, r.id))
    },
    async actualizarRequisito(id, datos) {
      const u = usuarioActual()
      const r = requisitos.find((x) => x.id === id && x.activo)
      if (!r) throw new ApiError('Requisito no encontrado', 404)
      Object.assign(r, validarRequisito(u, { ...datos, base_legal: r.empresa_id === null, empresa_id: r.empresa_id ?? 0 }, id).resto)
      auditar('EDITAR', 'requisito', r.nombre, r.empresa_id)
      anotarCambios()
      return esperar(conEstado(u, id))
    },
    async historialRequisito(id, empresaId) {
      return esperar(cambios.filter((c) => c.requisito_id === id && c.empresa_id === empresaId).reverse())
    },
    async requisitosTrabajadores() {
      const x = datosDe(usuarioActual())
      const { items } = calcular(x)
      return esperar(x.trabajadores.filter((t) => t.activo !== false).map((t) => {
        const suyos = items.filter((i) => i.requisito_id && i.trabajador_id === t.id)
        const exigidos = suyos.filter((i) => i.obligatorio)
        return { ...t, documentos: suyos, total: exigidos.length, al_dia: exigidos.filter((i) => cumple(i.estado)).length }
      }))
    },
    async desactivarRequisito(id) {
      const r = requisitos.find((x) => x.id === id)
      if (!r) throw new ApiError('Requisito no encontrado', 404)
      if (r.empresa_id === null && usuarioActual().rol !== 'SUPER_ADMIN') throw new ApiError('Solo Santi Consultores define la base legal común', 403)
      r.activo = false
      auditar('DESACTIVAR', 'requisito', r.nombre, r.empresa_id)
      return esperar(undefined)
    },
    async listarAlertas() {
      const x = datosDe(usuarioActual())
      const { exigidos, superados } = calcular(x)
      const alertas: Alerta[] = []
      const u = usuarioActual()
      for (const r of registros.filter((y) => y.codigo === CODIGO_NEGATIVA && y.estado === 'ENVIADO' && faenaVisible(u, y.servicio_id))) {
        alertas.push({ tipo: 'NEGATIVA', empresa_id: r.empresa_id, documento_id: documentoDe.get(r.id) ?? null, registro_id: r.id, titulo: buscarFormato(r.formato_id).nombre,
          fecha: r.automaticos.fecha, detalle: `Negativa a la tarea "${r.valores.tarea}": revisar y resolver` })
      }
      for (const p of reinducciones(u)) {
        alertas.push({ tipo: 'REINDUCCION', empresa_id: p.empresa_id, documento_id: null, registro_id: p.registro_id, titulo: `Reinducción pendiente: ${p.tema}`,
          fecha: p.fecha, detalle: `${p.trabajador} reprobó la prueba con ${p.puntaje} %` })
      }
      for (const d of x.documentos) {
        const [estado, fecha] = estadoYVence(d, x, vigenciaDe(d, x))
        if (superados.has(d.id) || (estado !== 'VENCIDO' && estado !== 'POR_VENCER')) continue
        alertas.push({ tipo: estado, empresa_id: d.empresa_id, documento_id: d.id, titulo: d.nombre, fecha,
          detalle: estado === 'VENCIDO' ? 'Documento vencido' : 'Documento por vencer' })
      }
      const faltan = exigidos.filter((i) => i.estado === 'FALTA')
      for (const i of faltan) {
        const iguales = faltan.filter((y) => y.requisito_id === i.requisito_id && y.empresa_id === i.empresa_id)
        if (i.requisito_id && iguales[0] !== i) continue
        const quien = !i.trabajador_id ? 'sin documento' : `falta el de ${iguales.length === 1 ? i.trabajador : `${iguales.length} trabajadores`}`
        alertas.push({ tipo: 'FALTA', empresa_id: i.empresa_id, documento_id: i.documento_id, titulo: i.nombre, fecha: null,
          detalle: i.requisito_id ? `Exigido por ${i.exigido_por}; ${quien}` : 'Documento obligatorio sin archivo' })
      }
      const orden = { NEGATIVA: 0, NO_APTO: 0, VENCIDO: 1, REINDUCCION: 1, FALTA: 2, OBSERVACION: 3, POR_VENCER: 4 }
      return esperar(alertas.sort((a, b) => orden[a.tipo] - orden[b.tipo] || (a.fecha ?? '').localeCompare(b.fecha ?? '')))
    },
    // RF_12
    async listarBitacora() {
      const u = usuarioActual()
      if (!['SUPER_ADMIN', 'ADMIN_CLIENTE', 'REVISOR'].includes(u.rol)) throw new ApiError('Tu rol no puede consultar la bitácora', 403)
      return esperar(bitacora.filter((b) => u.rol === 'SUPER_ADMIN' || b.empresa_id === u.empresa_id).slice().reverse())
    },
    // RF_13
    async listarTareasProgramadas() {
      const u = usuarioActual()
      return esperar(tareas.filter((t) => faenaVisible(u, t.servicio_id) && !quitadas.has(t.id)).map(conFaltantes))
    },
    async programarTarea(datos) {
      const u = usuarioActual()
      if (!['SUPER_ADMIN', 'ADMIN_CLIENTE', 'PREVENCIONISTA'].includes(u.rol)) throw new ApiError('Tu rol no puede programar tareas', 403)
      const servicio = servicios.find((x) => x.id === datos.servicio_id)
      if (!servicio || !puedeAccederEmpresa(u, servicio.empresa_id)) throw new ApiError('Elige un servicio de tu empresa', 400)
      const f = formatos.find((x) => x.id === datos.formato_id && x.estado === 'PUBLICADO')
      if (!f) throw new ApiError('Elige un formato publicado', 400)
      if (!datos.fecha_inicio) throw new ApiError('Indica la fecha de inicio', 400)
      if (datos.fecha_fin && datos.fecha_fin < datos.fecha_inicio) throw new ApiError('La fecha de término es anterior al inicio', 400)
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(datos.hora)) throw new ApiError('Hora no válida (HH:MM)', 400)
      const t: TareaProgramada = { ...datos, fecha_fin: datos.fecha_fin ?? null, id: Math.max(0, ...tareas.map((x) => x.id)) + 1,
        servicio: servicio.nombre, codigo: f.codigo, formato: f.nombre, cargos: datos.cargos ?? [], procedimiento: (datos.procedimiento ?? '').trim(),
        documentos: datos.documentos ?? [], documentos_faltantes: [] }
      tareas.push(t)
      auditar('PROGRAMAR', 'tarea', `${f.codigo} en ${servicio.nombre}`, servicio.empresa_id)
      return esperar(conFaltantes(t))
    },
    async eliminarTareaProgramada(id) {
      const i = tareas.findIndex((x) => x.id === id)
      if (i < 0 || quitadas.has(id)) throw new ApiError('Tarea no encontrada', 404)
      if (tareas[i].fecha_inicio < hoyIso()) quitadas.set(id, hoyIso())
      else tareas.splice(i, 1)
      return esperar(undefined)
    },
    async calendario(desde, hasta) {
      const u = usuarioActual()
      const hoy = hoyIso()
      const eventos: EventoCalendario[] = []
      for (let dia = desde; dia <= hasta; dia = sumarDias(dia, 1)) {
        for (const t of tareas.filter((x) => faenaVisible(u, x.servicio_id))) {
          if (!ocurreEl(t, dia)) continue
          const hecho = cumplida(t, dia)
          const atrasada = dia < hoy || (dia === hoy && t.hora < horaActual(new Date()))
          eventos.push({ ...conFaltantes(t), tarea_id: t.id, fecha: dia, estado: hecho ? 'CUMPLIDA' : atrasada ? 'ATRASADA' : 'PENDIENTE' })
        }
      }
      return esperar(eventos)
    },

    // Cierre EA3
    async verificarSolicitud(solicitud) {
      if (!solicitud) throw new ApiError('El enlace no es válido o ya venció', 400)
      return esperar(undefined)
    },
    async restablecerClave(solicitud, clave) {
      if (!solicitud) throw new ApiError('El enlace no es válido o ya venció', 400)
      if (clave.length < 8 || !/[a-zA-Z]/.test(clave) || !/\d/.test(clave)) throw new ApiError('La contraseña debe tener al menos 8 caracteres, con letras y números', 400)
      return esperar(undefined)
    },
    async crearServicio(datos) {
      const u = usuarioActual()
      if (!puedeGestionarFaenas(u.rol)) throw new ApiError('Tu rol no puede gestionar faenas', 403)
      if (!puedeAccederEmpresa(u, datos.empresa_id)) throw new ApiError('No tienes acceso a esa empresa', 403)
      if (!datos.nombre.trim()) throw new ApiError('Indica el nombre de la faena', 400)
      if (!datos.fecha_inicio) throw new ApiError('Indica la fecha de inicio', 400)
      const s: Servicio = { ...datos, id: Math.max(0, ...servicios.map((x) => x.id)) + 1 }
      servicios.push(s)
      if (limitado(u)) asignaciones.push({ id: Math.max(0, ...asignaciones.map((x) => x.id)) + 1, usuario_id: u.id, servicio_id: s.id, usuario: u.nombre, servicio: s.nombre })
      auditar('CREAR', 'faena', s.nombre, s.empresa_id)
      return esperar(s)
    },
    async actualizarServicio(id, datos) {
      const i = servicios.findIndex((x) => x.id === id)
      if (!puedeGestionarFaenas(usuarioActual().rol)) throw new ApiError('Tu rol no puede gestionar faenas', 403)
      if (i < 0 || !faenaVisible(usuarioActual(), id)) throw new ApiError('Faena no encontrada', 404)
      const { nombre, fecha_inicio, fecha_termino } = { ...servicios[i], ...datos }
      if (!nombre.trim()) throw new ApiError('Indica el nombre de la faena', 400)
      if (fecha_termino && fecha_termino < fecha_inicio) throw new ApiError('La fecha de término es anterior al inicio', 400)
      servicios[i] = { ...servicios[i], ...datos }
      auditar('EDITAR', 'faena', servicios[i].nombre, servicios[i].empresa_id)
      return esperar(servicios[i])
    },
    async actualizarTrabajador(id, { activo, ...datos }) {
      if (!puedeGestionarNomina(usuarioActual().rol)) throw new ApiError('Solo los administradores gestionan faenas y nómina', 403)
      const t = trabajadores.find((x) => x.id === id && puedeAccederEmpresa(usuarioActual(), x.empresa_id))
      if (!t) throw new ApiError('Trabajador no encontrado', 404)
      if (datos.rut && !validarRut(datos.rut)) throw new ApiError('RUT no válido', 400)
      if (datos.rut && trabajadores.some((x) => x.id !== id && x.empresa_id === t.empresa_id && limpiarRut(x.rut) === limpiarRut(datos.rut!))) {
        throw new ApiError('Ya existe un trabajador con ese RUT en la empresa', 400)
      }
      Object.assign(t, datos, datos.rut ? { rut: formatearRut(datos.rut) } : {})
      if (activo !== undefined && activo !== (t.activo !== false)) Object.assign(t, { activo, fecha_baja: activo ? null : hoyIso() })
      auditar(activo === false ? 'DAR_DE_BAJA' : activo ? 'REINCORPORAR' : 'EDITAR', 'nomina', t.nombre, t.empresa_id)
      anotarCambios()
      return esperar(t)
    },
    async crearTrabajador(datos) {
      const s = servicios.find((x) => x.id === datos.servicio_id)
      if (!s) throw new ApiError('Elige una faena de tu empresa', 400)
      if (!validarRut(datos.rut)) throw new ApiError('RUT no válido', 400)
      if (trabajadores.some((t) => t.empresa_id === s.empresa_id && limpiarRut(t.rut) === limpiarRut(datos.rut))) {
        throw new ApiError('Ya existe un trabajador con ese RUT en la empresa', 400)
      }
      const t: Trabajador = { ...datos, rut: formatearRut(datos.rut), empresa_id: s.empresa_id, id: Math.max(0, ...trabajadores.map((x) => x.id)) + 1 }
      trabajadores.push(t)
      anotarCambios()
      return esperar(t)
    },
    async listarAsignaciones() {
      return esperar(asignaciones.slice())
    },
    async asignarServicio(usuarioId, servicioId) {
      const previa = asignaciones.find((a) => a.usuario_id === usuarioId && a.servicio_id === servicioId)
      if (previa) return esperar(previa)
      const a: Asignacion = { id: Math.max(0, ...asignaciones.map((x) => x.id)) + 1, usuario_id: usuarioId, servicio_id: servicioId,
        usuario: usuarios.find((x) => x.id === usuarioId)?.nombre, servicio: servicios.find((x) => x.id === servicioId)?.nombre }
      asignaciones.push(a)
      return esperar(a)
    },
    async quitarAsignacion(id) {
      const i = asignaciones.findIndex((a) => a.id === id)
      if (i >= 0) asignaciones.splice(i, 1)
      return esperar(undefined)
    },
    async obtenerRegistro(id) {
      const r = registros.find((x) => x.id === id)
      if (!r) throw new ApiError('Registro no encontrado', 404)
      const f = buscarFormato(r.formato_id)
      const u = usuarioActual()
      const campos = conCapacitacion(camposDe(r), capacitaciones.find((c) => c.id === r.capacitacion_id))
      return esperar({ ...r, resultado: resultadoPara(u, r), formato: f.nombre, campos: puedeCrearCapacitaciones(u.rol) ? campos : sinRespuestas(campos), resolucion: resoluciones.get(id) ?? null,
        servicio: servicios.find((s) => s.id === r.servicio_id)?.nombre ?? null, usuario: r.automaticos.usuario,
        nomina: trabajadores.filter((t) => t.empresa_id === r.empresa_id), integro: true })
    },
    async panelCumplimiento() {
      const u = usuarioActual()
      const x = datosDe(u)
      const hoy = hoyIso()
      return esperar(panel({ ...x, empresas: x.empresas.filter((id) => empresas.find((e) => e.id === id)?.activo) }, new Map(empresas.map((e) => [e.id, e.nombre])),
        (documentosDe) => servicios.filter((s) => faenaVisible(u, s.id)).map((s) => {
          let requeridos = 0, vigentes = 0
          for (let dia = sumarDias(hoy, -30) > s.fecha_inicio ? sumarDias(hoy, -30) : s.fecha_inicio; dia <= hoy && !(s.fecha_termino && dia > s.fecha_termino); dia = sumarDias(dia, 1)) {
            for (const t of tareas.filter((y) => y.servicio_id === s.id && ocurreEl(y, dia))) { requeridos++; if (cumplida(t, dia)) vigentes++ }
          }
          const porcentaje = requeridos ? Math.floor((100 * vigentes) / requeridos) : 100
          const documentosFaena = documentosDe(s.id)
          const restan = s.fecha_termino ? Math.round((Date.parse(s.fecha_termino) - Date.parse(hoy)) / 86400000) : null
          const pendiente = vigentes < requeridos || documentosFaena.vigentes < documentosFaena.requeridos || tareas.some((t) => t.servicio_id === s.id && !quitadas.has(t.id) && faltantes(t).length > 0)
          return { id: s.id, empresa_id: s.empresa_id, nombre: s.nombre, requeridos, vigentes, porcentaje, semaforo: semaforo(porcentaje), documentos: documentosFaena,
            dias_restantes: restan, alerta_termino: restan !== null && restan >= 0 && restan <= 3 && pendiente }
        }), cierres.filter((c) => faenaVisible(u, c.servicio_id) && c.fecha >= sumarDias(hoy, -30)).flatMap((c) => c.pendientes
          .filter((p) => {
            const t = tareas.find((x) => x.id === p.tarea_id && ocurreEl(x, c.fecha))
            return t ? !cumplida(t, c.fecha) : !registros.some((r) => r.codigo === p.codigo && r.servicio_id === c.servicio_id && r.estado !== 'RECHAZADO' && diaDe(r) === c.fecha)
          })
          .map((p) => ({ cierre_id: c.id, servicio_id: c.servicio_id, faena: servicios.find((s) => s.id === c.servicio_id)!.nombre, fecha: c.fecha,
            codigo: p.codigo, formato: p.formato, observaciones: c.observaciones })))))
    },
    async estadoCierre(servicioId, fecha) {
      const dia = fecha ?? hoyIso()
      const delDia = tareas.filter((t) => t.servicio_id === servicioId && ocurreEl(t, dia))
      const pendientes = delDia.filter((t) => !cumplida(t, dia))
        .map((t) => ({ tarea_id: t.id, codigo: t.codigo, formato: t.formato, hora: t.hora }))
      return esperar({ servicio_id: servicioId, fecha: dia, programadas: delDia.length, pendientes,
        cierre: cierres.find((c) => c.servicio_id === servicioId && c.fecha === dia) ?? null,
        historial: cierres.filter((c) => c.servicio_id === servicioId) })
    },
    async cerrarDia(servicioId, estado, observaciones, fecha) {
      const dia = fecha ?? hoyIso()
      const { pendientes, programadas } = await this.estadoCierre(servicioId, dia)
      if (estado === 'COMPLETO' && !programadas) throw new ApiError('No hay tareas programadas para ese día: no se puede cerrar como completo. Cierra "con observaciones"', 400)
      if (estado === 'COMPLETO' && pendientes.length) throw new ApiError('Hay registros obligatorios pendientes: cierra "con observaciones" o complétalos', 400)
      if (estado === 'CON_OBSERVACIONES' && !observaciones.trim()) throw new ApiError('Indica las observaciones del cierre', 400)
      if (cierres.some((c) => c.servicio_id === servicioId && c.fecha === dia)) throw new ApiError('Ese día ya está cerrado', 400)
      const c: CierreDiario = { id: cierres.length + 1, servicio_id: servicioId, fecha: dia, estado, observaciones, pendientes,
        usuario: usuarioActual().nombre, creado: new Date().toISOString() }
      cierres.push(c)
      return esperar(c)
    },
    async buscarBitacora(f) {
      const todas = await this.listarBitacora()
      return todas.filter((b) => (!f.empresa || String(b.empresa_id) === f.empresa) && (!f.usuario || b.usuario.toLowerCase().includes(f.usuario.toLowerCase()))
        && (!f.desde || b.fecha.slice(0, 10) >= f.desde) && (!f.hasta || b.fecha.slice(0, 10) <= f.hasta)
        && (!f.accion || b.accion === f.accion))
    },
  }
}
