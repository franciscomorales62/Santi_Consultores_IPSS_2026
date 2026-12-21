# Cierre EA3: correcciones del informe de brechas (21-12-2026)

Base: commit `76f9911` (versión del servidor, auditada el 16-12-2026 en `INFORME_BRECHAS.md`).
Alcance de la firma: **firma manuscrita dibujada en canvas** (no firma electrónica avanzada ni certificada).

## Resultado de las pruebas

| Suite | Antes | Ahora |
|---|---|---|
| Backend (Django + PostgreSQL) | 191 pruebas | **216 pruebas OK · 95 % de cobertura** |
| Frontend (Vitest) | 181 pruebas | **191 pruebas OK · 83,6 % de líneas** |
| Punta a punta contra Django real (Playwright) | 18/18 (no cubría H-01, H-03, H-04) | **15/15 nuevas verificaciones OK**, incluida firma en celular de 360 px y modo sin conexión |

## Hallazgos corregidos

| Hallazgo | Corrección | Dónde |
|---|---|---|
| H-01 Firma vacía | "Aceptar firma" deshabilitado sin trazo, botón "Limpiar"; el servidor decodifica el PNG y rechaza lienzos sin tinta, no PNG o > 200 KB | `FirmaPad.tsx`, `operacion/reglas.py` (`error_firma`) |
| H-02 Trazo desplazado en celular | Escalas X e Y independientes | `FirmaPad.tsx` (`punto`) |
| H-03 Registro sin faena | Modelo `AsignacionServicio`; `/auth/yo/` devuelve `servicio_id` y `servicios_ids`; selector de faena; el calendario marca CUMPLIDA | `operacion/models.py`, `usuarios/sesion.py`, `LlenarFormato.tsx` |
| H-04 Recuperar contraseña | Pantalla `#/restablecer`; enlace corregido; también para cuentas de empresas cliente; variables en `.env.example` | `RestablecerClave.tsx`, `usuarios/recuperacion_clave.py` |
| H-05 Formatos editables por otra empresa | Solo el super administrador modifica formatos | `operacion/api.py` (`solo_editores`), `permissions.ts` |
| H-06 PDF con nómina ajena | El servidor valida que los trabajadores sean de la empresa; el PDF filtra por empresa | `operacion/api.py`, `pdf_registro.py` |
| H-07 Huella no guardada | `Registro.hash_sha256` al crear; `GET /api/registros/<id>/verificar/`; el PDF muestra el resultado | `operacion/models.py`, `api_cierre.py`, `pdf_registro.py` |
| H-08 Faenas y nómina sin CRUD | `POST/PATCH /api/servicios/`, `/api/trabajadores/`, `/api/asignaciones/`; pantalla "Faenas y nómina"; `operacion/admin.py` | `api_cierre.py`, `Faenas.tsx` |
| H-09 Validación repetible | Solo se valida un registro ENVIADO (409 en otro caso) | `ValidacionRegistroView` |
| H-10 Validar sin ver el contenido | Vista de detalle con respuestas, firmas, fotos e integridad | `DetalleRegistro.tsx`, `GET /api/registros/<id>/` |
| H-12 Asistentes duplicados | Rechazados en frontend y servidor | `reglas.py` |
| H-13 Trabajador ve datos de la empresa | 403 en nómina, alertas, requisitos, calendario, tareas y cumplimiento; solo sus registros | `api.py`, `api_ea3.py` |
| H-14 / H-22 Dashboard en 100 % sin documentos | Indicador del servidor: vigentes ÷ requeridos (requisitos FALTA cuentan; registros solo si están aprobados); detalle por departamento y faena; actualización cada 5 s | `GET /api/cumplimiento/`, `Dashboard.tsx` |
| H-18 Despliegue sin TLS / DEBUG | `DEBUG` falso por defecto; `DJANGO_HTTPS=true` activa HSTS, cookies seguras y redirección | `config/settings.py` |
| H-19 Salir no revoca tokens | Lista negra de refresh; `POST /api/auth/salir/` | `config/urls.py`, `AuthContext.tsx` |
| H-20 / RF_12 CA1 | Middleware que audita cambios de usuarios, empresas, carpetas, formatos y rutas heredadas | `operacion/auditoria.py` |
| H-24 Orden de registros | Más recientes primero | `Registros.tsx` |
| H-26 Pruebas solo con mock | Pruebas de punta a punta contra Django real | `docs/pruebas/e2e/` |

## Requerimientos completados

| RF | Estado | Implementación |
|---|---|---|
| RF_09 Capacitación con evaluación | **Cumplido (versión mínima)** | Tipo de campo "prueba" (preguntas, alternativa correcta, puntaje mínimo); puntaje calculado en el servidor; formato `SC-PRP-CAP-01` publicado |
| RF_08 CA5 Aptitud (MINSAL) | **Cumplido** | Formato `SC-PRP-APT-01`; un NO APTO genera alerta al prevencionista |
| RF_12 Auditoría | **Cumplido** | Filtros por usuario y rango de fechas, informe exportable a CSV, auditoría de configuración |
| RF_13 Faenas | **Cumplido** | CRUD de faenas (con lugar), nómina y asignación; avance y alerta a ≤ 3 días del término |
| RF_14 Cierre diario | **Cumplido** | `CierreDiario`: completo solo sin pendientes; con observaciones en otro caso; historial |
| RF_15 Negativa a una tarea | **Cumplido** | Formato `SC-PRP-NEG-01` con fotos y firmas; alerta inmediata al prevencionista |
| RF_16 / RNF_10 Sin conexión | **Cumplido (versión mínima)** | PWA (manifest y service worker); cola en IndexedDB con `id_cliente`; envío automático al volver la señal; el servidor no duplica |
| SC-PRP-INS-01 Inspección | Publicado con preguntas **provisorias** | Se reemplazan con una versión nueva en el constructor cuando la clienta entregue su contenido |

## Pendiente (declarar en el informe como postergado o por ejecutar en el servidor)

- **RNF_05 carga:** script listo (`docs/pruebas/carga/k6_50_usuarios.js`); falta ejecutarlo contra el servidor publicado y anotar p95.
- **RNF_06 respaldos:** scripts listos (`scripts/respaldo.sh`, `scripts/restaurar.sh`); falta programarlos con cron y cronometrar una restauración.
- **RNF_07 usabilidad (SUS):** requiere sesión con 5 usuarios reales.
- **RNF_01 TLS:** activar con un proxy con certificado (Caddy o certbot) y `DJANGO_HTTPS=true`.
- **RF_07 CA5:** aviso por correo a 15 días (hoy las alertas son dentro de la app).
- **RF_10:** bandeja "Por firmar" desde la sesión del trabajador (confirmar con la clienta si se mantiene).
- **Desviaciones de arquitectura respecto de la EA1:** sin Celery/Redis (procesamiento síncrono), almacenamiento local en vez de S3, sin RLS en PostgreSQL (el aislamiento se aplica en la API y está cubierto por pruebas), roles de la pauta en vez de los de la EA1.
