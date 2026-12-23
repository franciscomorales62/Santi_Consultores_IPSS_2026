// Etapa 1 de la hoja de ruta: sesión (B-02, B-28, B-36) y registros pendientes por autor (B-06, RNF_01).
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CLAVE_SESION, EVENTO_SESION_VENCIDA, guardarTokens } from '../api'
import { crearHttpApi } from '../api/httpApi'
import { crearMockApi } from '../api/mock/mockApi'
import { ApiError } from '../api/types'
import { CADA_RENOVACION, LIMITE_INACTIVIDAD } from '../auth/inactividad'
import type { RegistroInput } from '../types'
import { contarPendientes, encolar, listarPendientes, sincronizar } from '../utils/colaSinConexion'
import { ingresar } from './login'
import { renderApp } from './renderApp'

afterEach(() => { localStorage.clear(); vi.useRealTimers(); vi.unstubAllGlobals() })

const json = (status: number, cuerpo: unknown) => Promise.resolve(new Response(status === 204 ? null : JSON.stringify(cuerpo), { status }))
const guardada = () => JSON.parse(sessionStorage.getItem(CLAVE_SESION)!)

/** Servidor mínimo con refresh de un solo uso, como SimpleJWT con lista negra. */
function servidor() {
  let n = 1
  const revocados = new Set<string>()
  const fetchMock = vi.fn(async (url: string, op: RequestInit) => {
    await new Promise((r) => setTimeout(r, 1))
    if (url.endsWith('/auth/refresh/')) {
      const { refresh } = JSON.parse(op.body as string)
      if (revocados.has(refresh)) return json(401, { detail: 'usado' })
      revocados.add(refresh)
      n++
      return json(200, { access: `A${n}`, refresh: `R${n}` })
    }
    if (url.endsWith('/auth/salir/')) { revocados.add(JSON.parse(op.body as string).refresh); return json(204, null) }
    return (op.headers as Record<string, string>).Authorization === `Bearer A${n}` && n > 1 ? json(200, []) : json(401, { detail: 'vencido' })
  })
  vi.stubGlobal('fetch', fetchMock)
  return { fetchMock, revocados, renovaciones: () => fetchMock.mock.calls.filter(([u]) => u.endsWith('/auth/refresh/')).length }
}

function almacen() {
  let par = { token: 'A1', refresh: 'R1' }
  return { leer: () => par, guardar: (token: string, refresh?: string) => { par = { token, refresh: refresh! } }, vencida: vi.fn() }
}

describe('Renovación y cierre de sesión', () => {
  it('B-36: varias solicitudes simultáneas comparten una sola renovación', async () => {
    const s = servidor()
    const a = almacen()
    const api = crearHttpApi('/api', a)
    await Promise.all([api.listarFormatos(), api.listarAlertas(), api.listarRequisitos(), api.listarBitacora()])
    expect(s.renovaciones()).toBe(1)
    expect(a.leer().refresh).toBe('R2')
    expect(a.vencida).not.toHaveBeenCalled()
  })

  it('B-02: salir durante una renovación también cierra el token nuevo', async () => {
    const s = servidor()
    const api = crearHttpApi('/api', almacen())
    const lectura = api.listarFormatos()
    while (!s.renovaciones()) await new Promise((r) => setTimeout(r, 0))
    await api.salir!('R1')
    await lectura.catch(() => undefined)
    expect([...s.revocados]).toEqual(expect.arrayContaining(['R1', 'R2']))
  })

  it('una renovación rechazada avisa que la sesión venció', async () => {
    vi.stubGlobal('fetch', vi.fn(() => json(401, { detail: 'x' })))
    const a = almacen()
    await expect(crearHttpApi('/api', a).listarFormatos()).rejects.toMatchObject({ status: 401 })
    expect(a.vencida).toHaveBeenCalledOnce()
  })

  async function conSesion() {
    const api = crearMockApi(0)
    api.salir = vi.fn(async () => undefined)
    api.renovarSesion = vi.fn(async () => true)
    const login = api.login
    api.login = async (...x) => ({ ...(await login(...x)), refresh: 'inicial' })
    renderApp('/login', api)
    await ingresar('supervisor@andinos.cl')
    await screen.findByRole('button', { name: 'Cerrar sesión' })
    return api
  }

  it('B-02: "Cerrar sesión" revoca el token vigente, no el del inicio', async () => {
    const api = await conSesion()
    guardarTokens('t2', 'renovado')
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar sesión' }))
    expect(api.salir).toHaveBeenCalledWith('renovado')
    expect(sessionStorage.getItem(CLAVE_SESION)).toBeNull()
  })

  it('B-28: cierra la sesión a los 30 minutos sin actividad y explica el motivo', async () => {
    const api = await conSesion()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.now() + LIMITE_INACTIVIDAD - 60_000)
    fireEvent.keyDown(window, { key: 'a' }) // hay actividad: el plazo vuelve a empezar
    vi.setSystemTime(Date.now() + LIMITE_INACTIVIDAD - 60_000)
    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
    expect(guardada().usuario.rol).toBe('SUPERVISOR')
    vi.setSystemTime(Date.now() + 120_000)
    fireEvent.pointerDown(window) // el primer toque no revive una sesión vencida
    expect(await screen.findByText(/30 minutos sin actividad/)).toBeInTheDocument()
    expect(api.salir).toHaveBeenCalledOnce()
  })

  it('mantiene la sesión mientras la persona llena un formulario largo', async () => {
    const api = await conSesion()
    vi.useFakeTimers({ toFake: ['Date'] })
    // La primera renovación responde a los toques del ingreso.
    vi.setSystemTime(Date.now() + CADA_RENOVACION + 1000)
    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
    vi.mocked(api.renovarSesion!).mockClear()
    vi.setSystemTime(Date.now() + CADA_RENOVACION + 1000)
    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
    expect(api.renovarSesion).not.toHaveBeenCalled() // sin actividad no se renueva
    fireEvent.keyDown(window, { key: 'a' })
    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
    expect(api.renovarSesion).toHaveBeenCalledOnce()
  })

  it('una sesión vencida en el servidor vuelve al ingreso', async () => {
    await conSesion()
    act(() => { window.dispatchEvent(new Event(EVENTO_SESION_VENCIDA)) })
    expect(await screen.findByText(/Tu sesión venció/)).toBeInTheDocument()
  })
})

describe('B-41 · documentos del trabajador', () => {
  it('su pantalla no pide la nómina, que el servidor le niega', async () => {
    const api = crearMockApi(0)
    vi.spyOn(api, 'listarTrabajadores').mockRejectedValue(new ApiError('Tu rol no tiene acceso a esta información', 403))
    renderApp('/login', api)
    await ingresar('trabajador@andinos.cl')
    expect(await screen.findByRole('heading', { name: 'Documentos' })).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByText('Cargando…')).not.toBeInTheDocument())
    expect(screen.queryByText(/no tiene acceso/)).not.toBeInTheDocument()
  })
})

describe('B-06 · registros pendientes por autor', () => {
  const ana = { id: 3, clave_local: 'secreto-de-ana' }
  const luis = { id: 4, clave_local: 'secreto-de-luis' }
  const datos = (usuario_id: number, detalle = 'dato de salud'): RegistroInput => ({
    formato_id: 1, codigo: 'SC-PRP-CHA-01', version: 1, empresa_id: 1, servicio_id: 1, usuario_id, valores: { detalle },
    automaticos: { fecha: '2026-12-22', hora: '08:00', usuario: 'Ana', dispositivo: 'm', version_formato: 1, gps: null },
  })
  const enDisco = () => localStorage.getItem('santiapp.cola_registros')!

  it('otra cuenta no los ve, no los envía y no puede leerlos en el dispositivo', async () => {
    const api = crearMockApi(0)
    const crear = vi.spyOn(api, 'crearRegistro').mockResolvedValue({} as never)
    await encolar(datos(ana.id), ana)
    expect(await contarPendientes(luis)).toBe(0)
    expect(await sincronizar(api, luis)).toBe(0)
    expect(crear).not.toHaveBeenCalled()
    expect(enDisco()).not.toContain('dato de salud')
    expect((await listarPendientes({ ...ana, clave_local: luis.clave_local }))[0]).toMatchObject({ datos: null, estado: 'ERROR' })
    expect(await sincronizar(api, ana)).toBe(1)
    expect(crear.mock.calls[0][0].valores).toEqual({ detalle: 'dato de salud' })
    expect(await contarPendientes(ana)).toBe(0)
  })

  it('cifra registros con fotos grandes', async () => {
    const foto = 'data:image/jpeg;base64,' + 'A'.repeat(3_000_000)
    // jsdom limita localStorage a 5 MB: se comprueba el cifrado directamente.
    const { cifrar, descifrar } = await import('../utils/cifradoLocal')
    const c = await cifrar(datos(3, foto), 'x')
    expect((await descifrar(c, 'x')).valores.detalle).toBe(foto)
  })

  it('los guardados por la versión anterior conservan su autor', async () => {
    localStorage.setItem('santiapp.cola_registros', JSON.stringify([{ id_cliente: 'viejo', datos: datos(ana.id), estado: 'PENDIENTE', guardado: '2026-12-21' }]))
    expect([await contarPendientes(ana), await contarPendientes(luis)]).toEqual([1, 0])
  })

  it('si la sesión cambia a mitad del envío, se detiene y el registro sigue pendiente', async () => {
    const api = crearMockApi(0)
    let vigente = true
    const crear = vi.spyOn(api, 'crearRegistro').mockImplementation(async () => { vigente = false; throw new ApiError('otra cuenta', 409) })
    for (const id of ['1', '2', '3', '4', '5']) await encolar(datos(ana.id, id), ana)
    await sincronizar(api, ana, () => vigente)
    // Se envían de a tres: los que ya iban en camino terminan, y no se inicia ninguno más.
    expect(crear.mock.calls.length).toBeLessThanOrEqual(3)
    expect((await listarPendientes(ana)).map((p) => p.estado)).toEqual(Array(5).fill('PENDIENTE'))
  })

  it('con la sesión vencida al enviar, el registro queda pendiente', async () => {
    const api = crearMockApi(0)
    vi.spyOn(api, 'crearRegistro').mockRejectedValue(new ApiError('vencida', 401))
    await encolar(datos(ana.id), ana)
    await sincronizar(api, ana)
    await waitFor(async () => expect((await listarPendientes(ana))[0].estado).toBe('PENDIENTE'))
  })
})
