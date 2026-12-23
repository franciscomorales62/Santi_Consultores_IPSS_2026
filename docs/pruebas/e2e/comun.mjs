// Ayudas comunes de las pruebas de punta a punta. Ver README.md.
import { createRequire } from 'node:module'
import { mkdirSync } from 'node:fs'

const modulo = createRequire(import.meta.url)(process.env.PLAYWRIGHT ?? 'playwright')
export const BASE = process.env.URL ?? 'http://localhost:5173/'
export const NAVEGADOR = process.env.NAVEGADOR ?? 'chromium' // chromium, firefox o webkit
export const CLAVE = process.env.CLAVE
const SALIDA = process.env.SALIDA
if (!CLAVE) { console.error('Falta la variable CLAVE (contraseña de las cuentas de demostración)'); process.exit(2) }

export const navegador = await modulo[NAVEGADOR].launch({ channel: process.env.CANAL })
let fallas = 0, total = 0
export const errores = []
export const ok = (nombre, bien, extra = '') => { total++; if (!bien) fallas++; console.log(`${bien ? 'OK   ' : 'FALLA'} ${nombre}${extra ? ' · ' + extra : ''}`) }

/** Con el Firefox instalado, React no recibe los valores que Playwright asigna desde fuera de la página.
 * Los textos se escriben con el teclado; fechas y listas se asignan desde la propia página. */
let adaptado = false
function adaptarFirefox(p) {
  if (adaptado) return
  adaptado = true
  const Locator = Object.getPrototypeOf(p.locator('body'))
  const asignar = (l, valor) => l.evaluate((e, v) => {
    const o = e.tagName === 'SELECT' && [...e.options].find((x, i) => (typeof v === 'string' ? x.value === v || x.label === v : x.label === v.label || i === v.index))
    if (e.tagName === 'SELECT' && !o) throw new Error('opción no encontrada: ' + JSON.stringify(v))
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e), 'value').set.call(e, o ? o.value : v)
    e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true }))
  }, valor)
  Locator.selectOption = async function (valor) { await this.waitFor(); await asignar(this, valor) }
  Locator.fill = async function (texto) {
    if (['date', 'time'].includes(await this.getAttribute('type'))) return asignar(this, texto)
    await this.click(); await this.page().keyboard.press('Control+A'); await this.page().keyboard.type(texto)
  }
}

export async function abrir(ancho, alto) {
  const ctx = await navegador.newContext({ viewport: { width: ancho, height: alto }, acceptDownloads: true, ignoreHTTPSErrors: true, timezoneId: 'America/Santiago' })
  const p = await ctx.newPage()
  p.setDefaultTimeout(12000)
  if (NAVEGADOR === 'firefox' && process.env.CANAL) adaptarFirefox(p)
  p.on('pageerror', (e) => errores.push('JS: ' + e.message))
  p.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 500) errores.push(`${r.status()} ${r.url()}`) })
  return p
}

export async function entrar(p, correo, empresa = /Montajes Atacama/, clave = CLAVE) {
  await p.goto(BASE + '#/login')
  await p.getByLabel('Correo').fill(correo)
  await p.getByLabel('Contraseña', { exact: true }).fill(clave)
  await p.getByRole('button', { name: 'Ingresar' }).click()
  await p.waitForFunction(() => !location.hash.startsWith('#/login'))
  if (empresa && await p.evaluate(() => location.hash.includes('elegir'))) {
    await p.getByRole('button', { name: empresa }).first().click()
    await p.waitForFunction(() => !location.hash.includes('elegir'))
  }
  // Espera la redirección a la pantalla de inicio del rol: si no, pisaría la primera navegación de la prueba.
  await p.getByRole('button', { name: /Cerrar sesión|Guardar contraseña/ }).first().waitFor()
  await p.waitForLoadState('networkidle')
}
export const salir = async (p) => { await p.getByRole('button', { name: 'Cerrar sesión' }).click(); await p.getByLabel('Correo').waitFor() }

export async function ir(p, ruta, titulo) {
  await p.evaluate((r) => { location.hash = '#/' + r }, ruta)
  await p.getByRole('heading', { name: titulo }).first().waitFor()
  await p.waitForFunction(() => !document.body.innerText.includes('Cargando…'))
}

/** Dibuja y acepta todas las firmas que falten en la pantalla. */
export async function firmarTodo(p) {
  for (;;) {
    const boton = p.getByRole('button', { name: /Firmar/ })
    if (!(await boton.count())) return
    await boton.first().click()
    await trazo(p, p.locator('canvas').first())
    await p.getByRole('button', { name: 'Aceptar firma' }).click()
  }
}
export async function trazo(p, lienzo, dy = 60) {
  await lienzo.scrollIntoViewIfNeeded()
  const c = await lienzo.boundingBox()
  await p.mouse.move(c.x + 15, c.y + dy); await p.mouse.down()
  for (let i = 1; i < 18; i++) await p.mouse.move(c.x + 15 + i * 10, c.y + dy + (i % 4) * 9)
  await p.mouse.up()
}

export const FOTO = { name: 'foto.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64') }
export const pdf = (nombre, contenido = '%PDF-1.4\nprueba\n%%EOF') => ({ name: nombre, mimeType: 'application/pdf', buffer: Buffer.from(contenido) })
export const desborde = (p) => p.evaluate(() => document.documentElement.scrollWidth - innerWidth)

export async function captura(p, nombre) {
  if (!SALIDA) return
  mkdirSync(SALIDA, { recursive: true })
  await p.screenshot({ path: `${SALIDA}/${NAVEGADOR}_${nombre}.png`, fullPage: true })
}

/** Un paso que falla no impide probar los siguientes. */
export async function paso(p, nombre, prueba) {
  try { const extra = await prueba(); ok(nombre, extra !== false, typeof extra === 'string' ? extra : '') } catch (e) {
    ok(nombre, false, e.message.split('\n').slice(0, 3).join(' ')); await captura(p, 'falla_' + total).catch(() => 0)
  }
}

export async function terminar() {
  ok('Sin errores de JavaScript ni respuestas 5xx', !errores.length, errores.join(' | ').slice(0, 400))
  console.log(`${NAVEGADOR} ${navegador.version()}: ${total - fallas} de ${total} correctas`)
  await navegador.close()
  process.exit(fallas ? 1 : 0)
}
