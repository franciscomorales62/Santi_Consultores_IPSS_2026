# Pruebas de punta a punta

Recorren la app en un navegador real, conectada a Django.

| Archivo | Qué prueba | Comprobaciones |
|---|---|:-:|
| `e2e_administracion.mjs` | Panel, faenas, nómina, usuarios, documentos, bitácora, cierre y accesos | 17 |
| `e2e_terreno_movil.mjs` | Charla, firma, sin conexión, revisión, corrección, capacitación y negativa, en 360 px | 15 |
| `e2e_pantallas.mjs` | Anchos de 360 a 1920 px y tiempo de actualización del panel | 6 |

## Cómo ejecutarlas

1. Usar una base **recién creada** para cada archivo: las pruebas crean datos y bloquean una cuenta. Nunca usar la base real.
2. Cargar los datos: `migrate`, `cargar_demo` y `cargar_operacion_demo`.
3. Instalar Playwright fuera del proyecto: `npm i playwright` y `npx playwright install chromium firefox webkit`.
4. Ejecutar:

```bash
PLAYWRIGHT=/ruta/node_modules/playwright URL=http://localhost:5173/ NAVEGADOR=webkit CLAVE=… node e2e_terreno_movil.mjs
```

| Variable | Para qué sirve |
|---|---|
| `CLAVE` | Contraseña de las cuentas de demostración. Obligatoria |
| `URL` | Dirección de la app |
| `NAVEGADOR` | `chromium`, `firefox` o `webkit` |
| `CANAL` | Usar un navegador instalado: `msedge`, `chrome` o `moz-firefox` |
| `PLAYWRIGHT` | Carpeta del módulo, si no está instalado aquí |
| `SALIDA` | Carpeta para guardar capturas |

Con `CANAL=moz-firefox` en Windows, definir también `MOZ_LAUNCHER_PROCESS=0`. En ese modo los textos se escriben con el teclado, porque Firefox no entrega a la app los valores que asigna Playwright.
