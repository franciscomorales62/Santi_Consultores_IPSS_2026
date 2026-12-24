# Contrato de API entre frontend y backend · SantiApp

Versión del contrato: **2.8** (22-12-2026) · **implementado y verificado** en el backend de este repositorio

Este documento es el acuerdo entre el frontend (React + TypeScript) y el backend (Django REST Framework).
Si alguna de las dos partes necesita cambiar algo de lo que aquí se describe, se actualiza este archivo **antes** de programar, se sube la versión del contrato y se avisa al equipo.

Fuentes de verdad:
- **Frontend:** tipos en `frontend/src/types/index.ts`, interfaz `ApiService` en `frontend/src/api/types.ts` y adaptador `frontend/src/api/httpApi.ts` (sus pruebas, `httpApi.test.ts`, verifican rutas, métodos y traducción de campos).
- **Backend:** app `usuarios` (autenticación, empresas, usuarios, estructura documental) y app `operacion` (`backend/operacion/api.py`: carpetas, documentos, formatos, registros, servicios y nómina). Sus pruebas: `manage.py test usuarios operacion`.
- **Verificación de punta a punta:** el frontend se ejecutó con `VITE_USE_MOCK=false` contra Django y PostgreSQL y se recorrieron los flujos de la sección 6.

---

## 1. Reglas generales

| Tema | Regla |
|---|---|
| URL base | `/api` (en desarrollo, Vite redirige `/api` a `http://127.0.0.1:8000`). En producción se configura con `VITE_API_URL`. |
| Formato | JSON en UTF-8. Encabezado `Content-Type: application/json`. |
| Nombres de campo | `snake_case`. Autenticación, empresas y usuarios conservan los nombres de Django (`email`, `first_name`, `is_active`, `razon_social`…); el adaptador del frontend los traduce (sección 5.1–5.2). El resto usa los nombres del frontend. |
| Fechas | Fecha sola: `AAAA-MM-DD`. Fecha y hora: ISO 8601 con zona (`2026-11-15T10:00:00Z`). Hora sola: `HH:MM`. |
| Identificadores | Números enteros (`id`). Los códigos de formato son texto con el patrón `SC-(PRP\|RRHH\|OPE\|ADM)-XXX-NN`. |
| Autenticación | JWT (`djangorestframework-simplejwt`). Todas las rutas, salvo login y recuperación de clave, exigen `Authorization: Bearer <access>`. El token de acceso dura 15 minutos; el frontend lo renueva con `POST /api/auth/refresh/` ante un 401. |
| Errores | Código HTTP adecuado y cuerpo de DRF: `{"detail": "mensaje"}` o errores por campo `{"rut": ["mensaje"]}`. El frontend muestra `detail` o el primer mensaje de campo, por eso deben venir en español. |
| Respuesta vacía | `204 No Content` sin cuerpo. |
| Listas | Arreglo JSON simple, sin paginación en esta versión. |
| CORS | No se usa: frontend y API comparten dominio (Vite en desarrollo y nginx en publicación reenvían `/api` a Django). |

### Códigos HTTP que el frontend espera

| Código | Cuándo |
|---|---|
| 200 / 201 | Operación correcta (201 al crear). |
| 204 | Correcta y sin contenido (recuperar clave). |
| 400 | Datos inválidos: RUT, código de formato, campos obligatorios, motivo de rechazo vacío, etc. |
| 401 | Sin token, token vencido o credenciales incorrectas. |
| 403 | El rol no tiene permiso o el recurso es de otra empresa. |
| 404 | El recurso no existe. |

---

## 2. Reglas que el backend DEBE cumplir (no basta con el frontend)

El frontend ya aplica estas reglas para dar una buena experiencia, pero **se pueden saltar desde el navegador**, así que el backend también las tiene que hacer cumplir:

1. **Aislamiento por empresa (RNF_02).** Todo lo que se lista o modifica se filtra por la empresa del usuario del token. Solo `SUPER_ADMIN` ve todas las empresas. El frontend nunca envía el usuario: el backend lo obtiene del token.
2. **Permisos por rol (RF_02).** La matriz de la sección 4 se valida en cada endpoint.
3. **Revalidación de registros.** Al recibir un registro, el backend vuelve a validar los valores contra la **versión del formato** indicada (obligatorios, rangos, mínimo de fotos y de filas, regla "si es No, exigir foto y observación"). Las reglas están en `src/utils/validacion.ts` y deben replicarse en Python.
4. **Versiones inmutables.** Una versión de formato nunca se modifica ni se borra. Guardar cambios crea la versión N+1. Los registros guardan el número de versión con que se llenaron.
5. **La ficha técnica no toca estado ni versiones.** `PATCH /formatos/{id}/` solo actualiza los campos de la ficha (sección 5.4). El estado cambia solo por `/estado/` y las versiones solo por `/versiones/`.
6. **Datos automáticos.** El backend registra su propia fecha y hora de recepción además de las que envía el dispositivo, para auditoría.
7. **Contraseñas y secretos.** Nunca viajan en la URL ni se devuelven en respuestas.

---

## 3. Valores fijos (enumeraciones)

| Campo | Valores |
|---|---|
| `rol` | `SUPER_ADMIN`, `ADMIN_CLIENTE`, `SUPERVISOR`, `PREVENCIONISTA`, `TRABAJADOR`, `REVISOR`. En Django son grupos: Super administrador, Administrador del cliente, Supervisor, Prevencionista, Trabajador, Revisor (migración 0011). |
| `departamento` | `PRP`, `RRHH`, `OPE`, `ADM` (en `usuarios.Departamento`: `PREVENCION`, `RRHH`, `OPERACIONES`, `ADMINISTRACION`; la app `operacion` traduce). |
| `tipo` de campo | `texto`, `texto_largo`, `numero`, `fecha`, `hora`, `lista`, `sna`, `checklist`, `foto`, `firma`, `adjunto`, `trabajador`, `tabla`, `escaneo`, `prueba` |
| `origen` de documento | `CARGA`, `ESCANEO`, `FORMATO` |
| `captura` | `F` (formulario), `E` (escaneo), `Fo` (foto), `Fi` (firma) |
| `frecuencia` | `DIARIA`, `SEMANAL`, `MENSUAL`, `POR_EVENTO`, `POR_TAREA`, `POR_INGRESO`, `POR_SERVICIO`, `SEGUN_PROGRAMA` |
| `estado` de formato | `SIN_CONFIGURAR`, `BORRADOR`, `PUBLICADO`, `PAUSADO`, `RETIRADO` |
| `estado` de registro | `ENVIADO`, `APROBADO`, `RECHAZADO` |
| Respuesta Sí/No/N.A. | `SI`, `NO`, `NA` |

---

## 4. Permisos por rol

| Acción | SUPER_ADMIN | ADMIN_CLIENTE | SUPERVISOR | PREVENCIONISTA | TRABAJADOR | REVISOR |
|---|:-:|:-:|:-:|:-:|:-:|:-:|
| Ver y crear clientes | ✔ | solo la propia (vía `/auth/yo/`) | | | | |
| Ver usuarios | todos | su empresa | | | | |
| Crear, versionar y publicar formatos | ✔ | ✔ | | | | |
| Llenar formatos publicados | | | ✔ | ✔ | solo su negativa | |
| Crear y editar faenas | ✔ | ✔ | | ✔ | | |
| Administrar la nómina | ✔ | ✔ | | | | |
| Crear capacitaciones | ✔ | ✔ | | ✔ | | |
| Aprobar o rechazar registros | ✔ | ✔ | | ✔ | | |
| Ver documentos | todos | su empresa | su empresa | su empresa | solo los suyos | su empresa |
| Subir documentos escaneados | ✔ | ✔ | ✔ | ✔ | | |
| Dejar observaciones en documentos | ✔ | ✔ | | ✔ | | ✔ |
| Ver dashboard | ✔ | ✔ | ✔ | ✔ | | ✔ |

---

## 5. Endpoints

### 5.1 Autenticación (app `usuarios`)

**`POST /api/auth/login/`**

```json
// Solicitud: solo correo y contraseña.
{ "email": "supervisor@montajes-demo.test", "password": "********" }
// 200 si la contraseña calza con una sola cuenta de esa persona
{ "access": "eyJ...", "refresh": "eyJ..." }
// 409 si la persona tiene cuenta en varias empresas con esa contraseña: el frontend muestra la lista
{ "detail": "Elige la empresa a la que quieres ingresar.", "codigo": "elegir_empresa",
  "empresas": [ { "seleccion": "76111222-8", "empresa": "Montajes Atacama Demo SpA", "rut": "76111222-8" },
                { "seleccion": "77333444-7", "empresa": "Servicios Industriales Norte Demo Ltda.", "rut": "77333444-7" } ] }
// Luego se repite el login con "rut_empresa": "<seleccion>" ("SANTI" para la cuenta interna de Santi Consultores).
// 401 { "detail": "Credenciales no válidas." }  ← mismo mensaje para cualquier dato erróneo o cuenta inactiva
// 401 { "detail": "Cuenta bloqueada temporalmente." }  ← tras 5 intentos fallidos, durante 15 minutos
```

**`GET /api/auth/yo/`** → el usuario con la forma del frontend, más su empresa:

```json
{ "id": 5, "nombre": "Sergio Supervisor", "correo": "supervisor@montajes-demo.test", "rol": "SUPERVISOR",
  "empresa_id": 1, "rut": "18444555-7", "activo": true, "debe_cambiar_clave": false,
  "empresa": { "id": 1, "razon_social": "Montajes Atacama Demo SpA", "rut": "76111222-8", "contacto": "...",
               "telefono": "", "activa": true, "fecha_creacion": "..." } }
```

**`POST /api/auth/refresh/`** `{ "refresh" }` → `{ "access", "refresh" }`. Cada refresh sirve una sola vez; responde `401` si ya se usó, si se cerró la sesión o si cambió la contraseña.

**`POST /api/auth/salir/`** `{ "refresh" }` → `204`. Cierra la sesión en el servidor.

Tras 5 claves erróneas se bloquean por 15 minutos todas las cuentas de la persona (`401`, `codigo: "cuenta_bloqueada"`). Demasiados fallos desde una misma dirección responden `429`.
**`POST /api/auth/cambiar-empresa/`** `{ "seleccion" }` → `{ "access", "refresh" }` de la cuenta de esa empresa, sin pedir la contraseña. Solo se permite hacia las cuentas que se verificaron con la contraseña al iniciar sesión (viajan en el token, claim `cuentas`); si no, `401`.
`/api/auth/yo/` incluye `empresas_disponibles: [{ "seleccion", "empresa", "rut", "actual" }]` para el selector "Cambiar empresa" del menú, y `clave_local`, con la que el navegador cifra los registros pendientes de envío.

**Una persona, una contraseña.** Internamente cada empresa tiene su cuenta (aislamiento RNF_02), pero al cambiar la contraseña se actualizan todas las cuentas de esa persona (mismo correo) que tenían la misma clave.
**`GET /api/auth/sesion/`** → secciones visibles por rol (usado por la versión anterior del frontend).

**Clave inicial.** Un usuario creado sin contraseña queda con la clave `1234` y `debe_cambiar_clave: true`. El frontend lo envía a la pantalla "Elige tu contraseña" antes de cualquier otra.
**`POST /api/auth/cambiar-clave/`** `{ "clave_actual", "clave_nueva" }` → `{ "access", "refresh" }`. Cierra las demás sesiones de la cuenta; la actual sigue con los tokens nuevos. Mientras la clave inicial esté pendiente, el resto de la API responde `403` con `codigo: "cambiar_clave"`. La nueva debe cumplir RNF_04 (8 caracteres, letras y números, no común) y ser distinta de `1234`.

**Recuperación:** `POST /api/auth/recuperar/` `{ "email" }` → responde igual exista o no la cuenta; `verificar-restablecimiento/` y `restablecer/` completan el flujo por correo.

### 5.2 Clientes, usuarios, servicios y nómina

**Empresas** (solo `SUPER_ADMIN`; un cliente obtiene la suya en `/auth/yo/`):
`GET /api/empresas/`, `POST /api/empresas/` (201), `PATCH /api/empresas/{id}/`.
Cuerpo: `{ "razon_social", "rut", "contacto", "telefono", "activa" }`. El RUT se valida (módulo 11), es único y se guarda sin puntos (`76111222-8`). El frontend traduce `razon_social→nombre`, `contacto→correo`, `activa→activo`.

**Usuarios** (`SUPER_ADMIN`: todos; `ADMIN_CLIENTE`: su empresa):
- `GET /api/usuarios/` → `[{ "id", "username", "first_name", "last_name", "email", "is_active", "roles": ["Supervisor"], "capacidades", "vinculo_empresa": { "empresa_id", "rut", ... } }]`
- `POST /api/usuarios/` `{ "username", "first_name", "last_name", "email", "rol": "Supervisor", "empresa_id", "rut" }` (201). Sin `password` → clave inicial `1234`.
- `PATCH /api/usuarios/{id}/` mismos campos + `is_active` (desactivar = `false`; no se borra).
- Reglas: RUT de la persona válido; RUT y correo únicos dentro de la empresa; el `ADMIN_CLIENTE` solo asigna Supervisor, Prevencionista, Trabajador y Revisor (no escala privilegios); nadie se desactiva a sí mismo.

**`GET /api/servicios/`** → `[{ "id", "empresa_id", "nombre", "mandante", "fecha_inicio", "fecha_termino" }]` (de su empresa). Crean (`POST`) y editan (`PATCH /api/servicios/{id}/`) los administradores y el prevencionista, este último solo en las faenas a su alcance.

**Alcance por faena (RF_02 CA4).** El supervisor recibe solo datos de sus faenas asignadas; sin asignación, ninguno. El prevencionista se limita a las suyas si tiene alguna asignada; si no, ve toda la empresa. Rige para faenas, nómina, documentos, registros, tareas programadas, calendario, cierres, cumplimiento y alertas. Cargar o enviar a una faena no asignada responde `403`; un elemento de otra faena, `404`. Los documentos generales de la empresa, sin faena ni trabajador, los ven todos.

**`GET /api/trabajadores/?servicio={id}`** → `[{ "id", "empresa_id", "servicio_id", "nombre", "rut", "cargo", "activo", "fecha_baja" }]`. `PATCH /api/trabajadores/{id}/` edita la ficha; con `{ "activo": false }` da de baja y con `true` reincorpora. Solo administradores. De baja se conserva el historial, no se exigen sus documentos y un registro con fecha posterior a la baja responde `400`.

### 5.3 Carpetas y documentos

**`GET /api/carpetas/?empresa={id}`** → `[{ "id": 1, "departamento": "PRP", "nombre": "Charlas y difusión", "orden": 1, "empresa_id": null }]`
Devuelve las carpetas de esa empresa: las de la estructura base (`empresa_id: null`) y las propias. **Sin `?empresa`** devuelve la estructura base de la pauta (17 carpetas), que usa el constructor de formatos como `carpeta_id`.

**`POST /api/carpetas/`** `{ "empresa_id", "departamento", "nombre" }` (201) · **`PATCH /api/carpetas/{id}/`** `{ "nombre", "empresa_id" }` · **`DELETE /api/carpetas/{id}/?empresa={id}`** (204) · RF_05
Reglas: nombre único por departamento y empresa; renombrar actualiza la carpeta de sus documentos; solo se elimina vacía (`409` si tiene documentos). Las carpetas base solo las modifica `SUPER_ADMIN`; las propias, también el `ADMIN_CLIENTE` de esa empresa.

**`GET /api/documentos/?empresa={id}&servicio={id}&trabajador={id}`** · **`GET /api/documentos/{id}/descargar/`** (archivo privado, exige token; `archivos` del documento trae esta ruta)

```json
[{ "id": 2, "empresa_id": 1, "nombre": "Examen preocupacional", "departamento": "PRP",
   "carpeta": "Capacitación", "trabajador": "Pedro Rojas",
   "trabajadores": [{ "id": 1, "nombre": "Pedro Rojas" }], "servicio_id": 1, "servicio": "Montaje Galpón 3", "por_asignar": false,
   "fecha_carga": "2026-04-29", "fecha_vencimiento": "2026-11-30", "obligatorio": true }]
```

`fecha_carga = null` significa documento faltante. Campos opcionales: `origen`, `tipo`, `nombre_original`, `tamano_bytes`, `archivos` (arreglo) y `observaciones` (ver abajo).

**`POST /api/documentos/carga-masiva/`** · RF_06 · `multipart/form-data` (campos `empresa_id`, `carpeta_id`, `tipo`, `fecha_vencimiento`, `servicio_id` opcional, `trabajadores_ids` repetido por cada trabajador y uno o más `archivos`). También acepta el JSON de abajo con archivos en base64.

```json
// Solicitud
{ "empresa_id": 1, "carpeta_id": 3, "tipo": "Certificado", "fecha_vencimiento": null,
  "archivos": [{ "nombre": "f30.pdf", "tipo_mime": "application/pdf", "tamano": 48213, "contenido": "data:application/pdf;base64,..." }] }
// 200
{ "recibidos": 3, "guardados": [/* Documento */], "rechazados": [{ "archivo": "foto.pdf", "motivo": "El contenido no corresponde a un archivo .pdf" }] }
```

Límites: **50 archivos por carga** y **10 MB por archivo**; tipos PDF, JPG, PNG, DOCX y XLSX, validados por extensión **y por firma de contenido** (magic bytes). Los válidos se guardan aunque otros se rechacen. `400` si no llega ningún archivo, son más de 50 o ninguno es válido; `403` rol sin permiso o empresa ajena.

**`POST /api/documentos/`** · subir un documento en papel escaneado (captura E):

```json
{ "empresa_id": 1, "nombre": "Anexo de contrato", "departamento": "RRHH", "carpeta": "Carpeta de ingreso",
  "servicio_id": 1, "trabajadores_ids": [3, 4], "fecha_vencimiento": "2027-06-30", "obligatorio": true,
  "archivos": ["data:application/pdf;base64,...", "anexo.pdf"] }
```

Respuesta `201`: el `Documento` con `origen: "ESCANEO"` y `fecha_carga` de hoy. Errores: `400` sin nombre, sin carpeta o sin archivos; `403` si el rol no puede subir o la empresa no es la suya.

**`PATCH /api/documentos/{id}/`** `{ "servicio_id", "trabajadores_ids" }` → `Documento` · solo administradores. Asigna un documento que quedó `por_asignar`: nombra a alguien, pero no se sabe con certeza a qué ficha corresponde. Con `trabajadores_ids: []` pasa a ser de la empresa.

El `TRABAJADOR` recibe solo los documentos enlazados a su ficha de la nómina, reconocida por su RUT, y ve únicamente su nombre. Los registros quedan enlazados a todos los trabajadores que participaron; su PDF reúne datos de toda la cuadrilla y no se entrega al trabajador (`403`).

**`POST /api/documentos/{id}/observaciones/`** · el revisor deja un comentario condicionante (pedido por la clienta el 23-11-2026):

```json
// Solicitud
{ "texto": "Falta firma del trabajador en la hoja 2", "actualizar_hasta": "2026-12-15" }
// 201 → el Documento con su arreglo "observaciones":
{ "id": 1, "autor": "Revisor Mandante", "rol": "REVISOR", "texto": "...",
  "fecha": "2026-11-29T14:00:00Z", "actualizar_hasta": "2026-12-15" }
```

`actualizar_hasta` es opcional. Errores: `400` texto vacío, `403` rol sin permiso, `404` documento inexistente o de otra empresa. El frontend calcula el estado (vigente, por vencer a 30 días, vencido, faltante). Si el usuario es `TRABAJADOR`, solo se devuelven sus documentos.

### 5.4 Formatos (constructor)

Objeto `Formato`:

```json
{
  "id": 1, "codigo": "SC-PRP-CHA-01", "codigo_ref": "REG. CHARLA", "nombre": "Charla diaria de 5 minutos",
  "departamento": "PRP", "carpeta_id": 1, "ola": 1, "captura": ["F", "Fi", "Fo"],
  "frecuencia": "DIARIA", "hora_limite": "09:00",
  "llena": "Supervisor", "firma": "1° cada asistente · 2° supervisor",
  "valida": "Prevencionista", "evidencia": "1 foto grupal",
  "estado": "PUBLICADO",
  "versiones": [
    { "version": 1, "fecha": "2026-11-10T09:00:00Z", "autor": "Santi Consultores", "campos": [ /* Campo[] */ ] }
  ]
}
```

Objeto `Campo` (la configuración de cada versión se guarda tal cual, por ejemplo en un `JSONField` de PostgreSQL, así un formato nuevo no necesita migraciones):

```json
{
  "id": "verificacion", "etiqueta": "Verificación del equipo", "tipo": "sna", "obligatorio": true,
  "ayuda": "Ítem ★ en NO: el equipo queda fuera de servicio.",
  "items": ["Guarda de protección instalada", "Cable sin cortes"],
  "criticos": ["Guarda de protección instalada"],
  "no_exige_evidencia": true
}
```

| Propiedad | Aplica a | Significado |
|---|---|---|
| `opciones` | `lista`, `checklist` | Opciones a elegir |
| `items`, `criticos`, `no_exige_evidencia` | `sna` | Preguntas, preguntas críticas y regla de evidencia si alguna es No |
| `min`, `max` | `numero` | Rango permitido |
| `min_fotos` | `foto`, `escaneo` | Mínimo de fotos o de documentos escaneados |
| `preguntas`, `puntaje_minimo`, `de_capacitacion` | `prueba` | Preguntas `{ texto, opciones, correcta }` y puntaje para aprobar. Con `de_capacitacion: true` se toman de la capacitación elegida al llenar. `correcta` solo la recibe `SUPER_ADMIN` |
| `columnas`, `min_filas`, `precargar_nomina` | `tabla` | Columnas (sin tablas anidadas), mínimo de filas y si se carga la nómina |

| Método y ruta | Cuerpo | Respuesta | Errores |
|---|---|---|---|
| `GET /api/formatos/` | — | `Formato[]` con todas sus versiones | — |
| `POST /api/formatos/` | ficha técnica* | `Formato` en `SIN_CONFIGURAR` (201) | 400 código inválido o repetido |
| `PATCH /api/formatos/{id}/` | ficha técnica* | `Formato` | 400, 404 |
| `POST /api/formatos/{id}/versiones/` | `{ "campos": Campo[], "autor": "Admin Santi" }` | `Formato` con la versión N+1. Si estaba `SIN_CONFIGURAR`, pasa a `BORRADOR`; si estaba publicado, **sigue publicado** | 400 configuración inválida |
| `POST /api/formatos/{id}/estado/` | `{ "estado": "PUBLICADO" }` | `Formato` | 400 si se publica sin versiones |

\* Ficha técnica: `codigo`, `codigo_ref` (opcional: código interno del formato original, por ejemplo `CL-HER-05`), `nombre`, `departamento`, `carpeta_id`, `ola`, `captura`, `frecuencia`, `hora_limite`, `llena`, `firma`, `valida`, `evidencia`. Cualquier otro campo que llegue (por ejemplo `estado` o `versiones`) se **ignora**.

Validaciones de una versión (iguales a `src/utils/constructor.ts`): al menos un campo; cada campo con etiqueta; `id` de campo únicos; `lista` y `checklist` con opciones; `sna` con al menos un ítem; `tabla` con columnas; `min` ≤ `max`.

### 5.5 Registros (formatos llenados)

**`POST /api/registros/`**

```json
{
  "formato_id": 6, "codigo": "SC-OPE-RDA-01", "version": 1,
  "empresa_id": 1, "servicio_id": 1, "usuario_id": 3,
  "valores": {
    "actividades": "Montaje de pilares eje A",
    "avance": 40,
    "incidentes": "No",
    "fotos": ["data:image/jpeg;base64,..."],
    "firma_supervisor": "data:image/png;base64,...",
    "verificacion": { "Guarda de protección instalada": "NO" },
    "verificacion__obs": "Guarda suelta, se retira el equipo",
    "verificacion__fotos": ["data:image/jpeg;base64,..."]
  },
  "automaticos": {
    "fecha": "2026-11-15", "hora": "08:12", "usuario": "Supervisor Andinos",
    "dispositivo": "Móvil · es-CL", "version_formato": 1, "gps": "-33.45694, -70.64827"
  }
}
```

Forma de `valores` por tipo de campo:

| Tipo | Valor |
|---|---|
| `texto`, `texto_largo`, `fecha`, `hora`, `lista` | texto (`""` si está vacío) |
| `numero` | número o `null` |
| `trabajador` | id del trabajador como texto (`"5"`) |
| `checklist` | arreglo de opciones marcadas |
| `sna` | objeto `{ "ítem": "SI" \| "NO" \| "NA" }`; si hay `NO` y la regla está activa, además `<id>__obs` (texto) y `<id>__fotos` (arreglo) |
| `foto` | arreglo de imágenes JPG, PNG o WEBP en base64 (`data:image/...`). El navegador las reduce a 1600 px antes de enviarlas |
| `adjunto` | arreglo de archivos con su nombre: `data:<tipo>;name=<nombre codificado>;base64,...`. PDF, JPG, PNG, DOCX o XLSX; 10 MB en total |
| `escaneo` | arreglo: un PDF por escaneo (`data:application/pdf;base64,...`, generado en el navegador con todas las páginas) y/o los PDF ya escaneados, con su contenido |
| `firma` | imagen PNG en base64 o `null`. Máximo 1200 × 600 px y 200 KB; mínimo 30 píxeles de trazo |
| `tabla` | arreglo de filas `{ "<id columna>": valor }`. Un trabajador no se repite. Si la tabla tiene una lista con la opción "Presente", quien está "Presente" firma y un "Ausente" no |

Respuesta `201`: el `Registro` con `id` y `estado: "ENVIADO"`. El backend además crea el documento en la carpeta del formato.
Errores: `400` si el formato no está publicado, si la versión no existe o si faltan datos o no son válidos: `{"detail": "El registro tiene campos incompletos", "errores": {"<id campo>": "mensaje", "<tabla>.<fila>.<columna>": "mensaje"}}`. Las listas, los ítems y las respuestas Sí/No/N.A. deben ser los del formato.

**Hora de creación y de llegada (RF_16 CA3).** El cliente envía `automaticos.momento` (instante en que se llenó, ISO 8601 con zona) y `enviado` (hora del dispositivo al enviar, en el nivel superior del cuerpo). El servidor mide cuánto esperó el registro en el dispositivo y con eso calcula la hora real, aunque el reloj esté mal puesto.

- `automaticos.creado`, `fecha` y `hora` quedan con la hora de creación; `automaticos.fecha_servidor` y `creado`, con la de llegada.
- `fecha_jornada` lleva el día de creación cuando no es el de llegada. Ese día se usa en el calendario, el cierre, los PDF y las alertas.
- `automaticos.revisar_hora` es `true` si el reloj difería más de 10 minutos o el registro tardó más de 7 días; `hora_dispositivo` conserva lo que marcaba.
- Una fecha más de 10 minutos en el futuro responde `400`. Con más de un año de atraso se usa la hora de llegada.
- Si no llegan estos datos (versiones anteriores), se usan `automaticos.fecha` y `hora`.

**Trabajadores permitidos (RF_02 CA4).** Quien trabaja con faenas asignadas solo puede incluir a trabajadores de esas faenas (`400`). En una corrección se aceptan también los del original.

**Corregir un rechazado.** Se envía un registro nuevo con `"corrige": <id del rechazado>`. Puede hacerlo su autor o un administrador, con el mismo formato; la faena es la del original. El original se conserva y su documento deja de ser obligatorio. La corrección cuenta para el día del original (`fecha_jornada`). `409` si no está rechazado o ya fue corregido. Un registro rechazado no da la tarea por hecha en el calendario, el cierre ni el cumplimiento.

El PDF del registro queda archivado en la carpeta y se actualiza al aprobar o rechazar.

> En una versión siguiente del contrato, las fotos y firmas deberían subirse como archivos (`multipart/form-data` o almacenamiento S3) y el registro guardar solo la URL. Mientras tanto se aceptan en base64.

**`GET /api/registros/`** → registros según el alcance del usuario, **sin `valores`** (respuestas, firmas ni fotos), con `formato` (nombre), `motivo`, `validado_por`, `corrige` y `correccion`. El trabajador recibe los registros en que participa.

- `?desde=AAAA-MM-DD`: solo los del día indicado en adelante.
- `?pagina=1&tamano=20` (máximo 100) → `{ "total", "pagina", "paginas", "resultados": [...] }`.

**`GET /api/registros/{id}/`** → el registro completo, con `valores`, `campos`, `nomina` e `integro`. `codigo`, `formato` y `servicio` son los del momento del envío, aunque después se renombren. El trabajador recibe, en las tablas, solo su fila.

**`GET /api/registros/{id}/verificar/`** → `{ "id", "hash_guardado", "hash_actual", "integro" }`. La huella cubre respuestas, datos automáticos, resultado, autor, empresa, faena, formato, versión, fecha, la identidad de quienes firman y los nombres de la empresa, la faena, el mandante y el formato al enviarlo; otra cubre la aprobación o el rechazo. `integro` es `null` en los registros anteriores a la huella.

**`POST /api/registros/{id}/validacion/`** → `{ "estado": "APROBADO" | "RECHAZADO", "motivo": "texto" }` → `Registro`.
`400 { "detail": "Indica el motivo del rechazo" }` si se rechaza sin motivo. Solo roles validadores (sección 4).

---

### 5.6 Requisitos, cumplimiento y alertas

Un solo cálculo (`backend/operacion/cumplimiento.py`) alimenta el panel, los requisitos, las alertas y el aviso por correo. Se exige cada requisito obligatorio (uno por empresa o uno por trabajador) más los documentos obligatorios que no correspondan a un requisito. `EstadoRequerido`: `VIGENTE`, `POR_VENCER`, `POR_APROBAR`, `VENCIDO`, `RECHAZADO`, `FALTA`. Cumplen los dos primeros. El porcentaje se redondea hacia abajo.

| Método y ruta | Descripción |
|---|---|
| `GET /api/requisitos/?empresa=&estado=` | Una fila por requisito y empresa, con `base_legal`, `departamento`, `alcance` (`EMPRESA` o `TRABAJADOR`), `obligatorio`, `vigencia_dias`, `dias_aviso`, `estado`, `fecha_vencimiento`, `documento_id` y `trabajadores` (`{ total, al_dia }` o `null`). `NO_APLICA`: se exige por trabajador y no hay ninguno. El trabajador recibe `403` |
| `POST /api/requisitos/` | Crea. `base_legal: true` rige en todas las empresas y solo lo define `SUPER_ADMIN`. Repetir un tipo activo da `400`; si estaba quitado, se reactiva con los datos nuevos |
| `PATCH` y `DELETE /api/requisitos/{id}/` | Edita (parcial) o quita. La base legal, solo `SUPER_ADMIN` |
| `GET /api/requisitos/{id}/historial/?empresa=` | Últimos 200 cambios: `fecha`, `trabajador`, `documento`, `anterior`, `nuevo`, `responsable` (persona o "Proceso automático") |
| `GET /api/requisitos/trabajadores/` | Documentos exigidos a cada trabajador según la base legal y el mandante de su faena: `total`, `al_dia`, `documentos`. El trabajador recibe solo los suyos |
| `GET /api/cumplimiento/?nivel=panel` | `{ empresas, departamentos, carpetas, faenas, pendientes, total_pendientes }`. Los niveles `empresa`, `departamento`, `carpeta` y `faena` entregan una sola lista. Hasta 1000 pendientes, los más urgentes primero |
| `GET /api/alertas/` | Los documentos reemplazados por uno vigente ya no generan alerta |

- Filas documentales: `requeridos`, `vigentes` (incluye los por vencer), `por_vencer`, `vencidos`, `faltantes` (incluye por aprobar y rechazados), `porcentaje`, `semaforo`. `carpeta: null` reúne lo que aún no tiene documento.
- En las faenas, `requeridos` y `vigentes` son tareas programadas; el cumplimiento documental va en `documentos`.
- `Documento` incluye `estado`. `POST /api/documentos/` y `PATCH /api/documentos/{id}/` aceptan `tipo`.
- Calendario: una tarea de hoy pasa a `ATRASADA` al cumplirse su hora.

### 5.7 Capacitaciones, negativas, tareas y cierre diario

| Método y ruta | Descripción |
|---|---|
| `GET /api/capacitaciones/` | `[{ id, empresa_id, tema, contenido, preguntas, puntaje_minimo, activa, autor, creado }]`, sin `correcta`. El trabajador recibe `403` |
| `POST /api/capacitaciones/` | `{ empresa_id, tema, contenido, preguntas, puntaje_minimo }`. Administradores y prevencionista |
| `GET` y `PATCH /api/capacitaciones/{id}/` | Con las respuestas, solo para quien puede crearlas. `PATCH` acepta `{ activa }`: el contenido no se modifica, se crea otra |
| `GET /api/reinducciones/` | Última prueba reprobada por persona y tema: `{ empresa_id, trabajador_id, trabajador, servicio_id, tema, puntaje, registro_id, fecha, capacitacion_id }`. `capacitacion_id: null` si no hay una activa con ese tema |
| `POST /api/registros/{id}/resolucion/` | `{ decision, evaluacion, medidas, firma }`. `decision`: `DETENIDA`, `MODIFICADA` o `REANUDADA`; `medidas` es opcional solo en la primera. Administradores y prevencionista. Deja el registro `APROBADO`; `409` si ya estaba resuelta |
| `GET /api/cierres/{id}/pdf/` | PDF del cierre, con los registros del día y los pendientes. Todos menos el trabajador |

- **Registro de capacitación (`SC-PRP-CAP-01`).** `POST /api/registros/` exige `capacitacion_id`. `resultado` trae una entrada por asistente, `<tabla>.<fila>.<columna>`, con `trabajador_id`.
- **Negativa (`SC-PRP-NEG-01`).** También la registra el trabajador, solo con su propia ficha. `POST .../validacion/` responde `400`: una negativa se resuelve, no se aprueba ni se rechaza.
- El registro incluye `capacitacion_id`, `tema` y `decision`; su detalle, además, `resolucion`.
- Alertas: tipo nuevo `REINDUCCION`.
- Tareas y calendario: `cargos`, `procedimiento`, `documentos` (tipos exigidos) y `documentos_faltantes`.
- **Varias tareas del mismo formato en un día.** Cada registro cumple una sola. `POST /api/registros/` acepta `tarea_id` (opcional), la tarea desde la que se llenó; sin él, cumple la primera que falte según su hora. Una corrección cumple la tarea del original.
- `DELETE /api/tareas-programadas/{id}/`: la tarea deja de exigirse desde hoy. Sus días anteriores se conservan en el calendario y el avance. Si todavía no tenía días anteriores, se elimina.
- `GET /api/cierres/` incluye `programadas`. Cerrar como `COMPLETO` un día sin tareas programadas responde `400`.
- El panel incluye `justificados`: pendientes de cierres con observaciones de los últimos 30 días que siguen sin completarse.
- `alerta_termino` aparece a 3 días del término solo si queda algo pendiente en la faena.

---

## 6. Cómo verificar que se cumple

1. **Frontend:** `cd frontend && npm test` · `src/api/httpApi.test.ts` comprueba rutas, métodos, traducción de campos, renovación de token y errores.
2. **Backend:** `cd backend && python manage.py test usuarios operacion` · `operacion/tests.py` prueba cada endpoint de las secciones 5.2 a 5.5 con las formas de este documento.
3. **De punta a punta (29-11-2026):** frontend con `VITE_USE_MOCK=false` contra Django + PostgreSQL, recorrido en Chrome automatizado (Playwright). Resultado: 18 de 18 flujos correctos (ver `docs/pruebas/evidencias/integracion_frontend_backend.txt`).

## 7. Historial del contrato

| Versión | Fecha | Cambio |
|---|---|---|
| 1.0 | 15-11-2026 | Primera versión: autenticación, clientes, nómina, carpetas, documentos, formatos con versiones y registros con validación. |
| 1.1 | 29-11-2026 | Reunión con la clienta: subida de documentos escaneados, observaciones con fecha "actualizar hasta", campo `escaneo` y `codigo_ref` en formatos. |
| 1.2 | 29-11-2026 | RF_01 login con RUT de empresa y bloqueo 5/15 min; RF_04 crear/editar/desactivar usuarios; RF_05 carpetas por empresa (crear, renombrar, eliminar vacía) y filtros; RF_06 carga masiva con validación por archivo. |
| 2.8 | 22-12-2026 | Un dato mal escrito (texto donde va un número, texto demasiado largo, cuerpo que no es un objeto JSON) responde `400` con `detail`, nunca `500`. `PATCH /formatos/<id>/` valida el departamento y los largos. El tope por archivo se informa como 10 MB. |
| 2.7 | 22-12-2026 | Registros: `automaticos.momento` y `enviado`; `creado`, `revisar_hora` y `hora_dispositivo` en `automaticos`; `fecha_jornada` también para lo llenado sin conexión otro día; `400` ante fechas futuras. |
| 2.6 | 22-12-2026 | Sección 5.7: capacitaciones con prueba y reinducciones; negativa registrada por el trabajador y resuelta por el prevencionista; PDF del cierre, `programadas` y `justificados`; cargos, procedimiento y documentos por tarea; el prevencionista gestiona faenas; edición y baja de trabajadores; `correcta` ya no se envía en los formatos, salvo a `SUPER_ADMIN`. |
| 2.5 | 22-12-2026 | Sección 5.6: un solo cálculo de cumplimiento, `nivel=panel` y `nivel=carpeta`; requisitos con base legal, alcance, vigencia, edición, reactivación, historial y lista por trabajador; `estado` y `tipo` en documentos; tareas de hoy atrasadas según su hora. |
| 2.4 | 22-12-2026 | Registros: listas sin `valores`, con `desde` y `pagina`; `corrige`, `correccion`, `fecha_jornada` y `validado_por`; `errores` por campo; reglas de firma, fotos, listas y adjuntos; adjuntos con contenido; `integro` puede ser `null`. Documentos: un archivo por escaneo; `409` al descargar un archivo que no coincide con su huella. |
| 2.3 | 22-12-2026 | Documentos con `servicio_id`, `trabajadores` y `por_asignar`; filtros `servicio` y `trabajador`; `PATCH /api/documentos/{id}/`; alcance por faena en toda la API; registros del trabajador limitados a su parte; las rutas `/api/empresas/{id}/departamentos/…` aplican las mismas reglas y auditoría. |
| 2.2 | 22-12-2026 | `cambiar-clave` devuelve tokens nuevos en vez de `204`; clave inicial exigida en toda la API; `clave_local` en `/auth/yo/`; `POST /api/registros/` responde `409` si `usuario_id` es de otra cuenta; bloqueo por persona y límite de fallos por dirección. |
| 2.1 | 29-11-2026 | Ingreso solo con correo y contraseña; si la persona está en varias empresas, `409` con la lista para elegir. `POST /api/auth/cambiar-empresa/` y `empresas_disponibles` en `/auth/yo/`. El RUT de empresa ya no se escribe al iniciar sesión. |
| 2.0 | 29-11-2026 | Contrato implementado en el backend (repositorio SantiApp-final) y verificado de punta a punta. Autenticación JWT con `/auth/yo/`, renovación y clave inicial `1234` con cambio obligatorio; nombres de campos de Django en empresas y usuarios (traducidos por el adaptador); roles de la pauta; app `operacion` con carpetas, documentos, formatos, registros, servicios y nómina; carga masiva en multipart. |
