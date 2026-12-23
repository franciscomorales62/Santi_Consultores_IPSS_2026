# Prueba de carga y de restauración

Fecha: 22-12-2026. Equipo local de 8 núcleos lógicos, con Docker. No garantiza el resultado en el servidor real.

## Condiciones

- Publicación completa: Caddy (HTTPS), nginx, Django con 3 procesos y PostgreSQL 17.
- Datos ficticios: 3.000 registros, 1.500 documentos con archivo, 219 trabajadores, 7 faenas y 20.000 filas de bitácora.
- k6 con `docs/pruebas/carga/k6_50_usuarios.js`: subida de 15 s y 60 s con 50 usuarios, alternando supervisor y administrador. Cada usuario espera entre 3 y 7 segundos entre páginas.

## Carga con 50 usuarios (RNF_05)

| Página | 95 % antes | 95 % ahora | Máximo ahora |
|---|---:|---:|---:|
| Tareas del día | 31,9 s | 1,83 s | 2,39 s |
| Registros | 32,3 s | 1,97 s | 2,38 s |
| Documentos | 39,3 s | 2,57 s | 2,89 s |
| Panel de cumplimiento | 33,1 s | 2,13 s | 2,36 s |
| Requisitos y alertas | 32,1 s | 2,24 s | 2,43 s |
| **Todas** | **33,5 s** | **2,25 s** | **2,89 s** |

Ahora: 577 páginas y 1.846 solicitudes, sin fallas. La medición anterior sostuvo los 50 usuarios durante 40 segundos.

## Respaldo y restauración (RNF_06)

| Paso | Resultado |
|---|---|
| Respaldo | 17 a 20 s: base de 59 MB y documentos de 58 MB |
| Daño provocado | Respuestas de los 3.000 registros y tareas programadas borradas, y una tabla de más. En otra ronda, 500 archivos eliminados |
| Restauración | 32 s. Las 38 tablas quedaron idénticas, fila por fila, y los 1.500 archivos coincidieron con su huella |
| Respaldo cortado a la mitad | Se rechaza y la base no cambia |
