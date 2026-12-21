// RNF_05: prueba de carga con 50 usuarios concurrentes (k6).
// Uso:  k6 run -e URL=https://santiapp.ejemplo.cl -e CORREO=supervisor@montajes-demo.test -e CLAVE=SantiDemo2026! docs/pruebas/carga/k6_50_usuarios.js
import http from 'k6/http'
import { check, sleep } from 'k6'

export const options = {
  stages: [{ duration: '30s', target: 10 }, { duration: '1m', target: 25 }, { duration: '2m', target: 50 }, { duration: '30s', target: 0 }],
  thresholds: { http_req_failed: ['rate<0.01'], 'http_req_duration{tipo:lectura}': ['p(95)<2000'], 'http_req_duration{tipo:dashboard}': ['p(95)<5000'] },
}

export function setup() {
  const r = http.post(`${__ENV.URL}/api/auth/login/`, JSON.stringify({ email: __ENV.CORREO, password: __ENV.CLAVE }),
    { headers: { 'Content-Type': 'application/json' } })
  return { token: r.json('access') }
}

export default function (d) {
  const h = { headers: { Authorization: `Bearer ${d.token}` } }
  check(http.get(`${__ENV.URL}/api/auth/yo/`, { ...h, tags: { tipo: 'lectura' } }), { 'yo 200': (r) => r.status === 200 })
  check(http.get(`${__ENV.URL}/api/documentos/`, { ...h, tags: { tipo: 'lectura' } }), { 'documentos 200': (r) => r.status === 200 })
  check(http.get(`${__ENV.URL}/api/cumplimiento/`, { ...h, tags: { tipo: 'dashboard' } }), { 'cumplimiento 200': (r) => r.status === 200 })
  check(http.get(`${__ENV.URL}/api/alertas/`, { ...h, tags: { tipo: 'dashboard' } }), { 'alertas 200': (r) => r.status === 200 })
  sleep(1)
}
