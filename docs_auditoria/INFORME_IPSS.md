# Informe de auditoría final · SantiApp

Fecha: 23-12-2026 · Rama `cierre-final`. Auditada la revisión `db17ec8`; actualizado con las correcciones posteriores · Base: informes EA1 y EA2 de esta carpeta.

## Resultado

**No quedan defectos graves conocidos en el código.** La auditoría encontró uno importante, que permitía cambiar el nombre de quien ya había firmado, y cuatro que convenía cerrar antes de entregar. **Los cinco están corregidos** (F-01 a F-04 y F-07). No hay endpoints rotos y el lienzo de firma no acepta firmas vacías.

| | Cumplido | Parcial | Faltante |
|---|:-:|:-:|:-:|
| Funcionales (16) | 14 | 2 | 0 |
| No funcionales (10) | 4 | 5 | 1 |

- **Pendiente en el código:** 3 hallazgos de gravedad media y 11 de gravedad baja.
- **Fuera del código:** el contenido de 16 formatos y la base legal (clienta), la puesta a punto del servidor y las pruebas con personas y equipos reales.
- **Al momento de auditar**, RF_10 y RF_12 estaban en Parcial. Pasaron a Cumplido con las correcciones.

### Alcance

- **Firma:** se evaluó la firma manuscrita dibujada en un `<canvas>`. La firma electrónica, las solicitudes a distancia y el orden de firma de la EA1 (RF_10, criterios 1 y 2) ya no aplican y **no se cuentan como faltantes**.
- **Roles:** se usaron los seis de la pauta vigente que recoge la EA2, no los de la EA1.
- La auditoría no modificó código; las correcciones se hicieron después. Las pruebas usaron bases de datos temporales con datos ficticios.

### Qué se ejecutó, con las correcciones incluidas

| Comprobación | Resultado |
|---|---|
| Pruebas del backend | 330 de 330 |
| Pruebas del frontend | 251 de 251. Durante la auditoría, 2 fallaron con el equipo cargado (F-18) |
| Tipos de TypeScript, migraciones pendientes | Sin errores, ninguna pendiente |
| Recorridos en Edge 159 | Administración 17 de 17, terreno a 360 px 15 de 15 |
| Lienzo de firma en Edge a 360 px | Todas las comprobaciones correctas (ver sección 1.1) |
| Rutas del frontend contra las del backend | Ninguna rota |

Firefox, WebKit, la carga con 50 usuarios y la restauración **no se repitieron**: se citan las mediciones de [docs/pruebas](../docs/pruebas/).

---

## 1. Matriz de trazabilidad

### 1.1 Firma dibujada en canvas

| Aspecto | Estado | Dónde | Evidencia |
|---|---|---|---|
| Se muestra y se dibuja con dedo o mouse | [Cumplido] | `frontend/src/components/campos/FirmaPad.tsx:20-104`, `frontend/src/index.css:474` | Mouse y eventos táctiles simulados a 360 px. Girar la pantalla no borra el trazo |
| No acepta un lienzo vacío (pantalla) | [Cumplido] | `FirmaPad.tsx:72-79` | Vacío o con un solo toque, "Aceptar firma" queda deshabilitado. Un trazo mínimo muestra "La firma es muy corta" |
| No acepta un lienzo vacío (servidor) | [Cumplido] | `backend/operacion/reglas.py:141` (`error_firma`) | Rechaza el PNG transparente, el blanco, el de 2 puntos, un JPEG y un texto |
| Obliga a firmar | [Cumplido] | `reglas.py:178`, `reglas.py:218`; `frontend/src/utils/validacion.ts:71` | Enviar sin aceptar la firma muestra "Falta la firma" |
| Se guarda con el registro y con su trabajador | [Cumplido] | `frontend/src/pages/LlenarFormato.tsx:109`, `backend/operacion/api.py:884-982` | Cada firma viaja como PNG en la misma fila que su trabajador |
| Se puede consultar | [Cumplido] | `frontend/src/components/DetalleRegistro.tsx:18`, `backend/operacion/pdf_registro.py:143` | Visible en el detalle; incrustada en el PDF |
| Detecta cambios en la firma | [Cumplido] | `pdf_registro.py:177-215` | Al alterar la imagen en la base, el registro aparece como no íntegro |
| Conserva quién firmó | [Cumplido] | `backend/operacion/models.py` (`firmantes`), `pdf_registro.py:85` | Editar la ficha después no cambia el registro, y alterar la identidad guardada se detecta (F-01, corregido) |
| Fidelidad del trazo en celular | [Cumplido] | `FirmaPad.tsx` (`ajustar`) | A 360 px y al girar la pantalla se guarda con las proporciones dibujadas (F-07, corregido) |

### 1.2 Requerimientos funcionales

| ID | Estado | Dónde se implementa | Qué falta u observaciones |
|---|---|---|---|
| RF_01 Autenticación | [Cumplido] | `backend/usuarios/acceso_correo.py:72-229`, `backend/usuarios/recuperacion_clave.py:130-210`, `frontend/src/pages/Login.tsx`, `RecuperarClave.tsx`, `RestablecerClave.tsx` | El enlace de recuperación necesita configurar el correo del servidor |
| RF_02 Roles | [Cumplido] | `backend/usuarios/permisos_empresa.py`, `backend/operacion/api.py:103-160` y `752-815`, `frontend/src/auth/permissions.ts:15`, `frontend/src/components/RutaProtegida.tsx` | — |
| RF_03 Multiempresa | [Cumplido] | `backend/usuarios/empresas.py:44-60`, `backend/operacion/api_cierre.py:273`, `frontend/src/pages/Empresas.tsx`, `Dashboard.tsx` | Una empresa sin requisitos figura con 100 % (F-05) |
| RF_04 Usuarios por empresa | [Cumplido] | `backend/usuarios/views.py:68-130`, `backend/usuarios/vinculos_empresa.py:30-95`, `frontend/src/pages/Usuarios.tsx` | — |
| RF_05 Estructura documental | [Cumplido] | `backend/usuarios/models.py:80`, `backend/operacion/api.py:245-296` y `437-516`, `frontend/src/pages/Documentos.tsx:388-397` | — |
| RF_06 Carga de documentos | [Cumplido] | `backend/usuarios/almacenamiento_documental.py:9-129`, `backend/operacion/api.py:519-562`, `frontend/src/utils/archivos.ts` | También acepta DOCX y XLSX |
| RF_07 Requisitos y vencimientos | [Parcial] | `backend/operacion/api_ea3.py:83-300`, `backend/operacion/cumplimiento.py`, `backend/operacion/management/commands/avisar_vencimientos.py`, `frontend/src/pages/Requisitos.tsx` | El código está completo. **Falta** cargar la base legal (clienta), configurar el correo y programar el aviso diario |
| RF_08 Formularios de terreno | [Parcial] | `backend/operacion/semilla_pauta.json`, `backend/operacion/reglas.py`, `backend/operacion/api.py:868-1013`, `frontend/src/pages/LlenarFormato.tsx`, `ConstructorFormato.tsx` | 11 de 27 formatos publicados. **Faltan los campos de 16** en `semilla_pauta.json` (ver sección 3) |
| RF_09 Capacitaciones | [Cumplido] | `backend/operacion/api_capacitacion.py`, `backend/operacion/reglas.py:168` y `297-335`, `frontend/src/pages/Capacitaciones.tsx` | — |
| RF_10 Firma en canvas | [Cumplido] | Ver 1.1 | — |
| RF_11 Panel de cumplimiento | [Cumplido] | `backend/operacion/cumplimiento.py:82-207`, `backend/operacion/api_cierre.py:256-346`, `frontend/src/pages/Dashboard.tsx`, `frontend/src/hooks/usePanelCumplimiento.ts` | Ver F-05 |
| RF_12 Auditoría | [Cumplido] | `backend/operacion/models.py:258-280`, `backend/operacion/migrations/0003_requisitos_calendario_bitacora.py:146`, `backend/operacion/auditoria.py`, `backend/operacion/api_ea3.py:50-76`, `frontend/src/pages/Bitacora.tsx` | — |
| RF_13 Faenas | [Cumplido] | `backend/operacion/api_cierre.py:44-170` y `293`, `backend/operacion/api_ea3.py:311-450`, `frontend/src/pages/Faenas.tsx`, `Calendario.tsx` | — |
| RF_14 Cierre diario | [Cumplido] | `backend/operacion/api_cierre.py:311-425`, `backend/operacion/pdf_registro.py:265`, `frontend/src/pages/CierreDiario.tsx` | Ver F-13 |
| RF_15 Negativa a una tarea | [Cumplido] | `backend/operacion/api_cierre.py:203-237` y `430`, `backend/operacion/avisos.py:15`, `frontend/src/components/ResolverNegativa.tsx` | La alerta en la plataforma funciona; el correo necesita configurar el servidor |
| RF_16 Sin conexión | [Cumplido] | `frontend/src/utils/colaSinConexion.ts`, `copiaLocal.ts`, `cifradoLocal.ts`, `frontend/public/sw.js`, `frontend/src/pages/Pendientes.tsx`, `backend/operacion/horario.py`, `backend/operacion/api.py:893-901` | — |

### 1.3 Requerimientos no funcionales

| ID | Estado | Dónde o evidencia | Qué falta |
|---|---|---|---|
| RNF_01 Cifrado y credenciales | [Parcial] | `backend/config/settings.py:186-196`, `frontend/src/utils/cifradoLocal.ts`. El servidor publicado usa HTTPS con certificado válido | Cifrado del disco del servidor y acceso restringido a su panel de administración |
| RNF_02 Aislamiento | [Cumplido] | `backend/usuarios/test_aislamiento_rnf02.py`: 27 intentos cruzados, 0 accesos | — |
| RNF_03 Integridad | [Cumplido] | `backend/operacion/pdf_registro.py:169-215`, `backend/usuarios/estructura_documental.py:437-455` | — |
| RNF_04 Claves y sesiones | [Cumplido] | `backend/usuarios/validadores.py`, `backend/usuarios/autenticacion.py`, `frontend/src/auth/inactividad.ts:3` | — |
| RNF_05 Rendimiento | [Parcial] | [Medición local](../docs/pruebas/evidencias/carga_50_usuarios.md) con 50 usuarios: 95 % en 1,05 s; panel, 3,8 s como máximo | Medirlo en el servidor publicado |
| RNF_06 Respaldos y disponibilidad | [Parcial] | `scripts/respaldo.sh`, `scripts/restaurar.sh`. Restauración medida: 32 s | Programar el respaldo: hoy el servidor **no tiene ninguno programado**. Guardar copia externa y monitorear |
| RNF_07 Usabilidad | [Faltante] | [Guion](../docs/para_completar/usabilidad_guion.md) y planilla listos | Sesión con 5 personas o más |
| RNF_08 Modularidad y pruebas | [Parcial] | Cobertura: 96 % backend y 88 % de líneas del frontend (meta: 70 %) | `backend/operacion/` reúne formularios, firma, faenas y panel, y se importa mutuamente con `backend/usuarios/` |
| RNF_09 Compatibilidad | [Parcial] | [Detalle](../docs/pruebas/compatibilidad.md): Edge, Firefox y WebKit, de 360 a 1920 px | Un celular y una tableta reales, Chrome y Safari |
| RNF_10 Sin conexión | [Cumplido] | `backend/operacion/tests_etapa6.py`, `frontend/src/test/etapa6.test.tsx`: 100 registros en 40 s, sin pérdidas | — |

---

## 2. Hallazgos técnicos

**Endpoints rotos: ninguno.** Las 49 direcciones del API que usa el frontend existen en `backend/config/urls.py`. Los hallazgos se reprodujeron ejecutando el sistema, salvo los marcados "por lectura".

### Corregidos tras la auditoría

| ID | Gravedad | Problema encontrado | Corrección |
|---|---|---|---|
| F-01 | Alta | Al editar la ficha de un trabajador, los registros que ya había firmado mostraban el nombre y RUT nuevos y seguían figurando como íntegros | El registro guarda nombre, RUT y cargo del momento de la firma, y la huella los cubre. También el nombre de quien valida o resuelve. La bitácora anota los datos anteriores de la ficha. `backend/operacion/models.py`, `pdf_registro.py`, `api.py`, `api_cierre.py`, migración `0009` |
| F-02 | Media | La bitácora no se podía filtrar por empresa en pantalla | Filtro y columna de empresa para el super administrador, también en el archivo exportado. `frontend/src/pages/Bitacora.tsx` |
| F-03 | Media | Una faena recién creada no se ofrecía hasta volver a ingresar | Se ofrecen las faenas que envía el servidor. `frontend/src/pages/LlenarFormato.tsx` |
| F-04 | Media | Cambiar la faena o la capacitación borraba lo escrito y las firmas sin preguntar | Pregunta antes, solo si hay algo escrito. `frontend/src/pages/LlenarFormato.tsx` |
| F-07 | Media | La firma hecha en celular quedaba ensanchada unas 2,6 veces | El lienzo toma las proporciones con que se ve, también al girar el teléfono. `frontend/src/components/campos/FirmaPad.tsx` |

Pruebas nuevas: `backend/operacion/tests_identidad.py` (6) y `frontend/src/test/cierre_auditoria.test.tsx` (5).

**Límite de F-01:** los registros anteriores se completan con la ficha vigente al aplicar la migración. Si una ficha se había editado antes, el nombre original no se puede recuperar. En esos registros la huella no cubre la identidad, porque cambiarla invalidaría los PDF ya entregados.

### Gravedad media

| ID | Hallazgo | Dónde | Evidencia y efecto |
|---|---|---|---|
| F-05 | Una empresa sin requisitos figura con 100 % y en verde | `backend/operacion/cumplimiento.py:182-184` | Una empresa recién creada aparece "Al día" sin tener ningún documento |
| F-06 | La negativa y el "no apto" dependen de un código y un campo que se pueden cambiar | `backend/operacion/api.py:844` y `651`, `backend/operacion/api_cierre.py:430-441`, `frontend/src/utils/formatos.ts:57-58` | Al cambiar el código de la negativa, el trabajador ya no puede registrarla (403), la anterior no se puede resolver (404) y su alerta desaparece. Solo puede hacerlo el super administrador |
| F-08 | El servidor publica formatos mal configurados | `backend/operacion/reglas.py:20-60` | Acepta tipos de campo inexistentes, campos sin identificador, listas sin opciones dentro de tablas y columnas repetidas. Un mínimo con texto produce un error interno. En pantalla se pueden crear columnas de lista sin opciones, porque `frontend/src/utils/constructor.ts` tampoco las revisa |

### Gravedad baja

| ID | Hallazgo | Dónde |
|---|---|---|
| F-09 | Un campo obligatorio se acepta con solo espacios. El servidor además acepta fechas y horas sin sentido ("ayer", "99:99") y la cantidad "nan" | `backend/operacion/reglas.py:63` y `178-212`, `frontend/src/utils/validacion.ts:15` |
| F-10 | Una firma opcional dibujada pero no aceptada se descarta sin aviso. Ocurre con la del supervisor en la negativa | `frontend/src/components/campos/FirmaPad.tsx`, `frontend/src/pages/LlenarFormato.tsx` |
| F-11 | Quien llenó un registro puede aprobarlo. Conviene confirmar con la clienta si es aceptable | `backend/operacion/api.py:985-1013` |
| F-12 | Dos personas podrían validar el mismo registro a la vez: falta el bloqueo que sí tiene la negativa (por lectura) | `backend/operacion/api.py:1000-1008` |
| F-13 | El servidor acepta cerrar un día anterior al inicio de la faena, y la pantalla no permite cerrar un día anterior que se olvidó | `backend/operacion/api_cierre.py:383-387`, `frontend/src/pages/CierreDiario.tsx` |
| F-14 | La dirección de estado `/api/health/` exige sesión (responde 401), así que no sirve para monitorear | `backend/config/views.py:4` |
| F-15 | Si falla la escritura en la bitácora, el error se ignora sin dejar rastro (por lectura) | `backend/operacion/api_ea3.py:41`, `backend/usuarios/acceso_correo.py:242` |
| F-16 | La página publicada no envía cabeceras contra incrustación ni política de contenido, y el contenedor del backend corre como administrador (lo segundo, por lectura) | `frontend/nginx.conf`, `backend/Dockerfile` |
| F-17 | La exportación de la bitácora no neutraliza textos que Excel interpreta como fórmula (por lectura) | `frontend/src/pages/Bitacora.tsx:6-10` |
| F-18 | Una prueba tarda cerca del límite de 5 s y falla con el equipo cargado; arrastra a la siguiente | `frontend/src/pages/flujos.test.tsx` ("crea, configura, publica…") |
| F-19 | Código sin uso: las rutas antiguas `/api/empresas/<id>/departamentos/…`, `usuarios/contexto`, `perfil-profesional`, `auth/sesion` y la tabla `Perfil` | `backend/config/urls.py:33-106`, `backend/usuarios/models.py:11` |

### Límites aceptables

No son defectos, pero conviene conocerlos:
- La identidad del firmante la elige quien llena el formulario. El sistema acepta la misma imagen de firma para varios asistentes y no comprueba de quién es el trazo.
- Después del cierre "completo" se pueden seguir enviando o rechazando registros de ese día. El cierre conserva lo que había al cerrarse.
- La alerta de "no apto" desaparece cuando el prevencionista revisa el registro, y no impide incluir a esa persona en otros formatos.

---

## 3. Plan de cierre priorizado

### En el código

| Orden | Tarea | Resuelve | Complejidad |
|:-:|---|---|:-:|
| 1 | Mostrar "Sin requisitos" en vez de 100 % | F-05 | Baja |
| 2 | Proteger el código y los campos de la negativa, la aptitud y la capacitación | F-06 | Baja |
| 3 | Validar por completo la configuración de formatos y los tipos de dato | F-08, F-09 | Media |
| 4 | Avisar si hay una firma dibujada sin aceptar | F-10 | Baja |
| 5 | Ajustes menores de servidor y pruebas | F-12 a F-18 | Baja |
| 6 | Retirar las rutas y tablas sin uso | F-19 | Media |

Ninguna exige cambiar el estilo visual validado; las tareas 1 y 4 agregan un texto con los estilos existentes.

### Fuera del código

| Orden | Tarea | Quién | Resuelve | Complejidad |
|:-:|---|---|---|:-:|
| 1 | Programar el respaldo diario y el aviso de vencimientos, con copia externa | Equipo | RNF_06, RF_07 | Baja |
| 2 | Configurar el correo del servidor | Equipo | RF_01, RF_07, RF_15 | Baja |
| 3 | Entregar el contenido de los 16 formatos: PTC, TCP, DAS, INC, HAL, CHV, ACU, SVP, ING, AMO, MEN, FOT, HER, ACT, ACR y REN | Clienta | RF_08 | Alta |
| 4 | Entregar la lista de documentos de la base legal | Clienta | RF_07 | Media |
| 5 | Decidir si alguien puede aprobar su propio registro | Clienta | F-11 | Baja |
| 6 | Sesión de usabilidad con 5 personas | Equipo | RNF_07 | Media |
| 7 | Probar en un celular y una tableta reales, incluida la firma con el dedo | Equipo | RNF_09 | Baja |
| 8 | Medir 50 usuarios en el servidor publicado | Equipo | RNF_05 | Media |
| 9 | Cifrar el disco y proteger el panel de administración del servidor | Equipo | RNF_01 | Media |

**Mejora futura:** separar `backend/operacion/` en módulos independientes (RNF_08, complejidad Alta). No cambia nada para quien usa la aplicación.
