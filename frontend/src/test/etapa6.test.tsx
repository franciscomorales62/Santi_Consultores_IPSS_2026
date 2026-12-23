/** Etapa 6 de la hoja de ruta: trabajo sin conexión. */
import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { crearMockApi } from '../api/mock/mockApi'
import { ApiError, type ApiService } from '../api/types'
import type { RegistroInput, Usuario } from '../types'
import { encolar, resumirPendientes, sincronizar } from '../utils/colaSinConexion'
import { actualizarCopia, leerCopia, tareasSinSenal } from '../utils/copiaLocal'
import { hoyIso } from '../utils/formatos'
import { dibujarFirma } from './firma'
import { ingresar } from './login'
import { renderApp } from './renderApp'

const SIN_RED = () => Promise.reject(new TypeError('Sin conexión con el servidor.'))

/** La API de la demo con una red que se puede cortar, como la de Django. */
function apiConRed() {
  const base = crearMockApi(0)
  let red = true
  const api = new Proxy(base, {
    get(o, k) {
      if (k === 'admiteSinConexion') return true
      const v = o[k as keyof ApiService]
      if (typeof v !== 'function') return v
      return (...a: unknown[]) => (red ? (v as (...x: unknown[]) => unknown).apply(o, a) : SIN_RED())
    },
  })
  return { api, base, cortar: () => { red = false }, volver: () => { red = true; act(() => { window.dispatchEvent(new Event('online')) }) } }
}
const guardado = () => localStorage.getItem('santiapp.copia') ?? '[]'
const registro = (extra: Partial<RegistroInput> = {}): RegistroInput => ({
  formato_id: 1, codigo: 'SC-PRP-CHA-01', version: 1, empresa_id: 1, servicio_id: 1, usuario_id: 3, valores: {},
  automaticos: { fecha: hoyIso(), hora: '08:10', usuario: 'S', dispositivo: 'm', version_formato: 1, gps: null }, ...extra,
})
beforeEach(() => localStorage.clear())
afterEach(() => vi.restoreAllMocks())
const dueno = { id: 3, clave_local: 'secreto' }

/** La demo no entrega la clave del dispositivo; Django sí. */
function conClaveLocal(api: ApiService) {
  const login = api.login.bind(api)
  api.login = async (...a) => { const s = await login(...a); return { ...s, usuario: { ...s.usuario, clave_local: 'secreto' } } }
}

/** Ingresa con señal, espera la copia, cierra la app y la vuelve a abrir sin red. */
async function reabrirSinRed() {
  const red = apiConRed()
  conClaveLocal(red.base)
  const primera = renderApp('/login', red.api)
  await ingresar('supervisor@andinos.cl')
  await waitFor(() => expect(JSON.parse(guardado())).toHaveLength(2), { timeout: 4000 })
  primera.unmount()
  sessionStorage.clear()
  red.cortar()
  renderApp('/login', red.api)
  return red
}

describe('B-24 · abrir la app sin señal', () => {
  it('ingresa con su contraseña, llena una charla y se envía sola al volver la señal', async () => {
    const red = apiConRed()
    conClaveLocal(red.base)
    const primera = renderApp('/login', red.api)
    await ingresar('supervisor@andinos.cl')
    await waitFor(() => expect(JSON.parse(guardado())).toHaveLength(2), { timeout: 4000 })
    // Ni la contraseña, ni el correo, ni la nómina quedan a la vista en el dispositivo.
    for (const dato of ['demo1234', 'supervisor@andinos.cl', 'Luis Muñoz', 'secreto']) expect(guardado()).not.toContain(dato)
    primera.unmount()
    sessionStorage.clear()
    red.cortar()

    renderApp('/login', red.api)
    const user = await ingresar('supervisor@andinos.cl')
    expect(await screen.findByText(/Sin señal: puedes llenar la charla y la asistencia/)).toBeInTheDocument()
    expect(screen.getAllByRole('listitem')).toHaveLength(2)
    await user.click(screen.getByText('Charla diaria de 5 minutos'))
    await user.selectOptions(await screen.findByLabelText(/Tema/), 'Uso de EPP')
    await user.click(screen.getByRole('button', { name: '+ Agregar fila' }))
    expect(within(screen.getAllByLabelText(/^Trabajador/)[0]).getByRole('option', { name: /Luis Muñoz/ })).toBeInTheDocument()
    // Al volver la señal, la sesión se recupera sin interrumpir el formulario.
    const crear = vi.spyOn(red.base, 'crearRegistro').mockResolvedValue({} as never)
    await encolar(registro(), dueno)
    expect(await screen.findByText('1 sin enviar')).toBeInTheDocument()
    red.volver()
    await waitFor(() => expect(crear).toHaveBeenCalled())
    await waitFor(() => expect(screen.queryByText('1 sin enviar')).not.toBeInTheDocument(), { timeout: 5000 })
    expect(screen.getByLabelText(/Tema/)).toHaveValue('Uso de EPP')
  }, 15000)

  it('sin un ingreso previo lo explica, y con otra contraseña no entra', async () => {
    const red = await reabrirSinRed()
    await ingresar('supervisor@andinos.cl', 'otraClave1')
    expect(await screen.findByRole('alert')).toHaveTextContent('Credenciales no válidas')
    const user = userEvent.setup()
    await user.clear(screen.getByLabelText('Correo'))
    await user.type(screen.getByLabelText('Correo'), 'prevencion@andinos.cl')
    await user.click(screen.getByRole('button', { name: 'Ingresar' }))
    expect(await screen.findByText(/primero entra una vez con señal/)).toBeInTheDocument()
    red.volver()
  }, 15000)

  it('la copia vence a los 7 días', async () => {
    await reabrirSinRed()
    localStorage.setItem('santiapp.copia', JSON.stringify(JSON.parse(guardado()).map((c: object) => ({ ...c, guardado: new Date(Date.now() - 8 * 86400000).toISOString() }))))
    await ingresar('supervisor@andinos.cl')
    expect(await screen.findByRole('alert')).toHaveTextContent('primero entra una vez con señal')
  }, 15000)

  it('si se recargó la página, pide ingresar de nuevo cuando vuelve la señal', async () => {
    const red = await reabrirSinRed()
    await ingresar('supervisor@andinos.cl')
    await screen.findByText(/Sin señal: puedes/)
    vi.spyOn(red.base, 'login').mockRejectedValue(new ApiError('Credenciales no válidas.', 401)) // la clave cambió mientras tanto
    red.volver()
    expect(await screen.findByText(/Volvió la señal. Ingresa de nuevo/)).toBeInTheDocument()
  }, 15000)

  it('lo guardado en el dispositivo cuenta como hecho en las tareas', async () => {
    const api = crearMockApi(0)
    const { usuario } = await api.login('supervisor@andinos.cl', 'demo1234')
    const u: Usuario = { ...usuario, clave_local: 'secreto' }
    api.admiteSinConexion = true
    await actualizarCopia(api, u, true)
    const copia = (await leerCopia(u))!
    expect(copia.formatos.map((f) => f.codigo).sort()).toEqual(['SC-PRP-CHA-01', 'SC-RRHH-ASI-01'])
    expect(await leerCopia({ ...u, clave_local: 'otra' })).toBeNull()
    const temprano = new Date(new Date().setHours(0, 1))
    const estado = async () => tareasSinSenal(copia, await resumirPendientes(u), u, temprano).eventos.find((e) => e.codigo === 'SC-PRP-CHA-01')!.estado
    expect(await estado()).toBe('PENDIENTE')
    await encolar(registro(), u)
    expect(await estado()).toBe('CUMPLIDA')
  })
})

describe('B-25 · registros pendientes', () => {
  it('muestra el motivo, permite reintentar uno y descartar el que no sirve', async () => {
    const { api } = renderApp()
    const user = await ingresar('supervisor@andinos.cl')
    const { usuario } = JSON.parse(sessionStorage.getItem('santiapp.sesion.v2')!)
    const crear = vi.spyOn(api, 'crearRegistro').mockRejectedValue(new ApiError('Hay trabajadores que no pertenecen a la nómina', 400))
    await act(async () => { await encolar(registro(), usuario) })
    await user.click(await screen.findByText('1 sin enviar'))
    const tabla = await screen.findByRole('list', { name: 'Registros sin enviar' })
    expect(within(tabla).getByText('Por enviar')).toBeInTheDocument()
    await user.click(within(tabla).getByRole('button', { name: /Reintentar/ }))
    expect(await screen.findByText('Hay trabajadores que no pertenecen a la nómina')).toBeInTheDocument()
    expect(screen.getByText('Con error')).toBeInTheDocument()
    crear.mockResolvedValueOnce({} as never)
    await user.click(screen.getByRole('button', { name: 'Reintentar todos' }))
    expect(await screen.findByText(/todo llegó al servidor/)).toBeInTheDocument()

    await act(async () => { await encolar(registro(), usuario); await sincronizar(api, usuario) })
    const confirmar = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
    await user.click(await screen.findByRole('button', { name: /Descartar/ }))
    expect(await resumirPendientes(usuario)).toHaveLength(1)
    await user.click(screen.getByRole('button', { name: /Descartar/ }))
    expect(await screen.findByText(/todo llegó al servidor/)).toBeInTheDocument()
    expect(confirmar).toHaveBeenCalledTimes(2)
  })

  it('si el dispositivo no tiene espacio, avisa y conserva el formulario', async () => {
    const { api } = renderApp()
    const user = await ingresar('supervisor@andinos.cl')
    await user.click(await screen.findByText('Entrega de EPP', { exact: false }))
    vi.spyOn(api, 'crearRegistro').mockImplementation(SIN_RED)
    await screen.findByRole('button', { name: /Enviar registro/ })
    await user.click(screen.getByRole('button', { name: '+ Agregar fila' }))
    for (const s of screen.getAllByRole('combobox')) {
      const o = within(s).getAllByRole('option').find((x) => (x as HTMLOptionElement).value)
      if (o) await user.selectOptions(s, o)
    }
    for (const t of screen.queryAllByRole('textbox')) if (!(t as HTMLInputElement).value) await user.type(t, '1')
    for (const n of screen.queryAllByRole('spinbutton')) { await user.clear(n); await user.type(n, '1') }
    for (const c of screen.queryAllByRole('checkbox').slice(0, 1)) await user.click(c)
    while (screen.queryAllByRole('button', { name: /Firmar/ }).length) {
      await user.click(screen.getAllByRole('button', { name: /Firmar/ })[0])
      dibujarFirma(document.body)
      await user.click(screen.getByRole('button', { name: 'Aceptar firma' }))
    }
    const lleno = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('lleno', 'QuotaExceededError') })
    await user.click(screen.getByRole('button', { name: /Enviar registro/ }))
    expect(await screen.findByText(/no se pudo guardar el registro en este dispositivo/)).toBeInTheDocument()
    expect(screen.queryByText('Guardado sin conexión')).not.toBeInTheDocument()
    lleno.mockRestore()
    await user.click(screen.getByRole('button', { name: /Enviar registro/ }))
    expect(await screen.findByText('Guardado sin conexión')).toBeInTheDocument()
  }, 15000)

  it('un servidor caído (502) deja el registro pendiente; el envío automático no insiste con los que tienen error', async () => {
    const api = crearMockApi(0)
    const crear = vi.spyOn(api, 'crearRegistro').mockRejectedValue(new ApiError('Error 502', 502))
    await encolar(registro(), dueno)
    await sincronizar(api, dueno)
    expect((await resumirPendientes(dueno))[0].estado).toBe('PENDIENTE')
    crear.mockRejectedValue(new ApiError('no', 400))
    await sincronizar(api, dueno)
    crear.mockClear()
    await sincronizar(api, dueno, () => true, (g) => g.estado !== 'ERROR')
    expect(crear).not.toHaveBeenCalled()
  })
})
