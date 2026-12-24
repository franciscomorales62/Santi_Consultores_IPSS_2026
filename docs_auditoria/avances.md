# Avances · Bitácora del código

| | |
|---|---|
| **Fecha** | 22-12-2026 |
| **Rama** | `cierre-final` (`main` no se ha tocado) |
| **Punto de partida** | commit `ad5f58c` |
| **Etapa 1** | commit `89e1d5e` |
| **Etapa 2** | commit `f7ddc85` |
| **Etapa 3** | commit `29c9adb` |
| **Etapa 4** | commit `3f6c72b` |
| **Etapa 5** | commit `29927be` |
| **Etapa 6** | commit `90d2010` |
| **Etapa 7** | commit `39f58c6` |
| **Etapa 8** | commit `c7118b5` |
| **Publicación de prueba** | commit `749c8b4` |
| **Pendiente** | Nada en la [hoja de ruta](HOJA_DE_RUTA.md). Lo que depende del servidor, la clienta o personas está en el [cierre](../docs/CIERRE_EA3.md#pendiente) |

Bitácora resumida de lo trabajado en el código: qué cambió, qué mejoró y qué se eliminó. Se agrega una sección al terminar cada etapa. Los códigos `B-xx` corresponden a los hallazgos del [informe de brechas](INFORME_BRECHAS_2.md).

## Resumen

| | Inicio | Etapa 1 | Etapa 2 | Etapa 3 | Etapa 4 | Etapa 5 | Etapa 6 | Etapa 7 | Etapa 8 |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| Pruebas del backend | 216 | 228 | 241 | 262 | 282 | 305 | 311 | 322 | 323 |
| Pruebas del frontend | 191 | 204 | 209 | 219 | 226 | 238 | 246 | 246 | 246 |
| Hallazgos resueltos | – | B-01, B-02, B-05, B-06, B-28, B-36, B-41 y parte de B-20 | B-03, B-04, B-12, B-13, B-19, B-37 y el resto de B-20 | B-08, B-09, B-10, B-11, B-26, B-29, B-31, B-32, B-33, B-35 y el resto de B-12 | B-07, B-14, B-15, B-16 y B-18 | B-17, B-21, B-22 y B-23 | B-24 y B-25 | B-27, B-30, B-34 y B-38 | B-40 y el material de B-39 |

- No se eliminó ningún archivo del proyecto. Se reemplazaron o quitaron partes del código, detalladas en cada etapa.
- El archivo de estilos `frontend/src/index.css` no cambió, y no se agregaron librerías.
- Las migraciones solo agregan campos, enlaces y versiones de formatos; no borran datos.

---

## Etapa 0 · Preparación

No modificó el código de la aplicación.

- Se creó la rama `cierre-final`.
- Se levantó un entorno de pruebas aislado, con PostgreSQL y datos ficticios.
- Se guardó la línea base: resultados de las pruebas, compilación y revisión de código.
- Se tomaron 87 capturas de todas las pantallas, por rol, en celular (360 px) y escritorio, para comprobar que el diseño validado no cambie.

---

## Etapa 1 · Acceso, sesiones y dueño de los registros

### Cambios y mejoras

| Hallazgo | Antes | Ahora |
|---|---|---|
| **B-01** Bloqueo por intentos | Se eludía si la persona tenía cuentas en varias empresas | Cinco claves erróneas bloquean todas sus cuentas por 15 minutos. Hay además un límite de fallos por dirección IP |
| **B-02** Cerrar sesión | Tras una renovación, un token anterior podía seguir sirviendo | Ningún token anterior permite renovar la sesión |
| **B-36** Renovación simultánea | Varias solicitudes a la vez podían fallar | Todas comparten una sola renovación |
| **B-05** Clave inicial | Solo la pantalla obligaba a cambiarla | La API rechaza el resto de las operaciones hasta cambiarla. Cambiar o restablecer la clave cierra las demás sesiones |
| **B-06** Registros sin conexión | Podían enviarse a nombre de otra persona que usara el mismo dispositivo | Cada persona ve y envía solo los suyos, y se guardan cifrados (requiere HTTPS) |
| **B-20** Bitácora | No decía qué cambió ni la IP real | Indica el rol anterior y el nuevo, los cambios de clave y la IP real |
| **B-28** Inactividad | El panel abierto mantenía la sesión para siempre | La sesión se cierra a los 30 minutos sin actividad de la persona, con un aviso en el ingreso |
| **B-41** Documentos del trabajador | Su pantalla solo mostraba un error de permisos | Ve sus documentos. Se detectó durante esta etapa |

### Eliminado o reemplazado

- La respuesta vacía `204` de `POST /api/auth/cambiar-clave/`. Ahora responde `200` con tokens nuevos.
- La clase estándar de autenticación JWT. La reemplaza una propia, que además exige cambiar la clave inicial.
- El conteo de intentos fallidos por cuenta individual.
- La cola sin conexión común a todos los usuarios del dispositivo.
- El uso directo de la IP de la conexión en la bitácora, que detrás de nginx era la del proxy.
- La petición de la nómina desde la pantalla de documentos del trabajador.
- Una prueba que exigía que el bloqueo en una empresa no afectara a la otra. Se cambió para exigir lo contrario, según B-01.

### Archivos nuevos

| Archivo | Para qué sirve |
|---|---|
| `backend/usuarios/autenticacion.py` | Autenticación y renovación de sesiones |
| `backend/usuarios/red.py` | Obtener la IP real detrás de un proxy |
| `backend/config/pruebas.py` | Configuración de las pruebas automáticas |
| `backend/usuarios/migrations/0015_intentos_ultimo_fallo.py` | Fecha del último intento fallido |
| `frontend/src/auth/inactividad.ts` | Cierre de sesión por inactividad |
| `frontend/src/utils/cifradoLocal.ts` | Cifrado de los registros pendientes |
| `backend/usuarios/test_etapa1_acceso.py`, `frontend/src/test/etapa1.test.tsx` | Pruebas de la etapa |

También se agregaron las variables `DJANGO_PROXIES` y `SANTIAPP_LIMITE_INGRESOS` a `.env.example`.

---

## Etapa 2 · Documentos, trabajadores y faenas

### Cambios y mejoras

| Hallazgo | Antes | Ahora |
|---|---|---|
| **B-03** Documentos del trabajador | Se buscaban por nombre: dos personas con el mismo nombre compartían documentos | Se reconocen por el RUT de su ficha. Los dudosos quedan "Por asignar" para que los resuelva el administrador |
| **B-04** Alcance del supervisor | Veía nómina, registros y calendario de faenas ajenas, y podía enviarles registros | Solo accede a sus faenas asignadas; sin asignación, a ninguna. Un único filtro rige en toda la API |
| **B-12** Archivo de los registros | Quedaban a nombre de quien los llenaba y sin botón de descarga | Quedan en los documentos de todos los participantes y se descargan desde la carpeta |
| **B-13** Datos del documento | Sin faena y con un solo trabajador | Faena y varios trabajadores en la carga individual y masiva, con filtros por ambos |
| **B-19** Registros del trabajador | No tenía la pantalla | Ve sus registros. En los grupales, solo su fila |
| **B-37, B-20** Rutas antiguas | Permitían modificar carpetas base y descargar sin dejar rastro | Aplican las mismas reglas y auditoría que las rutas nuevas |

Otras mejoras:

- El supervisor sin faenas ve un aviso, y "Faenas y nómina" muestra quiénes están sin asignar.
- En el celular, la tabla del detalle de un registro ya no se sale de la tarjeta.
- Los datos de demostración crean la ficha en la nómina de las cuentas de trabajador.

### Eliminado o reemplazado

- La búsqueda de documentos por el nombre del trabajador.
- Los filtros por empresa repetidos en cada consulta. Los reemplaza el filtro único de faenas permitidas.
- El acceso del supervisor sin asignación a todas las faenas.
- La entrega de la nómina completa de la empresa en el detalle de un registro. Ahora incluye solo a quienes aparecen en él.
- La selección del trabajador por nombre al subir un documento. Ahora se elige su ficha, con el RUT a la vista.
- El nombre de quien llena el registro como "trabajador" del documento.

El campo de texto `trabajador` se conserva en la base como dato histórico. Las rutas documentales antiguas tampoco se retiraron, porque las usan las pruebas de aislamiento entre empresas.

### Archivos nuevos

| Archivo | Para qué sirve |
|---|---|
| `backend/usuarios/migrations/0016_documento_faena_trabajadores.py` | Agrega faena y trabajadores al documento, y enlaza los existentes cuando no hay dudas |
| `backend/operacion/tests_etapa2.py`, `frontend/src/test/etapa2.test.tsx` | Pruebas de la etapa |

Se agregó la operación `PATCH /api/documentos/{id}/` para asignar documentos. El detalle de la API está en el [contrato](../docs/CONTRATO_API.md), versión 2.3.

---

## Etapa 3 · Firma, formularios y registros

### Cambios y mejoras

| Hallazgo | Antes | Ahora | Código principal |
|---|---|---|---|
| **B-08** Rechazados | Contaban como cumplidos y no se podían corregir | Vuelven a quedar pendientes, muestran el motivo y se corrigen con un registro nuevo enlazado al original | `api.py`: `cumplidos`, `registro_por_corregir`; `Registros.tsx`, `LlenarFormato.tsx` |
| **B-09** Asistencia | "Presente" se aceptaba sin firma | "Presente" exige firma y "Ausente" no | `reglas.py`: `error_asistencia`; `validacion.ts`: `errorAsistencia` |
| **B-10, B-11** Firma | El error no indicaba el campo y el trazo mínimo era distinto en cada lado | Error junto a su campo, mismo mínimo de trazo y límite de 1200 × 600 px | `reglas.py`; `FirmaPad.tsx`: `pixelesDeTinta` |
| **B-12** PDF del registro | Se generaba en cada descarga | Se archiva en la carpeta al enviar y se actualiza al validar | `pdf_registro.py`: `archivar_pdf` |
| **B-26** Integridad | La huella cubría solo las respuestas | Cubre también autor, faena, versión, fechas y validación. Los archivos cargados se comprueban al descargarlos | `pdf_registro.py`: `huella`, `verificar`; `estructura_documental.py`: `entregar_documento` |
| **B-29** Peso de las listas | Incluían todas las imágenes | Sin imágenes y por páginas. Las fotos se reducen a 1600 px al tomarlas | `api.py`: `registro_json`; `archivos.ts`: `comprimirFoto` |
| **B-31, B-32, B-33** Validación | No se revisaban fotos, listas ni Sí/No/N.A.; del adjunto se guardaba solo el nombre | El servidor los valida, el adjunto conserva su contenido y se avisan los trabajadores repetidos antes de enviar | `reglas.py`: `error_fotos`, `error_adjuntos`; `FotoInput.tsx` |
| **B-35** Detalle | Mostraba datos sin formato | Respuestas legibles, observaciones, fotos y adjuntos descargables | `DetalleRegistro.tsx` |

Otras correcciones encontradas en el camino:

- Al escanear, un PDF ya digitalizado perdía su contenido. Ahora se guarda completo.
- Si un escaneo llegaba con varios archivos, el servidor guardaba solo el primero sin avisar. Ahora lo rechaza.
- En el celular, la huella del detalle ya no se sale de la tarjeta.
- La prueba de B-02 fallaba a veces con el equipo cargado porque dependía de una espera fija. Se corrigió la prueba; el código de sesión no cambió.

### Eliminado o reemplazado

- El conteo de registros rechazados como tareas cumplidas en calendario, cierre y avance de faenas.
- El envío de las respuestas e imágenes en la lista de registros. Se piden al abrir el detalle.
- El recorrido de todos los registros para encontrar los de un trabajador. Ahora se usa el enlace con su ficha.
- El guardado de adjuntos y PDF escaneados solo por su nombre.
- El texto JSON en el detalle del registro.
- El aviso "alterado" en registros antiguos sin huella. Ahora dice "sin huella".
- La pérdida del nombre de quien validó un registro si se eliminaba su cuenta. Ahora la base impide eliminar esa cuenta.
- Las funciones repetidas de lectura de archivos, reunidas en `archivos.ts`.

### Archivos nuevos

| Archivo | Para qué sirve |
|---|---|
| `backend/operacion/migrations/0005_correccion_y_huella_ampliada.py` | Enlace con la corrección, fecha de jornada y huellas nuevas |
| `backend/operacion/tests_etapa3.py`, `frontend/src/test/etapa3.test.tsx` | Pruebas de la etapa |

El detalle de la API está en el [contrato](../docs/CONTRATO_API.md), versión 2.4.

---

## Etapa 4 · Requisitos y cumplimiento

### Cambios y mejoras

| Hallazgo | Antes | Ahora | Código principal |
|---|---|---|---|
| **B-07** Porcentajes | Cada sección calculaba el suyo: una tarjeta podía decir 0 % y la tabla 44 % | Un solo cálculo en el servidor. El panel se actualiza solo cada 4 segundos | `cumplimiento.py`: `Calculo`; `api_cierre.py`: `CumplimientoView`; `Dashboard.tsx` |
| **B-14** Escaneos | Quedaban con tipo "Escaneo" y no cumplían ningún requisito | Se pide el tipo al subirlos, y los antiguos se pueden clasificar | `api.py`; `Documentos.tsx`: `TipoDocumento`, `IndicarTipo` |
| **B-15** Requisito quitado | No se podía volver a crear | Se reactiva con los datos nuevos y conserva su historial | `api_ea3.py`: `guardar_requisito` |
| **B-16** Catálogo (RF_07) | Solo mandante, nombre, tipo y días de aviso | Base legal común, departamento, obligatoriedad, vigencia en días, exigencia por empresa o por trabajador, edición, filtro e historial | `models.py`: `Requisito`, `CambioEstado`; `Requisitos.tsx` |
| **B-16** Lista por trabajador | No existía | Se genera según el mandante de su faena. Se ve en la nómina y en los documentos del trabajador | `RequisitosTrabajadoresView`; `ExigidosTrabajador.tsx` |
| **B-16** Aviso por correo | No existía | Un comando diario avisa 15 días antes, una sola vez por documento a cada responsable | `avisar_vencimientos.py`; `AvisoVencimiento` |
| **B-18** Tareas del día | Usaban la frecuencia del formato, no el calendario | Muestran lo programado en cada faena, con el mismo estado del calendario | `formatos.ts`: `tareasDelDia`; `CalendarioView` |

Otras mejoras:

- Al tocar una barra del panel se filtran los pendientes de esa empresa, departamento, carpeta o faena.
- Un documento antiguo reemplazado por uno vigente ya no baja el porcentaje ni genera alertas.
- Un registro por aprobar o rechazado no cuenta como documento vigente.

### Eliminado o reemplazado

- El cálculo de cumplimiento del navegador (`resumirCumplimiento`) y los que tenía por separado cada vista del servidor.
- El redondeo a favor. Ahora 100 % significa que no falta nada.
- Las tres consultas del panel. Las reemplaza una sola.
- La regla que marcaba como pendientes todos los formatos diarios, aunque no estuvieran programados.
- El estado `FALTANTE` del frontend, unificado con `FALTA` del servidor.

### Archivos nuevos

| Archivo | Para qué sirve |
|---|---|
| `backend/operacion/cumplimiento.py` | Cálculo único e historial de estados |
| `backend/operacion/management/commands/avisar_vencimientos.py` | Proceso diario de avisos |
| `backend/operacion/migrations/0006_requisitos_historial_y_avisos.py` | Campos de requisitos, historial y avisos enviados |
| `frontend/src/components/ExigidosTrabajador.tsx` | Tabla de documentos exigidos a un trabajador |
| `frontend/src/hooks/usePanelCumplimiento.ts` | Actualización automática del panel |
| `frontend/src/api/mock/cumplimiento.ts` | El mismo cálculo para la demo sin servidor |
| `backend/operacion/tests_etapa4.py`, `frontend/src/test/etapa4.test.tsx` | Pruebas de la etapa |

El detalle de la API está en el [contrato](../docs/CONTRATO_API.md), versión 2.5.

---

## Etapa 5 · Faenas, capacitaciones, negativa y cierre diario

### Cambios y mejoras

| Hallazgo | Antes | Ahora | Código principal |
|---|---|---|---|
| **B-17** Capacitación (RF_09) | La prueba era fija en el formato, las respuestas correctas llegaban al navegador y reprobar no dejaba nada pendiente | El prevencionista crea cada capacitación con su prueba. Cada asistente rinde y firma la suya. Reprobar deja una reinducción pendiente, con alerta, hasta aprobar | `api_capacitacion.py`; `reglas.py`: `con_capacitacion`, `resultados_prueba`, `sin_respuestas`; `Capacitaciones.tsx`, `LlenarFormato.tsx` |
| **B-21** Faenas (RF_13) | El prevencionista no podía crear faenas. No se editaban faenas ni trabajadores | El prevencionista crea y edita faenas. La nómina se edita y se da de baja sin perder el historial | `api_cierre.py`: `guardar_trabajador`; `Faenas.tsx` |
| **B-21** Tareas (RF_13) | Solo formato, fecha y responsable | Agregan cargos, procedimiento y documentos exigidos, y avisan los que faltan | `api_ea3.py`: `faltantes_de`; `Calendario.tsx` |
| **B-21** Aviso de término | Salía siempre a 3 días del término | Sale solo si queda algo pendiente | `api_cierre.py`: `alerta_termino` |
| **B-22** Cierre diario (RF_14) | Sin PDF, los pendientes justificados no se veían y una faena sin tareas cerraba como "Completo" | PDF para el mandante, pendientes justificados en el panel y cierre completo solo con tareas programadas | `pdf_registro.py`: `generar_pdf_cierre`; `CierreDiario.tsx`, `Dashboard.tsx` |
| **B-23** Negativa (RF_15) | El trabajador no podía registrarla y se aprobaba o rechazaba como cualquier registro | El trabajador registra la suya, con foto opcional. El prevencionista la evalúa, decide y firma. Avisa también por correo, si está configurado | `models.py`: `ResolucionNegativa`; `avisos.py`; `ResolverNegativa.tsx` |

En las pantallas:

- "Capacitaciones" se abre con un botón en Registros; no agrega una opción al menú.
- El prevencionista ve ahora en su menú la opción existente "Faenas y nómina", sin las acciones de nómina.

### Eliminado o reemplazado

- Las preguntas fijas del formato `SC-PRP-CAP-01`. La versión 1 se conserva para los registros antiguos.
- La firma del supervisor y la foto como obligatorias en `SC-PRP-NEG-01`.
- Los botones Aprobar y Rechazar en las negativas. Los reemplaza la resolución.
- El envío de las respuestas correctas en la lista de formatos, salvo al super administrador.

### Archivos nuevos

| Archivo | Para qué sirve |
|---|---|
| `backend/operacion/api_capacitacion.py` | Capacitaciones y reinducciones |
| `backend/operacion/avisos.py` | Correo al prevencionista por una negativa |
| `backend/operacion/migrations/0007_…` y `0008_…` | Tablas y campos nuevos; versión 2 de los formatos de capacitación y negativa |
| `frontend/src/pages/Capacitaciones.tsx` | Crear capacitaciones y ver reinducciones |
| `frontend/src/components/ResolverNegativa.tsx` | Evaluar, decidir y firmar una negativa |
| `frontend/src/utils/capacitacion.ts` | Poner la prueba elegida en el formulario |
| `backend/operacion/tests_etapa5.py`, `frontend/src/test/etapa5.test.tsx` | Pruebas de la etapa |

**Límite conocido:** cuando varios asistentes rinden en el mismo dispositivo, las respuestas de quienes ya terminaron quedan a la vista en el formulario.

El detalle de la API está en el [contrato](../docs/CONTRATO_API.md), versión 2.6.

---

## Etapa 6 · Trabajo sin conexión

### Cambios y mejoras

| Tema | Antes | Ahora | Código principal |
|---|---|---|---|
| **B-24** Abrir la app sin señal | La primera visita no guardaba la aplicación completa | Se guardan todos los archivos al instalarse; la lista y la versión se generan al compilar | `sw.js`; `vite.config.ts`: `archivosSinConexion` |
| **B-24** Ingresar sin señal | Imposible | Con la misma contraseña, si la persona ya ingresó con señal en ese dispositivo. La contraseña no se guarda | `copiaLocal.ts`: `guardarAcceso`, `abrirSinSenal`; `AuthContext.tsx` |
| **B-24** Llenar sin señal | Los formularios no cargaban | Charla y asistencia, con la nómina, las faenas y las tareas de 7 días, cifradas en el dispositivo | `copiaLocal.ts`: `actualizarCopia`, `tareasSinSenal`; `Tareas.tsx`, `LlenarFormato.tsx` |
| **B-24** Vuelve la señal | – | La sesión se recupera sola, sin interrumpir el formulario, y se envía lo pendiente. Si se recargó la página, pide la contraseña | `AuthContext.tsx`, `Layout.tsx` |
| **B-25** Lista de pendientes | Solo un número | Página con estado, motivo del error, "Reintentar" y "Descartar" (solo con error y previa confirmación) | `Pendientes.tsx`; `colaSinConexion.ts`: `resumirPendientes` |
| **B-25** Falla al guardar | Se mostraba como guardado | Muestra el error y conserva el formulario | `almacenLocal.ts`; `colaSinConexion.ts`: `encolar` |
| **B-25** Hora del registro | Contaba para el día de llegada | Cuenta para el día en que se llenó, en calendario, cierre, PDF y alertas. Se conservan ambas horas. Rechaza fechas futuras y señala relojes mal puestos | `horario.py`; `api.py`, `api_cierre.py`, `pdf_registro.py` |
| **RNF_10** 100 registros | Unos 97 segundos | 40 segundos, con fotos | `colaSinConexion.ts`: `enviarCola`; `pdf_registro.py` |

- Se envían 3 registros a la vez y se descifran a medida que se envían, para no agotar la memoria del celular.
- Las fotos van en binario dentro del PDF. Pasarlas a texto tomaba dos tercios del tiempo de guardar un registro.
- Un servidor que no responde (502 a 504) se trata como falta de señal; el envío se repite cada minuto.
- El indicador del menú ahora abre la lista de pendientes. Su texto se acortó, porque sin señal desbordaba la pantalla del celular.
- Si falla una recarga de datos, no se pierde el formulario que se está llenando.

### Eliminado o reemplazado

- El manejo de IndexedDB dentro de `colaSinConexion.ts`, que ocultaba los errores; lo reemplaza `almacenLocal.ts`.
- El texto "los registros se guardan en el dispositivo" del indicador; ahora está en su descripción.

### Archivos nuevos

| Archivo | Para qué sirve |
|---|---|
| `backend/operacion/horario.py` | Hora de creación y de llegada |
| `backend/operacion/tests_etapa6.py` | Pruebas del servidor |
| `frontend/src/utils/almacenLocal.ts` | Lectura y escritura en el dispositivo |
| `frontend/src/utils/copiaLocal.ts` | Ingreso y datos sin señal |
| `frontend/src/pages/Pendientes.tsx` | Lista de registros sin enviar |
| `frontend/src/test/etapa6.test.tsx` | Pruebas del frontend |

Sin migraciones: se reutiliza el campo `fecha_jornada`.

### Límites

- La copia sirve 7 días desde el último uso con señal. Si se desactiva una cuenta, su copia puede abrirse sin señal hasta que venza, pero no puede enviar nada.
- Sin señal no se pueden llenar otros formatos ni corregir rechazados.
- El tiempo de los 100 registros se midió en el equipo local; en una red móvil será mayor.

---

## Etapa 7 · Publicación, respaldos y rendimiento

### Cambios y mejoras

| Tema | Antes | Ahora | Código principal |
|---|---|---|---|
| **B-27** HTTPS | nginx ocultaba el protocolo y Django redirigía sin fin | nginx conserva el `https` del proxy. Certificado automático con Caddy | `nginx.conf`, `compose.https.yml`, `despliegue/Caddyfile` |
| **B-38** Carga de formatos | Solo con el comando de la demo, que creaba datos ficticios y pisaba cambios | Comando propio, repetible: solo crea los formatos que faltan | `cargar_formatos.py` |
| **B-30** Respaldo | Un respaldo cortado quedaba como válido, y git no excluía los archivos | Se comprueba antes de guardarlo. `respaldos/` y `*.tgz` quedan fuera de git | `respaldo.sh`, `.gitignore` |
| **B-30** Restauración | Si fallaba a medias, la base quedaba incompleta | Pide confirmación, lee el respaldo completo antes de empezar y reemplaza todo en una sola transacción | `restaurar.sh` |
| **B-34** Datos mal escritos | Respondían 500 | Responden 400 con un mensaje, en toda la API | `api_errores.py`; `api.py`: `aplicar_ficha`, `lista` |
| **RNF_05** Carga | Abrir Documentos con 1.500 archivos hacía 3.013 consultas y tomaba 10 s | 10 consultas y 0,7 s | `permisos_empresa.py`: `grupos_de`; `autenticacion.py` |

- Con 50 usuarios, el 95 % de las páginas pasó de 33 a 2,25 segundos.
- Se reutilizan las conexiones a la base, nginx comprime las respuestas y la cantidad de procesos se define con `GUNICORN_WORKERS`.
- Un texto muy largo dentro de una tabla impedía generar el PDF del registro. Ahora la fila continúa en la página siguiente (`pdf_registro.py`: `Table`).
- El aviso de tamaño indica 10 MB, el límite real; antes decía 20 MiB.
- El script de carga recorre las mismas consultas que cada pantalla y ya no contiene una contraseña.

### Eliminado o reemplazado

- La carga de formatos dentro de `cargar_operacion_demo.py`: usa la misma función que `cargar_formatos`.
- La lectura de `.env` en los scripts de respaldo, que podía fallar con claves que tuvieran símbolos. Se usan las variables del contenedor.

### Archivos nuevos

| Archivo | Para qué sirve |
|---|---|
| `compose.https.yml`, `despliegue/Caddyfile` | Publicación con certificado |
| `backend/config/api_errores.py` | Errores 400 por datos mal escritos |
| `backend/operacion/management/commands/cargar_formatos.py` | Formatos sin datos ficticios |
| `backend/operacion/tests_etapa7.py` | Pruebas: prueba cada dato de la API con valores inválidos |
| `docs/pruebas/evidencias/carga_50_usuarios.md` | Resultados de carga y de restauración |

Sin migraciones ni cambios en las pantallas.

### Límites

- Las mediciones son locales y dependen de los núcleos del servidor.
- El certificado se probó con uno local; el de Let's Encrypt requiere el dominio real.

---

## Etapa 8 · Pruebas finales y documentación

### Cambios y mejoras

| Tema | Antes | Ahora | Archivo principal |
|---|---|---|---|
| **RNF_01** Clave de ejemplo | Se podía publicar con la `DJANGO_SECRET_KEY` del repositorio, que permite fabricar sesiones | Con HTTPS activo, la app no arranca y explica qué definir | `backend/config/settings.py` |
| **RNF_05** Procesos | 3 procesos: con cargas de documentos simultáneas, el 95 % de las páginas tomaba 3,67 s | 6 por defecto: 1,05 s | `compose.produccion.yml` |
| **B-40** Punta a punta | Dos recorridos con rutas de otro equipo, la contraseña escrita y una falla sin resolver | Tres recorridos para cualquier equipo y navegador, sin contraseña | `docs/pruebas/e2e/` |

- La falla anterior de "Agrega trabajador a la nómina" venía de repetir la prueba con el mismo RUT. Con datos limpios pasa.
- No cambió ninguna pantalla.

### Eliminado o reemplazado

- El contenido anterior de `CIERRE_EA3.md`, que declaraba cumplidos requerimientos parciales. Sigue en el historial de git.
- Las evidencias del 29-11 y del 21-12 de pruebas, cobertura y recorridos, por las actuales.

### Archivos nuevos

| Archivo | Para qué sirve |
|---|---|
| [MATRIZ_FINAL.md](MATRIZ_FINAL.md) | Estado real de cada requerimiento |
| `docs/pruebas/compatibilidad.md` | Resultado por navegador y lista para dispositivos |
| `docs/pruebas/e2e/comun.mjs`, `e2e_pantallas.mjs`, `README.md` | Ayudas, anchos de pantalla e instrucciones |
| `docs/pruebas/evidencias/busqueda_de_claves.md` | Revisión de claves en todo el historial |
| `docs/para_completar/formatos_por_completar.docx` | Fichas de los 16 formatos para la clienta |
| `docs/para_completar/usabilidad_guion.md` y `usabilidad_tiempos_y_sus.xlsx` | Sesión de usabilidad, con el cálculo del SUS |

### Límites

- WebKit no es Safari en un iPhone; faltan los dispositivos reales.
- Abrir la app cerrada y sin señal se probó solo en Edge.

---

## Publicación de prueba en un VPS

Fecha: 23-12-2026. Ubuntu 24.04 con Dokploy, 2 núcleos y 8 GB de memoria. Solo datos ficticios.

| Tema | Antes | Ahora | Archivo principal |
|---|---|---|---|
| **Traefik** | Solo se podía publicar con Caddy, que choca con el proxy de Dokploy | Se publica detrás de Traefik, sin cambiar la configuración de Dokploy | `compose.traefik.yml` |
| **RNF_01** Cuentas de demostración | Usaban siempre la contraseña escrita en el repositorio, que es público | Con HTTPS, `cargar_demo` exige `SANTIAPP_CLAVE_DEMO` | `cargar_demo.py` |

**Comprobado:** certificado de Let's Encrypt, redirección a HTTPS, rechazo de TLS 1.0 y 1.1, API cerrada sin sesión, consultas de las 8 cuentas según su rol y, en Edge, apertura sin conexión. Backend: 324 de 324 pruebas.

**Sin comprobar en el VPS:** el ingreso con contraseña, llenar y firmar un registro, y la carga con 50 usuarios.

---

## Correcciones de la auditoría final

Fecha: 23-12-2026. Origen: [INFORME_IPSS.md](INFORME_IPSS.md).

| Tema | Antes | Ahora | Archivo principal |
|---|---|---|---|
| **F-01** Identidad de quien firma | Editar una ficha cambiaba el nombre y RUT en los registros ya firmados | El registro guarda los datos del momento de la firma y la huella los cubre | `operacion/models.py`, `pdf_registro.py`, migración `0009` |
| **F-01** Bitácora de la nómina | Solo anotaba el nombre nuevo | Anota cada dato anterior y el nuevo | `api_cierre.py` |
| **F-02** Bitácora | Sin separar por empresa | Filtro y columna de empresa para el super administrador | `Bitacora.tsx` |
| **F-03** Faenas nuevas | No aparecían hasta volver a ingresar | Aparecen al abrir el formulario | `LlenarFormato.tsx` |
| **F-04** Cambio de faena o capacitación | Borraba el formulario y las firmas sin preguntar | Pregunta antes, si hay algo escrito | `LlenarFormato.tsx` |
| **F-07** Firma en celular | Quedaba ensanchada unas 2,6 veces | Conserva las proporciones dibujadas | `FirmaPad.tsx` |

**Comprobado:** backend 330 de 330, frontend 251 de 251, y en Edge 32 de 32 pasos de los recorridos. Sin cambios en los estilos.

---

## Correcciones de la última comprobación

Fecha: 24-12-2026. Origen: [INFORME_ipss2.md](INFORME_ipss2.md).

| Tema | Antes | Ahora | Archivo principal |
|---|---|---|---|
| **G-01** Datos del registro firmado | Renombrar la faena, el mandante, el formato o la empresa cambiaba los registros ya firmados | El registro guarda esos datos como estaban al enviarlo y la huella los cubre | `operacion/models.py`, `pdf_registro.py`, migración `0010` |
| **G-01** Bitácora de faenas | Solo anotaba el nombre nuevo | Anota cada dato anterior y el nuevo | `api_cierre.py` |
| **G-02** Trabajadores del registro | Un supervisor podía incluir a personas de otras faenas de la empresa | El servidor solo acepta a las de sus faenas | `api.py` |
| **G-03** Tareas del mismo formato | Un registro daba por hechas todas las del día | Cada registro cumple una sola tarea, también sin conexión | `api_ea3.py` (`tareas_cumplidas`), `formatos.ts` (`tareasCumplidas`) |
| **G-04** Salir del formulario | Se perdía todo sin aviso | Pregunta antes, también con el botón Atrás y al recargar | `avisoSalida.ts` (nuevo), `LlenarFormato.tsx`, `Layout.tsx` |
| **G-05** Quitar una tarea | Borraba sus días anteriores y subía el avance | Deja de exigirse desde hoy, conserva el historial y pide confirmación | `api_ea3.py`, `Calendario.tsx` |

**Comprobado:** backend 346 de 346, frontend 260 de 260, y en Edge 65 de 65 comprobaciones de los recorridos. Sin cambios en los estilos.

---

## Antes de publicar

1. Enviar los registros pendientes de todos los dispositivos. Las asistencias "Presente" sin firma y los adjuntos antiguos guardados solo con su nombre serán rechazados.
2. Respaldar la base de datos: hay ocho migraciones nuevas (`usuarios/0015` y `0016`, y `operacion/0005` a `0010`).
3. Asignar faenas a los supervisores. Sin ellas no pueden registrar.
4. Revisar que cada trabajador con cuenta tenga una ficha en la nómina con el mismo RUT.
5. Resolver los documentos "Por asignar".
6. Avisar que todas las personas tendrán que iniciar sesión de nuevo una vez.
7. Usar HTTPS: definir `SANTIAPP_DOMINIO` en `.env` y levantar con `compose.https.yml`. Sin él, la app no se puede abrir sin señal y los registros pendientes se guardan sin cifrar en el dispositivo.
8. Si se usa otro proxy con certificado en vez de `compose.https.yml`, definir `DJANGO_HTTPS=true` y `DJANGO_PROXIES=2`.
9. Avisar a la clienta que los porcentajes van a cambiar: ahora se cuentan los documentos que faltan.
10. Programar en el calendario las tareas de cada faena. Un formato diario sin programar aparece como "Cuando corresponda".
11. Revisar el departamento y el alcance de los requisitos existentes: quedan en Administración y por empresa.
12. Indicar el tipo de los documentos escaneados antiguos.
13. Configurar el correo (`SANTIAPP_SMTP_*`) en `.env` y programar el aviso diario, por ejemplo a las 7:00 desde la carpeta del proyecto:
    `0 7 * * * cd /ruta/santiapp && docker compose -f compose.produccion.yml exec -T backend python manage.py avisar_vencimientos`
14. Crear al menos una capacitación por empresa. Sin ella no se puede registrar `SC-PRP-CAP-01`.
15. Si `SC-PRP-CAP-01` se había modificado a mano, la migración no lo toca: hay que marcar en su prueba "Usar la prueba de la capacitación que se elija al llenar".
16. Pedir a cada supervisor y prevencionista que ingrese una vez con señal en su dispositivo: desde entonces podrá trabajar sin conexión.
17. En una instalación real, cargar los formatos con `cargar_formatos`, nunca con `cargar_operacion_demo`.
18. Programar el respaldo diario y guardar una copia fuera del servidor.
19. Ajustar `GUNICORN_WORKERS` a los núcleos del servidor y repetir la prueba de carga.
20. Definir claves propias en `.env`: con HTTPS, la app no arranca con la `DJANGO_SECRET_KEY` de ejemplo.

**Por confirmar con la clienta:**

- La lista de documentos de la base legal común. El catálogo queda listo, pero vacío.
- El prevencionista sin faenas asignadas sigue viendo toda la empresa.
- Al corregir un registro rechazado, las firmas se piden otra vez.
