// RNF_09: ninguna pantalla se desborda entre 360 y 1920 px. RNF_05: el panel refleja un cambio en menos de 5 segundos.
import { abrir, desborde, entrar, ir, ok, paso, salir, terminar } from './comun.mjs'

const PANTALLAS = {
  tareas: /Hola/, dashboard: 'Cumplimiento documental', formatos: /Formatos/, registros: /Registros|registros|Bandeja/, empresas: /Clientes|Empresas/, usuarios: /Usuarios/,
  faenas: 'Faenas y nómina', documentos: 'Documentos', requisitos: 'Requisitos y alertas', capacitaciones: 'Capacitaciones', calendario: /Calendario/, cierre: /Cierre/, bitacora: /Bitácora/,
}
const ROLES = {
  'admin@santi-demo.test': ['dashboard', 'formatos', 'empresas', 'usuarios', 'faenas', 'documentos', 'requisitos', 'capacitaciones', 'calendario', 'cierre', 'bitacora'],
  'gerente@montajes-demo.test': ['dashboard', 'registros', 'usuarios', 'faenas', 'documentos', 'bitacora'],
  'supervisor@montajes-demo.test': ['tareas', 'registros', 'documentos', 'calendario', 'cierre'],
  'trabajador@montajes-demo.test': ['registros', 'documentos'],
}
const ANCHOS = [360, 412, 768, 1024, 1366, 1920]

if (!process.env.SOLO_PANEL) {
  const p = await abrir(1366, 800)
  for (const [correo, pantallas] of Object.entries(ROLES)) {
    await entrar(p, correo)
    await paso(p, `RNF_09 · ${correo.split('@')[0]}: ${pantallas.length} pantallas en ${ANCHOS.join(', ')} px`, async () => {
      const mal = []
      for (const r of pantallas) {
        await ir(p, r, PANTALLAS[r])
        for (const w of ANCHOS) { await p.setViewportSize({ width: w, height: 800 }); await p.waitForTimeout(60); const d = await desborde(p); if (d > 0) mal.push(`${r} a ${w} px (+${d})`) }
      }
      if (mal.length) throw new Error('se desbordan: ' + mal.join(', '))
    })
    await p.setViewportSize({ width: 1366, height: 800 }); await salir(p)
  }
  await p.context().close()
}

// Dos sesiones: en una se cargan documentos exigidos y en la otra se mira el panel, sin tocarlo.
const mira = await abrir(1366, 800), carga = await abrir(1366, 800)
await entrar(mira, 'gerente@montajes-demo.test'); await entrar(carga, 'gerente@montajes-demo.test')
await ir(mira, 'dashboard', 'Cumplimiento documental')
const api = (ruta, cuerpo) => carga.evaluate(async ([ruta, cuerpo]) => {
  const s = JSON.parse(sessionStorage.getItem('santiapp.sesion.v2'))
  const r = await fetch('/api' + ruta, { method: cuerpo ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + s.token }, body: cuerpo && JSON.stringify(cuerpo) })
  if (!r.ok) throw new Error(`${ruta} ${r.status} ${(await r.text()).slice(0, 200)}`)
  return r.json()
}, [ruta, cuerpo])
const vigentes = () => mira.evaluate(() => Number(document.querySelector('.indicador .conteos b').innerText))
const carpeta = (await api('/carpetas/'))[0], { empresa_id, mandante } = (await api('/servicios/'))[0]
const tiempos = [], lote = Date.now()
for (let i = 0; i < Number(process.env.CAMBIOS ?? 5); i++) {
  const tipo = `Prueba ${lote}-${i}`
  await api('/requisitos/', { empresa_id, mandante, nombre: tipo, tipo_documento: tipo })
  await mira.waitForTimeout(700 * i % 4000) // para no coincidir siempre con el mismo momento de la relectura
  const antes = await vigentes()
  await api('/documentos/carga-masiva/', { empresa_id, carpeta_id: carpeta.id, tipo, fecha_vencimiento: null,
    archivos: [{ nombre: `${tipo}.pdf`, tipo_mime: 'application/pdf', tamano: 20, contenido: 'data:application/pdf;base64,' + Buffer.from(`%PDF-1.4\n${tipo}\n%%EOF`).toString('base64') }] })
  const t0 = Date.now()
  await mira.waitForFunction((n) => Number(document.querySelector('.indicador .conteos b').innerText) > n, antes, { timeout: 20000, polling: 50 })
  tiempos.push((Date.now() - t0) / 1000)
}
ok('RNF_05 · El panel refleja una carga en menos de 5 segundos', Math.max(...tiempos) < 5, `máximo ${Math.max(...tiempos).toFixed(1)} s; ${tiempos.map((t) => t.toFixed(1)).join(', ')}`)
await terminar()
