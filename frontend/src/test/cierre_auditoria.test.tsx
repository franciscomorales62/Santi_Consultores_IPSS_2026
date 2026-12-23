// Hallazgos F-02, F-03, F-04 y F-07 de docs_auditoria/INFORME_IPSS.md.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { crearMockApi } from '../api/mock/mockApi'
import { FirmaPad } from '../components/campos/FirmaPad'
import { dibujarFirma } from './firma'
import { ingresar } from './login'
import { renderApp } from './renderApp'

afterEach(() => vi.restoreAllMocks())

describe('F-02 · bitácora por empresa', () => {
  it('el super administrador separa las acciones de cada empresa', async () => {
    const api = crearMockApi(0)
    const buscar = vi.spyOn(api, 'buscarBitacora')
    renderApp('/login', api)
    const user = await ingresar('admin@santi.cl')
    await user.click(await screen.findByRole('link', { name: 'Bitácora' }))
    expect(await screen.findByRole('columnheader', { name: 'Empresa' })).toBeInTheDocument()
    await waitFor(() => expect(within(screen.getByLabelText('Empresa')).getAllByRole('option').length).toBeGreaterThan(2))
    await user.selectOptions(screen.getByLabelText('Empresa'), 'Servicios Mineros del Norte Ltda.')
    await user.click(screen.getByRole('button', { name: 'Generar informe' }))
    await waitFor(() => expect(buscar).toHaveBeenLastCalledWith({ empresa: '2' }))
  })

  it('quien pertenece a una empresa no ve el filtro', async () => {
    renderApp()
    const user = await ingresar('admin@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Bitácora' }))
    await screen.findByRole('columnheader', { name: 'Usuario' })
    expect(screen.queryByLabelText('Empresa')).not.toBeInTheDocument()
    expect(screen.queryByRole('columnheader', { name: 'Empresa' })).not.toBeInTheDocument()
  })
})

describe('F-03 y F-04 · faena del registro', () => {
  async function conDosFaenas() {
    const api = crearMockApi(0)
    // La sesión conoce una sola faena; el servidor ya tiene dos.
    const listar = api.listarServicios.bind(api)
    vi.spyOn(api, 'listarServicios').mockImplementation(async (u) => {
      const [primera] = await listar(u)
      return [primera, { ...primera, id: 99, nombre: 'Faena nueva' }]
    })
    renderApp('/login', api)
    const user = await ingresar('prevencion@andinos.cl')
    await user.click(await screen.findByRole('link', { name: /SC-PRP-NEG-01/ }))
    return { user, faena: await screen.findByLabelText<HTMLSelectElement>('Faena') }
  }

  it('ofrece una faena creada después de ingresar', async () => {
    const { user, faena } = await conDosFaenas()
    await user.selectOptions(faena, 'Faena nueva')
    expect(faena).toHaveValue('99')
  })

  it('pregunta antes de borrar lo escrito, y solo si hay algo escrito', async () => {
    const { user, faena } = await conDosFaenas()
    const confirmar = vi.spyOn(window, 'confirm').mockReturnValue(false)
    const inicial = faena.value
    await user.selectOptions(faena, 'Faena nueva')
    expect(confirmar).not.toHaveBeenCalled()
    await user.selectOptions(faena, inicial)
    await user.type(screen.getByLabelText(/^Tarea/), 'Izaje')
    await user.selectOptions(faena, 'Faena nueva')
    expect(confirmar).toHaveBeenCalledOnce()
    expect(faena).toHaveValue(inicial)
    expect(screen.getByLabelText(/^Tarea/)).toHaveValue('Izaje')
    confirmar.mockReturnValue(true)
    await user.selectOptions(faena, 'Faena nueva')
    expect(faena).toHaveValue('99')
    expect(screen.getByLabelText(/^Tarea/)).toHaveValue('')
  })
})

describe('F-07 · proporciones de la firma', () => {
  it('el lienzo guarda la misma proporción con que se ve, también al girar el teléfono', async () => {
    const dibujar = vi.fn()
    const ctx = { beginPath() {}, moveTo: vi.fn(), lineTo() {}, stroke() {}, clearRect() {}, drawImage: dibujar, lineWidth: 0 }
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never)
    let ancho = 208
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(() => ancho)
    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(160)
    const { container } = render(<FirmaPad valor={null} onCambio={() => undefined} etiqueta="Firma" />)
    await userEvent.click(screen.getByRole('button', { name: /Firmar/ }))
    const lienzo = container.querySelector('canvas')!
    expect([lienzo.width, lienzo.height]).toEqual([520, 400])
    fireEvent.pointerDown(lienzo, { clientX: 100, clientY: 80 })
    expect(ctx.moveTo).toHaveBeenCalledWith(250, 200)
    dibujarFirma(container)
    ancho = 520
    fireEvent(window, new Event('resize'))
    expect([lienzo.width, lienzo.height]).toEqual([520, 160])
    // El dibujo anterior se copia con el mismo factor a lo ancho y a lo alto.
    expect(dibujar).toHaveBeenLastCalledWith(expect.any(HTMLCanvasElement), 0, 0, 520 / 2.5, 400 / 2.5)
    expect(screen.getByRole('button', { name: 'Aceptar firma' })).toBeEnabled()
  })
})
