// Hallazgos G-03, G-04 y G-05 de docs_auditoria/INFORME_ipss2.md.
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { crearMockApi } from '../api/mock/mockApi'
import type { CopiaLocal } from '../utils/copiaLocal'
import { tareasSinSenal } from '../utils/copiaLocal'
import { tareasCumplidas } from '../utils/formatos'
import { ingresar } from './login'
import { renderApp } from './renderApp'

afterEach(() => vi.restoreAllMocks())

describe('G-03 · tareas del mismo formato', () => {
  const tarea = (id: number, hora: string, extra = {}) => ({ id, hora, formato_id: 1, servicio_id: 1, ...extra })
  const registro = { formato_id: 1, servicio_id: 1 }

  it('cada registro cumple una sola tarea, empezando por la que se abrió', () => {
    const dos = [tarea(2, '15:00'), tarea(1, '08:00')]
    expect([...tareasCumplidas(dos, [registro])]).toEqual([1])
    expect([...tareasCumplidas(dos, [{ ...registro, tarea_id: 2 }])]).toEqual([2])
    expect(tareasCumplidas(dos, [{ ...registro, tarea_id: 2 }, { ...registro, tarea_id: 2 }]).size).toBe(2)
    expect(tareasCumplidas(dos, [{ ...registro, servicio_id: 9 }, { ...registro, formato_id: 9, tarea_id: 1 }]).size).toBe(0)
  })

  it('sin señal, lo guardado en el dispositivo cumple solo su tarea', () => {
    const ahora = new Date('2026-12-24T12:00:00')
    const evento = (id: number, hora: string) => ({ ...tarea(id, hora), tarea_id: id, fecha: '2026-12-24', estado: 'PENDIENTE' })
    const copia = { eventos: [evento(1, '08:00'), evento(2, '15:00')] } as unknown as CopiaLocal
    const pendiente = { ...registro, id_cliente: 'a', codigo: 'X', fecha: '2026-12-24', hora: '11:00', estado: 'PENDIENTE' as const, tarea_id: 2 }
    const { eventos } = tareasSinSenal(copia, [pendiente], { id: 1, nombre: 'S', empresa_id: 1 } as never, ahora)
    expect(eventos.map((e) => e.estado)).toEqual(['ATRASADA', 'CUMPLIDA'])
  })

  it('la tarea abierta viaja con el registro', async () => {
    renderApp()
    await ingresar('supervisor@andinos.cl')
    await screen.findByRole('heading', { name: /Hola/ })
    const enlaces = screen.getAllByRole('link').map((a) => a.getAttribute('href')).filter((h) => h?.includes('servicio='))
    expect(enlaces.length).toBeGreaterThan(0)
    expect(enlaces.every((h) => /&tarea=\d+$/.test(h!))).toBe(true)
  })
})

describe('G-04 · salir de un formulario a medio llenar', () => {
  let confirmar: ReturnType<typeof vi.spyOn>
  beforeEach(() => { confirmar = vi.spyOn(window, 'confirm').mockReturnValue(false) as never })

  async function llenando(escribir = true) {
    renderApp()
    const user = await ingresar('prevencion@andinos.cl')
    await user.click(await screen.findByRole('link', { name: /SC-PRP-NEG-01/ }))
    const campo = await screen.findByLabelText(/^Tarea/)
    if (escribir) await user.type(campo, 'Izaje')
    return user
  }
  const sigue = () => expect(screen.getByLabelText(/^Tarea/)).toHaveValue('Izaje')

  it.each([
    ['el menú', () => screen.getByRole('link', { name: 'Registros' })],
    ['Cancelar', () => screen.getByRole('link', { name: 'Cancelar' })],
    ['Cerrar sesión', () => screen.getByRole('button', { name: 'Cerrar sesión' })],
  ])('pregunta al salir por %s y conserva lo escrito', async (_, boton) => {
    const user = await llenando()
    await user.click(boton())
    expect(confirmar).toHaveBeenCalledOnce()
    sigue()
    confirmar.mockReturnValue(true as never)
    await user.click(boton())
    await waitFor(() => expect(screen.queryByLabelText(/^Tarea/)).not.toBeInTheDocument())
    expect(confirmar).toHaveBeenCalledTimes(2)
  })

  it('no pregunta si no hay nada escrito', async () => {
    const user = await llenando(false)
    await user.click(screen.getByRole('link', { name: 'Cancelar' }))
    await waitFor(() => expect(screen.queryByLabelText(/^Tarea/)).not.toBeInTheDocument())
    expect(confirmar).not.toHaveBeenCalled()
  })

  it('el navegador avisa al recargar o cerrar, y deja de hacerlo al salir', async () => {
    const recargar = () => !fireEvent(window, new Event('beforeunload', { cancelable: true }))
    const user = await llenando(false)
    expect(recargar()).toBe(false)
    await user.type(screen.getByLabelText(/^Tarea/), 'Izaje')
    expect(recargar()).toBe(true)
    confirmar.mockReturnValue(true as never)
    await user.click(screen.getByRole('link', { name: 'Cancelar' }))
    await waitFor(() => expect(screen.queryByLabelText(/^Tarea/)).not.toBeInTheDocument())
    expect(recargar()).toBe(false)
  })
})

describe('G-05 · quitar una tarea programada', () => {
  it('pide confirmación', async () => {
    const api = crearMockApi(0)
    const eliminar = vi.spyOn(api, 'eliminarTareaProgramada')
    const confirmar = vi.spyOn(window, 'confirm').mockReturnValue(false)
    renderApp('/login', api)
    const user = await ingresar('prevencion@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Calendario' }))
    const primera = async () => within((await screen.findAllByRole('row'))[1]).getByRole('button', { name: 'Quitar' })
    await user.click(await primera())
    expect(eliminar).not.toHaveBeenCalled()
    confirmar.mockReturnValue(true)
    const titulo = screen.getByRole('heading', { name: /Tareas programadas/ }).textContent
    await user.click(await primera())
    await waitFor(() => expect(eliminar).toHaveBeenCalledOnce())
    await waitFor(() => expect(screen.getByRole('heading', { name: /Tareas programadas/ }).textContent).not.toBe(titulo))
  })
})
