# Registro de deuda técnica — spec-003 (flujo MVP)

**Propósito:** lista viva de bugs, huecos y decisiones pendientes encontrados al probar el backend. Lo que figura aquí **no se corrige** en la tarea que lo encontró: cada entrada se atiende en una tarea propia, que se registra en el `tasks-*.md` correspondiente.

**Creado:** 05/12/2026, en TSK-015-N28-8 (`test/ciclo-v2-completo.e2e-spec.ts`).

## Cómo añadir una entrada

1. Usa el siguiente id libre (`DT-xx`). No reutilices ni renumeres ids.
2. Rellena todas las columnas. En «Cómo reproducir» va el nombre exacto de la prueba que lo demuestra:
   - un bug lleva una prueba `it.failing(...)` que afirma el comportamiento correcto;
   - un punto «a decidir» lleva un `it.todo('DT-xx: …')` y, si existe, la prueba que fija el comportamiento actual.
3. Solo se anotan hechos verificados (salida de una prueba o lectura del código con archivo y línea). Lo que no esté verificado se marca **HIPÓTESIS**.
4. Gravedad: **alta** (seguridad, integridad de datos o versión aprobada alterada), **media** (efecto visible o datos inconsistentes recuperables), **baja** (respuesta incorrecta sin efecto en los datos).
5. Estados posibles: `ABIERTA`, `A DECIDIR`, `EN TAREA <TSK>`, `CERRADA <commit>`. Al corregir, la prueba `it.failing` pasa a ser `it`.

## 1. Hallazgos nuevos

En la columna «Cómo reproducir», las pruebas están en `test/ciclo-v2-completo.e2e-spec.ts`, dentro del bloque `N28-8 adversarial`.

| ID | Fecha | Origen | Descripción | Gravedad | Cómo reproducir (nombre de la prueba) | Estado |
|---|---|---|---|---|---|---|
| DT-01 | 05/12/2026 | N28-8 | **Finalizar la recepción dos veces no es idempotente.** Con la recepción ya en 10, un segundo `POST reception/protocol/:id/finalize` responde 201 y hace tres cosas: reescribe `recepciones.fecha_recepcion` (ejemplo medido: de 12:35:40 a 12:35:55), reenvía `sendReceptionComplete` y vuelve a avisar a la Presidencia (`notifyPresidentNewProtocol`). Las asignaciones no cambian: la activación sí es idempotente. | media | `DT-01: finalizar dos veces no reescribe la fecha de recepción de la v2.0 ni reenvía la constancia` | ABIERTA |
| DT-02 | 05/12/2026 | N28-8 | **Validar un documento de la v1 modifica el checklist de la v1.** Con la v2.0 vigente, `POST reception/document/:id/validate` sobre un documento de la v1 responde 201 y cambia el requisito de la v1 de `RECHAZADO` a `APROBADO`. `validateDocument` solo rechaza la fila espejo; no comprueba que el documento sea de la versión vigente. Esto rompe la inmutabilidad de la versión evaluada (RF-14). | alta | `DT-02: validar en la v2.0 un documento de la v1 no modifica el checklist de la v1` | ABIERTA |
| DT-03 | 05/12/2026 | N28-8 | **La subida acepta cualquier clave de almacenamiento.** `POST /protocols/:id/upload-document` admite como `path` la clave de un objeto de otro protocolo (`protocols/<otro>/v1/…`) y responde 201. Después, `GET reception/document/:id/download-url` entrega al investigador una URL firmada para ese objeto ajeno. No hay validación de prefijo de la clave. | alta | `DT-03: el investigador no puede registrar como documento propio la clave de almacenamiento de otro protocolo` | ABIERTA |
| DT-04 | 05/12/2026 | N28-8 | **`statusId` de validación sin validar.** `POST reception/document/:id/validate` con `statusId: 99` responde 201 y deja el requisito en `RECHAZADO`: cualquier valor distinto de 1 se trata como rechazo. Lo correcto es 400. | baja | `DT-04: validar con un estado de validación inexistente responde 400 sin cambiar el requisito` | ABIERTA |
| DT-05 | 05/12/2026 | N28-8 | **Subida a un protocolo sin versión activa.** Con `version_actual_id = NULL`, `POST /protocols/:id/upload-document` responde 201 y crea un `recepcion.documentos` con `version_id` NULL. En el mismo caso, finalize y la reposición sí responden 4xx. | media | `DT-05: subir un documento a un protocolo sin versión activa responde 4xx y no deja un documento sin versión` | ABIERTA |
| DT-06 | 05/12/2026 | N28-8 | **Dictamen enviado dos veces a la vez: respuesta variable.** Dos `POST /evaluations/submit` simultáneos sobre la misma asignación dejan **una sola** evaluación y la asignación queda en 7: los datos están bien. Sin embargo, la segunda respuesta varía entre corridas (201 o 400). En serie, la segunda siempre es 400. Falta decidir si debe ser siempre 400. **HIPÓTESIS** (no verificada): con 201/201 se envía dos veces `sendEvaluationSubmitted`. | baja | `dos envíos simultáneos del mismo dictamen dejan una sola evaluación (la segunda respuesta varía: 201 o 400)` y `it.todo` `DT-06: …` | A DECIDIR |
| DT-07 | 05/12/2026 | N28-8 | **La misma v2.0 se agenda en dos convocatorias.** `POST /evaluations/meetings` acepta dos veces seguidas la misma versión ya activada y con el plazo vencido: responde 201 las dos veces y quedan 2 filas en `convocatoria_protocolos`. Falta decidir si debe rechazarlo (409) o si se admite para reprogramar. | media | `la misma v2.0 se puede agendar en dos convocatorias (comportamiento actual)` y `it.todo` `DT-07: …` | A DECIDIR |
| DT-08 | 05/12/2026 | N28-8 | **Firmar el acta legacy responde 500.** `POST /evaluations/calls/minutes/:id/sign` sobre una sesión con convocatoria responde 500, con este error de Postgres: `operator does not exist: uuid = character varying`. Verificado en `ceish_test_db`: `evaluacion.sesiones.convocatoria_id` es `character varying`, mientras que `evaluacion.convocatorias.id` es `uuid`, y el ORM declara la columna como `uuid` (`session.entity.orm.ts:32`). **HIPÓTESIS**: falla la consulta de `finalizeSessionAndProtocols` (`calls.service.ts:474-481`). Es ruta legacy (ver «Retirar createCall y triggerCorrectionFlow» en la sección 2). | baja | `DT-08: firmar el acta legacy de una sesión con convocatoria no responde 500` | ABIERTA |

**Hecho verificado, sin entrada propia** (complementa la deuda «Retirar `createCall` y `triggerCorrectionFlow`»): `calls.service.ts:488-489` dispara `triggerCorrectionFlow` cuando `dictamen_resultado` vale `'APROBADO_CON_CONDICIONES'` o `'25'`. La restricción `ck_cp_dictamen_resultado` (`2000000000000-ConvocatoriaProtocoloResultados.ts:34-37`) solo admite `APROBADO_DEFINITIVO`, `APROBADO_CON_CONDICION` y `NO_APROBADO`, así que ese disparo no se alcanza con datos que la base acepte. Lo fija la prueba `firmar el acta legacy con «aprobado con condición» no crea otra versión sobre la v2.0 (triggerCorrectionFlow no se alcanza: ck_cp_dictamen_resultado)`.

## 2. Deuda ya registrada (enlaces)

No se copia el texto: la fuente es el documento enlazado. En las referencias, `tasks` es `tasks-rf15-seguimiento.md`.

| ID original | Dónde está registrada | Prueba de N28-8 que la toca |
|---|---|---|
| N28-6d — guardas en la vía `verificarRequisitos` | `tasks` § TSK-015-N28, N28-6d | — |
| N28-6e — `my-pending` sin el estado 7 | `tasks` § N28-6e; `spec.md` RF-14.14 hallazgo 8 | — |
| N28-6f — reasignar una asignación sin `perfil_id` | `tasks` § N28-6f; `spec.md` RF-14.14 hallazgo 9 | — |
| N28-6i — estado persistente de la espera | `tasks` § N28-6i | — |
| Escrituras de asignación fijas a la v1 | `tasks` § N28-6j (notas de la tarea) | — |
| Reasignación en la v2 | `tasks` § «Reasignación en la v2 — tarea aparte» | — |
| Selector de versión en el frontend | `tasks` § «Selector de versión en el frontend — tarea aparte» | — |
| Retirar `createCall` y `triggerCorrectionFlow` | `tasks` § «Retirar `createCall` y `triggerCorrectionFlow`» | `[deuda registrada createCall] POST /evaluations/calls no agenda una v2.0 en espera (filas en 5)` (`it.failing`); ver también DT-08 |
| F-1 — reemplazar una carta «aprobado con condición» responde 500 | `tasks` § N28-6c, nota 5 («Tarea de backend») | `[deuda registrada F-1] reemplazar la carta «aprobado con condición» no responde 500 ni crea otra versión` (`it.failing`). Causa observada en el registro: `uq_versiones_protocolo_numero` |
| PDFs huérfanos | `tasks` § N28-6c, nota 5 | — |
| Hallazgo 10 — `fecha_inicio` fuera de la elegibilidad | `tasks` § notas de N28-6c («`fecha_inicio` fuera de la elegibilidad») | `[deuda registrada hallazgo 10] un evaluador con el rol aún no vigente (fecha_inicio futura) no se activa` (`it.failing`) |
| H4 (#16), H5 (#17), H6 (#18), H8 (#20), H9 (#21), H10 (#22) | `spec.md`, hallazgos 13 a 22 (v1.7.12) | — |
| `@nestjs/swagger` en la capa de aplicación | `src/modules/evaluations/application/use-cases/get-active-assignments.use-case.ts` (importa `@nestjs/swagger`; rompe la regla hexagonal de la constitución) | — |
