# Especificación de Requisitos de Software: Módulo de Convocatorias a Pleno, Subsanaciones y Seguimiento Post-Aprobación

**Código de Especificación:** `specs/003-flujo-mvp/spec.md`  
**Proyecto:** CEISH-ESPOCH Backend  
**Versión:** 1.7.11  
**Estado:** Aprobado  
**Historial:** 2026-10-10 — v1.4.0: alineado con decisiones de Secretaría/Tutor (ver Pendientes por confirmar)  
**Historial:** 2026-10-10 — v1.4.1: RF-ALR renovación cambia a `alerta_renovacion_offsets_dias` [90, 60, 15]; HU-015 EARS 3 usa el parámetro  
**Historial:** 2026-10-27 — v1.5.0: CS-06 plazo dictamen 48 h corridas; CS-07 4 resultados del pleno; CS-08 corrección de decisión; CS-09 asistencia y quórum; CS-11 seguimiento precisión; CS-13 endpoint pendientes — rediseño 27/10/2026
**Historial:** 2026-10-28 — v1.5.1: sección Pendientes de confirmar con el comité añadida  
**Historial:** 2026-11-04 — v1.5.2: RF-ALR.f contrato de `GET /secretaria/pendientes`, detección de las filas VALIDAR, ASIGNAR y REASIGNAR, grupos de plazo en America/Guayaquil y filas omitidas con su motivo (decisiones pendientes de validar con la Secretaría)  
**Historial:** 2026-11-04 — v1.5.3: RF-ALR.f.7 contrato de `GET /evaluations/meetings/next` (tarjeta «Próxima reunión»): estados, inicio del día en America/Guayaquil, protocolos a tratar e `informesATratar` null; pendientes de RF-09 (cierre de reuniones, informes en el orden del día, `protocolCount`) (decisiones pendientes de validar con la Secretaría)
**Historial:** 2026-11-24 — v1.6.0: decisiones de la reunión del 24/11/2026 sobre la resolución del pleno: RF-17 (resultado del pleno por protocolo, carta firmada Anexos 13–16, plazo de 96 h, versiones de la carta y B8), nueva fila «Subir resolución firmada» en RF-ALR.f.8 y ajustes a RF-09.2, RF-14 y RF-ALR.f.6; la matriz de permisos (solo SECRETARIA crea/sube resoluciones) se actualiza en specs/001  
**Historial:** 2026-11-24 — v1.6.1: correcciones de la decisión del 24/11/2026: `SUSPENDIDO` sale de RF-17 (no es resultado del pleno; la suspensión es el Anexo 26, de seguimiento) y se cierran los pendientes 11 a 14 de la Sección 10; Anexo 13 o 14 por tipo de estudio (PET, «Dictamen de aprobación definitiva»); Anexo 12 verificado como carta de exención (PET, índice de anexos, pág. 84); plazo de 96 h desde `fecha_reunion` sin reinicio por corrección (RF-09.4); versión de la carta como entero independiente por protocolo y convocatoria; RF-16 reservado para renovaciones; líneas del Anexo 9 verificadas en `dev`; aprobado con condición → estado 19; SUSPENDIDO solo en Sección III  
**Historial:** 2026-11-24 — v1.6.2: contrato del registro del resultado del pleno (TSK-015-N08) dentro de RF-17.1: endpoint `PATCH /api/evaluations/meetings/:id/protocolos/:convocatoriaProtocoloId/resultado`; permiso `PLENO_RESULTADO_REGISTRAR` solo para SECRETARIA; ventana (no CANCELADA y `fecha_reunion` ≤ hoy en America/Guayaquil, 409 si no); historial append-only `evaluacion.convocatoria_protocolo_resultados` con `motivo_correccion` obligatorio en las correcciones; supuesto de que todas las filas de `convocatoria_protocolos` son Sección II; cierre canónico movido a TSK-015-N16
**Historial:** 2026-11-25 — v1.6.3: forma de la respuesta del registro del resultado del pleno (RF-17.1): `{ data: { convocatoriaProtocoloId, resultado, motivo, observaciones, motivoCorreccion }, statusCode: 200, message }`, envoltura puesta por el `ResponseInterceptor` (main.ts:39); el controlador devuelve el payload plano. Hallazgo para tarea futura: otros endpoints de Meetings ya devuelven su propia envoltura y quedan con `data.data` (ver TSK-015-N08, Riesgo conocido).
**Historial:** 2026-11-25 — v1.6.4: diseño de la carta firmada por versiones (TSK-015-N09) en RF-17.2, RF-17.4 y RF-17.7: tabla `resolucion.cartas_firmadas` (columnas, UNIQUE, índice parcial de vigente), subida en dos pasos con clave generada por el backend y verificación con HeadObject (PDF, ≤ 10 MB), endpoints `upload-url`, `POST cartas`, `GET cartas/vigente` y `GET cartas` con sus permisos y códigos 400/404/409; el Exento (EX) queda fuera de RF-17; `POST /resolutions` pasa a legacy (se retira en TSK-015-N18); lectura restringida de `GET /resolutions/protocol/:id` (TSK-015-N17)
**Historial:** 2026-11-25 — v1.6.5: subsección «Acceso a archivos por clave» en RF-17.6, con las reglas de lectura (TSK-015-N22a, bb1c6dd) y de escritura (TSK-015-N22b, 67b4dec) por prefijo, los códigos 400/401/403/404/409 y los formatos permitidos
**Historial:** 2026-11-26 — v1.6.6: decisiones del Paso 0 de TSK-015-N09 y N13. (a) Servicio compartido de la v2.0 (`VersionSubsanacionService`) y del estado 17/18/19 (`ResultadoResolucionService`); el `POST /resolutions` legacy conserva su comportamiento, incluida la v2.0 del tipo 2, hasta TSK-015-N18. (b) Anexo derivado por el backend de (resultado, tipo de estudio); `anexoCodigo` obligatorio y coincidente. (c) Verificación `%PDF-` por rango con método nuevo en `IStorageService`; borrado best effort del objeto rechazado. (d) Correo por cada carta vigente, también en reemplazos. (e) Campos ocultos al investigador. (f) Regla `CARTA_FIRMADA` (clave de seis segmentos). (g) `SELECT … FOR UPDATE` sobre convocatoria-protocolo y protocolo. Hallazgos sin resolver: `calls.service.ts:483` compara con `APROBADO_CON_CONDICIONES` (plural) y `fecha_reunion` es `date` sin hora (TSK-015-N10).
**Historial:** 2026-11-27 — v1.6.8: el resultado del pleno por protocolo es **calculado e inmutable** (decisión 27/11/2026, reemplaza la decisión 3 de RF-17.1, registro manual por la Secretaría). Regla de combinación de los dictámenes (`resultado_id` 1/2/3), precondición de asignaciones activas completas, cálculo al leer, congelación en la primera carta (`resolucion.cartas_firmadas.resultado`), reemplazos sin recalcular, sin escritura en `convocatoria_protocolos.dictamen_*` ni en el historial, sin migración. N08 (`PATCH …/resultado`) responde 410; bloqueo legacy por versión; contexto N25 con `estadoResultado`, `resultadoCalculado` y `resumenDictamenes` por conteo; el cliente deja de enviar `anexoCodigo`. Corrige la referencia a `determineResolutionType` (`resolutions.service.ts:79-89`).
**Historial:** 2026-11-27 — v1.6.9: la carta firmada se sube solo con la reunión realizada (instante `fecha_reunion` posterior a `NOW()` de la base; sin fecha o futura → 409) y solo si la convocatoria no está `CANCELADA`; una carta por versión evaluada (409 si otra convocatoria de la misma versión ya tiene carta). El contexto de la convocatoria sin carta propia muestra `CONGELADO` y la convocatoria donde se resolvió. Nota: cuando exista N16 (cierre de sesión) se exigirá además `CONCLUIDA`. Comprobado en `ceish_db` (27/11/2026): `fecha_reunion` guarda la hora real; `convocatorias.hora` está vacía en todas las filas.
**Historial:** 2026-11-28 — v1.7.0: solicitudes de documentos en la subsanación de versión mayor (decisión de la usuaria del 28/11/2026; el documento de referencia `decision-solicitud-documentos-v2-2026-11-28` no está en el repositorio). La Secretaría solicita documentos solo en M1 (validación documental inicial) y M2 (carta consolidada `APROBADO_CON_CONDICION`, Anexo 15, que crea la v2.0); cada solicitud se elige de un listbox del catálogo. Nuevos RF-14.2 a RF-14.9 (RF-14.9: verificación del Paso 0 en `ceish_db`, solo lectura, 28/11/2026); pendientes en Secciones 8 y 9; tareas TSK-015-N28 (fase 1) y TSK-015-N29 (diseño) en `tasks-rf15-seguimiento.md`.
**Historial:** 2026-11-28 — v1.7.1: RF-14.10 (asignación de las filas duplicadas de `protocolo_requisitos` a versiones: ganadora, respaldo, guardas, clave con `COALESCE`, restricción única en `versiones_protocolo`, retiro futuro de la tabla de respaldo) y RF-14.11 (`iniciarRecepcion` escribe `version_id`, transaccional e idempotente); se registra la verificación de `ec1234c` (hipótesis del código vacío no confirmada) y la medición de `ceish_test_db`.
**Historial:** 2026-11-28 — v1.7.2: snapshot por versión al crear la v2.0 (RF-14.4, TSK-015-N28-2): la v2.0 recibe sus propias filas de `protocolo_requisitos` y la v1.0 deja de reiniciarse en sitio; hallazgo de la ruta viva de `calls.service.ts` (`triggerCorrectionFlow`) registrado como decisión pendiente.
**Historial:** 2026-11-28 — v1.7.3: lecturas del checklist por versión vigente (`versionActualId`) en `getValidationDetail`, `finalizarRevision`, `verificarRequisitos`, `emitirConstancia`, `findById`, `findByIdForReader`, `findAll`, `GET checklist/:id` y el contexto del asistente (TSK-015-N28-3); subida y actualización hacia un requisito de otra versión responden 409; RF-14.8 pasa a depender de `solicitud_tipo` y se implementa después de N28-4; orden de PR corregido (PR-1 N28-1, PR-2 N28-2, PR-3 N28-3, PR-4 N28-4 a N28-6); NOT NULL de `version_id` sale de N28-3 (tarea futura con consulta previa).
**Historial:** 2026-11-28 — v1.7.4: TSK-015-N28-4 (M2): campo opcional `solicitudes` en `POST …/cartas` (CORREGIR con `requisitoId`, AGREGAR con `tipoDocumentoId`), validado en la transacción de `registrar` (solo con resultado `APROBADO_CON_CONDICION`; al menos una solicitud, regla provisional); columnas de solicitud (migración `2000000000006`) sin `observacion_origen_id` (se difiere a N29); listbox `GET …/cartas/solicitudes-opciones`; guarda RF-14.8 en `submit` y `finalizarRevision`. M1 pasa a TSK-015-N28-4b (después de N28-5) porque reemplaza la vía de texto libre `missingItemsList`. Orden de PR-4 actualizado.
**Historial:** 2026-11-29 — v1.7.5: TSK-015-N28-5 (RF-14.7 materializado como fila espejo en la v2.0, regla del espejo y `esReferencia`). Decisiones de la usuaria del 29/11/2026: (1) la copia se hace en `crearSiguiente`, después de `aplicarSolicitudes`, con filtro `solicitud_tipo IS NULL` y estado APROBADO; (2) la fila espejo bloquea subida, actualización de estado y validación en v>1 (409); (3) `esReferencia` se deriva, sin columna nueva ni migración; (4) el plazo de la v2.0 con `BusinessDayCalculator` sale de N28-5 a tarea propia. Verificado: ninguna restricción única sobre `ruta`, `hash_checksum` ni otras columnas de `recepcion.documentos` en las migraciones ni en la entidad. Revisión posterior (29/11/2026): un APROBADO o NO_APLICA es inmutable en toda versión (409 en v>1; en v1 se mantiene 400 sin cambios); la subida por `requirementCode` responde 409 cuando el código solo existe en otra versión; el hallazgo de vínculo `requisito_id` incompleto queda abierto como [PENDIENTE-DECIDIR].
**Historial:** 2026-11-29 — v1.7.6: TSK-015-N28-5, ajuste final (decisión de la usuaria del 29/11/2026). La inmutabilidad de APROBADO y NO_APLICA aplica solo en v>1 (`esVersionSubsanacion`: versión vigente > 1): 409 con el mensaje propio «El requisito ya fue aprobado en esta versión del protocolo y no admite una nueva subida.». En v1 se restaura el comportamiento anterior a N28-5: 400 con el mensaje previo, exención de los estados 19-21 (`isMultiversion`) y subida sobre APROBADO que degrada a PRESENTADO. La exención 19-21 queda como hallazgo a revisar; `calls.service.ts` no se modifica.
**Historial:** 2026-11-30 — v1.7.7: TSK-015-N28-6, herencia de evaluadores en la v2.0 (decisiones D1 a D10 de la usuaria y respuestas al Paso 0c, 30/11/2026). RF-14.5 se reescribe: copia en estado 5 sin plazo al crear la v2.0; activación (estado 6, plazo y aviso) cuando la recepción de la versión mayor que 1 queda en 10. Nuevos RF-14.12 (activación), RF-14.13 (lista blanca de estados: `submit` y `reassign` solo 6, `submit-risk` 6 y 7; guardas de `my-pending`, condición 2 de la alerta de no agendados y convocatoria legacy) y RF-14.14 (hallazgos). Excepción autorizada: guarda mínima en `calls.service.ts` (`createCall`). Corrige la nota que llamaba «ruta viva» a `triggerCorrectionFlow`. N28-6c (reponer un evaluador omitido) solo se registra.
**Historial:** 2026-11-30 — v1.7.8: se registra TSK-015-N28-6e (RF-14.14, hallazgo 6: `my-pending` no lista el estado 7). Decisión de la usuaria del 30/11/2026: no se cambia en N28-6.  
**Historial:** 2026-11-30 — v1.7.9: RF-14.12, activación de una asignación sin `perfil_id`: el evento va sin `evaluatorProfile` y el correo omite la frase del perfil **[PENDIENTE-CONFIRMAR]**.  
**Historial:** 2026-11-30 — v1.7.10: se registra TSK-015-N28-6f (RF-14.14, hallazgo 9: reasignar una asignación sin `perfil_id` falla). Se corrige la numeración de RF-14.14: el hallazgo de N28-6e, numerado 6 por error en v1.7.8 (duplicado), pasa a 8.  
**Historial:** 2026-11-30 — v1.7.11: pendientes de N28-6 (RF-14.14, hallazgos 10 a 12): `findEvaluatorCandidates` no considera `fecha_inicio`; correos y avisos esperados dentro de la petición en `finalize` y `verify`; fallo intermitente de `fixed-roles-matrix` (400). Solo documentación; no cambia ningún comportamiento.  

---

## 1. Contexto y Objetivo

### 1.1 Contexto
En el flujo operativo del Comité de Ética en Investigación en Seres Humanos de la ESPOCH (CEISH-ESPOCH), la fase técnica posterior a la recepción requiere el agendamiento formal de Convocatorias al Pleno (Ordinaria / Extraordinaria) con numeración correlativa anual atómica (`001-2026`), la estructuración del Orden del Día en 4 secciones reglamentarias, la gestión de observaciones multilínea consolidadas (plazo `plazo_subsanacion_documental_dias`, inicial 30 días; SRS v3.2 decía 15 días hábiles), el ciclo de vida multiversión (v1.0 ➔ v2.0 ➔ v3.0) con inmutabilidad de aprobados (`plazo_condicion_dias`, inicial 30 días hábiles) y la auditoría continua post-aprobación mediante Informes de Inicio de Actividades, Informes Periódicos de Avance (Anexo 18) e Informe Final de Cierre (Anexo 8).

### 1.2 Objetivo
Especificar las reglas operativas, funcionales y de integridad para:
1. El agendamiento de Convocatorias al Pleno con numeración secuencial correlativa anual atómica (`001-2026`), control de las 3 fechas normativas obligatorias, estructuración y clasificación temática del Orden del Día en 4 secciones normativas, generación del PDF oficial integrado y despacho de notificaciones a los miembros.
2. La captura de observaciones multilínea por requisito documental y su notificación en un correo único consolidado (plazo `plazo_subsanacion_documental_dias`).
3. El ciclo de vida multiversión tras dictamen del Pleno "Requiere Subsanación", garantizando inmutabilidad (congelamiento) de requisitos aprobados y asignando `plazo_condicion_dias` (inicial 30 días hábiles) para la subsanación.
4. El control de la agenda de entregables periódicos (Informe de Inicio, Anexo 18 para Avances, Anexo 8 para Cierre Final) con notificaciones parametrizadas por hito, habilitación para agendamiento en Convocatorias al Pleno (Sección III) y periodos de gracia ante incumplimientos.

---

## 2. Usuarios y Roles

| Rol | Descripción | Acciones Principales |
|---|---|---|
| **Investigador Principal** | Docente, estudiante o investigador externo. | Consultar observaciones consolidadas, resometer requisitos observados en v2.0/v3.0 y cargar entregables de seguimiento (Informe de Inicio, Anexo 18 para Avance, Anexo 8 para Cierre Final). |
| **Secretaria CEISH** | Personal administrativo operativo. | Agendar Convocatorias al Pleno con correlativo anual (`001-2026`), registrar las 3 fechas normativas, estructurar los puntos del Orden del Día en sus 4 secciones (Acta anterior, Evaluaciones, Informes de seguimiento, Varios), generar el PDF oficial y enviar correos consolidados. |
| **Presidente CEISH** | Autoridad supervisora del comité. | Autorizar Convocatorias al Pleno, presidir sesiones del Pleno para dictamen de protocolos y conocimiento/pronunciamiento de informes de seguimiento, editar la agenda de entregables post-aprobación y emitir resoluciones finales. |
| **Miembro del Pleno** | Evaluador / Vocal del comité. | Recibir notificación de convocatoria con Orden del Día oficial en PDF y acceder al expediente de evaluación y seguimiento antes de la fecha límite. |

---

## 3. Historias de Usuario

### HU-007: Gestión de Convocatorias, Agendamiento de Sesiones del Pleno y Orden del Día Clasificado
#### 1. Información General
| Campo | Valor |
|---|---|
| **Título** | Gestión de Convocatorias al Pleno, Secuencial Anual Atómico `001-2026`, Orden del Día Clasificado en 4 Secciones, PDF y Notificaciones |
| **ID** | HU-007 |
| **Descripción** | Permite a la Secretaría agendar expedientes para dictamen ético e informes de seguimiento en una Convocatoria a Pleno (Ordinaria o Extraordinaria) con numeración correlativa anual (`001-2026`), registrando obligatoriamente las 3 fechas normativas, generando el PDF del Orden del Día estructurado en 4 secciones y notificando a los miembros del CEISH. |
| **Prioridad** | CRÍTICA |
| **Requisitos origen** | RF-09.1, RF-09.2 |

#### 2. Pruebas de Aceptación (EARS)
1. **Numeración Secuencial Atómica Anual (EARS 1)**: **Cuando** la Secretaría ordene una sesión del Pleno (Ordinaria o Extraordinaria), **el sistema debe** asignar un número secuencial correlativo único por año calendario de la reunión (formato `001-2026`, `002-2026`), garantizando atomicidad y unicidad ante solicitudes concurrentes.
2. **Registro Obligatorio de 3 Fechas Normativas (EARS 2)**: **Cuando** se programe la Convocatoria, **el sistema debe** exigir el registro obligatorio de: `fecha_plazo_normativo` (solo lectura), `fecha_reunion` y `fecha_entrega_evaluacion` (auto-calculada como `fecha_reunion` 23:59 + `entrega_dictamen_horas_tras_sesion` horas corridas, editable), aplicando la validación dura de precedencia `fecha_entrega_evaluacion > fecha_reunion`. — CS-06, rediseño 27/10/2026
3. **Orden del Día Clasificado Temáticamente (EARS 3)**: **Cuando** la Secretaría configure la agenda de la sesión, **el sistema debe** estructurar el Orden del Día en 4 secciones canónicas:
   - **Sección I**: Lectura y aprobación del acta de la sesión anterior (`ACTA_ANTERIOR`).
   - **Sección II**: Evaluación ética y dictamen de protocolos (`EVALUACION_DICTAMEN`: `EVALUACION_INICIAL`, `SUBSANACION`).
   - **Sección III**: Conocimiento, revisión y pronunciamiento de Informes de Seguimiento (`SEGUIMIENTO_INFORMES`: `INFORME_INICIO`, `INFORME_AVANCE`, `INFORME_FIN`).
   - **Sección IV**: Asuntos varios (`ASUNTOS_VARIOS`).
4. **Generación de PDF Oficial y Notificación (EARS 4)**: **Cuando** se confirme el guardado de la Convocatoria, **el sistema debe** generar el PDF oficial del Orden del Día mediante el servicio de plantillas y despachar notificaciones por correo a los miembros convocados.
5. **Resultados del pleno sobre protocolos (EARS 5)**: **Cuando** el pleno delibere sobre un protocolo en Sección II, **el sistema debe** registrar el resultado en `convocatoria_protocolos.dictamen_resultado` con uno de los 4 valores válidos: `APROBADO_DEFINITIVO`, `APROBADO_CON_CONDICION`, `NO_APROBADO` (motivo obligatorio) o `SUSPENDIDO` (motivo obligatorio). Los valores "Requiere modificaciones" y "Diferido" son inválidos. — CS-07, rediseño 27/10/2026
6. **Asistencia y quórum (EARS 6)**: **Cuando** la Secretaría abra la ventana de asistencia, **el sistema debe** mostrar todos los convocados (excluyendo a la Secretaría) para marcado individual (Presente/Excusa/Ausente). **No se puede cerrar la sesión ni generar el acta** hasta que todos estén marcados y haya quórum (más de la mitad de los miembros con voto). — CS-09, rediseño 27/10/2026

---

### HU-013: Observaciones Multilínea y Correo Consolidado de Subsanación
#### 1. Información General
| Campo | Valor |
|---|---|
| **Título** | Registro de Observaciones Multilínea por Requisito y Notificación Única Consolidada |
| **ID** | HU-013 |
| **Descripción** | Permite a la Secretaría ingresar observaciones explicativas multilínea por cada requisito del checklist y enviar un único correo consolidado al Investigador con la lista estructurada, fecha límite según `plazo_subsanacion_documental_dias` (inicial 30 días; SRS v3.2 decía 15 días hábiles) y enlace directo al sistema. |
| **Prioridad** | ALTA |
| **Requisitos origen** | RF-13.1 |

#### 2. Pruebas de Aceptación (EARS)
1. **Captura Multilínea**: **Cuando** la Secretaría marque un requisito como observatorio, **el sistema debe** desplegar un área de texto multilínea sin compresión para redactar los hallazgos.
2. **Consolidación de Notificación**: **Cuando** la Secretaría concluya la auditoría documental, **el sistema debe** enviar un único correo electrónico consolidado al Investigador Principal que contenga la lista formateada (Requisito + Observaciones), la fecha límite según `plazo_subsanacion_documental_dias` y el enlace directo al portal.

---

### HU-014: Ciclo Multiversión (v1.0 ➔ v2.0 ➔ v3.0) e Inmutabilidad de Aprobados
#### 1. Información General
| Campo | Valor |
|---|---|
| **Título** | Generación de Versión Mayor con Congelamiento de Aprobados y Plazo de 30 Días Hábiles |
| **ID** | HU-014 |
| **Descripción** | Gestiona la creación automática de una nueva versión del expediente (v2.0, v3.0) tras dictamen del Pleno "Requiere Subsanación", manteniendo inmutables los documentos previamente validados y otorgando `plazo_condicion_dias` (inicial 30 días hábiles) para corregir únicamente los observados. |
| **Prioridad** | CRÍTICA |
| **Requisitos origen** | RF-14.1 |

#### 2. Pruebas de Aceptación (EARS)
1. **Auto-Generación de Versión Mayor**: **Cuando** el Pleno o Presidente dictaminen "Requiere Subsanación", **el sistema debe** incrementar la versión mayor secuencialmente (v1.0 ➔ v2.0) y asignar un plazo normativo de `plazo_condicion_dias` (inicial 30 días hábiles).
2. **Inmutabilidad y Congelamiento Documental**: **Cuando** se genere la versión v2.0, **el sistema debe** mantener congelados y bloqueados (🔒) los requisitos con estado `APROBADO` o `NO_APLICA`, y resetear únicamente a `NO_PRESENTADO` los observados.
3. **Incremento Dinámico sin Límite Duro**: **Mientras** el Pleno continúe dictaminando "Requiere Subsanación", **el sistema debe** permitir el incremento numérico de versiones (v3.0, v4.0), requiriendo un dictamen explícito de `RECHAZADO` para cerrar el expediente.

---

### HU-015: Agenda de Entregables Periódicos, Informes de Inicio, Avances (Anexo 18), Informe Final (Anexo 8) y Traspaso a Pleno
#### 1. Información General
| Campo | Valor |
|---|---|
| **Título** | Control de Agenda de Entregables, Informes de Inicio, Avance (Anexo 18), Fin (Anexo 8) y Elevación al Pleno |
| **ID** | HU-015 |
| **Descripción** | Pre-llena automáticamente la agenda de entregables post-aprobación (permitiendo edición por Presidencia), notifica según la parametrización del hito, gestiona la carga formal del Informe de Inicio, Informes de Avance (Anexo 18) e Informe Final de Cierre (Anexo 8), y habilita su inclusión en la Convocatoria del Pleno para pronunciamiento oficial. |
| **Prioridad** | ALTA |
| **Requisitos origen** | RF-15.1, RF-15.2, RF-15.3 |

#### 2. Pruebas de Aceptación (EARS)
1. **Pre-llenado de Agenda y Edición por Presidencia**: **Cuando** se confirme la Resolución de Aprobación Ética, **el sistema debe** pre-llenar la agenda de entregables según el tipo de estudio (`catalogos.tipos_estudio`), permitiendo a la Presidencia ajustar libremente la periodicidad antes de emitir la resolución.
2. **Recepción de Entregables de Seguimiento**: **Cuando** el Investigador rinda cuentas post-aprobación, **el sistema debe** recibir el **Informe de Inicio de Actividades**, el **Anexo 18 (Informe de Avance)** y el **Anexo 8 (Informe Final)**.
3. **Disponibilidad para Pleno**: **Cuando** un entregable sea presentado, **el sistema debe** marcar su estado como `PRESENTADO` y dejarlo disponible en la bandeja de selección de la Secretaría para la Sección III del Orden del Día.
4. **Pronunciamiento del Pleno sobre Seguimiento**: **Cuando** el Pleno delibere sobre un informe de seguimiento, **el sistema debe** registrar el pronunciamiento oficial entre 4 desenlaces normativos: `APROBADO`, `OBSERVADO`, `CONVALIDADO` o `CIERRE_DEFINITIVO`.
5. **Alertas Parametrizadas y Período de Gracia**: Las alertas preventivas se rigen por RF-ALR. **Si** la fecha es superada sin entrega, **el sistema debe** cambiar a `VENCIDO`/`SUSPENDIDO`, notificar a la Secretaría según RF-ALR y activar 30 días de gracia.
6. **Informe de Inicio**: **Cuando** se confirme la resolución de aprobación, **el sistema debe** registrar la fecha de inicio del plazo y exigir la entrega del Informe de Inicio dentro de `plazo_informe_inicio_dias` días (inicial 30) desde la fecha de aprobación. Fuente: Secretaría (oct 2026).
7. **Seguimiento Periódico**: La periodicidad se fija por protocolo en la carta de aprobación, editable por Secretaría/Presidencia, no solo por fórmula.
8. **Informe Final**: **Cuando** el plazo del informe final se abra, **el sistema debe** registrar la fecha y exigir la entrega dentro de `plazo_informe_final_dias` días (inicial 60).

---

## 4. Requisitos Funcionales

### RF-09: Gestión de Convocatorias a Sesiones del Pleno y Orden del Día Clasificado
- **RF-09.1**: El sistema debe agendar expedientes en Convocatorias al Pleno (Ordinaria / Extraordinaria) con numeración correlativa anual única (`001-2026`).
  - **Definición de Año del Correlativo**: El año del correlativo corresponde al año calendario de la `fecha_reunion` de la sesión plenaria.
  - **Numeración atómica**: Secuencia correlativa anual con padding de 3 dígitos (`001-2026`, `002-2026`), compartida entre sesiones Ordinarias y Extraordinarias, garantizada bajo concurrencia.
  - **`fecha_reunion`**: fecha y hora seleccionada por la Secretaría.
  - **`fecha_plazo_normativo`**: solo lectura, leída de la versión del protocolo (RF-NORM de specs/001).
  - **`fecha_entrega_evaluacion`**: calculada automáticamente como el fin del día de la `fecha_reunion` (23:59:59 hora America/Guayaquil) más `entrega_dictamen_horas_tras_sesion` horas corridas (inicial 48, parámetro). Ejemplo: sesión el lunes → hasta el miércoles 23:59. Editable por la Secretaría con **validación dura**: `fecha_entrega_evaluacion > fecha_reunion`. Si supera `fecha_plazo_normativo`, advertencia no bloqueante. El parámetro se copia a la convocatoria al crearla; cambiar el parámetro global no altera convocatorias ya creadas. La regla del "jueves previo" de `CallsService` queda **retirada**; ese servicio está deprecado. Las convocatorias ya creadas **no se recalculan**. — Reemplaza a: `fecha_reunion` + `entrega_evaluacion_dias_habiles_tras_reunion` días laborables a las 12:00 — reunión 21/10/2026 / rediseño 27/10/2026
  - **Las 3 fechas** (normativo, reunión, entrega) se registran por protocolo y por versión; la fecha de entrega prevalece sobre la normativa para el evaluador.
- **RF-09.2**: El sistema debe estructurar los puntos del Orden del Día en 4 secciones canónicas:
  - **Sección I (`ACTA_ANTERIOR`)**: Lectura y aprobación del acta anterior.
  - **Sección II (`EVALUACION_DICTAMEN`)**: Evaluación ética y dictamen de protocolos (ítems: `EVALUACION_INICIAL`, `SUBSANACION`). Al deliberar sobre un protocolo, el pleno registra uno de los siguientes 4 resultados en `convocatoria_protocolos.dictamen_resultado`. — Reemplaza a: lista anterior que incluía "Requiere modificaciones" y "Diferido" — rediseño 27/10/2026

    | Resultado | Qué pasa después | ¿Motivo obligatorio? |
    |---|---|---|
    | `APROBADO_DEFINITIVO` | Pasa a "Por emitir resolución" | No |
    | `APROBADO_CON_CONDICION` | La Secretaría envía las observaciones; el investigador tiene 30 días | No |
    | `NO_APROBADO` | Se emite la carta de no aprobación | Sí |
    | `SUSPENDIDO` | El protocolo queda detenido hasta que el pleno lo reactive | Sí |

    > "Requiere modificaciones" y "Diferido" se eliminan como resultados de sesión. **Revocado** no es un resultado de sesión: es un estado al que puede pasar un protocolo suspendido. Si Metodológico y Salud no coincidieron en el riesgo (CS-03/RF-12.2e), el pleno fija el nivel en esta misma sesión y el protocolo sigue a Resolución.
    >
    > **Decisión 24/11/2026** (el registro manual queda superado por la decisión 27/11/2026, v1.6.8: el resultado lo calcula el sistema): el resultado aquí es el que decide el tipo de resolución, el anexo exigido (13 a 16) y el cambio de estado del protocolo; el agregado de los dictámenes individuales solo se muestra como referencia. Ver RF-17.1 a RF-17.5. La fila `SUSPENDIDO` de esta tabla se mantiene, pero `SUSPENDIDO` solo aplica a la Sección III (`SEGUIMIENTO_INFORMES`) y nunca a la Sección II (`EVALUACION_DICTAMEN`); la suspensión es el Anexo 26 (seguimiento) y queda fuera de RF-17.

  - **Sección III (`SEGUIMIENTO_INFORMES`)**: Conocimiento, revisión y pronunciamiento de Informes de Seguimiento (ítems: `INFORME_INICIO`, `INFORME_AVANCE`, `INFORME_FIN`).
  - **Sección IV (`ASUNTOS_VARIOS`)**: Asuntos varios.
- **Criterio EARS (RF-09.1)**: **Cuando** la Secretaría ordene una sesión del pleno, **el sistema debe** registrar obligatoriamente las 3 fechas normativas (con `fecha_entrega_evaluacion` calculada como `fecha_reunion` 23:59 + `entrega_dictamen_horas_tras_sesion` horas corridas), asignar correlativo atómico `001-2026`, estructurar el Orden del Día en 4 secciones, generar el PDF oficial y notificar a los miembros del CEISH. **Cuando** la Secretaría agregue un protocolo a una convocatoria, **el sistema debe** registrar la `fecha_reunion` y la `fecha_entrega_evaluacion` como plazo de las asignaciones activas de ese protocolo. Si lo retira, las asignaciones vuelven a "Pendiente de convocatoria". — CS-06, rediseño 27/10/2026
- **RF-09.3 (Recordatorios de Convocatoria)**: El sistema debe, de forma parametrizable:
  - i) El viernes previo a la sesión, enviar a los pares la lista de protocolos a tratar con sus evaluadores.
  - ii) Recordar a los evaluadores pendientes el día de la sesión por la tarde, el día siguiente por la mañana y 1 hora antes del corte.
  - Al cierre, si un evaluador no entregó, registrar el incumplimiento y notificar a la Secretaría. La Secretaría puede ajustar la fecha de entrega por convocatoria. Aplica RF-ALR.

- **RF-09.4 (Corrección de decisión del pleno)**: Después de cerrar la sesión, si se registró mal lo que acordó el pleno, el sistema debe permitir a `SECRETARIA` corregir el resultado, el nivel de riesgo o el estado del protocolo. — CS-08, rediseño 27/10/2026
  - **Dónde**: en la misma vista de la sesión; no hay pantalla aparte.
  - **Motivo**: obligatorio.
  - **Trazabilidad**: el registro original no se borra ni sobrescribe. La corrección se guarda en una tabla aparte de correcciones por protocolo en la convocatoria: valor anterior, valor nuevo, motivo, usuario y fecha. Queda como nota en el acta y en el recorrido del protocolo.
  - **Notificación**: se notifica al investigador.

- **RF-09.5 (Asistencia y quórum)**: La Secretaría registra la asistencia en una ventana flotante usando la tabla `evaluacion.asistencia_sesiones`. — CS-09, rediseño 27/10/2026

  > **Prerequisito técnico**: corregir que `sesiones.convocatoria_id` sea `varchar` mientras `convocatorias.id` es `uuid`. — Reemplaza a: campo con tipo inconsistente — rediseño 27/10/2026

  - Cada convocado se marca **Presente** (`asistio = true`, `fecha_registro` como hora de llegada), **Excusa** (`excusa_presentada = true`) o **Ausente** (ninguno de los dos).
  - Los convocados salen de la convocatoria. La **Secretaría no vota** y no cuenta para el quórum.
  - **Quórum**: más de la mitad de los miembros con voto (ejemplo: 6 con voto → quórum de 4).
  - **No se puede cerrar la sesión ni generar el acta** si algún convocado no está marcado o si no hay quórum.
  - La lista de asistencia (con horas y excusas) va en el acta.
  - El endpoint de toma de lista va en `MeetingsController`.
  - > Por confirmar: si el PET fija una regla de quórum diferente.

### RF-13: Observaciones Multilínea por Requisito Documental
- **RF-13.1**: El sistema debe habilitar un campo de texto multilínea por cada requisito del checklist durante la auditoría de la Secretaría y consolidar todas las correcciones en una sola notificación.
- **Criterio EARS (RF-13.1)**: **Cuando** la Secretaría concluya la validación documental e ingrese observaciones por ítem, **el sistema debe** consolidar un único correo electrónico para el Investigador Principal con la lista estructurada por documento, la fecha límite según `plazo_subsanacion_documental_dias` y el enlace directo al sistema.

### RF-14: Subsanación de Versión Mayor (Ciclo Multiversión v1.0 ➔ v2.0 ➔ v3.0)
- **RF-14.1**: El sistema debe soportar el ciclo de vida multiversión (v1.0 ➔ v2.0 ➔ v3.0), asignando `plazo_condicion_dias` (inicial 30 días hábiles) por versión, bloqueando documentos aprobados previamente e incrementando el número de versión secuencialmente.
  - **Almacenamiento vs. Presentación**: En BD (`versiones_protocolo`), la versión se almacena como `numero_version` entero secuencial (`1`, `2`, `3`). En presentación se despliega como `v${numero_version}.0` (ej. v1.0, v2.0).
- **Criterio EARS (RF-14.1)**: **Cuando** el pleno registre el resultado `APROBADO_CON_CONDICION` (RF-17.1) y la Secretaría suba el Anexo 15 con las observaciones consolidadas (RF-17.2), **el sistema debe** congelar e inhabilitar los documentos previamente aprobados (🔒), liberar para resometimiento únicamente los observados, asignar `plazo_condicion_dias` (inicial 30 días hábiles) y aumentar la versión mayor a v2.0. El agregado de los dictámenes individuales no dispara la v2.0.
- **RF-14.2 (v1.7.0, momentos de solicitud)**: La Secretaría solo puede solicitar documentos en dos momentos: **M1**, en la validación documental inicial de la versión; **M2**, al subir la carta consolidada firmada con resultado `APROBADO_CON_CONDICION` (Anexo 15, RF-17.2), que crea la v2.0. **Nunca** durante la evaluación.
- **RF-14.3 (v1.7.0, solicitudes)**: Cada solicitud se elige de un listbox con los requisitos del catálogo de la base de datos; no hay texto libre. Tipos: `CORREGIR` (corregir un requisito de la versión anterior) y `AGREGAR` (documentación nueva del catálogo). Pedir un requisito nuevo no es obligatorio. **Entrega M2 (v1.7.4, TSK-015-N28-4)**: `CORREGIR` lleva `requisitoId` (fila de la versión anterior); `AGREGAR` lleva `tipoDocumentoId` (catálogo `catalogos.tipos_documento`, activo, sin `ANEXO_13` a `ANEXO_16`, que son anexos de la carta, RF-17.2). Sin texto libre y sin duplicados en la lista. El listbox es `GET …/cartas/solicitudes-opciones` (mismo permiso que `POST …/cartas`). **[PENDIENTE-CONFIRMAR con la Secretaría, provisional]**: en M2 se exige al menos una solicitud; la regla está en una sola constante.
- **RF-14.4 (v1.7.0, snapshot por versión)**: Al crear la v2.0 el sistema registra, para cada requisito de la versión nueva, si se solicita corregir o agregar. Los requisitos sin solicitud se muestran como «Sin cambios (de la v1)». Las filas de la versión anterior no se modifican. **Decisión de modelo (TSK-015-N28-4)**: columnas en la fila del requisito por versión (`solicitud_tipo`, `solicitud_origen`, `solicitado_por`, `solicitado_en`), no una tabla `solicitudes_documento`: el índice único (protocolo, versión, clave) ya impide dos solicitudes sobre el mismo requisito en una versión. Se reconsidera si N29 necesita varias observaciones por requisito. **v1.7.4**: `observacion_origen_id` **se difiere a N29** (no se crea en N28-4: depende de la tabla de observaciones por requisito que N29 define). Migración `2000000000006`: las cuatro columnas son NULL, sin backfill; `solicitud_tipo` tiene CHECK IN (`CORREGIR`, `AGREGAR`), `solicitud_origen` CHECK IN (`RECEPCION`, `CARTA`), `solicitado_por` es FK a `catalogos.usuarios(id)` sin cascada y `solicitado_en` es `timestamptz`; un CHECK de coherencia exige que las cuatro sean NULL o todas informadas.
- **Criterio EARS (RF-14.4)**: **Cuando** se cree la v2.0, **el sistema debe** registrar para cada requisito de la nueva versión si se solicita corregir o agregar, **y no debe** modificar los requisitos de la versión anterior.
- **Snapshot por versión (v1.7.2, TSK-015-N28-2)**: al crear la v2.0 se copian todas las filas no eliminadas de la versión anterior a la v2.0 (`version_id` nuevo), con `INSERT … SELECT` dentro de la transacción de `crearSiguiente`. Estado: se conservan `APROBADO` y `NO_APLICA`; el resto pasa a `NO_PRESENTADO` **[PENDIENTE-CONFIRMAR con la Secretaría]** (frente a `PENDIENTE`). Las observaciones y `numero_paginas` se copian en las conservadas; en las reiniciadas, `observaciones` queda NULL y `numero_paginas` queda en 0, porque la columna es `NOT NULL DEFAULT 0` **[PENDIENTE-CONFIRMAR]**. Las filas de la v1.0 no reciben UPDATE ni DELETE. `solicitud_tipo` queda NULL hasta TSK-015-N28-4 (v1.7.4).
- **Hallazgo: ruta inactiva fuera del alcance de N28 (corregido en v1.7.7; decisión D3, 30/11/2026)**: `calls.service.ts` (`triggerCorrectionFlow`, `:494-586`, invocada desde `signMinutes` → `finalizeSessionAndProtocols` cuando firman Presidente y Secretaría) solo se dispara si `dictamen_resultado` es `APROBADO_CON_CONDICIONES` o `25` (`:483-486`). Ningún código de `src/` escribe esa columna (el registro manual responde 410 desde v1.6.8) y era NULL en 12 de 12 filas (Paso 0 de N28), así que la ruta **queda inactiva**. Si se activara, crearía su propia versión y reiniciaría en sitio los requisitos de la v1 (`:551-571`), sin pasar por `VersionSubsanacionService`, sin copiar filas y sin heredar evaluadores. **No se toca**; retirarla o migrarla es una tarea aparte.
- **RF-14.5 (v1.7.7, herencia de evaluadores al crear la versión; TSK-015-N28-6a)**: la v2.0 y las siguientes usan los **mismos evaluadores** de la versión anterior (D5). Las asignaciones se copian, no se reutilizan, porque el resultado del pleno se calcula por versión (RF-17.1).
  - **Momento y transacción**: la copia es el último paso de `VersionSubsanacionService.crearSiguiente`, en la **misma transacción** que crea la versión. Vale para sus dos llamadores: la carta firmada Anexo 15 (`POST …/cartas`) y el legacy `POST /resolutions` tipo 2. Un rollback no deja filas copiadas. Caso de uso: `InheritEvaluatorsUseCase` (se adapta; no se crea otro), que recibe el `EntityManager` de la transacción. `crearSiguiente` devuelve los omitidos.
  - **Origen**: asignaciones de la versión anterior en estados 6 (asignada) y 7 (completada), una sola por evaluador (si hay varias, la de `id` mayor). No se copian 5, 8, 26 ni 27. **No hay piso ni meta numérica** (se retira «exactamente 4») ni valores de respaldo para versión o evaluador. Sin asignaciones de origen, no se copia nada y no es error.
  - **Elegibilidad (D2)**: con `findEvaluatorCandidates`. La persona debe ser usuario activo y no eliminado, con rol `EVALUADOR` vigente. Además, si la asignación de origen tiene `perfil_id`, ese perfil debe estar activo para esa persona. El que no cumple **se omite**.
  - **Origen sin `perfil_id` (decisión de la usuaria, 30/11/2026)**: **no se omite** por esa razón. Su elegibilidad se evalúa solo por el usuario (activo, no eliminado, rol `EVALUADOR` vigente) y se copia con `perfil_id` NULL. En `ceish_db` tienen `perfil_id` NULL 11 de 110 asignaciones en estados 6 y 7 (30/11/2026).
  - **Fila copiada (D4, D6)**: estado **5**, que en esta versión significa «heredada, pendiente de activación»; `version_id` de la versión nueva; `perfil_id` y `modalidad_id` del origen; `fecha_limite`, `fecha_limite_ts`, `fecha_limite_revision` y `fecha_confirmacion` en NULL; `es_asignado_anexo_10 = false` (el riesgo no se vuelve a estratificar). Sin resultado, informe ni fecha de entrega real.
  - **Sin plazo ni aviso al evaluador (D1)**: crear la versión o registrar la carta no emite ningún evento ni correo al evaluador y no calcula plazos.
  - **Aviso de omitidos (D2)**: solo a la Secretaría, **después del commit**: log y correo best-effort (`IEmailService.sendHtml`) que indica los omitidos y que la Secretaría debe consultar a la Presidencia el reemplazo (la Presidencia designa; la Secretaría registra). Destinatarios: patrón del aviso de discrepancia de riesgo (`userRepository.find` con `isActive` y rol `SECRETARIA`, que excluye los borrados lógicos). `try/catch` externo y `.catch` por destinatario: un fallo de correo no revierte nada ni cambia la respuesta. Sin omitidos no hay aviso; con rollback no hay aviso. El método de aviso es uno solo, definido junto a `InheritEvaluatorsUseCase`, y lo usan los dos llamadores y la activación.
  - **Contrato**: sin cambios en el payload de `POST …/cartas` ni de `POST /resolutions`; `omitidos` es interno al caso de uso.
- **Criterio EARS (RF-14.5)**: **Cuando** se cree una versión mayor que 1, **el sistema debe** copiar en la misma transacción, en estado 5 y sin plazo, una asignación por cada evaluador elegible con asignación en estado 6 o 7 en la versión anterior, y **no debe** avisar a ningún evaluador. **Si** la asignación de origen no tiene `perfil_id` y la persona es elegible, **el sistema debe** copiarla con `perfil_id` NULL. **Si** alguno no es elegible, **el sistema debe** omitirlo y avisar a la Secretaría después del commit.
- **RF-14.12 (v1.7.7, activación de los heredados; TSK-015-N28-6b)**:
  - **Cuándo (D1)**: la recepción de la versión vigente, con número mayor que 1, queda en **10** (`COMPLETO`) tras la validación de la Secretaría. Vale para las dos vías, `finalizarRevision` y `verificarRequisitos`, con un solo método compartido. No se activa en la v1 ni con la recepción en 11.
  - **Transacción**: el guardado de la recepción en 10 y la activación comparten una sola transacción, que se ejecuta antes del guardado del protocolo y de los correos de recepción. Si falla, la recepción no queda en 10.
  - **Pasos**: (1) bloquear (`FOR UPDATE`) las asignaciones en estado 5 de la versión; (2) volver a comprobar la elegibilidad de RF-14.5: las no elegibles pasan a **8** (archivada); (3) `UPDATE … SET estado_id = 6, fecha_asignacion = NOW(), fecha_limite_revision = <cálculo> WHERE version_id = $v AND estado_id = 5 RETURNING`.
  - **Plazo**: `fecha_limite_revision` con el **mismo cálculo y parámetro** que la asignación de la v1 (`plazo_revision_oficio_dias`, `BusinessDayCalculator`, sin feriados), desde `NOW()` de la base. El cálculo se extrae a una función de dominio que usan las dos rutas; la v1 no cambia de resultado. `fecha_limite` y `fecha_limite_ts` solo si la versión ya tiene una convocatoria `PROGRAMADA` o `EN_CURSO`, como en la v1; si no, NULL.
  - **Fecha de asignación (D8)**: se actualiza al activar; el texto «desde el día de la asignación» queda correcto.
  - **Avisos (después del commit)**: un evento `evaluator.assigned` por cada fila activada, con el mismo payload que `assign-evaluators.use-case.ts:198-251` y el puente existente hacia el correo. Si hubo archivadas, aviso a la Secretaría (RF-14.5). Un fallo de correo no revierte nada.
  - **Asignación sin `perfil_id` (v1.7.9) [PENDIENTE-CONFIRMAR]**: no hay perfil que informar; el evento se emite sin `evaluatorProfile` y el correo omite «bajo el perfil de …». Con perfil, el correo no cambia.
  - **Idempotencia (D9)**: una segunda activación no cambia filas ni envía correos. Si la recepción vuelve a 11 después de activar, las asignaciones siguen en 6.
  - **Estado del protocolo (D7)**: la activación no lo cambia (sigue en 21).
  - **Sin ciclo de módulos**: puerto declarado en `reception/domain/ports`; implementación en `evaluations`, expuesta por un módulo hoja que no importa Protocols ni Reception. El contexto de la transacción es opaco en el puerto.
  - **Datos existentes (D10)**: las v2 anteriores (152, 153, 154, 155, 162 y 164) son datos de prueba; sin relleno ni SQL.
- **Criterio EARS (RF-14.12)**: **Cuando** la recepción de la versión vigente, mayor que 1, quede en 10, **el sistema debe** en una transacción pasar a 6 las heredadas elegibles, fijar su fecha de asignación y su plazo y archivar las no elegibles; y después del commit avisar a cada evaluador activado y, si hubo archivadas, a la Secretaría. **Si** se repite, **no debe** cambiar nada ni enviar correos.
- **RF-14.13 (v1.7.7, guardas; respuestas al Paso 0c, 30/11/2026)**:
  - **Lista blanca de estados**: `POST /evaluations/submit` (borrador y envío) y `POST /evaluations/reassign` **aceptan solo una asignación en estado 6**. `POST /evaluations/peer-assignments/:id/submit-risk` **acepta los estados 6 y 7**. Se rechazan 5, 8, 26 y 27 en las tres rutas. Aplica a toda asignación, de cualquier versión. La comprobación de propiedad sigue primero. En `submit-risk` la comprobación de estado precede a la del Anexo 10 y aplica al modelo canónico (el fallback legacy no tiene estado).
  - **`submit-risk` sobre el estado 7 (decisión de la usuaria, 30/11/2026)**: se acepta porque un evaluador de Anexo 10 puede enviar su dictamen antes que su propuesta de riesgo (el backend no impone el orden; `specs/002` RF-12.2g dice que los dictámenes no se bloquean) y la designación exige la propuesta de todos los activos, incluidos los que están en 7.
  - **Respuestas**: se conservan las que ya existían (`submit` sobre 7: 400 «Esta evaluación ya ha sido enviada anteriormente.»; `submit-risk` sobre 26 o 27: 400 «Esta asignación ha sido reasignada y ya no está vigente.»; `reassign` sobre 7: 409 «No se puede reasignar una evaluación que ya fue enviada.»). Los demás rechazos responden **409**: estado 5 en las tres rutas, «La asignación todavía no está activa: la versión del protocolo no ha ingresado a evaluación.»; estado 8 en las tres rutas y estados 26 y 27 en `submit` y `reassign`, «La asignación no está vigente.».
  - **`my-pending`**: deja de incluir el estado 5.
  - **Alerta de no agendados** (`findAssignedVersionsWithoutScheduledMeeting`): la recepción en 10 se exige **solo para la condición 2** (plazo normativo): con otro estado o sin recepción, la consulta no entrega la fecha de recepción y la condición 2 no se evalúa. La condición 1 (plazo de evaluación vencido) y las versiones que devuelve la consulta no cambian. Acota `specs/002` RF-12.7 d.
  - **Convocatoria legacy** (`POST /evaluations/calls`, `createCall`): su actualización de `fecha_limite` actúa solo sobre asignaciones en estado 6, como la ruta canónica. **Excepción autorizada por la usuaria (30/11/2026)** a la regla de no modificar `calls.service.ts`; limitada a ese filtro. `triggerCorrectionFlow` no se toca.
- **Criterio EARS (RF-14.13)**: **Si** se intenta enviar un dictamen o una reasignación sobre una asignación que no está en estado 6, o una propuesta de riesgo sobre una asignación en estado 5, 8, 26 o 27, **el sistema debe** rechazarlo con la respuesta indicada y **no debe** modificar la asignación ni registrar la propuesta. **Cuando** un evaluador de Anexo 10 envíe su propuesta de riesgo con la asignación en estado 6 o 7, **el sistema debe** aceptarla si cumple las demás reglas.
- **RF-14.14 (v1.7.7, hallazgos de N28-6; ninguno se corrige en esta tarea)**:
  1. **`verificarRequisitos` sin RF-14.8**: esa vía puede dejar la recepción en 10 sin la guarda de RF-14.8 ni la comprobación de documentos validados, y ninguna de las dos vías comprueba el estado previo de la recepción. La activación se engancha igualmente en ambas. Tarea aparte: TSK-015-N28-6d.
  2. **Rol vencido**: el patrón de destinatarios `userRepository.find` no filtra `usuarios_roles.fecha_fin`. `findByRoleCodes` (`user.typeorm.repository.ts:103-121`) tampoco, ni excluye `eliminado_en`; no se modifica.
  3. **Versión con un evaluador omitido (N28-6c)**: `completion-status` y `recalculate-status` exigen exactamente 4 asignaciones activas (`submit-evaluation.use-case.ts:46`) y riesgo designado; `POST …/assign` responde `ALREADY_ASSIGNED` si quedan heredadas en 5 o 6. El paso automático a 14 al enviar el último dictamen (`evaluations.service.ts:767-784`) no cuenta asignaciones. Si se omiten todos, el pleno queda `PENDIENTE`.
  4. **Estado 21 (D7)**: el protocolo sigue en 21 tras activar. Que la v2.0 llegue al pleno desde ese estado **no está verificado**; lo prueba N28-8.
  5. **Riesgo sin designar**: ni cartas, ni convocatorias, ni resoluciones exigen riesgo designado antes de crear la v2.0. Si la v1.0 no lo designó, la v2.0 no puede designarlo (Anexo 10 en false).
  6. **Texto del correo**: con Anexo 10 en false, el oficio dice que no debe diligenciar el Anexo 10, también a perfiles que lo diligenciaron en la v1.0.
  7. **Convocatorias sin recepción 10**: `createCall` sigue sin exigir recepción 10 ni plazo vencido. La ruta canónica no exige recepción 10 (solo plazo vencido), así que una versión activada puede agendarse aunque su recepción haya vuelto a 11.
  8. **`my-pending` sin el estado 7 (N28-6e)**: `GET /evaluations/peer-assignments/my-pending` lista las asignaciones de Anexo 10 solo en estado 6, y `submit-risk` acepta 6 y 7 (RF-14.13). Un evaluador de Anexo 10 que envió su dictamen antes de proponer el riesgo no ve esa asignación en la lista. El estado 7 tampoco se listaba antes de N28-6a. Decisión de la usuaria (30/11/2026): no se cambia en N28-6; tarea aparte TSK-015-N28-6e.
  9. **Reasignar sin `perfil_id` (N28-6f)**: `POST /evaluations/reassign` sobre una asignación en estado 6 sin `perfil_id` responde 400 («No se pudo determinar el perfil del evaluador saliente…»), porque `requireProfileEnum` (`reassign-evaluator.use-case.ts:159`) necesita el nombre del perfil. Es anterior a N28-6: la misma comprobación está en `dev` y afecta a asignaciones de la v1. En `ceish_db`, 11 de 110 asignaciones en estados 6 y 7 no tienen `perfil_id` (medición del 30/11/2026). La herencia las copia sin perfil y la activación las pasa a 6. Verificado leyendo el código, no ejecutado. Tarea aparte TSK-015-N28-6f; no se corrige en N28-6.
  10. **`fecha_inicio` fuera de la elegibilidad (v1.7.11)**: verificado leyendo el código, no ejecutado. No se corrige en N28-6.
      - `findEvaluatorCandidates` (`evaluation.typeorm.repository.ts:589-598`) filtra sobre `usuarios_roles` (`ur`) solo `ur.usuario_id = u.id` (`:593`) y `ur.fecha_fin IS NULL OR ur.fecha_fin > NOW()` (`:597`). **No filtra `ur.fecha_inicio`.** `usuarios_roles` no declara columnas `activo` ni `eliminado_en` (`user-role.entity.orm.ts:3-32`; `script.sql:56-65`): esas dos condiciones se aplican al rol (`r.activo`, `r.eliminado_en`, `:595-596`) y a la persona (`u.activo`, `u.eliminado_en`, `:588`).
      - `PermissionsGuard` (`permissions.guard.ts:65-75`) exige `r.activo`, `r.eliminado_en IS NULL` (`:68-69`), `p.eliminado_en IS NULL` (`:72`), `ur.fecha_inicio IS NULL OR ur.fecha_inicio <= NOW()` (`:74`) y `ur.fecha_fin IS NULL OR ur.fecha_fin >= NOW()` (`:75`). El límite de `fecha_fin` también difiere (`>=` frente a `>`). Guarda los permisos en caché 5 minutos (`:25`, `:56-85`).
      - La consulta la usan la asignación (`assign-evaluators.use-case.ts:158`), la copia (`inherit-evaluators.use-case.ts:90`) y la activación (`activate-inherited-evaluators.use-case.ts:97`).
      - Consecuencia por lectura: una fila de rol `EVALUADOR` con `fecha_inicio` futura y `fecha_fin` nula o futura da `hasEvaluatorRole` verdadero, así que `omissionReason` (`inherit-evaluators.use-case.ts:193-206`) no omite a esa persona por el rol: si además está activa y su perfil está activo, se copia en 5 y puede activarse en 6, mientras `PermissionsGuard` no cuenta los permisos de esa fila hasta la fecha de inicio. La API admite `validFrom` (`assign-user-roles.dto.ts:26-28`) y lo guarda en `fecha_inicio` (`users.service.ts:473`, `:486-501`).
      - **Hipótesis, no confirmada**: que esto ocurra con datos reales. No se midió cuántas filas tienen `fecha_inicio` futura ni se ejecutó el caso; tampoco si la persona recibiría 403 (depende de que otro rol vigente no le dé el permiso).
  11. **Correos y avisos esperados dentro de la petición (v1.7.11)**: `POST …/finalize` (`finalizarRevision`, `reception.service.ts:286-475`) y `PATCH …/verify` (`verificarRequisitos`, `:762-870`). Verificado leyendo el código; **tiempos: NO EJECUTADO**. «Se espera» significa que hay `await` antes de responder. El adaptador de correo registrado es `ResendEmailAdapter` (`notifications.module.ts:11-14`); en las líneas de envío (`resend-email.adapter.ts:186-308`, `:535-554`) no fija un tiempo límite, y con `EMAIL_ENABLED=false` no envía (`:30-38`). No se corrige en N28-6.

      | Operación | `finalize` | `verify` | ¿Se espera? | Respecto del commit | Por evaluador |
      |---|---|---|---|---|---|
      | Guardar recepción en 10 y activar heredados (solo versión > 1) | `:384` → `:114-123` | `:841` → `:114-123` | Sí | Dentro de la transacción | Número fijo de consultas: bloqueo, elegibilidad, archivado si hay no elegibles, `NOW()`, fecha de convocatoria y `UPDATE` (`activate-inherited-evaluators.use-case.ts:86-154`) |
      | `notice.send()` (solo versión > 1) | `:124` | `:124` | Sí | Después del commit; antes de guardar el protocolo (`:125`) | Recorre las filas activadas en secuencia (`activate-inherited-evaluators.use-case.ts:196-205`) |
      | Datos del aviso (`findEnrichmentInfo`) | vía `notice.send()` | vía `notice.send()` | Sí | Después del commit | 1 consulta por evaluador activado (`assign-evaluators.use-case.ts:78`) |
      | Evento `evaluator.assigned` y su correo | vía `notice.send()` | vía `notice.send()` | **No**: `emit` es síncrono (`assign-evaluators.use-case.ts:95`) y el puente no espera al mailer (`inherited-evaluators-activation.module.ts:32`) | Se inicia después del commit; puede terminar después de la respuesta | 1 correo HTML por evaluador activado, si hay correo de destino (`mailer-notification.adapter.ts:47-52`, `:129`); **sin PDF** |
      | Aviso de omitidos a la Secretaría (solo si hay omitidos) | `activate-inherited-evaluators.use-case.ts:206` | igual | Sí, incluido cada envío | Después del commit | No depende del número de activados: 2 consultas y 1 envío en secuencia por usuario de Secretaría (`inherit-evaluators.use-case.ts:136`, `:144-181`) |
      | PDF de la constancia (`generateReceptionCertificate`) | `:407-419` | No se genera | Sí | Después de guardar la recepción | 1 por petición completa de `finalize`, no por evaluador |
      | Correo de recepción completa al investigador (con el PDF) | `:421-429` | No se envía | Sí (un fallo se captura) | Después de guardar la recepción | No depende de los evaluadores |
      | Aviso a la Presidencia | `:432-437` | No se envía | Sí (un fallo se captura) | Después de guardar la recepción | No depende de los evaluadores |
      | Correo de recepción incompleta (recepción 11) | `:457-465` | No se envía (`:859-867`) | Sí (un fallo se captura) | Después de `save` (`:454`); sin activación | — |
      | Registro de auditoría (`@Audit`, `reception.controller.ts:93`, `:107`) | sí | sí | **No**: `tap(async …)` no retiene la respuesta (`audit.interceptor.ts:45-64`) | Después de que el servicio responde | — |

      - En la versión 1 no hay transacción de activación ni `notice.send()` (`reception.service.ts:110-112`). Con recepción completa, `finalize` genera el PDF y espera los dos correos en cualquier versión; `verify` no envía correos propios.
      - En la generación del PDF y en los correos esperados no se midió la duración ni el efecto de un proveedor lento: NO EJECUTADO.
  12. **`fixed-roles-matrix` con un 400 intermitente (v1.7.11)**: según la medición entregada por la usuaria (30/11/2026; no ejecutada en esta tarea y sin salida en el repositorio), la suite devolvió un 400 una vez en una corrida completa de 662 pruebas. No se reprodujo en 3 corridas aisladas (82/82) ni en otras 2 corridas completas. Según la salida de la corrida entregada por la usuaria (no ejecutada en esta tarea), falló `TSK-001.1b` › `updateUserRoles` › «permite reasignar SECRETARIA a la misma titular»: `expect(res.status).toBe(200)` recibió 400 en `fixed-roles-matrix.e2e-spec.ts:1348`. La prueba modifica `usuarios_roles.fecha_fin` del usuario 30 antes de la petición (`:1335-1338`) y lo restaura después (`:1350-1353`). Falta el cuerpo de la respuesta 400. **Hipótesis SIN CONFIRMAR**: uso simultáneo de `ceish_test_db` durante las mediciones. Es un hallazgo distinto del 403 de `reassign` de la suite de herencia (notas de TSK-015-N28-6a y 6b en `tasks-rf15-seguimiento.md`); no se ha demostrado relación entre ambos. No se corrige en N28-6.
- **RF-14.6 (v1.7.0, plazo de la v2.0) [PROPUESTA]**: El plazo de la v2.0 es `plazo_condicion_dias` (hoy 30 días hábiles; PET Anexo 15), leído como parámetro separado de `plazo_subsanacion_documental_dias`, por si el plazo documental pasa a 15 días (PET 4.1.4). Al vencer, la versión deja de ser subsanable y pasa a no aprobado o archivado (indicación de la usuaria, según PET 4.2.4; **pendiente de verificar el texto del PET** antes de implementar).
- **RF-14.7 (v1.7.0; materialización, regla del espejo y `esReferencia` en v1.7.5, decisión de la usuaria del 29/11/2026)**: un requisito de la v2.0 heredado de la v1.0, sin solicitud y en estado APROBADO, conserva el documento de la v1.0 como referencia: se crea en `recepcion.documentos` una fila nueva con `version_id` de la v2.0 y la misma clave de almacenamiento (no se copia el objeto en S3). La fila se crea en la misma transacción que la v2.0, con `INSERT … SELECT` después de `aplicarSolicitudes` y solo para requisitos con `solicitud_tipo IS NULL`: una fila CORREGIR nunca recibe documento copiado. El documento origen es el de `id` mayor entre los de la fila de la v1.0 con la misma clave (`COALESCE(NULLIF(btrim(codigo_requisito),''), nombre_requisito)`) y `version_id` NULL o el de la v1.0. Se copian `protocolo_id`, `ruta`, `nombre_archivo`, `hash_checksum`, `tamaño_bytes`, `numero_hojas`, `es_confidencial`, `tipo_documento_id`, `validado_secretaria`, `subido_por` y `creado_en`; no es una subida nueva y la v1.0 no recibe UPDATE ni DELETE. **Regla del espejo** (v>1, sin solicitud, APROBADO o NO_APLICA): `uploadDocument` (por `requirementId` o por `requirementCode`), `updateRequirementStatus` y `validateDocument` responden 409 en español. Las demás filas de la versión vigente admiten subida. **Inmutabilidad de APROBADO y NO_APLICA**: en v>1, una fila solicitada que ya quedó APROBADO o NO_APLICA también responde 409 a `uploadDocument`; en v1 la respuesta sigue siendo 400 (contrato existente). **`esReferencia`** (campo aditivo de cada ítem de `getValidationDetail`): verdadero solo en un espejo con documento enlazado por `requisito_id`; no requiere columna ni migración. `StorageKeyAccessPolicy` no cambia de regla: la descarga por la clave copiada sigue permitida para el protocolo. Fuera de esta versión: plazo de la v2.0 (tarea propia), vencimiento y archivo.
- **RF-14.8 (v1.7.0, guardas; v1.7.4: se implementa en TSK-015-N28-4)**: No se puede enviar (`submit`) ni finalizar la revisión de la v2.0 mientras haya requisitos con `solicitud_tipo` no nulo (`CORREGIR` o `AGREGAR`, columna de RF-14.4) de la versión vigente sin documento de esa versión (409, mensaje en español). Condición: fila de `protocolo_requisitos` de la versión vigente (`protocolos.version_actual_id`), no eliminada, con `solicitud_tipo` no nulo, y sin fila en `recepcion.documentos` con `requisito_id` = esa fila y `version_id` = la versión de la fila. **No exige que el documento esté validado.** Mensaje: «Hay requisitos solicitados por la Secretaría sin documento en la versión vigente: <nombres>.». Se aplica en `submit` (con el mismo `NOT EXISTS` dentro del UPDATE de `submitActiveReception`, y una comprobación previa para el mensaje) y en `finalizarRevision`. No existen estados `SOLICITADO_*`; la solicitud es una columna de la fila del requisito por versión.
- **Lecturas por versión (v1.7.3, TSK-015-N28-3)**: el checklist se lee solo de la versión vigente (`protocolos.version_actual_id`) en `getValidationDetail`, `finalizarRevision`, `verificarRequisitos`, `emitirConstancia`, `findById`, `findByIdForReader`, `findAll`, `GET checklist/:id` y el contexto del asistente. No hay parámetro de versión en el endpoint. Subir un documento o actualizar un requisito que no pertenece a la versión vigente responde 409 con el mensaje «El requisito no pertenece a la versión vigente del protocolo.». `validateDocument` no cambia. Los documentos sin `version_id` siguen sin mostrarse (no cambia lo que se ve). **Hallazgo (no implementado, tarea aparte con consulta)**: posible relleno de `version_id` desde `requisito_id` para 84 documentos; la cifra no está verificada. **Hallazgos no corregidos**: el certificado de `finalizarRevision` sale con `version: 1` fijo; un protocolo con v2 sin filas muestra checklist vacío y lista todos los requisitos como faltantes. **NOT NULL de `version_id`** sale de N28-3: tarea futura con consulta previa, y antes hay que corregir los inserts de `test/resolutions-legacy-v1-v3.e2e-spec.ts:163-164`.
- **RF-14.9 (v1.7.0, verificado en Paso 0 de TSK-015-N28, 28/11/2026, solo lectura en `ceish_db`, sin datos personales)**:
  - **Catálogo**: no existe un requisito «carta de respuesta». Lo más cercano son `ANEXO_15` (id 50, «Respuesta de estudio aprobado con condición») y `ANEXO_16` (id 51, «Respuesta de estudio no aprobado»): son anexos de la carta firmada (RF-17.2), no requisitos del protocolo, y no aparecen en `catalogos.tipo_documento_estudio`.
  - **Obligatorios por tipo de estudio** (`catalogos.tipo_documento_estudio`, 51 filas, todas `obligatorio = true`): Observacional (5) 13; Intervención (6) 16; Ensayo Clínico (7) 20; Exento de Revisión (8) 2.
  - **Parámetros** (`sistema.parametros_sistema`): `plazo_subsanacion_documental_dias` = 30; `plazo_condicion_dias` = 30; `plazo_revision_oficio_dias` = 8. Lectura en código: `protocol-deadline.service.ts:35-41` (`getSubmissionDias`, `getCondicionDias`) sobre `SystemParamsService.get` (`system-params.service.ts:124`, caché en `:112-125`). Consumidores: documental, `reception.service.ts:345-346` y `:692`; condición, `version-subsanacion.service.ts:37` y `:47`, `evaluations.service.ts:730` y `:735`, `calls.service.ts:521`.
  - **Hallazgo (cálculo de días)**: `protocol-deadline.service.ts` tiene un `addBusinessDays` propio; AGENTS.md exige `BusinessDayCalculator`. Ya registrado en la pregunta 9 de TSK-015-N13.
  - **`public.protocolo_requisitos`**: no tiene `version_id`; solo tiene índice por PK (sin índice único por protocolo y código); FK `protocolo_id` → `protocolos(id)`; `estado` con enum `protocolo_requisitos_estado_enum` (default `NO_PRESENTADO`). Filas: 1 583 (todas activas) en 132 protocolos. **140 pares (protocolo, `codigo_requisito`) tienen más de una fila**: asignar esas filas a versiones es **bloqueante** para N28-1. `versiones_protocolo`: 154 filas en 148 protocolos.
  - **`recepcion.documentos`**: 536 filas, 332 con `requisito_id`; tiene `version_id` y `validado_secretaria`.
  - **Resultado de la evaluación (decide el diseño de N29)**: `evaluacion.evaluaciones.resultado_id` apunta a `catalogos.dictamenes_evaluador` (1 APROBADO, 2 APROBADO_CON_OBSERVACIONES, 3 RECHAZADO). Las observaciones son **texto libre** en `evaluacion.evaluaciones.observaciones` (42 de 42 evaluaciones con texto) **y** archivo (`ruta_informe_pdf`, 42 de 42; `ruta_pdf`, 41 de 42). Ninguna observación se vincula a un requisito. Resultados: 19 APROBADO, 18 APROBADO_CON_OBSERVACIONES, 5 sin resultado. El dictamen del pleno no tiene datos: `evaluacion.convocatoria_protocolos.dictamen_resultado` es NULL en 12 de 12 filas y `evaluacion.convocatoria_protocolo_resultados` tiene 0 filas.
  - **Creación de la v2.0** (`version-subsanacion.service.ts:26-68`, `crearSiguiente`): versión nueva en estado 21 (`:46`); protocolo a 21 (`:57`); recepción nueva con `ProtocolStatus.INICIADO` = 9 (`:61-68`; `protocol-status.enum.ts:2`). **Hallazgo**: el paso 4 (`:70-83`) pone en `NO_PRESENTADO` los requisitos del protocolo que no estén APROBADO ni NO_APLICA, **sin filtrar por versión**: hoy modifica la versión anterior en sitio. N28-2 lo reemplaza.
  - **`InheritEvaluatorsUseCase`** (`inherit-evaluators.use-case.ts:25`): registrado en `evaluations.module.ts:246-248` y `:276`; sin llamadas en código de producción (solo su spec). Su comentario dice «4 evaluadores».
  - **Discrepancia de plazo** (ver Sección 8): 30 en BD y código; 15 días laborables en PET 4.1.4, SRS y UC-02.

- **RF-14.10 (v1.7.1, asignación de filas duplicadas y clave única; TSK-015-N28-1)**: decisiones de la usuaria del 28/11/2026, aplicadas en la migración de PR-1:
  1. **Ganadora por (protocolo, clave)**: primero la fila cuyo nombre existe en `catalogos.tipos_documento.nombre`; después la de estado más avanzado; después el `id` menor. Los 4 pares `PRESENTADO` sin documentos (protocolos 29, 30, 68 y 69) se conservan según esta regla y se listan en el informe de PR-1.
  2. **Perdedoras**: se copian a `public.protocolo_requisitos_respaldo_n28` y después se eliminan con DELETE real. Si una perdedora tiene filas en `recepcion.documentos.requisito_id`, la migración aborta (guarda).
  3. **Protocolos 152, 153, 154, 155, 162 y 164**: sin copias de la versión 2; solo se asigna `version_id` de la versión 1.
  4. **Clave**: `codigo_requisito`; si está vacío, `nombre_requisito`. Se expresa como `COALESCE(NULLIF(btrim(codigo_requisito), ''), nombre_requisito)`.
  5. **Tabla de respaldo** `public.protocolo_requisitos_respaldo_n28` (aditiva). **Retiro futuro**: se elimina en una tarea aparte cuando la migración quede validada en `ceish_db`.
  6. **Restricción única** `(protocolo_id, numero_version)` en `versiones_protocolo`, con guarda de duplicados previa a la restricción.
  7. **Documentos**: N28-1 **no modifica** `recepcion.documentos` (decisión de la usuaria del 28/11/2026, que retira la vinculación a la versión 1 de la versión anterior de este texto). Los documentos conservan su `version_id`; no se hace backfill de documentos.
  - **Índice único** de `protocolo_requisitos`: `(protocolo_id, version_id, COALESCE(NULLIF(btrim(codigo_requisito), ''), nombre_requisito))`. Sustituye a `(protocolo_id, version_id, codigo_requisito)` de N28-1 original, porque 106 filas tienen código vacío y el índice sobre la columna dejaría pasar sus duplicados.
  - **Orden de entrega**: PR-1 (N28-1) → PR-2 (N28-2) → PR-3 (N28-3: lecturas por versión y subida, RF-14.8 excluido) → PR-4 (v1.7.4: N28-4 → N28-5 (RF-14.7 y política de subida) → N28-6); N28-4b (M1, después de N28-5); N28-7 y N28-8 después. Numeración alineada en v1.7.3.
  - **Cifras de referencia (`ceish_db`, Paso 0, 28/11/2026)**: 1 583 filas → 1 454 (129 eliminadas); 129 filas en el respaldo; 106 filas con código vacío sin cambio; documentos 536 totales y 332 con requisito sin cambio; 57 filas en los 6 protocolos con versión 2 sin cambio.
  - **Medición en `ceish_test_db` (solo lectura, 28/11/2026)**: 1 455 filas en 119 protocolos; 140 pares (protocolo, código) y 129 pares (protocolo, clave); 106 filas con código vacío; 464 documentos (260 con requisito, 176 con `version_id`); 140 versiones en 135 protocolos; versión 2 en los protocolos 152, 153, 154, 155 y 162. **Estas cifras no coinciden con `ceish_db`**: el resultado esperado en `ceish_test_db` se recalcula en la verificación de PR-1 y no se asume 1 454. **Verificación en transacción revertida (28/11/2026, sin persistir)**: antes 1 455 filas; tras `up()` 1 326 = 1 455 − 129 perdedoras (todas de grupos de dos filas, ninguna con documentos); respaldo 129; grupos duplicados por clave 0; código vacío 106 sin cambio; documentos 464 sin cambio, filas de los 6 protocolos 57 sin cambio. Una segunda ejecución no tiene efecto. `down()` restaura 1 455 filas y conserva el respaldo;  Medición tras aplicar la migración en `ceish_test_db` (28/11/2026, SELECT de verificación): 1 455 → 1 326 filas (= 1 455 − 129 perdedoras), 129 en el respaldo, 0 grupos duplicados por clave y versión, 0 filas sin `version_id`, 106 de código vacío sin cambio, documentos 464 / 260 con requisito / 176 con versión sin cambio, 57 filas en los 6 protocolos sin cambio; índice, restricción única y FK creados; los 4 pares PRESENTADO conservan la ganadora. **Prueba (a) con duplicados sintéticos `ZZ_TEST_`: NO HECHA.** La migración se probó sobre datos reales con 129 grupos, incluidos 16 pares con nombre distinto y 4 pares con estado distinto (pares perdedora–ganadora medidos sobre `protocolo_requisitos_respaldo_n28`). **Re-verificación (28/11/2026, transacción revertida)**: down → up → up sobre `ceish_test_db` con las mismas cifras: tras `down()` 1 455 filas y respaldo intacto; tras `up()` 1 326 filas, 0 grupos duplicados, documentos 464 / 260 / 176 sin cambio en cada paso; segunda `up()` sin efecto.
  - **Hipótesis de `git show ec1234c` (código vacío): NO CONFIRMADA.** El commit sustituye el código fijo por `doc.codigoAnexo` en `requirements.service.ts`, y si está vacío asigna el respaldo `REQ_<id>`; esa ruta no escribe códigos vacíos. El origen de las 106 filas queda sin establecer.
  - **Contradicción con la spec (resuelta en v1.7.1)**: el índice `(protocolo_id, version_id, codigo_requisito)` de N28-1 original se sustituye por la expresión `COALESCE` anterior.
- **RF-14.11 (v1.7.1, `iniciarRecepcion`; TSK-015-N28-1)**: `iniciarRecepcion` escribe `version_id` en las filas del checklist. Es transaccional: bloquea la versión con `SELECT … FOR UPDATE`; si el insert de la versión choca con la restricción única, el error 23505 se convierte en el mismo 409. **Contrato sin cambios** (decisión de la usuaria, 28/11/2026): una segunda llamada secuencial sigue devolviendo el `ConflictException` (409) de hoy; en la carrera el perdedor recibe ese mismo error y no se crean filas duplicadas (una sola recepción y un solo lote de filas). No cambia los lectores ni el reset: eso es N28-2 y N28-3.
- **Tabla de respaldo y retiro**: `public.protocolo_requisitos_respaldo_n28` se crea en PR-1 y se retira en una tarea futura, cuando la migración esté validada en `ceish_db`.

### RF-15: Informes de Inicio, Avance (Anexo 18), Fin (Anexo 8), Agenda de Entregables y Seguimiento
- **RF-15.1**: El sistema debe pre-llenar y controlar la agenda de entregables periódicos e informe final de protocolos aprobados a partir de los metadatos de `catalogos.tipos_estudio` (`requiere_informe_inicio`, `requiere_informe_final`, `periodicidad_informe_dias`), permitiendo la edición por Presidencia/Secretaría y la recepción del **Informe de Inicio de Actividades** (plazo: `plazo_informe_inicio_dias` días desde la notificación de aprobación), **Anexo 18 (Avance)** y **Anexo 8 (Cierre/Fin)**. Los informes de seguimiento son evaluados por los **mismos pares evaluadores** del protocolo; la Secretaría solo controla plazos y los lleva a la sesión. — CS-11, rediseño 27/10/2026
- **RF-15.2**: Una vez presentado un entregable de seguimiento, el sistema debe habilitarlo para ser agendado por la Secretaría en la Sección III de la Convocatoria al Pleno, permitiendo que el Pleno emita pronunciamiento oficial: `APROBADO` (equivale a "Validado" en pantalla), `OBSERVADO` (equivale a "Con observaciones"; 30 días para corregir), `CONVALIDADO` o `CIERRE_DEFINITIVO`. Si el plazo vence: la subida se **bloquea**, el informe pasa a "No cumplidos" y la Secretaría decide (reanudar, suspender o revocar, siempre con motivo). El botón "Reanudar informe de seguimiento" solo se activa cuando el plazo ya venció. — CS-11, rediseño 27/10/2026
- **Criterio EARS (RF-15.1)**: **Cuando** una investigación sea aprobada, **el sistema debe** pre-calcular la agenda de entregables (modificable por Presidencia/Secretaría), despachar notificaciones por hito según RF-ALR (`aviso_previo_plazo_dias` días antes y el mismo día) y procesar el Informe de Inicio, el Anexo 18 para avances y el Anexo 8 para cierre final.
- **Criterio EARS (RF-15.2)**: **Si** vence el plazo de entrega de un informe sin recepción, **el sistema debe** bloquear la subida, marcar el estado como `VENCIDO`/`SUSPENDIDO`, notificar a la Secretaría según RF-ALR e iniciar un plazo de gracia de 30 días antes del escalamiento normativo.

---

### RF-17: Resultado del Pleno, Carta Firmada y Versiones de la Resolución

- **v1.6.7 (26/11/2026, TSK-015-N25)**: contexto de la etapa Resolución para el frontend, `GET /api/resolutions/protocol/:protocolId/contexto`. Devuelve la lista completa de convocatorias del protocolo (`fecha_reunion` descendente) con resultado, anexo esperado, carta vigente y permisos de botón. Visibilidad: el investigador principal ve `resultado` y `anexoEsperado` solo con carta vigente, sin `motivo` ni `observaciones`; `RESOLUCION_HISTORIAL` ve todo. `claveArchivo` solo dentro de `cartaVigente`. Ids no UUID en cartas y en el PATCH de resultado responden «Identificador inválido.».

> Decisiones de la reunión del 24/11/2026. La resolución se firma **fuera del sistema**; el sistema solo recibe la carta firmada. RF-16 queda reservado para renovaciones (ver `src/shared/deadlines/deadline-rules.ts`).

> **Decisión 27/11/2026 (v1.6.8)**: reemplaza la decisión 3 de RF-17.1 de la reunión del 24/11/2026 («el pleno decide y la Secretaría registra el resultado»). El resultado del pleno lo **calcula el sistema** a partir de los dictámenes de los pares y es **inmutable**; la Secretaría solo sube la carta firmada consolidada (Anexos 13 a 16). Los bullets de RF-17.1 que describen el registro manual quedan superados, como indica cada uno.

- **RF-17.1 v1.6.8 (Resultado calculado e inmutable)**: el sistema calcula, por cada protocolo de la Sección II, el resultado a partir de los dictámenes de sus pares evaluadores (`evaluacion.evaluaciones.resultado_id`: 1 APROBADO, 2 APROBADO_CON_OBSERVACIONES, 3 RECHAZADO). La Secretaría **no registra** el resultado; el resultado es visible y no lo cambia nadie.
  - **Regla de combinación**: todos `1` → `APROBADO_DEFINITIVO`; todos `3` → `NO_APROBADO`; cualquier otro caso, incluido «todos `2`», → `APROBADO_CON_CONDICION`. Función pura nueva `calcularResultadoPleno` en `evaluations/domain`; `ResolutionsService.determineResolutionType` (`resolutions.service.ts:79-89`) es el cálculo legacy y **no se modifica**.
  - **Precondición**: todas las asignaciones activas de la versión (estados 5, 6 y 7) están en 7, hay al menos una completada y todas tienen `resultado_id` no NULL. Si no se cumple, el estado es `PENDIENTE` y no se calcula. El estado 5 (sugerido) cuenta como activo y bloquea.
  - **Momento y congelación**: (a) sin carta vigente, el resultado se **calcula al leer** el contexto y se muestra como `CALCULADO`; no se persiste. (b) Al subir la **primera** carta de la convocatoria-protocolo, el backend recalcula dentro de la transacción, con bloqueo, deriva el anexo y guarda el resultado en `resolucion.cartas_firmadas.resultado` (estado `CONGELADO`). (c) Un reemplazo de carta (con motivo) usa el resultado de la carta vigente anterior y **no recalcula**.
  - **Quién registra**: `resolucion.cartas_firmadas.subido_por`. En el flujo nuevo **no se escribe** `evaluacion.convocatoria_protocolos.dictamen_resultado`, `dictamen_motivo` ni `dictamen_observaciones`, ni `evaluacion.convocatoria_protocolo_resultados`. Sin migración, sin usuario de sistema y sin textos generados.
  - **Anexo**: lo deriva el backend del resultado congelado y del tipo de estudio (RF-17.2). El cliente **no envía** `anexoCodigo` ni en `upload-url` ni en `POST cartas`.
  - **Puente a `resolucion.resoluciones`**: `observaciones` pasa a `null`. La columna es nullable y el flujo nuevo no tiene observaciones de pleno.
  - **N08 retirado**: `PATCH …/resultado` responde `410 Gone` con mensaje en español. La tabla de historial y el permiso `PLENO_RESULTADO_REGISTRAR` se conservan; su limpieza es una tarea aparte (pendiente).
  - **Bloqueo legacy**: si existe fila en `resolucion.resoluciones` para `cp.version_id` y no existe carta en `resolucion.cartas_firmadas` para ese `cp`, no se puede subir carta (`409`) y el contexto expone `resolucionAnterior`. Sustituye la condición `dictamen_resultado IS NULL`.
  - **Contexto N25 (v1.6.8)**: se quita `puedeRegistrarResultado`. Se añaden `estadoResultado` (`PENDIENTE` | `CALCULADO` | `CONGELADO` | `RESUELTO_LEGACY`), `resultadoCalculado` (o `null` si está pendiente) y `resumenDictamenes { aprobado, conCondicion, noAprobado, pendientes }`, **solo por conteo y sin identidad de evaluador** (B8). El investigador principal no ve `resumenDictamenes` ni `pendientes`; ve `resultado` solo con carta vigente.
  - **Pendiente de diseño**: `ReassignEvaluatorUseCase` no valida el estado actual de la asignación. Una asignación en 7 puede pasar a 26/27 y salir del conjunto activo antes de la congelación, lo que cambiaría el cálculo. Se resuelve en una tarea aparte.
- **RF-17.1 (Resultado del pleno por protocolo, v1.6.0; superado por v1.6.8 en el registro manual)**: **Cuando** la Secretaría cierre la sesión del pleno, **el sistema debe** registrar, por cada protocolo de la Sección II (`EVALUACION_DICTAMEN`), el resultado acordado en `evaluacion.convocatoria_protocolos.dictamen_resultado` con uno de estos tres valores, según el PET (Anexo 10/11): `APROBADO_DEFINITIVO`, `APROBADO_CON_CONDICION` o `NO_APROBADO`. El resultado se registra en la misma vista de la sesión; `NO_APROBADO` exige motivo. El agregado de los dictámenes individuales (hoy `ResolutionsService.determineResolutionType`, `resolutions.service.ts:50-60`) **solo se muestra como referencia** y ya no decide el tipo de resolución ni el estado del protocolo.
  - **Qué deriva el resultado**: el tipo de resolución (`APROBADO` 17, `REQUIERE_SUBSANACION_VERSION` 19 para `APROBADO_CON_CONDICION`, o `RECHAZADO` 18), el anexo exigido (RF-17.2) y el cambio de estado del protocolo. El estado se aplica al subir la carta firmada, en la misma transacción que crea la versión vigente de la resolución (RF-17.4). Mientras no se suba la carta, el protocolo queda pendiente de resolución y aparece en la fila de RF-ALR.f.8. Tras el Anexo 15 el protocolo espera la v2.0 con el estado 19; el estado 25 (`APROBADO_CON_CONDICION`) queda **sin uso** en este flujo, porque recepción y los filtros ya dependen del 19. La distinción queda en `dictamen_resultado` y en el tipo de resolución (Anexo 15).
  - **Fuera de RF-17**: `SUSPENDIDO` solo aplica a la Sección III (`SEGUIMIENTO_INFORMES`) y nunca a la Sección II (`EVALUACION_DICTAMEN`). La suspensión es el Anexo 26 (seguimiento, RF-15); no genera carta de RF-17 ni cambia el estado por esta vía.
  - **Corrección**: aplica RF-09.4. Corregir no borra el original: cada registro o corrección inserta una fila nueva en el historial (ver «Historial» abajo).
  - **Contrato del registro (decisión 24/11/2026, TSK-015-N08; retirado en v1.6.8, responde `410 Gone`)**: `PATCH /api/evaluations/meetings/:id/protocolos/:convocatoriaProtocoloId/resultado` con body `{ resultado, motivo?, observaciones?, motivoCorreccion? }`. `:id` es el uuid de la convocatoria; `:convocatoriaProtocoloId` es el uuid de `evaluacion.convocatoria_protocolos`. La operación es por protocolo e idempotente en su efecto sobre el valor vigente.
  - **Forma de la respuesta (v1.6.3)**: `200` con `{ data: { convocatoriaProtocoloId, resultado, motivo, observaciones, motivoCorreccion }, statusCode: 200, message: "Success" }`. La envoltura la pone el `ResponseInterceptor`; el controlador devuelve el payload plano y no `data.data`.
  - **Permiso**: `PLENO_RESULTADO_REGISTRAR`, concedido **solo a SECRETARIA** (migración de datos, separada de la de esquema; matriz de specs/001). La ruta es la del flujo canónico (Meetings); el flujo legacy `/evaluations/calls` no se modifica.
  - **Ventana**: se permite registrar o corregir si la convocatoria **no** está `CANCELADA` y `fecha_reunion` ≤ hoy en America/Guayaquil. Si no, `409` en español. Si el `convocatoriaProtocoloId` no pertenece a la convocatoria, `404`. Hoy el flujo canónico solo escribe el estado `PROGRAMADA` (`meeting-typeorm.repository.ts:214`); `CONCLUIDA` lo escribe solo el flujo legacy (`calls.service.ts:472`). Por eso la ventana usa la fecha y no el estado.
  - **Validaciones**: solo los tres valores; `NO_APROBADO` exige `motivo`; `APROBADO_CON_CONDICION` exige `observaciones`; si el protocolo ya tiene resultado, `motivoCorreccion` es obligatorio (`400` si falta). Mensajes en español.
  - **Historial (RF-09.4)**: tabla nueva `evaluacion.convocatoria_protocolo_resultados`, **append-only**: cada registro o corrección inserta una fila con `resultado`, `motivo`, `observaciones`, `motivo_correccion`, `registrado_por` (NOT NULL, FK a `catalogos.usuarios.id`) y `registrado_en`. **Nunca UPDATE ni DELETE** sobre el historial. El valor vigente queda en `convocatoria_protocolos` (`dictamen_resultado`, `dictamen_motivo`, `dictamen_observaciones`, `dictamen_registrado_por` con FK, `dictamen_registrado_en`).
  - **Estado del protocolo**: el registro **no** cambia `protocolos.estado_id`; eso lo hace la subida de la carta firmada (RF-17.4).
  - **Supuesto de Sección II**: todas las filas de `convocatoria_protocolos` son Sección II, porque los informes de seguimiento no viven en esa tabla. Si se agregan ítems de Sección III a esa tabla, habrá que persistir `tipo_punto_agenda`.
  - **Cierre**: el cierre canónico con validación de resultados (EARS de RF-17.1, «el cierre se bloquea») **no existe hoy en Meetings** y es TSK-015-N16. Hasta entonces, el registro del resultado no depende de ningún cierre.
- **Criterio EARS (RF-17.1)**: **Cuando** la Secretaría cierre la sesión del pleno, **el sistema debe** exigir el resultado por protocolo (`APROBADO_DEFINITIVO`, `APROBADO_CON_CONDICION` con observaciones consolidadas, o `NO_APROBADO` con motivo) y guardarlo en `convocatoria_protocolos.dictamen_resultado`; **si** falta el resultado de un protocolo, **el sistema debe** impedir el cierre con un mensaje en español. El agregado de dictámenes no puede sobrescribir el resultado del pleno.
  - **Qué deriva el resultado (decisión 26/11/2026)**: el resultado decide el tipo de resolución y el estado de la **versión evaluada**: `APROBADO_DEFINITIVO` → 17 (tipo 1) y protocolo 17; `APROBADO_CON_CONDICION` → versión evaluada 19 (tipo 2) y protocolo 21 (`EN_CONTROL_DOCUMENTAL`) apuntando a la v2.0; `NO_APROBADO` → 18 (tipo 3) y protocolo 18. El «19» de versiones anteriores de esta spec se refería a la versión, no al protocolo.

- **RF-17.2 (Carta firmada: Anexos 13 a 16)**: **Cuando** el pleno haya decidido, **la Secretaría debe** subir la carta firmada correspondiente; el sistema no genera ni firma la carta. El anexo depende del resultado del pleno:

  | Resultado del pleno | Anexo exigido | Efecto en el protocolo |
  |---|---|---|
  | `APROBADO_DEFINITIVO` — estudio observacional o de intervención | **Anexo 13** (aprobación definitiva) | `APROBADO` (17) |
  | `APROBADO_DEFINITIVO` — ensayo clínico | **Anexo 14** (aprobación definitiva de ensayo clínico) | `APROBADO` (17) |
  | `APROBADO_CON_CONDICION` | **Anexo 15** (aprobado con condición, con las observaciones consolidadas) | versión evaluada en 19 (tipo 2) y protocolo en 21 (`EN_CONTROL_DOCUMENTAL`) apuntando a la v2.0 de subsanación (RF-14, RF-17.5) |
  | `NO_APROBADO` | **Anexo 16** (no aprobado, con el motivo) | `RECHAZADO` (18) |

  - **Anexo 13 o 14 (decisión 24/11/2026)**: se elige por el tipo de estudio, según el PET (sección «Dictamen de aprobación definitiva»): observacional o de intervención → Anexo 13; ensayo clínico → Anexo 14.
  - **Plantillas**: hoy no existen plantillas de los Anexos 13 a 16 en `catalogos.tipos_documento` (verificado en `ceish_test_db`: los anexos sembrados son ANEXO_1, ANEXO_2, ANEXO_4, ANEXO_5 y ANEXO_6) ni en `documents.document_templates` (sin verificar); se requieren para las pantallas de carga y para el nombrado de archivos. La carta firmada **no** se genera desde el sistema: se adjunta como archivo.
  - **Contenido del Anexo 15**: las observaciones consolidadas del pleno son las que se registran en RF-17.1 (no el agregado de los informes individuales).
  - **Solo la Secretaría** crea o sube resoluciones. La Presidenta ve la resolución en **solo lectura** (ver la matriz de permisos de specs/001, RF-17.7).
- **Criterio EARS (RF-17.2)**: **Cuando** la Secretaría suba la carta firmada, **el sistema debe** validar que el anexo corresponda al resultado registrado en RF-17.1 (`APROBADO_DEFINITIVO` → Anexo 13 o 14; `APROBADO_CON_CONDICION` → Anexo 15; `NO_APROBADO` → Anexo 16) y **si** no coincide, **el sistema debe** rechazar la subida con `400` y un mensaje en español.
  - **Exento (EX, decisión v1.6.4)**: el estudio de tipo `EX` (`catalogos.tipos_estudio.codigo = 'EX'`) **no pasa por el pleno** y queda fuera de RF-17. Registrar un resultado del pleno (RF-17.1, TSK-015-N08 y su seguimiento TSK-015-N20) o subir una carta (RF-17.2) para un protocolo EX responde `409` en español. La carta de exención (Anexo 12) es una tarea futura (TSK-015-N19), no es RF-17.
  - **Flujo de la carta firmada**: la validación del anexo se hace en el paso `upload-url` (RF-17.4) y se vuelve a verificar en el paso de registro.

- **RF-17.2 v1.6.9 (Guardas de la subida)**: `upload-url` y el registro responden **409** en este orden: (1) sin tipo de estudio o EX (vigente); (2) convocatoria `CANCELADA` → «La convocatoria fue cancelada.»; (3) `fecha_reunion` nula o posterior a `NOW()` de la base, comparación de instantes (`convocatorias.hora` no interviene) → «La reunión de esta convocatoria aún no se ha realizado.»; (4) la versión evaluada ya tiene carta en otra convocatoria (cualquier estado) → «Esta versión ya tiene carta en la convocatoria <número>.». En (2) a (4) `puedeSubirCarta` es `false` aunque `estadoResultado` sea `CALCULADO`. La guarda (4) se comprueba bajo `FOR UPDATE` de la versión en el registro. El bloqueo legacy (`resolucion.resoluciones`) se evalúa por versión, no por convocatoria-protocolo. Nota: cuando exista N16 se exigirá además `CONCLUIDA` en (3).
- **RF-17.3 (Plazo de 96 horas para subir la carta firmada)**: **Cuando** el protocolo tenga resultado del pleno, **el sistema debe** fijar el plazo para subir la carta firmada en **96 horas corridas desde `convocatorias.fecha_reunion`**; el plazo **no se reinicia** si el resultado se corrige (RF-09.4). El plazo se muestra en `GET /secretaria/pendientes` como una acción nueva, «Subir resolución firmada», con su fecha de plazo y su grupo (`VENCIDO`, `HOY`, `SEMANA`, `PROXIMO`). Si vence, la fila queda en `VENCIDO` y **la subida no se bloquea**; solo se marca en rojo.
  - **Cálculo**: `fecha_reunion` + 96 horas corridas (no días hábiles), en el instante de la base; la fecha se muestra en America/Guayaquil. No aplica `BusinessDayCalculator`.
  - **Dónde vive**: el plazo se define en `src/shared/deadlines/deadline-rules.ts` (p. ej. `PLAZO_RESOLUCION_FIRMADA_HORAS = 96`) y la fila se implementa en la consulta única de `PendingItemsTypeormRepository` (RF-ALR.f.8).
- **Criterio EARS (RF-17.3)**: **Mientras** un protocolo de la convocatoria tenga resultado del pleno y no tenga una versión vigente de la carta firmada, **el sistema debe** listarlo en `GET /secretaria/pendientes` con `accion = SUBIR_RESOLUCION`, `accionTexto = «Subir resolución firmada»` y `fechaPlazo = fecha_reunion + 96 h`; **si** el plazo venció, **el sistema debe** devolver `estadoPlazo = VENCIDO` sin impedir la subida.

- **RF-17.4 (Versiones de la carta firmada)**: Cada carta firmada que se suba se guarda como una **versión nueva**; no se sobrescribe la anterior. La versión de la carta es un entero `numero_version` (1, 2, 3…) independiente por protocolo y convocatoria; **no** es la versión del protocolo de RF-14 (v1.0, v2.0). Cada versión guarda fecha de subida, usuario y, **si reemplaza a otra**, motivo obligatorio. El investigador y los demás roles ven solo la versión **vigente**; el historial queda para la Secretaría y auditoría. La versión vigente es la que se usa en el correo y en el detalle de la resolución.
  - **Reemplazo**: reemplazar una carta ya subida exige motivo (texto libre) y no borra la anterior; crea una versión nueva y marca la anterior como no vigente.
  - **Modelo (v1.6.4)**: tabla nueva `resolucion.cartas_firmadas`, una fila por versión. `resolucion.resoluciones` queda **legacy y sin cambios** (sus 7 filas no se vinculan a convocatoria). Columnas: `id` uuid PK; `convocatoria_protocolo_id` uuid NOT NULL, FK a `evaluacion.convocatoria_protocolos(id)` ON DELETE RESTRICT; `protocolo_id` integer NOT NULL, FK a `protocolos(id)`; `version_id` integer NOT NULL, FK a `versiones_protocolo(id)`; `numero_version` integer NOT NULL, `>= 1`; `resultado` varchar NOT NULL, CHECK con los tres valores de RF-17.1; `anexo_codigo` varchar(50) NOT NULL (`ANEXO_13` a `ANEXO_16`); `clave_archivo` varchar(500) NOT NULL; `vigente` boolean NOT NULL DEFAULT true; `motivo_reemplazo` text NULL; `subido_por` integer NOT NULL, FK a `catalogos.usuarios(id)`; `subido_en` timestamptz NOT NULL DEFAULT now().
    - Restricciones: `UNIQUE (convocatoria_protocolo_id, numero_version)`; `UNIQUE (clave_archivo)`; índice único parcial `(convocatoria_protocolo_id) WHERE vigente` (una sola versión vigente por protocolo y convocatoria); `CHECK (numero_version = 1 OR motivo_reemplazo tiene texto no vacío)`.
    - `numero_version` es independiente de la versión del protocolo de RF-14 (v1.0, v2.0).
  - **Clave del archivo (generada por el backend)**: `protocols/{protocolId}/resolutions/{convocatoriaProtocoloId}/v{numero_version}/{uuid}.pdf`. El frontend nunca elige ni construye la clave. Como el `uuid` la hace única y `clave_archivo` es UNIQUE, ninguna subida sobrescribe un archivo anterior. La clave fija `Carta_Resolucion_Consolidada.pdf` queda retirada para las cartas nuevas.
  - **Subida en dos pasos**:
    1. `POST …/cartas/upload-url` (ver endpoints abajo): valida permiso, resultado del pleno (RF-17.1), anexo (RF-17.2) y que el estudio no sea EX; devuelve `{ uploadUrl, claveArchivo }`, con la URL prefirmada para `application/pdf` (vía `generateUploadUrl` de `IStorageService`). No registra nada.
    2. `POST …/cartas` con `{ claveArchivo, anexoCodigo, motivoReemplazo? }`: el backend verifica que `claveArchivo` tenga exactamente el prefijo generado en el paso 1; con `HeadObject` (`getMetadata` de `IStorageService`) verifica que el objeto exista, que su `contentType` sea `application/pdf` y que pese **≤ 10 MB** (10 485 760 bytes). Si algo falla, responde `400` en español y no crea nada. Solo entonces crea la versión.
  - **Formato**: solo PDF, máximo 10 MB.
  - **Endpoints y permisos**:
    - `POST /resolutions/convocatorias/:convocatoriaId/protocolos/:convocatoriaProtocoloId/cartas/upload-url` y `POST …/cartas`: `RESOLUCION_CREAR` (solo SECRETARIA, RF-17.7).
    - `GET …/cartas/vigente`: el investigador principal del protocolo y los roles con `RESOLUCION_HISTORIAL` (SECRETARIA y PRESIDENTE). Devuelve solo la versión vigente, sin datos del evaluador (RF-17.6). A cualquier otro usuario, `404` con «Protocolo no encontrado.» (igual que RF-02.10).
    - `GET …/cartas`: historial completo de versiones, solo con `RESOLUCION_HISTORIAL`. El investigador no lo ve (`404` con el mismo mensaje).
  - **Versiones**: la primera subida crea `numero_version = 1`. Una subida con una vigente existente crea `n + 1`, exige `motivoReemplazo` (`400` si falta), marca la anterior con `vigente = false` y la conserva. Todo se hace en una transacción con `SELECT … FOR UPDATE` sobre la fila de `convocatoria_protocolos`. Una colisión de `numero_version` o del índice parcial responde `409` en español.
  - **Estado del protocolo**: se fija en la misma transacción que crea la versión vigente. `APROBADO_DEFINITIVO` → 17; `APROBADO_CON_CONDICION` → versión evaluada 19 y protocolo 21 (la v2.0 es de RF-17.5, TSK-015-N13); `NO_APROBADO` → 18. N09 y N13 se entregan juntas (misma rama y PR, commits separados, N09 primero) para no dejar el estado 19 sin v2.0.
  - **Códigos de respuesta**:
    - `400`: anexo que no corresponde al resultado o al tipo de estudio; motivo de reemplazo faltante; clave fuera del prefijo; objeto inexistente, no PDF o mayor de 10 MB.
    - `404`: convocatoria, convocatoria-protocolo o protocolo inexistente, o que no pertenece a la convocatoria.
    - `409`: sin resultado del pleno (RF-17.1); estudio EX; colisión de versión o del índice parcial.
  - **POST /resolutions (legacy, v1.6.4)**: el endpoint actual se mantiene **solo** porque el frontend lo usa (`resolution-api.adapter.ts:20`, con `generate-and-submit-resolution.use-case.ts` y `emit-consolidated-resolution.use-case.ts`). No se usa en el flujo nuevo ni se extiende. Su tipo calculado por dictámenes es solo referencia (RF-17.1). Se retira en TSK-015-N18 cuando el frontend use el flujo de cartas. **Riesgo**: mientras exista, puede cambiar el estado del protocolo a partir del agregado de dictámenes.
- **Criterio EARS (RF-17.4)**: **Cuando** la Secretaría suba una carta firmada, **el sistema debe** crear una versión nueva con fecha, usuario y archivo; **si** esa carta reemplaza a una vigente, **el sistema debe** exigir motivo y conservar la anterior como no vigente. **Cuando** el investigador consulte la resolución, **el sistema debe** devolver únicamente la versión vigente.

- **RF-17.5 (V2 de subsanación desde el resultado del pleno)**: La creación de la versión mayor de subsanación (RF-14) se dispara **solo** cuando el resultado del pleno es `APROBADO_CON_CONDICION` y la Secretaría sube el Anexo 15. No se dispara desde el agregado de dictámenes ni desde `calls.service.ts`. En la misma transacción se congelan los requisitos aprobados, se crea la versión v2.0 y se asigna `plazo_condicion_dias` (30, con el cálculo actual de `protocol-deadline.service.ts`), como ya define RF-14.
- **Criterio EARS (RF-17.5)**: **Cuando** la Secretaría suba el Anexo 15 de un protocolo con resultado `APROBADO_CON_CONDICION`, **el sistema debe** crear la versión v2.0 en la misma transacción y **no debe** crear la v2.0 si el resultado es `APROBADO_DEFINITIVO` o `NO_APROBADO`.
  - **Servicio compartido (v1.6.6)**: la creación de la v2.0 (`VersionSubsanacionService`) y la aplicación de los estados (`ResultadoResolucionService`: versión evaluada 17/18/19 y protocolo 17/18) son un único código, usado por el flujo nuevo y por `POST /resolutions`. El legacy **sigue creando la v2.0 para el tipo 2 hasta TSK-015-N18**, sin cambio de comportamiento. El flujo nuevo crea la v2.0 **solo** con el Anexo 15.
  - **Puente con `resolucion.resoluciones` (TSK-015-N13)**: el pendiente «Subir resolución» de secretaría lee esa tabla. Por cada registro de carta se hace upsert de una fila por versión evaluada (bajo `FOR UPDATE`), con `vigencia_aprobacion_anios` = 1 (NOT NULL), `periodo_seguimiento_dias` NULL y las observaciones del dictamen. Corrige la nota de N09 que decía que `resoluciones` quedaba sin cambios.
  - **Anexo derivado por el backend (v1.6.6)**: el anexo sale de (resultado, tipo de estudio) según RF-17.2. El `anexoCodigo` del body es obligatorio y debe coincidir; si no, `400`.
  - **Verificación del archivo (v1.6.6)**: además de HeadObject (existe, `application/pdf`, ≤ 10 MB), los primeros bytes leídos por rango deben empezar por `%PDF-`. Requiere un método nuevo en `IStorageService`. Si la validación rechaza el objeto, se borra del bucket (best effort; si el borrado falla, se registra y la respuesta sigue siendo `400`).
  - **Correo (v1.6.6)**: después del commit, se envía la carta que queda vigente, también en reemplazos (el texto indica que reemplaza a la anterior). Sin `additionalAttachments` ni datos de evaluadores.
  - **Visibilidad (v1.6.6)**: `GET …/cartas/vigente` para el investigador no incluye `subidoPor` ni `motivoReemplazo`. El historial (`RESOLUCION_HISTORIAL`) sí.
  - **Concurrencia (v1.6.6)**: la transacción toma `SELECT … FOR UPDATE` sobre `evaluacion.convocatoria_protocolos` y sobre `protocolos` (respeta `@VersionColumn` `versionLock`).
  - **Modelo (v1.6.6)**: CHECK que une resultado y anexo (`APROBADO_DEFINITIVO` → 13 o 14; `APROBADO_CON_CONDICION` → 15; `NO_APROBADO` → 16) y `UNIQUE` de `clave_archivo`.

- **RF-17.6 (B8 — el investigador nunca ve la identidad del evaluador)**: El investigador **nunca** recibe el nombre, el correo ni ningún dato de identidad del evaluador: ni en las respuestas de la API, ni en los documentos generados (Anexo 9 en PDF y DOCX), ni en los adjuntos ni en el cuerpo del correo de la resolución. El investigador sí ve el **perfil** y el **dictamen** de cada par.
  - **Correo de la resolución**: hoy adjunta el informe individual de cada evaluador con su nombre (`resolutions.service.ts:103-130` y `:317-327`). Debe dejar de adjuntar los informes individuales; si se requiere evidencia, se adjunta solo la carta firmada.
  - **Anexo 9 (PDF/DOCX)**: hoy el PDF imprime `revisores` (`pdf-generator.service.ts:795-797`, alimentado en `evaluations.service.ts:614`) y el DOCX imprime `revisorName` (`docx-generator.service.ts:469`, alimentado en `evaluations.service.ts:622`). Debe dejar de imprimir el nombre. Además, `evaluations.service.ts:585` usa el nombre del evaluador como respaldo de `investigatorName` cuando falta el investigador; ese respaldo también se retira.
  - **API**: las respuestas que consume el investigador no incluyen nombre, correo ni `userId` del evaluador; exponen el perfil y el dictamen.
  - **Verificado en `dev` (24/11/2026)**: el nombre del revisor sí aparece en el Anexo 9, en PDF (`pdf-generator.service.ts:795-797`) y en DOCX (`docx-generator.service.ts:469`), alimentado desde `evaluations.service.ts:585`, `:614` y `:622`. La afirmación de que el Anexo 9 «ya se genera sin el nombre» no se cumple en `dev`; la tarea TSK-015-N12 lo corrige.
- **Criterio EARS (RF-17.6)**: **Cuando** el investigador consulte un protocolo, sus evaluaciones o su resolución, **el sistema no debe** devolver nombre, correo ni identificador del evaluador; **cuando** se genere el Anexo 9 o se envíe el correo de la resolución, **el sistema no debe** incluir el nombre del evaluador ni adjuntar sus informes individuales. **Mientras** el investigador consulte los pares, **el sistema debe** mostrar el perfil y el dictamen de cada uno.
- **Acceso a archivos por clave (subsección de RF-17.6; lectura TSK-015-N22a, escritura TSK-015-N22b)**: `GET` y `POST /api/storage/download-url` (lectura) y `POST /api/storage/upload-url` (escritura) deciden según el prefijo de la clave, con `parseStorageKey` y `StorageKeyAccessPolicy`. Ningún usuario recibe una URL para una clave que no puede leer o escribir.
  - **Lectura** (`assertCanRead`):
    - `protocols/{id}/resolutions/…`: investigador principal o `RESOLUCION_HISTORIAL`.
    - `protocols/{id}/requirements/…` y `protocols/{id}/v{n}/requirements/…`: quien puede ver el protocolo (RF-02.10).
    - `protocols/{id}/docEvaluacion/…`: SECRETARIA y PRESIDENTE con `EVALUACION_INFORMES`, o el evaluador asignado. El investigador principal no lo ve.
    - `investigators/{id}/cv/…`: solo el propio investigador.
    - `templates/…`: cualquier usuario autenticado.
    - `evaluations/anexo9/…`: solo con `EVALUACION_INFORMES`. El evaluador dueño descarga el Anexo 9 por `GET /evaluations/:id/document`, no por clave.
  - **Carta firmada** (`protocols/{id}/resolutions/{convocatoriaProtocoloId}/v{n}/{archivo}`, seis segmentos; regla `CARTA_FIRMADA`, v1.6.6): **lectura**: el investigador principal solo si la clave es la de la versión vigente; `RESOLUCION_HISTORIAL` lee todas. **Escritura**: `POST /storage/upload-url` la rechaza con `404`; solo `CartasFirmadasService` genera estas claves. La clave fija legacy de tres segmentos (`protocols/{id}/resolutions/…`) no cambia hasta TSK-015-N18.
  - **Escritura** (`assertCanWrite`):
    - `protocols/{id}/requirements/…`: solo el investigador principal, con el protocolo en BORRADOR (recepción 9) o en subsanación documental (recepción 20).
    - `protocols/{id}/v{n}/requirements/…`: solo el investigador principal, con el protocolo en 19 o 21 (`EN_CONTROL_DOCUMENTAL`), `n > 1` igual a la versión activa, y recepción de esa versión en 9 o 20 (corregido en TSK-015-N22b: la regla original exigía 19 y el flujo real deja 21).
    - `protocols/{id}/docEvaluacion/…`: solo el evaluador con asignación ASIGNADA (6).
    - `protocols/{id}/resolutions/…`: requiere `RESOLUCION_CREAR`.
    - `investigators/{id}/cv/…`: solo el propio investigador.
    - `templates/…`: requiere `CONFIG_PLANTILLAS`.
    - Cualquier otra subruta de `protocols/{id}/`, `evaluations/anexo9/…` y los prefijos desconocidos: `404`.
  - **Códigos de respuesta**:
    - `400`: clave vacía, de más de 1024 caracteres, con `..`, `\`, barra inicial, segmentos vacíos o caracteres de control; prefijo `draft/`; subruta `protocols/{id}/v{n}/` mal formada. En escritura, además, tipo de contenido no permitido.
    - `401`: sin sesión.
    - `403` (solo escritura): falta `RESOLUCION_CREAR` o `CONFIG_PLANTILLAS`. Se responde antes de comprobar la regla de dueño.
    - `404` «Archivo no encontrado.»: sin permiso de lectura o escritura, no dueño, sin asignación ASIGNADA o prefijo desconocido. No revela si el archivo existe.
    - `409` (solo escritura) «El protocolo no admite subir documentos en su estado actual.»: el investigador principal intenta subir requisitos fuera de los estados indicados.
    - Éxito: `200` en `GET download-url` y `201` en `POST`, con la URL firmada y la clave.
  - **Formatos permitidos**: en escritura, `protocols/*` y `investigators/{id}/cv/…` aceptan solo `application/pdf`; `templates/…` acepta solo DOCX (`application/vnd.openxmlformats-officedocument.wordprocessingml.document`). En lectura no se restringe el tipo. El tamaño máximo de subida queda fuera de esta versión.

- **RF-17.7 (Permiso de creación y carga de resoluciones)**: Solo la `SECRETARIA` crea o sube resoluciones (`RESOLUCION_CREAR`). La `PRESIDENTE` **pierde** `RESOLUCION_CREAR` y ve la resolución en solo lectura (con `RESOLUCION_HISTORIAL`). La matriz fija de specs/001 se actualiza en consecuencia. `RESOLUCION_FIRMAR` sigue sin endpoint: la firma es externa.
- **Criterio EARS (RF-17.7)**: **Cuando** la Presidenta intente crear o subir una resolución, **el sistema debe** responder `403`; **cuando** consulte la resolución, **el sistema debe** devolverla en solo lectura.

> **Pendiente del frontend**: algunas pantallas rotulan la carta consolidada como «Anexo 12». Verificado en el PET (índice de anexos, pág. 84): el **Anexo 12 es la carta de exención**; ese rótulo es incorrecto y debe corregirse en el frontend. No hay cambio de backend asociado.

---

### RF-ALR: Alertas de Plazo por Correo y Notificación Interna
- **RF-ALR.a**: Para cada hito con plazo (documentos faltantes, aprobado con condición, informe de inicio, seguimiento, informe final, renovación, entrega del evaluador), el sistema debe enviar: un aviso al abrirse el plazo con la fecha límite, recordatorios según `alerta_offsets_dias` del hito (para renovación: `alerta_renovacion_offsets_dias`), un aviso el día del vencimiento y otro al ejecutarse su consecuencia (archivado, suspendido o inicio de gracia).
- **RF-ALR.b**: Los avisos se envían por correo y como notificación interna. Los destinatarios por hito son parametrizables (investigador, Secretaría, Presidencia). Valores iniciales:
  - Documentos faltantes: al notificar; 7 y 1 días antes; vence = archivo; investigador con copia a Secretaría.
  - Aprobado con condición (`plazo_condicion_dias`, inicial 30 días hábiles): al notificar la carta; 7 y 1; vence = archivo; investigador con copia a Secretaría.
  - Informe de inicio: al aprobar; `aviso_previo_plazo_dias` días antes y el mismo día del plazo; vence = vencido/suspendido y 30 días de gracia; investigador y Secretaría. — CS-11, rediseño 27/10/2026
  - Seguimiento: al fijar el calendario; `aviso_previo_plazo_dias` días antes y el mismo día del plazo; vence = vencido/suspendido y gracia; investigador y Secretaría. — CS-11, rediseño 27/10/2026
  - Informe final: al abrirse; `aviso_previo_plazo_dias` días antes y el mismo día del plazo; vence = vencido/suspendido y gracia; investigador y Secretaría. — CS-11, rediseño 27/10/2026
  - Renovación (`alerta_renovacion_offsets_dias` [90, 60, 15]): aviso a 90 días antes del vencimiento (equivale a "3 meses antes"), aviso a 60 días antes (fecha límite para presentar la solicitud) y aviso a 15 días antes (recordatorio final); investigador y Secretaría.
- **RF-ALR.c**: Un proceso diario debe evaluar los plazos. Cada alerta se envía una sola vez; el sistema registra las enviadas para evitar duplicados.
- **RF-ALR.d**: El correo debe incluir el código del protocolo, el hito, la fecha límite y un enlace al sistema, sin contenido confidencial del protocolo.
- **RF-ALR.e**: Si el envío falla, reintentar y dejar el fallo en auditoría; la notificación interna queda disponible igualmente.
- **RF-ALR.f**: La Secretaría debe tener una vista unificada de todos sus pendientes. El endpoint `GET /secretaria/pendientes` (solo lectura) compone las consultas existentes (pendientes de asignación, pendientes de agendar, plazos) y devuelve, por cada fila: código del protocolo, título, estado actual, etapa y fecha de plazo. La vista se ordena con los vencidos primero. Filtros: Todos, Vencidos, Hoy, Esta semana. La acción principal de cada fila se deriva del estado del protocolo (no se almacena en BD). — CS-13, rediseño 27/10/2026; Reemplaza a: vista de plazos próximos a vencer

  | Estado | Acción |
  |---|---|
  | Recepción por validar | Validar |
  | Recepción completa · sin evaluadores | Asignar |
  | En evaluación · dictamen vencido | Reasignar |
  | Aprobado con condición | Enviar observaciones |
  | Aprobado · sin resolución | Emitir |
  | Resolución pendiente de subir (pleno cerrado) | Subir resolución firmada |
  | Informe no entregado | Ver control |

  **RF-ALR.f.1 — Filas implementadas (decisión 04/11/2026, pendiente de validar con la Secretaría)**

  Todas las filas se calculan sobre la versión activa del protocolo (`protocolos.version_actual_id`) y excluyen protocolos con `eliminado_en`.

  | Fila | Se detecta cuando | `estadoActual` | `accion` | `accionTexto` | Plazo |
  |---|---|---|---|---|---|
  | a) Validar | La recepción de la versión activa está en `EN_REVISION_SECRETARIA` (15). | Recepción por validar | `VALIDAR` | Validar documentos | Sin plazo |
  | b) Asignar | Recepción `COMPLETO` (10), `protocolos.estado_id` NULL, `nivel_riesgo_confirmado = false`, `sometimiento_tiempos_aceptado = true` y ninguna asignación activa (`SUGERIDO` 5 o `ASIGNADO` 6) en la versión activa. Se excluyen los que esperan la aceptación de plazos del investigador. | Recepción completa · sin evaluadores | `ASIGNAR` | Asignar evaluadores | Sin plazo |
  | c) Reasignar | Hay una asignación `ASIGNADO` (6) de la versión activa que pertenece a una convocatoria con plazo (`convocatoria_protocolos` sin `eliminado_en`, convocatoria no `CANCELADA` y con `fecha_entrega_evaluacion`), y su plazo `COALESCE(fecha_limite_ts, fin del día de fecha_limite en America/Guayaquil)` es anterior a `NOW()` de la base. Las asignaciones sin convocatoria no cuentan. | En evaluación · dictamen vencido | `REASIGNAR` | Reasignar evaluador | El plazo vencido más antiguo del protocolo (una sola fila por protocolo) |
  | d) Subir resolución firmada | El pleno cerró la sesión, el protocolo tiene `convocatoria_protocolos.dictamen_resultado` con resultado que exige carta (`APROBADO_DEFINITIVO`, `APROBADO_CON_CONDICION` o `NO_APROBADO`) y no tiene una versión vigente de la carta firmada en `resolucion.resoluciones`. Ver RF-17.3. | Resolución pendiente de subir | `SUBIR_RESOLUCION` | Subir resolución firmada | `convocatorias.fecha_reunion + 96 h corridas` |

  **RF-ALR.f.2 — Grupos de plazo (`estadoPlazo`)**: se calculan con `NOW()` de la base y la fecha de calendario de Ecuador (America/Guayaquil); cada fila está en un solo grupo.
  - `VENCIDO`: el instante del plazo ya pasó, aunque sea hoy.
  - `HOY`: vence hoy en Ecuador y todavía no pasa.
  - `SEMANA`: vence desde mañana hasta el domingo de la semana actual (la semana va de lunes a domingo).
  - `PROXIMO`: vence después de ese domingo.
  - `SIN_PLAZO`: la fila no tiene plazo (`fechaPlazo = null`).

  Con las filas de RF-ALR.f.1, la fila c) siempre está vencida y la fila d) puede estar vencida, de hoy, de esta semana o próxima. `HOY`, `SEMANA` y `PROXIMO` quedan operativos con la fila d).

  **RF-ALR.f.3 — Orden y filtros**: orden `VENCIDO`, `HOY`, `SEMANA`, `PROXIMO`, `SIN_PLAZO`; dentro de cada grupo, por `fechaPlazo` ascendente y luego por `ceishCode`. El parámetro `filtro` acepta `todos` (por defecto, todas las filas), `vencidos`, `hoy` o `semana` (solo ese grupo); cualquier otro valor responde 400. `totales` no depende del filtro: `todos` cuenta todas las filas (incluye `PROXIMO` y `SIN_PLAZO`); `vencidos`, `hoy` y `semana`, las de cada grupo.

  **RF-ALR.f.4 — Acceso**: `@Roles(SECRETARIA)` y `@Permissions(DASHBOARD_VENCIMIENTOS)`. Sin token: 401. `PRESIDENTE` (tiene el permiso, no el rol): 403.

  **RF-ALR.f.5 — Contrato de respuesta** (`GET /api/secretaria/pendientes?filtro=todos|vencidos|hoy|semana`; fechas en ISO 8601):

  ```json
  {
    "statusCode": 200,
    "message": "Pendientes obtenidos exitosamente",
    "data": {
      "fechaReferencia": "2026-11-04",
      "totales": { "todos": 0, "vencidos": 0, "hoy": 0, "semana": 0 },
      "items": [{
        "protocolId": 0, "ceishCode": "…", "title": "…",
        "estadoActual": "En evaluación · dictamen vencido",
        "etapa": "EVALUACION", "etapaOrden": 3,
        "fechaPlazo": "2026-10-21T04:59:59.999Z", "estadoPlazo": "VENCIDO",
        "accion": "REASIGNAR", "accionTexto": "Reasignar evaluador"
      }]
    }
  }
  ```

  `fechaReferencia` es la fecha de hoy en Ecuador (`YYYY-MM-DD`). `etapa` y `etapaOrden` salen de `resolveProtocolStage` (spec-001 RF-EST.1). La vista se resuelve con una sola consulta a la base.

  **RF-ALR.f.6 — Filas no implementadas en esta versión (decisión 04/11/2026; revisada 24/11/2026)**
  - Aprobado con condición → Enviar observaciones: el estado `APROBADO_CON_CONDICION` (25) no se asigna; con RF-17 el envío de observaciones se sustituye por la carta firmada (Anexo 15) y la fila d).
  - ~~Aprobado · sin resolución → Emitir: no puede ocurrir; el estado `APROBADO` (17) se fija en la misma transacción que crea la resolución.~~ **Sustituido 24/11/2026**: con RF-17 el resultado del pleno queda registrado antes de subir la carta; la fila «Subir resolución firmada» (RF-ALR.f.8) cubre ese estado. El estado del protocolo se fija al subir la carta, no al registrar el resultado.
  - Informe no entregado → Ver control: no existe el módulo de seguimiento.
  - Pendientes de agendar: se dejan fuera por ahora.

  **RF-ALR.f.7 — Tarjeta «Próxima reunión» (decisión 04/11/2026, pendiente de validar con la Secretaría; TSK-015-N07)**

  `GET /api/evaluations/meetings/next` (en `MeetingsController`, declarado antes de `GET :id`) devuelve la próxima reunión del comité. No tiene parámetros y es de solo lectura.

  - **Acceso**: `@Roles(SECRETARIA, PRESIDENTE)` y `@Permissions(RESOLUCION_CONVOCATORIAS)`; el handler añade `PermissionsGuard` (la clase ya aplica `JwtAuthGuard` y `RolesGuard`). Sin token: 401. EVALUADOR, INVESTIGADOR o un usuario sin el permiso vigente: 403.
  - **Qué reunión es**: la convocatoria en estado `PROGRAMADA` o `EN_CURSO` con `fecha_reunion` mayor o igual al inicio del día de hoy en America/Guayaquil, calculado con `NOW()` de la base. Así la reunión de hoy se sigue mostrando todo el día aunque su hora haya pasado (hoy ningún flujo la pasa a `CONCLUIDA`). Se excluyen `CANCELADA`, `CONCLUIDA` y las convocatorias sin `fecha_reunion`. Si hay varias, la de `fecha_reunion` más cercana y, si empatan, la de `numero_convocatoria` menor.
  - **Respuesta**: `200` con `data: null` si no hay ninguna.

  ```json
  {
    "statusCode": 200,
    "message": "Próxima reunión obtenida exitosamente",
    "data": {
      "id": "uuid", "numeroConvocatoria": "001-2026", "tipoSesion": "ORDINARIA",
      "fechaReunion": "2026-11-10T14:00:00.000Z",
      "lugar": { "nombre": "Sala del CEISH", "esVirtual": false, "enlaceReunion": null },
      "protocolosATratar": 3,
      "informesATratar": null
    }
  }
  ```

  - `lugar` es `null` si la convocatoria no tiene lugar.
  - `protocolosATratar` = `COUNT(DISTINCT protocolo_id)` de `convocatoria_protocolos` con `eliminado_en IS NULL` (0 si no hay).
  - `informesATratar` es siempre `null`: los informes de seguimiento (Sección III, RF-09.2) no se pueden agendar hasta RF-15 (`POST /evaluations/meetings` responde `SEGUIMIENTO_NO_DISPONIBLE`). `null` significa «no disponible», no «cero».
  - Se resuelve con una sola consulta SQL en el repositorio de meetings, sin relaciones nuevas entre entidades.

  **RF-ALR.f.8 — Fila «Subir resolución firmada» (decisión 24/11/2026)**

  Se añade a la consulta única de pendientes (RF-ALR.f.1) una cuarta fila:

  - **Qué la activa**: el protocolo pertenece a una convocatoria cuya sesión ya se cerró (`convocatorias.estado = CONCLUIDA`, o el cierre que defina RF-09), tiene `convocatoria_protocolos.dictamen_resultado` en `APROBADO_DEFINITIVO`, `APROBADO_CON_CONDICION` o `NO_APROBADO`, y **no** tiene una versión vigente de la carta firmada en `resolucion.resoluciones`. `SUSPENDIDO` no es resultado del pleno y no activa la fila.
  - **`estadoActual`**: «Resolución pendiente de subir».
  - **`accion` / `accionTexto`**: `SUBIR_RESOLUCION` / «Subir resolución firmada».
  - **Plazo**: `convocatorias.fecha_reunion + 96 h corridas` (`PLAZO_RESOLUCION_FIRMADA_HORAS` en `deadline-rules.ts`). Si `fecha_reunion` es null, la fila queda `SIN_PLAZO`.
  - **Vencida**: si el instante del plazo ya pasó, `estadoPlazo = VENCIDO`; la subida **no** se bloquea.
  - **Una sola fila por protocolo**: si el protocolo tiene varias versiones en la convocatoria, se toma la de la versión activa.
  - **Al subir la carta**: la fila desaparece porque el protocolo deja de cumplir «no tiene versión vigente». El cambio de estado ocurre en la misma transacción (RF-17.4).

  **Pendientes (no implementados en esta versión)**
  - a) Cierre de reuniones: ningún flujo del `MeetingsController` pasa una convocatoria a `CONCLUIDA` (solo la ruta antigua de `calls`); en `ceish_test_db` hay 63 convocatorias `PROGRAMADA` con fecha pasada.
  - b) Informes de seguimiento en el orden del día: `tipoPuntoAgenda` e `informeSeguimientoId` de `ConvocatoriaProtocoloOrmEntity` no son columnas, y `protocolo_id`, `version_id` y `fecha_plazo_normativo` son NOT NULL en la base, así que hoy no se puede guardar un punto de informe ni distinguir el tipo de punto.
  - c) `protocolCount` de `GET /evaluations/meetings` y `GET /evaluations/meetings/:id` cuenta filas (versiones) y no excluye `eliminado_en`; no coincide con `protocolosATratar`.

---

## 5. Requisitos No Funcionales

1. **Concurrencia e Integridad Transaccional**: La generación de numeración correlativa (`001-2026`) debe ser inmune a condiciones de carrera (Race Conditions) bajo solicitudes simultáneas.
2. **Seguridad y Autorización**: Todos los endpoints de gestión de convocatorias y seguimiento deben estar protegidos bajo `JwtAuthGuard` y `RolesGuard` (`SECRETARIA`, `PRESIDENTE`, `ADMIN`).
3. **Mantenibilidad y Clean Architecture**: Desacoplamiento total entre capas: Domain/Application interactúan exclusivamente a través de puertos (Interfaces), sin referencias directas a entidades de persistencia ORM.
4. **Calidad de Código y Tipado Estricto**: Cero errores de compilación TypeScript estricta (`npx tsc --noEmit`) y cumplimiento de ESLint/Prettier.

---

## 6. Casos Límite y Manejo de Excepciones

- **Concurrencia en Numeración**: Manejo controlado de códigos de error PostgreSQL `23505` (unique violation) y `40001` (serialization failure) mediante reintentos automáticos con backoff exponencial suave.
- **Cambio de Año Calendario**: El correlativo debe reiniciarse automáticamente a `001-AAAA` al registrar la primera convocatoria de un nuevo año lectivo/calendario.
- **Doble Envío / Idempotencia**: Detección de solicitudes repetidas para evitar la creación de convocatorias duplicadas idénticas en la misma fecha y lugar.
- **Expiración de Periodo de Gracia**: Si tras 30 días de gracia no se remite el informe de seguimiento, el sistema escala el expediente para revocatoria o suspensión ética por Presidencia.

---

## 7. Criterios de Finalización (Definition of Done)

1. Agendamiento de Convocatoria a Pleno con numeración secuencial atómica anual (`001-2026`), validación dura de las 3 fechas normativas y generación del PDF oficial del Orden del Día estructurado en 4 secciones.
2. Inclusión y procesamiento de Informes de Inicio, Avance (Anexo 18) y Cierre (Anexo 8) en la Sección III del Pleno con registro de pronunciamiento de 4 estados.
3. Despacho comprobable de correo único consolidado con observaciones multilínea y plazo `plazo_subsanacion_documental_dias`.
4. Generación exitosa de v2.0 con congelamiento inmutable de requisitos aprobados y plazo `plazo_condicion_dias` (inicial 30 días hábiles).
5. Verificación de calidad: 0 errores en `npx tsc --noEmit`, 100% de tests unitarios y E2E en verde.

---

## 8. Pendientes por confirmar

- ~~Entrega del informe: miércoles 12:00 posterior a la sesión (presidenta)~~ → **RESUELTO 27/10/2026 — CS-06**: plazo = fin del día de la sesión (23:59) + `entrega_dictamen_horas_tras_sesion` horas corridas (inicial 48).
- Documentos faltantes: 30 días, ¿laborables o calendario?
- Tiempo mínimo del oficio: 8 días para expedita y pleno (el SRS v3.2 decía 15).
- `dias_max_sin_convocatoria` (8) y `dias_alerta_normativo_sin_convocatoria`.
- Receso académico: no modelado; ¿suspende el plazo normativo? ¿quién lo cargaría?
- ¿El informe al Ministerio de Salud mide el cumplimiento del plazo normativo al día? De ser así, ¿se requiere precisión exacta?
- Valores de aviso por hito y si la Secretaría quiere resumen diario por correo o solo la vista dentro del sistema.
- Riesgo: lo estratifican 2 de los 4 pares (sociedad civil excluida).
- Riesgo mayor al mínimo: ¿se requieren más de 4 pares (bioética)?
- Prórroga de hasta 30 días del plazo normativo (PET): ¿se modela?
- Informe de inicio: ¿desde la aprobación (Secretaría) o desde el inicio de la ejecución (PET y carta)?
- Situación de un protocolo "No aprobado" (qué pasa después).
- `submit-risk` (`peer-assignments/:id/submit-risk`) con convocatoria vigente: ¿el endpoint exige que el protocolo esté en convocatoria (`403` si no la hay)? — RF-12.7(4b) en specs/002, DECISIÓN POR DEFECTO 28/10/2026, pendiente de confirmar con Secretaría.
- **RF-17 (resuelta 24/11/2026)**: `SUSPENDIDO` no es resultado del pleno; no hay carta de RF-17 (la suspensión es el Anexo 26, de seguimiento).
- **RF-17 (resuelta 24/11/2026)**: el cambio de estado del protocolo ocurre al subir la carta firmada, no al registrar el resultado del pleno.
- **RF-17 (resuelta 24/11/2026)**: Anexo 13 (observacional o de intervención) o Anexo 14 (ensayo clínico) según el tipo de estudio, según el PET («Dictamen de aprobación definitiva»).
- **RF-17 (resuelta 24/11/2026)**: RF-16 queda reservado para renovaciones; RF-17 es la resolución del pleno.
- **RF-14.2 a RF-14.8 (v1.7.0, PENDIENTE-CONFIRMAR con la Secretaría)**: (a) en M2, ¿se exige al menos una solicitud (corregir o agregar)? (b) ¿la Secretaría pide siempre los mismos documentos o solo los que cambiaron? (c) ¿acepta que la marca del evaluador (TSK-015-N29) proponga las solicitudes, que la Secretaría confirma o ajusta?
- **Carta de respuesta (v1.7.0, sub-tema de N29)**: ¿es un archivo, respuestas por observación dentro del sistema, o se elimina? Pendiente de la Secretaría. No hay requisito de catálogo con ese nombre (RF-14.9).
- ~~Evaluador de la versión anterior inactivo o reasignado (v1.7.0): ¿qué pasa en la v2.0 con esa asignación?~~ → **RESUELTO 30/11/2026 (v1.7.7, RF-14.5)**: el no elegible se omite y se avisa a la Secretaría; las asignaciones reasignadas (26, 27) no se copian.
- **N28-6c (v1.7.7)**: reponer un evaluador omitido (la Presidencia designa; la Secretaría registra). No se implementa en N28-6; bloquea N28-8.
- **v2.0 con solo modificaciones menores (v1.7.0)**: PET 4.2.2 (expedita): ¿esa versión pasa por convocatoria?
- **Discrepancia de plazos (v1.7.0)**: documentos faltantes: 30 en BD y según la Secretaría; 15 días laborables en PET 4.1.4, SRS y UC-02. Pendiente de confirmar (pendiente 2 de la Sección 9).
- **Decisión de 28/11/2026 (v1.7.0)**: el documento de referencia `decision-solicitud-documentos-v2-2026-11-28` no está en el repositorio; la spec se basa en la decisión transmitida por la usuaria. Pendiente: adjuntarlo o confirmarlo.
- **Plazo de la v2.0 (v1.7.0, RF-14.6)**: confirmar con la Secretaría el valor (hoy 30) y el efecto del vencimiento según PET 4.2.4.

---

## 9. Pendientes de confirmar con el comité

| # | Pendiente | RF | Estado |
|---|---|---|---|
| 1 | ¿El PET fija una regla de quórum diferente a "más de la mitad de los miembros con voto"? | RF-09.5 | PENDIENTE |
| 2 | Documentos faltantes: ¿el plazo de 30 días es laborable o de calendario? | RF-ALR / RF-07.1 en specs/001 | PENDIENTE |
| 3 | Tiempo mínimo del oficio: ¿8 días para expedita y pleno o 15 (SRS v3.2)? | RF-12.7(c) en specs/002 | PENDIENTE |
| 4 | ¿Cuál es el valor correcto de `dias_max_sin_convocatoria` y `dias_alerta_normativo_sin_convocatoria`? | RF-12.7(d) en specs/002 | PENDIENTE |
| 5 | ¿La propuesta de riesgo de pares (`submit-risk`) exige convocatoria vigente (`403` si no hay)? Confirmar con Secretaría. | RF-12.7(4b) en specs/002 | PENDIENTE |
| 6 | Vista de pendientes: ¿son correctas las filas implementadas (Validar, Asignar, Reasignar), sin plazo para Validar y Asignar, y la omisión de Aprobado con condición, Aprobado sin resolución, Informe no entregado y Pendientes de agendar? (decisiones del 04/11/2026) | RF-ALR.f.1–f.6 | PENDIENTE de validar con la Secretaría |
| 7 | Tarjeta «Próxima reunión»: ¿cuentan `PROGRAMADA` y `EN_CURSO` desde el inicio del día en Ecuador, la más cercana, con `protocolosATratar` por protocolo distinto, `informesATratar` null y acceso de SECRETARIA y PRESIDENTE? (decisiones del 04/11/2026) | RF-ALR.f.7 | PENDIENTE de validar con la Secretaría |
| 8 | ¿Cómo y cuándo pasa una convocatoria a `CONCLUIDA` (y a `EN_CURSO`)? | RF-09, RF-ALR.f.7 a) | PENDIENTE |
| 9 | Informes de seguimiento en el orden del día: columnas del tipo de punto y del informe en `convocatoria_protocolos` (hoy `protocolo_id`, `version_id` y `fecha_plazo_normativo` son NOT NULL) | RF-09.2, RF-15, RF-ALR.f.7 b) | PENDIENTE |
| 10 | ¿`protocolCount` de `GET /evaluations/meetings` debe contar protocolos distintos sin `eliminado_en`, como `protocolosATratar`? | RF-ALR.f.7 c) | PENDIENTE |
| 11 | Si el pleno registra `SUSPENDIDO`, ¿se exige carta firmada o el protocolo queda detenido sin resolución? | RF-17.1, RF-17.2 | CERRADO 24/11/2026: `SUSPENDIDO` no es resultado del pleno (Anexo 26, seguimiento); sale de RF-17 |
| 12 | ¿El cambio de estado del protocolo se aplica al registrar el resultado del pleno o al subir la carta firmada? | RF-17.1, RF-17.4 | CERRADO 24/11/2026: al subir la carta firmada |
| 13 | ¿Cómo se decide Anexo 13 (observacional/intervención) frente a Anexo 14 (ensayo clínico)? ¿Por `tipos_estudio` o por el tipo de revisión? | RF-17.2 | CERRADO 24/11/2026: por tipo de estudio, según el PET («Dictamen de aprobación definitiva») |
| 14 | ¿La numeración RF-16 queda reservada para renovaciones y RF-17 para la resolución del pleno? | RF-17 | CERRADO 24/11/2026: sí |
| 15 | Solicitud M2: ¿se exige al menos una solicitud (corregir o agregar) al subir la carta `APROBADO_CON_CONDICION`? Provisional (v1.7.4): regla en una sola constante | RF-14.3 | PROVISIONAL (Secretaría) |
| 16 | ¿La Secretaría pide siempre los mismos documentos o solo los que cambiaron? | RF-14.2 a RF-14.4 | PENDIENTE (Secretaría) |
| 17 | ¿Acepta que la marca del evaluador (TSK-015-N29) proponga las solicitudes que la Secretaría confirma o ajusta? | RF-14.2, N29 | PENDIENTE (Secretaría) |
| 18 | Carta de respuesta: ¿archivo, respuestas por observación dentro del sistema, o se elimina? | N29 | PENDIENTE (Secretaría) |
| 19 | Evaluador de la versión anterior inactivo o reasignado: ¿qué pasa en la v2.0? | RF-14.5 | CERRADO 30/11/2026 (usuaria): se omite el no elegible y se avisa a la Secretaría; la reposición es N28-6c |
| 20 | v2.0 con solo modificaciones menores (PET 4.2.2, expedita): ¿pasa por convocatoria? | RF-14 | PENDIENTE |
| 21 | Plazo documental: ¿30 días (BD y Secretaría) o 15 días laborables (PET 4.1.4, SRS, UC-02)? | RF-14.6, RF-07.1 | PENDIENTE |
| 22 | Plazo de la v2.0 (`plazo_condicion_dias`, [PROPUESTA] 30) y efecto del vencimiento según PET 4.2.4 (verificar el texto del PET) | RF-14.6 | PENDIENTE |
| 23 | Asignación de los 140 pares (protocolo, código) duplicados a versiones, antes de N28-1 | RF-14.9, TSK-015-N28-1 | DECIDIDA (v1.7.1, RF-14.10); se aplica en TSK-015-N28-1 (PR-1) |
