# Informe de última comprobación · SantiApp

Fecha: 23-12-2026, actualizado el 24-12-2026 tras corregir G-01 a G-05 · Rama `cierre-final`, sobre la revisión `0e621e5` · Base: informes EA1 y EA2 de esta carpeta.

## Resultado

**La aplicación funciona de punta a punta y no queda ningún requerimiento funcional pendiente por código.** La revisión encontró 10 hallazgos nuevos. Los cinco de gravedad media (G-01 a G-05) **ya están corregidos**. Quedan hallazgos menores y tareas que no dependen del código.

| | Cumplido | Parcial | Faltante |
|---|:-:|:-:|:-:|
| Funcionales (16) | 14 | 2 | 0 |
| No funcionales (10) | 4 | 5 | 1 |

- **La firma dibujada en canvas cumple:** no acepta un lienzo vacío, ni en la pantalla ni en el servidor, y queda asociada a su trabajador y a su registro.
- **RF_02 y RF_14** habían bajado a Parcial en esta revisión, por G-02 y G-03. Con las correcciones vuelven a Cumplido.
- **Las cinco correcciones anteriores** (F-01 a F-04 y F-07) siguen funcionando.
- **Lo que no depende del código** sigue pendiente: 16 formatos, la base legal, la puesta a punto del servidor y las pruebas con personas y equipos reales.

### Alcance

- **Firma:** se evaluó la firma manuscrita dibujada en un `<canvas>`. La firma electrónica, las solicitudes a distancia y el orden de firma de la EA1 ya no aplican y **no se cuentan como faltantes**.
- **Roles:** se usaron los seis de la pauta vigente que recoge la EA2.
- La revisión no modificó código; las correcciones se hicieron después, a pedido del equipo. Las pruebas usaron bases de datos temporales con datos ficticios.

### Qué se ejecutó

| Comprobación | Resultado |
|---|---|
| Pruebas del backend | 346 de 346 (16 nuevas) |
| Pruebas del frontend | 260 de 260 (9 nuevas) |
| Tipos de TypeScript y compilación | Sin errores |
| Recorridos en Edge 159 | Administración 17 de 17, terreno a 360 px 15 de 15, pantallas 6 de 6 |
| Lienzo de firma en Edge a 360 px | 14 de 14 |
| Recorrido nuevo en Edge: salir del formulario, quitar una tarea y dos tareas del mismo formato | 13 de 13 |
| Rutas del frontend contra las del backend | Ninguna rota |
| Casos nuevos escritos para esta auditoría | Reprodujeron los hallazgos de la sección 2 |

**No se repitió:** Firefox, WebKit, la carga con 50 usuarios, la restauración de respaldos ni el servidor publicado. Para eso se citan las mediciones de [docs/pruebas](../docs/pruebas/). El servidor publicado se instaló antes de todas las correcciones (F-01 a F-07 y G-01 a G-05).

---

## 1. Matriz de trazabilidad

### 1.1 Firma dibujada en canvas

| Aspecto | Estado | Dónde | Evidencia |
|---|---|---|---|
| Se muestra y se dibuja con dedo o mouse | [Cumplido] | `frontend/src/components/campos/FirmaPad.tsx:75-129`, `frontend/src/index.css:474` | Mouse y eventos táctiles simulados a 360 px |
| No acepta un lienzo vacío (pantalla) | [Cumplido] | `FirmaPad.tsx:102-107` y `129` | Vacío o con un solo toque, "Aceptar firma" queda deshabilitado. Un trazo mínimo se rechaza |
| No acepta un lienzo vacío (servidor) | [Cumplido] | `backend/operacion/reglas.py:141` (`error_firma`) | Rechaza el PNG transparente, el blanco, el de 2 puntos, un JPEG y un texto |
| Obliga a firmar | [Cumplido] | `backend/operacion/reglas.py:240`, `frontend/src/utils/validacion.ts:28` y `52-57` | Enviar sin aceptar una firma obligatoria muestra "Falta la firma". Una opcional se pierde sin aviso (F-10) |
| Se guarda con el registro y su trabajador | [Cumplido] | `frontend/src/pages/LlenarFormato.tsx`, `backend/operacion/api.py:868-984` | Cada firma viaja como PNG en la misma fila que su trabajador |
| Conserva las proporciones del trazo | [Cumplido] | `FirmaPad.tsx:38-64` (`ajustar`) | Se mantienen a 360 px y al girar la pantalla |
| Se puede consultar | [Cumplido] | `frontend/src/components/DetalleRegistro.tsx`, `backend/operacion/pdf_registro.py:297` | Visible en el detalle e incrustada en el PDF |
| Detecta cambios en la firma | [Cumplido] | `backend/operacion/pdf_registro.py` (`huella`) | Al alterar la imagen en la base, el registro figura como no íntegro |
| Conserva quién firmó | [Cumplido] | `backend/operacion/models.py:136-137`, `pdf_registro.py:85` | Editar la ficha después no cambia el registro |

### 1.2 Requerimientos funcionales

| ID | Estado | Dónde se implementa | Qué falta u observaciones |
|---|---|---|---|
| RF_01 Autenticación | [Cumplido] | `backend/usuarios/acceso_correo.py:72-229`, `backend/usuarios/recuperacion_clave.py:130-210`, `frontend/src/pages/Login.tsx`, `RecuperarClave.tsx`, `RestablecerClave.tsx` | El enlace de recuperación necesita configurar el correo del servidor |
| RF_02 Roles | [Cumplido] | `backend/usuarios/permisos_empresa.py`, `backend/operacion/api.py` (`servicios_visibles`, `RegistrosView`), `frontend/src/auth/permissions.ts:15`, `frontend/src/components/RutaProtegida.tsx` | — |
| RF_03 Multiempresa | [Cumplido] | `backend/usuarios/empresas.py:44-60`, `backend/operacion/api_cierre.py:280`, `frontend/src/pages/Empresas.tsx`, `Dashboard.tsx` | Una empresa sin requisitos figura con 100 % (F-05) |
| RF_04 Usuarios por empresa | [Cumplido] | `backend/usuarios/views.py:68-130`, `backend/usuarios/vinculos_empresa.py:30-95`, `frontend/src/pages/Usuarios.tsx` | — |
| RF_05 Estructura documental | [Cumplido] | `backend/operacion/api.py:216-292` y `437-516`, `frontend/src/pages/Documentos.tsx` | Ver G-08 |
| RF_06 Carga de documentos | [Cumplido] | `backend/usuarios/almacenamiento_documental.py`, `backend/operacion/api.py:519-562`, `frontend/src/utils/archivos.ts` | También acepta DOCX y XLSX |
| RF_07 Requisitos y vencimientos | [Parcial] | `backend/operacion/api_ea3.py:173-300`, `backend/operacion/cumplimiento.py`, `backend/operacion/management/commands/avisar_vencimientos.py`, `frontend/src/pages/Requisitos.tsx` | El código está completo. **Falta** cargar la base legal (clienta), configurar el correo y programar el aviso diario |
| RF_08 Formularios de terreno | [Parcial] | `backend/operacion/semilla_pauta.json`, `backend/operacion/reglas.py`, `backend/operacion/api.py:685-984`, `frontend/src/pages/LlenarFormato.tsx`, `ConstructorFormato.tsx` | 11 de 27 formatos publicados. **Faltan los campos de 16** en `semilla_pauta.json` |
| RF_09 Capacitaciones | [Cumplido] | `backend/operacion/api_capacitacion.py`, `backend/operacion/reglas.py:168`, `frontend/src/pages/Capacitaciones.tsx` | — |
| RF_10 Firma en canvas | [Cumplido] | Ver 1.1 | — |
| RF_11 Panel de cumplimiento | [Cumplido] | `backend/operacion/cumplimiento.py:82-207`, `backend/operacion/api_cierre.py:260-345`, `frontend/src/pages/Dashboard.tsx`, `Tareas.tsx` | Ver F-05 |
| RF_12 Auditoría | [Cumplido] | `backend/operacion/models.py:262-284`, `backend/operacion/migrations/0003_requisitos_calendario_bitacora.py`, `backend/operacion/auditoria.py`, `backend/operacion/api_ea3.py:50-72`, `frontend/src/pages/Bitacora.tsx` | Ver G-09 |
| RF_13 Faenas | [Cumplido] | `backend/operacion/api_cierre.py:44-178`, `backend/operacion/api_ea3.py:341-440`, `frontend/src/pages/Faenas.tsx`, `Calendario.tsx` | Ver G-06. Una tarea programada no se puede editar |
| RF_14 Cierre diario | [Cumplido] | `backend/operacion/api_ea3.py` (`tareas_cumplidas`), `backend/operacion/api_cierre.py` (`jornada`, `CierresView`), `backend/operacion/pdf_registro.py` (`generar_pdf_cierre`), `frontend/src/pages/CierreDiario.tsx` | Ver F-13 y G-07 |
| RF_15 Negativa a una tarea | [Cumplido] | `backend/operacion/api_cierre.py:208-243` y `439`, `backend/operacion/avisos.py:15`, `frontend/src/components/ResolverNegativa.tsx` | La alerta en la plataforma funciona; el correo necesita configurar el servidor |
| RF_16 Sin conexión | [Cumplido] | `frontend/src/utils/colaSinConexion.ts`, `copiaLocal.ts`, `cifradoLocal.ts`, `frontend/public/sw.js`, `frontend/src/pages/Pendientes.tsx`, `backend/operacion/horario.py` | — |

### 1.3 Requerimientos no funcionales

| ID | Estado | Dónde o evidencia | Qué falta |
|---|---|---|---|
| RNF_01 Cifrado y credenciales | [Parcial] | `backend/config/settings.py`, `frontend/src/utils/cifradoLocal.ts`, `compose.https.yml` | Cifrar el disco del servidor y restringir el acceso a su panel de administración |
| RNF_02 Aislamiento entre empresas | [Cumplido] | `backend/usuarios/test_aislamiento_rnf02.py` | — |
| RNF_03 Integridad | [Cumplido] | `backend/operacion/pdf_registro.py` (`huella`, `huella_validacion`, `verificar`) | — |
| RNF_04 Claves y sesiones | [Cumplido] | `backend/usuarios/validadores.py`, `backend/usuarios/autenticacion.py`, `frontend/src/auth/inactividad.ts:3` | — |
| RNF_05 Rendimiento | [Parcial] | [Medición local](../docs/pruebas/evidencias/carga_50_usuarios.md) con 50 usuarios, dentro de la meta | Medirlo en el servidor publicado |
| RNF_06 Respaldos y disponibilidad | [Parcial] | `scripts/respaldo.sh`, `scripts/restaurar.sh` | Programar el respaldo diario, guardar copia externa y monitorear |
| RNF_07 Usabilidad | [Faltante] | [Guion](../docs/para_completar/usabilidad_guion.md) y planilla listos | Sesión con 5 personas o más |
| RNF_08 Modularidad y pruebas | [Parcial] | [Cobertura](../docs/pruebas/evidencias/reporte_cobertura.txt) sobre la meta del 70 % | `backend/operacion/` reúne formularios, firma, faenas y panel, y se importa mutuamente con `backend/usuarios/` |
| RNF_09 Compatibilidad | [Parcial] | [Detalle](../docs/pruebas/compatibilidad.md) | Un celular y una tableta reales, Chrome y Safari |
| RNF_10 Sin conexión | [Cumplido] | `backend/operacion/tests_etapa6.py`, `frontend/src/test/etapa6.test.tsx` | — |

---

## 2. Hallazgos técnicos

**Endpoints rotos: ninguno.** Las 49 direcciones del API que usa el frontend existen en `backend/config/urls.py`.

Los hallazgos **G** son nuevos. Los **F** vienen del informe anterior y siguen presentes. Todos se reprodujeron ejecutando el sistema, salvo los marcados "por lectura". Los números de línea corresponden a la revisión `0e621e5`.

### Corregidos

| ID | Qué pasaba | Cómo quedó | Pruebas |
|---|---|---|---|
| G-01 | Cambiar el nombre o el mandante de una faena modificaba los registros ya firmados. Lo mismo con el formato y la razón social | Cada registro guarda la empresa, la faena, el mandante y el formato como estaban al enviarlo. Se usan en la pantalla y en el PDF, y la huella los cubre. La bitácora anota los datos anteriores de la faena | `backend/operacion/tests_cierre_final.py` |
| G-02 | Un supervisor podía registrar a trabajadores de faenas que no tiene asignadas y ver sus datos | El servidor los rechaza. En una corrección se conservan quienes ya estaban en el original | Mismo archivo |
| G-03 | Dos tareas del mismo formato en un día se daban por hechas con un solo registro | Cada registro cumple una sola tarea: la que se abrió para llenarlo o, si no se partió de una, la primera que falte. Rige en el calendario, el cierre, el avance y sin conexión | Mismo archivo y `frontend/src/test/cierre_final.test.tsx` |
| G-04 | Salir de un formulario a medio llenar borraba todo sin avisar | Pregunta antes de salir por el menú, "Cancelar", el botón Atrás, el cambio de empresa o "Cerrar sesión", y al recargar o cerrar la página | `frontend/src/test/cierre_final.test.tsx` y recorrido en Edge |
| G-05 | Quitar una tarea programada borraba su historial de incumplimiento | Deja de exigirse desde hoy y sus días anteriores se conservan. La pantalla pide confirmación | Ambos archivos |

**Límites de estas correcciones:**
- Los registros enviados antes se completan con los nombres vigentes al actualizar. Desde entonces ya no cambian, pero su huella no cubre esos datos.
- Si un trabajador cambia de faena antes de que se envíe un registro guardado sin conexión, el servidor lo rechaza. El registro no se pierde: queda en "Pendientes" con el motivo.
- El cierre automático por 30 minutos sin actividad no pregunta.
- Las tareas programadas todavía no se pueden editar: hay que quitarlas y crearlas de nuevo.

### Pendientes, gravedad media

| ID | Hallazgo | Dónde | Evidencia y efecto |
|---|---|---|---|
| F-05 | Sin nada exigido se muestra 100 % en verde | `backend/operacion/cumplimiento.py:182-184` | Una empresa recién creada, o una faena sin tareas, aparece "al día" sin tener nada |
| F-06 | La negativa y el "no apto" dependen de un código y un campo que se pueden cambiar | `backend/operacion/api.py:844` y `635`, `backend/operacion/api_cierre.py:215` y `439-442`, `frontend/src/utils/formatos.ts:57-58` | Al cambiar el código de la negativa, el trabajador no puede registrarla (403), la anterior no se puede resolver (404) y su alerta desaparece. Solo puede hacerlo el super administrador |
| F-08 | El servidor publica formatos mal configurados | `backend/operacion/reglas.py:20-60`, `frontend/src/utils/constructor.ts` | Acepta tipos de campo inexistentes, campos sin identificador, listas sin opciones dentro de tablas y columnas repetidas. Un mínimo con texto produce un error interno |

### Pendientes, gravedad baja

| ID | Hallazgo | Dónde |
|---|---|---|
| G-06 | Una faena ya terminada sigue generando tareas atrasadas y aceptando registros | `backend/operacion/api_ea3.py:341` (`ocurre`), `backend/operacion/api.py:152` |
| G-07 | "Cerrado por" y el autor de una observación cambian si se renombra la cuenta | `backend/operacion/api_cierre.py:366`, `backend/operacion/pdf_registro.py:274`, `backend/operacion/api.py:300`. El caso de las observaciones, por lectura |
| G-08 | Al eliminar una carpeta base se informa que se eliminó, pero vuelve a aparecer. Al renombrarla se duplica. Solo puede hacerlo el super administrador | `backend/operacion/api.py:218-221` y `272-292`, `frontend/src/pages/Documentos.tsx:414-440` |
| G-09 | La bitácora entrega 500 entradas, o 5.000 si se filtra por fecha, sin avisar que hay más. El archivo exportado queda incompleto | `backend/operacion/api_ea3.py:71-72`, `frontend/src/pages/Bitacora.tsx` |
| G-10 | El autor de una versión de formato lo indica el navegador: el servidor aceptó un nombre inventado | `backend/operacion/api.py:724` |
| F-09 | Un campo obligatorio se acepta con solo espacios. El servidor también acepta fechas y horas sin sentido ("ayer", "99:99") y la cantidad "nan" | `backend/operacion/reglas.py:63` y `178-240`, `frontend/src/utils/validacion.ts` |
| F-10 | Una firma opcional dibujada pero no aceptada se descarta sin aviso al enviar | `frontend/src/components/campos/FirmaPad.tsx`, `frontend/src/pages/LlenarFormato.tsx` |
| F-11 | Quien llenó un registro puede aprobarlo. Conviene que la clienta decida si es aceptable | `backend/operacion/api.py:987` |
| F-12 | Dos personas podrían validar el mismo registro a la vez, porque falta un bloqueo (por lectura) | `backend/operacion/api.py:987-1015` |
| F-13 | El servidor acepta cerrar un día anterior al inicio de la faena, y la pantalla no permite cerrar un día anterior que se olvidó | `backend/operacion/api_cierre.py:389-396`, `frontend/src/pages/CierreDiario.tsx` |
| F-14 | `/api/health/` exige sesión (responde 401), así que no sirve para monitorear | `backend/config/views.py` |
| F-15 | Si falla la escritura en la bitácora, el error se ignora sin dejar rastro (por lectura) | `backend/operacion/api_ea3.py:41`, `backend/usuarios/acceso_correo.py:242` |
| F-16 | La página no envía cabeceras contra incrustación ni política de contenido, y el contenedor del backend corre como administrador (por lectura) | `frontend/nginx.conf`, `backend/Dockerfile` |
| F-17 | La exportación de la bitácora no neutraliza fórmulas: una faena llamada `=1+1` llega así al archivo que abre Excel | `frontend/src/pages/Bitacora.tsx:8-13` |
| F-18 | Una prueba tarda cerca del límite de tiempo y falla si el equipo está cargado. Esta vez pasó | `frontend/src/pages/flujos.test.tsx:131` |
| F-19 | Código sin uso: rutas antiguas `/api/empresas/<id>/departamentos/…`, `usuarios/contexto`, `perfil-profesional`, `auth/sesion` y la tabla `Perfil` | `backend/config/urls.py:33-106`, `backend/usuarios/models.py` |

### Límites aceptables

No son defectos, pero conviene conocerlos:
- Quien llena el formulario elige la identidad del firmante. El sistema no comprueba de quién es el trazo y acepta la misma imagen para varios asistentes.
- Después de un cierre "completo" se pueden seguir enviando o rechazando registros de ese día.
- La alerta de "no apto" desaparece cuando se revisa el registro y no impide incluir a esa persona en otros formatos.

---

## 3. Plan de cierre priorizado

### En el código

Las cinco tareas prioritarias (G-01 a G-05) están hechas. Lo que sigue es mejora y no impide entregar.

| Orden | Tarea | Resuelve | Complejidad |
|:-:|---|---|:-:|
| 1 | Mostrar "Sin requisitos" en vez de 100 % | F-05 | Baja |
| 2 | Proteger el código y los campos de la negativa y la aptitud | F-06 | Baja |
| 3 | Validar por completo la configuración de formatos y los tipos de dato | F-08, F-09 | Media |
| 4 | Avisar si queda una firma dibujada sin aceptar | F-10 | Baja |
| 5 | No generar tareas en faenas terminadas y conservar el nombre de quien cerró | G-06, G-07 | Media |
| 6 | Ajustes menores | G-08 a G-10, F-12 a F-18 | Media |
| 7 | Retirar las rutas y tablas sin uso | F-19 | Media |

Ninguna exige cambiar el estilo visual validado: solo agregan avisos o textos con los estilos existentes.

### Fuera del código

| Orden | Tarea | Quién | Resuelve | Complejidad |
|:-:|---|---|---|:-:|
| 1 | Actualizar el servidor publicado a la versión corregida, con respaldo previo | Equipo | F-01 a F-07 y G-01 a G-05 | Baja |
| 2 | Programar el respaldo diario, con copia externa, y el aviso de vencimientos | Equipo | RNF_06, RF_07 | Baja |
| 3 | Configurar el correo del servidor | Equipo | RF_01, RF_07, RF_15 | Baja |
| 4 | Entregar el contenido de los 16 formatos: PTC, TCP, DAS, INC, HAL, CHV, ACU, SVP, ING, AMO, MEN, FOT, HER, ACT, ACR y REN | Clienta | RF_08 | Alta |
| 5 | Entregar la lista de documentos de la base legal | Clienta | RF_07 | Media |
| 6 | Decidir si alguien puede aprobar su propio registro | Clienta | F-11 | Baja |
| 7 | Sesión de usabilidad con 5 personas | Equipo | RNF_07 | Media |
| 8 | Probar en un celular y una tableta reales, incluida la firma con el dedo | Equipo | RNF_09 | Baja |
| 9 | Medir 50 usuarios en el servidor publicado | Equipo | RNF_05 | Media |
| 10 | Cifrar el disco y proteger el panel de administración del servidor | Equipo | RNF_01 | Media |

**Mejora futura:** separar `backend/operacion/` en módulos independientes (RNF_08, complejidad Alta). No cambia nada para quien usa la aplicación.
