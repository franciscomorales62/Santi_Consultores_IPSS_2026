# SantiApp · Hoja de ruta para completar el proyecto

| | |
|---|---|
| **Fecha** | 22-12-2026 |
| **Punto de partida** | rama `main`, commit `ad5f58c` |
| **Basada en** | [INFORME_BRECHAS_2.md](INFORME_BRECHAS_2.md): hallazgos B-01 a B-40 y tareas 1 a 38 |
| **Estado** | Aprobada el 22-12-2026. Etapas 0 a 8 terminadas en la rama `cierre-final` |

## Resumen

**El proyecto se puede completar.** El trabajo se divide en 9 etapas (0 a 8), y cada una termina con pruebas en verde.

- **Todo el desarrollo pendiente se puede hacer sobre este repositorio:** 34 de las 38 tareas quedan resueltas aquí, aunque dos de ellas (27 y 31) se activan después en el servidor.
- **Cuatro tareas necesitan además a personas o equipos reales:** la carga en el servidor publicado (33), los dispositivos físicos (35), la sesión de usabilidad (36) y el contenido de los formatos (37). Se deja todo preparado para hacerlas; ver la sección 5.
- **El estilo visual no se modifica.** La regla y la forma de comprobarla están en la sección 1.
- Hay **5 decisiones** que conviene confirmar (sección 2). Todas tienen una opción por defecto.

| Etapa | Contenido | Tareas del informe | Complejidad |
|:-:|---|---|:-:|
| 0 | Preparación y línea base | — | Baja |
| 1 | Acceso, sesiones y dueño de los registros | 1, 2, 3, 9, 24, 28 | Media |
| 2 | Documentos, trabajadores y faenas | 4, 5, 21, 23, 26 | Alta |
| 3 | Firma, formularios y registros | 7, 8, 10, 11, 12, 25, 29 | Media |
| 4 | Requisitos y cumplimiento | 6, 15, 20, 22 | Alta |
| 5 | Faenas, capacitaciones, negativa y cierre diario | 16, 17, 18, 19 | Alta |
| 6 | Trabajo sin conexión | 13, 14, 34 | Alta |
| 7 | Publicación, respaldos y rendimiento | 27, 30, 31, 32, 33 | Media |
| 8 | Pruebas finales y documentación | 35, 36, 37, 38 | Media |

**Punto de corte mínimo:** al terminar la etapa 4 quedan resueltas las 9 tareas de prioridad 1. Si el plazo obliga a entregar antes, ese es el primer punto razonable; si se publicará con HTTPS, hay que sumar la tarea 27.

---

## 1. Regla sobre el estilo visual

El diseño ya fue validado por el cliente, así que se trata como cerrado.

**No se toca:**

- `frontend/src/index.css`, tipografías, colores, logos, íconos y animaciones;
- la distribución de las pantallas existentes ni el diseño del menú;
- el lienzo de firma y su apariencia.

**Sí cambia, porque los requerimientos lo exigen:**

- los datos que se muestran (por ejemplo, el porcentaje correcto en el panel);
- algunos campos, columnas, botones y avisos nuevos, siempre con las clases que ya existen (`tarjeta`, `tabla-scroll`, `badge`, `btn`, `formulario`, `aviso`, `barra-progreso`);
- no se agregan librerías de diseño ni de gráficos.

**Elementos nuevos que serán visibles:**

| Pantalla | Qué aparece | Etapa |
|---|---|:-:|
| Menú del trabajador | "Registros", y opción para registrar una negativa | 2 y 5 |
| Documentos | Filtros por faena y estado; selección de faena y trabajadores al cargar; tipo al escanear | 2 y 4 |
| Registros | Motivo del rechazo, botón "Corregir y reenviar" y evidencias en el detalle | 3 |
| Requisitos | Más campos en el formulario, filtro por estado e historial | 4 |
| Dashboard | Tarjetas con el valor del servidor; detalle al hacer clic por faena, departamento y carpeta | 4 |
| Faenas | Edición de faenas y nómina; lista de documentos exigidos por trabajador | 4 y 5 |
| Calendario | Cargos, procedimiento y documentos al programar una tarea | 5 |
| Cierre diario | Botón "Descargar PDF" | 5 |
| Aviso "N sin enviar" | Al tocarlo, lista con estado, error y "Reintentar" | 6 |

**Cómo se comprueba:**

1. En la etapa 0 se toman capturas de todas las pantallas, por rol, a 360 px y en escritorio.
2. Al cerrar cada etapa se repiten y se comparan. Solo pueden diferir los elementos de la tabla y los datos corregidos.
3. `git diff ad5f58c -- frontend/src/index.css` debe salir vacío.

---

## 2. Decisiones por confirmar

Si no hay respuesta, se aplica la opción por defecto.

| # | Decisión | Opción por defecto | Por qué importa |
|:-:|---|---|---|
| D1 | ¿Se aceptan los elementos nuevos de la tabla anterior? | Sí, con los estilos existentes | Sin ellos no se cumplen RF_05, RF_07, RF_11, RF_13, RF_14, RF_15 y RF_16 |
| D2 | RF_11 pide "gráficos interactivos". ¿Cómo mostrarlos? | Con la barra de progreso que ya existe, que se podrá tocar para ver el detalle | Un gráfico nuevo cambiaría una pantalla ya validada |
| D3 | ¿Qué ve un supervisor sin faenas asignadas? | Ninguna faena, con un aviso | Hoy ve todas. **Antes de publicar hay que asignar faenas a los supervisores actuales**, o quedarán sin acceso |
| D4 | Al cerrar y abrir la app sin señal, ¿se puede seguir llenando? | Sí: solo charla y asistencia. Para enviar hay que iniciar sesión otra vez si pasaron 30 minutos | Equilibra el uso en terreno (RF_16) con la expiración de sesión (RNF_04) |
| D5 | ¿Qué pasa con los 16 formatos sin configurar? | Siguen `SIN_CONFIGURAR` hasta recibir su contenido | Tienen valor legal: no corresponde inventar las preguntas |

---

## 3. Etapas

Las rutas usan las abreviaturas del informe: `op/` = `backend/operacion/`, `us/` = `backend/usuarios/`, `fe/` = `frontend/src/`.

**Forma de trabajo en todas las etapas:**

- Se trabaja en una rama aparte (`cierre-final`), con un commit por etapa. No se hace push ni se toca `main` sin autorización.
- Cada corrección parte con una prueba que falla y termina con esa prueba en verde.
- Las migraciones solo agregan datos: no borran columnas ni registros.
- Cada cambio de la API se refleja también en `fe/api/mock/mockApi.ts`, `fe/api/httpApi.ts` y `docs/CONTRATO_API.md`.

### Etapa 0 · Preparación

- [x] Crear la rama `cierre-final`, sin incluir los cambios locales que ya existían (`manage.py`, `scripts/*.sh`, `santiapp.tgz`).
- [x] Levantar un entorno de pruebas aislado con PostgreSQL y datos ficticios.
- [x] Guardar la línea base: 216 pruebas del backend, 191 del frontend, compilación y lint.
- [x] Tomar las capturas de referencia de la sección 1.

**Termina cuando** la línea base está guardada y se puede repetir.

### Etapa 1 · Acceso, sesiones y dueño de los registros

- [x] **Tarea 1 (B-01).** Contar los fallos en todas las cuentas del mismo correo y limitar las solicitudes de login. `us/acceso_correo.py`, `config/settings.py`
- [x] **Tarea 2 (B-02, B-36).** Al salir, revocar el token vigente. Una sola renovación compartida entre solicitudes simultáneas. `fe/auth/AuthContext.tsx`, `fe/api/httpApi.ts`
- [x] **Tarea 3 (B-05).** Con la clave inicial pendiente, la API solo permite consultar la propia cuenta, cambiar la clave y salir. Cambiar o restablecer la clave cierra las demás sesiones. `us/clave_inicial.py`, `us/recuperacion_clave.py`
- [x] **Tarea 9 (B-06).** Guardar usuario y empresa en cada registro pendiente, enviar solo los propios y cifrarlos en el dispositivo. `fe/utils/colaSinConexion.ts`
- [x] **Tarea 24 (B-20).** Anotar en la bitácora qué rol cambió y a cuál, los cambios de clave y la IP real. `op/auditoria.py`, `op/api_ea3.py`
- [x] **Tarea 28 (B-28).** Cerrar la sesión tras 30 minutos sin actividad de la persona; la consulta automática del panel no cuenta como actividad. `fe/auth/`, `fe/pages/Dashboard.tsx`

**Termina cuando:**

- la quinta clave errónea bloquea a la persona en todas sus empresas;
- tras "Cerrar sesión", ningún token anterior permite renovar;
- con la clave inicial, documentos, registros y nómina responden 403;
- los registros pendientes de una persona no se ven ni se envían desde la sesión de otra.

**Resultado (22-12-2026):** se cumplen las cuatro condiciones, comprobadas en el navegador contra Django. Además se corrigió B-41: el trabajador no podía ver sus documentos.

**A tener en cuenta al publicar:**

- Todas las personas tendrán que iniciar sesión de nuevo una vez, porque cambió el contenido de los tokens.
- Los registros que ya estén en cola en algún dispositivo sí traen su autor, así que se enviarán solos cuando esa persona ingrese.
- El cifrado de los registros pendientes solo funciona con HTTPS. Sin HTTPS se guardan sin cifrar, aunque separados por persona (tarea 27).
- Si se cambia `DJANGO_SECRET_KEY`, los registros que sigan pendientes en los dispositivos no se podrán leer. Conviene sincronizarlos antes.
- Con un proxy de certificado delante de nginx, hay que definir `DJANGO_PROXIES=2` para que la bitácora guarde la IP real.

### Etapa 2 · Documentos, trabajadores y faenas

- [x] **Tarea 4 (B-03, B-12).** Relacionar cada documento con la ficha del trabajador. El trabajador ve solo los suyos, identificados por RUT. Los registros se asocian a todos los trabajadores que participaron. `us/models.py`, `op/api.py`
- [x] **Tarea 21 (B-13).** Agregar faena y varios trabajadores al documento, sus filtros y su selección en la carga individual y masiva. `op/api.py`, `fe/pages/Documentos.tsx`
- [x] **Tarea 5 (B-04).** Un único filtro de "faenas permitidas" para nómina, registros, calendario, tareas, cierres, cumplimiento y alertas. Rechazar envíos a faenas no asignadas. `op/api.py`, `op/api_ea3.py`, `op/api_cierre.py`
- [x] **Tarea 26 (B-37, B-20).** Retirar las rutas documentales heredadas que no usa el frontend, o aplicarles las mismas reglas y auditoría. `config/urls.py`, `us/estructura_documental.py`
- [x] **Tarea 23 (B-19).** Mostrar "Registros" al trabajador, solo con los suyos. `fe/auth/permissions.ts`

**Termina cuando:**

- dos personas con el mismo nombre no ven documentos una de la otra;
- un supervisor recibe 403, o una lista sin esos datos, ante cualquier faena ajena;
- se puede buscar por faena y por trabajador desde una carpeta;
- las 27 pruebas de aislamiento entre empresas siguen pasando.

**Cuidado:** la migración enlaza los documentos existentes solo si el nombre identifica a **una** persona de la empresa. Los dudosos quedan sin enlace, en una lista para revisión manual, y el trabajador no los ve hasta que se asignen.

**Resultado (22-12-2026):** se cumplen las cuatro condiciones, comprobadas con pruebas automáticas y en el navegador contra Django.

- La tarea 26 se resolvió aplicando a las rutas heredadas las mismas reglas y auditoría. No se retiraron porque las pruebas de aislamiento las usan.
- En un registro grupal, el trabajador ve su fila y no las firmas ni los RUT de los demás.
- El prevencionista sin faenas asignadas sigue viendo toda la empresa. Con alguna asignada, solo las suyas, más los registros sin faena para no perder avisos de seguridad.

**A tener en cuenta al publicar:**

- Asignar antes las faenas a los supervisores, en "Faenas y nómina". Esa pantalla muestra quiénes están sin asignar.
- Cada trabajador con cuenta necesita una ficha en la nómina con el mismo RUT. Sin ella no ve documentos ni registros.
- Revisar los documentos "Por asignar" con el filtro de trabajador en Documentos. Hasta entonces el trabajador y el supervisor no los ven.

### Etapa 3 · Firma, formularios y registros

- [x] **Tarea 8 (B-09).** Exigir la firma si el estado es "Presente", en el servidor y en la interfaz. Un ausente no firma. `op/reglas.py`, `op/semilla_pauta.json`, `fe/utils/validacion.ts`
- [x] **Tarea 10 (B-10, B-11).** Mostrar el error junto a su campo, igualar el trazo mínimo en ambos lados y limitar las dimensiones de la imagen. `fe/pages/LlenarFormato.tsx`, `op/reglas.py`
- [x] **Tarea 11 (B-31, B-32, B-33).** Validar fotos, listas y respuestas Sí/No/N.A.; guardar el contenido de los adjuntos; avisar los trabajadores repetidos antes de enviar. `op/reglas.py`, `fe/components/campos/FotoInput.tsx`
- [x] **Tarea 7 (B-08).** Un rechazado deja de contar como cumplido, muestra su motivo y se puede corregir y reenviar. Se conserva el original. `op/api.py`, `op/api_ea3.py`, `op/api_cierre.py`, `fe/pages/Registros.tsx`
- [x] **Tarea 12 (B-35).** Mostrar observaciones, fotos y respuestas legibles en el detalle. `fe/components/DetalleRegistro.tsx`
- [x] **Tarea 4, segunda parte (B-12).** Archivar el PDF del registro en su carpeta para descargarlo desde ahí. `op/pdf_registro.py`
- [x] **Tarea 25 (B-26).** Ampliar la huella a autor, faena, versión y fecha, y comprobar también la de los archivos cargados. Mostrar "sin huella" en vez de "alterado" en los registros antiguos. `op/pdf_registro.py`, `op/api_cierre.py`
- [x] **Tarea 29 (B-29).** Paginar en el servidor, no enviar imágenes en las listas y comprimir las fotos al tomarlas. `op/api.py`, `fe/utils/archivos.ts`

**Termina cuando:**

- "Presente" sin firma se rechaza y "Ausente" sin firma se acepta;
- un registro rechazado aparece pendiente en el calendario y en el cierre, y se puede reenviar;
- cambiar cualquier dato protegido directamente en la base se detecta como alteración;
- una lista de 20 registros con foto pesa menos de 1 MB (hoy, 53 MB).

**Cuidado:** a los registros sin huella no se les calcula una nueva. Hacerlo certificaría un contenido que nadie verificó en su momento.

**Resultado (22-12-2026):** se cumplen las cuatro condiciones, comprobadas con pruebas automáticas y en el navegador contra Django. Una lista de 18 registros con fotos y firmas pesó 10 KB.

- La corrección es un registro nuevo enlazado al rechazado, que queda intacto. Cuenta para el día del original y pide las firmas otra vez.
- La regla de asistencia quedó en el código y no en `semilla_pauta.json`, porque las versiones publicadas no se modifican. Rige para toda tabla con la opción "Presente".
- La interfaz ofrece corregir solo a quien llenó el registro. Los administradores pueden hacerlo por la API.

**A tener en cuenta al publicar:** enviar antes los registros pendientes de los dispositivos. Una asistencia "Presente" sin firma, o un adjunto guardado solo con su nombre, ahora se rechaza.

### Etapa 4 · Requisitos y cumplimiento

- [x] **Tarea 15 (B-14, B-15).** Elegir el tipo al escanear y poder reactivar un requisito eliminado. `op/api.py`, `op/api_ea3.py`, `fe/pages/Documentos.tsx`
- [x] **Tarea 20 (B-16).** Completar RF_07. `op/models.py`, `op/api_ea3.py`, `fe/pages/Requisitos.tsx`
  - catálogo con departamento, obligatoriedad y vigencia en días;
  - base legal común más lo que pide cada mandante;
  - lista de documentos exigidos al asignar un trabajador a una faena;
  - filtro por estado e historial de cambios de estado;
  - correo 15 días antes del vencimiento, con un comando diario que no repite avisos.
- [x] **Tarea 6 (B-07).** Un solo cálculo de cumplimiento, hecho en el servidor, para tarjetas, tablas y pendientes. Todo se actualiza junto. `op/api_cierre.py`, `fe/pages/Dashboard.tsx`
- [x] **Tarea 22 (B-18, RF_11).** "Tareas del día" y el calendario usan la misma programación de la faena. Detalle de pendientes y vencidos por faena, departamento y carpeta. `op/api_cierre.py`, `fe/pages/Tareas.tsx`

**Termina cuando:**

- el mismo porcentaje aparece en todas las secciones del panel, y coincide con un cálculo hecho a mano en los casos de prueba;
- cargar o vencer un documento cambia el panel en menos de 5 segundos sin recargar;
- un trabajador asignado a una faena recibe su lista de documentos;
- el aviso por correo se envía una sola vez por documento.

**Cuidado:** los porcentajes que ve el cliente **van a cambiar**, probablemente a la baja, porque hoy no se cuentan los documentos que faltan. Conviene avisarle antes. Los documentos de la base legal común los debe confirmar la clienta.

**Resultado (22-12-2026):** terminada. Backend 282 pruebas y frontend 226, sin fallos. En el navegador, el panel abierto se actualizó solo en 2,7 s y todas las secciones mostraron el mismo porcentaje. `index.css` no cambió. Queda por fuera: la lista de la base legal, que debe confirmar la clienta, y la prueba con un servidor de correo real.

### Etapa 5 · Faenas, capacitaciones, negativa y cierre diario

- [x] **Tarea 19 (B-21).** Permitir que el prevencionista cree faenas. Agregar cargos, procedimiento y documentos a cada tarea. Editar faenas y nómina, y dar de baja a trabajadores sin borrar su historial. La alerta de 3 días aparece solo si quedan pendientes. `op/models.py`, `op/api_cierre.py`, `fe/pages/Faenas.tsx`, `fe/pages/Calendario.tsx`
- [x] **Tarea 18 (B-17).** El prevencionista crea la capacitación con su prueba. Se registran lugar y asistentes. Reprobar genera una reinducción pendiente. El respaldo queda en la carpeta del trabajador. Las respuestas correctas no se envían a quien rinde la prueba. `op/models.py`, `op/reglas.py`, `op/api.py`, `fe/pages/`
- [x] **Tarea 17 (B-23).** El trabajador puede registrar una negativa, con foto opcional. El prevencionista la evalúa y decide: tarea detenida, modificada o reanudada. Se firma en el canvas. `op/api_cierre.py`, `op/semilla_pauta.json`, `fe/pages/Registros.tsx`
- [x] **Tarea 16 (B-22).** PDF del cierre diario para el mandante y pendientes justificados visibles en el panel. Una faena sin tareas programadas no se cierra como "Completo". `op/api_cierre.py`, `op/pdf_registro.py`, `fe/pages/CierreDiario.tsx`

**Termina cuando:**

- cada criterio de RF_09, RF_13, RF_14 y RF_15 tiene una prueba que lo demuestra;
- una reprobación aparece como reinducción pendiente hasta que se aprueba;
- una negativa recorre el flujo completo: registro, aviso, resolución y firma.

**Resultado (22-12-2026):** terminada. Backend 305/305 y frontend 238/238. Los tres flujos se recorrieron en navegador a 360 px contra Django y PostgreSQL. Detalle en [avances.md](avances.md).

### Etapa 6 · Trabajo sin conexión

- [x] **Tarea 13 (B-24).** Guardar en el dispositivo los formatos de charla y asistencia, la nómina y las faenas permitidas, para abrirlos sin señal, incluso tras cerrar la app. `frontend/public/sw.js`, `fe/pages/LlenarFormato.tsx`, `fe/auth/AuthContext.tsx`
- [x] **Tarea 14 (B-25).** Lista de pendientes con estado, error y reintento. Avisar si no se pudo guardar. Usar la hora de creación en calendario, cierre y PDF, y conservar también la de llegada. `fe/components/Layout.tsx`, `fe/utils/colaSinConexion.ts`, `op/models.py`
- [x] **Tarea 34 (RNF_10).** Probar con la conexión cortada: guardar, cerrar, abrir y sincronizar 100 registros.

**Termina cuando:**

- se completa y firma una charla sin señal, partiendo con la app cerrada;
- 100 registros se sincronizan en menos de 60 segundos, sin pérdidas ni duplicados;
- un registro hecho ayer y enviado hoy figura en el día de ayer;
- ningún error de guardado muestra un mensaje de éxito.

**Cuidado:** la hora del dispositivo puede estar mal configurada. El servidor rechaza fechas futuras y señala las que difieren demasiado de la hora de llegada.

**Resultado (22-12-2026):** terminada. Backend 311/311 y frontend 246/246. En Edge, con el servidor apagado y la app cerrada, se abrió, se ingresó y se firmó una charla. Al volver la señal, 100 registros de 567 KB se enviaron en 40 segundos, sin pérdidas ni duplicados; los de ayer figuran ayer. Es una medición en el equipo local, sin la demora de una red móvil. Queda por probar en celulares físicos (etapa 8).

**Decisiones de esta etapa:** la copia del dispositivo sirve 7 días desde el último uso con señal, y solo la reciben supervisores y prevencionistas. Detalle en [avances.md](avances.md).

### Etapa 7 · Publicación, respaldos y rendimiento

- [x] **Tarea 27 (B-27).** Respetar `X-Forwarded-Proto` en nginx y dejar lista la configuración con certificado. `frontend/nginx.conf`, `compose.produccion.yml`
- [x] **Tarea 30 (B-38).** Un comando que carga solo los formatos, sin faenas ni trabajadores ficticios y sin pisar cambios del administrador. `op/management/commands/`
- [x] **Tarea 31 (B-30).** Excluir `respaldos/` de git y probar un respaldo y su restauración en el entorno local, midiendo el tiempo. `scripts/`, `.gitignore`
- [x] **Tarea 32 (B-34).** Responder 400 ante parámetros inválidos y corregir el mensaje de 10 MB. `op/api*.py`, `us/almacenamiento_documental.py`
- [x] **Tarea 33 (RNF_05).** Ejecutar la prueba de 50 usuarios en el entorno local y guardar los resultados.

**Termina cuando:**

- con HTTPS simulado, la API responde sin redirecciones repetidas;
- la base y los documentos se restauran completos;
- el 95 % de las páginas principales responde en menos de 3 segundos con 50 usuarios. Es una medición local: no garantiza el resultado en el servidor.

**Resultado (22-12-2026):** se cumplen las tres condiciones. Backend 322/322.

- **HTTPS:** con Caddy, nginx y Django reales y un certificado local, la API responde sin redirecciones.
- **Respaldo:** 17 a 20 s. Restauración: 32 s. Las 38 tablas quedaron idénticas y los 1.500 documentos conservaron su huella.
- **Carga:** el 95 % de las páginas respondió en 2,25 s, sin fallas. La primera medición dio 33 s; la causa eran miles de consultas repetidas y se corrigió. [Detalle](../docs/pruebas/evidencias/carga_50_usuarios.md).

**Queda para el servidor real:** obtener el certificado con el dominio, programar el respaldo con cron, guardar una copia fuera del servidor y repetir la prueba de carga.

### Etapa 8 · Pruebas finales y documentación

- [x] **Tarea 38 (B-40).** Repetir las pruebas de punta a punta con datos limpios y actualizar evidencias, `CONTRATO_API.md` y `CIERRE_EA3.md`.
- [x] **Tarea 35 (RNF_09).** Probar en Chromium, Firefox y WebKit (el motor de Safari), y dejar la planilla para los dispositivos físicos.
- [x] **Tarea 36 (RNF_07).** Preparar guion, planilla de tiempos y cuestionario SUS con su cálculo.
- [x] **Tarea 37 (B-39).** Preparar una ficha por cada uno de los 16 formatos para que la clienta la complete.
- [x] Buscar claves expuestas en el repositorio, como pide RNF_01.
- [x] Comparar las capturas finales con las de la etapa 0.
- [x] Repetir la matriz de trazabilidad y publicarla en `docs_auditoria/`.

**Termina cuando** cada requerimiento indica su estado real, con su prueba o con lo que falta para cerrarlo.

**Resultado (22-12-2026):** terminada. El estado de cada requerimiento está en la [matriz final](MATRIZ_FINAL.md).

- **Pruebas:** backend 323/323, frontend 246/246 y 38 comprobaciones de punta a punta en Edge, Firefox y WebKit.
- **Diseño:** se compararon las 87 capturas con las de la etapa 0. Cambian contenidos y datos; `index.css` es idéntico.
- **Diferencia con lo previsto:** quedan 4 requerimientos no funcionales cumplidos y no 5. RNF_08 pasó a parcial, porque la EA1 también pide paquetes independientes.

---

## 4. Orden y dependencias

- **La etapa 2 va antes que la 4 y la 5.** El cumplimiento por trabajador y las capacitaciones necesitan que los documentos estén ligados a la ficha y a la faena.
- **La etapa 3 va antes que la 4.** El porcentaje depende de que los registros rechazados se cuenten bien.
- **La etapa 6 va después de la 3 y la 5.** Lo que se guarda en el dispositivo debe tener su forma definitiva.
- **La tarea 33 va después de la 29.** Medir antes de paginar solo confirmaría un problema conocido.

## 5. Lo que depende de ustedes

No se puede simular ni completar desde el código. Si no se hace, el requerimiento queda declarado como pendiente.

| Qué | Requerimiento | Qué se necesita | Qué quedará preparado |
|---|---|---|---|
| Contenido de 16 formatos y preguntas de inspección | RF_08 | Respuestas de la clienta | Fichas por completar (etapa 8) |
| Lista de la base legal común | RF_07 | Confirmación de la clienta | Catálogo configurable (etapa 4) |
| Sesión de usabilidad | RNF_07 | 5 participantes, con al menos un supervisor de faena | Guion, planillas y cálculo SUS (etapa 8) |
| Prueba en celulares y tabletas | RNF_09 | Dispositivos físicos | Lista de verificación (etapa 8) |
| Dominio y certificado | RNF_01 | Acceso al servidor | Configuración HTTPS (etapa 7) |
| Respaldo diario | RNF_06 | Programarlo en el servidor | Script y línea de cron (etapa 7) |
| Correo de avisos | RF_07, RF_01 | Cuenta SMTP, escrita por ustedes en `.env` | Comando de envío (etapa 4) |
| Carga en el servidor real | RNF_05 | Autorización y horario | Script k6 y resultados locales (etapa 7) |
| Asignar faenas a los supervisores | RF_02 | Decisión de cada empresa | Pantalla existente "Faenas y nómina" |

**Al publicar en el servidor:** hacer primero un respaldo completo. Las etapas 2 a 6 incluyen cambios en la base de datos.

## 6. Resultado esperado

| | Hoy | Con el código terminado | Con lo de la sección 5 |
|---|:-:|:-:|:-:|
| Funcionales cumplidos (16) | 4 | 14 | 16 |
| No funcionales cumplidos (10) | 2 | 5 | 10 |

- **Con el código terminado** quedarían parciales RF_07 (base legal y correo reales) y RF_08 (formatos sin contenido). También RNF_01, RNF_05, RNF_06 y RNF_09, que se verifican en el servidor o con equipos reales, y RNF_07, que necesita la sesión con personas.
- La firma dibujada en canvas **ya cumple** y se mantiene como está. La firma electrónica certificada queda fuera de alcance.
