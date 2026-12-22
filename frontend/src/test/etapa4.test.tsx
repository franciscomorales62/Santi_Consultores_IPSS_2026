/** Etapa 4 de la hoja de ruta: requisitos y un solo cálculo de cumplimiento. */
import { act, screen, waitFor, within } from '@testing-library/react'
import { crearMockApi } from '../api/mock/mockApi'
import type { RequisitoInput } from '../types'
import { ingresar } from './login'
import { renderApp } from './renderApp'

const base: RequisitoInput = {
  empresa_id: 1, base_legal: false, mandante: 'Minera Ficticia Uno', nombre: 'Curso de altura', tipo_documento: 'Altura', departamento: 'PRP',
  alcance: 'EMPRESA', obligatorio: true, vigencia_dias: null, dias_aviso: 30,
}
const conSesion = async (correo: string) => {
  const api = crearMockApi(0)
  const { usuario } = await api.login(correo, 'demo1234')
  return { api, usuario }
}
const escaneo = { empresa_id: 1, nombre: 'Curso', departamento: 'PRP' as const, carpeta: 'Capacitación', servicio_id: null, trabajadores_ids: [], fecha_vencimiento: null, obligatorio: true, archivos: ['data:application/pdf;base64,JVBERg=='] }

describe('B-07 · un solo cálculo', () => {
  it('todas las secciones del panel suman lo mismo y un documento nuevo cumple su requisito', async () => {
    const { api, usuario } = await conSesion('admin@andinos.cl')
    await api.crearRequisito(base)
    const antes = await api.panelCumplimiento()
    const suma = (filas: { requeridos: number; vigentes: number }[]) => [filas.reduce((n, f) => n + f.requeridos, 0), filas.reduce((n, f) => n + f.vigentes, 0)]
    expect(suma(antes.departamentos)).toEqual(suma(antes.empresas))
    expect(suma(antes.carpetas)).toEqual(suma(antes.empresas))
    expect(antes.total_pendientes).toBe(antes.empresas[0].requeridos - antes.empresas[0].vigentes + antes.empresas[0].por_vencer)
    await api.cargarDocumento(usuario, { ...escaneo, tipo: 'altura' })
    const despues = (await api.panelCumplimiento()).empresas[0]
    expect([despues.requeridos, despues.vigentes]).toEqual([antes.empresas[0].requeridos, antes.empresas[0].vigentes + 1])
  })

  it('el panel se actualiza solo y la barra filtra los pendientes', async () => {
    const { api } = renderApp()
    const user = await ingresar('admin@andinos.cl')
    await screen.findByLabelText(/Cumplimiento \d+ por ciento/)
    await user.click(screen.getByRole('button', { name: 'Ver detalle' }))
    const tabla = screen.getByRole('table', { name: 'Detalle por departamento' })
    await user.click(within(tabla).getByRole('button', { name: /Ver pendientes de RRHH/ }))
    expect(screen.getByRole('heading', { name: 'Pendientes (1)' })).toBeInTheDocument()
    expect(screen.getByText('Liquidación de sueldo')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Ver todos' }))
    expect(screen.queryByText('Curso de altura')).not.toBeInTheDocument()
    await api.crearRequisito(base)
    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
    expect(await screen.findByText('Curso de altura')).toBeInTheDocument()
  })
})

describe('B-14, B-15 y B-16 · catálogo de requisitos', () => {
  it('reactiva un requisito quitado y rechaza el repetido', async () => {
    const { api } = await conSesion('admin@andinos.cl')
    const r = await api.crearRequisito(base)
    await expect(api.crearRequisito({ ...base, tipo_documento: 'ALTURA' })).rejects.toMatchObject({ status: 400 })
    await api.desactivarRequisito(r.id)
    expect(await api.crearRequisito({ ...base, nombre: 'Otro nombre' })).toMatchObject({ id: r.id, nombre: 'Otro nombre' })
  })

  it('la base legal solo la define Santi Consultores y rige en todas las empresas', async () => {
    const cliente = await conSesion('admin@andinos.cl')
    await expect(cliente.api.crearRequisito({ ...base, base_legal: true })).rejects.toMatchObject({ status: 403 })
    const santi = await conSesion('admin@santi.cl')
    const r = await santi.api.crearRequisito({ ...base, base_legal: true })
    const filas = (await santi.api.listarRequisitos()).filter((x) => x.id === r.id)
    expect(filas.length).toBe((await santi.api.listarEmpresas(santi.usuario)).length)
    expect(filas.every((x) => x.base_legal && x.mandante === '')).toBe(true)
  })

  it('se edita, se filtra por estado y muestra su historial', async () => {
    renderApp()
    const user = await ingresar('admin@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Requisitos y alertas' }))
    await user.click(await screen.findByRole('button', { name: 'Editar Certificado F30 de antecedentes laborales' }))
    const form = screen.getByRole('form', { name: 'Editar requisito' })
    await user.clear(within(form).getByLabelText('Requisito'))
    await user.type(within(form).getByLabelText('Requisito'), 'F30 mensual')
    await user.click(within(form).getByRole('button', { name: 'Guardar requisito' }))
    await user.click(await screen.findByRole('button', { name: 'Historial de F30 mensual' }))
    const historial = await screen.findByRole('table', { name: 'Historial de estados' })
    expect(within(historial).getByText('Falta')).toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText('Estado del requisito'), 'VIGENTE')
    expect(screen.queryByRole('button', { name: 'Editar F30 mensual' })).not.toBeInTheDocument()
  })
})

describe('RF_07 CA2 · documentos exigidos a cada trabajador', () => {
  it('se generan al agregarlo a la faena, según el mandante', async () => {
    const { api } = await conSesion('admin@andinos.cl')
    await api.crearRequisito({ ...base, alcance: 'TRABAJADOR' })
    await api.crearRequisito({ ...base, alcance: 'TRABAJADOR', mandante: 'Otro', tipo_documento: 'Otro' })
    const t = await api.crearTrabajador({ servicio_id: 1, nombre: 'Ana Díaz', rut: '15555555-6', cargo: '' })
    const ana = (await api.requisitosTrabajadores()).find((x) => x.id === t.id)!
    expect(ana).toMatchObject({ total: 1, al_dia: 0 })
    expect(ana.documentos.map((d) => [d.tipo_documento, d.estado])).toEqual([['Altura', 'FALTA']])
  })

  it('se ven en la nómina y el trabajador ve solo los suyos', async () => {
    const { api } = await conSesion('admin@andinos.cl')
    await api.crearRequisito({ ...base, alcance: 'TRABAJADOR' })
    renderApp('/login', api)
    const user = await ingresar('admin@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Faenas y nómina' }))
    await user.click(await screen.findByRole('button', { name: 'Ver documentos de Pedro Rojas' }))
    expect(within(screen.getByRole('table', { name: 'Documentos exigidos a Pedro Rojas' })).getByText('Curso de altura')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Cerrar sesión' }))
    await ingresar('trabajador@andinos.cl')
    expect(await screen.findByRole('heading', { name: 'Documentos que debes tener al día (0 de 1)' })).toBeInTheDocument()
    expect(screen.getAllByRole('table')).toHaveLength(1)
  })
})

describe('Documentos · tipo y estado', () => {
  it('permite indicar el tipo de un escaneo antiguo y filtrar por estado', async () => {
    const { api, usuario } = await conSesion('admin@andinos.cl')
    await api.crearRequisito(base)
    await api.cargarDocumento(usuario, { ...escaneo, nombre: 'Escaneo antiguo' })
    renderApp('/login', api)
    const user = await ingresar('admin@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Documentos' }))
    await user.click(await screen.findByRole('button', { name: 'Indicar tipo de Escaneo antiguo' }))
    await user.type(screen.getAllByLabelText('Tipo de documento').find((e) => e.tagName === 'INPUT')!, 'Altura')
    await user.click(screen.getByRole('button', { name: 'Guardar tipo' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Indicar tipo de Escaneo antiguo' })).not.toBeInTheDocument())
    expect((await api.listarRequisitos()).find((r) => r.tipo_documento === 'Altura')!.estado).toBe('VIGENTE')
    await user.selectOptions(screen.getByLabelText('Estado'), 'VENCIDO')
    expect(screen.queryByText('Escaneo antiguo')).not.toBeInTheDocument()
    expect(screen.getByText('Inducción ODI / Derecho a Saber')).toBeInTheDocument()
  })
})
