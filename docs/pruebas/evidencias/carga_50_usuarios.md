# Prueba de carga y de restauración

Fecha: 22-12-2026. Equipo local de 8 núcleos lógicos y 10 GB de memoria, 5 de ellos para Docker. No garantiza el resultado en el servidor real.

## Condiciones

- Publicación completa: Caddy (HTTPS), nginx, Django y PostgreSQL 17.
- Datos ficticios: 3.000 registros, 1.500 documentos con archivo, 219 trabajadores, 7 faenas y 20.000 filas de bitácora.
- k6 con `docs/pruebas/carga/k6_50_usuarios.js`: 50 usuarios que alternan supervisor y administrador, con 3 a 7 segundos entre páginas. Cada medición sostuvo la carga entre 40 y 80 segundos.

## Páginas con 50 usuarios (RNF_05, meta: 3 s)

95 % de las páginas responde en:

| Página | Antes de corregir | Corregido, 3 procesos | 6 procesos, con cargas de documentos |
|---|---:|---:|---:|
| Tareas del día | 31,9 s | 1,83 s | 0,34 s |
| Registros | 32,3 s | 1,97 s | 0,23 s |
| Documentos | 39,3 s | 2,57 s | 1,28 s |
| Panel de cumplimiento | 33,1 s | 2,13 s | 0,53 s |
| Requisitos y alertas | 32,1 s | 2,24 s | 0,46 s |
| **Todas** | **33,5 s** | **2,25 s** | **1,05 s** |

- Última medición: 853 páginas y 2.737 solicitudes, sin fallas. Página más lenta: 2,48 s.
- **Con 3 procesos no alcanzaba:** al sumar cargas de documentos y paneles abiertos, el 95 % subió a 3,67 s. Por eso `GUNICORN_WORKERS` quedó en 6, que ocupan unos 440 MB.
- Abrir además un navegador automatizado en el mismo equipo distorsiona la medición (4,05 y 4,26 s); esas corridas no se usaron.

## Actualización del panel (RNF_05, meta: 5 s)

Tiempo desde que se carga un documento exigido hasta que el panel de otra sesión lo muestra.

| Condición | Mediciones | Máximo |
|---|:-:|---:|
| Sin carga, en Edge, Firefox y WebKit | 15 | 4,0 s |
| 50 usuarios, 3 procesos | 30 | 4,4 s |
| 50 usuarios, 6 procesos | 30 | 3,8 s |

Con 50 usuarios se midió con un cliente que relee el panel cada 4 segundos, igual que la pantalla, pero sin dibujarla.

## Respaldo y restauración (RNF_06, meta: 4 horas)

| Paso | Resultado |
|---|---|
| Respaldo | 17 a 20 s: base de 59 MB y documentos de 58 MB |
| Daño provocado | Respuestas de los 3.000 registros y tareas programadas borradas, y una tabla de más. En otra ronda, 500 archivos eliminados |
| Restauración | 32 s. Las 38 tablas quedaron idénticas, fila por fila, y los 1.500 archivos coincidieron con su huella |
| Respaldo cortado a la mitad | Se rechaza y la base no cambia |
