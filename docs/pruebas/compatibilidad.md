# Compatibilidad con navegadores y dispositivos (RNF_09)

Fecha: 22-12-2026. Windows 11, con el frontend publicado y Django con datos ficticios.

## Resultado automático

| Funcionalidad | Edge 159 (Chromium) | Firefox 162 | WebKit 27.2 (motor de Safari) |
|---|:-:|:-:|:-:|
| Ingreso, bloqueo, clave inicial y cambio de empresa | ✅ | ✅ | ✅ |
| Documentos: carga, descarga y carpetas | ✅ | ✅ | ✅ |
| Formularios, foto y firma en pantalla de 360 px | ✅ | ✅ | ✅ |
| Aprobar, rechazar y corregir registros | ✅ | ✅ | ✅ |
| Capacitación, negativa y cierre diario | ✅ | ✅ | ✅ |
| Panel actualizado en menos de 5 segundos | ✅ | ✅ | ✅ |
| Guardar sin señal y enviar al volver | ✅ | ✅ | ✅ |
| Abrir la app cerrada y sin señal | ✅ | Sin probar | Sin probar |
| Sin desborde horizontal de 360 a 1920 px | ✅ | ✅ | ✅ |
| **Comprobaciones correctas** | **38 de 38** | **38 de 38** | **38 de 38** |

Evidencia: `evidencias/e2e_administracion.txt`, `e2e_terreno_movil.txt` y `e2e_pantallas.txt`. Para repetirlas, ver [e2e/README.md](e2e/README.md).

**Lo que esto no demuestra:**

- WebKit usa el mismo motor que Safari, pero no es Safari en un iPhone. Edge y Chrome comparten motor, pero Chrome no se probó.
- Se probó una versión de cada navegador; la EA1 pide las dos últimas.
- Los 360 px se simularon en un computador, con mouse en vez de dedo.

## Lista para los dispositivos reales

Anotar ✅ o el problema encontrado. Usar datos ficticios y HTTPS: sin él, la app no abre sin señal.

| Comprobación | Celular Android (Chrome) | iPhone (Safari) | Tableta | Computador (Chrome) | Mac (Safari) |
|---|:-:|:-:|:-:|:-:|:-:|
| Modelo y versión del navegador | | | | | |
| Ingresar y cerrar sesión | | | | | |
| Tareas del día sin desplazarse hacia los lados | | | | | |
| Llenar una charla con la cámara del equipo | | | | | |
| Firmar con el dedo; el trazo queda donde se dibuja | | | | | |
| Girar el equipo a mitad de una charla sin perder datos | | | | | |
| Escanear un documento y subirlo | | | | | |
| Descargar y abrir un PDF | | | | | |
| Modo avión: llenar, guardar y ver "sin enviar" | | | | | |
| Modo avión: cerrar la app, abrirla e ingresar | | | | | |
| Quitar el modo avión: se envía una sola vez | | | | | |
| Panel de cumplimiento | | | | | |
