# Matriz final de requerimientos

Fecha: 22-12-2026 · Rama `cierre-final` · Reemplaza la matriz de la sección 1 del [informe de brechas](INFORME_BRECHAS_2.md). Actualizada el 24-12-2026 con la [última comprobación](INFORME_ipss2.md). Revisada por la [auditoría final](INFORME_IPSS.md), que lista los hallazgos menores pendientes.

| | Cumplidos | Parciales | Pendientes |
|---|:-:|:-:|:-:|
| Funcionales (16) | 14 | 2 | 0 |
| No funcionales (10) | 4 | 5 | 1 |

En la auditoría inicial eran 4 funcionales y 2 no funcionales cumplidos. **Lo que falta depende del servidor, de la clienta o de personas reales, salvo la separación en módulos de RNF_08.**

La columna "Prueba" indica dónde está la evidencia: `u/` = `backend/usuarios/`, `o/` = `backend/operacion/`, E2E = [recorridos en tres navegadores](../docs/pruebas/compatibilidad.md).

## Requerimientos funcionales

| ID | Estado | Prueba | Observación |
|---|---|---|---|
| RF_01 Autenticación | **Cumplido** | `u/test_bloqueo_rf01.py`, `u/test_recuperacion_rf01.py`, E2E | El enlace para recuperar la clave necesita una cuenta de correo en el servidor |
| RF_02 Roles | **Cumplido** | `u/test_matriz_rf02.py`, `o/tests_etapa2.py`, `o/tests_cierre_final.py`, E2E | Usa los 6 roles de la pauta de la clienta, no los de la EA1 |
| RF_03 Multiempresa | **Cumplido** | `u/test_aislamiento_rnf02.py`, `u/test_empresas_rf03.py`, E2E | |
| RF_04 Usuarios por empresa | **Cumplido** | `u/test_cierre_rf04.py`, E2E | |
| RF_05 Estructura documental | **Cumplido** | `u/test_documentos_rf05.py`, `o/tests_etapa2.py`, E2E | |
| RF_06 Carga de documentos | **Cumplido** | `u/test_documentos_masivos_rf06.py`, E2E | |
| RF_07 Requisitos y vencimientos | **Parcial** | `o/tests_etapa4.py` | El sistema está completo. Faltan la lista de la base legal (clienta) y la cuenta de correo para los avisos |
| RF_08 Formularios de terreno | **Parcial** | `o/tests_etapa3.py`, E2E | 11 de 27 formatos se pueden usar. Falta el contenido de 16 y confirmar las preguntas de inspección |
| RF_09 Capacitaciones | **Cumplido** | `o/tests_etapa5.py`, E2E | |
| RF_10 Firma | **Cumplido** con alcance modificado | `o/tests_etapa3.py`, `o/tests_identidad.py`, E2E | Firma manuscrita dibujada en pantalla. No hay solicitudes de firma a distancia ni firma electrónica (criterios 1 y 2 de la EA1), por decisión del proyecto |
| RF_11 Panel de cumplimiento | **Cumplido** | `o/tests_etapa4.py`, E2E | |
| RF_12 Auditoría | **Cumplido** | `o/tests_ea3.py`, `o/tests_cierre.py`, `frontend/src/test/cierre_auditoria.test.tsx`, E2E | |
| RF_13 Faenas | **Cumplido** | `o/tests_etapa5.py`, E2E | |
| RF_14 Cierre diario | **Cumplido** | `o/tests_etapa5.py`, `o/tests_cierre_final.py`, E2E | |
| RF_15 Negativa a una tarea | **Cumplido** | `o/tests_etapa5.py`, E2E | |
| RF_16 Sin conexión | **Cumplido** | `o/tests_etapa6.py`, `frontend/src/test/etapa6.test.tsx`, E2E | Abrir la app cerrada y sin señal se comprobó solo en Edge |

## Requerimientos no funcionales

| ID | Estado | Medición | Qué falta para cerrarlo |
|---|---|---|---|
| RNF_01 Cifrado y credenciales | **Parcial** | HTTPS con certificado de Let's Encrypt en un VPS de prueba; TLS 1.0 y 1.1 rechazados. Claves de usuarios con hash. [Sin secretos en el repositorio](../docs/pruebas/evidencias/busqueda_de_claves.md) | Activar el cifrado del disco del servidor: la base y los documentos se guardan sin cifrar |
| RNF_02 Aislamiento | **Cumplido** | 27 intentos cruzados, 0 accesos (meta: 20 casos o más) | — |
| RNF_03 Integridad | **Cumplido** | Detecta cambios en respuestas, firmas, identidad de quien firma, autor, faena, fecha y validación | — |
| RNF_04 Claves y sesiones | **Cumplido** | Rechaza las claves que no cumplen; cierra a los 30 minutos sin actividad | — |
| RNF_05 Rendimiento | **Parcial** | Con 50 usuarios: 95 % de las páginas en 1,05 s; el panel se actualiza en 3,8 s como máximo. [Detalle](../docs/pruebas/evidencias/carga_50_usuarios.md) | Repetir en el servidor real |
| RNF_06 Respaldos | **Parcial** | Restauración completa en 32 s (meta: 4 horas) | Programar el respaldo diario, guardar una copia externa y monitorear la disponibilidad |
| RNF_07 Usabilidad | **Pendiente** | — | Sesión con 5 personas. [Guion](../docs/para_completar/usabilidad_guion.md) y [planilla](../docs/para_completar/usabilidad_tiempos_y_sus.xlsx) listos |
| RNF_08 Modularidad y pruebas | **Parcial** | Cobertura: 96 % backend y 88 % de las líneas del frontend (meta: 70 %) | La EA1 pide un paquete por módulo sin acceso directo entre ellos. `operacion` reúne formularios, faenas y panel en archivos separados, pero en un solo paquete |
| RNF_09 Compatibilidad | **Parcial** | 38 de 38 comprobaciones en Edge, Firefox y WebKit; sin desborde de 360 a 1920 px | [Celular, tableta, Chrome y Safari reales](../docs/pruebas/compatibilidad.md) |
| RNF_10 Sin conexión | **Cumplido** | 100 registros enviados en 40 s, sin pérdidas ni duplicados (meta: 60 s) | — |

**RNF_08 baja de "Cumplido" a "Parcial"** respecto de la auditoría inicial: aquella solo consideró la cobertura. Separar los paquetes es una reorganización interna; conviene declararla como mejora futura, porque no cambia nada para quien usa la app.

## Hallazgos del informe

Los 41 hallazgos (B-01 a B-41) están resueltos, salvo B-39, que espera el contenido de los formatos. El detalle está en la [bitácora](avances.md).
