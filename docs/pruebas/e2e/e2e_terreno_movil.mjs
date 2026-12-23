// Terreno, en un celular de 360 px. Necesita una base con datos limpios: ver README.md.
import { FOTO, abrir, captura, desborde, entrar, firmarTodo, ir, paso, salir, terminar, trazo } from './comun.mjs'

const p = await abrir(360, 780)
const visible = (texto) => p.getByText(texto).first().waitFor().then(() => true)
const charla = async (tema, trabajador) => {
  await ir(p, 'tareas', /Hola/); await p.getByRole('link', { name: /Charla diaria/ }).first().click()
  await p.getByLabel(/^Tema/).selectOption(tema)
  if (!(await p.getByLabel('Trabajador 1').count())) await p.getByRole('button', { name: '+ Agregar fila' }).click()
  await p.getByLabel('Trabajador 1').selectOption({ index: trabajador })
  await p.getByLabel('Subir foto: Foto grupal de la charla').setInputFiles(FOTO); await p.getByAltText(/Foto grupal/).first().waitFor()
}
const enviar = () => p.getByRole('button', { name: /Enviar/ }).click()

await entrar(p, 'supervisor@montajes-demo.test')
await charla('Uso de EPP', 1)
await paso(p, 'RF_02 · La faena asignada viene puesta', () => visible('Montaje estructural Galpón 3'))
await paso(p, 'RF_10 · No acepta un lienzo vacío', async () => { await p.getByRole('button', { name: /Firmar/ }).first().click(); return p.getByRole('button', { name: 'Aceptar firma' }).isDisabled() })
await paso(p, 'RF_10 · El trazo queda donde se dibuja', async () => {
  const c = p.locator('canvas').first(), alto = (await c.boundingBox()).height
  await trazo(p, c, alto - 45)
  const tinta = await c.evaluate((e) => { const x = e.getContext('2d'), n = (y, h) => { const d = x.getImageData(0, y, e.width, h).data; let t = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) t++; return t }; const m = Math.round(e.height / 2); return [n(0, m), n(m, e.height - m)] })
  await captura(p, 'firma'); await p.getByRole('button', { name: 'Aceptar firma' }).click()
  return tinta[1] > 50 && tinta[1] > tinta[0] * 5 && `${tinta[1]} píxeles abajo y ${tinta[0]} arriba`
})
await paso(p, 'RF_08 · Envía la charla con foto y firmas', async () => { await firmarTodo(p); await enviar(); await p.getByRole('heading', { name: 'Registro enviado' }).waitFor() })

await charla('Orden y limpieza', 2); await firmarTodo(p); await p.waitForTimeout(500)
await p.context().setOffline(true)
await paso(p, 'RF_16 · Sin señal, queda guardado en el dispositivo', async () => { await enviar(); await p.getByRole('heading', { name: 'Guardado sin conexión' }).waitFor(); return visible(/^1 sin enviar/) })
await p.context().setOffline(false)
await paso(p, 'RF_16 · Al volver la señal se envía solo', async () => { await p.getByText(/^\d+ sin enviar/).first().waitFor({ state: 'hidden', timeout: 45000 }) })
await paso(p, 'RF_08 · Los dos registros están en la lista, con firmas e integridad', async () => {
  await ir(p, 'registros', 'Mis registros'); const n = await p.locator('li.registro').count()
  await p.getByRole('button', { name: 'Ver detalle' }).first().click(); await visible(/íntegr/i); await captura(p, 'detalle')
  return n === 2 && `${n} registros`
})
await salir(p)

await entrar(p, 'prevencion@montajes-demo.test')
await paso(p, 'RF_08 · El prevencionista aprueba uno y rechaza otro', async () => {
  await ir(p, 'registros', 'Bandeja de revisión')
  await p.getByRole('button', { name: 'Aprobar' }).first().click(); await p.locator('li.registro').getByText('Aprobado', { exact: true }).first().waitFor()
  await p.getByRole('button', { name: 'Rechazar' }).first().click(); await p.getByLabel('Motivo del rechazo').fill('Foto borrosa'); await p.getByRole('button', { name: 'Confirmar rechazo' }).click()
  await p.locator('li.registro').getByText('Rechazado', { exact: true }).first().waitFor()
})
await paso(p, 'RF_08 · El registro queda archivado como documento', async () => { await ir(p, 'documentos', 'Documentos'); return visible(/SC-PRP-CHA-01/) })
await paso(p, 'RF_09 · Capacitación reprobada deja una reinducción pendiente', async () => {
  await ir(p, 'capacitaciones', 'Capacitaciones'); await p.getByRole('button', { name: 'Nueva capacitación' }).click()
  await p.getByLabel('Tema').fill('Izaje con grúa'); await p.getByLabel('Contenido').fill('Señales'); await p.getByLabel(/Preguntas/).fill('¿Quién da las señales? | *El rigger | Cualquiera')
  await p.getByRole('button', { name: 'Guardar capacitación' }).click()
  await p.getByRole('row', { name: /Izaje con grúa/ }).getByRole('link', { name: 'Registrar realización' }).click()
  await p.getByLabel(/^Tipo/).selectOption('Capacitación'); await p.getByLabel(/^Lugar/).fill('Sala')
  if (!(await p.getByLabel('Trabajador 1').count())) await p.getByRole('button', { name: '+ Agregar fila' }).click()
  while (await p.getByRole('button', { name: 'Quitar fila 2' }).count()) await p.getByRole('button', { name: 'Quitar fila 2' }).click()
  await p.getByLabel('Trabajador 1').selectOption({ index: 1 })
  await p.getByText('Cualquiera', { exact: true }).click(); await firmarTodo(p); await enviar(); await visible(/Reprobada/)
  await ir(p, 'requisitos', 'Requisitos y alertas'); return visible('Reinducción pendiente: Izaje con grúa')
})
await salir(p)

await entrar(p, 'supervisor@montajes-demo.test')
await paso(p, 'RF_08 · El supervisor corrige el registro rechazado', async () => {
  await ir(p, 'registros', 'Mis registros'); await visible('Foto borrosa'); await p.getByRole('button', { name: 'Corregir y reenviar' }).first().click()
  await visible(/Corrección del registro/); await p.getByAltText(/Foto grupal/).first().waitFor(); await firmarTodo(p); await enviar(); await p.getByRole('heading', { name: 'Registro enviado' }).waitFor()
})
await salir(p)

await entrar(p, 'trabajador@montajes-demo.test')
await paso(p, 'RF_15 · El trabajador registra una negativa sin foto', async () => {
  await ir(p, 'registros', 'Mis registros'); await p.getByRole('link', { name: 'Registrar una negativa' }).click()
  await p.getByLabel(/^Tarea/).fill('Izaje de viga'); await p.getByLabel(/Riesgo detectado/).fill('Viento sobre el límite')
  await p.getByRole('button', { name: /Firmar/ }).first().click(); await trazo(p, p.locator('canvas').first()); await p.getByRole('button', { name: 'Aceptar firma' }).click()
  await enviar(); await p.getByRole('link', { name: 'Volver a mis registros' }).waitFor()
})
await salir(p)

await entrar(p, 'prevencion@montajes-demo.test')
await paso(p, 'RF_15 · El prevencionista recibe la alerta y la resuelve', async () => {
  await ir(p, 'requisitos', 'Requisitos y alertas'); await visible('Negativa a tarea')
  await ir(p, 'registros', 'Bandeja de revisión'); await p.getByRole('button', { name: 'Evaluar y resolver' }).first().click()
  await p.getByLabel('Decisión sobre la tarea').selectOption('REANUDADA'); await p.getByLabel('Evaluación del riesgo').fill('Riesgo real'); await p.getByLabel('Medidas adicionales').fill('Anemómetro en terreno')
  await firmarTodo(p); await p.getByRole('button', { name: 'Guardar resolución' }).click(); return visible('Tarea reanudada con medidas adicionales')
})
await paso(p, 'RNF_09 · Ninguna pantalla se desborda en 360 px', async () => {
  const mal = []
  for (const [r, t] of [['tareas', /Hola/], ['dashboard', 'Cumplimiento documental'], ['registros', 'Bandeja de revisión'], ['documentos', 'Documentos'], ['requisitos', 'Requisitos y alertas'], ['capacitaciones', 'Capacitaciones'], ['faenas', 'Faenas y nómina'], ['calendario', /Calendario/], ['cierre', /Cierre/]]) { await ir(p, r, t); if (await desborde(p) > 0) mal.push(r) }
  if (mal.length) throw new Error('se desbordan: ' + mal.join(', '))
})
await terminar()
