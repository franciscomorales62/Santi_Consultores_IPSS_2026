/** Etapa 5 de la hoja de ruta: faenas, cierre diario, capacitación y negativa. */
import { screen, waitFor, within } from '@testing-library/react'
import { crearMockApi } from '../api/mock/mockApi'
import { validarConfiguracion } from '../utils/constructor'
import { CODIGO_CAPACITACION, CODIGO_NEGATIVA, hoyIso } from '../utils/formatos'
import { dibujarFirma } from './firma'
import { ingresar } from './login'
import { renderApp } from './renderApp'

const conSesion = async (correo: string, api = crearMockApi(0)) => {
  const { usuario } = await api.login(correo, 'demo1234')
  return { api, usuario }
}
type Sesion = Awaited<ReturnType<typeof conSesion>>

/** Registra la capacitación de la demo con las respuestas dadas (correctas: 0, 1, 1). */
async function rendir({ api, usuario }: Sesion, respuestas: string[], trabajador = 3, extra = {}) {
  const formato = (await api.listarFormatos()).find((f) => f.codigo === CODIGO_CAPACITACION)!
  return api.crearRegistro({
    formato_id: formato.id, codigo: formato.codigo, version: 1, empresa_id: 1, servicio_id: 1, usuario_id: usuario.id, capacitacion_id: 1,
    valores: { tipo: 'Capacitación', lugar: 'Sala', firma_relator: 'f', asistentes: [{ trabajador, prueba: { ...respuestas }, firma: 'f' }] },
    automaticos: { fecha: hoyIso(), hora: '08:00', usuario: usuario.nombre, dispositivo: 'x', version_formato: 1, gps: null }, ...extra,
  })
}
async function negarse({ api, usuario }: Sesion, trabajador = 1) {
  const formato = (await api.listarFormatos()).find((f) => f.codigo === CODIGO_NEGATIVA)!
  return api.crearRegistro({
    formato_id: formato.id, codigo: formato.codigo, version: 1, empresa_id: 1, servicio_id: 1, usuario_id: usuario.id,
    valores: { trabajador, tarea: 'Izaje', riesgo: 'Viento fuerte', firma_trabajador: 'f' },
    automaticos: { fecha: hoyIso(), hora: '08:00', usuario: usuario.nombre, dispositivo: 'x', version_formato: 1, gps: null },
  })
}

describe('B-17 · capacitación con prueba', () => {
  it('el prevencionista crea la capacitación y nadie más recibe las respuestas', async () => {
    const { api } = renderApp()
    const user = await ingresar('prevencion@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Registros' }))
    await user.click(await screen.findByRole('link', { name: 'Capacitaciones' }))
    await user.click(await screen.findByRole('button', { name: 'Nueva capacitación' }))
    const form = screen.getByRole('form', { name: 'Nueva capacitación' })
    await user.type(within(form).getByLabelText('Tema'), 'Trabajo en altura')
    await user.type(within(form).getByLabelText('Contenido'), 'Uso del arnés')
    await user.type(within(form).getByLabelText(/Preguntas/), '¿Arnés? | Sí | No')
    await user.click(within(form).getByRole('button', { name: 'Guardar capacitación' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('necesita la alternativa correcta')
    await user.clear(within(form).getByLabelText(/Preguntas/))
    await user.type(within(form).getByLabelText(/Preguntas/), '¿Arnés? | *Sí | No')
    await user.click(within(form).getByRole('button', { name: 'Guardar capacitación' }))
    expect(await screen.findByRole('cell', { name: 'Trabajo en altura' })).toBeInTheDocument()
    expect(JSON.stringify(await api.listarCapacitaciones())).not.toContain('correcta')
    expect(JSON.stringify(await api.listarFormatos())).not.toContain('"correcta"')
    await user.click(screen.getByRole('button', { name: 'Ver prueba de Trabajo en altura' }))
    expect(await screen.findByText('Uso del arnés')).toBeInTheDocument()
    await conSesion('supervisor@andinos.cl', api)
    await expect(api.crearCapacitacion({ empresa_id: 1, tema: 'x', contenido: 'x', preguntas: [], puntaje_minimo: 70 })).rejects.toMatchObject({ status: 403 })
  })

  it('reprobar deja la reinducción pendiente, con alerta, hasta aprobar', async () => {
    const s = await conSesion('supervisor@andinos.cl')
    await expect(rendir(s, ['0', '1', '1'], 3, { capacitacion_id: null })).rejects.toMatchObject({ status: 400 })
    const r = await rendir(s, ['0', '0', '0'])
    expect(r.resultado!['asistentes.0.prueba']).toMatchObject({ puntaje: 33, aprobado: false, trabajador_id: 3 })
    expect(await s.api.listarReinducciones()).toMatchObject([{ trabajador_id: 3, capacitacion_id: 1, puntaje: 33 }])
    expect((await s.api.listarAlertas()).filter((a) => a.tipo === 'REINDUCCION')).toHaveLength(1)
    await rendir(s, ['0', '1', '1'], 4)
    expect(await s.api.listarReinducciones()).toHaveLength(1)
    await rendir(s, ['0', '1', '1'])
    expect(await s.api.listarReinducciones()).toEqual([])
  })

  it('desde la reinducción se abre la prueba con el trabajador ya puesto y se envía', async () => {
    const { api } = renderApp()
    const user = await ingresar('supervisor@andinos.cl')
    await screen.findByLabelText(/Avance diario/)
    const usuario = (await api.login('supervisor@andinos.cl', 'demo1234')).usuario
    await rendir({ api, usuario }, ['1', '0', '0'])
    await user.click(await screen.findByRole('link', { name: 'Registros' }))
    await user.click(await screen.findByRole('link', { name: 'Capacitaciones' }))
    const tabla = await screen.findByRole('table', { name: 'Reinducciones pendientes' })
    await user.click(within(tabla).getByRole('link', { name: 'Tomar la prueba' }))
    expect(await screen.findByLabelText('Trabajador 1')).toHaveValue('3')
    expect(screen.getByRole('combobox', { name: 'Capacitación' })).toHaveValue('1')
    expect(screen.getByLabelText(/^Tipo/)).toHaveValue('Reinducción')
    await user.type(screen.getByLabelText(/^Lugar/), 'Sala')
    for (const o of ['Bloquear y etiquetar la fuente de energía', 'Sí, y debe informarlo al supervisor', 'Antes de cada uso']) await user.click(screen.getByLabelText(o))
    for (let i = 0; i < 2; i++) {
      await user.click(screen.getAllByRole('button', { name: /Firmar/ })[0])
      dibujarFirma(document.body)
      await user.click(screen.getByRole('button', { name: 'Aceptar firma' }))
    }
    await user.click(screen.getByRole('button', { name: /Enviar/ }))
    expect(await screen.findByText(/100 % \(3 de 3\) · Aprobada/)).toBeInTheDocument()
    expect(await api.listarReinducciones()).toEqual([])
  })

  it('el constructor acepta una prueba que toma las preguntas de la capacitación', () => {
    const prueba = { id: 'p', etiqueta: 'Prueba', tipo: 'prueba' as const, obligatorio: true }
    expect(validarConfiguracion({ codigo: 'SC-PRP-CAP-02', nombre: 'x' }, [{ ...prueba, de_capacitacion: true }])).toEqual([])
    expect(validarConfiguracion({ codigo: 'SC-PRP-CAP-02', nombre: 'x' }, [prueba])).toHaveLength(1)
  })
})

describe('B-23 · negativa a realizar una tarea', () => {
  it('el trabajador registra la suya desde la pantalla, con su ficha ya elegida', async () => {
    const { api } = renderApp()
    const user = await ingresar('trabajador@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Registros' }))
    await user.click(await screen.findByRole('link', { name: 'Registrar una negativa' }))
    const persona = await screen.findByLabelText(/Trabajador que se niega/)
    expect(persona).toHaveValue('1')
    expect(within(persona).getAllByRole('option').filter((o) => (o as HTMLOptionElement).value)).toHaveLength(1)
    await user.type(screen.getByLabelText(/^Tarea/), 'Izaje')
    await user.type(screen.getByLabelText(/Riesgo detectado/), 'Viento fuerte')
    await user.click(screen.getAllByRole('button', { name: /Firmar/ })[0])
    dibujarFirma(document.body)
    await user.click(screen.getByRole('button', { name: 'Aceptar firma' }))
    await user.click(screen.getByRole('button', { name: /Enviar/ }))
    await user.click(await screen.findByRole('link', { name: 'Volver a mis registros' }))
    expect(await screen.findByText(/Negativa a realizar una tarea/)).toBeInTheDocument()
    await api.login('prevencion@andinos.cl', 'demo1234', '76.543.210-3')
    expect((await api.listarAlertas()).filter((a) => a.tipo === 'NEGATIVA')).toHaveLength(1)
  })

  it('no puede registrar la de otra persona ni otro formato', async () => {
    const s = await conSesion('trabajador@andinos.cl')
    await expect(negarse(s, 2)).rejects.toMatchObject({ status: 403 })
    await expect(rendir(s, ['0', '1', '1'], 1)).rejects.toMatchObject({ status: 403 })
  })

  it('el prevencionista evalúa, decide y firma; la alerta se apaga', async () => {
    const { api } = renderApp()
    const user = await ingresar('prevencion@andinos.cl')
    const { usuario } = await conSesion('supervisor@andinos.cl', api)
    const r = await negarse({ api, usuario })
    await api.login('prevencion@andinos.cl', 'demo1234', '76.543.210-3')
    await user.click(await screen.findByRole('link', { name: 'Registros' }))
    await user.click(await screen.findByRole('button', { name: 'Evaluar y resolver' }))
    expect(screen.queryByRole('button', { name: 'Aprobar' })).not.toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText('Decisión sobre la tarea'), 'MODIFICADA')
    await user.type(screen.getByLabelText('Evaluación del riesgo'), 'Ráfagas sobre el límite')
    await user.click(screen.getByRole('button', { name: 'Guardar resolución' }))
    expect(screen.getByRole('alert')).toHaveTextContent('medidas')
    await user.type(screen.getByLabelText('Medidas adicionales'), 'Esperar a que baje el viento')
    await user.click(screen.getByRole('button', { name: /Firmar/ }))
    dibujarFirma(document.body)
    await user.click(screen.getByRole('button', { name: 'Aceptar firma' }))
    await user.click(screen.getByRole('button', { name: 'Guardar resolución' }))
    expect(await screen.findByText('Tarea modificada')).toBeInTheDocument()
    expect(await api.obtenerRegistro(r.id)).toMatchObject({ estado: 'APROBADO', resolucion: { decision: 'MODIFICADA', medidas: 'Esperar a que baje el viento' } })
    expect((await api.listarAlertas()).filter((a) => a.tipo === 'NEGATIVA')).toHaveLength(0)
    await expect(api.validarRegistro(r.id, 'APROBADO')).rejects.toMatchObject({ status: 400 })
  })
})

describe('B-21 · faenas, nómina y tareas', () => {
  it('edita una faena y da de baja a un trabajador sin borrarlo', async () => {
    const { api } = renderApp()
    const user = await ingresar('admin@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Faenas y nómina' }))
    await user.click(await screen.findByRole('button', { name: 'Editar Montaje estructural Galpón 3' }))
    const nombre = within(screen.getByRole('form', { name: 'Editar faena' })).getByDisplayValue('Montaje estructural Galpón 3')
    await user.clear(nombre)
    await user.type(nombre, 'Montaje Galpón 4')
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    expect((await screen.findAllByRole('cell', { name: 'Montaje Galpón 4' })).length).toBeGreaterThan(0)
    await user.click(screen.getByRole('button', { name: 'Dar de baja a Luis Muñoz' }))
    expect(await screen.findByRole('button', { name: 'Reincorporar a Luis Muñoz' })).toBeInTheDocument()
    expect((await api.requisitosTrabajadores()).some((t) => t.nombre === 'Luis Muñoz')).toBe(false)
  })

  it('el prevencionista crea faenas, pero no administra la nómina', async () => {
    renderApp()
    const user = await ingresar('prevencion@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Faenas y nómina' }))
    expect(await screen.findByRole('form', { name: 'Nueva faena' })).toBeInTheDocument()
    expect(screen.queryByRole('form', { name: 'Agregar trabajador' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Dar de baja/ })).not.toBeInTheDocument()
  })

  it('la tarea programada avisa el documento que falta', async () => {
    const { api } = await conSesion('admin@andinos.cl')
    const t = await api.programarTarea({ servicio_id: 1, formato_id: 1, frecuencia: 'DIARIA', fecha_inicio: hoyIso(), hora: '09:00', responsable: 'SUPERVISOR',
      cargos: ['Rigger'], procedimiento: 'PTS-04', documentos: ['Plan de izaje'] })
    expect(t).toMatchObject({ cargos: ['Rigger'], procedimiento: 'PTS-04', documentos_faltantes: ['Plan de izaje'] })
  })
})

describe('B-22 · cierre diario', () => {
  it('con observaciones, lo pendiente queda en el panel; sin tareas no hay cierre completo', async () => {
    const { api, usuario } = await conSesion('admin@andinos.cl')
    const pendientes = (await api.estadoCierre(1)).pendientes.length
    expect(pendientes).toBeGreaterThan(0)
    await api.cerrarDia(1, 'CON_OBSERVACIONES', 'Lluvia')
    expect((await api.panelCumplimiento()).justificados).toHaveLength(pendientes)
    const faena = await api.crearServicio({ empresa_id: usuario.empresa_id!, nombre: 'Sin tareas', mandante: 'M', lugar: '', fecha_inicio: hoyIso(), fecha_termino: null })
    await expect(api.cerrarDia(faena.id, 'COMPLETO', '')).rejects.toMatchObject({ status: 400 })
  })

  it('el cierre se descarga en PDF', async () => {
    const { api } = renderApp()
    const user = await ingresar('supervisor@andinos.cl')
    await screen.findByLabelText(/Avance diario/)
    await api.cerrarDia(1, 'CON_OBSERVACIONES', 'Lluvia')
    const descargar = vi.spyOn(api, 'descargarArchivo').mockResolvedValue(undefined)
    await user.click(screen.getByRole('link', { name: 'Cierre diario' }))
    await user.click(await screen.findByRole('button', { name: /^⬇ Descargar PDF/ }))
    await waitFor(() => expect(descargar).toHaveBeenCalledWith('/api/cierres/1/pdf/', expect.stringMatching(/^cierre_\d{8}_000001\.pdf$/)))
  })
})
