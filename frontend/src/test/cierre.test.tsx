// Pruebas del cierre EA3 (informe de brechas): firma en canvas, recuperación, faenas, cierre diario,
// bitácora por fechas, detalle del registro, prueba de capacitación y cola sin conexión.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { crearMockApi } from '../api/mock/mockApi'
import { FirmaPad } from '../components/campos/FirmaPad'
import { encolar, listarPendientes, sincronizar } from '../utils/colaSinConexion'
import { preguntasATexto, preguntasDesdeTexto, validarConfiguracion } from '../utils/constructor'
import { validarRegistro } from '../utils/validacion'
import { dibujarFirma } from './firma'
import { ingresar } from './login'
import { renderApp } from './renderApp'

const autor = { id: 3, clave_local: 'secreto-del-supervisor' }

afterEach(() => localStorage.clear())

describe('RF_10 · firma dibujada en canvas', () => {
  it('H-01: sin trazo no se acepta; "Limpiar" vuelve a dejarla vacía', async () => {
    const onCambio = vi.fn()
    const { container } = render(<FirmaPad valor={null} onCambio={onCambio} etiqueta="Firma" />)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: /Firmar/ }))
    const aceptar = screen.getByRole('button', { name: 'Aceptar firma' })
    expect(aceptar).toBeDisabled()
    dibujarFirma(container)
    expect(aceptar).toBeEnabled()
    await user.click(screen.getByRole('button', { name: 'Limpiar' }))
    expect(aceptar).toBeDisabled()
    expect(onCambio).not.toHaveBeenCalled()
  })

  it('H-02: usa escalas separadas en X e Y (lienzo angosto en celular)', async () => {
    const { container } = render(<FirmaPad valor={null} onCambio={() => undefined} etiqueta="Firma" />)
    await userEvent.setup().click(screen.getByRole('button', { name: /Firmar/ }))
    const lienzo = container.querySelector('canvas')!
    const ctx = { beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn(), clearRect: vi.fn() }
    lienzo.getContext = (() => ctx) as unknown as HTMLCanvasElement['getContext']
    // Visible: 260 × 160 px (escala X = 2, escala Y = 1).
    lienzo.getBoundingClientRect = () => ({ left: 0, top: 0, width: 260, height: 160 }) as DOMRect
    fireEvent.pointerDown(lienzo, { clientX: 100, clientY: 80 })
    expect(ctx.moveTo).toHaveBeenCalledWith(200, 80)
  })
})

describe('RF_09 · prueba de capacitación', () => {
  it('las preguntas se escriben en texto y se validan', () => {
    const preguntas = preguntasDesdeTexto('¿EPP? | *Antes de cada uso | Nunca\n¿Bloqueo? | Sí | *No')
    expect(preguntas).toEqual([
      { texto: '¿EPP?', opciones: ['Antes de cada uso', 'Nunca'], correcta: 0 },
      { texto: '¿Bloqueo?', opciones: ['Sí', 'No'], correcta: 1 },
    ])
    expect(preguntasATexto(preguntas)).toBe('¿EPP? | *Antes de cada uso | Nunca\n¿Bloqueo? | Sí | *No')
    const campo = { id: 'p', etiqueta: 'Prueba', tipo: 'prueba' as const, obligatorio: true, preguntas }
    expect(validarConfiguracion({ codigo: 'SC-PRP-CAP-01', nombre: 'Cap' }, [{ ...campo, preguntas: [] }]))
      .toContain('"Prueba" necesita al menos una pregunta')
    expect(validarRegistro([campo], { p: { 0: '0' } as never })).toEqual({ p: 'Responde todas las preguntas' })
    expect(validarRegistro([campo], { p: { 0: '0', 1: '1' } as never })).toEqual({})
  })
})

describe('RF_16 · cola sin conexión', () => {
  it('guarda el registro en el dispositivo y lo envía al volver la señal, sin duplicar', async () => {
    const api = crearMockApi(0)
    const crear = vi.spyOn(api, 'crearRegistro')
    const formato = (await api.listarFormatos()).find((f) => f.codigo === 'SC-OPE-RDA-01')!
    await encolar({ formato_id: formato.id, codigo: formato.codigo, version: 99, empresa_id: 1, servicio_id: 1,
      usuario_id: 3, valores: {}, automaticos: { fecha: '2026-12-20', hora: '08:00', usuario: 'S', dispositivo: 'm', version_formato: 1, gps: null } }, autor)
    expect((await listarPendientes(autor))[0].estado).toBe('PENDIENTE')
    expect((await listarPendientes(autor))[0].id_cliente).toBeTruthy()
    await sincronizar(api, autor)
    expect(crear).toHaveBeenCalledOnce()
    // Versión inexistente: el servidor lo rechaza y queda marcado con error (no se pierde ni se reintenta en bucle).
    expect((await listarPendientes(autor))[0].estado).toBe('ERROR')
  })

  it('un error de red deja el registro pendiente', async () => {
    const api = crearMockApi(0)
    vi.spyOn(api, 'crearRegistro').mockRejectedValue(new TypeError('Failed to fetch'))
    await encolar({ formato_id: 1, codigo: 'X', version: 1, empresa_id: 1, servicio_id: 1, usuario_id: 3, valores: {},
      automaticos: { fecha: '2026-12-20', hora: '08:00', usuario: 'S', dispositivo: 'm', version_formato: 1, gps: null } }, autor)
    expect(await sincronizar(api, autor)).toBe(0)
    expect((await listarPendientes(autor))[0].estado).toBe('PENDIENTE')
  })
})

describe('H-04 · restablecer la contraseña desde el enlace', () => {
  it('verifica el enlace y guarda la clave nueva', async () => {
    renderApp('/restablecer?solicitud=abc')
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('Contraseña nueva'), 'Nueva2026x')
    await user.type(screen.getByLabelText('Repite la contraseña'), 'Nueva2026x')
    await user.click(screen.getByRole('button', { name: 'Guardar contraseña' }))
    expect(await screen.findByText(/Contraseña actualizada/)).toBeInTheDocument()
  })
  it('un enlace sin solicitud no es válido', async () => {
    renderApp('/restablecer')
    expect(await screen.findByText(/no es válido o ya venció/)).toBeInTheDocument()
  })
})

describe('H-08 · faenas y nómina', () => {
  it('el administrador crea una faena y agrega un trabajador', async () => {
    renderApp()
    const user = await ingresar('admin@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Faenas y nómina' }))
    const form = (await screen.findByRole('heading', { name: 'Nueva faena' })).closest('form') as HTMLElement
    await user.type(within(form).getByLabelText('Nombre'), 'Aguas Blancas')
    await user.type(within(form).getByLabelText('Inicio'), '2026-12-01')
    await user.click(within(form).getByRole('button', { name: 'Crear faena' }))
    expect(await screen.findByText('Faena creada')).toBeInTheDocument()
    expect(await screen.findByRole('cell', { name: 'Aguas Blancas' })).toBeInTheDocument()
  })
})

describe('RF_14 · cierre diario', () => {
  it('con pendientes solo se cierra con observaciones', async () => {
    renderApp()
    const user = await ingresar('supervisor@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Cierre diario' }))
    const completo = await screen.findByRole('button', { name: 'Cerrar día completo' })
    if (screen.queryByText(/pendientes \(/)) expect(completo).toBeDisabled()
    await user.type(screen.getByLabelText('Observaciones del cierre'), 'Lluvia: charla suspendida')
    await user.click(screen.getByRole('button', { name: 'Cerrar con observaciones' }))
    expect(await screen.findByText(/Día cerrado con observaciones/)).toBeInTheDocument()
  })
})

describe('RF_12 · bitácora por rango de fechas', () => {
  it('genera el informe con filtros y permite exportarlo', async () => {
    renderApp()
    const user = await ingresar('admin@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Bitácora' }))
    await user.type(await screen.findByLabelText('Desde'), '2020-01-01')
    await user.click(screen.getByRole('button', { name: 'Generar informe' }))
    await waitFor(() => expect(screen.getByRole('button', { name: /Exportar informe/ })).toBeInTheDocument())
  })
})
