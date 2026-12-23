// RNF_05: prueba de carga con 50 usuarios concurrentes (k6).
// Cada usuario abre las páginas principales; se mide lo que espera la persona: todas las consultas de la página.
// Meta: el 95 % de las páginas responde en menos de 3 segundos y menos del 1 % de las solicitudes falla.
//
// Uso (las cuentas van en variables, nunca en este archivo):
//   k6 run -e URL=https://santiapp.ejemplo.cl -e CORREOS=supervisor@…,gerente@… -e CLAVE=… docs/pruebas/carga/k6_50_usuarios.js
// Opcional: -e SOSTENIDO=3m (tiempo con los 50 usuarios), -e USUARIOS=50, -e EMPRESA=<rut> si una cuenta tiene varias empresas.
import http from 'k6/http'
import { check, sleep } from 'k6'
import { Trend } from 'k6/metrics'

const pagina = new Trend('pagina', true)
const USUARIOS = Number(__ENV.USUARIOS || 50)
const hoy = new Date().toISOString().slice(0, 10)
const hace = (dias) => new Date(Date.now() - dias * 864e5).toISOString().slice(0, 10)

// Las mismas consultas que hace cada pantalla del frontend.
const PAGINAS = {
  tareas: ['/formatos/', `/registros/?desde=${hace(1)}`, '/servicios/', `/calendario/?desde=${hoy}&hasta=${hoy}`, '/reinducciones/'],
  registros: ['/registros/?pagina=1&tamano=20', '/servicios/'],
  documentos: ['/documentos/', '/carpetas/', '/trabajadores/', '/servicios/', '/requisitos/'],
  panel: ['/cumplimiento/?nivel=panel', '/alertas/'],
  requisitos: ['/requisitos/', '/alertas/'],
}

export const options = {
  stages: [{ duration: __ENV.SUBIDA || '30s', target: USUARIOS }, { duration: __ENV.SOSTENIDO || '3m', target: USUARIOS }, { duration: '5s', target: 0 }],
  summaryTrendStats: ['count', 'avg', 'med', 'p(95)', 'max'],
  thresholds: {
    http_req_failed: ['rate<0.01'], checks: ['rate>0.99'], pagina: ['p(95)<3000'],
    ...Object.fromEntries(Object.keys(PAGINAS).map((n) => [`pagina{nombre:${n}}`, ['p(95)<3000']])),
  },
}

export function setup() {
  return __ENV.CORREOS.split(',').map((correo) => {
    const r = http.post(`${__ENV.URL}/api/auth/login/`, JSON.stringify({ email: correo, password: __ENV.CLAVE, ...(__ENV.EMPRESA ? { empresa_rut: __ENV.EMPRESA } : {}) }),
      { headers: { 'Content-Type': 'application/json' } })
    if (r.status !== 200) throw new Error(`No se pudo ingresar con ${correo}: ${r.status}`)
    return r.json('access')
  })
}

export default function (tokens) {
  const headers = { Authorization: `Bearer ${tokens[__VU % tokens.length]}` }
  const nombres = Object.keys(PAGINAS)
  const nombre = nombres[(__VU + __ITER) % nombres.length]
  const inicio = Date.now()
  const respuestas = http.batch(PAGINAS[nombre].map((ruta) => ['GET', `${__ENV.URL}/api${ruta}`, null, { headers, tags: { name: ruta.split('?')[0] } }]))
  pagina.add(Date.now() - inicio, { nombre })
  respuestas.forEach((r) => check(r, { 'responde 200': (x) => x.status === 200 }))
  // Tiempo que una persona mira la pantalla antes de pasar a otra.
  sleep(3 + Math.random() * 4)
}
