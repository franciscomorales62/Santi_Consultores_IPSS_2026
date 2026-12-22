# SantiApp · Informe de brechas 2

| | |
|---|---|
| **Fecha** | 22-12-2026 |
| **Versión auditada** | rama `main`, commit `ad5f58c` |
| **Referencias** | Informe EA1 (requerimientos RF_01–RF_16 y RNF_01–RNF_10), informe EA2 (avance) y `docs/CIERRE_EA3.md` |
| **Alcance** | Backend Django, frontend React, despliegue y evidencias de prueba. No se modificó código. |

## Resumen

El proyecto **funciona, pero todavía no está terminado** según los criterios de aceptación de la EA1.

| | Cumplido | Parcial | Faltante |
|---|:-:|:-:|:-:|
| Funcionales (16) | 4 | 12 | 0 |
| No funcionales (10) | 2 | 7 | 1 |

- **La firma dibujada en canvas cumple.** Se dibuja, se valida, se guarda ligada al registro y se ve en el detalle y en el PDF. El lienzo vacío se rechaza en la interfaz y en el servidor.
- **Las suites automáticas pasan completas**, pero no cubren los fallos más graves de este informe.
- **Lo más urgente es de seguridad y de confianza en los datos:**
  - una persona con cuentas en dos empresas elude el bloqueo por intentos (B-01);
  - "Cerrar sesión" puede dejar viva la sesión (B-02);
  - un trabajador ve documentos de un homónimo (B-03);
  - el panel de cumplimiento muestra 100 % y 0 % para la misma empresa, en la misma pantalla (B-07).
- `docs/CIERRE_EA3.md` declara "Cumplido" requerimientos que aquí quedan en Parcial: RF_12, RF_13, RF_14 y RF_15, además de RF_09 y RF_16 en "versión mínima". También declara 15/15 verificaciones de punta a punta, pero la evidencia guardada tiene 14 correctas y 1 fallida (B-40).

### Cambio de alcance aplicado a la firma (RF_10)

El requerimiento original de firma electrónica se reemplazó por la **firma manuscrita dibujada en `<canvas>`**. Por eso:

- se evaluó el dibujo, la captura del trazo, el guardado y la asociación al registro;
- la falta de firma electrónica o certificada **no se cuenta como brecha**;
- tampoco se cuentan los criterios que dependían de ella: solicitud a distancia, orden de firmantes, proveedor externo y la bandeja "Por firmar" que `CIERRE_EA3.md` deja pendiente.

### Qué se ejecutó

Todo se hizo sobre una copia temporal del commit, con una base PostgreSQL propia y datos ficticios.

| Verificación | Resultado |
|---|---|
| Pruebas del backend | **216 de 216 correctas** (164 de `usuarios`, 52 de `operacion`). Cobertura medida solo en `operacion`: 94 % |
| Pruebas del frontend | **191 de 191 correctas** |
| Compilación y lint del frontend | Compila. Lint sin errores, 7 advertencias |
| Migraciones | Sin cambios pendientes |
| Sondas propias del backend y del frontend | Confirman los hallazgos marcados **[E]** |
| Recorrido en navegador contra Django real | Confirma los hallazgos marcados **[N]** |

**Etiquetas de evidencia:** **[E]** reproducido con una sonda ejecutada · **[N]** reproducido en el navegador · **[L]** visto solo por lectura del código.

**No se pudo comprobar:**

- El *service worker*: el navegador de pruebas no permitió registrarlo. El arranque de la app sin señal se evaluó por lectura.
- La carga con 50 usuarios, la restauración de respaldos, y Firefox, Safari y dispositivos físicos.

---

## 1. Matriz de trazabilidad

Rutas abreviadas: `op/` = `backend/operacion/`, `us/` = `backend/usuarios/`, `fe/` = `frontend/src/`. Las referencias B-xx remiten a la sección 2.

### 1.1 Requerimientos funcionales

| ID | Estado | Dónde está implementado | Qué falta u observación |
|---|---|---|---|
| **RF_01** Autenticación | **[Parcial]** | `us/acceso_correo.py`, `us/recuperacion_clave.py`, `fe/pages/Login.tsx`, `fe/pages/RestablecerClave.tsx` | CA1, CA2 y CA4 cumplen. **CA3** (bloqueo tras 5 fallos) funciona con una sola cuenta, pero se elude si la persona tiene cuentas en varias empresas (B-01) |
| **RF_02** Roles | **[Parcial]** | `us/permisos_empresa.py`, `op/api.py:97-108`, `fe/auth/permissions.ts`, `fe/components/RutaProtegida.tsx` | CA1 y CA2 cumplen. **CA3:** documentos por nombre y no por RUT (B-03); el menú del trabajador no incluye sus registros (B-19). **CA4:** el supervisor ve nómina, registros, calendario y tareas de faenas ajenas (B-04) |
| **RF_03** Multiempresa | **[Cumplido]** | `us/empresas.py`, `op/api_cierre.py:233-262`, `fe/pages/Empresas.tsx`, `fe/pages/Dashboard.tsx` | CA1 a CA3 cumplen. El porcentaje por empresa aparece con dos valores distintos (B-07) |
| **RF_04** Usuarios por empresa | **[Cumplido]** | `us/serializers.py`, `us/views.py`, `us/vinculos_empresa.py`, `fe/pages/Usuarios.tsx` | CA1 a CA3 cumplen. La clave inicial no obliga al cambio en el servidor (B-05) |
| **RF_05** Estructura documental | **[Parcial]** | `op/api.py:148-238`, `us/models.py:86-139`, `fe/pages/Documentos.tsx`, `fe/utils/documentos.ts` | CA1 y CA2 cumplen. **CA3:** no se busca por faena. **CA4:** `Documento` no tiene faena y guarda un solo trabajador como texto (`us/models.py:195`) (B-13) |
| **RF_06** Carga individual y masiva | **[Cumplido]** | `op/api.py:327-393`, `us/almacenamiento_documental.py`, `fe/pages/Documentos.tsx:13-216` | CA1 a CA3 cumplen: 10 MB, 50 archivos y resumen de rechazos. La carga masiva no asocia trabajador (B-13) y un mensaje indica un límite equivocado (B-34) |
| **RF_07** Requisitos y vencimientos | **[Parcial]** | `op/models.py:137-148`, `op/api_ea3.py:73-175`, `fe/pages/Requisitos.tsx` | CA3, CA4, CA7, CA8 y CA10 cumplen en lo esencial. **Faltan:** catálogo con departamento, obligatoriedad y vigencia en días, y base legal común (CA1); lista por trabajador al asignarlo a una faena (CA2); correo a 15 días (CA5); filtro por estado (CA6); historial de estados (CA9). Ver B-14, B-15 y B-16 |
| **RF_08** Formularios de terreno | **[Parcial]** | `op/api.py:562-654`, `op/reglas.py`, `op/pdf_registro.py`, `fe/pages/LlenarFormato.tsx`, `fe/components/FormularioFormato.tsx` | CA1, CA2, CA3 y CA5 cumplen. **CA4:** no se archiva el PDF ni se asocia a los trabajadores involucrados (B-12). 16 de los 27 formatos están `SIN_CONFIGURAR` (B-39) |
| **RF_09** Capacitaciones con prueba | **[Parcial]** | `op/reglas.py:95-102` y `191-193`, formato `SC-PRP-CAP-01`, tipo `prueba` en `fe/components/FormularioFormato.tsx:71-90` | La prueba, el puntaje y la firma funcionan. **CA1:** solo el super administrador la crea, no el prevencionista. **CA2:** sin lugar ni lista de asistentes. **CA3:** la reinducción pendiente no se genera. **CA4:** el respaldo no queda en la carpeta del trabajador. Ver B-17 |
| **RF_10** Firma dibujada en canvas *(nuevo alcance)* | **[Cumplido]** | `fe/components/campos/FirmaPad.tsx`, `op/reglas.py:66-92`, `op/api.py:621-647`, `fe/components/DetalleRegistro.tsx:5`, `op/pdf_registro.py`, `fe/index.css:474` | Ver el detalle en 1.2. Observaciones: B-09, B-10, B-11 y B-26 |
| **RF_11** Dashboard | **[Parcial]** | `op/api_cierre.py:188-262`, `fe/pages/Dashboard.tsx`, `fe/pages/Tareas.tsx`, `fe/utils/cumplimiento.ts` | CA2 cumple. **CA1:** dos fórmulas que se contradicen. **CA3:** sin nivel carpeta ni detalle de pendientes al hacer clic. **CA4:** solo se actualiza una parte de la pantalla. **CA5:** la lista del día no usa la programación de la faena. No hay gráficos. Ver B-07 y B-18 |
| **RF_12** Auditoría | **[Parcial]** | `op/auditoria.py`, `op/api_ea3.py:25-66`, `op/models.py:170-192`, trigger en `op/migrations/0003_requisitos_calendario_bitacora.py`, `fe/pages/Bitacora.tsx` | CA2 y CA3 cumplen. **CA1:** el cambio de rol se anota como un "EDITAR" genérico, y no se registran los cambios de clave ni las descargas por la ruta heredada (B-20) |
| **RF_13** Faenas calendarizadas | **[Parcial]** | `op/api_cierre.py:38-151`, `op/api_ea3.py:182-277`, `fe/pages/Faenas.tsx`, `fe/pages/Calendario.tsx` | **CA1:** el prevencionista recibe 403 al crear una faena. **CA2:** la tarea no tiene cargos, procedimiento ni documentos requeridos. **CA3:** el avance cumple; la alerta de 3 días no comprueba si quedan pendientes. Ver B-21 |
| **RF_14** Cierre diario | **[Parcial]** | `op/api_cierre.py:269-323`, `op/models.py:205-221`, `fe/pages/CierreDiario.tsx` | CA1 cumple, salvo con registros rechazados (B-08). **CA2:** el pendiente justificado no se ve en el dashboard. **CA3:** falta el PDF resumen. Ver B-22 |
| **RF_15** Negativa a una tarea | **[Parcial]** | Formato `SC-PRP-NEG-01`, `op/api_cierre.py:330-342` | CA2 cumple con un aviso dentro de la app. **CA1:** el trabajador no puede registrarla y la foto es obligatoria, aunque debía ser opcional. **CA3:** no existe la evaluación ni la resolución del prevencionista. Ver B-23 |
| **RF_16** Sin conexión | **[Parcial]** | `fe/utils/colaSinConexion.ts`, `frontend/public/sw.js`, `fe/components/Layout.tsx:26-47`, `op/api.py:598-605` | CA2, CA5, CA6 y CA7 cumplen. **CA1:** solo si el formulario ya estaba abierto. **CA3:** calendario, cierre y PDF usan la hora de sincronización. **CA4, CA8 y CA9:** no se ve el error ni se puede reintentar. **CA10:** falta probar cierre y reapertura. Ver B-06, B-24 y B-25 |

### 1.2 Detalle de la firma en canvas (RF_10)

| Aspecto | Resultado | Evidencia |
|---|---|---|
| Dibujo con dedo o mouse | Cumple | Lienzo de 520×160 con eventos de puntero y `touch-action: none`; el trazo sigue al cursor **[N]** |
| No aceptar un lienzo vacío en la interfaz | Cumple | "Aceptar firma" deshabilitado hasta tener 5 puntos (`FirmaPad.tsx:81`) **[N]** |
| No aceptar un lienzo vacío en el servidor | Cumple | `error_firma` exige PNG válido, hasta 200 KB y al menos 30 píxeles de tinta (`op/reglas.py:70-92`) **[E]** |
| Limpiar, cancelar y borrar | Cumple | `FirmaPad.tsx:47-55`, `67` y `83` **[L]** |
| Guardado y asociación al registro | Cumple | PNG dentro de `Registro.valores`, en la fila del trabajador que firma **[N]** |
| Consulta posterior | Cumple | Dos firmas visibles en el detalle, con aviso de integridad correcta **[N]**; también van en el PDF **[L]** |
| Detección de alteraciones | Cumple para el trazo | La huella SHA-256 cubre `valores` y `automaticos`; no cubre autor, faena ni fecha (B-26) **[E]** |

### 1.3 Requerimientos no funcionales

| ID | Estado | Dónde | Qué falta u observación |
|---|---|---|---|
| **RNF_01** Cifrado y credenciales | **[Parcial]** | `backend/config/settings.py:163-171`, `.env.example`, `frontend/nginx.conf` | Claves en variables de entorno y contraseñas con hash: bien. Falta TLS activo, y con la configuración actual activarlo produce un bucle (B-27). La cola local no está cifrada y es visible para otro usuario del dispositivo (B-06) |
| **RNF_02** Aislamiento entre empresas | **[Cumplido]** | `op/api.py` (`empresas_visibles`, `empresa_permitida`), `us/test_aislamiento_rnf02.py` | 27 casos de acceso cruzado y 0 accesos. Las sondas no encontraron fugas **entre empresas** |
| **RNF_03** Integridad | **[Parcial]** | `op/pdf_registro.py:96-104`, `op/api_cierre.py:172-181` | Detecta cambios en las respuestas y las firmas, pero no en autor, faena, versión ni fecha (B-26). Los archivos cargados guardan hash, pero no se verifica |
| **RNF_04** Contraseñas y sesión | **[Parcial]** | `backend/config/settings.py:98-161`, `us/validadores.py` | La política de claves cumple. La sesión no expira con el dashboard abierto (B-28), y "Cerrar sesión" es incompleto (B-02) |
| **RNF_05** Rendimiento | **[Parcial]** | `docs/pruebas/carga/k6_50_usuarios.js` | El script existe, pero no hay resultados. Hay listados pesados sin paginar (B-29) |
| **RNF_06** Disponibilidad y respaldos | **[Parcial]** | `scripts/respaldo.sh`, `scripts/restaurar.sh` | Falta programar el respaldo diario y documentar una restauración cronometrada (B-30) |
| **RNF_07** Usabilidad (SUS) | **[Faltante]** | — | No hay evidencia de la sesión con 5 participantes ni del cuestionario SUS |
| **RNF_08** Modularidad y pruebas | **[Cumplido]** | `backend/usuarios/`, `backend/operacion/`, `docs/pruebas/evidencias/reporte_cobertura.txt` | Cobertura superior al 70 %. `operacion` agrupa varios módulos en una sola app |
| **RNF_09** Compatibilidad | **[Parcial]** | `fe/index.css` | A 360 px no hay desplazamiento horizontal en 9 pantallas **[N]**. Falta la matriz de navegadores y dispositivos |
| **RNF_10** Operación sin conexión | **[Parcial]** | `fe/utils/colaSinConexion.ts` | El servidor no duplica **[E]**. Falta la prueba de 100 registros y de sincronización en menos de 60 s. Hay riesgo de pérdida silenciosa (B-25) |

---

## 2. Hallazgos técnicos

**Endpoints:** todas las rutas que usa `fe/api/httpApi.ts` existen en `backend/config/urls.py`. No hay enlaces rotos entre frontend y backend; los problemas son de validación, permisos y consistencia.

### 2.1 Severidad alta

**B-01 · El bloqueo por intentos se elude con cuentas en dos empresas** **[E]**
`us/acceso_correo.py:68-80`
- Los intentos fallidos se cuentan solo en la primera cuenta de la persona.
- Prueba: tras 12 claves erróneas, la primera cuenta quedó bloqueada y la segunda sin ningún fallo registrado. La clave correcta de la segunda entró con 200.
- Permite probar claves sin límite contra la segunda cuenta. El login tampoco tiene límite de solicitudes.

**B-02 · "Cerrar sesión" revoca un token antiguo** **[N]**
`fe/auth/AuthContext.tsx:77-83`, `fe/api/index.ts:19-27`
- Al renovar la sesión, el token nuevo se guarda en `sessionStorage`, pero el cierre usa el que quedó en memoria.
- Prueba: después de una renovación, el cierre envió el token inicial y el token vigente **siguió sirviendo** (200).
- Reabre en parte H-19, que figuraba corregido.

**B-03 · Un trabajador ve documentos de otro con el mismo nombre** **[E]**
`op/api.py:264-270`
- El filtro compara el nombre y no el RUT. Un homónimo de la misma empresa listó y descargó un examen médico ajeno.
- Son datos de salud, por lo que el impacto es alto aunque el caso sea poco frecuente.

**B-04 · El supervisor accede a faenas que no tiene asignadas** **[E]**
`op/api.py:136-141`, `570-590`, `612-616`; `op/api_ea3.py:202-206`, `263-277`
- `/api/servicios/` filtra bien, pero nómina, registros, calendario y tareas programadas devuelven los de toda la empresa.
- También se aceptó un registro enviado a una faena no asignada (201).
- Un supervisor sin asignación ve todas las faenas.

**B-05 · La clave inicial no obliga a cambiarla en el servidor** **[E]**
`us/clave_inicial.py:14`, `fe/components/RutaProtegida.tsx:13`
- El cambio obligatorio solo existe en la pantalla. Con la clave inicial, la API entregó documentos, registros y nómina.
- Toda cuenta nueva parte con la misma clave conocida, así que basta el correo para entrar.
- Cambiar la clave no invalida las sesiones ya abiertas.

**B-06 · La cola sin conexión no distingue al dueño del registro** **[E]**
`fe/utils/colaSinConexion.ts:8-14` y `98-122`
- Si otra persona inicia sesión en el mismo dispositivo, los registros pendientes se envían con su cuenta. El servidor fija como autor a quien envía, así que la **autoría queda equivocada**.
- Incumple además RNF_01: los pendientes no deben quedar accesibles desde la sesión de otro usuario.

**B-07 · El dashboard se contradice** **[N]**
`fe/pages/Dashboard.tsx:104-125`, `fe/utils/cumplimiento.ts:31-43`, `op/api_cierre.py:196-213`
- Para la misma empresa mostró a la vez **"AL DÍA 100 %"** (tarjeta) y **"0 % Crítico"** (tabla), junto a "No hay documentos pendientes".
- La tarjeta se calcula en el navegador e ignora requisitos sin documento y registros sin aprobar. La tabla viene del servidor y sí los cuenta.
- Con el refresco cada 5 segundos solo se actualiza la tabla.

**B-08 · Un registro rechazado cuenta como tarea cumplida y no se puede corregir** **[E]**
`op/api_ea3.py:265-274`, `op/api_cierre.py:220` y `270`, `op/api.py:672-674`
- Tras rechazar la charla del día, el calendario la mostró `CUMPLIDA`, el cierre no tuvo pendientes y permitió cerrar como `COMPLETO`.
- El rechazado no se puede reenviar. Además, su documento sigue siendo obligatorio y baja el porcentaje de cumplimiento de forma permanente.
- El motivo del rechazo no se muestra en `fe/pages/Registros.tsx` ni en el detalle, solo en el PDF **[L]**.

**B-09 · La asistencia acepta "Presente" sin firma** **[E]**
`op/semilla_pauta.json` (`SC-RRHH-ASI-01`, columna `firma`), `op/reglas.py:105-110`
- La columna es opcional y no hay regla que la exija según el estado. Un trabajador presente sin firma se aceptó con 201.
- No basta con hacerla obligatoria: un ausente no debe firmar. Hace falta una regla condicional.

**B-41 · El trabajador no puede ver sus documentos** **[N]** *(agregado el 22-12-2026, durante la etapa 1)*
`fe/pages/Documentos.tsx:265`, `op/api.py:137`
- Su única pantalla pide también la nómina, que el servidor le niega (403), y muestra solo "Tu rol no tiene acceso a esta información".
- No aparece con los datos ficticios del frontend, por eso las pruebas no lo detectaban. Esta auditoría tampoco lo había recogido.
- Corregido en la etapa 1 de la hoja de ruta.

### 2.2 Severidad media

**Firma y formularios**

- **B-10 · Los errores del servidor no indican el campo** **[N]** — `fe/pages/LlenarFormato.tsx:87-88`. Un punto mínimo pasa la validación del canvas, pero el servidor lo rechaza. El usuario solo lee "El registro tiene campos incompletos", sin saber cuál. El servidor sí envía el detalle en `errores` (`op/api.py:625`), pero no se usa. Conviene además alinear el mínimo de trazo de ambos lados.
- **B-11 · Imágenes de firma sin límite de dimensiones** **[E]** — `op/reglas.py:78-89`. Un PNG de 77 KB y 8000×8000 píxeles ocupó al servidor 6,6 s. Uno de 50 KB y 14000×14000 devolvió error 500. Basta con exigir un tamaño máximo cercano al del lienzo.
- **B-12 · El registro no queda bien archivado** **[E]** — `op/api.py:639-642`. El documento se crea sin archivo y con el nombre de quien lo llena, no de los trabajadores involucrados. Por eso el trabajador no lo encuentra en sus documentos, y desde la carpeta no aparece el botón de descarga **[L]**.
- **B-31 · Los adjuntos pierden su contenido** **[E]** — `fe/components/campos/FotoInput.tsx:38`. Solo se guarda el nombre del archivo; afecta a `SC-OPE-RDA-01`. En la práctica, el usuario cree haber adjuntado un respaldo que no existe.
- **B-32 · Validación incompleta de fotos y listas** **[E]** — `op/reglas.py:124-133`. Se aceptaron `foto: ['x']`, una opción fuera de la lista y respuestas distintas de SI, NO o NA. Esto último permite eludir la regla de evidencia obligatoria.
- **B-33 · Trabajadores duplicados solo se validan en el servidor** **[E]** — `fe/utils/validacion.ts:63`. `CIERRE_EA3.md` indica que también se valida en el frontend. Sin conexión, el error aparece recién al sincronizar.
- **B-35 · El detalle omite la evidencia de los ítems en "No"** **[L]** — `fe/components/DetalleRegistro.tsx:14` y `27-46`. No muestra la observación ni las fotos asociadas, y las respuestas Sí/No/N.A. salen como JSON. El validador aprueba sin ver lo más importante.

**Documentos y requisitos**

- **B-13 · Documento sin faena ni varios trabajadores** **[L]** — `us/models.py:139-195`. Impide filtrar por faena, y la carga masiva no permite indicar trabajador (`fe/pages/Documentos.tsx:153-216`).
- **B-14 · Un documento escaneado nunca cumple un requisito** **[E]** — `op/api.py:345`. Se guarda siempre con tipo `Escaneo`, y el requisito compara el tipo. Con el mismo documento por carga masiva pasa a `VIGENTE`; escaneado queda en `FALTA`.
- **B-15 · Un requisito eliminado no puede volver a crearse** **[E]** — `op/models.py:148`, `op/api_ea3.py:133-142`. Responde "Ese mandante ya exige ese tipo de documento", aunque no aparece en la lista.
- **B-16 · Requisitos de RF_07 sin construir** **[L]** — `op/models.py:137-148`. Faltan la base legal común, los campos del catálogo, la lista por trabajador, el correo a 15 días, el filtro por estado y el historial.

**Operación en terreno**

- **B-17 · Capacitaciones incompletas** — La interfaz dice "queda reinducción pendiente" (`fe/pages/LlenarFormato.tsx:116`), pero no se crea nada **[L]**. Además, `GET /api/formatos/` entrega la alternativa correcta de cada pregunta a cualquier rol, incluido el trabajador (`op/api.py:461-469`) **[E]**.
- **B-18 · "Tareas del día" y el calendario usan reglas distintas** **[L]** — `fe/utils/formatos.ts:53-69` frente a `op/api_ea3.py:251-277`. La primera usa la frecuencia del formato; el segundo, la programación de la faena. Pueden mostrar pendientes diferentes.
- **B-19 · El trabajador no tiene la pantalla de sus registros** **[L]** — `fe/auth/permissions.ts:20`. La API ya se los entrega.
- **B-21 · Faenas incompletas** — El prevencionista recibe 403 al crear una faena (`op/api_cierre.py:29-39`) **[E]**. Faltan cargos, procedimiento y documentos en la tarea (`op/models.py:151-164`), y no hay pantalla para editar faenas o ver, editar y dar de baja la nómina (`fe/pages/Faenas.tsx`) **[L]**.
- **B-22 · Cierre diario sin PDF para el mandante** **[L]** — `op/api_cierre.py:282-323`. Además, una faena sin tareas programadas se puede cerrar como `COMPLETO` **[E]**.
- **B-23 · Negativa sin resolución** — No hay campos para evaluar y decidir (tarea detenida, modificada o reanudada) **[L]**. El trabajador recibe 403 al registrarla (`op/api.py:595`) **[E]**.

**Sin conexión**

- **B-24 · Sin señal no se puede abrir un formulario** **[N]** — `fe/pages/LlenarFormato.tsx:161-168`, `frontend/public/sw.js:18`. Formatos, nómina y faenas se piden siempre a la red. Simulando la falta de red, "Tareas del día" y la charla mostraron solo "Failed to fetch". Además, la sesión vive en `sessionStorage` y se pierde al cerrar la app **[L]**.
- **B-25 · Errores de sincronización poco visibles** **[L]** — `fe/components/Layout.tsx:41-46`, `fe/utils/colaSinConexion.ts:52-79`.
  - Solo se ve "N sin enviar": sin lista, motivo ni botón para reintentar.
  - Si falla el guardado local, igual aparece "Guardado sin conexión".
  - Calendario, cierre y PDF usan la hora de llegada al servidor (`Registro.creado`), no la del dispositivo.

**Seguridad, integridad y despliegue**

- **B-20 · Auditoría con vacíos** **[E]** — `op/auditoria.py:31-39`. Un cambio de rol queda como `EDITAR /api/usuarios/3/`, sin decir qué cambió. No se registra el cambio de clave. La descarga por la ruta heredada no deja rastro. Detrás de nginx, la IP guardada sería la del proxy (`op/api_ea3.py:34`) **[L]**.
- **B-26 · La huella no cubre todo el registro** **[E]** — `op/pdf_registro.py:96-104`. Se cambiaron autor, faena, versión, fecha y estado directamente en la base, y la verificación siguió diciendo "íntegro". A la inversa, los registros anteriores a la migración 0004 no tienen huella y aparecen como **"no íntegros"** sin haber sido alterados.
- **B-27 · Activar HTTPS produce un bucle de redirección** **[E]** — `frontend/nginx.conf:25`, `backend/config/settings.py:164-171`. Con un proxy TLS delante, nginx reemplaza `X-Forwarded-Proto` por `http`. Con esa cabecera y `DJANGO_HTTPS=true`, Django respondió 301 a la API. Bloquea el paso a producción con TLS.
- **B-28 · La sesión no expira con el dashboard abierto** **[L]** — `fe/pages/Dashboard.tsx:44`. La consulta cada 5 segundos renueva la sesión de forma indefinida.
- **B-29 · Listados sin paginar** **[E]** — `op/api.py:325` y `590`. Con 20 registros de una foto de 2 MB, la lista pesó 53 MB. La usan "Tareas del día" y "Registros", justo desde el celular. Las fotos tampoco se comprimen.
- **B-36 · Renovación de sesión simultánea** **[E]** — `fe/api/httpApi.ts:112-122`. Con tres solicitudes a la vez en una simulación, dos fallaron porque el token ya se había usado. En el navegador, con dos solicitudes, funcionó: es un fallo **intermitente**, visible como errores al volver tras 15 minutos.
- **B-37 · Las rutas heredadas permiten modificar carpetas base** **[E]** — `us/estructura_documental.py:88`. La ruta nueva rechaza al administrador del cliente (403), pero la antigua lo acepta (200). La carpeta base se vuelve a crear y la estructura queda duplicada.
- **B-38 · Cargar formatos en producción mezcla datos de demostración** — `op/management/commands/cargar_operacion_demo.py:30-75`. Es la única forma de cargar los formatos: crea faenas y trabajadores ficticios en las dos primeras empresas **[L]**. Si se repite, revierte los cambios de estado y nombre hechos por el administrador **[E]**.

### 2.3 Severidad baja

- **B-30 · Respaldos** — `scripts/respaldo.sh` genera archivos `.tgz` que `.gitignore` no excluye, por lo que documentos privados podrían subirse al repositorio **[E]**.
- **B-34 · Mensajes y parámetros**
  - Se avisa "supera el límite de 20 MiB" cuando el tope real es 10 MB (`us/almacenamiento_documental.py:153` y `169`) **[L]**.
  - Un parámetro no numérico devuelve 500 en vez de 400 en `/documentos/`, `/trabajadores/`, `/bitacora/`, `/requisitos/`, `/cierres/`, `/registros/`, `/tareas-programadas/` y `/documentos/carga-masiva/` **[E]**.
  - También devuelven 500 un cargo de más de 120 caracteres y textos muy largos en requisitos y formatos **[E]**.
  - `PATCH /api/formatos/<id>/` acepta un departamento inexistente **[E]**.
- **B-39 · Contenido pendiente** — 16 de los 27 formatos están `SIN_CONFIGURAR` y `SC-PRP-INS-01` tiene preguntas provisorias. Depende de la información de la clienta.
- **B-40 · Documentación desactualizada**
  - `docs/pruebas/evidencias/e2e_administracion.txt` contiene "FALLA Agrega trabajador a la nómina", aunque se declara 15/15. El endpoint sí funciona: creó al trabajador (201) y rechazó el RUT repetido (400). Es probable que fallara por repetir la prueba con el mismo RUT; hay que repetirla con datos limpios.
  - `ejecucion_pruebas.txt` muestra 179 pruebas y hoy son 216.
  - `docs/CONTRATO_API.md` no incluye los endpoints de la EA3, y dice que el administrador del cliente edita formatos, lo que ya no es así.

---

## 3. Plan de cierre priorizado

Complejidad: **Baja** = cambio acotado en uno o dos archivos · **Media** = varios archivos o backend y frontend · **Alta** = modelo de datos, migración y pantallas nuevas.

### Prioridad 1 — Bloquea la entrega (seguridad y datos confiables)

| # | Tarea | Resuelve | Complejidad |
|:-:|---|---|:-:|
| 1 | Contar los intentos fallidos en todas las cuentas del correo y limitar las solicitudes de login | B-01 | Baja |
| 2 | Al salir, revocar el token vigente de `sessionStorage`; usar una sola renovación compartida | B-02, B-36 | Baja |
| 3 | Rechazar en la API toda operación con clave inicial pendiente (salvo cambiarla) e invalidar sesiones al cambiar la clave | B-05 | Media |
| 4 | Asociar los documentos al trabajador por su ficha o RUT, no por nombre | B-03, B-12 | Media |
| 5 | Filtrar por faena asignada la nómina, los registros, el calendario y las tareas; validar la faena al enviar | B-04 | Media |
| 6 | Usar solo el cálculo del servidor en el dashboard, incluidas las tarjetas y los pendientes | B-07 | Media |
| 7 | No contar los rechazados como cumplidos, mostrar el motivo y permitir corregir y reenviar | B-08 | Media |
| 8 | Exigir firma en asistencia cuando el estado sea "Presente", en frontend y servidor | B-09 | Baja |
| 9 | Guardar usuario y empresa en la cola sin conexión, y enviar solo los registros propios | B-06 | Media |

### Prioridad 2 — Completa los criterios de aceptación

| # | Tarea | Resuelve | Complejidad |
|:-:|---|---|:-:|
| 10 | Mostrar los errores por campo del servidor, igualar el trazo mínimo y limitar las dimensiones de la firma | B-10, B-11 | Baja |
| 11 | Validar en el servidor fotos, listas y Sí/No/N.A.; guardar el contenido de los adjuntos; validar duplicados en el frontend | B-31, B-32, B-33 | Media |
| 12 | Mostrar observaciones, fotos y respuestas legibles en el detalle del registro | B-35 | Baja |
| 13 | Guardar en el dispositivo formatos, nómina y faenas para abrir charla y asistencia sin señal; conservar la sesión | B-24 | Alta |
| 14 | Pantalla de registros pendientes con estado, error y reintento; usar la hora del dispositivo; avisar si falla el guardado | B-25 | Media |
| 15 | Elegir el tipo de documento al escanear y permitir reactivar requisitos | B-14, B-15 | Baja |
| 16 | PDF del cierre diario y pendientes justificados visibles en el dashboard | B-22 | Media |
| 17 | Evaluación y resolución de la negativa, registro por el trabajador y foto opcional | B-23 | Media |
| 18 | Reinducción pendiente al reprobar, capacitación creada por el prevencionista, asistentes y lugar; ocultar respuestas correctas | B-17 | Alta |
| 19 | Faenas: permiso al prevencionista; cargos, procedimiento y documentos por tarea; edición de faena y nómina | B-21 | Alta |
| 20 | Requisitos: base legal, catálogo completo, lista por trabajador, correo a 15 días, filtro e historial | B-16 | Alta |
| 21 | Asociar documentos a faena y a varios trabajadores, con sus filtros y en la carga masiva | B-13 | Alta |
| 22 | Unificar "Tareas del día" con la programación de la faena; detalle por faena, departamento y carpeta, y gráficos | B-18, RF_11 | Media |
| 23 | Agregar "Registros" al menú del trabajador | B-19 | Baja |
| 24 | Auditar el detalle de los cambios de rol y de clave, y guardar la IP real | B-20 | Baja |
| 25 | Ampliar la huella a autor, faena, versión y fecha; distinguir "sin huella" de "alterado" | B-26 | Media |
| 26 | Retirar las rutas documentales heredadas o aplicarles las mismas reglas | B-20, B-37 | Baja |

### Prioridad 3 — Publicación y evidencias

| # | Tarea | Resuelve | Complejidad |
|:-:|---|---|:-:|
| 27 | Respetar `X-Forwarded-Proto` en nginx y publicar con certificado TLS | B-27, RNF_01 | Media |
| 28 | Cerrar la sesión tras 30 minutos sin actividad real del usuario | B-28 | Baja |
| 29 | Paginar los listados, excluir las imágenes de las listas y comprimir las fotos | B-29 | Media |
| 30 | Separar la carga de formatos de los datos de demostración y no pisar cambios del administrador | B-38 | Baja |
| 31 | Programar el respaldo diario, ignorar `respaldos/` en git y documentar una restauración con tiempo | B-30, RNF_06 | Baja |
| 32 | Responder 400 ante parámetros inválidos y corregir el mensaje de 10 MB | B-34 | Baja |
| 33 | Ejecutar k6 con 50 usuarios, después de la tarea 29, y guardar los resultados | RNF_05 | Media |
| 34 | Probar cierre y reapertura sin señal, 100 registros y sincronización en menos de 60 s | RF_16, RNF_10 | Media |
| 35 | Completar la matriz de navegadores y dispositivos | RNF_09 | Media |
| 36 | Realizar la sesión de usabilidad con 5 participantes y el cuestionario SUS | RNF_07 | Media |
| 37 | Configurar los 16 formatos restantes y las preguntas definitivas de inspección con la clienta | B-39 | Media |
| 38 | Agregar pruebas automáticas para los casos B-01 a B-09; actualizar evidencias, contrato y `CIERRE_EA3.md` | B-40 | Media |

### Mínimo recomendado para cerrar

- **Tareas 1 a 9**, más la **27** si se publicará con HTTPS. Son los problemas que afectan la seguridad o hacen que el sistema informe datos incorrectos.
- RF_12, RF_14 y RF_15 son de prioridad Media, y la EA1 (sección 4.4) permite postergarlos si quedan documentados como pendientes. Las tareas **16, 17 y 24** pueden declararse así, pero entonces `CIERRE_EA3.md` no debe indicarlos como "Cumplido".
- Las tareas **13, 18, 19, 20 y 21** pertenecen a requerimientos de prioridad Alta: conviene acordar con la clienta y el docente cuáles entran en esta entrega.
