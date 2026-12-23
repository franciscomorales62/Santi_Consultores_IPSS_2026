/// <reference types="vitest/config" />
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

/** RF_16: anota en el service worker los archivos de la entrega, para guardarlos todos en la primera visita. */
function archivosSinConexion(): Plugin {
  let salida = 'dist'
  return {
    name: 'archivos-sin-conexion',
    apply: 'build',
    configResolved(c) { salida = join(c.root, c.build.outDir) },
    closeBundle() {
      const archivos = readdirSync(salida, { recursive: true, withFileTypes: true }).filter((f) => f.isFile())
        .map((f) => relative(salida, join(f.parentPath, f.name)).replaceAll('\\', '/')).filter((f) => f !== 'sw.js' && f !== 'index.html').sort()
      const version = createHash('sha256').update(archivos.join()).update(readFileSync(join(salida, 'index.html'))).digest('hex').slice(0, 12)
      const ruta = join(salida, 'sw.js')
      const texto = readFileSync(ruta, 'utf8')
      const nuevo = texto.replace(/^const ARCHIVOS = .*$/m, () => `const ARCHIVOS = ${JSON.stringify(['./', ...archivos.map((f) => `./${f}`)])}`)
        .replace(/^const VERSION = .*$/m, () => `const VERSION = '${version}'`)
      if (!nuevo.includes(version) || nuevo.includes("'desarrollo'")) throw new Error('No se pudo preparar el service worker')
      writeFileSync(ruta, nuevo)
    },
  }
}

// base './' permite servir el build desde cualquier carpeta (demo estática).
// En desarrollo, /api se redirige al backend Django en el puerto 8000.
export default defineConfig({
  base: './',
  plugins: [react(), archivosSinConexion()],
  server: {
    host: true,
    port: 5173,
    proxy: {
      // En Docker (compose.yaml) el backend es el servicio "backend".
      '/api': process.env.VITE_PROXY_API ?? 'http://127.0.0.1:8000',
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html'],
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/main.tsx', 'src/test/**', 'src/**/*.test.{ts,tsx}', 'src/vite-env.d.ts'],
    },
  },
})
