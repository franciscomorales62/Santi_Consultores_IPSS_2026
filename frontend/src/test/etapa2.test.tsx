// Etapa 2 de la hoja de ruta: documentos por trabajador y faena, alcance del supervisor y registros del trabajador.
import { screen, waitFor, within } from '@testing-library/react'
import { crearMockApi } from '../api/mock/mockApi'
import { CLAVE_DEMO } from '../api/mock/data'
import { ingresar } from './login'
import { renderApp } from './renderApp'

const sesion = async (api: ReturnType<typeof crearMockApi>, correo: string) => (await api.login(correo, CLAVE_DEMO)).usuario
const FAENA = 'Montaje estructural Galpón 3'

async function abrirDocumentos(correo: string, api = crearMockApi(0)) {
  renderApp('/login', api)
  const user = await ingresar(correo)
  await user.click(await screen.findByRole('link', { name: 'Documentos' }))
  await screen.findByText('Contrato de trabajo')
  return user
}

describe('B-13 · faena y trabajadores del documento', () => {
  it('la carga masiva guarda faena y varios trabajadores, y se filtra por ambos', async () => {
    const user = await abrirDocumentos('admin@andinos.cl')
    await user.click(screen.getByRole('button', { name: /Carga masiva/ }))
    const form = screen.getByRole('form', { name: 'Carga masiva de documentos' })
    await user.selectOptions(within(form).getByLabelText('Carpeta de destino'), 'Capacitación')
    await user.type(within(form).getByLabelText('Tipo de documento'), 'Certificado')
    await user.selectOptions(within(form).getByLabelText('Faena (opcional)'), FAENA)
    for (const id of ['3', '4', '5']) await user.selectOptions(within(form).getByLabelText('Trabajador (opcional)'), id)
    await user.upload(within(form).getByLabelText('Archivos'), new File(['%PDF'], 'altura.pdf', { type: 'application/pdf' }))
    await user.click(within(form).getByRole('button', { name: 'Subir archivos' }))
    expect(await screen.findByText(/Carlos Soto y 2 más/)).toBeInTheDocument()

    await user.selectOptions(screen.getByLabelText('Faena'), FAENA)
    expect(screen.getByText('altura')).toBeInTheDocument()
    expect(screen.queryByText('Certificado F30-1')).not.toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText('Faena'), 'Todas las faenas')
    await user.selectOptions(screen.getByLabelText('Trabajador'), 'Luis Muñoz')
    expect(screen.queryByText('altura')).not.toBeInTheDocument()
    expect(screen.getByText('Liquidación de sueldo')).toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText('Trabajador'), 'Andrés Pérez')
    expect(screen.getByText('altura')).toBeInTheDocument()
  })

  it('B-03: el administrador asigna un documento que quedó pendiente', async () => {
    const api = crearMockApi(0)
    const listar = api.listarDocumentos
    const asignar = vi.spyOn(api, 'asignarDocumento')
    api.listarDocumentos = async (...a) => (await listar(...a)).map((d) => (d.id === 4 && !asignar.mock.calls.length ? { ...d, por_asignar: true, trabajadores: [] } : d))
    const user = await abrirDocumentos('admin@andinos.cl', api)
    await user.selectOptions(screen.getByLabelText('Trabajador'), 'Por asignar')
    expect(screen.queryByText('Contrato de trabajo')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Asignar trabajador a Inducción/ }))
    await user.selectOptions(screen.getByLabelText('Trabajador (opcional)'), '2')
    await user.click(screen.getByRole('button', { name: 'Guardar asignación' }))
    await waitFor(() => expect(asignar).toHaveBeenCalledWith(expect.anything(), 4, { servicio_id: null, trabajadores_ids: [2] }))
    await waitFor(() => expect(screen.queryByRole('button', { name: /Asignar trabajador/ })).not.toBeInTheDocument())
  })
})

describe('B-04 · alcance del supervisor', () => {
  it('no recibe datos ni puede cargar en faenas ajenas', async () => {
    const api = crearMockApi(0)
    await sesion(api, 'admin@andinos.cl')
    const nueva = await api.crearServicio({ empresa_id: 1, nombre: 'Faena ajena', mandante: '', fecha_inicio: '2026-12-01', fecha_termino: null })
    const ficha = await api.crearTrabajador({ servicio_id: nueva.id, nombre: 'Ana Ajena', rut: '11.111.111-1', cargo: '' })
    const sup = await sesion(api, 'supervisor@andinos.cl')
    expect((await api.listarServicios(sup)).map((s) => s.id)).toEqual([1])
    expect((await api.listarTrabajadores(sup)).some((t) => t.id === ficha.id)).toBe(false)
    const base = { empresa_id: 1, nombre: 'X', departamento: 'RRHH' as const, carpeta: 'EPP', fecha_vencimiento: null, obligatorio: true, archivos: ['x.pdf'] }
    await expect(api.cargarDocumento(sup, { ...base, servicio_id: nueva.id })).rejects.toMatchObject({ status: 403 })
    await expect(api.cargarDocumento(sup, { ...base, trabajadores_ids: [ficha.id] })).rejects.toMatchObject({ status: 400 })
    await expect(api.asignarDocumento(sup, 1, { servicio_id: null, trabajadores_ids: [] })).rejects.toMatchObject({ status: 403 })
  })

  it('sin faenas asignadas ve un aviso y no puede llenar', async () => {
    const api = crearMockApi(0)
    for (const a of await api.listarAsignaciones()) await api.quitarAsignacion(a.id)
    renderApp('/login', api)
    const user = await ingresar('supervisor@andinos.cl')
    expect(await screen.findByRole('alert')).toHaveTextContent('No tienes faenas asignadas')
    await user.click(screen.getByRole('link', { name: /Charla diaria/ }))
    expect(await screen.findByText(/No tienes faenas asignadas/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Enviar registro' })).not.toBeInTheDocument()
  })
})

describe('B-19 · registros del trabajador', () => {
  it('ve la pantalla con los registros en que participa', async () => {
    const api = crearMockApi(0)
    vi.spyOn(api, 'paginaRegistros').mockResolvedValue({ total: 1, pagina: 1, paginas: 1, resultados: [{
      id: 1, formato_id: 1, formato: 'Charla diaria', codigo: 'SC-PRP-CHA-01', version: 1, empresa_id: 1, servicio_id: 1, usuario_id: 3,
      estado: 'ENVIADO',
      automaticos: { fecha: '2026-12-22', hora: '08:00', usuario: 'Supervisor Andinos', dispositivo: 'x', version_formato: 1, gps: null },
    }] })
    renderApp('/login', api)
    const user = await ingresar('trabajador@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Registros' }))
    expect(await screen.findByRole('heading', { name: 'Mis registros' })).toBeInTheDocument()
    expect(screen.getByText('Charla diaria')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Aprobar|Descargar PDF/ })).not.toBeInTheDocument()
  })
})
