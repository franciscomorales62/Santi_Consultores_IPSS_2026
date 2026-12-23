# Cierre EA3

Fecha: 22-12-2026 · Rama `cierre-final`

El desarrollo está terminado. **14 de 16 requerimientos funcionales y 4 de 10 no funcionales están cumplidos.** Los demás necesitan el servidor, respuestas de la clienta o una sesión con personas. El estado de cada uno, con su prueba, está en la [matriz final](../docs_auditoria/MATRIZ_FINAL.md).

**Alcance de la firma:** manuscrita, dibujada en la pantalla. No es una firma electrónica avanzada ni certificada, y no hay solicitudes de firma a distancia.

## Pruebas

| Prueba | Resultado | Evidencia |
|---|---|---|
| Backend (Django y PostgreSQL) | 323 de 323 · 96 % de cobertura | `pruebas/evidencias/ejecucion_pruebas.txt`, `reporte_cobertura.txt` |
| Frontend (Vitest) | 246 de 246 · 88 % de las líneas | Los mismos archivos |
| Punta a punta en Edge, Firefox y WebKit | 38 de 38 en cada uno | [compatibilidad.md](pruebas/compatibilidad.md) |
| 50 usuarios a la vez | 95 % de las páginas en 1,05 s | [carga_50_usuarios.md](pruebas/evidencias/carga_50_usuarios.md) |
| Restauración de un respaldo | Completa, en 32 s | El mismo archivo |
| Aislamiento entre empresas | 27 intentos, 0 accesos | `backend/usuarios/test_aislamiento_rnf02.py` |
| Claves expuestas en el repositorio | Ninguna real | [busqueda_de_claves.md](pruebas/evidencias/busqueda_de_claves.md) |

La carga y la restauración se midieron en un equipo local.

## Pendiente

| Qué falta | Requerimiento | Quién | Material listo |
|---|---|---|---|
| Contenido de 16 formatos y preguntas de inspección | RF_08 | Clienta | [Fichas](para_completar/formatos_por_completar.docx) |
| Lista de la base legal común | RF_07 | Clienta | Última página de las fichas |
| Cuenta de correo para avisos y recuperación de clave | RF_07, RF_01 | Equipo | Variables en `.env.example` |
| Dominio, certificado y cifrado del disco | RNF_01 | Equipo, en el servidor | `compose.https.yml` y [README](../README.md#publicar) |
| Respaldo diario, copia externa y monitoreo | RNF_06 | Equipo, en el servidor | `scripts/respaldo.sh` |
| Repetir la prueba de carga | RNF_05 | Equipo, en el servidor | `pruebas/carga/k6_50_usuarios.js` |
| Sesión con 5 personas | RNF_07 | Equipo | [Guion](para_completar/usabilidad_guion.md) y [planilla](para_completar/usabilidad_tiempos_y_sus.xlsx) |
| Prueba en celular, tableta, Chrome y Safari | RNF_09 | Equipo | [Lista](pruebas/compatibilidad.md#lista-para-los-dispositivos-reales) |
| Separar `operacion` en paquetes independientes | RNF_08 | Mejora futura | — |

## Diferencias con la EA1 que hay que declarar

- **Firma:** manuscrita en pantalla, en lugar de firma electrónica (RF_10).
- **Roles:** los 6 de la pauta SC-PAU-APP-01 de la clienta, en lugar de los de la EA1.
- **Sin Celery ni Redis:** las tareas se procesan al momento. Los avisos por correo usan un comando programado con cron.
- **Almacenamiento:** disco del servidor, en lugar de S3.
- **Aislamiento:** se aplica en la API y está cubierto por pruebas; no usa seguridad por filas en PostgreSQL.

## Historial

- Correcciones del primer informe (H-01 a H-26): commit `76f9911` y siguientes, hasta `ad5f58c`.
- Correcciones del segundo informe (B-01 a B-41): [bitácora](../docs_auditoria/avances.md), por etapa.
