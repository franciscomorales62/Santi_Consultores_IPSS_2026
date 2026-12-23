// Administración, en escritorio. Necesita una base con datos limpios: ver README.md.
import { CLAVE, abrir, captura, entrar, ir, paso, pdf, salir, terminar } from './comun.mjs'

const p = await abrir(1280, 900)
p.on('dialog', (d) => d.accept('Planos aprobados'))
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Santiago' })
const visible = (texto) => p.getByText(texto).first().waitFor().then(() => true)

await entrar(p, 'gerente@montajes-demo.test')
await paso(p, 'RF_11 · Panel con el cálculo del servidor', async () => { await ir(p, 'dashboard', 'Cumplimiento documental'); return visible(/vigentes ÷ requeridos/) })
await paso(p, 'RF_13 · Crea una faena', async () => {
  await ir(p, 'faenas', 'Faenas y nómina')
  const f = p.getByRole('form', { name: 'Nueva faena' })
  await f.getByLabel('Nombre').fill('Aguas Blancas E2E'); await f.getByLabel('Lugar').fill('Antofagasta'); await f.getByLabel('Inicio').fill(hoy)
  await f.getByRole('button', { name: 'Crear faena' }).click()
  await p.getByRole('cell', { name: 'Aguas Blancas E2E' }).first().waitFor()
})
await paso(p, 'RF_13 · Agrega un trabajador a la nómina', async () => {
  const n = p.locator('form', { hasText: 'Agregar trabajador' })
  await n.getByLabel('Faena').selectOption({ label: 'Aguas Blancas E2E' }); await n.getByLabel('Nombre').fill('Juan Pérez'); await n.getByLabel('RUT').fill('12.345.678-5')
  await n.getByRole('button', { name: 'Agregar trabajador' }).click()
  return visible('Trabajador agregado')
})
await paso(p, 'RF_13 · Rechaza el mismo RUT dos veces', async () => {
  const n = p.locator('form', { hasText: 'Agregar trabajador' })
  await n.getByLabel('Faena').selectOption({ label: 'Aguas Blancas E2E' }); await n.getByLabel('Nombre').fill('Juan Pérez'); await n.getByLabel('RUT').fill('12.345.678-5')
  await n.getByRole('button', { name: 'Agregar trabajador' }).click()
  return visible(/ya (existe|está)|repetido/i)
})
await paso(p, 'RF_04 · Crea un usuario con clave inicial', async () => {
  await ir(p, 'usuarios', /Usuarios/)
  await p.getByRole('button', { name: 'Nuevo usuario' }).click()
  await p.getByLabel('Nombre', { exact: true }).fill('Nora Díaz'); await p.getByLabel('Correo del usuario').fill('nora@montajes-demo.test')
  await p.getByLabel('RUT persona').fill('11111111-1'); await p.getByLabel('Rol').selectOption('SUPERVISOR')
  await p.getByRole('button', { name: 'Guardar usuario' }).click()
  return visible(/Clave inicial/)
})
await paso(p, 'RF_06 · Carga masiva: 2 aceptados y 1 rechazado', async () => {
  await ir(p, 'documentos', 'Documentos')
  await p.getByRole('button', { name: '⇪ Carga masiva' }).click()
  const f = p.getByRole('form', { name: 'Carga masiva de documentos' })
  await f.getByLabel('Carpeta de destino').selectOption({ label: 'Carpeta de ingreso' }); await f.getByLabel('Tipo de documento').fill('Contrato')
  await f.getByLabel('Archivos').setInputFiles([pdf('contrato.pdf'), pdf('otro.pdf', '%PDF-1.4\notro\n%%EOF'), pdf('falso.pdf', 'no es un pdf')])
  await f.getByRole('button', { name: 'Subir archivos' }).click()
  return /2 de 3/.test(await p.getByRole('status', { name: 'Resumen de la carga' }).textContent())
})
await paso(p, 'RF_05 · Descarga un documento', async () => {
  const [d] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: 'Descargar contrato' }).first().click()])
  return d.suggestedFilename() === 'contrato.pdf'
})
await paso(p, 'RF_05 · Crea y renombra una carpeta', async () => {
  await p.getByRole('button', { name: '+ Nueva carpeta' }).click()
  await p.getByLabel('Departamento de la carpeta').selectOption('OPE'); await p.getByLabel('Nombre de la carpeta').fill('Planos de obra')
  await p.getByRole('button', { name: 'Crear carpeta' }).click(); await visible('Carpeta Planos de obra creada')
  await p.getByRole('button', { name: 'Renombrar carpeta Planos de obra' }).click()
  return visible('Carpeta renombrada a Planos aprobados')
})
await paso(p, 'RF_08 · El administrador del cliente no puede crear formatos', async () => { await ir(p, 'formatos', /Formatos/); await visible('SC-PRP-CHA-01'); return !(await p.getByRole('link', { name: '+ Nuevo formato' }).count()) })
await paso(p, 'RF_14 · Cierre diario con observaciones y PDF', async () => {
  await ir(p, 'cierre', /Cierre/)
  await p.getByRole('textbox').last().fill('Lluvia todo el día'); await p.getByRole('button', { name: /observaciones/ }).click()
  const [d] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: '⬇ Descargar PDF', exact: true }).click()])
  return d.suggestedFilename()
})
await paso(p, 'RF_12 · La bitácora por fechas registra la faena', async () => {
  await ir(p, 'bitacora', /Bitácora/); await p.getByLabel('Desde').fill(hoy); await p.getByRole('button', { name: 'Generar informe' }).click()
  await p.getByRole('cell', { name: /faena/ }).first().waitFor()
})
await captura(p, 'bitacora'); await salir(p)

await paso(p, 'RF_04 · El primer ingreso obliga a cambiar la clave', async () => {
  await entrar(p, 'nora@montajes-demo.test', /Montajes Atacama/, '1234')
  const nueva = `Prueba${Date.now()}a`
  await p.getByRole('form', { name: 'Cambiar contraseña' }).waitFor(); await p.getByLabel('Contraseña actual').fill('1234')
  await p.getByLabel('Nueva contraseña', { exact: true }).fill(nueva); await p.getByLabel('Repite la nueva contraseña').fill(nueva)
  await p.getByRole('button', { name: 'Guardar contraseña' }).click(); await p.waitForFunction(() => location.hash.startsWith('#/tareas'))
  await salir(p)
})
await paso(p, 'RF_02 · El revisor deja una observación', async () => {
  await entrar(p, 'revisor@montajes-demo.test'); await ir(p, 'documentos', 'Documentos')
  await p.getByRole('button', { name: 'Observar contrato' }).first().click(); await p.getByLabel('Observación').fill('Falta la firma'); await p.getByLabel('Actualizar hasta (opcional)').fill(hoy)
  await p.getByRole('button', { name: 'Guardar observación' }).click(); await visible('Falta la firma'); await salir(p)
})
await paso(p, 'RF_03 · El super administrador ve las dos empresas', async () => { await entrar(p, 'admin@santi-demo.test'); await ir(p, 'empresas', /Clientes|Empresas/); await visible('Montajes Atacama Demo SpA'); await visible(/Servicios Industriales Norte/); await salir(p) })
await paso(p, 'RF_03 · Una persona con dos empresas elige y cambia sin volver a ingresar', async () => {
  await entrar(p, 'prevencion@montajes-demo.test', /Servicios Industriales Norte/)
  const s = p.getByRole('combobox', { name: 'Cambiar empresa' }); await s.selectOption({ label: 'Montajes Atacama Demo SpA' })
  await p.waitForFunction(() => JSON.parse(sessionStorage.getItem('santiapp.sesion.v2') ?? '{}').usuario?.empresa_id && !document.body.innerText.includes('Cargando…')); await p.waitForTimeout(1000)
  const bien = (await s.locator('option:checked').textContent()).includes('Montajes'); await salir(p); return bien
})
await paso(p, 'RF_01 · Bloqueo tras 5 claves erróneas, aun con la correcta', async () => {
  for (let i = 0; i < 6; i++) {
    await p.goto('about:blank'); await p.goto((process.env.URL ?? 'http://localhost:5173/') + '#/login')
    await p.getByLabel('Correo').fill('gerente@norte-demo.test'); await p.getByLabel('Contraseña', { exact: true }).fill(i < 5 ? 'equivocada1' : CLAVE)
    await p.getByRole('button', { name: 'Ingresar' }).click(); await p.getByRole('alert').waitFor()
  }
  return p.evaluate(() => location.hash.startsWith('#/login'))
})
await terminar()
