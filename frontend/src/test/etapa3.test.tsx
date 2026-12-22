// Etapa 3 de la hoja de ruta: firma, formularios, corrección de rechazados y listas livianas.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { crearMockApi } from '../api/mock/mockApi'
import { CLAVE_DEMO } from '../api/mock/data'
import { ApiError } from '../api/types'
import { DetalleRegistro } from '../components/DetalleRegistro'
import { FotoInput } from '../components/campos/FotoInput'
import { FirmaPad } from '../components/campos/FirmaPad'
import type { Campo, RegistroDetalle } from '../types'
import { comprimirFoto, nombreGuardado } from '../utils/archivos'
import { hoyIso, tareasDelDia } from '../utils/formatos'
import { validarRegistro, valoresParaCorregir } from '../utils/validacion'
import { dibujarFirma } from './firma'
import { ingresar } from './login'
import { renderApp } from './renderApp'

const asistencia: Campo = {
  id: 'a', etiqueta: 'Asistencia', tipo: 'tabla', obligatorio: true, columnas: [
    { id: 't', etiqueta: 'Trabajador', tipo: 'trabajador', obligatorio: true },
    { id: 'e', etiqueta: 'Estado', tipo: 'lista', obligatorio: true, opciones: ['Presente', 'Ausente'] },
    { id: 'f', etiqueta: 'Firma', tipo: 'firma', obligatorio: false },
  ],
}
const auto = { fecha: hoyIso(), hora: '08:00', usuario: 'Supervisor Andinos', dispositivo: 'x', version_formato: 1, gps: null }
const valoresReporte = { actividades: 'Montaje', avance: 40, dotacion: 10, clima: '', incidentes: 'No', fotos: ['data:image/png;base64,a', 'data:image/png;base64,b'], adjunto: [], firma_supervisor: 'data:f' }

async function conReporteRechazado() {
  const api = crearMockApi(0)
  const { usuario } = await api.login('supervisor@andinos.cl', CLAVE_DEMO)
  const r = await api.crearRegistro({ formato_id: 6, codigo: 'SC-OPE-RDA-01', version: 1, empresa_id: 1, servicio_id: 1, usuario_id: usuario.id, automaticos: auto, valores: valoresReporte })
  await api.validarRegistro(r.id, 'RECHAZADO', 'Faltan fotos del eje B')
  return { api, usuario, r }
}

describe('Reglas del formulario', () => {
  it('B-09 y B-33: presente firma, ausente no, y avisa los repetidos', () => {
    const e = validarRegistro([asistencia], { a: [
      { t: '1', e: 'Presente', f: null }, { t: '2', e: 'Presente', f: 'data:x' }, { t: '3', e: 'Ausente', f: null },
      { t: '4', e: 'Ausente', f: 'data:x' }, { t: 2, e: 'Ausente', f: null },
    ] })
    expect(e).toEqual({ 'a.0.f': 'Falta la firma', 'a.3.f': expect.stringContaining('ausente'), 'a.4.t': 'Este trabajador ya está en la lista' })
  })

  it('B-08: la corrección conserva las respuestas y pide las firmas otra vez', () => {
    const campos: Campo[] = [asistencia, { id: 'x', etiqueta: 'X', tipo: 'firma', obligatorio: true },
      { id: 's', etiqueta: 'S', tipo: 'sna', obligatorio: true, items: ['Guarda'] }, { id: 'd', etiqueta: 'D', tipo: 'adjunto', obligatorio: false }]
    expect(valoresParaCorregir(campos, { a: [{ t: '1', e: 'Presente', f: 'data:x' }], x: 'data:x', s: { Guarda: 'NO', Quitado: 'SI' }, s__obs: 'suelta', s__fotos: ['data:f'], d: ['viejo.pdf', 'data:n'] }))
      .toEqual({ a: [{ t: '1', e: 'Presente', f: null }], x: '', s: { Guarda: 'NO' }, s__obs: 'suelta', s__fotos: ['data:f'], d: ['data:n'] })
  })
})

describe('B-10 · firma', () => {
  it('no acepta un trazo que el servidor rechazaría', async () => {
    const onCambio = vi.fn()
    const pixeles = new Uint8ClampedArray(520 * 160 * 4)
    const espia = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, getImageData: () => ({ data: pixeles }) } as never)
    const { container } = render(<FirmaPad valor={null} onCambio={onCambio} etiqueta="X" />)
    await userEvent.click(screen.getByRole('button', { name: /Firmar/ }))
    dibujarFirma(container)
    for (let i = 0; i < 29; i++) pixeles[i * 4 + 3] = 255
    fireEvent.click(screen.getByRole('button', { name: 'Aceptar firma' }))
    expect(screen.getByRole('alert')).toHaveTextContent('muy corta')
    expect(onCambio).not.toHaveBeenCalled()
    pixeles[29 * 4 + 3] = 255
    fireEvent.click(screen.getByRole('button', { name: 'Aceptar firma' }))
    expect(onCambio).toHaveBeenCalled()
    espia.mockRestore()
  })
})

describe('B-31 y B-29 · archivos', () => {
  it('el adjunto se guarda con su contenido y su nombre, y se rechaza lo no permitido', async () => {
    const onCambio = vi.fn()
    const user = userEvent.setup({ applyAccept: false })
    render(<FotoInput valor={[]} onCambio={onCambio} etiqueta="Respaldo" modo="adjunto" />)
    const entrada = screen.getByLabelText('Adjuntar: Respaldo')
    await user.upload(entrada, new File(['MZ'], 'virus.exe'))
    expect(await screen.findByRole('alert')).toHaveTextContent('virus.exe')
    expect(onCambio).not.toHaveBeenCalled()
    await user.upload(entrada, new File(['%PDF-1.4'], 'plano; eje A.pdf', { type: 'application/pdf' }))
    await waitFor(() => expect(onCambio).toHaveBeenCalled())
    const [guardado] = onCambio.mock.calls[0][0] as string[]
    expect(guardado).toMatch(/^data:application\/pdf;name=[^;,]+;base64,JVBER/)
    expect(nombreGuardado(guardado)).toBe('plano; eje A.pdf')
  })

  it('reduce las fotos grandes y avisa si no se pueden leer', async () => {
    const dibujar = vi.fn()
    const lienzos: HTMLCanvasElement[] = []
    const espia = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      lienzos.push(this)
      return { fillRect() {}, drawImage: dibujar } as never
    } as never)
    vi.stubGlobal('createImageBitmap', async () => ({ width: 4000, height: 3000, close() {} }))
    await comprimirFoto(new File(['x'], 'a.jpg', { type: 'image/jpeg' }))
    expect([lienzos[0].width, lienzos[0].height]).toEqual([1600, 1200])
    vi.stubGlobal('createImageBitmap', async () => { throw new Error('x') })
    await expect(comprimirFoto(new File(['x'], 'a.heic'))).rejects.toThrow('JPG o PNG')
    vi.unstubAllGlobals()
    espia.mockRestore()
  })
})

describe('B-08 · corregir un registro rechazado', () => {
  it('la tarea vuelve a quedar pendiente y el calendario también', async () => {
    const { api, usuario, r } = await conReporteRechazado()
    await api.login('admin@andinos.cl', 'demo1234')
    await api.programarTarea({ servicio_id: 1, formato_id: 6, frecuencia: 'DIARIA', fecha_inicio: hoyIso(), hora: '23:59', responsable: 'SUPERVISOR' })
    await api.login('supervisor@andinos.cl', 'demo1234')
    const estado = async () => tareasDelDia(await api.listarFormatos(), await api.calendario(hoyIso(), hoyIso()), await api.listarRegistros(usuario), usuario)
      .find((t) => t.formato.id === 6)!.estado
    expect(await estado()).toBe('PENDIENTE')
    await api.crearRegistro({ formato_id: 6, codigo: r.codigo, version: 1, empresa_id: 1, servicio_id: 1, usuario_id: usuario.id, automaticos: auto, valores: valoresReporte, corrige: r.id })
    expect(await estado()).toBe('HECHA')
    await expect(api.crearRegistro({ formato_id: 6, codigo: r.codigo, version: 1, empresa_id: 1, servicio_id: 1, usuario_id: usuario.id, automaticos: auto, valores: valoresReporte, corrige: r.id }))
      .rejects.toMatchObject({ status: 409 })
  })

  it('el supervisor ve el motivo, corrige con sus datos y vuelve a firmar', async () => {
    const { api, r } = await conReporteRechazado()
    renderApp('/login', api)
    const user = await ingresar('supervisor@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Registros' }))
    expect(await screen.findByText('Faltan fotos del eje B')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Corregir y reenviar' }))
    expect(await screen.findByText(/Corrección del registro N.º 1/)).toHaveTextContent('Faltan fotos del eje B')
    expect(screen.getByLabelText(/Actividades realizadas/)).toHaveValue('Montaje')
    await user.click(screen.getByRole('button', { name: 'Enviar registro' }))
    expect(await screen.findByText('Falta la firma')).toBeInTheDocument()
    const firma = screen.getByText('Firma del supervisor').closest('fieldset') as HTMLElement
    await user.click(within(firma).getByRole('button', { name: /Firmar/ }))
    dibujarFirma(firma)
    await user.click(within(firma).getByRole('button', { name: 'Aceptar firma' }))
    expect(screen.queryByText('Falta la firma')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Enviar registro' }))
    expect(await screen.findByRole('heading', { name: 'Registro enviado' })).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'Registros' }))
    expect(await screen.findByText('Corregido en el registro N.º 2.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Corregir y reenviar' })).not.toBeInTheDocument()
    expect((await api.obtenerRegistro(r.id)).valores).toEqual(valoresReporte)
  })

  it('B-10: el error del servidor aparece junto a su campo', async () => {
    const { api, r } = await conReporteRechazado()
    vi.spyOn(api, 'crearRegistro').mockRejectedValue(new ApiError('El registro tiene campos incompletos', 400, { errores: { fotos: 'La foto 1 no es una imagen válida (JPG o PNG)' } }))
    renderApp('/login', api)
    const user = await ingresar('supervisor@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Registros' }))
    await user.click(await screen.findByRole('button', { name: 'Corregir y reenviar' }))
    await screen.findByText(new RegExp(`N.º ${r.id}`))
    const firma = screen.getByText('Firma del supervisor').closest('fieldset') as HTMLElement
    await user.click(within(firma).getByRole('button', { name: /Firmar/ }))
    dibujarFirma(firma)
    await user.click(within(firma).getByRole('button', { name: 'Aceptar firma' }))
    await user.click(screen.getByRole('button', { name: 'Enviar registro' }))
    const aviso = await screen.findByText('La foto 1 no es una imagen válida (JPG o PNG)')
    expect(aviso.closest('fieldset')).toHaveClass('tipo-foto')
    await user.click(screen.getByRole('button', { name: 'Quitar foto 1' }))
    expect(screen.queryByText('La foto 1 no es una imagen válida (JPG o PNG)')).not.toBeInTheDocument()
  })
})

describe('B-35 y B-26 · detalle', () => {
  const base = { id: 1, formato: 'Inspección', formato_id: 1, codigo: 'X', version: 1, empresa_id: 1, servicio_id: 1, usuario_id: 1, automaticos: auto,
    estado: 'ENVIADO', servicio: 'Faena', usuario: 'S', nomina: [], integro: null } as unknown as RegistroDetalle
  it('muestra respuestas legibles, la observación, las fotos y el adjunto', () => {
    render(<DetalleRegistro registro={{ ...base,
      campos: [{ id: 'v', etiqueta: 'Verificación', tipo: 'sna', obligatorio: true, items: ['Guarda', 'Cable'], criticos: ['Guarda'] },
        { id: 'p', etiqueta: 'Peligros', tipo: 'checklist', obligatorio: false, opciones: ['Ruido', 'Polvo'] },
        { id: 'd', etiqueta: 'Respaldo', tipo: 'adjunto', obligatorio: false }],
      valores: { v: { Guarda: 'NO', Cable: 'SI' }, v__obs: 'Guarda suelta', v__fotos: ['data:image/png;base64,AA'], p: ['Ruido', 'Polvo'],
        d: ['data:application/pdf;name=plano.pdf;base64,AA', 'viejo.pdf'] } }} />)
    expect(screen.getByText('Guarda suelta')).toBeInTheDocument()
    expect(screen.getByAltText('Evidencia: Verificación 1')).toBeInTheDocument()
    expect(screen.getByText('No')).toBeInTheDocument()
    expect(screen.getByText('Ruido, Polvo')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /plano.pdf/ })).toHaveAttribute('download', 'plano.pdf')
    expect(screen.getByText(/viejo.pdf \(sin contenido/)).toBeInTheDocument()
    expect(document.querySelector('code')).toBeNull()
    expect(screen.getByText(/sin huella/)).toBeInTheDocument()
    expect(screen.queryByText(/cambió después/)).not.toBeInTheDocument()
  })
})

describe('B-29 · lista por páginas', () => {
  it('muestra 20 registros y permite pasar de página', async () => {
    const api = crearMockApi(0)
    for (let i = 0; i < 23; i++) await api.crearRegistro({ formato_id: 6, codigo: 'SC-OPE-RDA-01', version: 1, empresa_id: 1, servicio_id: 1, usuario_id: 3, automaticos: auto, valores: valoresReporte })
    renderApp('/login', api)
    const user = await ingresar('prevencion@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Registros' }))
    expect(await screen.findByText('Página 1 de 2')).toBeInTheDocument()
    expect(document.querySelectorAll('li.registro')).toHaveLength(20)
    await user.click(screen.getByRole('button', { name: 'Siguiente' }))
    await waitFor(() => expect(document.querySelectorAll('li.registro')).toHaveLength(3))
    expect(screen.getByRole('button', { name: 'Siguiente' })).toBeDisabled()
  })
})
