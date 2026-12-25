# Desglose de Tareas de Implementación (TDD): RF-15 Seguimiento Post-Aprobación, Anexo 18 y Anexo 8

**Especificación de Referencia:** `specs/003-flujo-mvp/spec.md` (Versión 1.4.1, HU-015, RF-15.1, RF-15.2)  
**Plan Técnico de Referencia:** `specs/003-flujo-mvp/plan-rf15-seguimiento.md`  
**Proyecto:** CEISH-ESPOCH Backend  
**Documento Target:** `specs/003-flujo-mvp/tasks-rf15-seguimiento.md`  
**Metodología:** TDD Estricto (Test Red ➔ Implementation Green ➔ Refactor), Arquitectura Hexagonal.

---

## Leyenda de Notaciones
- `[P]`: Tarea ejecutable en paralelo con otras del mismo bloque (sin dependencias cruzadas).
- `EARS 1`: Pre-llenado de agenda (Inicio 30 días, Avances, Renovación 60 días antes, Cierre 60 días) y configuración por la Secretaría al emitir la carta.
- `EARS 2`: Recepción de Anexo 18 (Avances) y Anexo 8 (Cierre Final).
- `EARS 3`: Alertas preventivas parametrizadas según RF-ALR (`alerta_offsets_dias` [7, 1] para hitos generales; `alerta_renovacion_offsets_dias` [90, 60, 15] para renovación) y cambio directo a `VENCIDO` + aviso a la Secretaría al vencer el plazo. Sin gracia automática (decisión 08/12/2026).

---

## Fase 1: Setup y Estructura Base

### Task T001 [P]
- **Descripción**: Crear directorios hexagonales para el módulo de seguimiento `follow-up`.
- **Archivos Afectados**:
  - `src/modules/follow-up/domain/entities/`
  - `src/modules/follow-up/application/dtos/`
  - `src/modules/follow-up/application/services/`
  - `src/modules/follow-up/infrastructure/controllers/`
- **Dependencias**: Ninguna
- **Cobertura Plan**: Sección 2 (Estructura de Módulos)

### Task T002 [P]
- **Descripción**: Definir la entidad ORM `AgendaEntregableOrmEntity` (`seguimiento.agenda_entregables`).
- **Archivos Afectados**: `src/modules/follow-up/infrastructure/database/entities/agenda-entregable.orm-entity.ts`
- **Dependencias**: T001
- **Cobertura Plan**: Sección 2 (Entidades ORM Afectadas), `EARS 1`

### Task T003 [P]
- **Descripción**: Definir la entidad ORM `InformeSeguimientoOrmEntity` (`seguimiento.informes_seguimiento`).
- **Archivos Afectados**: `src/modules/follow-up/infrastructure/database/entities/informe-seguimiento.orm-entity.ts`
- **Dependencias**: T001
- **Cobertura Plan**: Sección 2 (Entidades ORM Afectadas), `EARS 2`

---

## Fase 2: Tests Unitarios de Dominio (TDD Red)

### Task T004 [P]
- **Descripción**: Escribir prueba unitaria en ROJO para la generación de la agenda sugerida por defecto al aprobar un protocolo (Informe de Inicio a 30 días, Avances, Renovación a 60 días antes, Cierre Anexo 8 a 60 días).
- **Archivos Afectados**: `src/modules/follow-up/application/services/generate-schedule.use-case.spec.ts`
- **Dependencias**: T001
- **Cobertura Plan**: Sección 4 (Algoritmo A.1), `EARS 1`

### Task T005 [P]
- **Descripción**: Escribir prueba unitaria en ROJO para la configuración de la agenda por la Secretaría al emitir la carta.
- **Archivos Afectados**: `src/modules/follow-up/application/services/update-schedule.use-case.spec.ts`
- **Dependencias**: T001
- **Cobertura Plan**: Sección 4 (Algoritmo A.2), `EARS 1`

### Task T006 [P]
- **Descripción**: Escribir prueba unitaria en ROJO para la recepción de entregables oficiales (Anexo 18 para avances y Anexo 8 para cierre).
- **Archivos Afectados**: `src/modules/follow-up/application/services/process-deliverable.use-case.spec.ts`
- **Dependencias**: T001
- **Cobertura Plan**: Sección 4 (Algoritmos), `EARS 2`

### Task T007 [P]
- **Descripción**: Escribir prueba unitaria en ROJO para la auditoría de alertas preventivas por hito según RF-ALR (`alerta_offsets_dias` [7, 1] para hitos generales; `alerta_renovacion_offsets_dias` [90, 60, 15] para renovación) y el cambio directo a `VENCIDO` + aviso a la Secretaría al vencer el plazo (sin gracia, sin SUSPENDIDO automático).
- **Archivos Afectados**: `src/modules/follow-up/application/services/audit-deliverable-grace.service.spec.ts`
- **Dependencias**: T001
- **Cobertura Plan**: Sección 4 (Algoritmos B y C), `EARS 3`

---

## Fase 3: Core y Lógica de Dominio (TDD Green)

### Task T008
- **Descripción**: Implementar `GenerateScheduleUseCase` respondiendo a la prueba T004 (pre-cálculo de fechas por defecto).
- **Archivos Afectados**: `src/modules/follow-up/application/services/generate-schedule.use-case.ts`
- **Dependencias**: T004
- **Cobertura Plan**: Sección 4 (Algoritmo A.1), `EARS 1`

### Task T009
- **Descripción**: Implementar `UpdateScheduleUseCase` respondiendo a la prueba T005 (edición manual de la Presidencia).
- **Archivos Afectados**: `src/modules/follow-up/application/services/update-schedule.use-case.ts`
- **Dependencias**: T005
- **Cobertura Plan**: Sección 4 (Algoritmo A.2), `EARS 1`

### Task T010
- **Descripción**: Implementar `ProcessDeliverableUseCase` respondiendo a la prueba T006 (validación de Anexo 18 vs Anexo 8 y cambio de estado a `ENTREGADO`).
- **Archivos Afectados**: `src/modules/follow-up/application/services/process-deliverable.use-case.ts`
- **Dependencias**: T006
- **Cobertura Plan**: Sección 4, `EARS 2`

### Task T011
- **Descripción**: Implementar `CheckDeliverableDeadlinesService` respondiendo a la prueba T007 (alertas preventivas, cambio directo a `VENCIDO` y notificación a la Secretaría al expirar el plazo; sin gracia automática).
- **Archivos Afectados**: `src/modules/follow-up/application/services/audit-deliverable-grace.service.ts`
- **Dependencias**: T007
- **Cobertura Plan**: Sección 4 (Algoritmos B y C), `EARS 3`

---

## Fase 4: API REST, DTOs e Integración de Cron / Job

### Task T012 [P]
- **Descripción**: Crear DTO `ConfigureScheduleDto` para la configuración de agenda por la Secretaría al emitir la carta.
- **Archivos Afectados**: `src/modules/follow-up/application/dtos/configure-schedule.dto.ts`
- **Dependencias**: T001
- **Cobertura Plan**: Sección 5 (Contrato API REST)

### Task T013 [P]
- **Descripción**: Crear DTO `SubmitReportDto` para la recepción de Anexo 18 / Anexo 8.
- **Archivos Afectados**: `src/modules/follow-up/application/dtos/submit-report.dto.ts`
- **Dependencias**: T001
- **Cobertura Plan**: Sección 5 (Contrato API REST)

### Task T014
- **Descripción**: Crear `FollowUpController` exponiendo `PUT /api/follow-up/protocols/:id/schedule` y `POST /api/follow-up/protocols/:id/deliverables/:deliverableId/submit`.
- **Archivos Afectados**: `src/modules/follow-up/infrastructure/controllers/follow-up.controller.ts`
- **Dependencias**: T008, T009, T010, T012, T013
- **Cobertura Plan**: Sección 5 (Contrato API REST)

### Task T015
- **Descripción**: Registrar el servicio de auditoría `AuditDeliverableGraceService` dentro de un Scheduler / Cron interno de NestJS en `FollowUpModule`.
- **Archivos Afectados**: `src/modules/follow-up/follow-up.module.ts`
- **Dependencias**: T011, T014
- **Cobertura Plan**: Sección 2 (Estructura de Módulos)

---

## Fase 5: Pruebas E2E y Verificación Obligatoria

### Task T016
- **Descripción**: Crear prueba E2E `follow-up.e2e-spec.ts` probando la configuración de agenda por Secretaría, la recepción del Anexo 17 y el cambio directo a `VENCIDO` tras vencer la fecha límite (sin gracia).
- **Archivos Afectados**: `test/follow-up.e2e-spec.ts`
- **Dependencias**: T015
- **Cobertura Plan**: Sección 7 (Estrategia E2E), `EARS 1`, `EARS 2`, `EARS 3`

### Task T017
- **Descripción**: Verificación obligatoria de la Constitución: `npm test`, `npm run test:e2e`, `npm run lint` y `npm run format`.
- **Archivos Afectados**: Todo el proyecto.
- **Dependencias**: T016
- **Cobertura Plan**: Sección 7 (Definition of Done), Constitución del Proyecto

---

## Fase 6: Nuevas Tareas RF-ALR (Pendientes de código)

### Task TSK-015-N01 - [ ] PENDIENTE
- **ID Único**: `TSK-015-N01`
- **Requisito Relacionado**: `RF-ALR`, `RF-15.2`
- **Criterio EARS**: `EARS 3`
- **Acción**: `MODIFICAR`
- **Archivos Afectados**:
  - `src/modules/follow-up/application/services/audit-deliverable-grace.service.ts`
- **Dependencias**: `T011`
- **Descripción**: Conectar `AuditDeliverableGraceService` con el sistema centralizado de alertas RF-ALR: para hitos generales (INFORME_INICIO, INFORME_AVANCE, INFORME_FINAL_CIERRE) usar `alerta_offsets_dias` [7, 1]; para el hito `RENOVACION_AVAL` usar `alerta_renovacion_offsets_dias` [90, 60, 15]. Los offsets deben leerse desde la configuración del sistema, no estar hardcodeados. Usar `Intl.DateTimeFormat` con zona `America/Guayaquil` para comparaciones de fecha (nunca `.toISOString().split('T')[0]`).
- **Tests**: `audit-deliverable-grace.service.spec.ts`.
- **Criterio "Hecho cuando:"**: Tests confirman que un hito general dispara alertas a 7 y 1 días, y el hito de renovación dispara alertas a 90, 60 y 15 días, leyendo ambos parámetros desde configuración.

### Task TSK-015-N02 - [ ] PENDIENTE
- **ID Único**: `TSK-015-N02`
- **Requisito Relacionado**: `RF-ALR`, `RF-16.1`
- **Criterio EARS**: `EARS 3`
- **Acción**: `CREAR`
- **Archivos Afectados**:
  - `src/modules/follow-up/application/services/renewal-alert.service.ts`
- **Dependencias**: `TSK-015-N01`
- **Descripción**: Implementar servicio dedicado `RenewalAlertService` que procesa los tres avisos de renovación definidos en `alerta_renovacion_offsets_dias` [90, 60, 15]: (i) aviso a 90 días — equivale al anterior "3 meses antes"; (ii) aviso a 60 días — fecha límite para presentar la solicitud; (iii) aviso a 15 días — recordatorio final. Notificar a Investigador y Secretaría en cada disparo. Ver RF-16.1 en `specs/001-flujo-mvp/spec.md` v3.3.1.
- **Tests**: `renewal-alert.service.spec.ts`.
- **Criterio "Hecho cuando:"**: Tests unitarios validan los tres avisos con los offsets del parámetro, la lista de destinatarios (Investigador + Secretaría) y que el aviso a 90 días reemplaza la lógica antigua de "3 meses antes".

### Task TSK-015-N03 - [x] COMPLETADO (PR-C1 feat/system-params)
- **ID Único**: `TSK-015-N03`
- **Requisito Relacionado**: `RF-ALR`, `RF-CAL`, `RF-12.7(c)`, `RF-12.7(d)`
- **Criterio EARS**: `EARS 3`
- **Acción**: `CREAR`
- **Archivos Afectados**:
  - Nuevo módulo o servicio dentro de `src/shared/` o `src/modules/system-params/`
  - Migración TypeORM nueva para la tabla `sistema.parametros_sistema`
- **Dependencias**: Ninguna (esta tarea es prerrequisito de `TSK-015-N01` y `TSK-015-N02` para offsets configurables, y de PR-C para feriados)
- **Descripción**: Crear la tabla `sistema.parametros_sistema` y su entidad/servicio en NestJS para almacenar parámetros configurables del sistema. Sembrar los valores iniciales derivados de las constantes en `deadline-rules.ts`.
  - **Hallazgo Paso 1 (b)**: No existe ninguna entidad, repositorio ni servicio para `sistema.parametros_sistema` en el código actual (búsqueda en `src/` sin resultados). Las tareas `TSK-015-N01` y `TSK-015-N02` que requieren leer offsets desde configuración quedan bloqueadas hasta que esta tarea esté completa.
  - Parámetros mínimos a sembrar: `alerta_offsets_dias` ([7, 1]), `alerta_renovacion_offsets_dias` ([90, 60, 15]), `dias_max_sin_convocatoria` (8), `plazo_revision_oficio_dias` (8). (`plazo_gracia_seguimiento_dias` no se usa en la fase 1.)
  - Feriados del Ecuador 2026: **Pendiente de verificar** — lista oficial de feriados a obtener de fuente autorizada (IESS/gobierno) antes de sembrar.
- **Tests**: Prueba unitaria del servicio de lectura de parámetros; verificación de migración (`up`/`down`).
- **Criterio "Hecho cuando:"**: `SystemParamsService.get(key)` retorna el valor sembrado para los parámetros numéricos; la tabla `sistema.parametros_sistema` existe con los 5 parámetros del flujo de evaluación: `plazo_subsanacion_documental_dias`, `plazo_revision_oficio_dias`, `entrega_evaluacion_dias_habiles_tras_reunion`, `evaluador_urgente_umbral_dias` (PR-C1) y `plazo_condicion_dias` (PR-C2). Los parámetros tipo array (`alerta_offsets_dias`, `alerta_renovacion_offsets_dias`) se difieren a `TSK-015-N01`, que extenderá el esquema de valor para soportar arrays.
- **Nota v1**: los cambios por BD requieren reiniciar el backend (caché en memoria); sin endpoint de edición ni recarga en vivo.

### Task TSK-015-N04 - [ ] PENDIENTE
- **ID Único**: `TSK-015-N04`
- **Requisito Relacionado**: `RF-CAL`
- **PR**: PR-C6 (`feat/ecuador-holidays`)
- **Criterio EARS**: `EARS 3`
- **Acción**: `CREAR`
- **Archivos Afectados**:
  - `src/shared/services/ecuador-holidays.service.ts` (nuevo)
  - `src/shared/services/deadline-calculator.service.ts` (modificar para consumir feriados)
- **Dependencias**: `TSK-015-N03` (los feriados pueden almacenarse en `sistema.parametros_sistema` o en tabla dedicada)
- **Descripción**: Implementar una biblioteca interna de feriados de Ecuador que alimente `BusinessDayCalculator.calculateDeadlineDateString({ holidays })`. Requisitos: (i) sin acceso a internet en runtime; (ii) sin carga manual en cada despliegue; (iii) los feriados se almacenan como datos en BD (seeder en migración) o como constante estática en código.
  - **Hallazgo Paso 1 (e)**: `BusinessDayCalculator` ya acepta `holidays: string[]` pero siempre recibe `[]` (`deadline-calculator.service.ts`). La integración es mínima: proveer la lista de fechas.
  - **Fuente oficial de feriados Ecuador**: **Pendiente de verificar** — obtener lista oficial de feriados nacionales del Ecuador para años 2026+ desde fuente gubernamental (IESS, MRL u otra).
- **Tests**: Prueba unitaria con feriado conocido: si 2026-11-02 (Día de los Difuntos) es feriado y la fecha límite caería en ese día, el cálculo lo debe saltar.
- **Criterio "Hecho cuando:"**: `BusinessDayCalculator.calculateDeadlineDateString({ ..., holidays: ['2026-11-02'] })` salta el 2 de noviembre; la lista de feriados 2026 está sembrada y `EcuadorHolidaysService.getHolidays(year)` retorna el array correcto.

### Task TSK-015-N05 - [~] EN PROGRESO (PR-C1 y PR-C2 — C2 cableado parcial)
- **ID Único**: `TSK-015-N05`
- **Requisito Relacionado**: `RF-CAL` (spec-001), `RF-07.1`, `RF-09.1`, `RF-12.7`, `RF-14.1`, `RF-15`
- **PR**: PR-C1 (`feat/system-params`) y PR-C2 (`feat/system-params-followup`), dependiente de TSK-015-N03
- **Estado C1 (cableado):** `plazo_subsanacion_documental_dias`, `plazo_revision_oficio_dias`, `entrega_evaluacion_dias_habiles_tras_reunion`, `evaluador_urgente_umbral_dias` → cableados y funcionando con fallback. Email template recibe `plazo` dinámico.
- **Estado C2 (cableado):** `plazo_condicion_dias` → cableado en `ProtocolDeadlineService.getCondicionDias()` y consumido por `calculateSubsanacionDeadline()`, `resolutions.service.ts` y `evaluations.service.ts`. La constante `PLAZO_CONDICION_DIAS` ya no se usa directamente en el flujo canónico (queda solo en `deadline-rules.ts` como fallback y en `calls.service.ts` como deuda legacy).
- **Pendiente (PR independiente, sin asignación aún — plazos normativos):** `plazo_normativo_expedita_dias` y `plazo_normativo_pleno_dias` requieren un PR independiente: hay que retirar el getter `responseDeadline` del ORM entity `ProtocolOrmEntity` (lógica de negocio en infraestructura) y migrar sus llamadores, incluyendo `calls.service.ts` (actualmente fuera de límites). No está atado a C3, C4, C5 ni C6.
- **Pendiente C5 (alertas, seguimiento):** alertas (`alerta_offsets_dias`, `alerta_renovacion_offsets_dias`) y otros parámetros de seguimiento.
- **Nota sobre entrega de evaluación (RF-09.1):** La entrega es `reunión + 2 días hábiles a las 12:00 America/Guayaquil` para cualquier día de la semana, incluidas reuniones extraordinarias. Los feriados quedan excluidos del cálculo hasta `TSK-015-N04`.
- **Criterio EARS**: Cuando `SystemParamsService` esté disponible, las constantes parametrizables de `deadline-rules.ts` se leen desde `sistema.parametros_sistema` con fallback al valor hardcodeado.
- **Acción**: `MODIFICAR`
- **Descripción**: Definir cuáles constantes de `deadline-rules.ts` son parametrizables vía BD y cuáles permanecen como constantes estáticas en código.
  - **Parametrizables (leer de BD via `SystemParamsService`, fallback al valor actual):**
    - `plazo_subsanacion_documental_dias` = 30 (RF-07.1 / RF-13) — fallback: `PLAZO_SUBSANACION_DOCUMENTAL_DIAS` ✅ C1
    - `plazo_condicion_dias` = 30 (RF-14.1) — fallback: `PLAZO_CONDICION_DIAS` ✅ C2
    - `plazo_revision_oficio_dias` = 8 (RF-12.7(c)) — fallback: `PLAZO_REVISION_OFICIO_DIAS` ✅ C1
    - `plazo_normativo_expedita_dias` = 45 (RF-CAL) — fallback: `PLAZO_NORMATIVO_EXPEDITA_DIAS` 🔲 PR independiente (sin asignación aún)
    - `plazo_normativo_pleno_dias` = 60 (RF-CAL) — fallback: `PLAZO_NORMATIVO_PLENO_DIAS` 🔲 PR independiente (sin asignación aún)
    - `entrega_evaluacion_dias_habiles_tras_reunion` = 2 (RF-09.1) — fallback: `ENTREGA_EVALUACION_DIAS_HABILES_TRAS_REUNION` ✅ C1
    - `evaluador_urgente_umbral_dias` = 2 (RF-09.1) — valor provisional, **pendiente de confirmar con presidente/secretaria** — fallback: `EVALUADOR_URGENTE_UMBRAL_DIAS` ✅ C1
    - `alerta_offsets_dias` = [7, 1] (RF-ALR) 🔲 C5 (TSK-015-N01, requiere soporte array)
    - `alerta_renovacion_offsets_dias` = [90, 60, 15] (RF-16.1) 🔲 C5 (TSK-015-N01, requiere soporte array)
    - `plazo_gracia_seguimiento_dias` — **no se usa en la fase 1** (vencimiento directo a VENCIDO; decisión 08/12/2026)
    - `plazo_informe_inicio_dias` = 30 (RF-15.1) — fallback: `PLAZO_INFORME_INICIO_DIAS` 🔲 C5
    - `dias_max_sin_convocatoria` = 8 (RF-12.7(d)) — fallback: `DIAS_MAX_SIN_CONVOCATORIA` 🔲 C4
    - **`DIAS_ALERTA_NORMATIVO_SIN_CONVOCATORIA`**: sin valor definido aún — **parametrizable, valor pendiente de confirmación con presidente/secretaria** 🔲 C4
    - **Plazo OBSERVADO (estado RF-15.2)**: 15 días calendario desde TSK-016-SG09d (spec v1.7.48, 18/12/2026; el PET dice "no mayor a treinta días"). ~~30 días hábiles.~~ Clave prevista: `plazo_observaciones_seguimiento_dias`. ~~A sembrar y cablear en C5.~~ Sembrada en TSK-016-SG09 (migración `2000000000013`; los días hábiles confirmados el 17/12/2026 quedaron reemplazados el 18/12/2026, migración `2000000000016`). **No sembrar en C2.**
  - **No parametrizables (constantes de diseño fijas en código):**
    - `ENTREGA_EVALUACION_HORA_CORTE = '12:00'` — parte del protocolo de entrega, cambiar requeriría coordinación con frontend.
    - `ENTREGA_EVALUACION_ZONA_HORARIA = 'America/Guayaquil'` — constante geográfica institucional.
- **Dependencias**: `TSK-015-N03` (SystemParamsService debe existir primero)
- **Archivos afectados:**
  - `src/shared/deadlines/deadline-rules.ts` — los valores hardcodeados pasan a ser fallback.
  - Servicios que usen las constantes parametrizables — inyectar `SystemParamsService` donde sea necesario.
- **Tests**: Prueba unitaria: si `SystemParamsService.get('plazo_subsanacion_documental_dias')` retorna `20`, el servicio usa `20`; si retorna `null`, usa el fallback `30`. Ídem para `plazo_condicion_dias`.
- **Criterio "Hecho cuando:"**: Al menos las constantes listadas se leen desde BD en runtime; la prueba de fallback pasa en verde; `npx tsc --noEmit` limpio.

### Task TSK-015-N06 - [x] COMPLETADO (rama feat/rf-alr-f-pendientes)
- **ID Único**: `TSK-015-N06`
- **Requisito Relacionado**: `RF-ALR.f` (spec-003 v1.5.2, RF-ALR.f.1 a f.6), `RF-EST.1` (spec-001, `resolveProtocolStage`)
- **Criterio EARS**: **Cuando** la Secretaría consulte `GET /api/secretaria/pendientes`, **el sistema debe** devolver en una sola consulta sus pendientes VALIDAR, ASIGNAR y REASIGNAR, con `estadoPlazo` calculado en America/Guayaquil, ordenados con los vencidos primero y con los totales por grupo.
- **Acción**: `CREAR` (módulo nuevo) y `MODIFICAR` (`AppModule`)
- **Archivos Afectados**:
  - CREAR `src/modules/secretaria/secretaria.module.ts`
  - CREAR `src/modules/secretaria/domain/pending-item.ts` — enums `PendingAction`, `DeadlineGroup` y tipos de fila
  - CREAR `src/modules/secretaria/domain/services/classify-deadline.ts` — clasificación de `estadoPlazo` y domingo de la semana en Ecuador (usa `toCalendarDateString` de `deadline-calculator.service.ts`)
  - CREAR `src/modules/secretaria/domain/services/classify-deadline.spec.ts`
  - CREAR `src/modules/secretaria/domain/ports/pending-items.repository.port.ts`
  - CREAR `src/modules/secretaria/application/services/pending-items.service.ts` — etapa con `resolveProtocolStage`, orden, filtro y totales
  - CREAR `src/modules/secretaria/application/services/pending-items.service.spec.ts`
  - CREAR `src/modules/secretaria/application/dtos/pending-items-query.dto.ts` — `filtro` con `@IsOptional` + `@IsIn`
  - CREAR `src/modules/secretaria/application/dtos/pending-items-response.dto.ts`
  - CREAR `src/modules/secretaria/infrastructure/repositories/pending-items.typeorm.repository.ts` — una consulta SQL parametrizada con CTEs y `UNION ALL`
  - CREAR `src/modules/secretaria/infrastructure/controllers/secretaria.controller.ts` — `@Roles(SECRETARIA)` + `@Permissions(DASHBOARD_VENCIMIENTOS)`
  - CREAR `test/secretaria-pendientes.e2e-spec.ts`
  - MODIFICAR `src/app.module.ts` — registrar `SecretariaModule`
- **Dependencias**: TSK-001.2 (`resolveProtocolStage`), TSK-002-N44 (`fecha_limite_ts` al agendar)
- **Descripción**: Vista unificada de pendientes de la Secretaría según RF-ALR.f.1–f.5. Sin migraciones. Las filas a) y b) llevan `fechaPlazo = null` y `estadoPlazo = SIN_PLAZO`; la fila c) usa el plazo vencido más antiguo del protocolo. No se implementan las filas de RF-ALR.f.6.
- **Tests**:
  - Unitarias: clasificación de `estadoPlazo` (plazo que ya pasó hoy, vence hoy más tarde, domingo de la semana, lunes siguiente, sin plazo, 23:30 en Ecuador cuando en UTC ya es el día siguiente); orden, filtro y totales del servicio.
  - E2E `test/secretaria-pendientes.e2e-spec.ts` con login real (`secretaria@test.com`, `presidente@test.com`; la contraseña se lee de `E2E_TEST_ACCOUNTS_PASSWORD`): filas a/b/c, exclusiones, filtros, totales, 400, 401 y 403 para PRESIDENTE. Datos con prefijo `ZZ_TEST_PEND_`, borrados en `beforeAll` y `afterAll` (residuos = 0).
- **Criterio "Hecho cuando:"**: tsc, `nest build`, unitarias y E2E (suite nueva 2 veces seguidas y la corrida completa con `--runInBand`) en verde; eslint limpio en los archivos tocados; mutaciones de cada regla detectadas.
- **Resultados (04/11/2026, commits `e668979` docs, `243cb8e` código, `b1702a0` timeout de PDF real)**:
  - `npx tsc --noEmit`: sin errores. `npx eslint` sobre los archivos tocados: sin errores. `nest build`: 370 archivos compilados.
  - Unitarias: 59 suites / 509 pruebas antes → 61 suites / 530 pruebas después, todas en verde (+21 del módulo `secretaria`).
  - E2E `test/secretaria-pendientes.e2e-spec.ts`: 25/25 en dos corridas seguidas.
  - E2E completa (`--runInBand`), dos corridas seguidas tras `b1702a0`: 17 suites / 279 pruebas en verde las dos veces.
  - `ceish_test_db`: residuos de la suite nueva = 0 (protocolos, versiones, convocatorias, usuarios y asignaciones huérfanas); convocatorias huérfanas = 57, sin cambio.
  - Mutaciones: 12 de 12 detectadas.

    | Mutación | Prueba que falla | Tests |
    |---|---|---|
    | M1 a) `IN ($4, 9)` | excluye VAL_INICIADO · totales | 2 failed, 23 passed |
    | M2 b) sin `sometimiento_tiempos_aceptado` | excluye ASIG_SIN_ACEPTACION · totales | 2 failed, 23 passed |
    | M3 c) sin `estado_id = 6` | fila REASIGNAR · excluye REAS_COMPLETADA · totales | 3 failed, 22 passed |
    | M4 c) sin exigir convocatoria | excluye REAS_SIN_CONV · excluye REAS_CANCELADA · totales | 3 failed, 22 passed |
    | M5 c) sin excluir CANCELADA | excluye REAS_CANCELADA · totales | 2 failed, 23 passed |
    | M6 c) `MAX` en vez de `MIN` | fila REASIGNAR | 1 failed, 24 passed |
    | M7 c) fin del día en UTC | fila REASIGNAR | 1 failed, 24 passed |
    | M8 fecha de calendario en UTC | clasificación HOY/SEMANA y orden/filtro del servicio (unitarias) | 7 failed, 14 passed |
    | M9 semana de domingo a sábado | `sundayOfWeek` y clasificación (unitarias) | 7 failed, 14 passed |
    | M10 totales después del filtro | totales no dependen del filtro (unitaria) | 1 failed, 20 passed |
    | M11 sin prioridad de grupo | orden VENCIDO, HOY, … (unitaria) | 1 failed, 20 passed |
    | M12 sin `@Roles(SECRETARIA)` | PRESIDENTE → 403 | 1 failed, 24 passed |

  - Nota sobre `test/meeting-pdf-real.e2e-spec.ts`: en la corrida completa, M4-01, M4-03 y M4-04 (generan el PDF real) tardaron entre 24 y 34 s y fallaron por el timeout de 30 s, sin fallos de aserción. Esa suite sola pasó 7/7 en 6 corridas, con y sin `SecretariaModule`. En `b1702a0` se subió a 60 s el timeout de esas tres pruebas (tercer argumento de `it`), sin cambiar aserciones ni la configuración de Jest.

### Task TSK-015-N07 - [x] COMPLETADO (rama feat/proxima-reunion)
- **ID Único**: `TSK-015-N07`
- **Requisito Relacionado**: `RF-ALR.f.7` (spec-003 v1.5.3), `RF-09`
- **Criterio EARS**: **Cuando** la Secretaría o la Presidencia consulten `GET /api/evaluations/meetings/next`, **el sistema debe** devolver la convocatoria `PROGRAMADA` o `EN_CURSO` más cercana desde el inicio del día de hoy en America/Guayaquil, con su lugar y los protocolos distintos a tratar, o `data: null` si no hay ninguna.
- **Acción**: `CREAR` y `MODIFICAR`
- **Archivos Afectados**:
  - CREAR `src/modules/evaluations/application/dtos/response/next-meeting.dto.ts` — `NextMeetingDto`, `NextMeetingPlaceDto` y `NextMeetingResponseDto` (Swagger; documenta `informesATratar: null`)
  - CREAR `test/meetings-next.e2e-spec.ts`
  - MODIFICAR `src/modules/evaluations/domain/entities/meeting.entity.ts` — `NextMeetingModel` / `NextMeetingEntity`
  - MODIFICAR `src/modules/evaluations/domain/ports/meeting-repository.port.ts` — `findNextMeeting()`
  - MODIFICAR `src/modules/evaluations/infrastructure/repositories/meeting-typeorm.repository.ts` — una consulta SQL parametrizada (sin relaciones nuevas)
  - MODIFICAR `src/modules/evaluations/application/mappers/meeting.mapper.ts` — `toNextMeeting`
  - MODIFICAR `src/modules/evaluations/infrastructure/controllers/meetings.controller.ts` — solo el handler nuevo `GET next`, antes de `GET :id`, con `@UseGuards(PermissionsGuard)`, `@Roles(SECRETARIA, PRESIDENTE)` y `@Permissions(RESOLUCION_CONVOCATORIAS)`
  - MODIFICAR `src/modules/evaluations/application/mappers/meeting.mapper.spec.ts`, `src/modules/evaluations/infrastructure/controllers/meetings.controller.spec.ts` y `src/modules/evaluations/infrastructure/repositories/meeting-typeorm.repository.spec.ts`
  - Commit aparte (arranque con SWC): MODIFICAR `src/modules/evaluations/infrastructure/database/entities/{assignment-history,convocatoria,convocatoria-protocolo,risk-proposal}.orm-entity.ts` (`Relation<>` en las 11 relaciones) y `test/swc-entities-boot.e2e-spec.ts` (cubre `*.entity.orm.ts` y `*.orm-entity.ts`)
- **Dependencias**: TSK-015-N06 (vista Mis pendientes), TSK-009 (convocatorias)
- **Descripción**: según RF-ALR.f.7. Sin migraciones. No se implementan los pendientes a), b) y c) de RF-ALR.f.7.
- **Tests**:
  - Unitarias: `toNextMeeting` (ISO, lugar null y virtual, `informesATratar` null), el handler con `data: null` cuando no hay reunión, y el mapeo y los parámetros de `findNextMeeting`.
  - E2E `test/meetings-next.e2e-spec.ts` con guards reales y login real (`secretaria@test.com` y `presidente@test.com` con `E2E_TEST_ACCOUNTS_PASSWORD`; EVALUADOR, INVESTIGADOR y un PRESIDENTE con el rol vencido, usuarios `ZZ_TEST_NXT_` con contraseña generada): 401, 200, 403, `next` no cae en `:id`, la más cercana, desempate por número, estados, hoy a una hora pasada, ayer excluida, `DISTINCT` y `eliminado_en`, 0 protocolos, `informesATratar` null, lugar null y virtual, `data: null`. Datos `ZZ_TEST_NXT_` con fechas en 2090, borrados en `beforeAll` y `afterAll`.
- **Criterio "Hecho cuando:"**: tsc, `nest build`, `node dist/main.js` arranca, unitarias y E2E (suite nueva 2 veces y la completa 2 veces con `--runInBand`) en verde; eslint sin empeorar respecto de `dev`; residuos = 0 y convocatorias huérfanas = 57; al menos 6 mutaciones (rol, permiso, estado, borde de hoy, DISTINCT, `eliminado_en`) y la de SWC detectadas.
- **Resultados (05/11/2026, commits `a80935b` docs del spec, `1334e66` código del endpoint, `3e94c4a` `Relation<>` y prueba de SWC)**:
  - `npx tsc --noEmit`: sin errores. `nest build`: 377 archivos compilados con SWC. `node dist/main.js` (PORT=3099): «Nest application successfully started», luego detenido.
  - Prettier y eslint solo en los 19 archivos de `dev..HEAD`: prettier sin cambios pendientes; eslint 0 errores y 1 warning (`meetings.controller.spec.ts`, `no-unsafe-argument`), que ya estaba en `dev`. Ningún archivo empeora.
  - Unitarias: 63 suites / 573 pruebas en verde.
  - E2E `test/meetings-next.e2e-spec.ts`: 17/17 en cada corrida aislada (`--runInBand`).
  - E2E completa (`--runInBand`), dos corridas seguidas: 20 suites / 330 pruebas en verde las dos veces (antes 313; +17 de `meetings-next`).
  - `test/swc-entities-boot.e2e-spec.ts` carga ahora también los `*.orm-entity.ts` (6). Sin los 11 `Relation<>` la prueba ya pasaba (2/2): ninguna de esas relaciones cerraba un ciclo; se agregan para que un ciclo futuro no rompa el arranque.
  - `ceish_test_db`: residuos `ZZ_TEST_` = 0 (convocatorias, lugares, protocolos, versiones, usuarios; usuarios `@e2e-nxt.test` = 0); convocatorias huérfanas = 57 (total 65), sin cambio; convocatorias ajenas `PROGRAMADA`/`EN_CURSO` desde hoy = 0.
  - Archivos de mocks no listados en «Archivos afectados» (incluidos y señalados en `1334e66`; solo agregan `findNextMeeting` al mock del puerto): `create-meeting.use-case.spec.ts`, `test/meetings-concurrency.e2e-spec.ts`, `test/meetings-pdf.e2e-spec.ts`, `test/meetings.e2e-spec.ts`.
  - Mutaciones: 9 de 9 detectadas (E2E con `--runInBand`; cada una revertida editando, `cmp` OK con la copia previa).

    | Mutación | Qué se rompió | Prueba que falla | Resultado |
    |---|---|---|---|
    | M1 rol | `@Roles(SECRETARIA)` sin PRESIDENTE | acceso › PRESIDENTE → 200; acceso › PRESIDENTE con el rol vencido en la base (sin RESOLUCION_CONVOCATORIAS vigente) → 403 | 2 failed, 15 passed |
    | M2a permiso | sin `@Permissions(RESOLUCION_CONVOCATORIAS)` | acceso › PRESIDENTE con el rol vencido en la base (sin RESOLUCION_CONVOCATORIAS vigente) → 403 | 1 failed, 16 passed |
    | M2b permiso | sin `@UseGuards(PermissionsGuard)` en el handler | acceso › PRESIDENTE con el rol vencido en la base (sin RESOLUCION_CONVOCATORIAS vigente) → 403 | 1 failed, 16 passed |
    | M3a estado | sin `EN_CURSO` (PROGRAMADA en los dos parámetros) | qué reunión es › incluye EN_CURSO | 1 failed, 16 passed |
    | M3b estado | `CANCELADA` en lugar de `EN_CURSO` | qué reunión es › excluye CANCELADA y CONCLUIDA aunque sean más cercanas; qué reunión es › incluye EN_CURSO | 2 failed, 15 passed |
    | M4 borde de hoy | `fecha_reunion >= NOW()` en lugar del inicio del día | qué reunión es › la reunión de hoy (Ecuador) a una hora ya pasada sigue siendo la próxima | 1 failed, 16 passed |
    | M5 DISTINCT | `COUNT(cp.protocolo_id)` | respuesta › protocolosATratar cuenta protocolos distintos y no las filas con eliminado_en | 1 failed, 16 passed |
    | M6 `eliminado_en` | sin `AND cp.eliminado_en IS NULL` | respuesta › protocolosATratar cuenta protocolos distintos y no las filas con eliminado_en | 1 failed, 16 passed |
    | M7 SWC | `convocatoria?: ConvocatoriaOrmEntity` sin `Relation<>` en `convocatoria-protocolo.orm-entity.ts` | Arranque compilado con SWC › cada entidad se carga como primer módulo sin ReferenceError ni otro error (`convocatoria.orm-entity.js`, `minutes.entity.orm.js`, `session.entity.orm.js`: `ReferenceError: Cannot access 'ConvocatoriaOrmEntity' before initialization`) | 1 failed, 1 passed |

### Task TSK-015-N08 - [x] COMPLETADO (rama feat/tsk-015-n08-resultado-pleno)
- **ID Único**: `TSK-015-N08`
- **Requisito Relacionado**: `RF-17.1` (spec-003 v1.6.2), `RF-09.4`, `RF-ALR.f.8`
- **Criterio EARS**: `EARS 5` (RF-17.1)
- **Acción**: `CREAR` y `MODIFICAR`
- **Archivos Afectados** (tentativos; cada `CREAR` se confirma antes de escribirlo):
  - `src/migrations/<timestamp>-ConvocatoriaProtocoloResultados.ts` — CREAR, **migración de esquema aditiva**: columnas `dictamen_motivo`, `dictamen_observaciones`, `dictamen_registrado_por` (integer, FK a `catalogos.usuarios(id)`), `dictamen_registrado_en`; CHECK de los tres valores o NULL; CHECK de motivo para `NO_APROBADO`; CHECK de observaciones para `APROBADO_CON_CONDICION`; tabla `evaluacion.convocatoria_protocolo_resultados` (append-only, `registrado_por` NOT NULL con FK, `motivo_correccion`).
  - `src/migrations/<timestamp>-PermisoPlenoResultadoRegistrar.ts` — CREAR, **migración de datos** separada: inserta `PLENO_RESULTADO_REGISTRAR` en `catalogos.permisos` (`codigo`, `nombre`, `modulo_id` = 10, el mismo módulo que `EVALUACION_PLENO`) y lo concede en `catalogos.rol_permisos` solo al rol SECRETARIA.
  - `src/shared/enums/permission.enum.ts` — MODIFICAR: añadir `PLENO_RESULTADO_REGISTRAR`.
  - `src/modules/evaluations/infrastructure/controllers/meetings.controller.ts` — MODIFICAR: `PATCH :id/protocolos/:convocatoriaProtocoloId/resultado` con `@Roles(SECRETARIA)`, `@Permissions(PLENO_RESULTADO_REGISTRAR)` y `@Audit`.
  - `src/modules/evaluations/application/dtos/request/registrar-resultado-pleno.dto.ts` — CREAR: DTO con `class-validator` (ubicación de los DTO de entrada a confirmar con el directorio existente).
  - `src/modules/evaluations/application/use-cases/registrar-resultado-pleno.use-case.ts` — CREAR: ventana, pertenencia, validaciones, escritura del valor vigente y del historial en una transacción.
  - `src/modules/evaluations/application/use-cases/registrar-resultado-pleno.use-case.spec.ts` — CREAR: pruebas unitarias.
  - `src/modules/evaluations/domain/ports/meeting-repository.port.ts` — MODIFICAR: método `registrarResultadoPleno`.
  - `src/modules/evaluations/infrastructure/repositories/meeting-typeorm.repository.ts` — MODIFICAR: implementación transaccional (no existe puerto propio para `convocatoria_protocolo`).
  - `src/modules/evaluations/infrastructure/database/entities/convocatoria-protocolo.orm-entity.ts` — MODIFICAR: mapear las columnas nuevas (`dictamen_resultado` en líneas 54-55).
  - `src/modules/evaluations/infrastructure/database/entities/convocatoria-protocolo-resultado.orm-entity.ts` — CREAR: entidad del historial.
  - Mocks de `MeetingRepository` en los specs existentes — MODIFICAR (se listan al implementar, como en N07).
  - `test/meetings-resultado-pleno.e2e-spec.ts` — CREAR.
- **Dependencias**: Ninguna
- **Paso 0 (resuelto 24/11/2026)**:
  - Frontend: solo usa `evaluations/meetings`. Uso en `src/infrastructure/adapters/meeting-api.adapter.ts:34, 41, 48, 56, 73, 81, 90, 96`, constantes en `src/infrastructure/api/endpoints.constant.ts:72-79`. No hay uso de `evaluations/calls` en código no-spec.
  - Ruta, payload, permiso, ventana, historial y supuesto de Sección II: según RF-17.1 de spec-003 v1.6.2.
- **Descripción**: Registrar, por protocolo de la Sección II de la convocatoria, el resultado del pleno (`APROBADO_DEFINITIVO`, `APROBADO_CON_CONDICION` o `NO_APROBADO`). Cada registro o corrección inserta una fila en `convocatoria_protocolo_resultados` y actualiza el valor vigente en `convocatoria_protocolos`. Si el protocolo ya tenía resultado, `motivoCorreccion` es obligatorio. `SUSPENDIDO` no es resultado del pleno. **No** cambia `protocolos.estado_id` (lo hace la subida de la carta, TSK-015-N09/N13). **No** cierra la sesión (TSK-015-N16).
- **Riesgo conocido**: la comparación legacy de `calls.service.ts:483-484` (`'APROBADO_CON_CONDICIONES'` o `'25'`) no reconoce el valor nuevo `APROBADO_CON_CONDICION`. No se toca (AGENTS.md); queda documentada aquí. El CHECK de esquema bloquea los valores legacy si alguien intenta escribirlos. **Hallazgo (doble envoltorio, tarea futura)**: `ResponseInterceptor` (`main.ts:39`) envuelve también los handlers de `meetings.controller.ts` que ya devuelven `{ statusCode, message, data }` (`GET places`, `GET places/:id`, `POST places`, `PATCH places/:id`, `DELETE places/:id`, `GET pending-protocols`, `GET /`, `GET next`, `POST calculate-eval-date`, `POST /`, `GET :id`); esas respuestas llegan con `data.data`. El frontend lo tolera con `stripTransportEnvelope` (`meeting-api.adapter.ts:110`). N08 no lo cambia: su `PATCH …/resultado` devuelve el payload plano. Tarea futura: unificar la envoltura de Meetings.
- **Tests**:
  - Unitarias (`registrar-resultado-pleno.use-case.spec.ts`): DTO (tres valores, `motivo` para `NO_APROBADO`, `observaciones` para `APROBADO_CON_CONDICION`, `motivoCorreccion` en corrección); caso de uso (`404` si el cp no es de la convocatoria, `409` si la convocatoria está `CANCELADA`, `409` si `fecha_reunion` es futura, `400` si falta `motivoCorreccion`, una fila nueva en el historial, valor vigente actualizado, estado del protocolo sin cambios).
  - E2E (`test/meetings-resultado-pleno.e2e-spec.ts`, datos `ZZ_TEST_`): `200` SECRETARIA; `403` PRESIDENTE, EVALUADOR e INVESTIGADOR; `400` con valor inválido; `400` `NO_APROBADO` sin motivo; `400` `APROBADO_CON_CONDICION` sin observaciones; `404` con cp de otra convocatoria; `409` convocatoria `CANCELADA`; `409` `fecha_reunion` futura; `400` corrección sin `motivoCorreccion`; corrección con motivo: 2 filas en el historial y valor vigente actualizado; el estado del protocolo no cambia; residuos `ZZ_TEST_` = 0 al final. Contraseñas solo por la variable de entorno `E2E_TEST_ACCOUNTS_PASSWORD`; en los reportes aparecerá como `<contraseña de prueba>`. Ejecución con `--runInBand`.
- **Criterio de aceptación**:
  1. Solo SECRETARIA puede registrar o corregir (`403` para los demás roles).
  2. Valor fuera de los tres resultados → `400` en español.
  3. `NO_APROBADO` sin `motivo` → `400`; `APROBADO_CON_CONDICION` sin `observaciones` → `400`.
  4. cp que no pertenece a la convocatoria → `404`.
  5. Convocatoria `CANCELADA` o `fecha_reunion` futura → `409` en español.
  6. Corrección sin `motivoCorreccion` → `400`; con motivo → nueva fila en `convocatoria_protocolo_resultados` (nunca UPDATE ni DELETE) y valor vigente actualizado.
  7. El registro no modifica `protocolos.estado_id`.
  8. `calls.service.ts` no cambia.

### Task TSK-015-N09 - [x] COMPLETADO (rama feat/tsk-015-n09-n13-carta-firmada)
- **ID Único**: `TSK-015-N09`
- **Requisito Relacionado**: `RF-17.1`, `RF-17.2`, `RF-17.4`, `RF-17.7` (spec-003 v1.6.4)
- **Criterio EARS**: `EARS 5` (RF-17.2, RF-17.4, RF-17.7)
- **Acción**: `CREAR` (migración, entidad y endpoints nuevos) y `MODIFICAR` (marca de legacy en `POST /resolutions`)
- **Archivos Afectados** (ningún archivo nuevo sin esta lista; si aparece otro, detenerse):
  - `src/migrations/<timestamp>-CartasFirmadasResolucion.ts` — CREAR: tabla aditiva `resolucion.cartas_firmadas` con las columnas, UNIQUE, índice parcial de vigente y CHECK de RF-17.4 (spec v1.6.4). Requiere autorización previa del esquema (AGENTS.md). Sin cambios en `resolucion.resoluciones`.
  - `src/modules/resolutions/infrastructure/database/carta-firmada.entity.orm.ts` — CREAR: entidad ORM de la tabla.
  - `src/modules/resolutions/domain/entities/carta-firmada.entity.ts` — CREAR: entidad de dominio y reglas puras de versión (`numero_version`, vigencia, motivo).
  - `src/modules/resolutions/application/services/carta-firmada-rules.ts` — CREAR: matriz anexo ↔ (resultado, tipo de estudio). Antes de crearlo, buscar con Grep matrices equivalentes (anexos 13 a 16) y reutilizarlas si existen.
  - `src/modules/resolutions/application/services/cartas-firmadas.service.ts` — CREAR: `upload-url`, registro de versión, vigente e historial, con transacción y `SELECT … FOR UPDATE`.
  - `src/modules/resolutions/application/dtos/cartas-firmadas.dto.ts` — CREAR: DTO de clase con `class-validator` para `{ anexoCodigo }`, `{ claveArchivo, anexoCodigo, motivoReemplazo? }` (reemplaza la interfaz `CreateResolutionPayload` como contrato nuevo).
  - `src/modules/resolutions/infrastructure/controllers/cartas-firmadas.controller.ts` — CREAR: endpoints de RF-17.4 con `RESOLUCION_CREAR` o `RESOLUCION_HISTORIAL`, según corresponda.
  - `src/modules/resolutions/resolutions.module.ts` — MODIFICAR: registrar entidad, servicio y controlador nuevos.
  - `src/modules/resolutions/infrastructure/controllers/resolutions.controller.ts` — MODIFICAR: marcar `POST /resolutions` como legacy (comentario y sin cambios de lógica; retiro en TSK-015-N18).
  - `src/shared/storage/domain/ports/storage.service.port.ts` — MODIFICAR (aprobado 26/11/2026): método nuevo para leer un rango de bytes (`%PDF-`). `generateUploadUrl` y `getMetadata` se reutilizan.
  - `src/shared/storage/infrastructure/adapters/s3-storage.adapter.ts` — MODIFICAR: implementación del rango (GetObject con `Range`).
  - Doble de storage de las pruebas — MODIFICAR: el método nuevo.
  - `src/modules/storage-access/application/storage-key-access.policy.ts` — MODIFICAR (aprobado): regla `CARTA_FIRMADA` (clave de seis segmentos): lectura solo de la vigente para el investigador; escritura rechazada con 404 en el upload genérico.
  - Pruebas: `src/modules/resolutions/application/services/carta-firmada-rules.spec.ts` y `cartas-firmadas.service.spec.ts` (CREAR); `test/cartas-firmadas.e2e-spec.ts` (CREAR).
  - **No se modifica** `resolution.entity.orm.ts`, `determineResolutionType` ni `calls.service.ts`. Tampoco `resolutions.service.ts`: la lógica nueva vive en el servicio nuevo. El tipo calculado por dictámenes queda como referencia (RF-17.1).
- **Dependencias**: TSK-015-N08 (resultado del pleno), TSK-015-N11 (quitar `RESOLUCION_CREAR` a PRESIDENTE), TSK-015-N14 (anexos ANEXO_13 a 16 sembrados), TSK-015-N17 (lectura restringida del legado). Se entrega **junto con TSK-015-N13** (misma rama y PR, commits separados; N09 primero).
- **Descripción**: Cada carta firmada se guarda como versión nueva en `resolucion.cartas_firmadas`. `numero_version` es un entero (1, 2, 3…) independiente por protocolo y convocatoria, distinto de la versión del protocolo de RF-14. Reemplazar exige `motivoReemplazo`, marca la anterior como no vigente y la conserva. La clave del archivo la genera el backend (`protocols/{protocolId}/resolutions/{convocatoriaProtocoloId}/v{n}/{uuid}.pdf`). El investigador ve solo la versión vigente, sin datos del evaluador.
- **Flujo**:
  1. `POST …/cartas/upload-url` → valida `RESOLUCION_CREAR`, resultado del pleno (N08), anexo ↔ resultado y tipo de estudio, y que el estudio no sea EX; devuelve `{ uploadUrl, claveArchivo }`. No registra nada.
  2. `POST …/cartas` con `{ claveArchivo, anexoCodigo, motivoReemplazo? }` → verifica prefijo exacto, `HeadObject` (existe, `application/pdf`, ≤ 10 MB), anexo, y motivo si hay vigente; crea la versión y cambia el estado en la misma transacción.
- **Estado del protocolo** (misma transacción): `APROBADO_DEFINITIVO` → 17; `APROBADO_CON_CONDICION` → versión evaluada **19** y protocolo **21** (`EN_CONTROL_DOCUMENTAL`), con la v2.0 de TSK-015-N13 (corregido 26/11/2026); `NO_APROBADO` → 18. El estado 25 queda sin uso.
- **Endpoints**:
  - `POST /resolutions/convocatorias/:convocatoriaId/protocolos/:convocatoriaProtocoloId/cartas/upload-url`: `RESOLUCION_CREAR`.
  - `POST /resolutions/convocatorias/:convocatoriaId/protocolos/:convocatoriaProtocoloId/cartas`: `RESOLUCION_CREAR`.
  - `GET /resolutions/convocatorias/:convocatoriaId/protocolos/:convocatoriaProtocoloId/cartas/vigente`: investigador principal y `RESOLUCION_HISTORIAL`; resto `404` «Protocolo no encontrado.».
  - `GET /resolutions/convocatorias/:convocatoriaId/protocolos/:convocatoriaProtocoloId/cartas`: solo `RESOLUCION_HISTORIAL`; investigador `404`.
- **Códigos**: `400` (anexo incompatible, motivo faltante, clave fuera de prefijo, objeto inexistente / no PDF / > 10 MB); `404` (convocatoria, convocatoria-protocolo o protocolo inexistente, o no pertenece a la convocatoria); `409` (sin resultado del pleno, estudio EX, colisión de versión o del índice parcial). Mensajes en español.
- **Paso 0**: resuelto en la decisión del 25/11/2026 (tabla propia; clave por el backend; PDF ≤ 10 MB; POST legacy).
- **Tests**:
  - Unitarias: matriz anexo ↔ (resultado, tipo de estudio); cálculo de `numero_version`; motivo obligatorio desde la versión 2; EX → 409.
  - E2E (`test/cartas-firmadas.e2e-spec.ts`): upload-url devuelve clave con el prefijo; registro con clave ajena → 400; objeto no PDF o > 10 MB → 400 (con storage de prueba); segunda subida crea v2 y deja v1 no vigente; reemplazo sin motivo → 400; investigador ve solo la vigente; estado del protocolo cambia en la misma transacción.
  - Datos con prefijo `ZZ_TEST_`; residuos = 0 al terminar; contraseñas solo por `E2E_TEST_ACCOUNTS_PASSWORD`; `--runInBand`; `ResponseInterceptor` aplicado como en `main.ts:39`.
- **Criterio de aceptación**:
  1. `upload-url` devuelve `{ uploadUrl, claveArchivo }` con la clave generada por el backend; el frontend no elige la clave.
  2. Registrar con una clave que no tenga el prefijo generado responde `400` en español.
  3. Un objeto que no existe, no es `application/pdf` o pesa más de 10 MB responde `400`.
  4. Un anexo incompatible con el resultado o el tipo de estudio responde `400`.
  5. Una segunda subida crea la versión 2 y deja la 1 como no vigente; sin motivo responde `400`.
  6. Sin resultado del pleno, o con estudio EX, responde `409`.
  7. El estado del protocolo cambia en la misma transacción que la versión vigente.
  8. El investigador recibe solo la versión vigente y ningún dato del evaluador.
  9. Esta tarea no crea la v2.0 de RF-14 (eso es TSK-015-N13, misma entrega).

- **Resultados** (26/11/2026, `ceish_test_db`, rama `feat/tsk-015-n09-n13-carta-firmada`):
  - Migración `2000000000004-CartasFirmadasResolucion`: run, revert, run correctos (commit `be3bb42`).
  - `npx tsc --noEmit`: exit 0. `npm test`: 76 suites, 847 tests, todos pasan.
  - ESLint de los archivos tocados: 0 errores. Queda un warning preexistente en `storage-key-access.policy.spec.ts:1` (directiva `eslint-disable` sin uso).
  - E2E `--runInBand`: `cartas-firmadas` 13/13, `resolutions-legacy-v2` 1/1 (sin cambios), `storage-access` y `resolutions-permisos` en verde. Residuos `ZZ_TEST_CAR_` = 0.
  - Mutaciones (original restaurado e idéntico): M1 sin `%PDF-` → 3 fallos; M2 sin rechazo de EX → 1 fallo; M3 sin motivo desde v2 → 1 fallo; M4 `fecha_aprobacion` a NULL → 1 fallo.
  - Decisiones: `version = version + 1` en `protocolos` (el UPDATE nativo no incrementa el `@VersionColumn`). Al aprobar (17) se fija `fecha_aprobacion` como el legacy (`resolutions.service.ts:210`, `approvalDate`), con fecha de Guayaquil.
  - Diferencia con el legacy, a confirmar: en tipo 1 el legacy crea una fila en `resolucion.resoluciones` (`resolutions.service.ts:188`); el flujo nuevo no la crea, la fuente de la carta es `resolucion.cartas_firmadas`.
  - Entrega conjunta: con `APROBADO_CON_CONDICION` N09 pone el protocolo en 19 sin v2.0 hasta que N13 esté en el mismo PR.
  - Cubierto: investigador sin permiso → 403 en upload. No cubierto aquí: caso PRESIDENTE (depende de TSK-015-N11).

### Task TSK-015-N10 - [ ] PENDIENTE
- **Hallazgo (26/11/2026, obligatorio para esta tarea)**: el pendiente «Subir resolución» se calcula con `resolution_emitted` en `src/modules/secretaria/infrastructure/repositories/pending-items.typeorm.repository.ts` (`EXISTS … resolucion.resoluciones WHERE version_id = p.version_actual_id`). Tras ANEXO_15 la fila del puente queda en la **versión evaluada** (19) y la activa es la **v2.0**, así que el pendiente seguiría mostrándose. La fila «Subir resolución firmada» de N10 debe basarse en la **carta vigente de `resolucion.cartas_firmadas`** por convocatoria-protocolo (o, como mínimo, en la versión evaluada `convocatoria_protocolos.version_id`), **no** en `version_actual_id`. Mismo problema que ya existía con el legado tipo 2.
- **Hallazgo (26/11/2026, corregido el mismo día)**: `convocatorias.fecha_reunion` es `timestamptz` (verificado con `\d evaluacion.convocatorias` en `ceish_test_db` y en la entidad ORM), así que lleva fecha **y** hora. La nota anterior («`date` sin hora») era incorrecta. Las columnas `convocatorias.fecha` (date) y `convocatorias.hora` (time) existen en la base, pero no están mapeadas en la entidad y el código no las usa. Fuente de la hora del plazo de 96 h: `fecha_reunion`.
- **ID Único**: `TSK-015-N10`
- **Requisito Relacionado**: `RF-17.3` (spec-003 v1.6.1), `RF-ALR.f.8`
- **Criterio EARS**: `EARS 5` (RF-17.3)
- **Acción**: `MODIFICAR`
- **Archivos Afectados**:
  - `src/modules/secretaria/domain/pending-item.ts` — añadir `SUBIR_RESOLUCION` al enum `PendingAction`
  - `src/modules/secretaria/application/services/pending-items.service.ts` — texto «Subir resolución firmada» y grupos de plazo
  - `src/modules/secretaria/infrastructure/repositories/pending-items.typeorm.repository.ts:140-142` — cuarta fila en la consulta única
  - `src/shared/deadlines/deadline-rules.ts` — usa `PLAZO_RESOLUCION_FIRMADA_HORAS` (TSK-015-N15)
- **Dependencias**: TSK-015-N08, TSK-015-N15
- **Descripción**: Fila d) de RF-ALR.f.1 y RF-ALR.f.8: el protocolo tiene resultado del pleno y no tiene versión vigente de la carta. Plazo `convocatorias.fecha_reunion + 96 h corridas`; si `fecha_reunion` es null, `SIN_PLAZO`. Si vence, `estadoPlazo = VENCIDO` sin bloquear la subida.
- **Tests**: unitarias de la clasificación de grupos; E2E de `GET /secretaria/pendientes`.
- **Criterio de aceptación**:
  1. La fila aparece con `accion = SUBIR_RESOLUCION` y `accionTexto = «Subir resolución firmada»`.
  2. `fechaPlazo = fecha_reunion + 96 h`.
  3. Con plazo pasado, `estadoPlazo = VENCIDO`.
  4. Una sola fila por protocolo.
  5. La fila desaparece al subir la carta (TSK-015-N09).

### Task TSK-015-N11 - [x] COMPLETADO (rama feat/tsk-015-n11-presidente-sin-resolucion-crear, commit 9613c07)
- **ID Único**: `TSK-015-N11`
- **Resultados** (25/11/2026, `ceish_test_db`):
  - Migración `2000000000002-QuitarResolucionCrearPresidente` aplicada: run → revert → run. Estado final: PRESIDENTE 22 permisos, matriz 76 filas, SECRETARIA sin cambios (37).
  - `npx tsc --noEmit`: sin errores. `npm test`: 71 suites, 728 pruebas, todas en verde.
  - E2E `--runInBand`: `fixed-roles-matrix` (PRESIDENTE 23 → 22; matriz 77 → 76), `resolutions-permisos` (nueva, 3 pruebas) y `evaluations-contract`: 116 pruebas en verde.
  - Mutación (a), quitar el DELETE de la migración: fallan 3 pruebas (403 de PRESIDENTE, 22 permisos y 76 filas). Restaurada con hash verificado.
  - Mutación (b), quitar `@Permissions` de `POST /resolutions`: falla la prueba 403 de PRESIDENTE. Restaurada con hash verificado.
  - `resolucion.resoluciones` sin cambios (7 filas antes y después).
  - ESLint sobre los archivos tocados: sin errores. Prettier: `test/fixed-roles-matrix.e2e-spec.ts` ya fallaba antes de esta tarea (finales de línea CRLF en `HEAD`); no se reformatea el archivo entero para no ensuciar el diff.
  - **Caché**: `PermissionsGuard` cachea permisos 5 min. La API se reinicia tras aplicar la migración en cada entorno.
  - **Frontend**: no se toca. Ver TSK-015-N21 (ajuste de pantallas que todavía muestran la acción a PRESIDENTE).
- **Requisito Relacionado**: `RF-17.7` (spec-003 v1.6.4), `HU-001`
- **Criterio EARS**: `EARS 5` (RF-17.7)
- **Acción**: `CREAR` (migración)
- **Archivos Afectados**:
  - `src/migrations/<timestamp>-QuitarResolucionCrearPresidente.ts` — CREAR: quita la asignación de `RESOLUCION_CREAR` a PRESIDENTE sembrada en `src/migrations/1880000000000-FixedRolesMatrix.ts:133`. Solo cambio de datos; sin cambios de esquema.
- **Dependencias**: Ninguna
- **Descripción**: Solo `SECRETARIA` crea o sube resoluciones. `PRESIDENTE` conserva `RESOLUCION_HISTORIAL` (lectura). La matriz fija de specs/001 ya está actualizada (v3.7.10).
- **Tests**: E2E: PRESIDENTE → `403` en `POST /resolutions`; SECRETARIA → no cambia; PRESIDENTE → `200` en lectura.
- **Criterio de aceptación**:
  1. `POST /resolutions` responde `403` para PRESIDENTE.
  2. `POST /resolutions` sigue permitido para SECRETARIA.
  3. La lectura de resoluciones sigue disponible para PRESIDENTE.

### Task TSK-015-N12 - [ ] PENDIENTE
- **ID Único**: `TSK-015-N12`
- **Requisito Relacionado**: `RF-17.6` (spec-003 v1.6.1), `RF-17.1`
- **Criterio EARS**: `EARS 5` (RF-17.6)
- **Acción**: `MODIFICAR`
- **Archivos Afectados**:
  - `src/shared/utils/pdf-generator.service.ts:795-797` — MODIFICAR: dejar de imprimir `revisores` en el Anexo 9 PDF
  - `src/shared/utils/docx-generator.service.ts:469` — MODIFICAR: dejar de imprimir `revisorName` en el Anexo 9 DOCX
  - `src/modules/evaluations/application/services/evaluations.service.ts:585` — MODIFICAR: quitar el respaldo `evaluator?.fullName` de `investigatorName`
  - `src/modules/evaluations/application/services/evaluations.service.ts:614` y `:622` — MODIFICAR: dejar de pasar el nombre del evaluador
  - `src/modules/resolutions/application/services/resolutions.service.ts:103-130` — MODIFICAR: dejar de adjuntar los informes individuales
  - `src/modules/resolutions/application/services/resolutions.service.ts:317-327` — MODIFICAR: el correo lleva solo la carta firmada
  - Respuestas API del investigador: archivos por confirmar tras auditoría (ver preguntas abiertas). Si la lista crece, detenerse y reportar (AGENTS.md)
  - **Hallazgo de TSK-015-N17 (25/11/2026)**: la respuesta de `GET /resolutions/protocol/:id` (que el investigador sí consume en `subsanacion.page.ts`) incluye la relación `protocol` con columnas planas de `ProtocolOrmEntity`: `affidavitIp`, `timelineTermsAcceptedIp` y datos de patrocinador (`patrocinador_ruc`, `patrocinador_telefono_institucional`, `patrocinador_direccion`, `patrocinador_pagina_web`, `patrocinador_organo_ejecutor`). No son datos de evaluador, pero no los necesita la pantalla del investigador. Decisión de N17: no recortar en esa tarea; se revisa aquí como parte de la auditoría de respuestas del investigador.
- **Dependencias**: TSK-015-N08, TSK-015-N11
- **Descripción**: El investigador nunca recibe nombre, correo ni identificador del evaluador, ni en la API, ni en el Anexo 9, ni en adjuntos ni en el correo. Ve el perfil y el dictamen de cada par.
- **Paso 0**: resuelve la pregunta 6 (lista de endpoints del investigador a auditar) antes de fijar los archivos de la API.
- **Tests**: unitarias de la generación del Anexo 9 (texto sin nombre); E2E del correo (sin adjuntos de informe) y de las respuestas del investigador.
- **Criterio de aceptación**:
  1. El PDF y el DOCX del Anexo 9 no contienen el nombre del revisor.
  2. El correo de la resolución no adjunta informes individuales.
  3. Las respuestas del investigador no contienen nombre, correo ni `userId` del evaluador.

### Task TSK-015-N13 - [x] COMPLETADO (rama feat/tsk-015-n09-n13-carta-firmada)
- **Hallazgo (26/11/2026, no se toca)**: `calls.service.ts:483-484` compara `dictamenResultado` con `'APROBADO_CON_CONDICIONES'` (plural) y con `'25'`; el valor real es `APROBADO_CON_CONDICION`. La rama no se cumple nunca. Fuera de alcance: N13 prohíbe cambiar `calls.service.ts`.
- **ID Único**: `TSK-015-N13`
- **Requisito Relacionado**: `RF-17.5` (spec-003 v1.6.1), `RF-14.1`
- **Criterio EARS**: `EARS 5` (RF-17.5)
- **Acción**: `MODIFICAR`
- **Archivos Afectados**:
  - `src/modules/resolutions/application/services/version-subsanacion.service.ts` — CREAR (aprobado): la creación de la v2.0 (pasos 2 a 6), compartida con el legacy.
  - `src/modules/resolutions/application/services/resultado-resolucion.service.ts` — CREAR (movido desde N09 el 26/11/2026): aplica 17/18/19 a versión y protocolo; lo usan ambos flujos.
  - `src/modules/resolutions/application/services/resolutions.service.ts:203-237` — MODIFICAR (aprobado, extracción): el bloque del tipo 2 llama al servicio compartido **sin cambio de comportamiento**. El legacy **deja de crear la v2.0 en TSK-015-N18**, no en esta tarea.
  - `src/modules/resolutions/application/services/cartas-firmadas.service.ts` (TSK-015-N09): llama a `VersionSubsanacionService` solo con `APROBADO_CON_CONDICION` (Anexo 15)
  - `src/shared/deadlines/deadline-rules.ts:15` — usa `PLAZO_CONDICION_DIAS` (ya existe, 30)
- **Dependencias**: TSK-015-N08, TSK-015-N09 (se entrega en el mismo PR, commit posterior a N09)
- **Descripción**: Al subir el Anexo 15, en la misma transacción: se congelan los requisitos aprobados, se crea la v2.0 y se asigna `plazo_condicion_dias` = 30, con el cálculo actual de `protocol-deadline.service.ts` (no se cambia en esta tarea; ver pregunta 9). La versión evaluada pasa a 19 (tipo 2) y el protocolo a 21 (`EN_CONTROL_DOCUMENTAL`), apuntando a la v2.0 (corregido 26/11/2026: la versión anterior de esta tarea decía que el protocolo quedaba en 19; el flujo real deja 21). No se toca `calls.service.ts`.
- **Tests**: E2E: con Anexo 15 crea v2.0; con Anexo 13, 14 o 16 no la crea.
- **Criterio de aceptación**:
  1. Subir el Anexo 15 con resultado `APROBADO_CON_CONDICION` crea la v2.0 en la misma transacción.
  2. El plazo de subsanación es `plazo_condicion_dias` = 30, con el cálculo actual.
  3. La versión evaluada queda en 19 y el protocolo en 21 (`EN_CONTROL_DOCUMENTAL`), apuntando a la v2.0.
  3. Con resultado `APROBADO_DEFINITIVO` o `NO_APROBADO` no se crea la v2.0.
  4. `calls.service.ts` no cambia.
- **Resultados** (26/11/2026, `ceish_test_db`; commits `0a19728` decisión 2 y `175be5c` ANEXO_15):
  - Caracterización tipo 1/3 (`resolutions-legacy-v1-v3`) y tipo 2 (`resolutions-legacy-v2`): en verde. La de tipo 1 comprueba ahora que `fecha_aprobacion` es el día de calendario de Ecuador. Un fallo previo: TypeORM escribe las partes locales de un `Date`, así que el primer intento con medianoche UTC guardaba el día anterior en UTC-5; se corrigió con medianoche local.
  - Mutación «`new Date()` en vez del día de Ecuador»: **no discrimina a esta hora** (17:29 en Ecuador, mismo día en ambas zonas). Verificada la lógica con una comprobación puntual con `TZ=UTC` y el instante 2026-11-25 23:30 Ecuador: correcta con el cambio (25), incorrecta sin él (26).
  - E2E `cartas-firmadas` (18 pruebas en verde): ANEXO_15 (versión evaluada en 19 con tipo 2; v2.0 en 21 con plazo 30 y recepción 9; protocolo en 21 apuntando a la v2.0; puente en resoluciones), requisito v2 → 201, ANEXO_16 sin v2.0 (protocolo en 18, puente tipo 3), ANEXO_13 sin v2.0, PRESIDENTE 403 en upload-url y en el registro. **ANEXO_14 no tiene caso propio: NO EJECUTADO.**
  - Unitarias `src/modules/resolutions`: 37 en verde. `npm test` completo: 76 suites, 852 pruebas en verde. `npx tsc --noEmit`: sin errores. ESLint sobre lo tocado: 0 errores.
  - Mutaciones (cada archivo restaurado y comprobado con `cmp`): sin crear la v2.0 → 2 fallos; sin puente → 2 fallos; v2.0 siempre → 3 fallos.
  - Corrige la nota de N09: `resolucion.resoluciones` ya no queda sin cambios; el registro de la carta escribe una fila puente por versión evaluada (upsert).
  - Servicios compartidos: el registro usa `ResultadoResolucionService` (versión y protocolo) y `VersionSubsanacionService` (solo ANEXO_15); se eliminó el SQL nativo de estados y `estadoProtocoloParaResultado`.
  - **Anotación (acordada con la usuaria, 26/11/2026)**: en la caracterización tipo 1 (`resolutions-legacy-v1-v3`, commit `0a19728`) se añadió una aserción nueva de fecha de Ecuador. No se cambió ninguna aserción existente, pero la regla de esa caracterización era STOP ante cualquier cambio; queda registrado aquí.
  - ANEXO_14 (EC): cubierto por el commit `d080652` (ANEXO_13 → 400; ANEXO_14 → 201, protocolo en 17 con fecha de hoy, sin v2.0, puente tipo 1).

### Task TSK-015-N14 - [x] COMPLETADO (rama feat/tsk-015-n14-n15-anexos-y-plazo)
- **ID Único**: `TSK-015-N14`
- **Requisito Relacionado**: `RF-17.2` (spec-003 v1.6.1)
- **Criterio EARS**: `EARS 5` (RF-17.2)
- **Acción**: `CREAR` (migración de datos)
- **Archivos Afectados**:
  - `src/migrations/<timestamp>-SeedTiposDocumentoAnexos13a16.ts` — CREAR: inserta en `catalogos.tipos_documento` los códigos `ANEXO_13`, `ANEXO_14`, `ANEXO_15` y `ANEXO_16`, con el patrón de `ANEXO_1`, `ANEXO_2`, `ANEXO_4`, `ANEXO_5` y `ANEXO_6` (verificado en `ceish_test_db`)
- **Dependencias**: Ninguna
- **Descripción**: Los anexos 13 a 16 no existen en el catálogo (verificado). Se siembran sus filas para la carga y el nombrado de archivos. La carta firmada se adjunta; el sistema no la genera.
- **Tests**: E2E de la migración (filas presentes, sin duplicados); `down` las elimina por `codigo_anexo`.
- **Criterio de aceptación**:
  1. Existen cuatro filas nuevas: `ANEXO_13`, `ANEXO_14`, `ANEXO_15` y `ANEXO_16`.
  2. Ninguna fila existente cambia.
  3. El `down` deja la tabla como estaba.

- **Resultados** (26/11/2026, `ceish_test_db`, rama `feat/tsk-015-n14-n15-anexos-y-plazo`):
  - Migración `2000000000003-SeedTiposDocumentoAnexos13a16` aplicada con `run` → `revert` → `run`, vía TypeORM CLI. Tras el `revert`: 0 filas `ANEXO_13..16` y 0 relaciones huérfanas. Estado final: 4 filas, una por código, con `codigo_plantilla` NULL y 0 filas en `tipo_documento_estudio`.
  - Respaldo previo de `catalogos.tipos_documento` y `tipo_documento_estudio` (datos y esquema) en el scratchpad, con sha256.
  - E2E `test/seed-anexos-13-16.e2e-spec.ts`: 5/5 en verde (filas, checklist IO/EI/EC sin ANEXO_13..16, idempotencia y `down` en transacción revertida).
  - Mutación (a), fila en `tipo_documento_estudio` para ANEXO_13 vía la migración: fallan la prueba de «sin relaciones», la del checklist de IO y la de idempotencia (clave duplicada en `tipo_documento_estudio_pkey`). Restaurada con `cmp`.
  - Mutación (b), sin `WHERE NOT EXISTS`: falla la prueba de idempotencia (duplicado). Restaurada con `cmp`.
  - Hallazgo: `catalogos.tipos_documento.codigo_anexo` es `varchar(20)` en `ceish_test_db`; la migración `1778800000000` pide `VARCHAR(50)`. No afecta a los cuatro códigos (8 caracteres).
  - Suite `protocol-thesis` (TSK-001.12), no afectada por esta tarea: 1 prueba NO VERIFICADA; aborta antes de sus aserciones por falta de `E2E_TEST_ACCOUNTS_PASSWORD` en el entorno. Las otras 34 pruebas de `seed-anexos-13-16`, `requirement-templates` y `protocol-thesis` pasan.

### Task TSK-015-N15 - [x] COMPLETADO (rama feat/tsk-015-n14-n15-anexos-y-plazo)
- **ID Único**: `TSK-015-N15`
- **Requisito Relacionado**: `RF-17.3` (spec-003 v1.6.1)
- **Criterio EARS**: `EARS 5` (RF-17.3)
- **Acción**: `MODIFICAR`
- **Archivos Afectados**:
  - `src/shared/deadlines/deadline-rules.ts` — añadir `PLAZO_RESOLUCION_FIRMADA_HORAS = 96 as const` junto a `PLAZO_CONDICION_DIAS` (línea 15)
- **Dependencias**: Ninguna
- **Descripción**: Constante única del plazo de 96 horas corridas. Búsqueda previa de similares: ninguna constante de 96 h en `src/shared/deadlines` ni en `src/modules/secretaria`.
- **Tests**: unitaria del valor; la búsqueda de `96` en el proyecto no muestra otra definición.
- **Criterio de aceptación**:
  1. La constante vale `96` y está exportada en `deadline-rules.ts`.
  2. TSK-015-N10 la importa; no hay otra definición.

- **Resultados** (26/11/2026, rama `feat/tsk-015-n14-n15-anexos-y-plazo`):
  - `src/shared/deadlines/deadline-rules.ts`: `PLAZO_RESOLUCION_FIRMADA_HORAS = 96 as const`, después de `PLAZO_CONDICION_DIAS`. Diff del archivo: 3 líneas añadidas.
  - Búsqueda previa de `96`, `HORAS` y `96h` en `src/**/*.ts`: sin definiciones preexistentes.
  - Unitaria `src/shared/deadlines/deadline-rules.spec.ts`: 1/1 en verde.
  - Mutación 96 → 72: falla la unitaria (`Expected 96, Received 72`). Restaurada con `cmp`.

### Task TSK-015-N16 - [ ] PENDIENTE
- **ID Único**: `TSK-015-N16`
- **Requisito Relacionado**: `RF-17.1` (spec-003 v1.6.2, cierre), `RF-09.1`, `RF-ALR.f.7` a)
- **Criterio EARS**: `EARS 5` (RF-17.1): **cuando** la Secretaría cierre la sesión, **el sistema debe** exigir el resultado de cada protocolo; **si** falta alguno, **el sistema debe** impedir el cierre con un mensaje en español.
- **Acción**: `CREAR` y `MODIFICAR`
- **Archivos Afectados** (tentativos, a confirmar):
  - `src/modules/evaluations/infrastructure/controllers/meetings.controller.ts` — MODIFICAR: `POST :id/cerrar` (ruta propuesta).
  - `src/modules/evaluations/application/use-cases/cerrar-sesion-pleno.use-case.ts` — CREAR.
  - `src/modules/evaluations/application/use-cases/cerrar-sesion-pleno.use-case.spec.ts` — CREAR.
  - `src/modules/evaluations/domain/ports/meeting-repository.port.ts` — MODIFICAR.
  - `src/modules/evaluations/infrastructure/repositories/meeting-typeorm.repository.ts` — MODIFICAR.
  - Permiso del cierre: por definir (ver preguntas). Si se crea, migración de datos separada.
- **Dependencias**: TSK-015-N08
- **Descripción**: Cierre canónico con validación de resultados: lista los protocolos de la convocatoria sin `dictamen_resultado` y, si hay alguno, responde `400` con esa lista en español. No cambia `protocolos.estado_id` (lo hace N09/N13). **No** depende del plazo de 96 h (RF-17.3 se calcula desde `fecha_reunion`). Pendiente: si el cierre pasa la convocatoria a `CONCLUIDA` (hoy solo el legacy lo hace, `calls.service.ts:472`).
- **Criterio de aceptación**:
  1. Con algún protocolo sin resultado → `400` con la lista, en español.
  2. Con todos los resultados → cierre correcto.
  3. Convocatoria ya cerrada → `409`.
  4. `calls.service.ts` no cambia.

---

### Task TSK-015-N17 - [x] COMPLETADO (rama feat/tsk-015-n17-lectura-resolucion, commit 8ceb016)
- **ID Único**: `TSK-015-N17`
- **Resultados** (25/11/2026, `ceish_test_db`):
  - `npx tsc --noEmit`: sin errores. `npm test`: 72 suites, 738 pruebas, en verde.
  - Unitarias (`resolutions.service.spec.ts`, 10 pruebas en verde): la regla `canReadResolution` y `findByProtocolIdForReader` (dueño, HISTORIAL, otro investigador, inexistente, id no numérico).
  - E2E `--runInBand` (`resolutions-permisos.e2e-spec.ts`, 11 pruebas): dueño 200, otro investigador 404, evaluador 404, SECRETARIA 200, PRESIDENTE 200, inexistente 404, id no numérico 400, sin sesión 401, y ninguna respuesta con nombre, correo ni `userId` de evaluador. Residuos: 0 usuarios, 0 protocolos `ZZ_TEST_RSP_`, `resolucion.resoluciones` sin cambios (7).
  - Mutación (a), quitar la regla de acceso del servicio: fallan 2 pruebas (otro investigador y evaluador reciben 200). Restaurada con hash verificado.
  - Mutación (b), quitar `RESOLUCION_HISTORIAL` de la regla: fallan la prueba unitaria, SECRETARIA y PRESIDENTE (404 en vez de 200), y la de datos del evaluador. Restaurada con hash verificado.
  - ESLint: sin errores en los archivos nuevos o tocados de esta tarea. `resolutions.service.ts` tiene 30 errores, todos en líneas de código previo a N17 (33 en `HEAD`).
  - Prettier: aplicado a los archivos tocados.
  - Una ejecución de la matriz de roles (`fixed-roles-matrix`, 5 pruebas de rutas de asignación con 403 donde se esperaba 200 o «no 403») falló en el orden de ejecución completo, sin cambios en esas rutas. Se repitió el mismo comando tres veces con 124 pruebas en verde y la matriz sola 82 en verde. **Causa no identificada**; queda como intermitencia a vigilar.
- **Requisito Relacionado**: `RF-17.6` (spec-003 v1.6.4), `RF-02.10` (spec-001 v3.7.7)
- **Criterio EARS**: `EARS 5` (RF-17.6): **cuando** un usuario consulte la resolución de un protocolo, **el sistema debe** devolverla solo si es el investigador principal o tiene `RESOLUCION_HISTORIAL`; **si** no, **el sistema debe** responder `404` con «Protocolo no encontrado.».
- **Acción**: `MODIFICAR` y `CREAR` (prueba unitaria)
- **Archivos Afectados**:
  - `src/modules/resolutions/infrastructure/controllers/resolutions.controller.ts` — MODIFICAR: `GET protocol/:protocolId` sin `@Permissions` (ver «Decoradores»); pasa `req.user` al servicio.
  - `src/modules/resolutions/application/services/resolutions.service.ts` — MODIFICAR: `findByProtocolIdForReader` y la función pura `canReadResolution` (sustituye a `findByProtocolId`).
  - `src/modules/resolutions/application/services/resolutions.service.spec.ts` — CREAR: pruebas unitarias de la regla y del método. Archivo nuevo no listado en el plan original; se añade aquí por la exigencia de pruebas unitarias.
  - `test/resolutions-permisos.e2e-spec.ts` — MODIFICAR: casos de lectura de N17.
- **Dependencias**: Ninguna. **Va antes de TSK-015-N22 y de TSK-015-N09.**
- **Decoradores**: la ruta no lleva `@Permissions(RESOLUCION_HISTORIAL)`, porque el investigador principal no tiene ese permiso y recibiría 403 cuando la spec pide 200. La regla va en el servicio, con el permiso leído del token (igual que RF-02.10, con un desfase de hasta 15 minutos al quitar un permiso).
- **Descripción**: `GET /resolutions/protocol/:protocolId` devolvía la resolución a cualquier autenticado. Ahora la leen el investigador principal y quien tiene `RESOLUCION_HISTORIAL`. El resto y los protocolos inexistentes reciben `404 «Protocolo no encontrado.»`. Id no numérico: `400 «ID de protocolo inválido»`. La forma de la respuesta no cambia (array). **No se recortan columnas** en esta tarea (ver hallazgo en TSK-015-N12).
- **Tests**: unitarias de la regla y del método; E2E de la matriz de acceso (dueño, otro investigador, evaluador, SECRETARIA, PRESIDENTE, inexistente, id no numérico, sin sesión, y ausencia de datos del evaluador).
- **Criterio de aceptación**:
  1. Investigador principal → `200`; SECRETARIA y PRESIDENTE → `200`; otro investigador, evaluador o protocolo inexistente → `404` «Protocolo no encontrado.».
  2. Sin sesión → `401` (lo da `JwtAuthGuard` antes que la regla).
  3. La respuesta no contiene nombre, correo ni `userId` de evaluador.
  4. `POST /resolutions` no cambia en esta tarea.
  5. La descarga de la carta **no** queda cubierta por esta tarea: ver TSK-015-N22.

### Task TSK-015-N22 - [ ] PENDIENTE (dividida en N22a, N22b, N22c; Paso 0 completado 25/11/2026)
- **ID Único**: `TSK-015-N22`
- **Requisito Relacionado**: `RF-17.4`, `RF-17.6` (spec-003 v1.6.4); hallazgos C (lectura), C (escritura), I (recepción por id) y Evaluador / tarea B7 (Anexo 9 por id) de este Paso 0.
- **Criterio EARS**: `EARS 5` (RF-17.6): **cuando** un usuario pida una URL de descarga o de subida, **el sistema debe** firmarla solo si puede leer (o escribir) el recurso al que pertenece la clave; **si** no, **el sistema debe** responder `404` en español sin revelar la existencia.
- **Decisión**: se divide en tres tareas. Orden: **N22a → N22b → N14 → N15 → N09 + N13 → … ; N22c después de N09.**
- **Dependencias**: TSK-015-N17 (hecha).
- **Regla común**: claves con `..`, prefijo desconocido o mal formadas → `400`. Reutilizar `canReadResolution` (N17), `findOneForReader` (RF-02.10) y el acceso del evaluador asignado en estados 5/6/7. No duplicar reglas.

### Task TSK-015-N22a - [x] COMPLETADO (lectura: GET y POST /storage/download-url; commit de código bb1c6dd)
- **Resultados** (25/11/2026, `ceish_test_db`):
  - Unitarias de la política (`storage-key-access.policy.spec.ts`): 37 pruebas en verde. Cubren cada prefijo, `..`, vacía, control, >1024, `draft/`, no numérico, prefijo desconocido, y reglas de resolución, requisitos, evaluación, CV, plantilla, Anexo 9 y documento de recepción.
  - E2E `test/storage-access.e2e-spec.ts` (login real, cuentas `ZZ_TEST_SA_`, doble de `IStorageService`, residuos 0): 15 pruebas en verde.
  - Mutaciones (respaldo y hash): quitar la comprobación de prefijo (1 prueba falla), quitar la de dueño del documento (2 fallan), quitar la de dueño del CV (1 falla), quitar el dueño evaluador en `/evaluations/:id/document` (2 fallan). Todas restauradas con `cmp` y hash original.
  - `npx tsc --noEmit`: sin errores. `npm test`: 73 suites, 775 pruebas, en verde. ESLint sobre lo tocado: sin errores nuevos (las 5 advertencias de `reception.controller.ts` ya estaban en `HEAD`).
  - E2E afectadas con `--runInBand`: `storage-access` 15/15, `real-db-evaluations` 61/61 (sin cambios de resultado), `resolutions-permisos` 11/11, `evaluations-contract` en verde, `swc-entities-boot` 2/2 (arranque sin `ReferenceError`).
- **Cambio de módulos**: el controlador se movió con `git mv` de `shared/storage` a `src/modules/storage-access/` (mismas rutas `/storage/*`). La política está en `src/modules/storage-access/application/`. `StorageAccessModule` importa `ProtocolsModule` y `ReceptionModule`, y se registra en `AppModule`. `shared/storage` queda con el puerto y el adaptador. `ReceptionModule` importa `StorageAccessModule` con `forwardRef` porque hay un ciclo entre ambos (no existía patrón previo para este par). No se exporta nada nuevo de `ProtocolsModule` ni de `ReceptionModule`. La comprobación de dueño del Anexo 9 vive en `EvaluationsService`, sin exportar nada de `EvaluationsModule`.
- **Hallazgo menor (CV)**: la clave del CV (`investigators/{id}/cv/…`) se guarda en el `localStorage` del navegador del investigador. El backend no la conoce ni la expone, así que el CV no tiene consumidores fuera del propio investigador.
- **Acción**: `MODIFICAR`
- **Archivos Afectados**: `src/modules/storage-access/infrastructure/controllers/storage.controller.ts` (movido desde `src/shared/storage/infrastructure/controllers/storage.controller.ts`); `src/modules/storage-access/application/storage-key-access.policy.ts` (nuevo); `src/modules/storage-access/storage-access.module.ts` (nuevo); `src/modules/reception/infrastructure/controllers/reception.controller.ts` (MODIFICAR: `view` y `download-url` por id); `src/modules/evaluations/application/services/evaluations.service.ts` y `…/controllers/evaluations.controller.ts` (MODIFICAR: `/evaluations/:id/document` y `/document/docx`); `src/shared/storage/storage.module.ts` (MODIFICAR: solo puerto y adaptador); `src/app.module.ts` (MODIFICAR: registrar `StorageAccessModule`); `src/modules/reception/reception.module.ts` (MODIFICAR: importa `StorageAccessModule`); pruebas: `src/modules/storage-access/application/storage-key-access.policy.spec.ts` (CREAR), `test/storage-access.e2e-spec.ts` (CREAR), `src/modules/evaluations/application/services/evaluations-urgency.service.spec.ts` (MODIFICAR).
- **Descripción**: hoy `GET` y `POST /storage/download-url` firman cualquier clave a cualquier usuario autenticado (hallazgo C, lectura). Reglas por prefijo (tabla de N22a):

| Prefijo / origen | Quién lee | Fuente de la regla |
|---|---|---|
| `protocols/{id}/resolutions/…` (carta, consolidado) | Investigador principal; `RESOLUCION_HISTORIAL` (SECRETARIA, PRESIDENTE) | `canReadResolution` (N17) |
| `protocols/{id}/requirements/…` (requisitos del investigador) | Lo que permita `findOneForReader`: investigador principal, `PROTOCOLOS_LISTAR` (no borrador), evaluador asignado en estados 5/6/7 | `findOneForReader` (RF-02.10) |
| `protocols/{id}/docEvaluacion/…` | Evaluador dueño de la asignación; SECRETARIA y PRESIDENTE (`EVALUACION_INFORMES`) | Acceso del evaluador (estados 5/6/7) + permiso |
| `protocols/{id}/…` (informes de evaluación) | SECRETARIA y PRESIDENTE (`EVALUACION_INFORMES`); evaluador dueño | Igual que docEvaluacion |
| `evaluations/anexo9/…` | Evaluador dueño; SECRETARIA y PRESIDENTE (`EVALUACION_INFORMES`). **No el investigador** mientras el Anexo 9 lleve el nombre del evaluador (hasta N12). | Dueño de la evaluación |
| `investigators/{id}/cv/…` | Solo el propio investigador | Id de la clave = usuario de sesión |
| Clave de carta de recepción (`recepcion.documentos`) | Según la fila: documento → versión → protocolo, aplicando la regla de ese protocolo | Fila de BD, no la clave |
| Cualquier otra clave, `..`, prefijo desconocido | `400` | — |

- **Recepción por id** (`GET reception/document/:documentId/download-url` y `…/view`, `reception.controller.ts:185-245`): **sin `@Permissions` en la ruta** (solo `JwtAuthGuard, PermissionsGuard` de clase). Cualquier autenticado obtiene la URL de cualquier documento por id (**hallazgo I**, mismo patrón que el hallazgo C). Se corrige en N22a: el dueño sale de la fila (documento → versión → protocolo) y se aplica la regla de ese protocolo. Respuesta `404 «Documento no encontrado.»` a quien no puede leer.
- **Consumidores a conservar**: `subsanacion.page.ts:1402` (carta por `letterFilePath`, investigador), `profile-cv.service.ts:78` / `profile.page.ts:1661` (CV propio), `s3-storage.service.ts:40-43` (documentos por id: subsanación, validación de protocolo, evaluación).
- **Paso 0 pendiente de confirmar**: `evaluation-consolidation.page.ts` (rol que lo usa) y la pantalla de subsanación (rol) antes de cerrar la tabla.
- **Dependencias**: TSK-015-N17. **Va antes de TSK-015-N09**, en su propia rama.
- **Tests**: unitarias de la regla por prefijo (cada prefijo, `..`, desconocido, clave vacía); E2E con `ZZ_TEST_` y residuos 0; respuesta con `ResponseInterceptor` como `main.ts:39`. Casos: investigador no dueño → `404`; dueño → `200`; SECRETARIA/PRESIDENTE → `200` según permiso; evaluador no asignado → `404`; clave con `..` → `400`.
- **Mutaciones**: quitar la comprobación de prefijo; quitar la comprobación de dueño; con respaldo y hash, como N17.
- **Criterio de aceptación**:
  1. Ninguna clave se firma para quien no puede leer el recurso al que pertenece.
  2. `reception/document/:id/download-url` y `/view` no entregan URL a quien no puede leer el protocolo del documento.
  3. Las descargas legítimas de los consumidores listados siguen funcionando.

### Task TSK-015-N22b - [x] COMPLETADO (escritura: POST /storage/upload-url, hallazgo C escritura; commit de código 67b4dec)
- **Acción**: `MODIFICAR`
- **Archivos Afectados**: `src/modules/storage-access/infrastructure/controllers/storage.controller.ts` (antes `src/shared/storage/…`, movido en N22a); `src/modules/storage-access/application/storage-key-access.policy.ts` (`assertCanWrite`, reutiliza `parseStorageKey`, `canReadResolution`, `protocolRepository.findById`, `hasEvaluatorAssignment`); pruebas: `storage-key-access.policy.spec.ts` y `test/storage-access.e2e-spec.ts` (MODIFICAR, no archivos nuevos).
- **Descripción (hallazgo C, escritura)**: `POST /storage/upload-url` firma **una URL PUT para cualquier clave**, sin dueño ni permiso. Cualquier autenticado puede sobrescribir la carta de otro protocolo (`protocols/{id}/resolutions/…`), documentos de requisitos o de evaluación, o plantillas (`templates/…`). **Además**, `create-template.use-case.ts:18` y `upload-template-file.use-case.ts:15` del frontend suben plantillas por esta vía, **evitando el permiso `CONFIG_PLANTILLAS`** que sí protege `POST /documents/templates/:code/file` (`documents.controller.ts:69-70`).
- **Reglas de escritura** (decisiones de la usuaria, Paso 0 de N22b):
  - `protocols/{id}/requirements/…` (sin versión): solo el investigador principal, y solo si el protocolo está en BORRADOR (recepción 9, versión 1) o en subsanación documental (recepción 20). Otro usuario, incluida SECRETARIA → `404`. Principal en otro estado → `409 «El protocolo no admite subir documentos en su estado actual.»`.
  - `protocols/{id}/v{n}/requirements/…` (subsanación de versión): solo el principal, con el protocolo en 19 **o** 21 (EN_CONTROL_DOCUMENTAL), `n > 1` e igual a la versión activa, y recepción de esa versión en 9 (INICIADO) o 20 (REQUIERE_SUBSANACION_DOC). Recepción en 15, 10, 11 u otra → `409`; v1 activa o `n` distinto de la activa → `409`; otro usuario → `404`. (Corregida el 26/11/2026: la regla original exigía solo 19, pero el flujo real de subsanación deja el protocolo en 21; ver hallazgo abajo.)
  - `protocols/{id}/docEvaluacion/…`: solo el evaluador con asignación en ASSIGNED (6). Estados 5 y 7 → `404`.
  - `protocols/{id}/resolutions/…`: `RESOLUCION_CREAR`; sin el permiso → `403`. El bloqueo total de esta clave llega con TSK-015-N09 (N09 tendrá su propio `upload-url`).
  - `investigators/{id}/cv/…`: solo el propio investigador → si no, `404`.
  - `templates/…`: `CONFIG_PLANTILLAS` → sin el permiso `403`.
  - Cualquier otra subruta de `protocols/{id}/`, Anexo 9 (`evaluations/anexo9/`), prefijo desconocido → `404`. `..`, `draft/` o mal formada → `400`.
  - **Tipo de contenido** (validado antes de la autorización): `protocols/*` y CV → `application/pdf`; `templates/*` → DOCX. Otro valor → `400 «Tipo de contenido no permitido para esta clave.»`.
  - **Tamaño**: fuera de esta tarea (ver hallazgos de N22b).
  - **Subsanación de versión**: `parseStorageKey` clasificaba `protocols/{id}/v{n}/requirements/…` como `PROTOCOLO_EVALUACION`. Ahora se clasifica como `REQUISITO` con `version`. Efecto en lectura: el principal puede leer sus requisitos versionados por `GET /storage/download-url` (antes solo SECRETARIA y evaluadores); quien tenga `PROTOCOLOS_LISTAR` también los leerá fuera de BORRADOR, igual que el resto de requisitos.
  - **Desviación**: `PENDIENTE_SUBSANACION` del getter `receptionStatus` no se usa como regla. Es un valor por defecto que cubre cualquier estado no listado con versión 1 (por ejemplo, EN_REVISION), así que permitiría subir en estados que no son de subsanación. La regla usa el id de recepción 20.
  - **Principal**: se compara con `principalInvestigatorId`, que el ORM marca como deprecado (`protocol.entity.orm.ts:69, 76`) pero que ya usan `findOneForReader` y `canReadResolution`. Mantenemos la misma fuente para no divergir.
- **Dependencias**: TSK-015-N22a (comparte la regla). Va **después** de N22a.
- **Tests**: E2E con `ZZ_TEST_`: investigador no dueño → `404`; evaluador no asignado → `404`; plantilla sin `CONFIG_PLANTILLAS` → `404` o `403` (decidir); clave con `..` → `400`.
- **Mutaciones**: quitar la comprobación de escritura; quitar la de `templates/`.
- **Criterio de aceptación**:
  1. Nadie puede obtener una URL PUT para una clave ajena.
  2. Las subidas legítimas del frontend siguen funcionando (listadas en N22a).
  3. Las plantillas solo se suben con `CONFIG_PLANTILLAS`, también vía `upload-url`.
- **Resultados** (25/11/2026, `ceish_test_db`; commit de código 67b4dec):
  - Unitarias `storage-key-access.policy.spec.ts`: 71 pruebas en verde (37 de N22a + 34 nuevas de `assertCanWrite` y del parseo de `v{n}`). `npm test` completo: 73 suites, 809 pruebas en verde.
  - E2E `test/storage-access.e2e-spec.ts` con `--runInBand`: 27/27 en verde (15 de N22a + 12 nuevas de `POST /api/storage/upload-url`). Cuentas `ZZ_TEST_SA_`, doble de `IStorageService`. Residuos tras la suite: protocolos 0, usuarios 0, recepciones 0, asignaciones 0.
  - `npx tsc --noEmit`: sin errores. `npx eslint` sobre lo tocado: 0 errores; 1 aviso (`Unused eslint-disable directive` en la cabecera de `storage-key-access.policy.spec.ts`) que ya existía idéntico en `dev`.
  - Mutaciones (cada archivo restaurado y comprobado con `cmp` contra copia previa):

| Mutación | Qué se rompió | Prueba que falla | Resultado |
|---|---|---|---|
| 1 | Quitar `assertCanWrite` del controlador | E2E: SECRETARIA/otro investigador → 404; estados → 409; etc. | `Tests: 10 failed, 17 passed` (de 27) |
| 2 | Quitar `CONFIG_PLANTILLAS` en la rama `templates/` | «sin CONFIG_PLANTILLAS → 403» | `Tests: 1 failed, 70 passed` |
| 3 | Quitar la comprobación de asignación ASIGNADA en `docEvaluacion/` | «evaluador con asignación ASIGNADA (6) → permitido», «SUGERIDA (5) → 404», «COMPLETADA (7) → 404», «principal y SECRETARIA → 404» | `Tests: 4 failed, 67 passed` |
| 4 | Quitar la comprobación de estado de requisitos (`requisitoAdmiteSubida` devuelve `true`) | «recepción en revisión (15) → 409», «recepción 11 → 409», «BORRADOR con versión 2 → 409», «v2 con activa v1 → 409», «protocolo fuera de 19 → 409» | `Tests: 5 failed, 66 passed` |

  - Hallazgos registrados en la tarea siguiente (TSK-015-N24) y en «Hallazgos de seguridad de storage»: la divergencia del botón de subsanación con el servidor, y el bloqueo por requisito APROBADO/VALIDADO/NO_APLICA que solo aplica el frontend.
  - **Hallazgo (26/11/2026, corrección de N22b)**: la regla original de `v{n}/requirements` exigía protocolo en 19. El flujo real de subsanación (POST /resolutions tipo 2 y, por diseño, ANEXO_15) deja el protocolo en 21 y la v2 activa con recepción 9. Con la regla original, el principal recibía 409 al subir requisitos de la v2 en el flujo real; los tests existentes pasaban solo porque usaban un fixture manual en 19. Corregido: se acepta 19 o 21, con recepción 9 o 20 en la versión activa. Tests: unitarias (21+v2+9 y 21+v2+20 → permitido; 21+v2+15, v1 activa y n distinto → 409) y e2e «dictamen tipo 2 por POST /resolutions (sin UPDATE de estados)» → 201 y «recepción 15» → 409. El caso manual de 19 se eliminó de la e2e (lo cubre la unitaria). Mutación «exigir solo 19»: el e2e de flujo real falla (1 fallo, 27 pasan).

### Task TSK-015-N22c - [ ] PENDIENTE (recepción sin prefijo, legado y `draft/`)
- **Acción**: `MODIFICAR` (y, si hace falta, migración de datos)
- **Descripción**: 216 documentos de `recepcion.documentos` tienen solo nombre de archivo (sin prefijo); 62 tienen ruta local `/uploads…`; 2 tienen `draft/…`.
  - **Antes de codificar**: conteo de solo lectura de cuántos de los 62 `/uploads` existen en el bucket (`HeadObject`, sin mostrar nombres). Lo hace la usuaria o se ejecuta con su OK.
  - **`draft/`**: denegado por HTTP (`400`) hasta resolverlo en esta tarea.
  - **Sin prefijo**: el dueño sale de la fila (documento → versión → protocolo), como en N22a. Si la clave no está en ninguna tabla conocida y no tiene prefijo válido → `404`.
- **Dependencias**: TSK-015-N22a y TSK-015-N22b. **Va después de TSK-015-N09**.
- **Criterio de aceptación**: ninguna clave sin dueño identificable se firma; `draft/` → `400`; `/uploads` no existentes → `404`.

### Hallazgos de seguridad de storage (registrados en Paso 0 de N22, 25/11/2026)
- **Hallazgo C (lectura)**: `GET` y `POST /storage/download-url` firman cualquier clave. → **N22a**.
- **Hallazgo I (recepción por id)**: `reception/document/:id/download-url` y `/view` no comprueban dueño ni permiso. → **N22a**.
- **Hallazgo C (escritura)**: `POST /storage/upload-url` firma PUT para cualquier clave, incluidas plantillas sin `CONFIG_PLANTILLAS`. → **N22b** (hecho, 67b4dec).
- **Hallazgo N22b-1 (botón de subsanación, frontend)**: `subsanacion.page.ts:283-292` muestra «Subir» según `isInvestigador()` y `!isRequirementLocked(req)` (`:1057-1068`). Esa condición mira solo el estado del requisito, no el del protocolo. El servidor ya rechaza con `409` fuera de BORRADOR / REQUIERE_SUBSANACION_DOC / REQUIERE_SUBSANACION_VERSION. → **TSK-015-N24**.
- **Hallazgo N22b-2 (co-investigadores)**: `protocol.controller.ts:196-198` admite co-investigadores en `POST /protocols/:id/upload-document`. RF-02.10 y la decisión de N22b dicen que solo sube el investigador principal. **No se cambia en N22b**; el alta de la diferencia queda para una tarea aparte (decidir si se elimina la rama de co-investigador en el registro de documentos).
- **Hallazgo N22b-3 (bloqueo por requisito, servidor)**: el bloqueo de re-subida de un requisito APROBADO / VALIDADO / NO_APLICA (`isRequirementLocked`) solo lo aplica el frontend. `POST /protocols/:id/upload-document` y `POST /storage/upload-url` no lo comprueban. Tarea futura, no en N22b.
- **Hallazgo N22b-4 (tamaño)**: el adaptador S3 no fija `ContentLength` en la URL PUT, así que el servidor no limita el tamaño. Los límites del frontend son de cliente (10 MB, 5 MB para el CV, 20 MB en algunos anexos). Fuera de N22b; requiere cambiar el adaptador.
- **Hallazgo N22b-5 (DOCX en requisitos)**: el frontend acepta DOCX en algunos anexos (`anexos-pet.constants.ts:36`, `upload-documentos.component.ts:420`), pero `POST /protocols/:id/upload-document` solo acepta PDF (`protocol.controller.ts:183`). Con N22b un DOCX de requisito falla con `400` al pedir la URL. → **TSK-015-N24** (restringir a PDF en frontend).

### Task TSK-015-N24 - [ ] PENDIENTE (frontend, repo aparte; dependencia: TSK-015-N22b)
- **ID Único**: `TSK-015-N24`
- **Requisito Relacionado**: `RF-17.6` (spec-003 v1.6.4), decisiones de N22b (Paso 0, 25/11/2026).
- **Acción**: `MODIFICAR` en `D:\Frontend-CEISH\ceish-espoch-frontend\src` (fuera de este repo; no tocar desde el backend).
- **Descripción**:
  1. Quitar la subida de requisitos en `protocol-validation-detail.page.ts:1344` (SECRETARIA no escribe en `requirements/`; la regla de N22b devuelve `404`).
  2. Restringir a PDF las subidas de requisitos: `anexos-pet.constants.ts:36` (quitar DOCX) y `upload-documentos.component.ts:420` (quitar el mapeo DOCX).
  3. Hallazgo N22b-1: el botón «Subir» de `subsanacion.page.ts:283-292` debe exigir además el estado del protocolo (BORRADOR, REQUIERE_SUBSANACION_DOC o REQUIERE_SUBSANACION_VERSION) y mostrar el mensaje del `409` («El protocolo no admite subir documentos en su estado actual.») si el servidor lo devuelve.
- **Dependencias**: TSK-015-N22b (hecha, 67b4dec).
- **Criterio de aceptación**:
  1. SECRETARIA no tiene ninguna subida de requisitos.
  2. Un DOCX no se ofrece como requisito.
  3. El botón «Subir» de subsanación no aparece fuera de los estados permitidos, y un `409` se muestra en español.
- **Hallazgo Evaluador / tarea B7 (Anexo 9 por id)**: `GET /evaluations/:id/document` y `…/document/docx` (`evaluations.controller.ts:318-338`, con `EVALUATION_VIEW_MINE` = `EVALUACION_PLENO`, que tienen EVALUADOR, SECRETARIA y PRESIDENTE) **no comprueban que la evaluación sea del usuario**: el controlador pasa solo el `id` y `getEvaluationDocumentUrl` (`evaluations.service.ts:1903-1948`) resuelve por id, comprueba solo que exista `rutaPdf`, y firma. Cualquier evaluador ve el Anexo 9 de otro. → **N22a** (regla "dueño de la evaluación").

### Task TSK-015-N23 - [ ] PENDIENTE (frontend, repo aparte)
- **ID Único**: `TSK-015-N23`
- **Requisito Relacionado**: `RF-17.6` (spec-003 v1.6.4), hallazgo de TSK-015-N17.
- **Acción**: `MODIFICAR` en `D:\Frontend-CEISH\ceish-espoch-frontend\src` (fuera de este repo).
- **Descripción**: `subsanacion.page.ts:1362-1368` hace fallback a la clave fija `protocols/{id}/resolutions/Carta_Resolucion_Consolidada.pdf` cuando falla `GET /resolutions/protocol/:id`. Con N17, un `404` de otro investigador dispara esa descarga. No debe hacer fallback: debe mostrar un mensaje en español («No se encontró la resolución de este protocolo.» o similar, a confirmar con la usuaria).
- **Dependencias**: TSK-015-N17 (y, para cerrar la descarga, TSK-015-N22).
- **Criterio de aceptación**:
  1. Un `404` de `GET /resolutions/protocol/:id` no genera ninguna descarga.
  2. El mensaje se muestra en español.

### Task TSK-015-N18 - [ ] PENDIENTE
- **ID Único**: `TSK-015-N18`
- **Requisito Relacionado**: `RF-17.4` y `RF-17.2` (spec-003 v1.6.4, `POST /resolutions` legacy)
- **Criterio EARS**: `EARS 5` (RF-17.4): **cuando** la Secretaría suba una carta firmada, **el sistema debe** hacerlo solo por el flujo de cartas por versiones.
- **Acción**: `MODIFICAR` (eliminar el handler `POST /resolutions`)
- **Archivos Afectados**:
  - `src/modules/resolutions/infrastructure/controllers/resolutions.controller.ts` — MODIFICAR: quitar `@Post()` y `create`.
  - `src/modules/resolutions/application/services/resolutions.service.ts` — MODIFICAR: quitar `createResolution` y sus ramas de estado (líneas 139-237), si ya no tiene llamadas.
  - Frontend (repo aparte, fuera de este repo): `resolution-api.adapter.ts`, `generate-and-submit-resolution.use-case.ts` y `emit-consolidated-resolution.use-case.ts` dejan de llamar a `POST /resolutions`.
- **Dependencias**: TSK-015-N09 (flujo nuevo en producción) y el cambio de frontend correspondiente. **No se hace hasta que el frontend use el flujo nuevo.**
- **Descripción**: retiro del endpoint legacy. Riesgo abierto mientras exista: puede cambiar el estado del protocolo a partir del agregado de dictámenes.
- **Tests**: E2E: `POST /resolutions` responde `404`/`405`; el resto del módulo sigue igual.
- **Criterio de aceptación**:
  1. Ninguna ruta de estado depende del agregado de dictámenes.
  2. El frontend no llama a `POST /resolutions` (verificado con búsqueda en su repo).

### Task TSK-015-N19 - [ ] PENDIENTE (futura, no se inicia)
- **ID Único**: `TSK-015-N19`
- **Requisito Relacionado**: carta de exención, Anexo 12 (verificado en el PET, índice de anexos, pág. 84; spec-003 v1.6.1, pendiente del frontend).
- **Acción**: a definir.
- **Descripción**: los protocolos EX (exentos de revisión) no pasan por el pleno (RF-17.2). Su carta de exención (Anexo 12) queda fuera de RF-17 y necesita diseño propio: quién la sube, qué estado asigna y si usa `resolucion.cartas_firmadas`. Pendiente también el rótulo «Anexo 12» en el frontend.
- **Criterio de aceptación**: se define en su propia especificación antes de tocar código.

### Task TSK-015-N20 - [x] COMPLETADO (rama feat/tsk-015-n09-n13-carta-firmada, commit `dc69b66`)
- **Orden (aprobado 26/11/2026)**: commit aparte al final de la rama `feat/tsk-015-n09-n13-carta-firmada`, después de N13.
- **ID Único**: `TSK-015-N20`
- **Requisito Relacionado**: `RF-17.2` (EX fuera de RF-17, spec-003 v1.6.4); seguimiento de TSK-015-N08.
- **Criterio EARS**: `EARS 5` (RF-17.2): **cuando** el estudio sea EX, **el sistema debe** rechazar el registro del resultado del pleno con `409` en español.
- **Acción**: `MODIFICAR`
- **Archivos Afectados**: el caso de uso y el controlador del `PATCH .../protocolos/:convocatoriaProtocoloId/resultado` de TSK-015-N08 (ubicar con Grep antes de tocar; no fijado aquí).
- **Dependencias**: TSK-015-N08.
- **Descripción**: N08 no rechaza hoy los protocolos EX. Se añade la validación de `tipo_estudio_id` → código `EX`.
- **Tests**: unitaria y E2E: registrar resultado para EX → `409`; para otro estudio, sin cambio.
- **Criterio de aceptación**:
  1. EX → `409` con mensaje en español.
  2. Los demás estudios no cambian.
- **Resultados** (26/11/2026, `ceish_test_db`, commit `dc69b66`):
  - Unitaria `registrar-resultado-pleno.use-case.spec.ts`: 19 en verde, incluidas EX → 409 en español sin escritura y EC sin cambio.
  - E2E `meetings-resultado-pleno.e2e-spec.ts`: 12 en verde, incluido EX → 409 en español, sin historial ni dictamen.
  - Mutación (quitar la comprobación EX): 1 fallo en la unitaria y 1 en la e2e. Restaurado y verificado con `cmp`.
  - Reutiliza `esEstudioExento` de `carta-firmada-rules.ts` (la capa de evaluaciones importa una función pura de resoluciones; anotado).

### Task TSK-015-N25 - [x] COMPLETADO (commits 629fcc4 ventana, c54d80d pipe, 6c78e0a contexto)
- **Resultados (26/11/2026)**: `npx tsc --noEmit` sin errores; `npx eslint` sobre lo tocado sin errores; `npm test` 77 suites / 874 tests en verde; e2e `resolutions-contexto`, `cartas-firmadas`, `meetings-resultado-pleno`, `resolutions-permisos`: 4 suites / 56 tests en verde en total (`resolutions-contexto` 11/11 verificado por separado), con residuos 0.
- **Mutaciones** (todas detectadas): motivo visible al investigador (2 fallos en unitarias, 2 en e2e); acceso ajeno sin 404 (1 y 1); quitar la comprobación de EX (1 y 1); quitar la ventana (2 y 1); quitar el mensaje de `exceptionFactory` del pipe de UUID (2 e2e) y del `ParseIntPipe` del contexto (1 e2e).
- **Desviaciones registradas**: `ResolutionsController` inyecta `CartasFirmadasService` para la ruta nueva (mismo módulo). El id de protocolo se valida con `ParseIntPipe` + `< 1` → 400 «ID de protocolo inválido».
- **Cross-module**: `evaluations` importa `esEstudioExento` de `resolutions` (ya marcado en N20) y `resolutions` importa `evaluarVentanaResultadoPleno` de `evaluations/domain`. Dependencia bidireccional de módulos sin ciclo de imports; pendiente revisar en una tarea futura.
- **ID Único**: `TSK-015-N25`
- **Requisito Relacionado**: `RF-17.1`, `RF-17.4`, `RF-17.6` (spec-003 v1.6.7)
- **Criterio EARS**: `EARS 5` (RF-17.1, RF-17.4, RF-17.6)
- **Acción**: `CREAR` la ruta de lectura `GET /api/resolutions/protocol/:protocolId/contexto` (etapa Resolución del frontend). `MODIFICAR` los controladores de cartas y del PATCH de resultado para usar el pipe compartido.
- **Archivos Afectados**:
  - `src/shared/pipes/uuid-param.pipe.ts` — CREAR (aprobado 26/11/2026): `ParseUUIDPipe` con `exceptionFactory` que responde «Identificador inválido.». Lo usan `cartas-firmadas.controller.ts` y el PATCH de `meetings.controller.ts`.
  - `src/modules/evaluations/domain/services/ventana-resultado-pleno.ts` — CREAR (aprobado 26/11/2026): función pura de la ventana de registro (convocatoria no `CANCELADA` y `fecha_reunion` ≤ hoy en America/Guayaquil), extraída de `RegistrarResultadoPlenoUseCase` sin cambio de comportamiento.
  - `src/modules/evaluations/domain/services/ventana-resultado-pleno.spec.ts` — CREAR: pruebas de esa función.
  - `src/modules/evaluations/application/use-cases/registrar-resultado-pleno.use-case.ts` — MODIFICAR: usa la función pura; sus pruebas deben seguir verdes sin cambios.
  - `src/modules/resolutions/application/services/cartas-firmadas.service.ts` — MODIFICAR: método `contextoProtocolo(protocoloId, lector)`.
  - `src/modules/resolutions/infrastructure/controllers/resolutions.controller.ts` — MODIFICAR: ruta `GET protocol/:protocolId/contexto`.
  - `src/modules/resolutions/infrastructure/controllers/cartas-firmadas.controller.ts` — MODIFICAR: pipe compartido.
  - `src/modules/evaluations/infrastructure/controllers/meetings.controller.ts` — MODIFICAR: pipe compartido en el PATCH de resultado.
  - `src/modules/resolutions/application/services/cartas-firmadas.service.spec.ts` — MODIFICAR: pruebas de visibilidad y de `contextoProtocolo`.
  - `test/resolutions-contexto.e2e-spec.ts` — CREAR: e2e con login real de cuatro roles.
- **Dependencias**: TSK-015-N08 (resultado), TSK-015-N09 (`cartas_firmadas`), TSK-015-N20 (EX).
- **Respuesta**: lista de convocatorias del protocolo, ordenada por `fecha_reunion` descendente (lista completa, sin filtro). Cada elemento:
  - `convocatoriaId`, `convocatoriaProtocoloId`, `numeroConvocatoria`;
  - `fechaReunion`: ISO 8601 de `fecha_reunion` (timestamptz);
  - `versionEvaluada`: `numero_version` de `convocatoria_protocolos.version_id`;
  - `resultado`: `dictamen_resultado` o `null`;
  - `anexoEsperado`: `anexoParaResultado` de `carta-firmada-rules`; `null` si EX o sin resultado;
  - `cartaVigente`: `{ numeroVersion, anexoCodigo, subidoEn, claveArchivo }` o `null`;
  - `puedeRegistrarResultado`, `puedeSubirCarta`;
  - `motivo` y `observaciones`: solo para lectores con `RESOLUCION_HISTORIAL`.
- **Acceso** (aprobado): igual que `canReadResolution` (investigador principal o `RESOLUCION_HISTORIAL`). Cualquier otro → `404 «Protocolo no encontrado.»`. Id no entero positivo → `400 «ID de protocolo inválido»`. Protocolo inexistente → `404` con el mismo mensaje.
- **Visibilidad por rol** (aprobada):
  - Investigador principal: `resultado` y `anexoEsperado` solo si hay carta vigente para esa convocatoria. Nunca `motivo`, `observaciones`, `subidoPor`, `motivoReemplazo` ni datos de evaluadores. `cartaVigente` sin `subidoPor` ni `motivoReemplazo`.
  - `RESOLUCION_HISTORIAL` (SECRETARIA, PRESIDENTE): todo, incluidos `motivo` y `observaciones`.
- **Reglas de los botones** (aprobadas):
  - `puedeRegistrarResultado` = `PLENO_RESULTADO_REGISTRAR` && ventana (función pura) && no EX. Solo SECRETARIA tiene el permiso hoy.
  - `puedeSubirCarta` = `RESOLUCION_CREAR` && `resultado` ≠ null && `anexoEsperado` ≠ null. No aplica la ventana; el reemplazo de una carta vigente se permite (la subida exige motivo).
- **Clave del archivo** (aprobado): `claveArchivo` solo dentro de `cartaVigente`. Sirve para `/storage/download-url`, que aplica la regla `CARTA_FIRMADA`.
- **Pruebas**:
  - Unitarias: visibilidad por rol, `puedeRegistrarResultado`, `puedeSubirCarta`, proyección de `cartaVigente` y la función pura de ventana.
  - E2E `test/resolutions-contexto.e2e-spec.ts` con login real de SECRETARIA, PRESIDENTE, INVESTIGADOR principal e INVESTIGADOR ajeno (→ 404). Datos `ZZ_TEST_`, residuos 0, `ResponseInterceptor`. Casos: sin carta (principal sin `resultado` ni `anexoEsperado`); con carta (principal ve `cartaVigente` sin `subidoPor`); SECRETARIA ve `motivo` y `observaciones`; EX → `anexoEsperado` null y `puedeSubirCarta` false; id inválido → 400 «ID de protocolo inválido»; id no UUID en cartas y en el PATCH → 400 «Identificador inválido.».
- **Mutaciones**: quitar el filtro de visibilidad de `motivo` para el investigador; quitar `canReadResolution`; quitar la comprobación de EX en `puedeRegistrarResultado`; quitar la ventana; quitar el `exceptionFactory` del pipe.
- **Criterio de aceptación**:
  1. Un ajeno recibe 404 con el mensaje de acceso.
  2. El investigador nunca recibe `motivo`, `observaciones`, `subidoPor` ni `motivoReemplazo`.
  3. Los botones solo se activan según permiso, ventana y EX.
  4. `claveArchivo` solo aparece dentro de `cartaVigente`.
  5. Los ids no UUID en cartas y en el PATCH responden 400 «Identificador inválido.».

### Task TSK-015-N27 - [ ] PENDIENTE (Paso 0 aprobado 27/11/2026; spec-003 v1.6.8; sin migración)
- **ID Único**: `TSK-015-N27`
- **Requisito Relacionado**: `RF-17.1 v1.6.8` (resultado calculado e inmutable), `RF-17.2`, `RF-17.4`, `RF-17.7` (spec-003 v1.6.8). Reemplaza la decisión 3 de RF-17.1 (registro manual por la Secretaría, TSK-015-N08).
- **Criterio EARS**: `EARS 5` (RF-17.1 v1.6.8, RF-17.2, RF-17.4)
- **Decisiones aprobadas (27/11/2026)**:
  1. Mapeo de `evaluacion.evaluaciones.resultado_id`: todos 1 → `APROBADO_DEFINITIVO`; todos 3 → `NO_APROBADO`; cualquier otro caso, incluido «todos 2», → `APROBADO_CON_CONDICION`. Precondición: asignaciones activas (5, 6, 7) todas en 7, al menos una completada y todas con `resultado_id` no NULL; si no, `PENDIENTE`.
  2. Momento: sin carta vigente el resultado se calcula al leer y se muestra como `CALCULADO` (no persistido). En la **primera** carta de la convocatoria-protocolo el backend recalcula dentro de la transacción (con bloqueo), deriva el anexo y congela el resultado en `resolucion.cartas_firmadas.resultado`. Un reemplazo usa el resultado de la carta vigente anterior y no recalcula.
  3. No se escribe `cp.dictamen_resultado`, `dictamen_motivo`, `dictamen_observaciones` ni `convocatoria_protocolo_resultados` en el flujo nuevo. Quien registra = `subido_por`. Sin migración, sin usuario de sistema, sin textos generados.
  4. `PATCH …/resultado` (N08) responde `410 Gone` con mensaje en español. Tabla de historial y permiso `PLENO_RESULTADO_REGISTRAR` se conservan (limpieza en otra tarea).
  5. Bloqueo legacy: fila en `resolucion.resoluciones` para `cp.version_id` y sin carta en `cartas_firmadas` para ese cp → carta 409 y contexto expone `resolucionAnterior`.
  6. El cliente no envía `anexoCodigo` (se quita de `SolicitarSubidaCartaDto` y de `RegistrarCartaFirmadaDto`).
  7. Contexto N25: se quita `puedeRegistrarResultado`; se añaden `estadoResultado` (`PENDIENTE` | `CALCULADO` | `CONGELADO` | `RESUELTO_LEGACY`), `resultadoCalculado` y `resumenDictamenes { aprobado, conCondicion, noAprobado, pendientes }` por conteo, sin identidad (B8). Investigador: sin cambios (resultado solo con carta vigente; no ve el resumen ni los pendientes).
- **Subtareas** (orden de la propuesta G del Paso 0; sin el paso de migración):
  - **N27-0 — guard de reasignación (primer commit de código, aprobado 27/11/2026)**: `ReassignEvaluatorUseCase` responde `409` («No se puede reasignar una evaluación que ya fue enviada.») si la asignación está en estado 7. Verificado: ningún flujo de `dev` reasigna asignaciones en 7 (la UI solo ofrece `SUGGESTED`/`ASSIGNED`, `active-assignment-view.util.ts:56-57`; las e2e reasignan en `ASSIGNED`).
  - **N27-3 — regla pura**: `calcularResultadoPleno` en `src/modules/evaluations/domain/` (nombre distinto de `determineResolutionType`, que no se toca). Mover `ACTIVE_ASSIGNMENT_STATES` (hoy privada en `meeting-typeorm.repository.ts:52-56`) a dominio para reutilizarla. Pruebas unitarias de la regla y de la precondición.
  - **N27-4 — cálculo al leer y congelación**: lectura del dictamen calculado para el contexto; en `registrar` de `cartas-firmadas.service.ts` (hoy lee `cp.dictamen_resultado` en `:186-199`) recalcular bajo bloqueo y guardar `resultado` en la fila de la carta. Derivar el anexo del resultado congelado. Puente a `resoluciones` con `observaciones = null` (`cartas-firmadas.service.ts:275-283`, `:625-650`; columna nullable).
  - **N27-5 — N08 a 410**: `PATCH …/resultado` (`meetings.controller.ts:172-210`) responde 410 con mensaje en español. Retirar `RegistrarResultadoPlenoUseCase` y su DTO solo si no quedan referencias (`git grep`); la tabla de historial y el permiso se conservan.
  - **N27-6 — carta**: quitar `anexoCodigo` de los DTOs (`dtos/cartas-firmadas.dto.ts`); `solicitarSubida` y `registrar` derivan el anexo; bloqueo legacy por versión (`409`). Con `GlobalValidationPipe` (`whitelist` + `forbidNonWhitelisted`, `shared/pipes/validation.pipe.ts`), un cliente que todavía envíe `anexoCodigo` recibirá `400` (no ejecutado: verificar en e2e).
  - **N27-7 — contexto N25**: quitar `puedeRegistrarResultado` (`cartas-firmadas.service.ts:430-437`); añadir `estadoResultado`, `resultadoCalculado` y `resumenDictamenes`; el investigador no ve el resumen ni los pendientes.
  - **N27-8 — frontend (repo aparte, después de N27-5/6/7)**: `endpoints.constant.ts:84` (PATCH N08), `IResolucionContextoPort.ts:15`, `subir-carta-firmada.use-case.ts:59` (deja de enviar `anexoCodigo`), `resolution-stage.page.ts` y `mapper/resolucion-contexto.mapper.ts`. Coordinar el despliegue: el frontend actual rompe con `400` al enviar `anexoCodigo`.
- **Dependencias**: TSK-015-N25 (contexto). Sin dependencia de migración.
- **Archivos afectados**:
  - `src/modules/evaluations/domain/services/calcular-resultado-pleno.ts` — CREAR (N27-3): función pura `calcularResultadoPleno`. Buscado antes: `determineResolutionType` (legacy, no se toca), `ventana-resultado-pleno.ts` (otra regla), `EvaluatorDictamen` (reutilizado para 1/2/3).
  - `src/modules/evaluations/domain/services/calcular-resultado-pleno.spec.ts` — CREAR (N27-3): pruebas de la regla.
  - Modificados sin archivos nuevos: `reassign-evaluator.use-case.ts` y su spec (N27-0); `assignment-status.enum.ts` (exporta `ACTIVE_ASSIGNMENT_STATES`, N27-3); `meeting-typeorm.repository.ts`, `meetings.controller.ts` y sus pruebas (N27-5); `cartas-firmadas.service.ts`, `cartas-firmadas.dto.ts` y sus pruebas, `carta-firmada-rules.ts` (N27-6, N27-7); e2e `meetings-resultado-pleno`, `cartas-firmadas`, `resolutions-contexto`.
- **Lectores de `cp.dictamen_*` hoy** (Paso 0, 27/11/2026): `meeting-typeorm.repository.ts:702-779` (N08, sale de uso); `registrar-resultado-pleno.use-case.ts` (N08, sale de uso); `cartas-firmadas.service.ts:186-199` (`registrar`), `:279` (puente), `:378` y `:402-446` (contexto), `:458-477` (`cargarContexto`); `calls.service.ts:483-484` (legacy, compara con `'APROBADO_CON_CONDICIONES'` y `'25'`, nunca coincide; no se toca). Tras N27-4 y N27-7 el flujo nuevo no lee `dictamen_*`; las columnas quedan sin escritura.
- **Verificación del Paso 0 (27/11/2026)**:
  - Edición tras envío: el reenvío de una evaluación en estado 7 responde 400 (`evaluations.service.ts:342-345`); no hay otra vía que cambie `resultado_id`. El `saveEvaluation` de `evaluations.service.ts:644` repite el valor existente al guardar los PDF (no cambia el resultado).
  - `asignaciones_evaluacion.recommendation` (`src/modules/evaluations/infrastructure/database/evaluation-assignment.entity.orm.ts:120`, `evaluations.service.ts:747`) duplica el dictamen. La fuente de la regla es `evaluaciones.resultado_id`.
  - Conteos en `ceish_db` (solo lectura): 12 convocatoria-protocolos, todas con `dictamen_resultado` NULL; 0 filas en `convocatoria_protocolo_resultados`; 0 en `cartas_firmadas`; 8 en `resolucion.resoluciones`; 2 convocatoria-protocolos calculables hoy; 10 con alguna activa sin completar; 0 sin activas; 0 con estado 5.
  - Las 5 evaluaciones con `resultado_id` NULL (ids 1, 3, 4, 5, 6) pertenecen a la asignación 15-19, todas en estado 7, en la versión 118, que **no** está en ninguna convocatoria. No afectan el cálculo de hoy.
  - Protocolo legacy confirmado: **169** (cp `8848f644-02ad-4401-8f1f-faa6b83fcaf1`, resolución 8, tipo 1). Es la única convocatoria-protocolo cuya versión tiene fila en `resolucion.resoluciones`.
  - Puente: `resolucion.resoluciones.observaciones`, `tipo_resolucion_id` y `creado_por` son nullable; las columnas `dictamen_*` de `convocatoria_protocolos` también.
  - `ValidationPipe` global: `whitelist`, `forbidNonWhitelisted`, `transform` (`src/shared/pipes/validation.pipe.ts`, `main.ts:40`).
- **Hallazgos (fuera de N27)**:
  - **Reasignación sin guard de estado**: `reassign-evaluator.use-case.ts` no valida el estado actual; una asignación en 7 puede pasar a 26/27 y salir del conjunto activo. Tarea aparte; hasta resolverla, el cálculo puede cambiar antes de la primera carta.
  - **Fuga de lectura**: `GET /api/resolutions/protocol/:id` (`resolutions.controller.ts:84-94`) devuelve la entidad ORM completa con las relaciones `protocol` y `version` (`resolutions.service.ts:285-307`), sin DTO. Pendiente revisar qué campos expone y tarea aparte (gravedad no verificada).
  - **Limpieza N08** (tarea aparte): tabla `evaluacion.convocatoria_protocolo_resultados`, permiso `PLENO_RESULTADO_REGISTRAR`, columnas `dictamen_*` y sus CHECK.
  - **5 evaluaciones sin dictamen** (ids 1, 3, 4, 5, 6; versión 118 fuera de convocatoria): revisar si son datos de prueba antes de limpiar.
- **Decisión 27/11/2026 (v1.6.9)**: guardas de la carta (RF-17.2 v1.6.9). Subtareas: **N27-6b** guardas de fecha (reunión realizada, instante) y cancelada, y bloqueo de versión única; **N27-7b** contexto: `puedeSubirCarta` con esas guardas y campo `resueltoEnConvocatoria` (número de convocatoria donde se resolvió la versión, `null` si no hay carta).
  - Archivos afectados (CREAR): `src/modules/evaluations/domain/services/reunion-realizada.ts` (función pura `evaluarReunionRealizada`: cancelada, sin fecha, futura, realizada) y su `reunion-realizada.spec.ts`. Buscado antes: `ventana-resultado-pleno.ts` compara días de calendario, no instantes; no se reutiliza.
  - `ventana-resultado-pleno.ts` y su spec quedan como código muerto pendiente de limpieza (tarea aparte).
  - Modificados: `cartas-firmadas.service.ts` (cargarContexto con `NOW()`, guardas, bloqueo de versión, contexto), `cartas-firmadas.dto.ts` sin cambios, `cartas-firmadas.e2e-spec.ts` (la convocatoria del fixture recibe fecha pasada).
- **Resultados medidos (27/11/2026, rama fix/tsk-015-n27-bloqueo-resuelto-legacy)**:
  - Commits: N27-0 `ada0af4` + corrección de orden `c6a5f89`; N27-3 `7ee16ce`; N27-5 `ed89820`; N27-6 `1235d20` y e2e `0cb2f5f`; N27-7 `0bcb7a8` y e2e `ded52ce`.
  - `npx tsc --noEmit`: exit 0. `npx jest` (unitarias) tras N27-7: 77 suites, 877 pruebas, todas pasan. Tras c6a5f89: `reassign-evaluator.use-case.spec.ts` 19/19.
  - E2E completo (`--runInBand`): 38 suites, 29 pasan; 9 suites **NO EJECUTADAS** por entorno (`ABORT: falta E2E_TEST_ACCOUNTS_PASSWORD`: meetings-next, protocol-read-access, protocols-list, protocol-draft-submit, audit-secrets, protocol-thesis, protocol-created-audit, secretaria-pendientes, evaluator-profiles). Pruebas E2E del alcance: cartas-firmadas 25/25, resolutions-contexto 15/15, reassignment-history 8/8 (incluye RH-08), meetings-resultado-pleno y evaluations-contract en PASS.
  - Residuos `ZZ_TEST_` tras la corrida: 0 protocolos, 0 convocatorias, 0 usuarios. Convocatorias huérfanas: 57 (igual que la línea base).
  - Mutaciones (ruptura del código real, restaurada y verificada con sha256): M1 resumen visible al investigador → 3 pruebas fallan; M2 reemplazo recalcula en vez de usar el congelado → 2 pruebas fallan; N27-0 y N27-3 según su commit de código.
  - Pendiente: N27-8 (frontend, repo aparte). Limpieza: `ventana-resultado-pleno.ts` queda sin uso en producción (solo su spec); se retira en tarea aparte.
- **Tests afectados**: unitarias `registrar-resultado-pleno.use-case.spec.ts`, `ventana-resultado-pleno.spec.ts`, `cartas-firmadas.service.spec.ts`, `carta-firmada-rules.spec.ts`, `resolutions.service.spec.ts`, `meetings.controller.spec.ts:433-442`, `convocatoria-protocolo.orm-entity.spec.ts`. E2E: `meetings-resultado-pleno`, `cartas-firmadas`, `resolutions-contexto`, `resolutions-permisos`, `resolutions-legacy-v1-v3`, `resolutions-legacy-v2`. `storage-access` no verificado.

### Task TSK-015-N28 - [ ] PENDIENTE (fase 1; spec-003 v1.7.0; migración aditiva que aplica la usuaria en ceish_db) — falta N28-7 (frontend)
- **ID Único**: `TSK-015-N28` (subtareas N28-1 a N28-8; cada una puede ir en commit propio con su ID)
- **Requisito Relacionado**: `RF-14.2` a `RF-14.8` (spec-003 v1.7.0). Verificación previa en `RF-14.9`.
- **Criterio EARS**: `EARS RF-14.2` a `EARS RF-14.4` (v1.7.0): solicitudes solo en M1 y M2, snapshot por versión sin modificar la versión anterior.
- **Descripción**: solicitudes de documentos en la subsanación de versión mayor: M1 y M2 con listbox del catálogo; snapshot de requisitos por versión; lecturas y guardas por versión; herencia de evaluadores; plazo de la v2.0; frontend y e2e. Decisión de origen: la usuaria, 28/11/2026 (documento de referencia no encontrado en el repositorio).
- **Subtareas**:
  - **N28-1 — migración (aditiva; PR-1, rama `feat/tsk-015-n28-1-requisitos-por-version`)**: `public.protocolo_requisitos.version_id` (integer NULL, FK a `versiones_protocolo(id)`), backfill a la versión 1 y deduplicación por (protocolo, clave) según RF-14.10. Clave: `COALESCE(NULLIF(btrim(codigo_requisito), ''), nombre_requisito)`. Índice único `(protocolo_id, version_id, COALESCE(NULLIF(btrim(codigo_requisito), ''), nombre_requisito))`. Restricción única `(protocolo_id, numero_version)` en `versiones_protocolo` (con guarda de duplicados). Tabla de respaldo `public.protocolo_requisitos_respaldo_n28` (aditiva; retiro futuro). `iniciarRecepcion` escribe `version_id` (RF-14.11). La migración no contiene BEGIN/COMMIT (TypeORM ya es transaccional); `down()` restaura desde el respaldo y quita índice, FK y columna, y conserva la tabla de respaldo. La aplica la usuaria en `ceish_db` con `MIGRATION_CONFIRM_DB`.
    - Criterio: cifras antes y después (RF-14.10) registradas en el informe; 0 filas sin `version_id`; índice único y restricción única sin violaciones; los 4 pares `PRESENTADO` listados; pruebas (a) a (d) y mutaciones de PR-1 ejecutadas o marcadas NO EJECUTADO.
    - Nota (ronda 2, 28/11/2026): la prueba (a) con duplicados sintéticos `ZZ_TEST_` **no se hizo**; la migración se probó sobre datos reales con 129 grupos (16 con nombre distinto, 4 con estado distinto). Atomicidad de `iniciarRecepcion`: caso con usuario inexistente (FK `recepciones.creado_por`) en `test/reception-iniciar-recepcion.e2e-spec.ts`; la mutación sin transacción lo detecta.
    - Hallazgo (sin implementar): `resolutions-legacy-v2.e2e-spec.ts:320` asume ≥ 42 días naturales para 30 días hábiles; con inicio sábado el cálculo real (`BusinessDayCalculator`, sin feriados) da 41 y con inicio viernes 42. No se modificó el test.
    - Tarea aparte (sin implementar): (i) `IReceptionRepository.findByVersionId` (puerto e implementación) quedó sin uso en `src`; (ii) decidir si la conversión de 23505 a 409 en `iniciarRecepcion` se limita a las restricciones esperadas (`uq_recepciones_version` y `uq_versiones_protocolo_numero`), dejando cualquier otro 23505 como error.
  - **N28-2 — snapshot por versión al crear la v2.0**: reemplazar el paso 4 de `version-subsanacion.service.ts:70-83`, que hoy modifica la versión anterior en sitio, por una copia `INSERT … SELECT` de las filas no eliminadas de la versión anterior a la nueva (RF-14.4, snapshot v1.7.2). **N28-2 no escribe `solicitud_tipo` ni `observacion_origen_id`** (son de TSK-015-N28-4, PR-3): quedan NULL.
    - Estados de la copia (**[PENDIENTE-CONFIRMAR] Secretaría**): se conservan `APROBADO` y `NO_APLICA` (con sus observaciones y `numero_paginas`); el resto pasa a `NO_PRESENTADO` con `observaciones` NULL y `numero_paginas` 0 (la columna es `NOT NULL DEFAULT 0`, no admite NULL).
    - Criterio: tras crear la v2.0, las filas de la v1.0 no cambian (conteo, ids y estados iguales); la v2.0 tiene una fila por cada fila no eliminada de la v1.0, sin duplicados por clave; un protocolo sin filas en la versión anterior no falla y no copia nada (los 6 protocolos de prueba 152, 153, 154, 155, 162 y 164; sin SQL de reparación).
    - Ruta inactiva fuera de alcance (corregido en spec v1.7.7, D3): `calls.service.ts` `triggerCorrectionFlow` (`:494-586`) solo se dispara con un `dictamen_resultado` que ningún código escribe; si se activara, reiniciaría la v1 en sitio sin copiar filas. **No se toca**; retirarla o migrarla es tarea aparte. Sin test de caracterización.
    - Nota de entrega: N28-2 es PR-2 (mezclado en dev); N28-3 es PR-3. **No probar la v2 en el navegador hasta que N28-3 esté mezclado**: las pantallas leen el checklist sin filtrar por versión y mostrarían filas de ambas versiones.
    - Verificación: `iniciarRecepcion` no se llama para n>1 (`crearSiguiente` ya crea la recepción 9); se confirma con grep en la implementación.
  - **N28-3 — lecturas del checklist por versión vigente y subida (PR-3; v1.7.3)**: las lecturas de checklist (`getValidationDetail` `reception.service.ts:59`, `finalizarRevision` `:204`, `verificarRequisitos` `:625`, `emitirConstancia` `:820`, `findById`/`findByIdForReader`/`findAll` de `protocol.typeorm.repository.ts`, `GET checklist/:id` `protocol.controller.ts:125`, `protocol.mapper.ts:98` y `context.service.ts`) usan solo `versionActualId`. Los `find` por código llevan `versionId`. Subida (`uploadDocument` `:482`) y `updateRequirementStatus` (`:725`): 409 si el requisito no pertenece a la versión vigente. `findDocumentsByProtocolId` (`reception.typeorm.repository.ts:63`; llamadas en `reception.service.ts:96`, `:218`, `:802`) ya filtra por versión vigente: no cambia. Sin parámetro de versión en el controlador.
    - Criterio: con filas de v1 y v2 del mismo código, las lecturas usan la versión vigente; subir o actualizar un requisito de otra versión responde 409 en español; un protocolo con v2 sin filas no responde 500 y muestra checklist vacío; documentos de la v1 no aparecen en la vista de la v2.
    - Guardas RF-14.8 (`submit` y finalizar): **no** van aquí; pasan a N28-4 (requieren `solicitud_tipo`).
    - Fuera de alcance (solo registrar): certificado de `finalizarRevision` con `version: 1` fijo; posible relleno de `version_id` desde `requisito_id` para 84 documentos (tarea aparte con consulta); NOT NULL de `version_id` (tarea futura con consulta previa; antes corregir `test/resolutions-legacy-v1-v3.e2e-spec.ts:163-164`).
  - **N28-4 — solicitudes M2, columnas y guarda RF-14.8 (PR-4; v1.7.4; alcance aprobado por la usuaria)**: M1 queda fuera (N28-4b). Columnas en la fila del requisito por versión (migración `2000000000006`, aditiva, NULL, sin backfill, `down()` reversible): `solicitud_tipo` texto CHECK IN (`CORREGIR`, `AGREGAR`); `solicitud_origen` texto CHECK IN (`RECEPCION`, `CARTA`); `solicitado_por` integer FK a `catalogos.usuarios(id)` sin cascada; `solicitado_en` timestamptz. CHECK de coherencia: las cuatro NULL o todas informadas. **`observacion_origen_id` no se crea**: se difiere a N29. Entidad `protocol-requirement.entity.orm.ts` con `type` explícito en las cuatro.
    - M2 = campo opcional `solicitudes: [{ tipo: 'CORREGIR' | 'AGREGAR', requisitoId?, tipoDocumentoId? }]` en `POST …/cartas` (RF-17.2). Sin texto libre; sin duplicados en la lista. Se valida dentro de la transacción de `registrar`, después de calcular `resultado`: resultado distinto de `APROBADO_CON_CONDICION` con solicitudes → 409; `APROBADO_CON_CONDICION` sin solicitudes → 409 (regla «al menos una», **[PENDIENTE-CONFIRMAR con la Secretaría, provisional]**, en una sola constante). Cualquier error revierte carta y v2.0.
    - `crearSiguiente` aplica las solicitudes en la misma transacción, tras el snapshot (parámetro opcional; el llamador legacy `resolutions.service.ts:213` no lo pasa). CORREGIR: la fila de la v2.0 pasa a `NO_PRESENTADO`, `observaciones` NULL, `numero_paginas` 0 y las columnas de solicitud (origen `CARTA`, `solicitado_por` = usuario de la carta, `solicitado_en` = ahora). AGREGAR: fila nueva en la v2.0 con código = `codigo_anexo` o `REQ_<id>` (misma regla que `requirements.service.ts:107-116`) y nombre del catálogo, estado `NO_PRESENTADO`, con las columnas de solicitud.
    - Validaciones: CORREGIR sobre una fila que no es de la versión anterior del protocolo → 409; AGREGAR con clave ya presente en la v2.0 → 409 explícito; CORREGIR sin `requisitoId` o AGREGAR sin `tipoDocumentoId` → 400.
    - Listbox: `GET …/cartas/solicitudes-opciones` (mismo permiso que `POST …/cartas`). CORREGIR = filas de la versión vigente (id, código, nombre). AGREGAR = catálogo activo menos las claves ya presentes y menos `ANEXO_13` a `ANEXO_16`. Verificado con SELECT de solo lectura; se reporta qué se excluye.
    - Catch de `registrar` (`cartas-firmadas.service.ts:329-336`): el mensaje «La carta firmada ya fue registrada…» solo para la restricción única de la carta; cualquier otro `23505` se relanza.
    - Guardas RF-14.8: `submit` (`protocols.service.ts`, `submitActiveReception`) con `NOT EXISTS` dentro del mismo UPDATE (atómico) y comprobación previa solo para el mensaje; `finalizarRevision` (`reception.service.ts`, después de la comprobación de versión vigente). 409 «Hay requisitos solicitados por la Secretaría sin documento en la versión vigente: <nombres>.». Sin exigir documento validado.
    - Criterio: solicitudes con resultado distinto de `APROBADO_CON_CONDICION` → 409 sin carta ni v2.0; `APROBADO_CON_CONDICION` sin solicitudes → 409; error en la v2.0 revierte la carta; CORREGIR reabre la fila; AGREGAR duplicado → 409; `submit` y `finalizarRevision` bloqueados con solicitud sin documento y permitidos al subirlo; la v1.0 no cambia.
    - Hallazgo para N28-5 (corregido en N28-5, criterio (c)): `uploadDocument` permite re-subir un requisito APROBADO en la v2.0 (`reception.service.ts`, `isMultiversion` ~:538-544; el upload pone `PRESENTADO` ~:571-575).
  - **N28-4b — solicitudes M1 (después de N28-5)**: la Secretaría solicita documentos en la validación documental inicial de la versión (RF-14.2, M1). **Motivo de separarla de N28-4**: M1 ya tiene `finalizarRevision` y la vía de texto libre `verificarRequisitos` con `missingItemsList` (`verify-reception.dto.ts:8-10`), que se reemplaza por el listbox; mezclarla en PR-4 ampliaba el alcance sin decidir qué pasa con esa vía. Alcance: endpoint de solicitud en M1 con listbox y retirada del texto libre como solicitud; correo con la lista. **[PENDIENTE-CONFIRMAR: estado de recepción en el que se permite M1 y destino de `missingItemsList`]**.
    - Criterio: a definir al entrar en la tarea.
  - **N28-5 — requisitos heredados como fila espejo en la v2.0 (RF-14.7, spec v1.7.5; después de N28-4)**. Decisiones de la usuaria (29/11/2026): (1) RF-14.7 se materializa: la copia se crea en `crearSiguiente`, después de `aplicarSolicitudes`, en la misma transacción; (2) regla del espejo: 409 en subida, cambio de estado y validación en v>1; (3) `esReferencia` se deriva, sin columna nueva ni migración; (4) un APROBADO o NO_APLICA es inmutable solo en v>1 (409, mensaje propio); ajuste final 29/11/2026: en v1 se restaura el comportamiento anterior a N28-5, incluida la exención 19-21. Cierra el hallazgo de N28-4 en v>1; (5) el plazo de la v2.0 sale de esta tarea y pasa a tarea propia. `StorageKeyAccessPolicy` no cambia de regla: la descarga por la clave copiada sigue permitida para el protocolo. Fuera de esta tarea: plazo de la v2.0, vencimiento, archivo y N28-6.
    - Criterio: (a) `crearSiguiente` inserta, después de `aplicarSolicitudes` y en la misma transacción, una fila de `recepcion.documentos` por cada requisito de la v2.0 con `solicitud_tipo IS NULL` y estado APROBADO que tenga documento de la v1.0. El origen es el documento de `id` mayor entre los de la fila de la v1.0 con la misma clave (`COALESCE(NULLIF(btrim(codigo_requisito),''), nombre_requisito)`) y `version_id` NULL o el de la v1.0. Se copian `ruta`, `nombre_archivo`, `hash_checksum`, `tamaño_bytes`, `numero_hojas`, `es_confidencial`, `tipo_documento_id`, `validado_secretaria`, `subido_por` y `creado_en`, con `version_id` y `requisito_id` de la v2.0. Sin copia para CORREGIR, AGREGAR ni NO_APLICA. La v1.0 no recibe UPDATE ni DELETE. (b) Regla del espejo (v>1, sin solicitud, APROBADO o NO_APLICA): 409 en `uploadDocument` (por `requirementId` y por `requirementCode`), `updateRequirementStatus` y `validateDocument`. Las demás filas admiten subida; en v1 no cambia nada. (c) APROBADO y NO_APLICA inmutables SOLO en v>1 (ajuste final 29/11/2026; `esVersionSubsanacion`, versión vigente > 1): en v>1, una fila solicitada que ya quedó APROBADO o NO_APLICA responde 409 a `uploadDocument` con el mensaje «El requisito ya fue aprobado en esta versión del protocolo y no admite una nueva subida.»; en v1 se restaura el comportamiento anterior a N28-5: 400 con el mensaje previo, exención de los estados 19-21 (`isMultiversion`) y subida sobre APROBADO que degrada a PRESENTADO. Una fila NO_PRESENTADO, PRESENTADO o RECHAZADO sí admite subida. Con (c), la rama de `uploadDocument` que evita degradar un APROBADO se retira en el ajuste final: en v1 (estados 19-21) es alcanzable y debe degradar como antes de N28-5. (d) `getValidationDetail` marca `esReferencia: true` solo en espejos con documento enlazado por `requisito_id`. (e) La descarga por la clave copiada sigue permitida para el protocolo, sin cambio en `StorageKeyAccessPolicy`. (f) `uploadDocument` por `requirementCode`: si el código solo existe en otra versión responde 409 con el mensaje de versión; el espejo responde 409 como en (b).
    - Hallazgos (no corregidos en esta tarea):
      - **[PENDIENTE-DECIDIR] Vínculo `requisito_id` incompleto.** La usuaria midió en `ceish_db`: 262 requisitos APROBADO en la versión vigente, de los que 67 (26 %) no tienen ningún documento enlazado por `requisito_id`. `getValidationDetail` empareja también por nombre de archivo y por posición, lo que sugiere documentos guardados sin `requisito_id`. La copia busca solo por `requisito_id`: un APROBADO de la v1.0 sin documento enlazado queda como espejo vacío, que no admite subida (regla del espejo) y que RF-14.8 no bloquea. Pendiente: distribución por protocolo (la trae la usuaria) y decisión sobre backfill o emparejamiento. Sin cambio de comportamiento en este PR.
      - Cruce posicional de `getValidationDetail` (`reception.service.ts`, emparejamiento por posición): puede asignar a una fila heredada un documento ajeno. `esReferencia` no lo usa.
      - **Exención de estados 19-21 en la v1: sigue vigente; revisar si es necesaria.** Verificado en solo lectura en `calls.service.ts` (no modificado): `triggerCorrectionFlow` (:494-571) reinicia la v1 en sitio. :511-516 pone la versión activa en `REQUIERE_SUBSANACION_VERSION` (19); :525-529 crea la v2 en `EN_CONTROL_DOCUMENTAL` (21); :538-541 pone el protocolo en 21; :551-571 pone `NO_PRESENTADO` (:567) a todas las filas `where: { protocolId }` cuyo estado no es APROBADO ni NO_APLICA (:560-561). Estado resultante de las filas de la v1: APROBADO y NO_APLICA intactos; el resto, NO_PRESENTADO. Solo se dispara con dictamen `APROBADO_CON_CONDICIONES` o `25` (:479-486). No se eliminó la exención.
      - No hay job de vencimiento (único `@Cron`: `unscheduled-protocols-alert.service.ts:36`).
      - Las líneas citadas en la spec para el plazo y la v2.0 están desactualizadas (plazo documental en `reception.service.ts:364-365` y `:746`; `version-subsanacion.service.ts:37-123`).
    - Plazo de la v2.0: tarea propia, ID [PENDIENTE-CONFIRMAR]; ver `protocol-deadline.service.ts:20-32`.
    - **Resultados TSK-015-N28-5 (medidos el 29/11/2026, rama `feat/tsk-015-n28-5-requisitos-heredados-v2`)**: `npx tsc --noEmit`: 2 errores, ambos en `test/reception-checklist-version.e2e-spec.ts:328` (`'a'` y `'b'` possibly undefined), idénticos en `dev` (la línea no cambió en esta tarea). `npm test`: 82 suites, 960 pruebas, 0 fallos. ESLint sobre los archivos tocados: 0 mensajes en `reception.service.ts`, `reception.service.spec.ts`, `version-subsanacion.service.ts` y los dos e2e; `version-subsanacion.service.spec.ts` tiene 5 `prettier/prettier`, los mismos 5 que en `dev` (líneas 223, 252, 296, 307, 308 en `dev`; 228, 257, 301, 312, 313 en la rama). E2E dirigidos (medidos por la usuaria el 30/11/2026): `resolutions-requisitos-heredados-v2` 13/13; `reception-checklist-version` 13/13; `resolutions-requisitos-snapshot-v2` 4/4; `cartas-firmadas-solicitudes` 13/13. Suite e2e completa sin `meeting-pdf-real` (excluida por los tiempos de generación del PDF, hallazgo ya registrado): 42 suites, 627 pruebas, todas pasan. Unitarias (30/11/2026): 82 suites, 961 pruebas, 0 fallos. Mutaciones: R1–R5 y V2–V4, en el bloque de ajuste final.
    - **Ajuste final TSK-015-N28-5 (29/11/2026; commits `ed9ae56` docs, `19cdc66` feat, `b2b14de` test y el de resultados)**. Medido: `npx tsc --noEmit`: 2 errores, los mismos que en `dev` (`test/reception-checklist-version.e2e-spec.ts:328`). `npx jest src/modules/reception/application/services/reception.service.spec.ts`: 32 pruebas, 0 fallos. `npm test`: 82 suites, 961 pruebas, 0 fallos. ESLint sin `--fix` sobre `reception.service.ts`, `reception.service.spec.ts` y `resolutions-requisitos-heredados-v2.e2e-spec.ts`: 0 mensajes (exit 0). Prueba de límite nueva: `N28-5 no cambia la v1: con protocolo en estado 20, subir sobre un APROBADO no lanza y pasa a PRESENTADO` (documenta que N28-5 no cambió la v1; no valida que sea deseable). E2E `resolutions-requisitos-heredados-v2` (aserción del mensaje de v>1 en «una fila solicitada que llega a APROBADO»): 13/13 (medido por la usuaria el 30/11/2026).
    - Mutaciones medidas por la usuaria el 30/11/2026: 8, todas detectadas. R1–R5 sobre `reception.service.ts`; V2–V4 sobre `version-subsanacion.service.ts`. Esta tabla reemplaza la anterior de M1–M5 para que no queden dos numeraciones.
      | Mutación | Unitaria | E2E |
      |---|---|---|
      | R1 sin guarda de espejo en subida | 2 fallan, 30 pasan | 2 fallan, 11 pasan |
      | R2 sin guarda de espejo en cambio de estado | 1 falla, 31 pasan | 2 fallan, 11 pasan |
      | R3 sin guarda de espejo en validación | 1 falla, 31 pasan | 1 falla, 12 pasan |
      | R4 sin exención 19-21 en la v1 | 1 falla, 31 pasan | 13 pasan (detecta solo la unitaria; el test de límite es unitario) |
      | R5 sin guarda de APROBADO en v>1 | 1 falla, 31 pasan | 1 falla, 12 pasan |
      | V2 sin INSERT del espejo | 7 fallan, 11 pasan | 5 fallan, 8 pasan |
      | V3 no copia `validado_secretaria` | 1 falla, 17 pasan | 1 falla, 12 pasan |
      | V4 copia antes de `aplicarSolicitudes` | 1 falla, 17 pasan | 1 falla, 12 pasan |
    - Integridad: `git hash-object` de `reception.service.ts` = `git rev-parse HEAD:…` = `e39b1069e929247e8077f14a1a18e5c36a9ceb56`; `git diff HEAD` vacío tras las mutaciones. El sha256 de referencia anterior del archivo no coincidía con el real por una causa ajena al repo; no se usa.
    - Requisito de entorno: las pruebas E2E que usan cuentas reales requieren `E2E_TEST_ACCOUNTS_PASSWORD` cargada; sin ella abortan con `ABORT` y no cuentan como pasadas.
  - **N28-6 — heredar evaluadores (spec v1.7.7; decisiones D1 a D10 de la usuaria, 30/11/2026)**. Commits separados: spec, N28-6a, N28-6b.
    - **N28-6a — copia y guardas (RF-14.5, RF-14.13)**: adaptar `InheritEvaluatorsUseCase` para recibir el `EntityManager` de `crearSiguiente` y copiar al final, en la misma transacción: origen 6 y 7 sin repetidos, elegibles según `findEvaluatorCandidates`, destino estado 5, fechas NULL, `es_asignado_anexo_10 = false`, perfil y modalidad del origen; sin «exactamente 4», sin `versionId 1` ni `evaluatorId || 1`; sin eventos ni correos al evaluador. Aviso de omitidos a la Secretaría tras el commit en los dos llamadores. Origen sin `perfil_id`: no se omite; la elegibilidad se evalúa solo por el usuario (activo, no eliminado, rol `EVALUADOR` vigente) y se copia con `perfil_id` NULL (en `ceish_db`, 11 de 110 asignaciones en estados 6 y 7, 30/11/2026; dato de prueba; no fundamenta ninguna regla, 01/12/2026); con `perfil_id` informado se exige además el perfil activo. Guardas: (1) `my-pending` sin estado 5; (2) `submit` solo estado 6 y `submit-risk` estados 6 y 7; en ambas se rechazan 5, 8, 26 y 27 (409 en los rechazos nuevos; se conservan las respuestas existentes); (3) `reassign` solo estado 6; (4) alerta de no agendados: recepción 10 solo en la condición 2 (la condición 1 no cambia); (5) `createCall` actualiza `fecha_limite` solo en estado 6 (excepción autorizada por la usuaria el 30/11/2026).
    - **N28-6b — activación (RF-14.12)**: gancho único en `finalizarRevision` y `verificarRequisitos` (versión mayor que 1, recepción 10); una transacción; re-verificación de elegibilidad (no elegibles a 8); `UPDATE … WHERE estado_id = 5 RETURNING` con estado 6, `fecha_asignacion` y plazo desde `NOW()` de la base; `evaluator.assigned` y avisos tras el commit; idempotente. `computeReviewDeadline` extraído y usado por la v1 con el mismo resultado (se prueba). El payload del aviso de asignación es el de `assign-evaluators.use-case.ts:198-251`. **Spec v1.7.15**: la condición de activación cambia (grupo completo); lo implementa N28-6c-2.
    - **N28-6c — reponer un evaluador omitido (RF-14.15, spec v1.7.12; especificada, NO implementada)**: la Presidenta asigna y registra (decisión de la usuaria, 30/11/2026). Hoy `POST …/assign` responde `ALREADY_ASSIGNED` si hay heredadas en 5 o 6 (`evaluation.typeorm.repository.ts:691-697`). `finalizeIfComplete` exige 4 (`submit-evaluation.use-case.ts:46`): pasa a N28-6h. Matiz verificado leyendo el código: el envío del último dictamen pasa a 14 sin contar (`evaluations.service.ts:767-784`). **Bloquea N28-8**, no N28-6. Se parte en tres subtareas, en el orden 6c-1 → 6c-2 → 6c-3, una por cambio; ninguna empieza sin sus autorizaciones. No se toca `calls.service.ts` ni se agrega lógica a la ruta `assign-peer-evaluators`. **Spec v1.7.13 (decisiones de la usuaria, 01/12/2026)**: P5, P6, P8, P9 y P10 decididos. **Spec v1.7.14 (01/12/2026)**: P6 es de 24 horas (se cierra la discrepancia), el conflicto institucional no excluye y el aviso del piso va solo a la Presidenta; el reemplazo posterior a la activación guarda las 24 horas también en `fecha_limite_revision`, el anterior recibe el plazo de las heredadas (sin columna nueva) y el aviso cuenta las filas en 5 tras la copia y en 6 y 7 tras la activación (RF-14.15). **Spec v1.7.15 (01/12/2026)**: la versión se activa solo con el grupo completo; la reposición es anterior a la activación y las 24 horas ya no le aplican (sustituye lo anterior de v1.7.14 sobre el plazo). 6c-1 hecha; 6c-2 reúne la condición de activación y la reposición; 6c-3, el piso, el 409 y las listas; N28-6i queda registrada. **Ajuste del 01/12/2026**: completo es el mayor entre la meta y 2; la etapa incluye «0 de meta»; se retira el bloqueo en `createMeeting` (propuesta C); las 24 horas rigen la reasignación en cualquier versión; G pendiente (cerrada después). **Cierre de decisiones (01/12/2026)**: endpoints autorizados; salida «continuar con 2 o más»; decididas A, B, D, F y H; el retiro con evaluación iniciada queda excluido; sin aviso del piso tras la activación (RF-14.15). **Ajuste final (01/12/2026)**: la salida solo con la recepción en 10, sin marca guardada y con Sociedad civil; la fila sin perfil cuenta y ocupa cupo, no como Sociedad civil; decididos el 409 al reponer una versión activada, el archivado de no elegibles, la repetición del aviso, el hueco de `createCall` y el correo sin perfil. **Ajuste de composición (01/12/2026)**: completo exige además Sociedad civil y alguien que no lo sea; cupo extra solo para Sociedad civil; etapa «falta Sociedad civil»; G cerrado por regla, no por datos; auditoría en el Paso 0 de 6c-2; N28-6i con prioridad alta. **Último ajuste (01/12/2026)**: cupo extra simétrico; el aviso y la etapa muestran qué falta (`missingComposition`); se mantiene la regla del último cupo; pendientes solo (9) y el texto del 409, ambos de 6c-3.
    - **N28-6c-1 — registro de omitidos [x] HECHA el 01/12/2026 (migración y escrituras en la copia y la activación)**:
      - **Alcance**: tabla `evaluacion.herencia_evaluadores` (columnas en RF-14.15), escrita en la transacción de `crearSiguiente` (una fila por evaluador de origen; omitidos con motivo y momento `COPIA`) y en la de la activación (motivo y momento `ACTIVACION`). Antes de 6c-1 el omitido no se guardaba; hoy se registra en `inherit-evaluators.use-case.ts:99-135` y `activate-inherited-evaluators.use-case.ts:115-137` (`97fc45a`). La meta y el conteo actual **no** dependen de la tabla (se derivan de la v1 y de las asignaciones). El aviso del piso (v1.7.14) no necesita un dato persistido. **Esquema (v1.7.14, decidido)**: la reposición anterior a la activación recibe el plazo de las heredadas (RF-14.15): no se agrega ninguna columna por ese motivo.
      - **Archivos afectados** (nombres nuevos propuestos): `src/migrations/2000000000007-HerenciaEvaluadores.ts` — CREAR; `src/modules/evaluations/infrastructure/database/entities/evaluator-inheritance.orm-entity.ts` — CREAR; `inherit-evaluators.use-case.ts` y su spec, `activate-inherited-evaluators.use-case.ts` y su spec, `evaluations.module.ts`, `inherited-evaluators-activation.module.ts` y `test/resolutions-herencia-evaluadores-v2.e2e-spec.ts` — MODIFICAR.
      - **Pruebas** (plan; resultados abajo): una fila por evaluador de origen (6 y 7); omitido en la copia con motivo y `COPIA`; elegible sin motivo; rollback sin filas; la activación marca `ACTIVACION` en su transacción; una segunda activación no cambia nada; `up` y `down` en `ceish_test_db`; datos `ZZ_TEST_N28_6C_`, 0 residuos. Mutaciones: sin escritura en la copia; escritura fuera del manager; sin escritura en la activación.
      - **Autorizaciones**: P8 (opción A) y la **migración** (esquema): **AUTORIZADAS** por la usuaria el 01/12/2026; la aplica la usuaria en `ceish_db` con `MIGRATION_CONFIRM_DB`. Las v2 ya creadas quedan sin historial de omitidos (sin relleno).
      - **Resultados (01/12/2026, rama `feat/tsk-015-n28-6c-1-registro-omitidos`; en `dev` con el PR #115, `97fc45a`)**: implementado en `53f0110` (migración, entidad y registro en el módulo hoja), `4c21bbe` (copia y activación) y `e941e02` (pruebas).
        - **Cierre (01/12/2026; resultados entregados por la usuaria, no ejecutados en esta tarea de documentación)**: migración `2000000000007` aplicada y probada (`run`, `revert` y `run`) en `ceish_test_db`, y aplicada en `ceish_db` con respaldo previo; E2E completa: 43 suites, 669/669; unitarias: 85 suites, 1052/1052; `npx tsc --noEmit` con los 2 errores previos.
        - **Hecho**: la copia guarda una fila por evaluador de origen con el mismo `EntityManager`, también si no copia a nadie; sin orígenes no escribe. La activación hace un solo `UPDATE` (nunca `INSERT`) de `(version_id, evaluador_id)` con motivo y `ACTIVACION`, solo si `motivo_omision IS NULL` y solo si archivó a alguien. Sin columnas nuevas por la reposición. `evaluations.module.ts` no se modificó: basta el registro de la entidad en `inherited-evaluators-activation.module.ts`.
        - **E2E de herencia**: prefijo `ZZ_TEST_N28_6C_`, dominio `@e2e-n28-6c.test` y convocatoria `ZZN286C`. La suite aborta si quedan datos con el prefijo anterior (sin ejecutar al implementar; ver Cierre). Pruebas añadidas (sin ejecutar al implementar; ver Cierre): registro tras la ruta legacy y tras la carta; en el ciclo por `finalize` y por `verify`, sin cambios si la activación falla y marca `ACTIVACION` solo del archivado; segunda activación y v1 sin cambios en el registro; rollback sin filas; omitido en la copia y archivado al activar que conserva `COPIA`; residuos del registro por ids de versión capturados antes de limpiar.
        - **Verificación medida**, dos pasadas con el mismo resultado: unitarias de la regresión (herencia, activación, versión, cartas, recepción, asignación, reasignación, urgencia, riesgo, reuniones y convocatorias) 32 suites, 453/453; unitarias completas 85 suites, 1052/1052 (antes del cambio, 1041/1041); `npx tsc --noEmit` solo los 2 errores que ya tenía `test/reception-checklist-version.e2e-spec.ts:328`. ESLint sin errores y Prettier (`--end-of-line auto`) conforme en los archivos cambiados.
        - **Mutaciones** (sobre las 48 pruebas de los dos casos de uso; revertidas, `git diff --stat` vacío):

          | Mutación | Pruebas | Una de las que fallan |
          |---|---|---|
          | Sin escritura en la copia | 14 fallan, 34 pasan | «guarda una fila por evaluador de origen; el heredado queda sin motivo ni momento» |
          | Escritura fuera del manager | 15 fallan, 33 pasan | «el registro se escribe con el EntityManager de la transacción» |
          | Sin escritura en la activación | 3 fallan, 45 pasan | «al archivar marca motivo y momento ACTIVACION con un solo UPDATE de la versión» |
          | Registrar solo los omitidos | 5 fallan, 43 pasan | «guarda una fila por evaluador de origen; el heredado queda sin motivo ni momento» |
          | Sin el filtro `IS NULL` | 1 falla, 47 pasan | «no pisa un motivo ya registrado: solo actualiza filas sin motivo» |

          La del filtro `IS NULL` la detecta en unitarias solo una comprobación del texto SQL; su efecto en la base lo cubre la E2E nueva (sin ejecutar al implementar; ver Cierre).
        - **Sin ejecutar al implementar**: la migración, el SQL del registro contra PostgreSQL y toda E2E; ver Cierre. La guarda de `down()` con filas no consta en los resultados del cierre: NO EJECUTADO.
        - **Despliegue**: la migración se aplica en `ceish_db` **antes** de ejecutar este código; sin la tabla fallan la creación de una versión con evaluadores de origen y la activación que archive a alguien.
    - **N28-6c-2 — activación con el grupo completo, reposición y `GET` de estado [x] HECHA el 01/12/2026 (depende de 6c-1; spec v1.7.15)**:
      - **Un solo PR, con la condición de activación y la reposición juntas**: separarlas dejaría una v2 sin salida. Con la condición sola, una v2 con un omitido quedaría en espera y ninguna ruta añade una persona: `assign` exige al menos 2 y responde 409 si hay filas en 5 (`evaluator-dtos.ts:55-61`; `evaluation.typeorm.repository.ts:691-697`) y `reassign` solo sustituye una fila en 6 (`reassign-evaluator.use-case.ts:142-146`). Con la reposición sola, la recepción seguiría activando el grupo incompleto (`activate-inherited-evaluators.use-case.ts:155-172`) y, como se repone solo antes de activar, esa versión tampoco podría completarse.
      - **Alcance**: RF-14.12 v1.7.15 (condición, archivado de no elegibles, ningún correo ni plazo si falta, aviso «falta completar evaluadores (n de m)», con m = el mayor entre la meta y 2, y con lo que falte de la composición, a la Presidenta solo cuando la recepción pasa a 10 desde otro estado, aviso de omitidos a la Secretaría) y RF-14.15 (`POST` y `GET /evaluations/protocols/:protocolId/replenishment`): solo `PRESIDENTE` registra y el `GET` lo leen `PRESIDENTE` y `SECRETARIA`; salida «continuar con 2 o más» (forma `declareComplete` del `POST`, con motivo auditado; solo con la recepción en 10, al menos 2 elegibles, uno de Sociedad civil, uno que no lo sea y menos de lo requerido; si no, 409; sin marca guardada); las filas sin perfil cuentan y ocupan cupo, no como Sociedad civil; texto decidido del correo de omitidos; solo antes de activar; la fila nace en 5, sin fechas, con Anexo 10 en false y `tipo_revision` intacto; si completa el grupo con la recepción en 10, activa a todos en la misma transacción y emite `evaluator.assigned` después del commit; 409 si está agendada; meta derivada de la v1 y grupo completo con el mayor entre la meta y 2, una persona de Sociedad civil y otra que no; tope, con un cupo extra para el tipo que falte (Sociedad civil o no); composición en el último cupo y en la activación; exclusiones de P5; bloqueo del protocolo y de la recepción; `GET` derivado con etapa (qué falta, `missingComposition`), meta, piso, conteo por estado, omitidos, candidatos y asignaciones vigentes. **No incluye** plazo de 24 horas, escritura de `fecha_limite_revision` en la reposición ni cambios en la reasignación, el correo de asignación o `createMeeting`. Se reutilizan la activación existente, `emitEvaluatorAssigned`, `findEvaluatorCandidates` (`evaluation.typeorm.repository.ts:574`), `findEvaluatorsWithWorkload` (`:263`), `omissionReason` (`inherit-evaluators.use-case.ts:209-222`), `ConflictOfInterestService.checkConflict` y `EvaluatorItemDto`.
      - **Paso 0 de código, verificación obligatoria**: si el registro de `@Audit` de la declaración puede esperarse dentro de la transacción. Por lectura (NO EJECUTADO), no tal como está (`audit.interceptor.ts:45-64`; `audit.service.ts:23-26`). Informar las opciones y esperar decisión antes de implementar.
      - **Impacto sobre N28-6b** (código en `97fc45a`; leído, NO EJECUTADO; rutas de `src/modules/evaluations/`, salvo `reception`):

        | Archivo y línea | Hoy | Cambio |
        |---|---|---|
        | `activate-inherited-evaluators.use-case.ts:88-96` | Bloquea las filas en 5; sin filas devuelve un aviso vacío | Distinguir la versión ya activada, con filas en 6, 7, 26 o 27 (nada), de la versión sin activar y sin filas en 5 («0 de m») |
        | `activate-inherited-evaluators.use-case.ts:98-137` | Re-verifica elegibilidad, archiva a 8 y registra `ACTIVACION` | Se conserva, también cuando no se activa (decidido, punto 4) |
        | Entre `:137` y `:139` | No existe | Calcular la meta y comparar las filas elegibles en 5, con o sin perfil, con el mayor entre la meta y 2, y exigir Sociedad civil y alguien que no lo sea; en la declaración, recepción 10, 2 elegibles con esa composición y menos de lo requerido |
        | `activate-inherited-evaluators.use-case.ts:139-172` | `NOW()`, plazo, convocatoria y `UPDATE` a 6 de toda fila en 5 | Solo con el grupo completo |
        | `activate-inherited-evaluators.use-case.ts:174-196`, `:208-225` | Un evento por activada y aviso a la Secretaría | Eventos solo al activar; si falta y la recepción pasa a 10 desde otro estado, aviso a la Presidenta; el de la Secretaría se conserva |
        | `activate-inherited-evaluators.use-case.ts:57-62`, `:73-76` | Comentarios de la regla anterior | Actualizar |
        | `inherited-evaluators-activation.module.ts:108-127` | Fábrica de la activación | Dependencias nuevas (meta y aviso) **[DECIDIDO 01/12/2026]** |
        | `inherit-evaluators.use-case.ts:188` | Correo: «la Presidencia designa y la Secretaría registra» | «la Presidencia lo designa y lo registra» **[DECIDIDO 01/12/2026]** |
        | `reception.service.ts:105-127`, `:384`, `:841` | Recepción y activación en una transacción | La recepción queda en 10 aunque no se active. Cambia: leer el estado previo antes de sobrescribirlo (`:375`, `:829`) y entregarlo a la activación |
        | `reception/domain/ports/inherited-evaluators-activation.port.ts` | `activate(transaction, params)` (`:15-22`) | `params` (`:17-21`) recibe si la recepción pasó a 10 desde otro estado; la forma se confirma en el Paso 0 |
        | `mailer-notification.adapter.ts:64-84` | Oficio con días laborables | Sin cambio |

      - **Pruebas unitarias existentes que cambian** (`activate-inherited-evaluators.use-case.spec.ts`; por lectura, NO EJECUTADO):

        | Prueba (línea) | Cambio |
        |---|---|
        | Doble `crear` (`:50-141`) | Responder la meta y la comprobación de activada; doble del aviso a la Presidenta; hoy el candidato solo tiene el perfil Jurídico (`:45`): hace falta uno de Sociedad civil |
        | «sin filas en 5 no actualiza…» (`:152`) | Cambia: distingue la versión activada de «0 de m» |
        | «bloquea las filas en estado 5…» (`:164`) | Se ajusta solo si se consulta algo antes del bloqueo |
        | `:175`, `:188` | Cambian: usan una sola fila y ya no activarían; el caso debe tener al menos 2, una de Sociedad civil y otra que no, y las aserciones de fechas y parámetros se mantienen |
        | `:213`, `:279` | Mismas aserciones (2 filas), con una meta que no supere 2 y filas que cumplan la composición |
        | «no emite nada antes de send» (`:202`) | Se mantiene; el caso queda incompleto y se añade el aviso a la Presidenta |
        | `it.each` de no elegibles, 3 casos (`:240-266`) | Cambian: sin activación ni eventos; se mantienen el archivado y el aviso a la Secretaría; se añade el de la Presidenta |
        | «una asignación sin perfil_id se activa…» (`:268`) | Cambia: una sola fila no completa el grupo; el caso lleva una de Sociedad civil y una sin perfil, y se activan las 2 |
        | Registro de la herencia (`:292-366`) y módulo hoja (`:368`) | Se mantienen, salvo el doble |

        `inherit-evaluators.use-case.spec.ts:571` («Consulte a la Presidencia el reemplazo») no cambia con el texto decidido. `reception.service.spec.ts:767-833` usa un doble de la activación: cambia por el dato nuevo del puerto.
      - **E2E de herencia que cambian** (`test/resolutions-herencia-evaluadores-v2.e2e-spec.ts`; por lectura, NO EJECUTADO):

        | Bloque o prueba (línea) | Cambio |
        |---|---|
        | Ciclo por `finalize` y por `verify` (`:867-1174`): meta 4 y un no elegible | La primera recepción completa ya no activa (3 de 4; EVD, sin perfil, sí cuenta). El fixture toma los dos primeros perfiles activos (`:493-496`): los casos que esperan activar deben sembrar Sociedad civil |
        | Preparación del fallo (`:993-1005`) | El parámetro del plazo no se lee si el grupo está incompleto: mover el punto de fallo o provocarlo al completar con la reposición |
        | `:1047`, `:1054` (fallo de la activación) | Cambian con lo anterior |
        | `:1087` (pasan a 6), `:1106` (un correo cada uno), `:1149` (`my-assignments`) | Cambian: siguen en 5, sin fechas, correos ni visibilidad; esas aserciones pasan a después de la reposición |
        | `:1123` (archivado y aviso) | Se mantienen el 8 y el aviso a la Secretaría; cambia `:1134-1141`: no hay correos de asignación y hay aviso a la Presidenta |
        | `:1159` (repetir la recepción; `:1170`) | Se mantiene sin correos: con la recepción ya en 10 no se repite el aviso a la Presidenta |
        | `:1042`, `:1063`, `:1077`, `:1144` | Se mantienen |
        | Registro de un omitido archivado al activar (`:1217-1267`) | Meta 2 y 1 elegible: se espera `[[EVA, 5], [EVC, 8]]` en vez de `[[EVA, 6], [EVC, 8]]` |
        | Legacy (`:545-801`), carta (`:803-850`), v1 (`:1176-1215`) y rollback (`:1269-1330`) | Sin cambio (`:623` se mantiene con el texto decidido) |

        `test/cartas-firmadas-solicitudes.e2e-spec.ts` llama a `finalize` sobre una v2 (`:556`, `:595`); por lectura de esos casos, ninguna aserción depende de la activación (NO EJECUTADO).
      - **Archivos afectados** (los de CREAR, **AUTORIZADOS el 01/12/2026**; la lista se confirma en el Paso 0; rutas de `src/modules/evaluations/` salvo `test/`):
        - CREAR: `application/use-cases/replenish-evaluator.use-case.ts` y `get-evaluator-replenishment.use-case.ts` con sus `.spec.ts`; `domain/services/replenishment-rules.ts` y su spec; `test/evaluations-replenishment.e2e-spec.ts`.
        - MODIFICAR: `activate-inherited-evaluators.use-case.ts` y su spec; `inherit-evaluators.use-case.ts` y su spec; `inherited-evaluators-activation.module.ts`; `reception/domain/ports/inherited-evaluators-activation.port.ts`; `evaluator-dtos.ts`; `evaluations.controller.ts`; `evaluations.module.ts`; `evaluation.repository.port.ts`; `evaluation.typeorm.repository.ts` y su spec; `assign-evaluators.use-case.ts` y su spec; `quota-evaluator-validator.service.ts` y su spec; `test/resolutions-herencia-evaluadores-v2.e2e-spec.ts`. `reception.service.ts` y su spec.
      - **Pruebas** (NO EJECUTADO): 403 para `SECRETARIA` en el `POST`; `GET` 200 para `PRESIDENTE` y `SECRETARIA` y 403 para otro rol; declaración: 400 sin motivo o mezclando formas; 409 con la recepción en 9, 11 o sin completar, con menos de 2 elegibles, sin Sociedad civil (una fila sin perfil no vale) o sin nadie que no lo sea, con lo requerido ya alcanzado y en versión 1, agendada o activada, sin escribir nada; con 2 o más, la composición y la recepción en 10 activa en la misma transacción; no se activa un grupo con el número completo sin Sociedad civil ni uno solo de Sociedad civil; meta 2 con un Metodológico y uno sin perfil muestra «2 de 2 · falta Sociedad civil»; `missingComposition` (`SOCIEDAD_CIVIL`, `NO_SOCIEDAD_CIVIL`, `null`; sin filas, `SOCIEDAD_CIVIL`) en cualquier estado de la recepción y `null` al activar; la etapa y el aviso muestran qué falta; cupo extra, para cada uno de los dos tipos: con el tope alcanzado se acepta solo el tipo que falta y activa con la recepción en 10; 409 con el otro tipo, con una fila de ese tipo presente (la sin perfil cuenta como no Sociedad civil), en versión 1, activada o agendada y para la persona excluida; dos peticiones simultáneas dejan entrar una; archivada la fila extra, el cupo vuelve; la regla del último cupo sigue rigiendo; una v3 copiada de una v2 que usó el cupo nace con tope + 1 filas y se activa si cumple; motivo en la auditoría; una fila sin perfil cuenta, ocupa cupo, cumple como persona que no es Sociedad civil y su correo omite el perfil; el aviso a la Presidenta sale solo cuando la recepción pasa a 10 desde otro estado, no al guardarla otra vez ni tras reponer; correo de omitidos con el texto decidido; sin aviso del piso al activar; 409 en versión 1, agendada, activada, tope y cada exclusión; 26 y 8 admitidos si son elegibles; 400 no elegible; nace en 5 sin fechas ni evento; la recepción en 10 con el grupo incompleto no activa, no avisa a evaluadores, no escribe plazos y avisa a la Presidenta y, si archiva, a la Secretaría; con meta 0 o 1 se exigen 2 y se muestra «de 2»; con todos omitidos la etapa es «0 de m»; una versión activada no muestra etapa; la reposición que completa con la recepción en 10 activa a todos en la misma transacción, con el mismo plazo (reloj fijo, cruce de medianoche de Guayaquil) y un correo cada uno; con la recepción en 9 u 11 no activa y la activa la recepción posterior; fallo al activar desde la reposición, sin fila nueva; el conflicto institucional no excluye; Anexo 10 en false; `tipo_revision`, riesgo y estado intactos; composición en el último cupo; dos reposiciones simultáneas sobre el último cupo (solo una entra); reposición simultánea con la recepción completa (el grupo completo no queda sin activar); etapa y campos del `GET`; la reasignación no cambia (24 horas en cualquier versión). E2E con datos `ZZ_TEST_N28_6C_`, 0 residuos; regresión de N28-6, 6c-1 y de la asignación y las convocatorias de la v1.
      - **Mutaciones**: activar con el grupo incompleto (código anterior); completo igual a la meta, sin el mínimo de 2; etapa que exige filas en 5; no contar o no dar cupo a la fila sin perfil; contarla como Sociedad civil; activar sin Sociedad civil o sin nadie que no lo sea; no contar la fila sin perfil como persona que no lo es; sin cupo extra para alguno de los dos tipos; cupo extra del tipo que no falta, con ese tipo presente, en versión activada, agendada o 1, o repetido; cupo que no vuelve al archivar la fila extra; cupo extra que se salta P5; sin la regla del último cupo; etapa o aviso que no dicen qué falta; `missingComposition` con el valor cambiado; exigir un máximo de tope filas para activar; mostrar la meta en lugar de m; declaración aceptada con 1, sin motivo, de la `SECRETARIA`, con la recepción distinta de 10, sin Sociedad civil o con lo requerido ya alcanzado; declaración que no activa; aviso repetido al guardar una recepción ya en 10 o tras reponer; `GET` cerrado a la `SECRETARIA`; escribir plazos o avisar a un evaluador sin activar; no archivar al no elegible; sin aviso a la Presidenta; reposición que no activa al completar; activar fuera de la transacción; reposición sobre una versión activada; sin guarda de agendada; sin tope; sin cada exclusión; nacer en 6; Anexo 10 en true; escribir `tipo_revision`; sin bloqueo del protocolo y sin el de la recepción; sin composición; excluir por conflicto institucional.
      - **Autorizaciones**: P5, P8, el conflicto institucional, el diseño, el cierre, el ajuste final y el ajuste de composición de v1.7.15, y **los dos endpoints nuevos y los archivos a CREAR: AUTORIZADOS** (01/12/2026). C-1 y C-2 decididos y G cerrado: ningún punto pendiente de RF-14.15 afecta a 6c-2; (9) y el texto del 409 son de 6c-3. La verificación de `@Audit` del Paso 0 de código es obligatoria.
      - **Notas del Paso 0 de código (01/12/2026, spec v1.7.16; leído en `959c23e`, NO EJECUTADO)**:
        - **Auditoría (decidido, opción B)**: `@Audit` no puede esperarse dentro de la transacción. Se conserva `@Audit` en el `POST` y la declaración inserta, dentro de su transacción, una fila `EVALUATOR_GROUP_DECLARED` con `registro_id` = protocolo y el motivo.
        - **Campo `required` (autorizado, aditivo)**: `goal` = meta de la v1; `required` = el mayor entre la meta y 2, en el `POST` y en el `GET`.
        - **Hallazgo 33 (RF-14.14)**: con `:protocolId` en la ruta, el interceptor deja `registro_id` NULL (`audit.interceptor.ts:30`, `:37-43`, `:57-58`).
        - **Hallazgo 34**: el perfil de evaluador no tiene columna `codigo`; Sociedad civil se reconoce con `toEvaluatorProfile` y un perfil no reconocido cuenta como no Sociedad civil. La columna `codigo` es una tarea aparte.
        - **Hallazgo 35**: las filas sin `perfil_id` son dato heredado que la copia propaga; las rutas de asignación no las crean.
      - **Decisiones sobre la implementación (01/12/2026, spec v1.7.17)**:
        - Con G igual o mayor que el tope se admite el cupo extra; una versión nacida con tope más 1 y sin un tipo puede quedar con tope más 2.
        - Solo las filas elegibles (RF-14.5) cuentan para la etapa y `missingComposition` del `GET`, el tope, G, el último cupo y «completo»; las no elegibles se archivan en el intento de activación.
        - `goal` = meta y `required` = el mayor entre la meta y 2. `warnings`: vacío si activa; «falta completar evaluadores (n de m)» si falta; «Grupo completo; se activará cuando la recepción esté completa.» si está completo con la recepción distinta de 10.
        - `GET` sobre la v1: 200 con etapa y `missingComposition` nulos; sin versión vigente: 409. Su rendimiento se deja como está.
        - Auditoría: `@Audit` `EVALUATOR_REPLENISHMENT` en el `POST` (reposición y declaración); fila `EVALUATOR_GROUP_DECLARED` dentro de la transacción solo en la declaración. El `GET` no audita.
        - Archivos de prueba autorizados además de los listados (solo dobles y proveedores): `infrastructure/controllers/evaluations.controller.spec.ts`, `test/evaluations-contract.e2e-spec.ts`, `test/peer-risk-concurrency.e2e-spec.ts` y `test/risk-designation.e2e-spec.ts`. Producción modificada fuera de la lista: `application/services/conflict-of-interest.service.ts` (manager opcional).
      - **Resultados (01/12/2026, rama `feat/tsk-015-n28-6c-2-reposicion-grupo-completo`, sin push; resultados entregados por la usuaria, no ejecutados en esta tarea de documentación)**: implementado en `c711761` (activación con el grupo completo, reposición y `GET`), `6ab2bd0` y `f206b9c` (ajustes: solo filas elegibles y aviso del grupo completo en espera), con pruebas en `fb8110f`, `432dfcc`, `e1b5ae8`, `4f9154d` y `a2ea028`; spec en `9d12f18` y `7bd8e37` (v1.7.17). Las pruebas listadas arriba como «NO EJECUTADO» corresponden a lo medido aquí.
        - **Unitarias**: 88 suites, 1242 pruebas. Mutaciones unitarias: 29 de 30; la restante (M30, `@Roles` del `POST`) la cubre E08.
        - **E2E**: `test/evaluations-replenishment.e2e-spec.ts` 36 de 36. Corrida completa (sin `meeting-pdf-real`): 44 suites, 714 pruebas. Residuos `ZZ_TEST_N28_6C2_`: 0.
        - **Mutaciones E2E E01 a E13**: 13 de 13 detectadas, con el árbol limpio tras cada una (`git diff --stat -- src` vacío).

          | Mutación | Pruebas que fallan |
          |---|---|
          | E01 | la de «dos reposiciones por el último cupo» (cantidad no registrada) |
          | E02 | 2 |
          | E03 | 1 |
          | E04 | 5 |
          | E05 | 1 |
          | E06 | 2 |
          | E07 | 1 |
          | E08 | 1 |
          | E09 | 3 |
          | E10 | 2 |
          | E11 | 3 |
          | E12 | 3 |
          | E13 | 11 |

        - **Sin migraciones nuevas.**
        - **Abiertos (ninguno se implementa en 6c-2)**:
          1. **Versión en espera ya agendada por `createCall`**: hueco ya conocido; ahora hay evidencia de que la reposición la rechaza (409). Lo atiende 6c-3 o una tarea aparte.
          2. **`fixed-roles-matrix` MUT-H**: falló una vez con 403 en la corrida completa y pasó sola y en la siguiente corrida completa. Intermitencia sin causa atribuible a esta tarea; hipótesis (sin verificar): reloj adelantado 120 s frente a `NOW()`.
          3. **Auditoría del interceptor**: llega después de responder (ya registrado, hallazgo 33) y limita la limpieza si el proceso se interrumpe.
          4. **El `GET` de reposición no tiene `@Audit`**, por decisión (spec v1.7.17).
          5. **Tarea de backend**: reemplazar una carta «aprobado con condición» responde 500 (hallazgo F-1 del frontend) y limpieza de PDFs huérfanos.
          6. **Lo que el frontend necesita**: `solicitudTipo` en `validation-detail` y la lista de versiones en el detalle del protocolo.
        - **Siguiente paso**: **N28-6c-3** (piso en `createMeeting`, 409 en las rutas de asignación para versión mayor que 1 y listas) y después **N28-6i** (estado persistente de la espera, con historial; cambia el esquema y requiere consulta previa).
    - **N28-6c-3 — piso en `createMeeting`, 409 de la ruta actual y listas [x] (depende de 6c-2; código en dev desde PR #118; verificado 03/12/2026: npm test 88 suites y 1309 pruebas, E2E evaluations-replenishment 61/61; suite E2E completa NO EJECUTADA)**:
      - **Alcance**: 409 en `createMeeting` si una versión mayor que 1 tiene menos de 2 asignaciones en 6 o 7 o no cumple RF-12.1 c (la fila sin perfil cuenta como evaluador y no como Sociedad civil); 409 en `POST …/assign` y `…/assign-peer-evaluators` con versión mayor que 1 (P9), con un mensaje en español que indique usar la reposición, con la guarda en el caso de uso y la transacción que ambas comparten (`evaluator-assignment-adapter.service.ts:32`); **listas (H8)**: la v2 en espera aparece en los pendientes de la Presidencia (punto 9) y en la alerta de no agendados, también sin filas en 5 (`meeting-typeorm.repository.ts:396`; `unscheduled-protocols-alert.service.ts:119-127`); aviso del piso **solo tras la copia** (el posterior a la activación se retiró el 01/12/2026). La v1 no cambia. `createCall` no se toca (hueco registrado). **Sin bloqueo ni revalidación en `createMeeting`** (propuesta C retirada el 01/12/2026): una versión sin activar no se agenda por la ruta canónica y una activada no se repone (`meeting-typeorm.repository.ts:68-77`, `:322-350`; NO EJECUTADO). La reasignación sin bloqueo sigue registrada (hallazgo 24). **Hasta entregar 6c-3**, una versión en espera no se ve en esas listas y, sin filas en 5 o 6, la ruta de asignación todavía la acepta (hallazgo 14).
      - **Archivos afectados** (propuestos; rutas de `src/modules/evaluations/` salvo `src/` y `test/`): `application/services/create-meeting.use-case.ts` y su spec, `domain/ports/meeting-repository.port.ts`, `meeting-typeorm.repository.ts` y su spec, `unscheduled-protocols-alert.service.ts` y su spec, `evaluations.service.ts` y su spec (lista de pendientes), `assign-evaluators.use-case.ts` y su spec, `evaluation.repository.port.ts`, `evaluation.typeorm.repository.ts` y su spec, y `test/evaluations-replenishment.e2e-spec.ts` — MODIFICAR; para el aviso del piso: `inherit-evaluators.use-case.ts`, `src/modules/resolutions/application/services/version-subsanacion.service.ts`, `cartas-firmadas.service.ts` y `resolutions.service.ts`, con sus specs — MODIFICAR. Se confirman en el Paso 0.
      - **Pruebas** (NO EJECUTADO): 409 con 0 y 1 en 6 o 7; 2 válidos se agendan; las filas en 5 no cuentan; una fila sin perfil en 6 o 7 cuenta para el piso y no como Sociedad civil; sin Sociedad civil → 409; la v1 no cambia; una v2 en espera, con filas y sin ellas, aparece en la lista y en la alerta, y deja de aparecer en la lista al activarse; aviso del piso a la Presidenta con 0 y 1 filas en 5 tras la copia, sin aviso con 2 o más, en una carta que no crea versión ni tras un rollback, y ninguno tras la activación; 409 de las dos rutas en versión 2 sin escribir `tipo_revision`; la v1 sigue asignando. Mutaciones: sin piso; contar el estado 5 en el piso; sin composición; versión en espera fuera de la lista o de la alerta; sin aviso; sin 409 en la asignación.
      - **Autorizaciones**: P9 y el cambio de contrato de las dos rutas de asignación: **AUTORIZADOS** (01/12/2026). El contrato de la lista y el texto del 409 por piso o composición quedaron decididos el 01/12/2026 (ver abajo).
      - **Decisiones tras el Paso 0 (01/12/2026, spec v1.7.18; sustituyen lo que se les oponga en el alcance de arriba)**:
        1. **Lista, opción B**: endpoint nuevo **AUTORIZADO** `GET /evaluations/protocols/pending-replenishment` (`PRESIDENTE` y `SECRETARIA`; permiso `EVALUACION_ASIGNAR`, que las dos tienen). No se toca `pending-peer-assignment`. Fila: `protocolId`, `protocolCode`, `versionId`, `versionNumber`, `stage`, `missingComposition`, `activeCount`, `goal`, `required`, derivados de `GetEvaluatorReplenishmentUseCase`.
        2. **409 de `createMeeting`**: texto del Paso 0 (código `GRUPO_EVALUADORES_INCOMPLETO`), sin prometer reposición.
        3. **Orden en `createMeeting`**: el plazo primero; el piso y la composición después.
        4. **El aviso del piso tras la copia NO entra** en 6c-3: pasa a 6c-3b (abajo). Quedan fuera de 6c-3 `inherit-evaluators.use-case.ts`, `version-subsanacion.service.ts`, `cartas-firmadas.service.ts` y `resolutions.service.ts`.
        5. **`createCall` y `triggerCorrectionFlow` no se tocan**; retirarlos es tarea aparte (abajo).
        6. **Alerta de no agendados**: reutiliza `GetEvaluatorReplenishmentUseCase` por versión en espera; campo aditivo AUTORIZADO en `UnscheduledVersionInfo`.
        7. **No se tocan** `active-assignments` (H7, queda como N28-6j) ni `GET /secretaria/pendientes`.
        8. **Rutas de asignación**: 409 `REPLENISHMENT_REQUIRED` en la transacción, tras el `FOR UPDATE` y antes de `RECEPTION_NOT_COMPLETE` y `ALREADY_ASSIGNED`.
      - **Archivos afectados definitivos** (rutas de `src/modules/evaluations/` salvo `src/` y `test/`): producción — MODIFICAR: `application/use-cases/assign-evaluators.use-case.ts`, `domain/ports/evaluation.repository.port.ts`, `infrastructure/repositories/evaluation.typeorm.repository.ts`, `application/services/create-meeting.use-case.ts`, `domain/ports/meeting-repository.port.ts`, `infrastructure/repositories/meeting-typeorm.repository.ts`, `application/services/unscheduled-protocols-alert.service.ts`, `infrastructure/controllers/evaluations.controller.ts`, `evaluations.module.ts` y, si hace falta para el caso de uso de la lista, `application/use-cases/get-evaluator-replenishment.use-case.ts`; ninguno es de CREAR salvo un caso de uso de la lista si el Paso 0 de código lo exige (se reporta). Pruebas (etapa B) y E2E en `test/evaluations-replenishment.e2e-spec.ts`.
      - **Resultados de verificación (reportados por la responsable del cambio; no ejecutados en esta sesión por el agente)**:
        - E2E nuevo `test/evaluations-replenishment.e2e-spec.ts`: **61/61 passed**.
        - Suite E2E completa: **584/739 passed**. Los 155 fallos son deuda preexistente, ajena a 6c-3: `secretaria-pendientes` (falta `E2E_TEST_ACCOUNTS_PASSWORD`), `meetings-resultado-pleno` (espera 410, recibe 403), y `audit-secrets` y `evaluator-profiles` (falta la misma variable). Según la responsable, ningún fallo toca código de 6c-3.
        - Mutaciones F01–F09: **todas detectadas**; `src` quedó limpio tras cada reversión.
        - Pendiente para marcar la tarea `[x]`: `npx tsc --noEmit`, `npm test` y `npx jest --config ./test/jest-e2e.json --forceExit --runInBand` con salida registrada. Marcada `[x]` el 03/12/2026 con la verificación de la línea anterior.
    - **N28-6c-3b — aviso del piso tras la copia [x] (partido de 6c-3 el 01/12/2026; depende de 6c-2; verificado 03/12/2026: tsc sin errores nuevos, npm test 1309 pruebas, unitarias de herencia y llamadores, E2E herencia 51/51, cartas y legacy v2 44/44; suite E2E completa NO EJECUTADA)**: solo a la Presidenta; menos de 2 filas en 5 tras la copia; una vez; después del commit y solo si `crearSiguiente` corrió (spec RF-14.15, «Aviso del piso»). Archivos candidatos — MODIFICAR: `inherit-evaluators.use-case.ts`, `src/modules/resolutions/application/services/version-subsanacion.service.ts` (`crearSiguiente` debe devolver la cuenta), `cartas-firmadas.service.ts` y `resolutions.service.ts`, con sus specs. Pruebas (NO EJECUTADO): 0 y 1 filas en 5 tras la copia con aviso; 2 o más sin aviso; carta que no crea versión y rollback sin aviso; ninguno tras la activación.
    - **N28-6j — `active-assignments` solo lee la versión 1 [x] (verificado 05/12/2026: tsc con los 2 errores preexistentes; 88 suites y 1322 pruebas en verde; E2E active-assignments 15/15 dos veces con --runInBand; mutaciones: ignorar `version` y quitar el 404 detectadas en unit y E2E; registrada el 01/12/2026, spec v1.7.18, RF-14.14 hallazgo 19, H7; a hacer antes de N28-8)**: la Secretaría no ve ni reasigna las asignaciones de una v2 activada: `get-active-assignments.use-case.ts:62-82` usa `findProtocolWithVersion1` (`evaluation.typeorm.repository.ts:514-539`) y `getSubmitProtocolInfo` lee la versión 1 por defecto. Criterio confirmado el 05/12/2026: `GET …/active-assignments` y `getSubmitProtocolInfo` leen las asignaciones de la versión activa del protocolo (`protocolos.version_actual_id`); sin versión activa, la 1, como hoy. Solo se listan las filas de esa versión. La forma de la respuesta no cambia; `versionNumber` pasa a ser el número real de la versión activa. Parte principal hecha 05/12/2026 (lectura de la versión activa). **Parámetro `?version=N` hecho 05/12/2026** (criterio de la usuaria: la Secretaría puede consultar quién evaluó cada versión): sin `version` → versión activa; `version=N` → asignaciones activas (5, 6, 7) de esa versión; N inexistente → 404 en español; `version` inválido (0, negativo, texto) → 400; respuesta con el campo aditivo `availableVersions` (números de versión ascendentes). Fuera de alcance: la escritura (sigue en la v1), la reasignación en la v2, el frontend y `getSubmitProtocolInfo` con `?version=N`.
    - **Selector de versión en el frontend — tarea aparte, NO se implementa (registrada 05/12/2026)**: consume `availableVersions` y `?version=N` de N28-6j.
    - **Reasignación en la v2 — tarea aparte, NO se implementa (registrada 05/12/2026)**: la Secretaría reasigna asignaciones de una v2 activada; fuera de N28-6j.
    - **Retirar `createCall` y `triggerCorrectionFlow` [ ] (tarea aparte, NO se implementa; registrada el 01/12/2026, spec v1.7.18)**: `POST /evaluations/calls` agenda la versión activa sin plazo, piso, composición ni recepción en 10 (`calls.service.ts:196-325`) y puede agendar una v2 en espera, que entonces ya no admite reposición; `triggerCorrectionFlow` (`calls.service.ts:499-560`) crea la versión siguiente sin copiar evaluadores, hoy inactiva (spec RF-14.14, ruta inactiva). Antes de retirar, comprobar que el frontend no llama a `/evaluations/calls`. Criterio y archivos: por definir.
    - **N28-6d — guardas en la vía `verificarRequisitos` (tarea aparte, NO se implementa)**: sin RF-14.8, sin comprobación de documentos validados; ninguna vía comprueba el estado previo de la recepción. Número aceptado por la usuaria (30/11/2026).
    - **N28-6e — `my-pending` sin el estado 7 (tarea aparte, NO se implementa; registrada el 30/11/2026, spec v1.7.8, RF-14.14 hallazgo 8)**: `getMyPendingPeerAssignments` filtra solo el estado 6 y `submit-risk` acepta 6 y 7, así que un evaluador de Anexo 10 con el dictamen enviado y sin propuesta de riesgo no ve la asignación en la lista. Criterio: a definir al entrar en la tarea.
    - **N28-6f — reasignar una asignación sin `perfil_id` falla (tarea aparte, NO se implementa; registrada el 30/11/2026, spec v1.7.10, RF-14.14 hallazgo 9)**: `requireProfileEnum` (`reassign-evaluator.use-case.ts:159`) responde 400. Anterior a N28-6 (presente en `dev`, afecta a la v1); 11 de 110 asignaciones en estados 6 y 7 de `ceish_db` sin `perfil_id` (30/11/2026; dato de prueba; no fundamenta ninguna regla, 01/12/2026). **v1.7.12, se suma H3 (RF-14.14 hallazgo 15)**: `reassign` responde 400 también con el perfil Bioético, porque `parseProfileEnum` no lo mapea (`reassign-evaluator.use-case.ts:62-91`); afecta a la v1. Archivos candidatos: `reassign-evaluator.use-case.ts` y su spec — MODIFICAR. Criterio: a definir al entrar en la tarea.
    - **N28-6g — `submit-risk` con el riesgo ya designado [x] (verificado 05/12/2026: tsc sin errores nuevos, npm test 88+ suites; camino canónico y legacy; suite E2E completa NO EJECUTADA; registrada el 30/11/2026, spec v1.7.12, RF-14.14 hallazgo 13, H1; gravedad alta)**: `submitPeerRiskLevel` no comprueba `isRiskLevelDesignated` y puede sobrescribir el nivel o anular la designación (`evaluations.service.ts:1202-1346`, `:1408-1411`). El 409 de P9 no lo corrige. Criterio confirmado el 05/12/2026: con `isRiskLevelDesignated = true`, `submitPeerRiskLevel` retorna 409 Conflict sin modificar nada (camino canónico y legacy). Implementado en N28-6g. Archivos candidatos: `evaluations.service.ts` y `submit-peer-risk.spec.ts` — MODIFICAR; `test/peer-risk-concurrency.e2e-spec.ts` — MODIFICAR si cambia su expectativa. Pruebas (NO EJECUTADO): v1 y versión mayor que 1 designadas; discrepancia posterior a la designación; el flujo sin designar no cambia. Autorizaciones: la del cambio de respuesta del endpoint.
    - **N28-6h — «exactamente 4» y completitud de la v2 [x] (hecha 02/12/2026; registrada el 30/11/2026, spec v1.7.12; **prerrequisito duro de N28-8**)**: `completion-status` y `recalculate-status` exigen 4 asignaciones activas (`submit-evaluation.use-case.ts:46`; `evaluations.controller.ts:217-235`, `:389-399`) y el envío del último dictamen pasa a 14 sin contar (`evaluations.service.ts:775-792`). `specs/002/spec.md:111` y `:121` se contradicen. Criterio (P10, decidido por la usuaria el 01/12/2026, spec v1.7.13): una v2 se completa cuando todos sus evaluadores activos (estado 6) enviaron su dictamen; **sin número fijo**. Decidido (02/12/2026): filas en 5 bloquean la completitud; una versión sin asignaciones activas no avanza a EVALUADO; la condición de riesgo designado (`submit-evaluation.use-case.ts:33-35`) se mantiene como guardia previa. Archivos candidatos: `submit-evaluation.use-case.ts` y su spec, y `evaluations.service.ts` — MODIFICAR; `specs/002-flujo-mvp/spec.md` — MODIFICAR (líneas 111 y 121, en el commit de spec de la tarea). Pruebas (NO EJECUTADO): versiones con 2, 3, 4 y 5 asignaciones; con alguna en 6; filas en 8, 26 y 27 sin contar; la v1. Autorizaciones: P10 decidido; si cambia la respuesta de los endpoints, el contrato.
    - **N28-6i — estado persistente de la espera, con historial [ ] (tarea futura; solo registrada el 01/12/2026, spec v1.7.15; NO se implementa)**: crear un estado persistente para «Falta completar evaluadores», con historial (fecha de entrada y de salida), para informes y para medir los tiempos de espera. Hasta entonces la etapa se deriva (RF-14.15); reconstruir la espera con las fechas existentes es una hipótesis no fiable (RF-14.15). Criterio, archivos y migración: por definir; cambia el esquema, así que requiere consulta previa. Depende de N28-6c-2. Incluye el historial de las declaraciones de grupo completo, que hoy solo quedarían en la auditoría (RF-14.15). **Prioridad: alta** (subida el 01/12/2026): el motivo de la declaración solo queda en la auditoría, que se escribe fuera de la transacción.
    - Criterio: la v2.0 tiene una asignación en 5 por cada evaluador elegible de la anterior, invisible y sin envío posible; los omitidos se avisan a la Secretaría; al quedar la recepción en 10 pasan a 6 con plazo y un aviso por evaluador (v1.7.15: solo con el grupo completo, RF-14.12; lo implementa N28-6c-2); repetir no cambia nada; rollback sin filas copiadas; agendar antes de activar responde 409.
    - **Pruebas unitarias**: copia con 4, 3 y 0 elegibles; origen 6 y 7, excluye 5, 8, 26 y 27; sin duplicados; omitidos correctos; origen sin `perfil_id` copiado con `perfil_id` NULL si la persona es elegible, y omitido si no lo es; estado 5, fechas NULL, Anexo 10 false, `versionId` de la versión nueva, sin eventos; los dos llamadores avisan tras el commit, un fallo de correo no revierte, un rollback no avisa; activación por ambas vías; no activa con recepción 11 ni en la v1; segunda ejecución sin cambios ni correos; plazo con reloj fijo (viernes y cerca de la medianoche de Guayaquil); mismo resultado en la v1; `submit` y `reassign` rechazan 5, 7, 8, 26 y 27 y aceptan 6; `submit-risk` rechaza 5, 8, 26 y 27 y acepta 6 y 7; `my-pending` excluye 5; la condición 2 de la alerta se evalúa solo con recepción 10 y la condición 1 no cambia; `createCall` solo estado 6; la activación archiva no elegibles.
    - **E2E** (`ceish_test_db`, datos `ZZ_TEST_N28_6_`, 0 residuos): carta Anexo 15 → v2.0 con copias en 5, invisibles y sin envío posible → finalizar → estado 6, plazo y un aviso por evaluador; evaluador inactivo omitido y reportado; vía `verify`; ruta legacy tipo 2; rollback sin filas copiadas; agendar da 409 antes de activar.
    - **Mutaciones** (cada una debe tumbar una prueba): H1 restaurar «exactamente 4»; H2 copiar en 6; H3 calcular el plazo al copiar; H4 quitar el filtro de elegibles; H5 copiar fuera del manager; H6 incluir 26 o 27; H7 emitir evento al copiar; A1 quitar el gancho de `finalizarRevision`; A2 quitar el de `verificarRequisitos`; A3 quitar `estado_id = 5` del UPDATE; A4 notificar antes del commit; A5 quitar cada guarda, una por una (incluida la de `createCall`).
    - **Pruebas existentes afectadas (a ajustar y reportar)**: `submit-peer-risk.spec.ts` (los mocks de la asignación canónica no traen `statusId`; se les agrega 6). Las e2e que crean filas en 5 (`real-db-evaluations` 6b, `active-assignments`, `meeting-candidates-deadline`, `storage-access`) no llaman a ninguna ruta con guarda.
    - **Resultados TSK-015-N28-6a (medidos el 30/11/2026, rama `feat/tsk-015-n28-6-heredar-evaluadores-v2`; commits `03fa62b` feat y `79bd46d` test)**: `npx tsc --noEmit`: 2 errores, los mismos que antes del cambio (`test/reception-checklist-version.e2e-spec.ts(328,33)` y `(328,37)`, TS18048). `npm test -- --testPathIgnorePatterns meeting-pdf-real`: 83 suites, 1012 pruebas pasan (antes: 82 y 961). E2E dirigidos con `--runInBand` en `ceish_test_db`: 24 suites, 342 pruebas pasan (antes: 23 y 327; la nueva es `resolutions-herencia-evaluadores-v2`, 15 pruebas). La suite E2E completa y `meeting-pdf-real`: NO EJECUTADO. Residuos `ZZ_` tras las pruebas y las mutaciones: 0; convocatorias sin protocolos: 57 en las tres mediciones posteriores al cambio. ESLint sobre los 20 archivos cambiados: 26 errores en `resolutions.service.ts` y 11 avisos en `resolutions.service.spec.ts`, los mismos que antes; el resto en 0. `prettier --check`: sin diferencias.
    - **Mutaciones TSK-015-N28-6a** (cada una sobre el código confirmado, revertida con `git hash-object` igual a `HEAD`; unitarias: los 9 specs tocados, 209 pruebas; E2E: la suite nueva, 15):

      | Mutación | Unitarias | E2E | Una prueba que falla |
      |---|---|---|---|
      | H1 restaurar «exactamente 4» | 13 fallan, 196 pasan | 12 fallan, 3 pasan | `sin número mínimo: copia 3 cuando el origen tiene 3` |
      | H2 copiar en 6 | 1 falla, 208 pasan | 6 fallan, 9 pasan | `copia los 4 elegibles a la versión nueva en estado 5, sin plazo y sin Anexo 10` |
      | H3 calcular el plazo al copiar | 1 falla, 208 pasan | 3 fallan, 12 pasan | la misma que H2 |
      | H4 quitar el filtro de elegibles | 9 fallan, 200 pasan | 6 fallan, 9 pasan | `con 3 elegibles de 4 copia 3 y devuelve el omitido` |
      | H5 copiar fuera del manager | 9 fallan, 200 pasan | 14 fallan, 1 pasa | `no deja filas copiadas ni avisa` (violación de llave foránea; las unitarias fallan porque el mock no tiene el método) |
      | H6 incluir 26 y 27 | 1 falla, 208 pasan | 2 fallan, 13 pasan | `el origen son los estados 6 y 7 de la versión anterior; excluye 5, 8, 26 y 27` |
      | H7 avisar al evaluador al copiar | 1 falla, 208 pasan | 3 fallan, 12 pasan | `copiar no envía correos ni consulta destinatarios` |
      | A5 `my-pending` con estado 5 | 1 falla, 208 pasan | 1 falla, 14 pasan | `my-pending no incluye las asignaciones en estado 5` |
      | A5 sin guarda de `submit` | 4 fallan, 205 pasan | 1 falla, 14 pasan | `TSK-015-N28-6a: el estado 5 responde 409 en borrador y en envío` |
      | A5 sin guarda de `submit-risk` | 3 fallan, 206 pasan | 1 falla, 14 pasan (segunda corrida) | `rechaza el estado 5 sin registrar la propuesta` |
      | A5 sin guarda de `reassign` | 5 fallan, 204 pasan | 1 falla, 14 pasan | `el estado 5 responde 409 sin persistir ni avisar` |
      | A5 alerta sin exigir recepción 10 | 1 falla, 208 pasan | 1 falla, 14 pasan | `entrega la fecha de recepción solo con recepción en 10, sin filtrar versiones por la recepción` |
      | A5 `createCall` sin filtro de estado 6 | 1 falla, 208 pasan | 1 falla, 14 pasan | `actualiza la fecha límite de la asignación en 6 y no toca 5, 7, 8, 26 ni 27` |

    - **Notas de TSK-015-N28-6a**: (1) fallo intermitente sin causa identificada: en la primera corrida de la mutación A5 de `submit-risk`, `reassign sobre una copia responde 409` recibió 403 (2 fallan, 13 pasan); no se repitió en la segunda corrida ni en 10 corridas seguidas sin mutar; el cuerpo de la respuesta no quedó registrado. (2) En la ruta de la carta Anexo 15, una asignación en 6 sin dictamen deja el resultado del pleno sin calcular y el registro responde 409 («hay evaluaciones pendientes de dictamen»), observado en la e2e; el origen en 6 se prueba por la ruta legacy. (3) Agendar una v2.0 con copias en 5 responde 409 `PLAZO_EVALUACION_NO_VENCIDO` («no tiene fecha límite»). (4) `catalogos.modalidades_revision` está vacía en `ceish_test_db`; la e2e crea y borra una fila `ZZ_TEST_N28_6_`. (5) `assignment-status.enum.ts` y `resolutions.service.spec.ts` se modificaron sin estar en «Archivos afectados»; quedan registrados allí. `cartas-firmadas-solicitudes.spec.ts` se retiró de la lista porque no existe (sin historial en git); sus casos están en `cartas-firmadas.service.spec.ts`.
    - **Antes de N28-6b (30/11/2026)**:
      1. Prueba unitaria nueva `la copia se guarda con el EntityManager recibido y no con un repositorio global` (commit `19b8174`). H5 repetida: unitarias 10 fallan, 200 pasan (la prueba nueva falla por su aserción `not.toHaveBeenCalled`, no por un método ausente en el mock); E2E 14 fallan, 1 pasa. Variante H5b (`manager.connection.getRepository`): 9 fallan, 201 pasan. Revertidas con `git hash-object` igual a `HEAD`.
      2. Fallo 403 de `reassign`: **no reproducido** en 10 corridas sin mutar ni en 5 con la mutación A5 de `submit-risk` (en las 5 falla solo la prueba esperada). Instrumentación temporal de `PermissionsGuard` y `RolesGuard`, comprobada con un rechazo forzado: 0 rechazos en las 15 corridas. Causa no identificada. Los guards y las consultas de roles no cambian en la rama (`git diff dev..HEAD -- src/shared src/modules/auth` vacío) y se ejecutan antes del código de N28-6a. No se declara defecto confirmado ni flakiness previa: la suite no existe en `dev`. En el entorno se observó que el reloj de Postgres (`ceish_postgres`) salta hacia adelante unos 3,7 s cada 33 s (20 saltos en unos 11 minutos, 0 hacia atrás); no se confirmó relación con el 403. Observado en el rechazo forzado: `PermissionsGuard` guarda en caché una lista vacía de permisos durante 5 minutos.
      3. Antes de empezar N28-6b: convocatorias sin protocolo 57 (de 65), igual que en N28-6a; residuos `ZZ_`: 0.
    - **Resultados TSK-015-N28-6b (medidos el 30/11/2026, rama `feat/tsk-015-n28-6-heredar-evaluadores-v2`; commits `a7ec614` feat, `6d9ea22`, `363426d` y `7f328dc` test, `f5cf376` fix y `4d0fe0c` test)**: `npx tsc --noEmit`: 2 errores, los de la línea base (`test/reception-checklist-version.e2e-spec.ts(328,33)` y `(328,37)`, TS18048). `npm test -- --testPathIgnorePatterns meeting-pdf-real`: 85 suites, 1041 pruebas pasan, dos veces. E2E dirigidos con `--runInBand` en `ceish_test_db`: 27 suites, 403 pruebas; 377 pasan y 26 abortan porque `E2E_TEST_ACCOUNTS_PASSWORD` no está cargada (`protocol-draft-submit` 25 y `protocol-thesis` 1): NO EJECUTADAS. `resolutions-herencia-evaluadores-v2`: 35 pruebas, dos corridas sobre el código final. `app.e2e` 1/1 (arranque con el módulo hoja, sin ciclos). La suite E2E completa y `test/meeting-pdf-real.e2e-spec.ts`: NO EJECUTADO. Residuos `ZZ_` al terminar: 0; convocatorias sin protocolo: 57 (de 65). ESLint en los archivos de N28-6b: 0; en la rama quedan los 26 errores de `resolutions.service.ts` y los 11 avisos de `resolutions.service.spec.ts` anteriores. `prettier --check`: sin diferencias.
    - **Mutaciones TSK-015-N28-6b** (sobre el código final; cada una revertida con `git hash-object` igual a `HEAD`; unitarias: `reception.service` y `activate-inherited-evaluators`, 54 pruebas; E2E: la suite de herencia, 35):

      | Mutación | Hash mutado → revertido | Unitarias | E2E | Una prueba E2E que falla |
      |---|---|---|---|---|
      | A1 sin el gancho en `finalizarRevision` | `eddece9f` → `117a834c` | 2 fallan, 52 pasan | 7 fallan, 28 pasan | `las copias elegibles pasan a 6 con fecha de asignación y el plazo de la v1` |
      | A2 sin el gancho en `verificarRequisitos` | `fa422aaa` → `117a834c` | 2 fallan, 52 pasan | 7 fallan, 28 pasan | la misma que A1 |
      | A3 `UPDATE` sin el filtro de estado 5 | `c14fe271` → `91bd0642` | 1 falla, 53 pasan | 2 fallan, 33 pasan | `el que dejó de ser elegible queda en 8, sin correo, y se avisa a la Secretaría` |
      | A4 avisos dentro de la transacción (recepción) | `2cfe2e62` → `117a834c` | 2 fallan, 52 pasan | 2 fallan, 33 pasan | `los avisos salen con la activación ya confirmada en la base` |
      | A4b avisos emitidos dentro de `activate` | `e26bb914` → `91bd0642` | 1 falla, 53 pasan | 2 fallan, 33 pasan | la misma que A4 |

    - **Notas de TSK-015-N28-6b**: (1) Corregido antes de cerrar (`f5cf376`): la primera versión guardaba la recepción antes que el protocolo también en la v1; si fallaba el guardado del código CEISH, la recepción quedaba en 10 sin código. La v1 conserva el orden anterior; 4 pruebas unitarias fallaban antes de la corrección. (2) Fallo 403 de `reassign` (N28-6a): **flakiness no reproducida, hipótesis: vigencia de roles con NOW() de la base**. `PermissionsGuard` compara `fecha_inicio` con `NOW()`; en el monitoreo del reloj solo se vieron saltos hacia adelante, así que la hipótesis no está confirmada. (3) La activación lee la elegibilidad y la convocatoria con el `DataSource` global, no con el manager de la transacción: ocupa una segunda conexión del pool; no se probó con activaciones simultáneas (NO EJECUTADO). (4) La concurrencia de dos recepciones completas sobre el mismo protocolo: NO EJECUTADO (la protege `FOR UPDATE` y el filtro por estado 5). (5) Las dos primeras corridas de mutación A4 y A4b no servían como evidencia E2E (A4 no se detectaba; A4b caía por el tiempo límite de 30 s): se agregó la comprobación tras el commit y se amplió el límite (`363426d`).
    - **Pendientes de N28-6 (registrados el 30/11/2026, spec v1.7.11, RF-14.14 hallazgos 10 a 12; NO se implementan; sin tarea asignada)**:
      1. **`fecha_inicio` fuera de la elegibilidad (hallazgo 10)**: `findEvaluatorCandidates` filtra de `usuarios_roles` solo el usuario y `fecha_fin > NOW()` (`evaluation.typeorm.repository.ts:593`, `:597`); `PermissionsGuard` exige además `fecha_inicio <= NOW()` y usa `fecha_fin >= NOW()` (`permissions.guard.ts:74-75`). Por lectura, un evaluador heredado con rol aún no vigente pasaría la elegibilidad. Que ocurra con datos reales: **hipótesis no confirmada** (no medido, no ejecutado).
      2. **Correos y avisos dentro de la petición (hallazgo 11; tabla completa en la spec)**: en `finalize` y `verify` con versión > 1 se espera `notice.send()` tras el commit (`reception.service.ts:124`): 1 consulta por evaluador activado (`assign-evaluators.use-case.ts:78`) y, si hay omitidos, el envío a cada usuario de Secretaría (`inherit-evaluators.use-case.ts:173-181`). El correo de cada evaluador no se espera (`inherited-evaluators-activation.module.ts:32`) y no se genera ningún PDF por evaluador. Solo `finalize` genera un PDF por petición completa y espera los correos al investigador y a la Presidencia (`reception.service.ts:407-437`), o el de recepción incompleta (`:457-465`). Tiempos: NO EJECUTADO.
      3. **`fixed-roles-matrix` 400 intermitente (hallazgo 12)**: medición entregada por la usuaria (no ejecutada en esta tarea): un 400 una vez en una corrida completa de 662 pruebas; no reproducido en 3 corridas aisladas (82/82) ni en otras 2 corridas completas. Según la salida de la corrida entregada por la usuaria (no ejecutada en esta tarea), falló `TSK-001.1b` › `updateUserRoles` › «permite reasignar SECRETARIA a la misma titular»: `expect(res.status).toBe(200)` recibió 400 en `fixed-roles-matrix.e2e-spec.ts:1348`. La prueba modifica `usuarios_roles.fecha_fin` del usuario 30 antes de la petición (`:1335-1338`) y lo restaura después (`:1350-1353`). Falta el cuerpo de la respuesta 400. **Hipótesis SIN CONFIRMAR**: uso simultáneo de `ceish_test_db` durante las mediciones. Distinto del 403 de `reassign` registrado en las notas de N28-6a y N28-6b; sin relación demostrada.
  - **N28-7 — frontend (repo aparte)**: `isSubsanacionMode` reconoce el estado 21; aviso con el Anexo 15 descargable y el plazo; listbox en M1 y M2; estados «Solicitado: corregir», «Solicitado: nuevo» y «Sin cambios (de la v1)». Ruta del repo por confirmar.
  - **N28-8 — e2e del ciclo completo [x] (hecha 05/12/2026; `test/ciclo-v2-completo.e2e-spec.ts`)**:
    - **Corrida**: 2 corridas seguidas, cada una con 51 pruebas en verde y 2 `it.todo`. Las 51 incluyen 9 `it.failing`, cada una con un bug o deuda documentado. Residuos `ZZ_TEST_N28_8_` = 0 en ambas.
    - **Verificación**:
      - tsc: solo los 2 errores preexistentes.
      - `npm test`: 88 suites y 1322 pruebas.
      - E2E vecinos (herencia, reposición, active-assignments): 127 de 127.
    - **Hallazgos**: DT-01 a DT-08 y los enlaces a la deuda ya registrada, en [`deuda-tecnica.md`](deuda-tecnica.md). No se corrigió código.
    - **Especificación original**: condición → solicitudes → v2.0 → entrega → validación → convocatoria con los mismos evaluadores (o repuestos, RF-14.15). Datos `ZZ_TEST_` y 0 residuos. **Depende de N28-6c (6c-1 a 6c-3) y, como prerrequisito duro, de N28-6h** (v1.7.12).
- **Archivos afectados**: (lista de partida; confirmar en el Paso 0 de código)
  - `src/migrations/<timestamp>-ProtocoloRequisitosVersion.ts` — CREAR (N28-1; única migración nueva; la aplica la usuaria)
  - `src/modules/reception/application/services/reception.service.ts` — MODIFICAR (N28-1: `iniciarRecepcion` transaccional, escribe `version_id`, RF-14.11; constructor recibe `DataSource`)
  - `src/modules/protocols/infrastructure/database/protocol-requirement.entity.orm.ts` — MODIFICAR (N28-1: columna `versionId` nullable)
  - `test/reception-iniciar-recepcion.e2e-spec.ts` — CREAR (N28-1, autorizado por la usuaria: concurrencia de `iniciarRecepcion` (b) y 409 de la llamada secuencial; datos `ZZ_TEST_N28_1_`, 0 residuos)
  - `src/modules/resolutions/application/services/version-subsanacion.service.ts` — MODIFICAR (N28-2, N28-5, N28-6)
  - `src/modules/resolutions/application/services/version-subsanacion.service.spec.ts` — CREAR (N28-2, autorizado: unitario de la copia y de la no modificación de la v1)
  - `test/resolutions-requisitos-snapshot-v2.e2e-spec.ts` — CREAR (N28-2, autorizado: e2e con datos `ZZ_TEST_`, 0 residuos)
  - `test/resolutions-legacy-v2.e2e-spec.ts` — MODIFICAR (N28-2, autorizado: aserción del checklist filtrada por versión, líneas 339-349; las semillas asignan `version_id` de la v1) y commit `test(TSK-015-N28-2)` aparte: aserción de ≥42 días naturales calculada con `BusinessDayCalculator`
  - `src/migrations/2000000000006-SolicitudesRequisitos.ts` — CREAR (N28-4: columnas de solicitud, CHECK y FK, `down()` reversible; sin backfill; la aplica la usuaria en `ceish_db`; el agente la aplica solo en `ceish_test_db`)
  - `src/modules/protocols/infrastructure/database/protocol-requirement.entity.orm.ts` — MODIFICAR (N28-4: cuatro columnas de solicitud con `type` explícito)
  - `src/modules/resolutions/application/services/cartas-firmadas.service.ts` — MODIFICAR (N28-4: validación de `solicitudes` en `registrar`, listbox, catch acotado)
  - `src/modules/resolutions/infrastructure/controllers/cartas-firmadas.controller.ts` — MODIFICAR (N28-4: `GET …/cartas/solicitudes-opciones`)
  - `src/modules/resolutions/application/dtos/cartas-firmadas.dto.ts` — MODIFICAR (N28-4: campo opcional `solicitudes` y clase `SolicitudRequisitoDto`)
  - `src/modules/protocols/domain/ports/protocol.repository.port.ts` — MODIFICAR (N28-4: `findSolicitudesSinDocumento`, usado por la guarda de submit y de finalizar)
  - `src/modules/protocols/infrastructure/repositories/protocol.typeorm.repository.ts` — MODIFICAR (N28-4: `NOT EXISTS` en `submitActiveReception` y `findSolicitudesSinDocumento`)
  - `src/modules/protocols/application/services/protocols.service.ts` — MODIFICAR (N28-4: comprobación previa del 409 en `submit`)
  - `src/modules/resolutions/application/services/cartas-firmadas.service.spec.ts` — MODIFICAR (N28-4: mocks y casos de `solicitudes`)
  - `src/modules/reception/application/services/reception.service.ts` — MODIFICAR (N28-4: guarda RF-14.8 en `finalizarRevision`; ya listado en N28-1 y N28-3)
  - `src/modules/reception/application/services/reception.service.spec.ts` — MODIFICAR (N28-4: mock de `findSolicitudesSinDocumento` y caso de guarda)
  - `test/cartas-firmadas-solicitudes.e2e-spec.ts` — CREAR (N28-4, autorizado: ciclo M2, guardas y listbox; datos `ZZ_TEST_N28_4_`, 0 residuos)
  - `src/modules/protocols/application/services/protocols-solicitudes-guard.spec.ts` — CREAR (N28-4, autorizado: guarda de submit)
  - `src/modules/resolutions/application/services/version-subsanacion.service.ts` — MODIFICAR (N28-4: aplicar solicitudes tras el snapshot; ya listado en N28-2)
  - `src/modules/resolutions/application/services/version-subsanacion.service.spec.ts` — MODIFICAR (N28-4: casos de CORREGIR y AGREGAR)
  - `src/modules/reception/application/services/reception.service.ts` — MODIFICAR (N28-3)
  - `src/modules/reception/infrastructure/repositories/reception.typeorm.repository.ts` — MODIFICAR (N28-3: join de checklist por versión vigente en las lecturas de `findById`/`findByIdForReader`/`findAll`, si aplica)
  - `src/modules/protocols/infrastructure/repositories/protocol.typeorm.repository.ts` — MODIFICAR (N28-3)
  - `src/modules/protocols/application/mappers/protocol.mapper.ts` — MODIFICAR (N28-3: checklist de la versión vigente)
  - `src/modules/protocols/infrastructure/controllers/protocol.controller.ts` — MODIFICAR (N28-3: `GET checklist/:id` solo versión vigente; sin cambio de firma)
  - `src/modules/ai-assistant/application/services/context.service.ts` — MODIFICAR (N28-3: checklist de la versión vigente)
  - `src/modules/reception/application/services/reception.service.spec.ts` — CREAR (N28-3, autorizado: unitarios de lecturas por versión y 409 de subida)
  - `src/modules/ai-assistant/application/services/context.service.spec.ts` — CREAR (N28-3, autorizado: contexto con versión vigente)
  - `test/reception-checklist-version.e2e-spec.ts` — CREAR (N28-3, autorizado: e2e con datos `ZZ_TEST_`, 0 residuos)
  - `src/modules/storage-access/application/storage-key-access.policy.ts` — SIN CAMBIO DE REGLA (N28-5: solo la prueba de descarga por la clave copiada)
  - `src/modules/reception/application/services/reception.service.ts` — MODIFICAR (N28-5: subida, `updateRequirementStatus`, `validateDocument` y `getValidationDetail` con la regla del espejo y `esReferencia`; autorizado por la usuaria el 29/11/2026)
  - `src/modules/reception/application/services/reception.service.spec.ts` — MODIFICAR (N28-5: casos de espejo, solicitado, NO_PRESENTADO y `esReferencia`)
  - `src/modules/resolutions/application/services/version-subsanacion.service.spec.ts` — MODIFICAR (N28-5: copia del espejo, orden tras solicitudes, CORREGIR sin documento y v1 sin cambios)
  - `test/reception-checklist-version.e2e-spec.ts` — MODIFICAR (N28-5, autorizado: ajuste de P3 solo si cambia su expectativa)
  - `test/resolutions-requisitos-heredados-v2.e2e-spec.ts` — CREAR (N28-5, autorizado por la usuaria: e2e con datos `ZZ_TEST_N28_5_`, 0 residuos)
  - `src/modules/protocols/application/services/protocol-deadline.service.ts` — NO SE TOCA en N28-5 (plazo de la v2.0 es tarea propia)
  - `src/modules/evaluations/application/use-cases/inherit-evaluators.use-case.ts` — MODIFICAR (N28-6a: copia, omitidos y método único de aviso a la Secretaría)
  - `src/modules/resolutions/application/services/cartas-firmadas.service.ts` — MODIFICAR (N28-6a: aviso de omitidos tras el commit)
  - `src/modules/resolutions/application/services/resolutions.service.ts` — MODIFICAR (N28-6a: aviso de omitidos tras el commit)
  - `src/modules/evaluations/application/services/evaluations.service.ts` — MODIFICAR (N28-6a: guardas de `my-pending`, `submit` y `submit-risk`)
  - `src/modules/evaluations/application/use-cases/reassign-evaluator.use-case.ts` — MODIFICAR (N28-6a: solo estado 6)
  - `src/modules/evaluations/infrastructure/repositories/meeting-typeorm.repository.ts` — MODIFICAR (N28-6a: recepción 10 solo en la condición 2 de la alerta)
  - `src/modules/evaluations/application/services/calls.service.ts` — MODIFICAR (N28-6a: solo el filtro de estado 6 en `createCall`; autorizado por la usuaria el 30/11/2026)
  - `src/modules/reception/domain/ports/inherited-evaluators-activation.port.ts` — CREAR (N28-6b, aprobado)
  - `src/modules/evaluations/application/use-cases/activate-inherited-evaluators.use-case.ts` — CREAR (N28-6b, aprobado)
  - `src/modules/evaluations/inherited-evaluators-activation.module.ts` — CREAR (N28-6b, aprobado: módulo hoja; pasa a declarar el puente `evaluator.assigned` y `MailerNotificationAdapter`, sin duplicarlos)
  - `src/modules/evaluations/domain/services/review-deadline.ts` — CREAR (N28-6b, aprobado: `computeReviewDeadline`)
  - `src/modules/evaluations/application/use-cases/assign-evaluators.use-case.ts` — MODIFICAR (N28-6b: usa `computeReviewDeadline`)
  - `src/modules/evaluations/evaluations.module.ts` — MODIFICAR (N28-6a: dependencias de la herencia; N28-6b: importa el módulo hoja)
  - `src/modules/reception/application/services/reception.service.ts` — MODIFICAR (N28-6b: gancho compartido y transacción)
  - `src/modules/reception/reception.module.ts` — MODIFICAR (N28-6b: importa el módulo hoja)
  - `src/modules/evaluations/application/use-cases/inherit-evaluators.use-case.ts` — MODIFICAR (N28-6b: `omissionReason` pasa a público para que la activación use la misma elegibilidad; registrado el 30/11/2026)
  - `src/modules/evaluations/infrastructure/adapters/mailer-notification.adapter.ts` — MODIFICAR (N28-6b, spec v1.7.9: `evaluatorProfile` opcional y sin la frase del perfil cuando falta; registrado el 30/11/2026)
  - `src/modules/evaluations/infrastructure/adapters/mailer-notification.adapter.spec.ts` — MODIFICAR (N28-6b: correo sin perfil y con perfil; registrado el 30/11/2026)
  - Pruebas unitarias — MODIFICAR (N28-6): `inherit-evaluators.use-case.spec.ts`, `version-subsanacion.service.spec.ts`, `cartas-firmadas.service.spec.ts`, `assign-evaluators.use-case.spec.ts`, `reassign-evaluator.use-case.spec.ts`, `evaluations-urgency.service.spec.ts`, `submit-peer-risk.spec.ts`, `meeting-typeorm.repository.spec.ts`, `reception.service.spec.ts`
  - `src/modules/evaluations/application/use-cases/activate-inherited-evaluators.use-case.spec.ts` — CREAR (N28-6b, autorizado por la usuaria el 30/11/2026)
  - `src/modules/evaluations/domain/services/review-deadline.spec.ts` — CREAR (N28-6b, autorizado por la usuaria el 30/11/2026)
  - `src/modules/evaluations/application/services/calls.service.spec.ts` — CREAR (N28-6a, autorizado por la usuaria el 30/11/2026)
  - `test/resolutions-herencia-evaluadores-v2.e2e-spec.ts` — CREAR (N28-6, autorizado por la usuaria el 30/11/2026; datos `ZZ_TEST_N28_6_`, 0 residuos)
  - `src/modules/evaluations/domain/enums/assignment-status.enum.ts` — MODIFICAR (N28-6a: función `assignmentStatusRejection`, para que `submit`, `submit-risk` y `reassign` den el mismo mensaje de rechazo de RF-14.13 sin repetirlo; registrado el 30/11/2026)
  - `src/modules/resolutions/application/services/resolutions.service.spec.ts` — MODIFICAR (N28-6a: pruebas de la ruta legacy tipo 2: el aviso de omitidos va después del commit y no se envía si el commit falla; registrado el 30/11/2026)
  - Prueba e2e del ciclo — CREAR (N28-8; nombre por confirmar en `test/`)
  - Frontend (repo aparte) — MODIFICAR (N28-7)
  - N28-6c-1, 6c-2, 6c-3, 6f, 6g y 6h (v1.7.12): los archivos de cada una están en su subtarea, arriba; los de CREAR requieren las autorizaciones allí indicadas.
- **Tests**: unitarios de N28-2 a N28-6; e2e de N28-8. Comandos del cierre: `npx tsc --noEmit`, `npm test`, `npx jest --config ./test/jest-e2e.json --forceExit --runInBand` (salida real).
- **Riesgos**: (1) backfill de N28-1 con 140 pares duplicados (RF-14.9); (2) el reset de N28-2 modifica hoy la versión anterior; (3) regla de M2 sin confirmar; (4) discrepancia 15 vs 30 días; (5) `addBusinessDays` propio en `protocol-deadline.service.ts` frente a AGENTS.md; (6) si N29 necesita varias observaciones por requisito, `observacion_origen_id` no basta (ver N29).
- **Dependencias**: TSK-015-N09 y TSK-015-N13 (hechas: carta firmada y v2.0 de RF-17.5). Comparte `cartas-firmadas.service.ts` con TSK-015-N27: hacerlas en secuencia.
- **Hecho cuando**: N28-1 a N28-8 cumplen su criterio; el e2e de N28-8 pasa con 0 residuos; la spec v1.7.0 y esta tarea están actualizadas; los comandos de cierre (tsc, npm test y e2e) se ejecutaron y su salida se reporta.

### Task TSK-015-N29 - [ ] DESCARTADA el 05/12/2026 por decisión de la usuaria (antes: PENDIENTE; SOLO DISEÑO; no implementar; spec-003 v1.7.0)
- **ID Único**: `TSK-015-N29`
- **Requisito Relacionado**: `RF-14.2`, `RF-14.3` (v1.7.0) y `RF-17.2` (Anexo 15). Depende de TSK-015-N28-4 (`observacion_origen_id`).
- **Descripción**: el evaluador marca a qué requisito se refiere cada observación. La marca es obligatoria solo si el dictamen es `APROBADO_CON_CONDICION`; la opción «general» existe para observaciones que no se refieren a un requisito. El sistema consolida las marcas y propone las solicitudes en M2; la Secretaría confirma o ajusta antes de crear la v2.0.
- **Análisis de impacto (Paso 0, punto 3; RF-14.9)**:
  - Hoy la observación es texto libre en `evaluacion.evaluaciones.observaciones` y un archivo (`ruta_informe_pdf`). Ninguna se vincula a un requisito. Hace falta un vínculo nuevo observación → requisito de la versión. **Propuesta**: tabla nueva `evaluacion.observacion_requisito` (N:M, `requisito_id` NULL = «general»), porque una observación puede referirse a varios requisitos. Cambiar el esquema requiere consulta previa (AGENTS.md); no se implementa en esta fase.
  - El resultado que dispara la marca es `evaluacion.evaluaciones.resultado_id` (1/2/3), que ya alimenta el cálculo del pleno (TSK-015-N27). La regla de N29 debe usar la misma función, sin duplicarla.
  - El archivo del informe (Anexo 9/10) no contiene las marcas; la consolidación debe leer la tabla nueva, no el PDF.
  - `evaluacion.convocatoria_protocolos.dictamen_observaciones` no se usa: hoy no hay dictamen del pleno registrado (RF-14.9).
  - `observacion_origen_id` de N28-4 apunta a esa tabla. Si la Secretaría prefiere una sola observación por solicitud, basta la columna; si no, la solicitud necesita su propia tabla de vínculos.
- **Sub-tema abierto**: «carta de respuesta» (archivo con `ANEXO_15`, respuestas por observación dentro del sistema, o eliminarla). Pendiente de la Secretaría.
- **Preguntas a la Secretaría**: si acepta que la marca del evaluador proponga las solicitudes (pendiente 17 de la Sección 9); la carta de respuesta (pendiente 18).
- **Archivos afectados**: ninguno (diseño). Cualquier implementación exige una tarea nueva.
- **Dependencias**: TSK-015-N28 (columnas) y TSK-015-N27 (cálculo del resultado).
- **Hecho cuando**: la usuaria aprueba el diseño (tabla, regla de obligatoriedad, opción «general» y carta de respuesta) y se abre la tarea de implementación.

### Task TSK-015-DT03 - [x] COMPLETADO (DT-03, gravedad alta, seguridad; rama fix/DT-03-clave-almacenamiento; commit de código b8eaff1)
- **ID Único**: `TSK-015-DT03`
- **Requisito Relacionado**: `RF-17.6`, subsección «Acceso a archivos por clave», reglas de registro y de descarga por id (spec-003 v1.7.19). Origen: `deuda-tecnica.md`, DT-03.
- **Descripción**: la subida acepta cualquier clave de almacenamiento. `ReceptionService.uploadDocument` guarda `dto.path` sin comprobar a qué protocolo pertenece, y `assertCanReadDocument` solo mira el protocolo de la fila; así un investigador registra la clave de otro protocolo y obtiene su URL de descarga.
- **Decisiones de la usuaria (05/12/2026)**:
  1. Guarda en `ReceptionService.uploadDocument`, después de cargar el protocolo; cubre las tres vías (investigador, Secretaría y carga masiva).
  2. `path` vacío → `400`. `parseStorageKey(path)` debe dar `REQUISITO` con el mismo `protocolId`; si trae versión, debe ser la versión activa. Si no → `400` «La clave del archivo no corresponde a este protocolo.», sin guardar nada.
  3. Carga masiva: un documento inválido rechaza el lote completo sin guardar nada.
  4. Descarga (`assertCanReadDocument`): sin `parseStorageKey`; se extrae el id con una expresión que acepta `protocols/N/…` y `/uploads/protocols/N/…`. Id distinto del protocolo de la fila → `404`. Sin ese formato (legacy sin `/`, `http…`) → como hoy.
  5. Datos de `ceish_db` medidos por la usuaria (05/12/2026), `recepcion.documentos.ruta`: 255 con formato requisito, 216 legacy sin `/`, 62 `/uploads/protocols/N/…`, 13 `protocols/N/vN.N/requirements/…`, 0 con ruta de otro protocolo.
  6. Fuera de alcance: `reportPath` de los evaluadores (DT-09), el `catch {}` de `reception.controller.ts:270-295` (DT-10) y la rama de co-investigador (N22b-2).
- **Archivos afectados**:
  - `src/shared/storage/domain/storage-key.ts` — `CREAR` (autorizado por la usuaria, rompe el ciclo reception ↔ storage-access). Recibe `parseStorageKey`, sus tipos (`StorageKeyRule`, `ParsedStorageKey`) y sus constantes, sin importar módulos de `src/modules`. Motivo medido: importar `parseStorageKey` desde la política en `reception.service.ts` cierra el ciclo `protocols.service → reception.service → storage-key-access.policy → protocols.service` y Nest no arranca («Nest can't resolve dependencies of the StorageKeyAccessPolicy (?, …)»).
  - `src/modules/reception/application/services/reception.service.ts` — `MODIFICAR` (guarda en `uploadDocument`; validación previa en `uploadMultipleDocuments`; importa desde `storage-key.ts`).
  - `src/modules/storage-access/application/storage-key-access.policy.ts` — `MODIFICAR` (reexporta `parseStorageKey` y sus tipos desde `storage-key.ts`, sin cambiar a quienes la importan; refuerzo de `assertCanReadDocument`).
  - `src/modules/reception/application/services/reception.service.spec.ts` y `src/modules/storage-access/application/storage-key-access.policy.spec.ts` — `MODIFICAR` (pruebas).
  - `test/ciclo-v2-completo.e2e-spec.ts` (DT-03 pasa a `it`; fixture `:570`), `test/storage-access.e2e-spec.ts` (fila con clave ajena → 404) — `MODIFICAR`.
  - Fixtures de ruta: `test/protocol-created-audit.e2e-spec.ts`, `test/protocol-thesis.e2e-spec.ts`, `test/reception-checklist-version.e2e-spec.ts`, `test/resolutions-requisitos-heredados-v2.e2e-spec.ts` — `MODIFICAR` (solo la ruta; lo que verifican no cambia).
- **Tests**: unitarias (clave de otro protocolo, `docEvaluacion` del mismo protocolo, `zz-test/…` y versión distinta → 400 sin guardar; requisito propio en v1 y v2 → se acepta; carga masiva con un documento ajeno → 400 sin guardar nada; descarga con ruta de otro protocolo → 404; `/uploads/…`, `vN.N` y legacy → permitida). E2E: DT-03 en verde y la fila con clave ajena en `storage-access`. Mutaciones: quitar la comparación de `protocolId`, aceptar cualquier regla, quitar el refuerzo de la descarga.
- **Hecho cuando**: las pruebas pasan dos veces, las mutaciones se detectan, tsc no empeora (2 errores preexistentes en `test/reception-checklist-version.e2e-spec.ts:328`) y DT-03 queda corregida en `deuda-tecnica.md`.
- **Resultados (05/12/2026, medidos)**:
  - **Verificación previa del frontend**: `protocolo.service.ts:219` genera `v${n}/` con `n` entero (`numeroVersionProtocolo`, `parseInt`). `parseStorageKey('protocols/5/v2/requirements/12/documento.pdf')` da `{"rule":"REQUISITO","protocolId":5,"version":2}`; `…/v2.0/requirements/…` da `PROTOCOLO_EVALUACION` (solo afecta a registros nuevos).
  - **Ciclo de importación**: con `parseStorageKey` importado desde la política, Nest no arranca («Nest can't resolve dependencies of the StorageKeyAccessPolicy (?, …)»). Tras moverlo a `src/shared/storage/domain/storage-key.ts`, `storage-access.e2e-spec.ts` arranca: 28/28 antes de añadir los casos nuevos.
  - **tsc**: los 2 errores preexistentes (`test/reception-checklist-version.e2e-spec.ts:328`, TS18048), sin errores nuevos.
  - **Unitarias** (`npx jest`, dos veces): `Test Suites: 88 passed, 88 total`, `Tests: 1342 passed, 1342 total` (línea base: 1322; +20 de esta tarea).
  - **E2E** (`--runInBand`, dos corridas de los seis specs; `ciclo-v2-completo` corrido dos veces más tras el último ajuste de la fixture):
    - `ciclo-v2-completo`: 51 passed, 2 todo (DT-03 ahora es `it` y pasa).
    - `storage-access`: 31 passed (28 + 3 nuevos).
    - `reception-checklist-version`: 13 passed. `resolutions-requisitos-heredados-v2`: 13 passed.
    - `protocol-thesis`: 14 passed, 1 failed. `protocol-created-audit`: 0 passed, 7 failed. **Todos** esos fallos son el `ABORT: falta E2E_TEST_ACCOUNTS_PASSWORD` del `beforeAll` (la variable no está en el entorno del agente; no se lee `.env`). **NO EJECUTADO**: las fixtures `protocol-created-audit:408` y `protocol-thesis:436`. Las corre la usuaria con la variable definida.
  - **Mutaciones** (revertidas editando; `git diff --stat` comprobado después de cada una):

    | Mutación | Qué se rompió | Prueba que falla | Resultado |
    |---|---|---|---|
    | M0: sin la guarda en `uploadDocument` (código anterior) | registro sin validar la clave | `DT-03: el investigador no puede registrar como documento propio la clave de almacenamiento de otro protocolo` (E2E, `-t "DT-03"`) | `Tests: 1 failed, 52 skipped, 53 total` |
    | M1: quitar `clave.protocolId !== protocolId` | clave de otro protocolo aceptada | `clave de otro protocolo → 400 y no guarda`, `clave de otro protocolo sin versión → 400 y no guarda`, `carga masiva con un documento ajeno → 400 y no guarda ninguno` | `Tests: 3 failed, 61 passed, 64 total` |
    | M2: quitar `clave.rule !== 'REQUISITO'` | cualquier regla aceptada | `clave docEvaluacion del mismo protocolo → 400 y no guarda`, `clave con la versión histórica v2.0 → 400 y no guarda` | `Tests: 2 failed, 62 passed, 64 total` |
    | M3: anular el refuerzo de `assertCanReadDocument` | descarga de una fila con ruta ajena | unitarias: las 3 de `ruta … de otro protocolo → 404 «Documento no encontrado.»` (`Tests: 3 failed, 91 passed, 94 total`); E2E: `TSK-015-DT03: fila con la clave de otro protocolo → 404 en download-url y view, sin firmar URL` | `Tests: 1 failed, 30 passed, 31 total` |

    Nota: el E2E DT-03 no detecta M1 por sí solo, porque su clave ajena (`protocols/N/v1/secreto.pdf`) está mal formada y la rechaza `parseStorageKey`; M1 lo detectan las unitarias.
  - **ESLint** (archivos cambiados, sin `--fix`): 0 errores. Queda 1 aviso, en `storage-key-access.policy.spec.ts:1` (directiva `eslint-disable` sin uso), idéntico en `dev`. `reception.controller.ts` no se tocó.
  - **NO EJECUTADO**: los controles de datos en `ceish_test_db` (residuos y convocatorias huérfanas; no hay credenciales sin leer `.env`) y la suite E2E completa (la corre la usuaria).
  - **Nota**: `storage-key.ts` importa `BadRequestException` de `@nestjs/common` para conservar el `400` actual de `parseStorageKey`; no importa nada de `src/modules`.

### Task TSK-015-DT02 - [x] COMPLETADO (DT-02, gravedad alta, integridad de la versión evaluada; rama fix/DT-02-validar-version-vigente; commit de código 3519d5e)
- **ID Único**: `TSK-015-DT02`
- **Requisito Relacionado**: `RF-14.7`, «Versión anterior inmutable también al validar» (spec-003 v1.7.20). Origen: `deuda-tecnica.md`, DT-02.
- **Descripción**: `ReceptionService.validateDocument` (`reception.service.ts:968-1045`) actualiza el requisito del documento (`:1024`) sin comprobar que pertenece a la versión vigente; solo rechaza la fila espejo (`:980-995`). Con la v2.0 vigente, validar un documento de la v1 cambia el checklist de la v1 (por ejemplo, de `RECHAZADO` a `APROBADO`). La guarda 409 de N28-3 está en `uploadDocument` (`:671-674`, `:684-695`) y en `updateRequirementStatus` (`:949-957`), pero no en la validación, que entra por `documentId`.
- **Decisiones de la usuaria (06/12/2026)**:
  1. Si el documento tiene `requirementId` y `requisito.versionId !== protocolo.versionActualId` → `409` con `MENSAJE_REQUISITO_OTRA_VERSION`, sin registrar la validación ni tocar el documento ni el requisito.
  2. La comparación va antes del chequeo de fila espejo. Fuente de verdad: `requisito.versionId`, igual que en `updateRequirementStatus`.
  3. Sin exención para los estados 19 a 21.
  4. Fuera de alcance: `DocumentsService.updateValidation` (`documents.service.ts:39-44`, sin llamadores); se registra como DT-11, gravedad baja.
- **Archivos afectados** (ninguno nuevo):
  - `src/modules/reception/application/services/reception.service.ts` — `MODIFICAR` (guarda en `validateDocument`).
  - `src/modules/reception/application/services/reception.service.spec.ts` — `MODIFICAR` (pruebas en `describe('validateDocument')`).
  - `test/ciclo-v2-completo.e2e-spec.ts` — `MODIFICAR` (DT-02 pasa de `it.failing` a `it`).
  - `specs/003-flujo-mvp/deuda-tecnica.md` — `MODIFICAR` (DT-02 cerrada, DT-11 nueva).
- **Tests**: unitarias (documento de la v1 en `RECHAZADO` con la v2 vigente → `ConflictException`, sin validación ni `update`; protocolo solo con v1 → valida; documento de la versión vigente → valida; la fila espejo conserva su 409 propio). E2E: DT-02 en verde. Mutaciones: quitar la comparación de versión (código anterior) y comparar contra la versión equivocada.
- **Hecho cuando**: las pruebas pasan dos veces, las mutaciones se detectan, tsc no empeora (2 errores preexistentes en `test/reception-checklist-version.e2e-spec.ts:328`) y DT-02 queda cerrada en `deuda-tecnica.md`.
- **Resultados (06/12/2026, medidos)**:
  - **tsc**: los 2 errores preexistentes (`test/reception-checklist-version.e2e-spec.ts:328`, TS18048), sin errores nuevos (dos veces).
  - **Unitarias** (`npx jest`, dos veces): `Test Suites: 88 passed, 88 total`, `Tests: 1345 passed, 1345 total` (línea base: 1342; +3 de esta tarea). `npx jest src/modules/reception`: 67 passed (línea base 64). La prueba existente de la fila espejo ahora comprueba además su mensaje propio.
  - **E2E** (`--runInBand`, un proceso a la vez):
    - `ciclo-v2-completo`: 4 corridas en la rama. Corridas 1, 3 y 4: `51 passed, 0 failed, 2 todo`; DT-02 es `it` y pasa en las cuatro. Corrida 2: `50 passed, 1 failed, 2 todo`; falló por timeout de 120 s `un evaluador que pierde el rol entre la copia y la activación se archiva y no se activa` (288 s; en las otras corridas tardó 13,0 s, 12,5 s y 15,9 s). Esa prueba no valida documentos de otra versión. **No se declara preexistente**: la comparación en `dev` quedó incompleta. Corrida 1 en `dev` (`b46f17b`): `51 passed, 0 failed, 2 todo`, la misma prueba en 11,2 s. La corrida 2 en `dev` quedó colgada horas y el sistema la detuvo por falta de memoria; su resultado (33 passed, 18 failed, 13 de ellos `401 Unauthorized` por el JWT vencido) no sirve como comparación.
    - `reception-checklist-version`: `13 passed, 0 failed` (dos veces).
    - Ninguno de los dos specs usa `E2E_TEST_ACCOUNTS_PASSWORD` (no estaba definida en el entorno del agente).
  - **Mutaciones** (revertidas editando; `git diff --stat` comprobado después de cada una):

    | Mutación | Qué se rompió | Prueba que falla | Resultado |
    |---|---|---|---|
    | M1: sin la comparación de versión (código anterior) | validar un documento de la v1 con la v2 vigente cambia el requisito | unitaria `validar con la v2 vigente un documento de la v1 en RECHAZADO responde 409 y no toca nada`; E2E `DT-02: validar en la v2.0 un documento de la v1 no modifica el checklist de la v1` (`-t "DT-02"`) | unitarias `Tests: 1 failed, 66 passed, 67 total`; E2E `1 failed, 52 skipped, 53 total` |
    | M2: comparar `requisito.versionId` con `document.versionId` (versión equivocada) | la guarda no salta nunca para un documento de la v1 | las mismas dos | unitarias `Tests: 1 failed, 66 passed, 67 total`; E2E `1 failed, 52 skipped, 53 total` |

  - **ESLint** (los tres archivos de código y pruebas, sin `--fix`): 0 problemas.
  - **NO EJECUTADO**: los controles de datos en `ceish_test_db` (residuos y convocatorias huérfanas; no hay credenciales sin leer `.env`). Es relevante por la corrida 2 en `dev`, que se detuvo con fallos a mitad de camino. Tampoco se ejecutaron la segunda corrida válida de `ciclo-v2-completo` en `dev` ni la suite E2E completa (la corre la usuaria).

### Task TSK-015-DT09 - [x] COMPLETADO (DT-09, gravedad alta, seguridad; rama fix/DT-09-report-path; commit de código 3947932)
- **ID Único**: `TSK-015-DT09`
- **Requisito Relacionado**: `RF-17.6`, subsección «Acceso a archivos por clave», regla del informe del evaluador (spec-003 v1.7.21). Origen: `deuda-tecnica.md`, DT-09.
- **Descripción**: `reportPath` de `SubmitEvaluationDto` y de `SubmitPeerRiskDto` se guarda sin comprobar a qué protocolo pertenece (`evaluations.service.ts:496`, `:517`, `:723`, `:755`, `:1290`), y `createResolution` (`resolutions.service.ts:135-152`) lo descarga y lo adjunta al correo de la resolución. Un evaluador asignado a dos protocolos podría hacer que el informe de uno llegue al investigador del otro.
- **Decisiones de la usuaria (07/12/2026)**:
  1. Guarda al recibir en dos puntos: `submitEvaluation` (cubre `:496`, `:517`, `:723`, `:755`) y el camino canónico de `submitPeerRiskLevel` (`:1290`). Si viene `reportPath`, `parseStorageKey(reportPath)` debe dar `rule === 'PROTOCOLO_EVALUACION'` y `protocolId` igual al protocolo de la asignación (ya cargado en memoria). Si no → `400` «La clave del informe no corresponde a este protocolo.», sin guardar nada. Un borrador sin `reportPath` sigue permitido.
  2. Si la guarda es igual en los dos puntos, una sola función privada en `evaluations.service.ts`. Sin archivos nuevos.
  3. El camino legacy de `submitPeerRiskLevel` (`:1558`, `asignaciones_pares_riesgo`) no se toca; se retira en una tarea posterior (DT-13).
  4. Guarda al leer en `createResolution`: antes de descargar, si la ruta nombra otro protocolo (`protocols/N/…` o `/uploads/protocols/N/…`), no se adjunta y se registra un aviso en el log. Las rutas legacy sin `/` y `http…` siguen como hoy. Sin `parseStorageKey`; se reutiliza la extracción del id de DT-03 (`protocoloDeRuta`, hoy privada en `storage-key-access.policy.ts`) sin duplicar la expresión.
  5. Datos de `ceish_db` medidos por la usuaria (07/12/2026, solo lectura): `evaluaciones` 47 `docEvaluacion` y 1 legacy sin `/`; `asignaciones_evaluacion` 47 y 1; `propuestas_riesgo` 15; `asignaciones_pares_riesgo` 22. Ninguna ruta apunta a otro protocolo. Camino legacy: último envío en septiembre de 2026; canónico desde octubre de 2026.
  6. Fuera de alcance, se registran en `deuda-tecnica.md`: DT-12 (`getObservationsForInvestigator` devuelve `reportPath` al investigador) y DT-13 (retirar el camino legacy de propuestas de riesgo).
- **Archivos afectados** (ninguno nuevo):
  - `src/shared/storage/domain/storage-key.ts` — `MODIFICAR` (recibe y exporta `protocoloDeRuta` y su expresión, movidas sin cambios desde la política; `resolutions.service.ts` no puede importar la política, que ya importa `canReadResolution` de `resolutions.service.ts`).
  - `src/modules/storage-access/application/storage-key-access.policy.ts` — `MODIFICAR` (importa `protocoloDeRuta` desde `storage-key.ts`; sin cambio de regla).
  - `src/modules/evaluations/application/services/evaluations.service.ts` — `MODIFICAR` (función privada de la guarda; llamada en `submitEvaluation` y en el camino canónico de `submitPeerRiskLevel`).
  - `src/modules/resolutions/application/services/resolutions.service.ts` — `MODIFICAR` (guarda al leer en `createResolution`).
  - `src/modules/evaluations/application/services/evaluations-urgency.service.spec.ts`, `src/modules/evaluations/application/services/submit-peer-risk.spec.ts`, `src/modules/resolutions/application/services/resolutions.service.spec.ts` — `MODIFICAR` (pruebas).
  - `test/ciclo-v2-completo.e2e-spec.ts` — `MODIFICAR` (caso nuevo en «datos límite»; la fixture `dictaminar` pasa de `zz/…` a la clave `docEvaluacion` del protocolo de la asignación).
  - `test/real-db-evaluations.e2e-spec.ts` — `MODIFICAR` (fixtures `/storage/evaluaciones/…` → clave `docEvaluacion` del mismo protocolo; lo que verifican no cambia).
  - `specs/003-flujo-mvp/deuda-tecnica.md` — `MODIFICAR` (DT-09 cerrada, DT-12 y DT-13 nuevas).
- **Tests**: unitarias (`submitEvaluation` y `submitPeerRiskLevel` canónico con clave de otro protocolo → 400 sin guardar; clave de requisito del mismo protocolo → 400; clave `docEvaluacion` propia → se acepta; borrador sin `reportPath` → sigue funcionando; `createResolution` con ruta de otro protocolo → no se adjunta y el correo sale igual; ruta legacy sin `/` → como hoy). E2E: en `ciclo-v2-completo`, «datos límite», un evaluador asignado a dos protocolos envía el dictamen de uno con la clave del otro → 400 y sin evaluación. Mutaciones: quitar la comparación de `protocolId`, aceptar cualquier regla, quitar la guarda de lectura.
- **Hecho cuando**: las pruebas pasan dos veces, las mutaciones se detectan, tsc no empeora (2 errores preexistentes en `test/reception-checklist-version.e2e-spec.ts:328`), ESLint no empeora en ningún archivo tocado y DT-09 queda cerrada en `deuda-tecnica.md`.
- **Resultados (07/12/2026, medidos)**:
  - **tsc** (dos veces): los 2 errores preexistentes (`test/reception-checklist-version.e2e-spec.ts:328`, TS18048), sin errores nuevos.
  - **Unitarias** (`npx jest`, dos veces): `Test Suites: 88 passed, 88 total`, `Tests: 1368 passed, 1368 total` (línea base: 1345; +23 de esta tarea: 9 en `evaluations-urgency.service.spec.ts`, 8 en `submit-peer-risk.spec.ts`, 6 en `resolutions.service.spec.ts`). La fixture `path/to/report.pdf` de `submit-peer-risk.spec.ts` pasa a `protocols/50/docEvaluacion/report.pdf` (lo que verifica no cambia).
  - **E2E** (`--runInBand`, dos corridas, un proceso a la vez):
    - `ciclo-v2-completo`: `52 passed, 2 todo` las dos veces (línea base 51; +1, el caso DT-09). La fixture `dictaminar` pasa de `zz/<uuid>.pdf` a `protocols/<protocolo de la asignación>/docEvaluacion/<uuid>.pdf`.
    - `real-db-evaluations`: `61 passed` las dos veces. Fixtures `/storage/evaluaciones/informe.pdf` y `/storage/evaluaciones/informe-980.pdf` → `protocols/991/docEvaluacion/informe.pdf` y `protocols/980/docEvaluacion/informe-980.pdf` (la barra inicial la rechaza `parseStorageKey`).
    - Ninguno de los dos specs usa `E2E_TEST_ACCOUNTS_PASSWORD`.
  - **Mutaciones** (revertidas editando; `git diff --stat` comprobado después de cada una):

    | Mutación | Qué se rompió | Prueba que falla | Resultado |
    |---|---|---|---|
    | M1: quitar `protocolId === undefined \|\| clave.protocolId !== protocolId` | clave `docEvaluacion` de otro protocolo aceptada | unitarias: `envío con clave de docEvaluacion de otro protocolo → 400 sin guardar nada`, `borrador con clave de otro protocolo → 400 sin guardar nada`, `clave de docEvaluacion de otro protocolo → 400 sin registrar la propuesta`; E2E: `DT-09: un evaluador asignado a dos protocolos no puede enviar el dictamen de uno con la clave del informe del otro` (`-t "DT-09"`) | unitarias `Tests: 3 failed, 65 passed, 68 total`; E2E `Tests: 1 failed, 53 skipped, 54 total` |
    | M2: quitar `clave.rule !== 'PROTOCOLO_EVALUACION'` | cualquier regla aceptada | `envío con clave de requisito del mismo protocolo → 400 sin guardar nada`, `envío con clave de requisito versionado del mismo protocolo → 400 sin guardar nada`, `clave de requisito del mismo protocolo → 400 sin registrar la propuesta`, `clave de resolución del mismo protocolo → 400 sin registrar la propuesta` | `Tests: 4 failed, 64 passed, 68 total` |
    | M3: anular la guarda de lectura de `createResolution` (`false && …`, equivale al código anterior) | informe de otro protocolo descargado y adjuntado | `ruta que nombra otro protocolo → no se descarga ni se adjunta, se avisa en el log y el correo sale igual`, `solo se omite el informe ajeno; el del mismo protocolo se adjunta` | `Tests: 2 failed, 18 passed, 20 total` |

  - **ESLint** (archivos cambiados, sin `--fix`), comparado con `dev` por `--stdin`: `resolutions.service.ts` 26 errores en la rama y 26 en `dev`; `resolutions.service.spec.ts` 11 avisos en la rama y 11 en `dev`; los otros siete archivos, 0 en los dos. La guarda de lectura usa `protocol.id` (tipado) y no `dto.protocolId` (`any`) para no sumar errores.
  - **Notas**: `protocoloDeRuta` se movió sin cambios a `src/shared/storage/domain/storage-key.ts` (exportada); la política la importa desde allí. Por lectura del código (sin prueba): un `reportPath` solo con espacios en un borrador se rechaza ahora con el 400 nuevo (`parseStorageKey` da `rule: null`); antes se guardaba.
  - **NO EJECUTADO**: los controles de datos en `ceish_test_db` (residuos y convocatorias huérfanas; no hay credenciales sin leer `.env`) y la suite E2E completa (la corre la usuaria).

### Task TSK-015-DT09b - [x] COMPLETADO (regresión de TSK-015-DT09: borrador del dictamen rechazado; rama fix/evaluations-borrador-sin-clave desde dev d673de2; commit de código 95c7c24)
- **ID Único**: `TSK-015-DT09b`
- **Requisito Relacionado**: `RF-17.6`, regla del informe del evaluador, viñeta «Borrador» (spec-003 v1.7.41, decisión 68).
- **Regresión**: desde `3947932` (TSK-015-DT09) `assertReportPathOfProtocol` se llama en `submitEvaluation` también con `isDraft = true`. El frontend guarda el borrador del Anexo 9 con `reportPath: "draft"` (`evaluation-form.page.ts`), `parseStorageKey("draft")` no da `PROTOCOLO_EVALUACION` y `POST /evaluations/submit` responde `400` «La clave del informe no corresponde a este protocolo.» en cualquier protocolo. Antes de `3947932` el borrador se aceptaba y guardaba el texto literal `"draft"` en `ruta_informe_pdf` de `evaluacion.evaluaciones` y de `evaluacion.asignaciones_evaluacion`. No se detectó porque la prueba unitaria `borrador con clave de otro protocolo → 400 sin guardar nada` fijaba la validación en borradores y ninguna prueba enviaba un borrador con `"draft"` (la unitaria del borrador lo envía sin `reportPath`; la E2E de `resolutions-herencia-evaluadores-v2` tampoco lo envía).
- **Decisiones de la usuaria (16/12/2026)**:
  1. Con `isDraft = true` no se valida `reportPath`.
  2. El borrador no escribe `ruta_informe_pdf` (ni en la evaluación ni en la asignación): queda la ruta que ya hubiera; nunca se guarda `"draft"`. Lo que lee esa columna (`createResolution`, `getObservationsForInvestigator`) solo usa asignaciones completadas, cuya ruta escribe el envío definitivo.
  3. Con `isDraft` ausente o `false`, la validación no cambia (clave `PROTOCOLO_EVALUACION` del protocolo de la asignación; sin `reportPath`, el `400` propio).
  4. El frontend no cambia.
- **Archivos afectados** (ninguno nuevo):
  - `src/modules/evaluations/application/services/evaluations.service.ts` — `MODIFICAR` (`submitEvaluation`: la guarda solo en el envío definitivo; el borrador no escribe `reportPath`).
  - `src/modules/evaluations/application/services/evaluations-urgency.service.spec.ts` — `MODIFICAR` (la unitaria del borrador con clave ajena pasa a esperar que se acepte sin escribir la ruta).
  - `test/real-db-evaluations.e2e-spec.ts` — `MODIFICAR` (describe nuevo con AppModule real sobre `ceish_test_db`).
- **Tests**: E2E: borrador con `reportPath: "draft"` → 2xx, el borrador queda guardado y `ruta_informe_pdf` no es `"draft"`; envío definitivo con `"draft"` o con la clave de otro protocolo → 400 sin cambios; envío definitivo válido → 2xx. Mutaciones: volver a validar la clave en borradores; quitar la validación en el envío definitivo.
- **Hecho cuando**: las pruebas pasan, las mutaciones se detectan, tsc no empeora (2 errores de DT-31), ESLint no empeora; real-db-evaluations, presidente-assignment, evaluations-contract, risk-designation y peer-risk-concurrency pasan dos veces (DT-32/DT-33); residuos 0 y convocatorias huérfanas sin cambio.
- **Resultados (16/12/2026, medidos)**: commits `e6451ec` (spec v1.7.41 y esta tarea), `95c7c24` (código y pruebas).
  - **Cambio**: en `submitEvaluation`, `assertReportPathOfProtocol` solo con `!dto.isDraft`; la evaluación del borrador guarda `existingEvaluation?.reportPath` (NULL en el primero) y la asignación del borrador ya no recibe `reportPath` (el spread conserva la suya). Sin archivos ni símbolos exportados nuevos.
  - **Pruebas**: unitarias en `evaluations-urgency.service.spec.ts`: `borrador con clave de otro protocolo → 400 sin guardar nada` se reemplaza por `TSK-015-DT09b: borrador con el marcador "draft" del frontend → se acepta sin escribir la ruta`, `TSK-015-DT09b: borrador con clave de otro protocolo → se acepta sin escribir la ruta` y `TSK-015-DT09b: borrador sobre una evaluación con ruta → conserva la ruta anterior`; `su propia clave docEvaluacion → se acepta y se guarda en la evaluación y la asignación` pasa a envío definitivo. E2E nuevas en `real-db-evaluations`, describe «17. TSK-015-DT09b» (AppModule real, `ceish_test_db`, protocolo/versión 985, asignación 9851): 17a borrador con `"draft"` → 201, evaluación guardada con `ruta_informe_pdf` NULL, asignación en 6 con ruta NULL y `checklist-details` con `hasDraft: true`; 17b (×2) envío definitivo con `"draft"` o con `protocols/986/docEvaluacion/x.pdf` → 400 «La clave del informe no corresponde a este protocolo.» sin cambiar el borrador; 17c envío definitivo con `protocols/985/docEvaluacion/informe-dt09b.pdf` → 201, asignación en 7 y ruta guardada.
  - **tsc** (2 pasadas): solo los 2 errores de DT-31 (`test/reception-checklist-version.e2e-spec.ts(328,33)` y `(328,37)`).
  - **Unitarias** (2 pasadas): `Test Suites: 94 passed, 94 total`; `Tests: 1557 passed, 1557 total` (línea base 1555; +2: 3 casos nuevos por 1 retirado).
  - **E2E** (`--runInBand`, una suite a la vez, 2 pasadas con los mismos totales): real-db-evaluations 65/65 (línea base 61; +4), presidente-assignment 30/30, evaluations-contract 31/31, risk-designation 8/8, peer-risk-concurrency 3/3. Una primera tanda se cortó al cerrarse la sesión tras 3 suites (65, 30 y 31, todas en verde); se descartó y se repitieron las dos pasadas completas.
  - **ESLint** (3 archivos tocados, sin `--fix`): 0 errores, 0 advertencias, 2 pasadas.
  - **ceish_test_db** (`docker exec ceish_postgres psql`, `current_database()` = `ceish_test_db`): protocolo 985, asignaciones 9851/versión 985 y evaluaciones de 9851: 0; protocolos `ZZ_TEST_%` 0; convocatorias huérfanas 57 (igual).
  - **Mutaciones** (revertidas editando; `git diff --stat` después de cada reversión: `4 files changed, 214 insertions(+), 17 deletions(-)`, igual que antes; incluye `skills-lock.json`, que no es de esta tarea):

    | Mutación | Qué se rompió | Prueba que falla | Resultado |
    |---|---|---|---|
    | M1: `if (true)` en lugar de `if (!dto.isDraft)` (código de `3947932`: validar también en borradores) | borrador con `"draft"` → 400 | E2E `17a. Borrador con reportPath "draft" → 201; …` (y los dos 17b en cascada: sin evaluación guardada); unitarias `TSK-015-DT09b: borrador con …` (las 3) | E2E `Tests: 3 failed, 61 skipped, 1 passed, 65 total`; unitarias `Tests: 3 failed, 30 passed, 33 total` |
    | M2: `if (false)` (sin validación en el envío definitivo) | envío definitivo con `"draft"` o clave ajena aceptado | E2E `17b. Envío definitivo con el marcador "draft" → 400 …` y `17b. … con la clave de otro protocolo → 400 …` (17c en cascada: la asignación ya quedó en 7); unitarias `envío con clave de … → 400 sin guardar nada` (las 5) | E2E `Tests: 3 failed, 61 skipped, 1 passed, 65 total`; unitarias `Tests: 5 failed, 28 passed, 33 total` |
    | M3: el borrador escribe `dto.reportPath` en la evaluación y en la asignación (comportamiento previo a `3947932`) | se guarda `"draft"` en `ruta_informe_pdf` | E2E `17a` (y los dos 17b en cascada); unitarias `TSK-015-DT09b: borrador con …` (las 3) | E2E `Tests: 3 failed, 61 skipped, 1 passed, 65 total`; unitarias `Tests: 3 failed, 30 passed, 33 total` |

  - **Nota (D2)**: `submitEvaluation` no comprueba que el PDF exista en storage, ni antes ni ahora (esa comprobación, `verificarPdfSubido`, está solo en `submit-follow-up-review.use-case.ts`, Anexo 19). El envío definitivo sigue validando solo la clave; no se agregó la comprobación de existencia.
  - **NO EJECUTADO**: la suite E2E completa (la corre la usuaria).

### Task TSK-015-DT14 - [x] COMPLETADO (DT-14, gravedad alta, conflicto de interés en la asignación inicial; rama fix/DT-14-conflicto-interes-asignacion; commit de código 892867c)
- **ID Único**: `TSK-015-DT14`
- **Requisito Relacionado**: `RF-14.16` (spec-003 v1.7.22). Amplía H5 (RF-14.14, hallazgo 17). Origen: `deuda-tecnica.md`, DT-14 (prueba `it.failing` de TSK-015-N30).
- **Descripción**: `AssignEvaluatorsUseCase` (`POST /evaluations/assign` y la vía vieja `assign-peer-evaluators`, que delega en él por `evaluator-assignment-adapter.service.ts:32-38`) no llama a `ConflictOfInterestService`: se puede asignar como evaluador a un integrante del equipo investigador del protocolo. Medido en N30: 201 y 2 asignaciones con el co-investigador.
- **Decisiones de la usuaria (07/12/2026)**:
  1. Guarda en `AssignEvaluatorsUseCase.execute`, después de la composición y la elegibilidad (los 400) y antes de `createAssignmentsForActiveVersion`, fuera de la transacción (opción A).
  2. Solo bloquea el conflicto crítico de `checkConflict` (equipo de investigación). El institucional no bloquea y la respuesta 201 no cambia.
  3. Además, bloquea si el evaluador es `protocolos.investigador_principal_id`, aunque no tenga fila en `protocolo_investigadores` (criterio de `replenish-evaluator.use-case.ts:102`). El id se lee con `findReplenishmentContext` del repositorio, ya existente (sin transacción, sin bloqueo), añadido al `Pick` de `AssignEvaluatorsRepository`; no se crea un método nuevo.
  4. `409` que nombra a todos los evaluadores en conflicto: «El evaluador con ID X forma parte del equipo investigador del protocolo.» o «Los evaluadores con ID X, Y forman parte del equipo investigador del protocolo.». Sin asignaciones. El texto se escribe en el caso de uso; no se importa `EXCLUSION_MESSAGES` de la reposición (ciclo de archivos: la reposición ya importa valores de la asignación).
  5. Inyección: `ConflictOfInterestService` (ya registrado en `evaluations.module.ts:116`) se añade a la fábrica de `AssignEvaluatorsUseCase` (`evaluations.module.ts:161-177`); en el caso de uso se tipa como `Pick<ConflictOfInterestService, 'checkConflict'>` con `import type`, igual que la reposición. Sin cambios en `imports` del módulo ni `forwardRef`.
  6. Fuera de alcance: la reasignación (DT-20, alta, en `deuda-tecnica.md`); `EvaluationsService.assignPeerEvaluators` (sin llamadores), `calls.service.ts` y `CreateMeetingUseCase` no se tocan.
  7. Datos de `ceish_db` medidos por la usuaria (07/12/2026, solo lectura): 0 asignaciones activas con conflicto; 0 investigadores principales sin fila en el equipo; `protocolo_investigadores` solo tiene filas `PRINCIPAL` (148), todas con usuario.
- **Archivos afectados** (ninguno nuevo):
  - `src/modules/evaluations/application/use-cases/assign-evaluators.use-case.ts` — `MODIFICAR` (dependencia nueva en el constructor, `findReplenishmentContext` en el `Pick` del repositorio y la guarda).
  - `src/modules/evaluations/evaluations.module.ts` — `MODIFICAR` (fábrica de `AssignEvaluatorsUseCase`).
  - `src/modules/evaluations/application/use-cases/assign-evaluators.use-case.spec.ts` — `MODIFICAR` (constructor y pruebas nuevas).
  - `test/evaluations-assignment.e2e-spec.ts` — `MODIFICAR` (solo el constructor y el mock del repositorio).
  - `test/ciclo-v1-completo.e2e-spec.ts` — `MODIFICAR` (`it.failing` DT-14 → `it`; la misma prueba por `assign-peer-evaluators`).
  - `specs/003-flujo-mvp/deuda-tecnica.md` — `MODIFICAR` (DT-14 cerrada, DT-20 nueva).
- **Tests**: unitarias (conflicto crítico → 409 con el ID y sin `createAssignmentsForActiveVersion`; dos en conflicto → 409 que nombra a los dos; investigador principal sin fila → 409; conflicto institucional → la asignación sigue; un 400 de composición o elegibilidad sale antes que el conflicto; `checkConflict` se llama con `(protocolId, evaluatorId)` por cada evaluador). E2E: DT-14 de `ciclo-v1-completo` pasa a `it` (409 y 0 asignaciones) y la misma prueba por `assign-peer-evaluators`. Mutaciones: quitar la guarda (código anterior), bloquear también el institucional, quitar la revisión del investigador principal.
- **Hecho cuando**: las pruebas pasan dos veces, las mutaciones se detectan, tsc no empeora (2 errores preexistentes en `test/reception-checklist-version.e2e-spec.ts:328`), `presidente-assignment` sigue con los mismos 13 fallos de DT-19, ESLint no empeora en ningún archivo tocado y DT-14 queda cerrada en `deuda-tecnica.md`.
- **Resultados (07/12/2026, medidos)**:
  - **tsc** (dos veces): los 2 errores preexistentes (`test/reception-checklist-version.e2e-spec.ts:328`, TS18048), sin errores nuevos.
  - **Unitarias** (`npx jest`, dos veces): `Test Suites: 88 passed, 88 total`, `Tests: 1374 passed, 1374 total` (línea base: 1368; +6 de esta tarea, `DT14-U-01` a `DT14-U-06` en `assign-evaluators.use-case.spec.ts`, que pasa de 21 a 27).
  - **E2E** (`--runInBand`, dos corridas, un proceso a la vez):
    - `ciclo-v1-completo`: `1 todo, 54 passed, 55 total` las dos veces (línea base: `1 todo, 53 passed, 54 total`). El DT-14 pasa de `it.failing` a `it` y afirma además el mensaje; +1 por la misma prueba por `assign-peer-evaluators`.
    - `evaluations-assignment`: `4 passed, 4 total` las dos veces (solo cambian el constructor y el mock de `findReplenishmentContext`).
    - `ciclo-v2-completo`: `2 todo, 52 passed, 54 total` las dos veces, igual que la línea base.
    - `presidente-assignment` (DT-19): `13 failed, 17 passed, 30 total` en las dos corridas de la rama y en una corrida en `dev` (con `892867c` ya hecho y la rama cambiada a `dev`). Los 13 nombres que fallan son idénticos en las tres corridas (comparados con `diff` sobre la salida `--json`). Ningún mensaje de fallo menciona el 409 nuevo.
    - Ninguno de estos specs pidió `E2E_TEST_ACCOUNTS_PASSWORD`.
  - **Mutaciones** (revertidas editando; `git diff --stat` del caso de uso volvió a `47 insertions, 2 deletions` después de cada una):

    | Mutación | Qué se rompió | Prueba que falla | Resultado |
    |---|---|---|---|
    | M1: quitar la guarda (`if (Date.now() < 0) await this.rejectResearchTeamMembers(…)`, equivale al código anterior) | se asigna al equipo investigador y al investigador principal | unitarias: `DT14-U-01: un integrante del equipo → 409 con su ID y sin crear asignaciones`, `DT14-U-02: dos en conflicto → 409 que nombra a los dos, en el orden enviado`, `DT14-U-03: el investigador principal sin fila en el equipo → 409`, `DT14-U-06: checkConflict se llama con (protocolId, evaluatorId) por cada evaluador`; E2E (`-t "DT-14"`): `DT-14: asignar como evaluador al co-investigador del mismo protocolo responde 409 sin crear asignaciones`, `DT-14: la vía vieja assign-peer-evaluators también responde 409 sin crear asignaciones` | unitarias `Tests: 4 failed, 23 passed, 27 total`; E2E `Tests: 2 failed, 53 skipped, 55 total` |
    | M2: bloquear también el institucional (`conflict.hasConflict` sin `&& conflict.critical`) | un conflicto institucional da 409 | `DT14-U-04: un conflicto institucional no bloquea: la asignación sigue como hoy` | `Tests: 1 failed, 26 passed, 27 total` |
    | M3: quitar la revisión del investigador principal (`false \|\|` en lugar de `evaluatorId === principalInvestigatorId \|\|`) | el investigador principal sin fila en el equipo se asigna | `DT14-U-03: el investigador principal sin fila en el equipo → 409` | `Tests: 1 failed, 26 passed, 27 total` |

  - **ESLint** (archivos cambiados, sin `--fix`): `assign-evaluators.use-case.ts`, `assign-evaluators.use-case.spec.ts`, `evaluations.module.ts`, `test/ciclo-v1-completo.e2e-spec.ts` y `test/evaluations-assignment.e2e-spec.ts`: 0 errores y 0 avisos (en el Paso 0, los cuatro primeros también daban 0).
  - **Notas**: `checkConflict` se llama para todos los evaluadores, también para el investigador principal; el id del principal se lee una vez con `findReplenishmentContext` sin transacción. Sin archivos nuevos ni símbolos exportados nuevos; el método `rejectResearchTeamMembers` es privado. El `import type` de `ConflictOfInterestService` desaparece al compilar, así que no hay ciclo de archivos.
  - **NO EJECUTADO**: los controles de datos en `ceish_test_db` (residuos y convocatorias huérfanas; no hay credenciales sin leer `.env`) y la suite E2E completa (la corre la usuaria).

### Task TSK-015-DT15 - [x] COMPLETADO (DT-15, gravedad alta, riesgo designado antes de EVALUADO y de la carta; rama fix/DT-15-riesgo-antes-de-evaluado; commit de código ac76ed6)
- **ID Único**: `TSK-015-DT15`
- **Requisito Relacionado**: `RF-14.17` (spec-003 v1.7.23), que aplica `RF-12.4` de `specs/002-flujo-mvp/spec.md` (línea 107; criterio EARS 4, línea 190). Origen: `deuda-tecnica.md`, DT-15 (dos pruebas `it.failing` de TSK-015-N30).
- **Descripción**: sin riesgo designado (`nivel_riesgo_confirmado = false`), el último `POST /evaluations/submit` pasa el protocolo a EVALUADO (14) (`evaluations.service.ts:805`, solo con `calcularResultadoPleno`) y la carta firmada lo aprueba (`cartas-firmadas.service.ts`, `assertCartaAplicable` y `resultadoParaCarta` no miran el riesgo). La regla ya existe en `SubmitEvaluationUseCase.isCompletion100PercentByProtocolId` (`submit-evaluation.use-case.ts:24-58`), pero solo la usan `completion-status` y `recalculate-status`.
- **Decisiones de la usuaria (07/12/2026)**:
  1. Dictamen: el protocolo pasa a EVALUADO solo si `calculo.estado === 'CALCULADO' && protocol.isRiskLevelDesignated`. Sin riesgo, el dictamen se guarda y responde 201 como hoy, pero el protocolo no avanza. `protocol` ya está cargado; sin consultas nuevas.
  2. Carta: `p.nivel_riesgo_confirmado` en el `SELECT` de `cargarContexto` (que ya une `public.protocolos`), el campo en `ContextoCarta` y la comprobación en `assertCartaAplicable`. Sin riesgo → `409` «No se puede registrar la carta: el nivel de riesgo aún no ha sido designado.». Cubre `solicitarSubida` y `registrar`.
  3. Retroceso 14 → 13: una prueba confirma que, tras la corrección, no se llega a EVALUADO sin riesgo y que una propuesta de riesgo posterior no devuelve el protocolo a 13; si el escenario es inalcanzable, la prueba documenta por qué.
  4. v2 (N28-6h): el riesgo vive en el protocolo y la v2 lo hereda; se confirma con `ciclo-v2-completo`.
  5. Fuera de alcance: `POST /resolutions` legacy (`resolutions.service.ts:98`) tampoco exige el riesgo; se registra como DT-21 (media), ligado a su retiro en TSK-015-N18, sin tocarlo.
  6. Datos de `ceish_db` medidos por la usuaria (07/12/2026, solo lectura): 0 protocolos en estado 14 o superior (sin contar el 16) con `nivel_riesgo_confirmado = false`. No hace falta reparar datos.
- **Archivos afectados** (ninguno nuevo):
  - `src/modules/evaluations/application/services/evaluations.service.ts` — `MODIFICAR` (condición del paso a 14 en `submitEvaluation`).
  - `src/modules/resolutions/application/services/cartas-firmadas.service.ts` — `MODIFICAR` (`ContextoCarta`, `cargarContexto`, `assertCartaAplicable`).
  - `src/modules/evaluations/application/services/evaluations-urgency.service.spec.ts` — `MODIFICAR` (pruebas del paso a 14).
  - `src/modules/resolutions/application/services/cartas-firmadas.service.spec.ts` — `MODIFICAR` (fixture con el riesgo y pruebas de la guarda).
  - `test/ciclo-v1-completo.e2e-spec.ts` — `MODIFICAR` (los dos `it.failing` DT-15 → `it`; prueba del retroceso 14 → 13).
  - Fixtures de `test/ciclo-v2-completo.e2e-spec.ts`, `test/cartas-firmadas.e2e-spec.ts` y `test/cartas-firmadas-solicitudes.e2e-spec.ts` — `MODIFICAR` solo si llegan a la carta sin riesgo designado (se designa, sin cambiar lo que prueban).
  - `specs/003-flujo-mvp/deuda-tecnica.md` — `MODIFICAR` (DT-15 cerrada, DT-21 nueva).
- **Tests**: unitarias (último dictamen con el pleno calculado y sin riesgo → no pasa a 14 y el dictamen se guarda; con riesgo → pasa a 14; carta sin riesgo → 409 con el mensaje en `solicitarSubida` y en `registrar`; carta con riesgo → sigue funcionando). E2E: los dos DT-15 de `ciclo-v1-completo` pasan a `it`; prueba del retroceso 14 → 13. Mutaciones: quitar la guarda del dictamen (código anterior), quitar la guarda de la carta, comparar contra el campo equivocado.
- **Hecho cuando**: las pruebas pasan dos veces, las mutaciones se detectan, tsc no empeora (2 errores preexistentes en `test/reception-checklist-version.e2e-spec.ts:328`), `ciclo-v1-completo`, `ciclo-v2-completo`, `cartas-firmadas` y `cartas-firmadas-solicitudes` pasan, ESLint no empeora en ningún archivo tocado y DT-15 queda cerrada en `deuda-tecnica.md`.
- **Resultados (07/12/2026, medidos)**:
  - **tsc** (dos veces): los 2 errores preexistentes (`test/reception-checklist-version.e2e-spec.ts:328`, TS18048), sin errores nuevos.
  - **Unitarias** (`npx jest`, dos veces): `Test Suites: 88 passed, 88 total`, `Tests: 1382 passed, 1382 total` (línea base: 1374; +8 de esta tarea: `DT15-U-01` a `DT15-U-03` en `evaluations-urgency.service.spec.ts`, que pasa de 28 a 31, y `DT15-U-04` a `DT15-U-08` en `cartas-firmadas.service.spec.ts`, que pasa de 62 a 67).
  - **E2E** (`--runInBand`, dos corridas, un proceso a la vez):
    - `ciclo-v1-completo`: antes de las 19:00 de Ecuador, `1 todo, 55 passed, 56 total` (línea base: `1 todo, 54 passed, 55 total`; los dos DT-15 pasan de `it.failing` a `it` y afirman además los mensajes y que no hay carta; +1 por la prueba del retroceso). En las dos corridas de verificación, hechas después de las 19:00 de Ecuador (ya 08/12 en UTC): `1 failed, 1 todo, 54 passed, 56 total`; falla solo `6. el investigador acepta los tiempos y la Presidenta asigna evaluadores…` (esperado `2026-12-19T04:59:59.999Z`, recibido `2026-12-18T04:59:59.999Z`). Falla igual en `dev` en el mismo momento (`1 failed, 45 skipped, 9 passed`, mismos valores), así que es preexistente y no depende de esta tarea (ver Notas). Las tres pruebas DT-15 pasaron en las dos corridas y en 4 corridas más con `-t "DT-15"` (`--json`, 0 fallos).
    - `ciclo-v2-completo`: `2 todo, 52 passed, 54 total` las dos veces, igual que la línea base: la completitud de la v2 (N28-6h) no cambia.
    - `cartas-firmadas`: `30 passed, 30 total` las dos veces. `cartas-firmadas-solicitudes`: `13 passed, 13 total` las dos veces. Sin ajustar la fixture fallaban 19 y 9 pruebas (la carta respondía el 409 nuevo).
    - **Fixtures ajustadas** (sin cambiar lo que prueban): `ciclo-v2-completo`, `cartas-firmadas` y `cartas-firmadas-solicitudes` insertan el protocolo por SQL; ahora con `nivel_riesgo_confirmado = true`, como un protocolo real que llega a la carta (la v2 lo hereda de la v1).
    - Ninguno de estos specs pidió `E2E_TEST_ACCOUNTS_PASSWORD`.
  - **Mutaciones** (revertidas editando; `git diff --stat` del archivo volvió a `2 insertions, 1 deletion` en `evaluations.service.ts` y a `10 insertions` en `cartas-firmadas.service.ts` después de cada una):

    | Mutación | Qué se rompió | Prueba que falla | Resultado |
    |---|---|---|---|
    | M1: quitar la guarda del dictamen (`if (calculo.estado === 'CALCULADO')`, el código anterior) | sin riesgo, el último dictamen pasa a 14 | unitaria: `DT15-U-01: último dictamen con el pleno calculado y sin riesgo → el dictamen se guarda, pero el protocolo no pasa a 14`; E2E (`-t "DT-15"`): `DT-15: sin nivel de riesgo designado, el último dictamen no pasa el protocolo a EVALUADO (RF-12.4)` y `DT-15: el retroceso de EVALUADO (14) a EN_EVALUACION (13) por una propuesta de riesgo tardía ya no se alcanza` | unitarias `Tests: 1 failed, 30 passed, 31 total`; E2E `Tests: 2 failed, 53 skipped, 1 passed, 56 total` en 3 de 4 corridas; en 1 corrida falló además la prueba de la carta (`3 failed`), sin el error capturado. Con el código corregido, la de la carta pasó en todas las corridas (ver arriba) |
    | M2: quitar la guarda de la carta (`if (!ctx.riesgoDesignado && Date.now() < 0)`) | la carta se registra sin riesgo | unitarias: `DT15-U-04: upload-url sin riesgo designado → 409 con el mensaje, sin URL de subida`, `DT15-U-05: registro sin riesgo designado → 409 con el mensaje, sin abrir la transacción ni insertar`, `DT15-U-06: reemplazo sin riesgo designado → 409 (la guarda también cubre la carta vigente)`; E2E: `DT-15: sin nivel de riesgo designado no se registra la carta final (RF-12.4)` | unitarias `Tests: 3 failed, 64 passed, 67 total`; E2E `Tests: 1 failed, 53 skipped, 2 passed, 56 total` |
    | M3: la carta lee el campo equivocado (`p.nivel_riesgo_id IS NOT NULL AS nivel_riesgo_confirmado`) | la guarda mira si hay nivel, no si está confirmado | unitaria: `DT15-U-08: el contexto lee nivel_riesgo_confirmado del protocolo`; E2E `cartas-firmadas` (fixture con riesgo confirmado y sin nivel) | unitarias `Tests: 1 failed, 66 passed, 67 total`; `cartas-firmadas` `Tests: 19 failed, 11 passed, 30 total`. Los DT-15 de `ciclo-v1-completo` no la detectan (`3 passed`): sin riesgo, el nivel también es NULL |
    | M4: el dictamen compara contra el campo equivocado (`protocol?.riskLevelId`) | la guarda mira el nivel, no la designación | unitaria: `DT15-U-02: último dictamen con el pleno calculado y con riesgo → pasa a 14 (no regresión)` | unitarias `Tests: 1 failed, 30 passed, 31 total`; los DT-15 E2E no la detectan (`3 passed`): en el flujo real el nivel solo se fija junto con la designación |

  - **ESLint** (archivos cambiados, sin `--fix`): `evaluations.service.ts`, `evaluations-urgency.service.spec.ts`, `cartas-firmadas.service.ts`, `cartas-firmadas.service.spec.ts`, `test/ciclo-v1-completo.e2e-spec.ts`, `test/ciclo-v2-completo.e2e-spec.ts`, `test/cartas-firmadas.e2e-spec.ts` y `test/cartas-firmadas-solicitudes.e2e-spec.ts`: 0 errores y 0 avisos.
  - **Notas**:
    - Sin archivos nuevos ni símbolos exportados nuevos: `MENSAJE_SIN_RIESGO` es una constante del módulo, junto a las demás `MENSAJE_*`, y `riesgoDesignado` es un campo de la interfaz interna `ContextoCarta` (búsqueda del mensaje antes de crearlo: sin coincidencias en `src/` ni `test/`).
    - `npx prettier --write` sobre `test/cartas-firmadas-solicitudes.e2e-spec.ts` reformateó también líneas que ya estaban fuera de formato (solo formato).
    - **Hallazgo (sin entrada en `deuda-tecnica.md`, a decidir por la usuaria)**: la prueba 6 de la Parte A de `ciclo-v1-completo` depende de la hora. `fecha_asignacion` es `timestamp` sin zona (`evaluation-assignment.entity.orm.ts:100`): la base guarda la hora UTC y `pg` la lee como hora local, así que entre las 19:00 y las 24:00 de Ecuador la prueba calcula el plazo desde el día siguiente. El backend calcula bien (día de la asignación en America/Guayaquil). Es deuda de pruebas.
    - **Hallazgo (sin entrada, a decidir)**: con dictámenes antes del riesgo, las propuestas tardías con consenso dejan el protocolo en 13, con todos los dictámenes entregados; no pasa solo a 14 (la designación no revisa la completitud). Hace falta `recalculate-status`. La carta no exige el estado 14, así que no queda bloqueada. Antes de esta tarea el protocolo terminaba igual en 13 (pasaba por 14 sin riesgo y la designación lo devolvía a 13).
    - **Hallazgo (sin entrada, a decidir)**: el contexto de la etapa Resolución (`puedeSubirCarta`) no mira el riesgo; para un protocolo sin riesgo puede indicar que se puede subir y la subida responder el 409 nuevo.
  - **NO EJECUTADO**: los controles de datos en `ceish_test_db` (residuos y convocatorias huérfanas; no hay credenciales sin leer `.env`) y la suite E2E completa (la corre la usuaria).

### Task TSK-015-DT20 - [x] COMPLETADO (DT-20, gravedad alta, conflicto de interés en la reasignación; rama fix/DT-20-conflicto-interes-reasignacion; commit de código a81eaf7)
- **ID Único**: `TSK-015-DT20`
- **Requisito Relacionado**: `RF-14.16` (spec-003 v1.7.24, «Reasignación»). Completa H5 (RF-14.14, hallazgo 17). Origen: `deuda-tecnica.md`, DT-20 (registrada en TSK-015-DT14, sin prueba).
- **Descripción**: `ReassignEvaluatorUseCase` (`POST /evaluations/reassign`) no llama a `ConflictOfInterestService`: el reemplazante puede ser un integrante del equipo investigador del protocolo o su investigador principal. Solo impide repetir al saliente cuando el motivo es conflicto de interés (guarda N36). Su fábrica en `evaluations.module.ts` solo inyecta el repositorio y el correo.
- **Decisiones de la usuaria (07/12/2026)**:
  1. Guarda compartida (opción A): archivo nuevo `src/modules/evaluations/application/use-cases/research-team-conflict.ts` con una función que recibe el `protocolId`, la lista de evaluadores, el id del investigador principal y `Pick<ConflictOfInterestService, 'checkConflict'>`, y lanza el `409` con el criterio y los mensajes de DT-14 («El evaluador con ID X…» / «Los evaluadores con ID X, Y…»). Sin dependencias de otros archivos de la aplicación (solo `@nestjs/common` y `import type` del servicio), para no crear ciclos.
  2. `AssignEvaluatorsUseCase` usa esa función en lugar de su método privado `rejectResearchTeamMembers`, sin cambiar su comportamiento: `DT14-U-01` a `DT14-U-06` y los E2E de DT-14 siguen pasando sin modificarse.
  3. Reasignación: la guarda va en `ReassignEvaluatorUseCase.execute`, entre la guarda N36 y la Validación 1 (asignación activa en la versión). `409` sin reasignar ni escribir historial.
  4. Investigador principal: `findReplenishmentContext` como método opcional de `IReassignmentRepository` (la implementación real ya lo tiene), con el `protocolId` de la asignación saliente.
  5. Inyección: `ConflictOfInterestService` (ya registrado en el módulo) se añade a la fábrica de `ReassignEvaluatorUseCase`; se ajusta la construcción directa en `test/evaluations-assignment.e2e-spec.ts`.
  6. Fuera de alcance: la herencia v1 → v2 (`InheritEvaluatorsUseCase`) y su activación (`ActivateInheritedEvaluatorsUseCase`) no revisan el conflicto; se registra como DT-25 (baja).
- **Archivos afectados**:
  - `src/modules/evaluations/application/use-cases/research-team-conflict.ts` — `CREAR` (función compartida).
  - `src/modules/evaluations/application/use-cases/research-team-conflict.spec.ts` — `CREAR` (unitarias de la función: uno, varios y ningún conflicto).
  - `src/modules/evaluations/application/use-cases/assign-evaluators.use-case.ts` — `MODIFICAR` (usa la función; se retira el método privado).
  - `src/modules/evaluations/application/use-cases/reassign-evaluator.use-case.ts` — `MODIFICAR` (constructor, `findReplenishmentContext` opcional en `IReassignmentRepository` y la guarda).
  - `src/modules/evaluations/application/use-cases/reassign-evaluator.use-case.spec.ts` — `MODIFICAR` (constructor y pruebas nuevas).
  - `src/modules/evaluations/evaluations.module.ts` — `MODIFICAR` (fábrica de `ReassignEvaluatorUseCase`).
  - `test/evaluations-assignment.e2e-spec.ts` — `MODIFICAR` (solo la construcción directa).
  - `test/ciclo-v1-completo.e2e-spec.ts` — `MODIFICAR` (dos pruebas DT-20 en el bloque «conflicto de interés»).
  - `specs/003-flujo-mvp/deuda-tecnica.md` — `MODIFICAR` (DT-20 cerrada, DT-25 nueva).
- **Tests**: unitarias de la reasignación (reemplazante del equipo → 409 sin escritura ni historial; investigador principal sin fila en el equipo → 409; conflicto institucional → la reasignación sigue; la guarda N36 y la Validación 1 responden como antes). Unitarias de la función (uno, varios, ninguno). E2E en `ciclo-v1-completo`: reasignar proponiendo al co-investigador → 409 sin asignación nueva; proponiendo al investigador principal → 409. Mutaciones: quitar la guarda de la reasignación (código anterior), quitar la revisión del investigador principal, bloquear también el institucional; y comprobar que las pruebas de DT-14 siguen detectando «quitar la guarda» en la asignación.
- **Hecho cuando**: las pruebas pasan dos veces, las mutaciones se detectan, tsc no empeora (2 errores preexistentes en `test/reception-checklist-version.e2e-spec.ts:328`), `ciclo-v1-completo`, `evaluations-assignment`, `reassignment-history` y `reassignment-read-auth` pasan, ESLint no empeora en ningún archivo tocado y DT-20 queda cerrada en `deuda-tecnica.md`.
- **Resultados (07/12/2026, medidos)**:
  - **tsc** (dos veces): los 2 errores preexistentes (`test/reception-checklist-version.e2e-spec.ts:328`, TS18048), sin errores nuevos.
  - **Unitarias** (`npx jest`, dos veces): `Test Suites: 89 passed, 89 total`, `Tests: 1390 passed, 1390 total` (línea base: 88 suites y 1382 pruebas; +1 suite y +8 pruebas: `DT20-U-01` a `DT20-U-05` en `reassign-evaluator.use-case.spec.ts`, que pasa de 24 a 29, y `RTC-U-01` a `RTC-U-03` en `research-team-conflict.spec.ts`, nuevo). `assign-evaluators.use-case.spec.ts` no cambia (27 pruebas, `DT14-U-01` a `DT14-U-06` pasan sin tocarlas).
  - **E2E** (`--runInBand`, dos corridas, un proceso a la vez; todas después de las 19:00 de Ecuador):
    - `ciclo-v1-completo`: `1 failed, 1 todo, 56 passed, 58 total` las dos veces (línea base de DT-15: `1 todo, 55 passed, 56 total`; +2 por las pruebas DT-20). Falla solo `6. el investigador acepta los tiempos y la Presidenta asigna evaluadores…` (esperado `2026-12-19T04:59:59.999Z`, recibido `2026-12-18T04:59:59.999Z`): es DT-22. En `dev`, a la misma hora y con `-t "Parte A"`: `1 failed, 42 skipped, 13 passed`, misma prueba y mismos valores. Las 4 pruebas del bloque `conflicto de interés` (DT-14 y DT-20) pasaron en las dos corridas.
    - `evaluations-assignment`: `4 passed, 4 total` las dos veces (solo cambia la construcción directa de `ReassignEvaluatorUseCase`).
    - `reassignment-history`: `8 passed, 8 total` las dos veces. `reassignment-read-auth`: `11 passed, 11 total` las dos veces.
    - Ninguno de estos specs pidió `E2E_TEST_ACCOUNTS_PASSWORD`.
  - **Mutaciones** (revertidas editando o restaurando la copia previa; `git diff --stat` volvió a `25 insertions, 1 deletion` en `reassign-evaluator.use-case.ts` y a `6 insertions, 34 deletions` en `assign-evaluators.use-case.ts`; `research-team-conflict.ts` es nuevo y se comprobó con `cmp` contra la copia):

    | Mutación | Qué se rompió | Prueba que falla | Resultado |
    |---|---|---|---|
    | M1: quitar la guarda de la reasignación (`if (Date.now() < 0) await rejectResearchTeamMembers(…)`, equivale al código anterior) | se reasigna al equipo investigador y al investigador principal | unitarias: `DT20-U-01: reemplazante del equipo investigador → 409 con su ID, sin reasignar ni escribir historial ni avisar`, `DT20-U-02: el investigador principal sin fila en el equipo → 409`, `DT20-U-05: sin conflicto, la Validación 1 (ya asignado en la versión) responde como antes`; E2E (`-t "DT-20"`): `DT-20: reasignar proponiendo al co-investigador del mismo protocolo responde 409 sin asignación nueva ni historial` (recibido 201, asignaciones cambiadas y 1 fila de historial) y `DT-20: reasignar proponiendo al investigador principal responde 409 sin asignación nueva ni historial` (recibido 400 «El evaluador de reemplazo no posee el perfil requerido activo.») | unitarias `Tests: 3 failed, 56 passed, 59 total`; E2E `Tests: 2 failed, 56 skipped, 58 total` |
    | M2: quitar la revisión del investigador principal (`false \|\|` en lugar de `evaluatorId === principalInvestigatorId \|\|` en la función compartida) | el investigador principal sin fila en el equipo pasa | `RTC-U-02: varios (equipo e investigador principal) → 409 que nombra a todos en el orden enviado`, `DT20-U-02: el investigador principal sin fila en el equipo → 409`, `DT14-U-03: el investigador principal sin fila en el equipo → 409` | unitarias `Tests: 3 failed, 56 passed, 59 total`. El E2E del investigador principal no la detecta (`2 passed, 56 skipped`): `create()` lo registra en `protocolo_investigadores` con rol `PRINCIPAL` y la rama crítica lo bloquea igual |
    | M3: bloquear también el institucional (`conflict.hasConflict` sin `&& conflict.critical`) | un conflicto institucional da 409 | `RTC-U-03: ninguno en conflicto (el institucional no cuenta) → no lanza`, `DT20-U-03: un conflicto institucional no bloquea: la reasignación sigue`, `DT14-U-04: un conflicto institucional no bloquea: la asignación sigue como hoy` | unitarias `Tests: 3 failed, 56 passed, 59 total` |
    | M4: quitar la guarda de la asignación (`if (Date.now() < 0) await rejectResearchTeamMembers(…)` en `AssignEvaluatorsUseCase`) | DT-14 vuelve | unitarias: `DT14-U-01`, `DT14-U-02`, `DT14-U-03`, `DT14-U-06` (las mismas 4 que en TSK-015-DT14); E2E (`-t "DT-14"`): las dos pruebas DT-14 | unitarias `Tests: 4 failed, 23 passed, 27 total`; E2E `Tests: 2 failed, 56 skipped, 58 total` |

  - **ESLint** (archivos cambiados, sin `--fix`): `assign-evaluators.use-case.ts`, `reassign-evaluator.use-case.ts`, `reassign-evaluator.use-case.spec.ts`, `research-team-conflict.ts`, `research-team-conflict.spec.ts`, `evaluations.module.ts`, `test/ciclo-v1-completo.e2e-spec.ts` y `test/evaluations-assignment.e2e-spec.ts`: 0 errores y 0 avisos (en `dev`, los seis que ya existían también dan 0).
  - **Notas**:
    - **Archivos nuevos**: `research-team-conflict.ts` y `research-team-conflict.spec.ts` (esta tarea). **Símbolo exportado nuevo**: la función `rejectResearchTeamMembers`. Búsqueda previa: el único equivalente era el método privado homónimo de `AssignEvaluatorsUseCase`, que se retira; `EXCLUSION_MESSAGES` de la reposición tiene un texto parecido para otro contrato («La persona forma parte…») y no se reutiliza (decisión 4 de DT-14). La función solo importa `@nestjs/common` y el tipo de `ConflictOfInterestService` (`import type`), así que no hay ciclo de archivos.
    - `test/ciclo-v1-completo.e2e-spec.ts`: `cleanup` borra ahora `evaluacion.asignacion_historial` de las asignaciones de la prueba antes de borrar las asignaciones; sin esa línea, una regresión (o M1) dejaría residuos.
    - Orden en la reasignación: un reemplazante que es del equipo **y** ya tiene asignación activa en la versión recibe ahora el 409 del equipo en lugar del 400 de la Validación 1 (la guarda va antes, como se decidió).
    - **Fallo intermitente no relacionado**: en 2 de las primeras corridas del bloque `conflicto de interés` fallaron las 4 pruebas con `403 «Permiso requerido: EVALUACION_ASIGNAR»` para la Presidenta, en `PermissionsGuard`, antes de llegar a ningún caso de uso. Las 3 corridas siguientes del bloque y las dos corridas completas pasaron. `test/fixed-roles-matrix.e2e-spec.ts` borra e inserta filas de `catalogos.rol_permisos` de los roles fijos; **HIPÓTESIS**: otra corrida contra `ceish_test_db` al mismo tiempo. No se comparó en `dev` porque no se volvió a reproducir.
  - **NO EJECUTADO**: los controles de datos en `ceish_test_db` (residuos y convocatorias huérfanas; no hay credenciales sin leer `.env`), la consulta de solo lectura en `ceish_db` (la corre la usuaria), `ciclo-v1-completo` antes de las 19:00 de Ecuador y la suite E2E completa (la corre la usuaria).

### Task TSK-015-DT23 - [x] COMPLETADO (DT-23, gravedad media; rama fix/DT-23-designacion-tardia)
- **ID Único**: `TSK-015-DT23`
- **Requisito Relacionado**: `RF-14.17` (spec-003 v1.7.25). Complementa TSK-015-DT15.
- **Descripción**: Si los dictámenes se completan antes de que se designe el riesgo, la designación por consenso o en pleno deja el protocolo en EN_EVALUACION (13). RF-12.4 exige las dos condiciones a la vez; al designarse el riesgo con los dictámenes ya completos el protocolo debe pasar a EVALUADO (14) sin necesitar `recalculate-status`.
- **Decisiones de la usuaria (07/12/2026)**:
  - Dónde: bloques A (consenso canónico, `submitPeerRiskLevel`) y C (pleno, `designatePlenumRiskLevel`) de `evaluations.service.ts`, dentro de su transacción.
  - Cómo: función privada `resolverEstadoTrasDesignacion(manager, versionActualId)` reutilizada en ambos puntos.
  - Sin `versionActualId`: queda en 13, sin aviso.
  - Camino legacy B: no se toca; se retira en DT-13.
  - Prueba existente de DT-15 (`ciclo-v1-completo.e2e-spec.ts`): actualizar al nuevo comportamiento.
  - Datos en `ceish_db` (07/12/2026): 0 protocolos en 13 con riesgo designado y todos los dictámenes completos; no hace falta reparar datos.
- **Archivos afectados**:
  - `src/modules/evaluations/application/services/evaluations.service.ts` — MODIFICAR
  - `src/modules/evaluations/application/services/submit-peer-risk.spec.ts` — MODIFICAR
  - `test/ciclo-v1-completo.e2e-spec.ts` — MODIFICAR
  - `specs/003-flujo-mvp/spec.md` — MODIFICAR (RF-14.17 v1.7.25, historial)
  - `specs/003-flujo-mvp/deuda-tecnica.md` — MODIFICAR (DT-23 → CERRADA, nota DT-13)
  - `specs/003-flujo-mvp/tasks-rf15-seguimiento.md` — MODIFICAR (esta tarea)
- **Resultados (07/12/2026, commits `f733a48` docs, `99a245e` código)**:
  - tsc: 0 errores en archivos tocados (2 preexistentes en `reception-checklist-version.e2e-spec.ts`).
  - Unitarias: 1395/1395 en verde (dos corridas).
  - E2E: pendiente de ejecución por la usuaria (`ciclo-v1-completo.e2e-spec.ts`, `ciclo-v2-completo.e2e-spec.ts`, `risk-designation.e2e-spec.ts`).
  - eslint: sin errores ni advertencias en los 3 archivos modificados.
  - Mutaciones detectadas (3/3):

| Mutación | Regla rota | Prueba que falla | Resultado |
|---|---|---|---|
| M1: `EN_EVALUACION` fijo en bloque A | DT-23 consenso | `DT23-U-01` | `Tests: 1 failed, 1 passed` |
| M2: `EN_EVALUACION` fijo en bloque C | DT-23 pleno | `DT23-U-03` | `Tests: 1 failed, 2 passed` |
| M3: `filas.length > 0` sin comprobar `CALCULADO` | dictámenes incompletos no bloquean | `DT23-U-02`, `DT23-U-04` | `Tests: 2 failed, 3 passed` |

### Task TSK-015-DT01 - [x] COMPLETADO (DT-01, finalizar una recepción cerrada; en el frontend, TSK-F02-14; rama fix/recepcion-finalizar-idempotente desde dev d673de2; commit de código 6cfda45)
- **ID Único**: `TSK-015-DT01`
- **Requisito Relacionado**: `RF-14.18` (spec-003 v1.7.42, decisiones 69 y 70). Origen: `deuda-tecnica.md`, DT-01 (prueba `it.failing` de N28-8 en `ciclo-v2-completo`); reportado desde el frontend en T02-12.
- **Descripción**: `finalizarRevision` (`POST /reception/protocol/:id/finalize`) no comprueba si la recepción de la versión vigente ya está cerrada. Un segundo envío vuelve a guardar la recepción, genera otra constancia (Anexo 7) y repite los correos (`sendReceptionComplete`, `notifyPresidentNewProtocol` o `sendReceptionIncomplete`). `verificarRequisitos` (`PATCH …/verify`) tampoco lo comprueba y también reescribe una recepción cerrada (D4).
- **Decisiones de la usuaria (17/12/2026)**:
  1. (D1) Recepción de la versión vigente en 10, 11 o 12 → 409 con mensaje claro, sin escribir nada, sin constancia ni correos. Segura ante dos peticiones simultáneas.
  2. (D2) Una versión 2 con la recepción abierta se finaliza normalmente.
  3. (D4) `verify` modifica una recepción cerrada: se le aplica la misma regla.
- **Diseño**: bloqueo de fila. `SELECT estado_id FROM recepcion.recepciones WHERE id = $1 FOR UPDATE` al inicio de una transacción que hace todas las escrituras del cierre (código CEISH con `UPDATE` de la columna, recepción y, en v>1, activación); comprobación previa sin bloqueo con la recepción cargada (para que el 409 llegue antes que los 400 de documentos). El bloqueo es el mismo que ya usaba `guardarRecepcionCompleta` en v>1. Los correos, la constancia, los avisos de activación y la versión 1 («CRÍTICO 4») siguen después del commit.
- **Archivos afectados** (uno nuevo):
  - `src/modules/reception/application/services/reception.service.ts` — `MODIFICAR` (`finalizarRevision`, `verificarRequisitos`, `guardarRecepcionCompleta`; constante y helper privados del cierre).
  - `src/modules/reception/application/services/reception.service.spec.ts` — `MODIFICAR` (el orden de pasos de N28-6b pasa a la transacción única; casos nuevos del 409).
  - `test/reception-finalize.e2e-spec.ts` — `CREAR` (AppModule real sobre `ceish_test_db`; mocks solo de correo, storage, auditoría y PDF; datos `ZZ_TEST_DT01_`). Sin equivalente: las E2E de recepción existentes no prueban el cierre repetido ni la concurrencia de la v1.
  - `test/ciclo-v2-completo.e2e-spec.ts` — `MODIFICAR` («dos finalize simultáneos» espera 201 y 409; DT-01 pasa de `it.failing` a `it` con 409).
  - `test/resolutions-herencia-evaluadores-v2.e2e-spec.ts` — `MODIFICAR` (repetir la recepción completa por las dos vías espera 409; las comprobaciones de «sin cambios» se conservan).
  - `test/evaluations-replenishment.e2e-spec.ts` — `MODIFICAR` («dos recepciones completas a la vez» espera 201 y 409; un solo aviso, como antes). Detectado en la verificación.
  - `test/reception-checklist-version.e2e-spec.ts` — `MODIFICAR` (P1: reabre la recepción, 11 → 15, entre finalize y verify, para seguir comprobando el 400 de verify). Detectado en la verificación.
- **Tests**: E2E: finalize sobre recepción abierta → 2xx, una constancia y un correo; segundo finalize → 409, sin correo ni constancia nuevos y sin cambios en la base; dos finalize simultáneos → uno 2xx y otro 409, un solo correo; v2 con recepción abierta → se finaliza; verify sobre recepción cerrada → 409 sin cambios; recepción INCOMPLETO → 409. Mutaciones: quitar la comprobación de cierre; quitar el bloqueo (la prueba concurrente falla).
- **Hecho cuando**: las pruebas pasan dos veces, las mutaciones se detectan, tsc no empeora (2 errores de DT-31), ESLint no empeora; las E2E de recepción existentes y, por tocar la activación de evaluadores (DT-32/DT-33), real-db-evaluations, presidente-assignment, evaluations-contract, risk-designation y peer-risk-concurrency pasan dos veces; residuos 0 y convocatorias huérfanas sin cambio.
- **Resultados (17/12/2026, medidos sobre el código del commit `6cfda45`)**: commits `bd48e96` y `0c09797` (spec v1.7.42 y tareas), `6cfda45` (código y pruebas). Incluyen TSK-015-DT35.
  - **Paso 0**: el cierre no comprobaba el estado previo en ninguna de las dos vías; en la v1 no había transacción ni bloqueo. `verify` también reescribía una recepción cerrada (D4).
  - **Archivo nuevo**: `test/reception-finalize.e2e-spec.ts` (7 pruebas). Sin símbolos exportados nuevos: `RECEPCION_CERRADA`, `assertRecepcionAbierta` y `cerrarRecepcion` son internos del servicio (búsqueda previa de `RECEPCION_CERRADA`, `ESTADOS_CERRADOS` y `CLOSED_RECEPTION` en `src`: sin resultados).
  - **tsc** (2 pasadas): solo los 2 errores de DT-31. **ESLint** y prettier (7 archivos): sin problemas.
  - **Unitarias** (2 pasadas): `Test Suites: 94 passed` y `Tests: 1570 passed, 1570 total` (línea base 1555; +15).
  - **E2E** (`--runInBand`, una suite a la vez, 2 pasadas con los mismos totales): reception-finalize 7/7, reception-checklist-version 13/13, reception-iniciar-recepcion 3/3, ciclo-v1-completo 59/59 (1 todo), ciclo-v2-completo 52/52 (2 todo), resolutions-herencia-evaluadores-v2 51/51, cartas-firmadas-solicitudes 13/13, evaluations-replenishment 61/61, real-db-evaluations 61/61, presidente-assignment 30/30, evaluations-contract 31/31, risk-designation 8/8, peer-risk-concurrency 3/3; protocol-thesis 14/15 (la otra aborta por falta de `E2E_TEST_ACCOUNTS_PASSWORD`).
  - **ceish_test_db**: protocolos `ZZ_TEST_%` 0, usuarios `@e2e-` 0, convocatorias huérfanas 57.
  - **Mutaciones** (revertidas editando; el archivo queda idéntico y `git diff --stat` no cambia):

    | Mutación | Qué se rompió | Prueba que falla | Resultado |
    |---|---|---|---|
    | M1: `assertRecepcionAbierta` no comprueba nada | se puede cerrar dos veces | E2E `segundo finalize → 409 …`, `dos finalize simultáneos …`, `finalize que deja la recepción INCOMPLETO …`, `verify (D4) …`; unitarias de TSK-015-DT01 | E2E `Tests: 4 failed, 3 passed, 7 total`; unitarias `Tests: 16 failed, 66 passed, 82 total` |
    | M2: quitar `FOR UPDATE` | los dos finalize simultáneos responden 201 | E2E `dos finalize simultáneos → uno 201 y otro 409; una constancia y un correo`; unitarias `lee el estado previo de la recepción con FOR UPDATE, sin filtrar por estado` (las 2 vías) | E2E `Tests: 1 failed, 6 passed, 7 total`; unitarias `Tests: 2 failed, 80 passed, 82 total` |
    | M3: quitar `activeVersion.reception` (código anterior) | `globalStatus` en su valor por defecto | E2E `validation-detail muestra el estado real: …`; unitaria `TSK-015-DT35: getValidationDetail pide la relación activeVersion.reception` | E2E `Tests: 1 failed, 6 passed, 7 total`; unitarias `Tests: 1 failed, 81 passed, 82 total` |
    | M4: calcular el código CEISH dentro de la transacción | segunda conexión del pool con la transacción abierta | unitarias del orden de pasos; la E2E no lo detecta (haría falta agotar el pool) | unitarias `Tests: 12 failed, 70 passed, 82 total`; E2E `Tests: 7 passed, 7 total` |

  - **Nota (DT-36)**: en la verificación apareció una carrera de `submitEvaluation` ajena a esta tarea (dos evaluaciones para la misma asignación). Puede hacer fallar de forma intermitente `ciclo-v2-completo`; la prueba no se debilitó.
  - **NO EJECUTADO**: la suite E2E completa (la corre la usuaria), `protocol-draft-submit` y la prueba de `protocol-thesis` que piden `E2E_TEST_ACCOUNTS_PASSWORD`.

### Task TSK-015-DT35 - [x] COMPLETADO (DT-35, detalle de validación sin la recepción; en el frontend, TSK-F02-13; misma rama que TSK-015-DT01; commit de código 6cfda45)
- **ID Único**: `TSK-015-DT35`
- **Requisito Relacionado**: `RF-14.18`, viñeta «Detalle de validación» (spec-003 v1.7.42, decisión 71). Origen: frontend, T02-12.
- **Descripción**: `getValidationDetail` (`reception.service.ts:189-198`) pasa `relations` a `protocolRepository.findById`, que con `...options` reemplaza la lista por defecto (que sí trae `activeVersion.reception`). Sin la recepción, el getter `receptionStatus` del protocolo cae siempre en su valor por defecto y `globalStatus.status`/`isComplete` nunca muestran COMPLETO.
- **Decisión de la usuaria (17/12/2026)** (D3): cargar `activeVersion.reception` y devolver el estado real, sin cambiar la forma de la respuesta.
- **Archivos afectados** (ninguno nuevo): `src/modules/reception/application/services/reception.service.ts` — `MODIFICAR` (`getValidationDetail`); `test/reception-finalize.e2e-spec.ts` (de TSK-015-DT01); `src/modules/reception/application/services/reception.service.spec.ts` — `MODIFICAR`.
- **Tests**: E2E: `validation-detail` tras finalizar → `globalStatus.status = 'COMPLETO'` e `isComplete = true`. Mutación: quitar la relación.
- **Hecho cuando**: igual que TSK-015-DT01.
- **Resultados**: en TSK-015-DT01 (mutación M3). Sin la relación, una recepción en 15 se mostraba como `PENDIENTE_SUBSANACION`.

### Task TSK-015-DT36 - [x] COMPLETADO (DT-36 y DT-06, gravedad alta, integridad del dictamen; rama fix/tsk-015-dt36-envio-dictamen-atomico desde dev 4f0514e; commit de código 1ad9259; va antes de fusionar TSK-SEC-04)
- **ID Único**: `TSK-015-DT36`
- **Requisito Relacionado**: `RF-14.19` (spec-003 v1.7.59, decisiones 173 a 176).
- **Descripción**: `submitEvaluation` y la reasignación leen el estado de la asignación y escriben después sin bloqueo. Dos peticiones simultáneas duplican evaluaciones o evaluadores, o pierden un dictamen ya enviado.
- **Diseño**: mismo patrón que `SubmitFollowUpReviewUseCase`: comprobación previa sin bloqueo, y luego transacción, `FOR UPDATE` sobre la asignación y nueva comprobación. No sirve el UPDATE condicionado de `rotateRefreshTokenHash`: el borrador no cambia el estado (6 → 6) y el envío escribe en varias tablas. El plazo de corrección de la versión se escribe antes de bloquear la asignación, para tomar los bloqueos en el mismo orden que la carta (versión → asignaciones).
- **Archivos afectados**:
  - `src/migrations/2000000000029-AddUniqueEvaluacionesAsignacion.ts` — `CREAR`.
  - `src/modules/evaluations/infrastructure/database/evaluation.entity.orm.ts` — `MODIFICAR` (`@Unique`).
  - `src/modules/evaluations/domain/enums/assignment-status.enum.ts` — `MODIFICAR` (motivo del rechazo de la reasignación, compartido por el caso de uso y el repositorio).
  - `src/modules/evaluations/domain/ports/evaluation.repository.port.ts` y `src/modules/evaluations/infrastructure/repositories/evaluation.typeorm.repository.ts` (+ `.spec.ts`) — `MODIFICAR` (`lockAssignment`; parámetro opcional de transacción en las escrituras de la evaluación; bloqueo en `executeReassignmentTransaction`).
  - `src/modules/evaluations/application/services/evaluations.service.ts` (+ `evaluations-urgency.service.spec.ts`) — `MODIFICAR` (`submitEvaluation`).
  - `src/modules/evaluations/application/use-cases/reassign-evaluator.use-case.ts` — `MODIFICAR` (usa el motivo compartido).
  - `test/evaluations-submit-concurrency.e2e-spec.ts` — `CREAR`. Sin equivalente: `ciclo-v2-completo` solo prueba el doble envío y depende del azar; aquí la prueba retiene el bloqueo de la fila y fija el orden de llegada.
  - `test/ciclo-v2-completo.e2e-spec.ts` — `MODIFICAR` (el doble envío espera 201 y 400; el `it.todo` de DT-06 se retira).
- **Tests**: E2E con login real y orden de llegada fijo: dos envíos → 201 y 400, una evaluación y un correo; dos borradores → 201 y 201, una evaluación en 6; envío y luego borrador → 400 al borrador, dictamen e informe intactos; borrador y luego envío → queda el envío; dos reasignaciones → 201 y 409, un activo; envío y luego reasignación → 409 a la reasignación; reasignación y luego envío → 409 al envío, sin evaluación ni correo; dos evaluadores distintos a la vez → el protocolo pasa a 14; Anexo 9 enviado dos veces → un solo juego de ítems. Unitarias: nueva comprobación tras el bloqueo; el PDF de un borrador no reemplaza el de un dictamen enviado.
- **Mutaciones**: (M1) código anterior completo, sin UNIQUE · (M2) `lockAssignment` sin `FOR UPDATE` · (M3) sin la nueva comprobación en el envío · (M4) reasignación sin `FOR UPDATE` · (M5) reasignación sin la nueva comprobación · (M6) paso a EVALUADO dentro de la transacción · (M7) guardar la asignación leída antes del bloqueo · (M8) los archivos del borrador se guardan siempre · (M9) sin la restricción UNIQUE.
- **Hecho cuando**: las pruebas pasan dos veces, las mutaciones se detectan o se marcan «no detectable» con su razón, `tsc` y ESLint no empeoran, `ciclo-v2-completo` pasa con el doble envío repetido 10 veces, residuos 0 y convocatorias huérfanas sin cambio. La migración en `ceish_db` la aplica la usuaria y no forma parte de este cierre.
- **Resultados (25/12/2026, medidos sobre el código del commit `1ad9259`)**: commits `b280d46` (spec v1.7.59 y tareas) y `1ad9259` (código y pruebas).
  - **Archivos nuevos**: la migración `2000000000029` y `test/evaluations-submit-concurrency.e2e-spec.ts` (14 pruebas). Símbolos exportados nuevos: `reassignmentRejection` (junto a `assignmentStatusRejection`, al que llama; reemplaza la comprobación que estaba dentro de `ReassignEvaluatorUseCase`) y la clase de la migración. Método nuevo del puerto: `lockAssignment`.
  - **Migración en `ceish_test_db`**: 0 duplicados en 30 evaluaciones; aplicada, revertida y vuelta a aplicar. Con duplicados se detiene y nombra la asignación (prueba E2E). **`ceish_db`: NO EJECUTADO**, la aplica la usuaria.
  - **tsc**: solo los 2 errores de DT-31. **ESLint** y prettier (11 archivos): sin problemas.
  - **Unitarias** (2 pasadas): `Test Suites: 114 passed, 114 total` y `Tests: 1940 passed, 1940 total`.
  - **E2E** (`--runInBand`, 19 suites, 2 pasadas iguales): `Tests: 2 todo, 491 passed, 493 total`. Incluye evaluations-submit-concurrency 14/14, ciclo-v2-completo 52/52 (1 todo), ciclo-v1-completo 59/59 (1 todo), real-db-evaluations 65/65, evaluations-replenishment 61/61, resolutions-herencia-evaluadores-v2 51/51, cartas-firmadas 32/32, storage-access 31/31, evaluations-contract 31/31 y presidente-assignment 30/30.
  - **Después de la ronda 1** se corrigieron 3 avisos de lint en dos archivos de prueba, sin cambiar lo que comprueban; los dos se repitieron solos, dos veces: 14/14 y 36/36.
  - **Doble dictamen de `ciclo-v2-completo`, solo, 10 corridas**: 10 pasan (antes de la corrección, `dev` fallaba en 2 de 10).
  - **ceish_test_db**: protocolos `ZZ_TEST` 0, usuarios `@e2e-` 0, convocatorias huérfanas 57 (sin cambio), evaluaciones 30 de 30 asignaciones.
  - **Mutaciones** (revertidas y comprobadas por hash; la restricción UNIQUE se repuso):

    | Mutación | Qué se rompió | Prueba E2E que falla | Resultado |
    |---|---|---|---|
    | M1: código de `dev` sin UNIQUE | todo RF-14.19 | todas menos `los dos últimos evaluadores envían a la vez: …` | E2E `13 failed, 1 passed`; unitarias `9 failed, 75 passed` |
    | M2: `lockAssignment` sin `FOR UPDATE` | el segundo envío da 500 por el UNIQUE o pisa el dictamen | `dos envíos definitivos: …`, `un borrador que llega después del envío: …`, `reasignación y luego envío: …` y 4 más | E2E `7 failed, 7 passed`; unitarias `84 passed` |
    | M3: envío sin la nueva comprobación | el segundo envío reemplaza el primero | `dos envíos definitivos: …`, `un borrador que llega después del envío: …` y 3 más | E2E `5 failed, 9 passed`; unitarias `2 failed, 82 passed` |
    | M4: reasignación sin `FOR UPDATE` | dos evaluadores activos | `dos reasignaciones …` (2) y `envío y luego reasignación: …` | E2E `3 failed, 11 passed`; unitarias `1 failed, 83 passed` |
    | M5: reasignación sin la nueva comprobación | dos evaluadores activos | las mismas 3 de M4 | E2E `3 failed, 11 passed`; unitarias `2 failed, 82 passed` |
    | M6: paso a EVALUADO dentro de la transacción | dos envíos simultáneos no se ven entre sí | `los dos últimos evaluadores envían a la vez: el protocolo pasa a EVALUADO (5 intentos)` | E2E `1 failed, 13 passed`; unitarias `5 failed, 79 passed` |
    | M7: guardar la asignación leída antes del bloqueo | — | no detectable: el envío y el borrador sobrescriben los campos que otra petición aceptada pudo cambiar | E2E `14 passed`; unitarias `84 passed` |
    | M8: los archivos del borrador se guardan siempre | el PDF del borrador reemplaza el del dictamen | `los archivos de un borrador que terminan de subir después del envío no reemplazan los del dictamen` | E2E `1 failed, 13 passed`; unitarias `84 passed` |
    | M9: sin la restricción UNIQUE | la base admite duplicados | `la base rechaza una segunda evaluación de la misma asignación` y la de la migración | E2E `2 failed, 12 passed`; unitarias `84 passed` |

  - **Diferencia con la tarea**: la regla de los archivos del borrador se prueba en E2E y no en unitarias.
  - **NO EJECUTADO**: la suite E2E completa (la corre la usuaria) y las suites que piden `E2E_TEST_ACCOUNTS_PASSWORD`.

### Task TSK-015-DT17 - [ ] PENDIENTE (DT-17, gravedad media; registrada el 25/12/2026, sin implementar)
- **ID Único**: `TSK-015-DT17`
- **Requisito Relacionado**: `RF-12.2 f` (specs/002) y decisión 176.
- **Descripción**: dos `PATCH /evaluations/protocols/:id/risk-level` simultáneos responden 200 los dos y dejan dos designaciones en la auditoría; queda el nivel de la última. Reproducido el 25/12/2026: 10 de 10. `designatePlenumRiskLevel` comprueba el estado fuera de la transacción y sin bloqueo.
- **Alcance previsto**: bloquear el protocolo dentro de la transacción y volver a comprobar que sigue en DISCREPANCIA_RIESGO: una responde 200 y la otra 409.

### Task TSK-015-DT38 - [ ] PENDIENTE (DT-38, gravedad alta; registrada el 25/12/2026, sin implementar)
- **ID Único**: `TSK-015-DT38`
- **Requisito Relacionado**: `RF-17.2` (`POST /resolutions` legacy) y decisión 176. Relacionada con TSK-015-N18 (retiro de la ruta) y DT-37.
- **Descripción**: dos `POST /resolutions` del mismo protocolo crean dos resoluciones, tanto a la vez como en serie (25/12/2026: 10 de 10 en cada caso). La ruta no comprueba si la versión ya tiene resolución y `resolucion.resoluciones` no tiene UNIQUE.
- **Por decidir en su Paso 0**: corregir la ruta o adelantar su retiro (TSK-015-N18), que depende del frontend.

### Task TSK-015-N30 - [x] COMPLETADO (solo pruebas; rama test/N30-ciclo-v1; sin cambios en `src/`)
- **ID Único**: `TSK-015-N30`
- **Descripción**: E2E del ciclo completo de la v1 con el método de N28-8. Parte A: todo por HTTP desde el registro real. Parte B: `N30 adversarial`. No se corrige código: los bugs quedan como `it.failing` y los casos sin regla como `it.todo`, todos registrados en [`deuda-tecnica.md`](deuda-tecnica.md).
- **Decisiones de la usuaria (07/12/2026)**:
  - Prefijo `ZZ_TEST_N30_`, dominio `@e2e-n30.test`, convocatoria `ZZN30`. Solo `ceish_test_db`.
  - Mismas simulaciones que `ciclo-v2-completo`. Helpers copiados, no compartidos. Tiempo simulado por SQL, sin `jest.useFakeTimers`.
  - El conflicto con el co-investigador se registra como DT-14, de gravedad alta, enlazado a H5.
- **Archivos afectados**: `test/ciclo-v1-completo.e2e-spec.ts` — CREAR (autorizado). Estos dos documentos — MODIFICAR.
- **Notas del método**:
  - `AuditService.createLog` está simulado como en N28-8, aunque el prompt decía «AuditService real». Las filas que `evaluations.service.ts` escribe directamente en `sistema.audit_log` sí se leen y se borran en la limpieza.
  - Se simula además `PdfGeneratorService.generateReceptionCertificate`. Con pdfmake real la suite tardaba 837 s; simulado, unos 60 s.
  - El co-investigador no sube documentos (RF-02.10 de spec-001). La Parte A sube los documentos solo con el investigador principal. El co-investigador queda registrado en `protocolo_investigadores` para DT-14.
- **Resultados (07/12/2026, medidos)**:
  - **E2E** `ciclo-v1-completo`, `--runInBand`, dos corridas seguidas sobre el código final: `Tests: 1 todo, 53 passed, 54 total` las dos veces (62,6 s y 60,2 s).
    - Las 53 incluyen 5 `it.failing`: DT-14, DT-15 (dos) y DT-17, más la deuda registrada de `createCall`.
    - Se comprobó que las 5 fallan por la causa esperada, corriéndolas como `it` en una copia temporal ya borrada: `Tests: 5 failed, 49 skipped, 54 total`.
    - Parte A: 14 pruebas (camino feliz 10, discrepancia 3, condición 1). Parte B: 39 pruebas y 1 `it.todo` (DT-16).
  - **Residuos** en `ceish_test_db` tras las corridas:
    - protocolos `ZZ_%` = 0, usuarios `@e2e-n30.test` = 0, niveles `ZZN30%` = 0;
    - convocatorias huérfanas = 57, igual que antes (la suite no deja ninguna).
  - **Unitarias** (`npm test`, dos veces): `Test Suites: 88 passed, 88 total`, `Tests: 1368 passed, 1368 total` (igual que la línea base).
  - **tsc** (dos veces): solo los 2 errores preexistentes (`test/reception-checklist-version.e2e-spec.ts:328`, TS18048).
  - **E2E vecinos**:
    - `ciclo-v2-completo`: `2 todo, 52 passed, 54 total`, igual que la línea base.
    - `presidente-assignment`: `13 failed, 17 passed, 30 total`. Es deuda de pruebas (DT-19): la suite siembra una v2 y la asignación inicial responde `REPLENISHMENT_REQUIRED`. `src/` es idéntico a `dev`.
    - `protocol-thesis`: `1 failed, 14 passed, 15 total`. El fallo es el ABORT por falta de `E2E_TEST_ACCOUNTS_PASSWORD`; la corre la usuaria.
  - **ESLint** sobre el archivo nuevo: sin errores.
- **Hallazgos**: DT-14 (alta), DT-15 (alta), DT-16 (baja, a decidir), DT-17 (media), DT-18 (baja, a decidir) y DT-19 (baja, pruebas). Enlaces nuevos a la deuda existente: `createCall` y N28-6g.

### Task TSK-015-N21 - [ ] PENDIENTE (frontend, repo aparte)
- **ID Único**: `TSK-015-N21`
- **Requisito Relacionado**: `RF-17.7` (spec-003 v1.6.4), tras TSK-015-N11.
- **Acción**: `MODIFICAR` en `D:\Frontend-CEISH\ceish-espoch-frontend\src` (fuera de este repo).
- **Descripción**: PRESIDENTE ya no puede crear resoluciones (403 desde N11). Ajustar lo que todavía lo ofrece:
  - `src/features/resolutions/routes.ts:26`: la ruta `generator` acepta `['SECRETARIA', 'PRESIDENTE']`; dejarla solo para SECRETARIA o mostrar el estado de solo lectura.
  - `src/features/resolutions/presentation/pages/resolution-generator/resolution-generator.page.ts:75`: botón «Emitir Dictamen» sin control de permiso.
  - `src/features/evaluations/presentation/pages/evaluation-consolidation/evaluation-consolidation.page.ts:340`: botón «Firmar y Notificar» sin control de permiso.
  - `src/features/evaluations/routes.ts:99` y `:108`: rutas de consolidación con `RESOLUCION_CREAR` en `any` (PRESIDENTE entra por `EVALUACION_INFORMES`; revisar si se quiere solo lectura).
- **Criterio de aceptación**: PRESIDENTE no ve acciones de creación de resoluciones y ve la resolución en solo lectura (`RESOLUCION_HISTORIAL`).

## Hallazgos abiertos (tareas futuras)

- **Zona horaria en `BusinessDayCalculator.calculateDeadline` (26/11/2026)**: devuelve medianoche UTC del día de calendario de Ecuador (`src/shared/services/deadline-calculator.service.ts`). TypeORM escribe las partes **locales** de un `Date` en columnas `date`, así que en un proceso con zona distinta de Ecuador guarda el día anterior. Es el mismo riesgo que se corrigió en `fecha_aprobacion` (TSK-015-N13, commit `0a19728`). Tarea futura: revisar los usos de `calculateDeadline` y de las columnas `date` que lo reciben, y decidir si se construye medianoche local con el día de Ecuador. No se toca en N13 ni en N20.

## Orden de ejecución (decisión 25/11/2026)

1. PR de docs (esta rama): spec v1.6.4 y este archivo.
2. TSK-015-N11: quitar `RESOLUCION_CREAR` a PRESIDENTE (solo datos).
3. TSK-015-N17: restringir `GET /resolutions/protocol/:id` (hecha, commit 8ceb016).
4. TSK-015-N22a: restringir lectura de `/storage/download-url` (GET y POST) y de `reception/document/:id` por la regla de prefijo y dueño (rama propia). Antes de N09.
5. TSK-015-N22b: restringir escritura de `/storage/upload-url` (hallazgo C, escritura), con la misma regla. Antes de N09.
6. TSK-015-N14: sembrar ANEXO_13 a 16 (solo datos).
7. TSK-015-N15: constante de 96 h.
8. TSK-015-N09 + TSK-015-N13: mismo PR, commits separados (N09 primero). Incluye N20 si EX se valida en el registro.
9. TSK-015-N22c: recepción sin prefijo, `/uploads` y `draft/` (después de N09).
10. TSK-015-N12: correo y Anexo 9 sin datos del evaluador (incluye la auditoría de respuestas del investigador y el hallazgo de N17 sobre columnas de `protocol`). Incluye el cierre del hallazgo Evaluador / tarea B7 si no se resuelve en N22a.
11. TSK-015-N10: fila «Subir resolución firmada».
12. TSK-015-N18: retirar `POST /resolutions` **cuando el frontend ya use el flujo nuevo**.
13. TSK-015-N19: carta de exención, en su propia especificación.
14. TSK-015-N28 (fase 1) y TSK-015-N29 (diseño, **descartada el 05/12/2026 por decisión de la usuaria**), registradas 28/11/2026 sin orden fijado. N28-1 queda bloqueada hasta decidir la asignación de los 140 pares (protocolo, código) duplicados a versiones (spec-003 RF-14.9).

Frontend (repo aparte, fuera de esta secuencia): TSK-015-N21 (acciones de PRESIDENTE) y TSK-015-N23 (sin fallback a la clave fija en subsanaciones).

Tareas que tocan `resolutions.service.ts`: N09 (no lo modifica, pero N13 sí), N12 (correo), N13 (líneas 203-237), N18 (legacy). Hacerlas en secuencia para evitar conflictos.

## Preguntas abiertas (Paso 0 — confirmar con la usuaria)

1. ~~Registro del resultado (TSK-015-N08)~~ **Cerrada 24/11/2026**: ruta, payload, permiso `PLENO_RESULTADO_REGISTRAR`, ventana, historial y supuesto de Sección II aprobados (RF-17.1 de spec-003 v1.6.2). El frontend usa solo Meetings.
2. ~~«Aprobado con condición»~~ **Cerrada 24/11/2026**: `dictamen_resultado = APROBADO_CON_CONDICION`; el estado tras el Anexo 15 es 19 (`REQUIERE_SUBSANACION_VERSION`); el 25 queda sin uso.
3. ~~Versión de la carta (TSK-015-N09)~~ **Cerrada 25/11/2026**: tabla propia `resolucion.cartas_firmadas`; `resolucion.resoluciones` queda legacy. Clave por versión generada por el backend (spec-003 v1.6.4, RF-17.4).
4. ~~Plazo de RF-17.5~~ **Cerrada**: se usa `plazo_condicion_dias` = 30 con el cálculo actual; no se cambia (ver pregunta 9).
5. **Anexo 9 «ya sin nombre»**: la usuaria lo indicó, pero `dev` lo incluye. ¿En qué rama está esa versión?
6. **Respuestas del investigador (TSK-015-N12)**: lista de endpoints que consume el investigador, para auditar nombre, correo y `userId` del evaluador. **Se resuelve en el Paso 0 de TSK-015-N12.**
7. ~~SUSPENDIDO en la sección II~~ **Cerrada**: la fila se mantiene en RF-09.2; `SUSPENDIDO` solo aplica a la Sección III y nunca a la Sección II.
8. **Frontend**: además del rótulo «Anexo 12», ¿hay otras pantallas con rótulos de anexos por corregir?
9. **Días hábiles (TSK-015-N13)**: AGENTS.md dice que los días hábiles se calculan solo con `BusinessDayCalculator`, pero `protocol-deadline.service.ts` usa un `addBusinessDays` propio (salta fines de semana, sin feriados). Confirmar qué cálculo se usa para `plazo_condicion_dias`.
10. **Cierre canónico (TSK-015-N16)**: ¿qué permiso protege el cierre (propuesta `PLENO_CERRAR`, solo SECRETARIA) y el cierre pasa la convocatoria a `CONCLUIDA`? Hoy solo el legacy lo hace (`calls.service.ts:472`).
11. **Conteo previo a la migración de esquema (TSK-015-N08)**: la usuaria corre en `ceish_db` la consulta de conteo de `dictamen_resultado`. Si hay valores no NULL, el CHECK fallaría y se decide antes de aplicar.

---

## Fase 1 — Seguimiento y Renovación (TSK-016-SGxx)

> **Fuente spec**: `specs/003-flujo-mvp/spec.md` v1.7.26, RF-15, RF-16.  
> **Prerequisito de cualquier tarea SG**: que `periodo_seguimiento_dias` sea enviado desde el frontend y almacenado (TSK-016-SG01).  
> **Restricción**: solo tareas listadas aquí; no crear módulos, tablas ni endpoints no descritos.

---

### TSK-016-SG01: Guardar la periodicidad de seguimiento desde la carta de aprobación (backend; prerequisito de todo el seguimiento)
- **Estado**: HECHA (rama `feat/SG01-periodicidad-carta`; resultados del 08/12/2026 abajo)
- **Prioridad**: CRÍTICA — bloquea SG02-SG14
- **División (08/12/2026)**: SG01 se divide en **SG01** (backend, esta tarea) y **SG01b** (frontend). El retiro del selector de `resolution-generator` va en una tarea aparte del frontend.
- **Descripción**: el registro de la carta firmada (`RegistrarCartaFirmadaDto`, `cartas-firmadas.service.ts`) no recibe la periodicidad, y `puenteResoluciones` escribe `periodo_seguimiento_dias = NULL` en el INSERT y en el UPDATE. Sin migración (la columna ya existe).
- **Requisito**: RF-15.1 v1.7.28 (periodicidad en el registro de la carta)
- **Decisiones de la usuaria (08/12/2026)**:
  - Campo nuevo opcional `followUpPeriodDays?: number` en `RegistrarCartaFirmadaDto`; solo 90, 180 o 365. Otro valor → 400 «La periodicidad debe ser de 90, 180 o 365 días.».
  - Solo con resultado `APROBADO_DEFINITIVO`; con otro resultado → 400 «La periodicidad solo aplica a la carta de aprobación definitiva.».
  - Con `APROBADO_DEFINITIVO`, `puenteResoluciones` guarda el valor; sin él queda NULL (el respaldo del tipo de estudio es de SG03).
  - Reemplazo: el valor nuevo reemplaza al anterior; sin valor se conserva el que había.
  - Valores en una sola constante (`PERIODOS_SEGUIMIENTO_DIAS`, `src/shared/deadlines/deadline-rules.ts`) usada por el DTO.
  - El legacy `POST /resolutions` no se toca.
- **Archivos afectados**:
  - Acción EDITAR: `src/shared/deadlines/deadline-rules.ts` — constante `PERIODOS_SEGUIMIENTO_DIAS`
  - Acción EDITAR: `src/modules/resolutions/application/dtos/cartas-firmadas.dto.ts` — campo `followUpPeriodDays`
  - Acción EDITAR: `src/modules/resolutions/application/services/cartas-firmadas.service.ts` — restricción al aprobado definitivo y escritura en `puenteResoluciones`
  - Acción EDITAR: `src/modules/resolutions/application/services/cartas-firmadas.service.spec.ts`, `test/cartas-firmadas.e2e-spec.ts`
- **Tests**: unitarios (90 → 90; sin campo → NULL; 120 → 400; con condición o no aprobado con el campo → 400; reemplazo con valor nuevo → se actualiza; reemplazo sin valor → se conserva). E2E: carta aprobada con 180 → columna 180; valor no permitido → 400.
- **Hecho cuando**: `npx tsc --noEmit` sin errores nuevos; unitarias y E2E de cartas pasan; mutaciones detectadas.
- [x] **Resultados (08/12/2026)**. Commits: `b4fb3e6` (docs), `cad9bd2` (código y pruebas).
  - Línea base (Paso 0): `tsc` con 2 errores preexistentes; 89 suites y 1395 pruebas unitarias.
  - Verificación, dos rondas con resultados iguales:
    - `npx tsc --noEmit`: solo los 2 errores preexistentes (`test/reception-checklist-version.e2e-spec.ts:328`, TS18048).
    - `npx jest`: `Test Suites: 89 passed, 89 total`; `Tests: 1402 passed, 1402 total` (+7 pruebas SG01-U-01 a SG01-U-07).
    - E2E `cartas-firmadas`: `Tests: 31 passed, 31 total` (+1 prueba del 400 y aserciones de la columna en 180 y de su conservación en el reemplazo).
    - E2E `cartas-firmadas-solicitudes`: `Tests: 13 passed, 13 total`.
    - E2E `ciclo-v1-completo`: `Tests: 1 todo, 59 passed, 60 total` (corrida a las 13:06 y 13:15 de Ecuador, antes de las 19:00 de DT-22; la prueba 6 pasó).
  - ESLint sobre los 5 archivos tocados: 0 problemas (en `dev` también 0).
  - Mutaciones (cada una revertida editando; `git diff --stat` igual al original después de revertir):

| Mutación | Qué se rompió | Prueba que falla | Resultado |
|---|---|---|---|
| M1: código anterior en `puenteResoluciones` (`periodo_seguimiento_dias = NULL` en el UPDATE y `NULL` en el INSERT) | Ya no guarda la periodicidad ni la conserva | Unitarias: SG01-U-01, SG01-U-02, SG01-U-06, SG01-U-07. E2E: «201 registra la versión 1, fija estado 17 y envía el correo sin adjuntos extra» y «201 registra la versión 2 con motivo, deja la 1 no vigente y el protocolo sigue en 17» | Unitarias `Tests: 4 failed, 70 passed, 74 total`; E2E `Tests: 2 failed, 29 passed, 31 total` |
| M2: sin `@IsIn(PERIODOS_SEGUIMIENTO_DIAS)` en el DTO | Acepta cualquier número | Unitaria: SG01-U-03. E2E: «400 si followUpPeriodDays no es 90, 180 ni 365 (TSK-016-SG01)» | Unitarias `Tests: 1 failed, 73 passed, 74 total`; E2E `Tests: 1 failed, 30 passed, 31 total` |
| M3: sin la restricción a `APROBADO_DEFINITIVO` (condición en `false`) | Acepta la periodicidad con condición o no aprobado | Unitarias: SG01-U-04, SG01-U-05 | `Tests: 2 failed, 72 passed, 74 total` |

  - Notas: en el UPDATE, `COALESCE($4::int, periodo_seguimiento_dias)` conserva el valor anterior cuando el reemplazo no trae el campo. Con otro resultado el campo nunca llega (400), y la primera carta con una fila legacy en `resoluciones` ya responde 409 (bloqueo legacy), así que la columna sigue en NULL para esos resultados. NO EJECUTADO: controles de residuos y convocatorias huérfanas en `ceish_test_db` (requieren credenciales de la base; las suites limpian lo que crean).

### TSK-016-SG01b: Selector de periodicidad en la etapa de resolución (frontend, repo aparte)
- **Estado**: PENDIENTE
- **Prerequisito**: SG01
- **Descripción**: selector de periodicidad (90, 180, 365 días) en `resolution-stage`, visible solo cuando el resultado es aprobado definitivo; envía `followUpPeriodDays` en el registro de la carta. El retiro del selector de `resolution-generator` (`periodicidadSeleccionada`) va en una tarea aparte.

---

### TSK-016-SG02: Migración — `seguimiento.agenda_entregables` + `fecha_vencimiento_aprobacion`
- **Estado**: HECHA
- **Bloquea**: SG03, SG04 _(SG05 retirada el 09/12/2026)_
- **Descripción**: Crear la tabla `seguimiento.agenda_entregables` (ver modelo en plan-rf15-seguimiento.md § 8) y añadir la columna `fecha_vencimiento_aprobacion DATE NULL` a `resolucion.resoluciones`. Las migraciones van en `src/migrations/` (TypeORM solo lee esa ruta; ver typeorm-cli.config.ts).
- **Requisito**: RF-15.1
- **Archivos afectados**:
  - Acción CREAR: `src/migrations/2000000000008-CreateAgendaEntregables.ts`
  - Acción CREAR: `src/modules/follow-up/domain/agenda-entregable.enums.ts`
  - Acción CREAR: `src/modules/follow-up/infrastructure/database/entities/agenda-entregable.orm-entity.ts`
  - Acción EDITAR: `src/modules/resolutions/infrastructure/database/resolution.entity.orm.ts` — añadir `fechaVencimientoAprobacion?: Date` (opcional)
- **Tests**: la migración aplica y revierte sin error en `ceish_test_db`; los CHECK y UNIQUE rechazan datos inválidos; la entidad ORM se instancia con los valores correctos
- **Hecho cuando**: `npm run migration:run` sin errores; la tabla existe con columnas, FK, CHECK, UNIQUE e índices correctos; `npm run migration:revert` restaura el estado anterior; `npx tsc --noEmit` sin errores nuevos; prueba unitaria de la entidad pasa
- **Resultados (08/12/2026)**:
  - `npx tsc --noEmit`: 2 errores preexistentes en `test/reception-checklist-version.e2e-spec.ts`; sin errores nuevos.
  - `npx jest`: **90 suites, 1407 tests**, todos verdes (+1 suite, +5 tests respecto a línea base 89/1402).
  - E2E `cartas-firmadas.e2e-spec.ts`: 31/31. E2E `cartas-firmadas-solicitudes.e2e-spec.ts`: 13/13. Ambos en dos pasadas.
  - ESLint: sin errores en los archivos tocados.
  - Migración aplica/revierte/aplica correctamente en `ceish_test_db`; CHECK y UNIQUE validados con transacción ROLLBACK.
  - Commits: `6bc2d81` docs, `1e1dee3` feat.
  - **Mutaciones**: (1) añadir `RENOVACION_AVAL` al enum `TipoHitoSeguimiento` → falla `TipoHitoSeguimiento solo contiene los tres valores canónicos`; (2) añadir `NO_VALIDO` al enum `EstadoHitoSeguimiento` → falla `EstadoHitoSeguimiento contiene exactamente los seis estados canónicos (sin NO_VALIDO)`.

---

### TSK-016-SG03: `GenerateScheduleUseCase` — crear agenda al confirmar carta de aprobación
- **Estado**: HECHA (rama `feat/SG03-generar-agenda`; resultados del 09/12/2026 abajo)
- **Prerequisito**: SG01, SG02
- **Descripción**: al registrar la carta firmada `APROBADO_DEFINITIVO`, dentro de la misma transacción de `registrar()` (después de `puenteResoluciones()` y antes del commit), generar los hitos de `seguimiento.agenda_entregables` (INFORME_INICIO, INFORME_AVANCE×N, INFORME_FINAL) y guardar `resoluciones.fecha_vencimiento_aprobacion`, con las reglas de RF-15.1 v1.7.30 (plan § 4, Algoritmo A). Si la agenda falla, se revierte todo el registro. Protocolos EX no reciben agenda. Si el protocolo ya tiene agenda, no hace nada. Corrige `ResultadoResolucionService.aplicar()` para que el reemplazo no sobrescriba `fecha_aprobacion`. Sin migración.
- **Requisito**: RF-15.1 v1.7.30 (Criterio EARS RF-15.1)
- **Decisiones de la usuaria (08 y 09/12/2026)**: ver RF-15.1 v1.7.30. Catálogo en `ceish_db` (consulta de la usuaria del 09/12/2026): IO 180 días, inicio sí, final sí; EI 90 días, inicio sí, final sí; EC 90 días, inicio no, final sí; EX 0 días, inicio no, final sí. El catálogo no se modifica.
- **Archivos afectados**:
  - Acción CREAR: `src/modules/follow-up/follow-up.module.ts` — registra y exporta `GenerateScheduleUseCase`
  - Acción CREAR: `src/modules/follow-up/domain/compute-follow-up-schedule.ts` — función pura del cálculo de fechas
  - Acción CREAR: `src/modules/follow-up/domain/compute-follow-up-schedule.spec.ts`
  - Acción CREAR: `src/modules/follow-up/application/use-cases/generate-schedule.use-case.ts` — recibe el `QueryRunner`; no importa nada de `resolutions`
  - Acción CREAR: `src/modules/follow-up/application/use-cases/generate-schedule.use-case.spec.ts`
  - Acción EDITAR: `src/shared/deadlines/deadline-rules.ts` y `deadline-rules.spec.ts` — `PLAZO_INFORME_FINAL_DIAS = 60`
  - Acción EDITAR: `src/modules/resolutions/application/services/cartas-firmadas.service.ts` y `cartas-firmadas.service.spec.ts` — invocar el caso de uso con `APROBADO_DEFINITIVO`; las pruebas de `ResultadoResolucionService` van en este spec (el servicio no tiene spec propio)
  - Acción EDITAR: `src/modules/resolutions/application/services/resultado-resolucion.service.ts` — no sobrescribir `fecha_aprobacion`
  - Acción EDITAR: `src/modules/resolutions/resolutions.module.ts` — importar `FollowUpModule`
  - Acción EDITAR: `test/cartas-firmadas.e2e-spec.ts` — pruebas E2E de la agenda
  - Acción EDITAR (solo limpieza, por la FK de `agenda_entregables` a `protocolos`): `test/cartas-firmadas-solicitudes.e2e-spec.ts`, `test/ciclo-v1-completo.e2e-spec.ts`, `test/ciclo-v2-completo.e2e-spec.ts`
- **Tests**: dominio (ejemplo de control; 90, 180 y 365; NULL con respaldo del tipo de estudio; 0; inicio o final desactivados; 31/01 + 30 días; aprobación el 29/02/2028; período con 29 de febrero y 365 sin avances; el día del vencimiento no cuenta). Caso de uso (filas y vencimiento; EX sin filas; agenda existente sin cambios). `ResultadoResolucionService` (la primera aprobación fija la fecha; el reemplazo la conserva). E2E (carta aprobada con 180 → filas y vencimiento; reemplazo sin cambios en la fecha de aprobación ni en la agenda; con condición o no aprobado sin agenda).
- **Hecho cuando**: `npx tsc --noEmit` sin errores nuevos; tests unitarios pasan; al confirmar la carta en test E2E se crean los hitos esperados; mutaciones detectadas
- [x] **Resultados (09/12/2026)**. Commits: `2eeea6e` (docs), `3fd4273` (código y pruebas).
  - Línea base (Paso 0): `tsc` con 2 errores preexistentes; 90 suites y 1407 pruebas unitarias.
  - Verificación, dos rondas con resultados iguales (entre las 22:32 y las 22:52 de Ecuador):
    - `npx tsc --noEmit`: solo los 2 errores preexistentes (`test/reception-checklist-version.e2e-spec.ts:328`, TS18048).
    - `npx jest`: `Test Suites: 92 passed, 92 total`; `Tests: 1433 passed, 1433 total` (+2 suites y +26 pruebas: 13 de la función de dominio SG03-D-01 a D-13, 6 del caso de uso SG03-C-01 a C-06, 5 en `cartas-firmadas.service.spec.ts` SG03-U-01 a U-05 y 2 de las constantes).
    - E2E `cartas-firmadas`: `Tests: 32 passed, 32 total` (+1 prueba: con condición o no aprobado no hay agenda; aserciones de la agenda con 180 días y del vencimiento en la carta v1, y de la fecha de aprobación, la agenda y el vencimiento sin cambios en el reemplazo).
    - E2E `cartas-firmadas-solicitudes`: `Tests: 13 passed, 13 total`.
    - E2E `ciclo-v1-completo`: `Tests: 1 todo, 59 passed, 60 total` (corrida después de las 19:00 de Ecuador, a las 22:33 y a las 22:51; la prueba 6 de DT-22 pasó en las dos).
    - E2E `ciclo-v2-completo`: `Tests: 2 todo, 52 passed, 54 total`.
    - E2E adicionales, una corrida (el legacy `POST /resolutions` también usa `ResultadoResolucionService.aplicar()`): `resolutions-legacy-v1-v3` `Tests: 2 passed, 2 total`; `resolutions-legacy-v2` `Tests: 1 passed, 1 total`.
  - ESLint sobre los 15 archivos tocados: 0 problemas.
  - Mutaciones (cada una revertida editando; `git diff --stat` igual al original después de revertir: `11 files changed, 294 insertions(+), 18 deletions(-)` más los 5 archivos nuevos sin seguimiento):

| Mutación | Qué se rompió | Prueba que falla | Resultado |
|---|---|---|---|
| M1: contar el día del vencimiento (`due > vencimiento` en lugar de `due >= vencimiento`, es decir `<=`) | Un avance que cae el día del vencimiento entra en la agenda | Unitaria: «SG03-D-07 el día del vencimiento no cuenta (73 días: el quinto cae el 15/01/2028)» | `Tests: 1 failed, 23 passed, 24 total` |
| M2: sin el respaldo del tipo de estudio (`period = resolutionPeriodDays`) | Con `periodo_seguimiento_dias` NULL no hay avances | Unitarias: «SG03-D-04 periodicidad NULL en la resolución: usa la del tipo de estudio» y «SG03-C-02: periodicidad NULL en la resolución → usa la del tipo de estudio (90)» | `Tests: 2 failed, 22 passed, 24 total` |
| M3: sin la exclusión de EX en el caso de uso | Un EX recibe agenda y vencimiento | Unitaria: «SG03-C-03: EX no inserta nada ni toca resoluciones» | `Tests: 1 failed, 23 passed, 24 total` |
| M4: código anterior de `aplicar()` (sobrescribe `fecha_aprobacion` con la fecha del día en cada aprobación) | El reemplazo cambia la fecha de aprobación | Unitaria: «SG03-U-05: un reemplazo de la carta aprobada conserva la fecha de aprobación». E2E: «201 registra la versión 2 con motivo, deja la 1 no vigente y el protocolo sigue en 17» | Unitarias `Tests: 1 failed, 161 passed, 162 total`; E2E `Tests: 1 failed, 31 passed, 32 total` |
| M5: regenerar la agenda en el reemplazo (borra la agenda existente y la vuelve a crear) | El reemplazo cambia la agenda y el vencimiento | Unitaria: «SG03-C-04: con agenda existente (reemplazo de la carta) no hace nada». E2E: «201 registra la versión 2 con motivo, deja la 1 no vigente y el protocolo sigue en 17» | Unitarias `Tests: 1 failed, 161 passed, 162 total`; E2E `Tests: 1 failed, 31 passed, 32 total` |

  - Notas:
    - M1 solo se detecta con una periodicidad que no es de las permitidas (73 días, la prueba D-07): con 90 y 180 ningún avance cae en el vencimiento, y con 365 la regla de «anual sin avances» ya los excluye.
    - «Anual sin avances» se implementa como «periodicidad de 365 días o más no genera avances» (`PERIODICIDAD_ANUAL_DIAS = 365`, constante local de `compute-follow-up-schedule.ts`): sin ella, con un período de 366 días (29 de febrero) el avance de 365 días caería un día antes del vencimiento (prueba D-12).
    - Las pruebas de `ResultadoResolucionService` (SG03-U-04 y U-05) van en `cartas-firmadas.service.spec.ts`: el servicio no tiene spec propio y no estaba autorizado crearlo.
    - La corrección de `aplicar()` también aplica al legacy `POST /resolutions` (comparte el servicio); sus E2E pasan.
    - Además de `test/cartas-firmadas.e2e-spec.ts`, la limpieza de `cartas-firmadas-solicitudes`, `ciclo-v1-completo` y `ciclo-v2-completo` borra `seguimiento.agenda_entregables` antes que los protocolos (FK); sin esa línea, su limpieza fallaría.
    - En el E2E del reemplazo, la `fecha_aprobacion` del protocolo de prueba (`ZZ_TEST_CAR_`) se adelanta 40 días con SQL antes del reemplazo, para que una sobrescritura con la fecha del día sea visible.
    - Fuera de la lista de verificación: `resolutions-herencia-evaluadores-v2` da `Tests: 33 failed, 18 passed, 51 total` (409 en `upload-url`, antes del registro) tanto en esta rama como en `dev` (`8316313`, worktree temporal ya borrado). No es de esta tarea.
    - NO EJECUTADO: controles de residuos y convocatorias huérfanas con consultas directas a `ceish_test_db`. El `afterAll` de `cartas-firmadas` comprueba 0 protocolos `ZZ_TEST_CAR_` (con la FK, eso implica 0 filas de agenda de esos protocolos).

---

### TSK-016-SG03b: Backfill de la agenda de los protocolos ya aprobados
- **Estado**: HECHA (rama `chore/SG03b-backfill-agenda-seguimiento`; resultados del 17/12/2026 abajo). Pendiente de la usuaria: ejecutar el comando con `--apply`.
- **Prerequisito**: SG03. No confundir con TSK-016-SG01b (selector de periodicidad, frontend).
- **Descripción**: comando de consola que crea la agenda de seguimiento de los protocolos en estado 17 que no la tienen, reutilizando `GenerateScheduleUseCase`. Por defecto solo simula (`preview()`, sin INSERT ni UPDATE); `--apply` escribe, una transacción por protocolo.
- **Requisito**: RF-15.1 v1.7.43 (decisión 72)
- **Uso** (no hay script en `package.json`): `npx ts-node -r tsconfig-paths/register src/cli/backfill-follow-up-schedule.cli.ts [--apply] [--base=aprobacion|hoy]`, con `MIGRATION_CONFIRM_DB` igual a `DB_NAME`. En PowerShell: `$env:MIGRATION_CONFIRM_DB='<base>'` antes del comando. En `ceish_db` lo ejecuta la usuaria.
- **Archivos afectados**:
  - Acción CREAR: `src/cli/backfill-follow-up-schedule.cli.ts` y `src/cli/backfill-follow-up-schedule.cli.spec.ts`
  - Acción CREAR: `test/follow-up-backfill.e2e-spec.ts`
  - Acción EDITAR: `src/modules/follow-up/application/use-cases/generate-schedule.use-case.ts` y su spec — `preview()` y `baseDate` opcional
  - Acción EDITAR: `src/modules/follow-up/domain/compute-follow-up-schedule.ts` y su spec — fecha base opcional de los informes de inicio y avance
- **Tests**: unitarias del cálculo y del caso de uso (`preview()` no escribe; sin `baseDate` usa `fecha_aprobacion`; con `baseDate` solo se mueven inicio y avances) y del comando (simulación por defecto; solo `--apply` escribe; `--base` inválido; sin `MIGRATION_CONFIRM_DB` o distinto de `DB_NAME`). E2E sobre `ceish_test_db` con protocolos `ZZ_TEST_BKF_`.
- **Fuera de alcance**: el legacy `POST /resolutions`, que aprueba sin crear agenda (DT-37).
- **Hecho cuando**: `npx tsc --noEmit` sin errores nuevos; unitarias y E2E pasan dos veces; mutaciones detectadas
- [x] **Resultados (17/12/2026)**. Commits: `de9d02e` (docs), `e8583d7` (código y pruebas).
  - Línea base en `fdfc0e8`: `tsc` con los 2 errores de DT-31; 94 suites y 1572 pruebas unitarias.
  - Verificación, dos rondas con resultados iguales: `npx tsc --noEmit`, solo los 2 errores de DT-31; `npx jest`: `Test Suites: 95 passed, 95 total`, `Tests: 1593 passed, 1593 total` (+1 suite, +21 pruebas); E2E `follow-up-backfill` `Tests: 6 passed, 6 total`; `cartas-firmadas` `Tests: 32 passed, 32 total`; `follow-up-schedule` `Tests: 14 passed, 14 total`. ESLint y Prettier sin problemas en los archivos tocados.
  - Comando real en `ceish_test_db`, solo simulación: 2 protocolos por crear, 0 omitidos, 0 errores, código de salida 0. Sin `MIGRATION_CONFIRM_DB`, con otro valor o con `--base=ayer`: código 1 sin conectarse.
  - Residuos en `ceish_test_db`: 0 protocolos `ZZ_TEST_BKF_` y 0 usuarios de prueba; convocatorias huérfanas: 57.
  - Mutaciones (cada una revertida editando; hash del archivo igual al original):

| Mutación | Prueba que falla (una de ellas) | Unitarias | E2E |
|---|---|---|---|
| M1: la simulación llama a `execute()` | «sin opciones (simulación): lista los hitos y no escribe ninguna fila» | `3 failed, 37 passed` | `2 failed, 4 passed` |
| M2: sin `SKIPPED_EXISTING` | «un segundo --apply no crea nada» | `2 failed, 38 passed` | `3 failed, 3 passed` |
| M3: se ignora `--base=hoy` | «--base=hoy cuenta los informes desde CURRENT_DATE sin cambiar fecha_aprobacion, el vencimiento ni el informe final» | `1 failed, 39 passed` | `1 failed, 5 passed` |
| M4: `hoy` mueve el vencimiento | «SG03b-D-01 con fecha base propia solo se mueven inicio y avances; vencimiento y final salen de la aprobación» | `2 failed, 38 passed` | `1 failed, 5 passed` |
| M5: `hoy` sobrescribe `fecha_aprobacion` | «SG03b-C-03: execute con baseDate mueve inicio y avances, no el vencimiento ni el final, y no toca protocolos» | `1 failed, 39 passed` | `1 failed, 5 passed` |
| M6: sin la protección de la base | «sin definir → aborta sin conectarse» y «distinta de DB_NAME → aborta sin conectarse» | `2 failed, 38 passed` | no la detecta (`6 passed`) |
| M7: `--apply` por defecto | «sin opciones: simulación con base en la aprobación» | `4 failed, 36 passed` | `2 failed, 4 passed` |
| M8a: sin el filtro de estado 17 | «EX, no aprobados y los que ya tenían agenda quedan intactos» | no la detecta (`40 passed`: el filtro está en el SQL) | `4 failed, 2 passed` |
| M8b: sin el filtro de EX | «SG03-C-03: EX no inserta nada ni toca resoluciones» | `2 failed, 38 passed` | `4 failed, 2 passed` |

  - Notas:
    - La E2E acota el repositorio real a los protocolos `ZZ_TEST_BKF_`: la base tiene otros aprobados sin agenda que la suite no debe tocar.
    - `ceish_test_db` está en UTC: entre las 19:00 y las 24:00 de Ecuador, `CURRENT_DATE` ya es el día siguiente. Afecta a `--base=hoy` y a la marca de vencido.
    - El mensaje de aborto de `typeorm-cli.config.ts` sugiere `typeorm migration:run`; es el texto compartido con las migraciones y no se cambió.
    - NO EJECUTADO: el comando con `--apply` fuera de la E2E; cualquier ejecución en `ceish_db`; la suite E2E completa (la corre la usuaria).

---

### TSK-016-SG04: `GET /api/follow-up/protocols/:id/schedule` — agenda del protocolo
- **Estado**: COMPLETADA — commit `37af471` (2026-12-09)
- **Prerequisito**: SG03
- **Descripción**: Endpoint que devuelve la agenda de entregables de `seguimiento.agenda_entregables`. Acceso: investigador principal (por `investigador_principal_id`) o `RESOLUCION_HISTORIAL`; los demás reciben 404. Estado devuelto tal como se guarda; `diasRestantes` calculado en SQL. Ver RF-15.6 (v1.7.31).
- **Requisito**: RF-15.6
- **Archivos afectados**:
  - Acción CREAR: `src/modules/follow-up/infrastructure/controllers/follow-up.controller.ts` (GET `:id/schedule`)
  - Acción CREAR: `src/modules/follow-up/application/use-cases/get-schedule.use-case.ts`
  - Acción EDITAR: `src/modules/follow-up/follow-up.module.ts` (registrar controlador y TypeORM entity)
- **Tests**:
  - Unitarias: acceso permitido/denegado, orden de hitos, protocolo sin agenda
  - E2E (`test/follow-up-schedule.e2e-spec.ts`): investigador dueño 200; Secretaría y Presidencia 200; otro investigador 404; evaluador 404; sin token 401; protocolo inexistente 404; protocolo sin agenda 200 con hitos []; diasRestantes negativo para hito con fecha pasada
- **Hecho cuando**: `npx tsc --noEmit` sin errores nuevos; E2E pasa
- **Resultados (09/12/2026)**:
  - `npx tsc --noEmit`: 2 errores preexistentes en `test/reception-checklist-version.e2e-spec.ts:328`, ninguno nuevo.
  - Unitarias: 1445 passed, 93 suites.
  - E2E `follow-up-schedule`: **13 passed** (×2 ejecuciones consecutivas estables).
  - Mutaciones:
    | # | Mutación | Detectada por | Tests: X failed |
    |---|---|---|---|
    | 1 | Quitar comprobación de dueño | Unitarias (`canReadSchedule` + 4 casos de uso) | 5 failed, 7 passed |
    | 2 | Permitir a cualquiera con sesión | Unitarias (3 casos de denegación) | 4 failed, 8 passed |
    | 3 | Signo invertido en `diasRestantes` | E2E (`diasRestantes negativo para el hito con fecha pasada`) | 1 failed, 12 passed |
    | 4 | Quitar `ORDER BY` | E2E (`diasRestantes negativo` + `hitos ordenados por fechaVencimiento ASC`) — seed invertido (AVANCE primero) en commit `12553a2` | 2 failed, 11 passed |

---

### TSK-016-SG05: `PUT /api/follow-up/protocols/:id/schedule` — configurar agenda (Secretaría al emitir la carta)
- **Estado**: **RETIRADA** (09/12/2026 — v1.7.32)
- **Motivo de retiro**: La Secretaría solo elige el período de seguimiento (90, 180 o 365 días) en la carta `APROBADO_DEFINITIVO` (SG01); las fechas de la agenda las calcula el sistema según el PET a partir de ese período (SG03). No existe ni se implementará un endpoint de configuración manual de fechas. El prerrequisito real para la cadena SG06 en adelante es SG04, que provee la agenda.

> **Texto original conservado:**
> - ~~**Estado**: PENDIENTE — **REQUIERE REESCRITURA** (v1.7.31): la descripción actual contradice que las fechas las calcula el sistema (SG03); el alcance real de SG05 (p. ej., permitir ajustes manuales post-generación) debe aclararse en su Paso 0 antes de implementar.~~
> - ~~**Prerequisito**: SG04~~
> - ~~**Descripción**: Endpoint que permite a la Secretaría configurar las fechas de vencimiento de los hitos al emitir la carta. No permite cambiar `tipo_hito`. (Pendiente de redefinición — ver nota de estado.)~~
> - ~~**Requisito**: RF-15.1~~
> - ~~**Archivos afectados**:~~
>   - ~~Acción EDITAR: `src/modules/follow-up/infrastructure/controllers/follow-up.controller.ts` (PUT `:id/schedule`)~~
>   - ~~Acción CREAR: `src/modules/follow-up/application/use-cases/update-schedule.use-case.ts`~~
> - ~~**Tests**: E2E: Secretaría puede configurar fechas; Investigador recibe 403; fechas anteriores a hoy son rechazadas~~
> - ~~**Hecho cuando**: `npx tsc --noEmit` sin errores; E2E pasa~~

---

### TSK-016-SG06: Migración — `seguimiento.informes_entregados` y tipos de documento de seguimiento
- **Estado**: HECHA (rama `feat/SG06-informes-entregados`; resultados del 09/12/2026 abajo)
- **Prerequisito**: SG04
- **Bloquea**: SG07
- **Descripción**: Crear la tabla `seguimiento.informes_entregados` (modelo en plan-rf15-seguimiento.md § 8) y, en la misma migración, sembrar en `catalogos.tipos_documento` `ANEXO_17` «Informe periódico de avance», `ANEXO_18` «Informe final» e `INFORME_INICIO` «Informe de inicio de actividades», con el patrón de `2000000000003-SeedTiposDocumentoAnexos13a16` (idempotente con `WHERE NOT EXISTS`, sin `tipo_documento_estudio`). Las 4 tablas legacy del esquema `seguimiento` no se tocan.
- **Requisito**: RF-15.2 (v1.7.33)
- **Decisiones de la usuaria (09/12/2026)**: ver spec v1.7.33. Sin `convocatoria_id` (SG08; id de convocatoria UUID). Varios informes por hito, uno solo sin pronunciamiento (índice único parcial). CHECK de `pronunciamiento` `APROBADO`, `OBSERVADO`, `CIERRE_DEFINITIVO` (sin `CONVALIDADO`). Fechas `timestamp` sin zona, igual que `agenda_entregables`. `down()` aborta si `informes_entregados` tiene filas o si algún documento o relación referencia los 3 tipos de documento; si no, borra los 3 tipos y la tabla.
- **Archivos afectados**:
  - Acción CREAR: `src/migrations/2000000000009-CreateInformesEntregados.ts`
  - Acción CREAR: `src/modules/follow-up/infrastructure/database/entities/informe-entregado.orm-entity.ts` (no se registra en `follow-up.module.ts`: igual que `AgendaEntregableOrmEntity`, el módulo usa SQL con `DataSource`)
  - Acción EDITAR: `src/modules/follow-up/domain/agenda-entregable.enums.ts` — enum `PronunciamientoInformeSeguimiento` con los valores de `EstadoHitoSeguimiento`
  - Acción EDITAR: `src/modules/follow-up/infrastructure/database/entities/agenda-entregable.orm-entity.spec.ts` — prueba del enum
  - Acción CREAR: `test/follow-up-informes-entregados.e2e-spec.ts` — integración sobre `ceish_test_db`
- **Tests**: integración (insertar un informe válido; segundo informe del mismo hito con el primero sin pronunciamiento → viola el índice; con el primero `OBSERVADO` se permite; `CONVALIDADO` viola el CHECK; FK inexistente falla; los 3 tipos de documento existen). Migración aplica, revierte y vuelve a aplicar en `ceish_test_db`.
- **Hecho cuando**: tabla existe con columnas, FK, CHECK e índices correctos; los 3 tipos existen; `migration:revert` restaura; pruebas pasan; mutaciones detectadas
- [x] **Resultados (09/12/2026)**. Commits: `b02fb1b` (docs), `373b2a1` (código y pruebas).
  - Migración en `ceish_test_db`: `migration:run` crea la tabla (`\d`: 10 columnas, PK, 3 FK, `ck_ie_pronunciamiento`, `uq_ie_hito_en_revision` parcial `WHERE pronunciamiento IS NULL`, `idx_ie_agenda_entregable_id`, `idx_ie_protocolo_id`) y siembra ANEXO_17, ANEXO_18 e INFORME_INICIO (ids 167 a 169 en esa base; `es_obligatorio` y `es_condicional` en false; 0 filas en `tipo_documento_estudio`). `migration:revert` borra la tabla y los 3 tipos (última migración vuelve a 2000000000008); `migration:run` la aplica otra vez.
  - Verificación, dos rondas con resultados iguales:
    - `npx tsc --noEmit`: solo los 2 errores preexistentes (`test/reception-checklist-version.e2e-spec.ts:328`, TS18048).
    - `npx jest`: `Test Suites: 93 passed, 93 total`; `Tests: 1446 passed, 1446 total` (+1 prueba: enum `PronunciamientoInformeSeguimiento`).
    - E2E `follow-up-informes-entregados`: `Tests: 10 passed, 10 total` (7 de tabla y catálogo, 3 de `down()` en transacción con ROLLBACK).
    - E2E `follow-up-schedule`: `Tests: 13 passed, 13 total`.
    - ESLint sobre los 5 archivos tocados: 0 problemas.
    - `ceish_test_db`: 0 protocolos `ZZ_TEST_%`, 0 filas en `informes_entregados`, 0 hitos de protocolos de prueba, 0 usuarios de prueba de SG04 y SG06; convocatorias huérfanas: 57.
    - `migration:show`: `[X] 123 CreateInformesEntregados2000000000009`.
  - Mutaciones en la migración (cada una: revertir, editar, aplicar, E2E, revertir, restaurar editando; después de restaurar, `git diff --stat` igual a `5 files changed, 576 insertions(+)` y la migración idéntica a la copia de referencia):

| Mutación | Qué se rompió | Prueba que falla | Resultado |
|---|---|---|---|
| M1: índice único sin `WHERE pronunciamiento IS NULL` | Un hito ya no admite historial | «con el primero OBSERVADO se permite un segundo informe del mismo hito (historial)», «acepta los tres pronunciamientos válidos», «una FK inexistente falla (hito, protocolo y usuario)» | `Tests: 3 failed, 7 passed, 10 total` |
| M2: sin el índice `uq_ie_hito_en_revision` | Dos informes en revisión del mismo hito | «un segundo informe del mismo hito con el primero sin pronunciamiento viola el índice único parcial», «con el primero OBSERVADO se permite un segundo informe del mismo hito (historial)» | `Tests: 2 failed, 8 passed, 10 total` |
| M3: `CONVALIDADO` en el CHECK | Se acepta un desenlace sin respaldo en el PET | «un pronunciamiento inválido (CONVALIDADO) viola el CHECK», «acepta los tres pronunciamientos válidos» | `Tests: 2 failed, 8 passed, 10 total` |
| M4: sin el seed de `INFORME_INICIO` | Falta un tipo de documento | «los 3 tipos de documento de seguimiento existen, una vez cada uno y sin relación con tipos de estudio» | `Tests: 1 failed, 9 passed, 10 total` |

  - Notas:
    - En M1, la prueba de FK falla por arrastre: el índice sin `WHERE` rechaza antes la fila del hito de avance (23505 en vez de 23503). En M2, la prueba del historial falla porque espera 2 filas y encuentra 3.
    - Fechas `timestamp` sin zona por decisión de la usuaria: `agenda_entregables` usa `timestamp` y `cartas_firmadas.subido_en` usa `timestamptz` (verificado en la migración y en `ceish_test_db`).
    - `InformeEntregadoOrmEntity` no se registra en `follow-up.module.ts`: el módulo usa SQL con `DataSource` y `AgendaEntregableOrmEntity` tampoco está registrada.
    - El `down()` también revisa `recepcion.documentos` y `catalogos.tipo_documento_estudio` (las únicas FK hacia `tipos_documento` en `ceish_test_db`).
    - NO EJECUTADO: la migración en `ceish_db` (la aplica la usuaria) y la suite E2E completa.

---

### TSK-016-SG07: `POST …/deliverables/:deliverableId/upload-url` y `POST …/submit` — subida de informe
- **Estado**: HECHA (rama `feat/SG07-subir-informe`; resultados del 09/12/2026 abajo)
- **Prerequisito**: SG06
- **Descripción (spec v1.7.34)**: El investigador principal sube el PDF del informe al hito en dos pasos, igual que la carta firmada. (1) `POST /api/follow-up/protocols/:id/deliverables/:deliverableId/upload-url` → `{ uploadUrl, claveArchivo, tipoDocumento }`; valida acceso y estado; no registra nada. (2) `POST …/submit` con `{ claveArchivo }` → verifica el objeto (PDF, cabecera `%PDF-`, hasta 10 MB) y, en una transacción, `SELECT … FOR UPDATE` del hito, `INSERT` en `informes_entregados` (`fecha_entrega = NOW()`) y `UPDATE` del hito a `PRESENTADO`; 201. La clave debe nombrar el mismo protocolo y hito (si no, 400). Acceso: solo `investigador_principal_id`; los demás o protocolo inexistente → 404 «Protocolo no encontrado.»; hito inexistente o ajeno → 404 «Hito no encontrado.». Estados: `PENDIENTE` y `OBSERVADO` se aceptan (sin orden entre hitos; con `OBSERVADO` el informe anterior conserva su pronunciamiento); `VENCIDO` → 409 «El hito está vencido y no admite nuevas entregas.»; `PRESENTADO` (o choque con el índice único parcial) → 409 «Ya hay un informe en revisión para este hito.»; `APROBADO`/`CIERRE_DEFINITIVO` → 409 «El hito ya está cerrado.». Tipo de documento derivado de `tipo_hito`. Regla de almacenamiento `INFORME_SEGUIMIENTO` y su política. `GET …/schedule` llena `informe` con el último informe del hito.
- **Requisito**: RF-15.2, RF-15.3 (resubida), RF-15.6 (`informe`), RF-17.6 (regla de almacenamiento)
- **Archivos afectados**:
  - Acción EDITAR: `src/modules/follow-up/infrastructure/controllers/follow-up.controller.ts`
  - Acción CREAR: `src/modules/follow-up/application/use-cases/request-deliverable-upload.use-case.ts` (paso 1, upload-url)
  - Acción CREAR: `src/modules/follow-up/application/use-cases/submit-deliverable.use-case.ts` (paso 2, submit; exporta la carga del hito y la regla pura del estado que usan los dos pasos)
  - Acción CREAR: `src/modules/follow-up/application/use-cases/submit-deliverable.use-case.spec.ts` (pruebas de los dos casos de uso)
  - Acción CREAR: `src/modules/follow-up/application/dtos/submit-deliverable.dto.ts`
  - Acción EDITAR: `src/modules/follow-up/follow-up.module.ts`
  - Acción EDITAR: `src/modules/follow-up/domain/agenda-entregable.enums.ts` (tipo de documento por tipo de hito)
  - Acción EDITAR: `src/modules/follow-up/application/use-cases/get-schedule.use-case.ts` y su `.spec.ts`
  - Acción EDITAR: `src/shared/storage/domain/storage-key.ts` (regla `INFORME_SEGUIMIENTO`)
  - Acción EDITAR: `src/modules/storage-access/application/storage-key-access.policy.ts` y su `.spec.ts`
  - Acción CREAR: `test/follow-up-submit-deliverable.e2e-spec.ts`
  - Acción EDITAR: `test/follow-up-schedule.e2e-spec.ts` (`informe` lleno y limpieza de `informes_entregados`)
- **Tests**: unitarias de los casos de uso (cada estado, acceso, hito ajeno, clave de otro hito, PDF inválido o grande), de `parseStorageKey` y de la política (lectura y escritura). E2E: flujo completo (upload-url, subida, submit 201, GET /schedule con `PRESENTADO` e `informe`); `VENCIDO`, `PRESENTADO` y `APROBADO` → 409; `OBSERVADO` → resubida 201 con 2 filas; otro investigador, Secretaría y hito de otro protocolo → 404; sin token 401; clave de otro hito y PDF inválido → 400.
- **Hecho cuando**: `npx tsc --noEmit` sin errores nuevos; unitarias y E2E pasan
- [x] **Resultados (09/12/2026)**. Commits: `312b11c` (docs), `317c172` (código y pruebas).
  - Cambio respecto de la lista de archivos: `storage-access.module.ts` **no se modificó**. Registrar `AgendaEntregableOrmEntity` con `TypeOrmModule.forFeature` rompe el arranque (`DataTypeNotSupportedError: Data type "Object" in "AgendaEntregableOrmEntity.tipoHito"`: la entidad nunca estuvo registrada). La política lee el estado del hito con `DataSource` (SQL), igual que `FollowUpModule`; la entidad no se tocó.
  - Reutilizado: `IStorageService`, `TAMANO_MAXIMO_CARTA_BYTES` y `CABECERA_PDF` (`carta-firmada-rules.ts`), `CONTENT_TYPE_PDF` (`storage-key-access.policy.ts`), `canReadResolution` (lectura de la política). No se movió ninguna constante. La verificación del objeto (`verificarArchivo`/`rechazarArchivo`, mismos mensajes que la carta) se repite en `SubmitDeliverableUseCase` porque en `CartasFirmadasService` es privada; extraerla tocaría el flujo de cartas, fuera del alcance (posible deuda técnica).
  - Efecto lateral de la regla nueva: `protocols/{id}/follow-up/…` ya no se interpreta como `PROTOCOLO_EVALUACION`; por eso `POST /evaluations/submit` deja de aceptar una clave de seguimiento como `reportPath` (DT-09 exige `PROTOCOLO_EVALUACION`).
  - Verificación, dos rondas:
    - `npx tsc --noEmit`: solo los 2 errores preexistentes (`test/reception-checklist-version.e2e-spec.ts:328`, TS18048), en las dos rondas.
    - `npx jest`: `Test Suites: 94 passed, 94 total`; `Tests: 1514 passed, 1514 total`, en las dos rondas (antes 93 y 1446).
    - E2E (10 suites en una ejecución con `--runInBand`): `follow-up-submit-deliverable` 13/13, `follow-up-schedule` 14/14 (antes 13: se quitó «informe siempre null hasta SG06» y se agregaron 2), `follow-up-informes-entregados`, `storage-access`, `cartas-firmadas`, `cartas-firmadas-solicitudes`, `resolutions-requisitos-heredados-v2` y `resolutions-herencia-evaluadores-v2` pasan en las dos rondas.
      - Ronda 1: `Test Suites: 2 failed, 8 passed, 10 total`; `Tests: 2 failed, 3 todo, 286 passed, 291 total`.
      - Ronda 2: `Test Suites: 1 failed, 9 passed, 10 total`; `Tests: 1 failed, 3 todo, 287 passed, 291 total`.
      - `ciclo-v1-completo` «6. el investigador acepta los tiempos y la Presidenta asigna evaluadores…» falla en las dos rondas (esperado `2026-12-23T04:59:59.999Z`, recibido `2026-12-22T04:59:59.999Z`). **Preexistente**: falla igual en `dev` (`e42098d`, worktree aparte, misma prueba y mismas fechas).
      - `ciclo-v2-completo` «dos finalize simultáneos…» falló en la ronda 1 por timeout de 120 s (suite 414 s) y pasó en la ronda 2 (257 s); en `dev` pasó (266 s). Intermitente en 1 de 2 ejecuciones; no se declara preexistente. La prueba es de concurrencia de recepción/activación de heredados y no usa follow-up ni la regla de almacenamiento.
    - ESLint sobre los 14 archivos tocados: 0 errores; 1 advertencia en `storage-key-access.policy.spec.ts:1` (directiva `no-explicit-any` sin uso), igual en `dev`.
    - Residuos: los `afterAll` de `follow-up-submit-deliverable` (protocolos, usuarios e informes `ZZ_TEST_SG07_`) y de `follow-up-schedule` comprueban 0 y pasaron. NO EJECUTADO: la consulta directa de residuos y de convocatorias huérfanas en `ceish_test_db` (permiso denegado en la sesión); estas suites no crean convocatorias.
  - Mutaciones (cada una revertida editando; después de revertir, `git diff --stat` igual a `10 files changed, 479 insertions(+), 29 deletions(-)` y los 5 archivos nuevos idénticos a su copia de respaldo):

| Mutación | Qué se rompió | Pruebas que fallan | Resultado |
|---|---|---|---|
| M1: aceptar VENCIDO (`rechazoEntregaInforme` devuelve null) | Entrega sobre un hito vencido | Unitarias: «VENCIDO → El hito está vencido…», «hito VENCIDO → 409 sin firmar URL», «hito VENCIDO → 409 sin verificar el archivo ni abrir transacción», «escritura › hito VENCIDO → 409». E2E: «hito vencido → 409 en upload-url y en submit, sin registrar» | Unit `Tests: 4 failed, 155 passed, 159 total`; E2E `Tests: 1 failed, 12 passed, 13 total` |
| M2: sin el `UPDATE` a PRESENTADO | El hito queda PENDIENTE u OBSERVADO | Unitaria: «hito PENDIENTE → inserta con NOW(), pasa a PRESENTADO y confirma». E2E: «flujo completo…», «OBSERVADO → resubida 201…» | Unit `Tests: 1 failed, 39 passed, 40 total`; E2E `Tests: 2 failed, 11 passed, 13 total` |
| M3: sin la comprobación de dueño (solo protocolo existente) | Cualquier usuario sube | Unitarias: «otro usuario → 404 de protocolo», «otro investigador → 404 de protocolo», «protocolo sin investigador → 404 de protocolo». E2E: «otro investigador → 404…», «Secretaría → 404…» | Unit `Tests: 3 failed, 37 passed, 40 total`; E2E `Tests: 2 failed, 11 passed, 13 total` |
| M4: hito buscado solo por id (sin `AND protocolo_id`) | Hito de otro protocolo aceptado | Unitaria: «hito de otro protocolo → 404 de hito (la consulta filtra por protocolo)». E2E: «hito de otro protocolo → 404 «Hito no encontrado.»» | Unit `Tests: 1 failed, 39 passed, 40 total`; E2E `Tests: 1 failed, 12 passed, 13 total` |
| M5: sin `assertClaveDelHito` | Clave de otro hito registrada | Unitarias: «clave de … → 400 sin verificar el archivo» (3 casos), «clave mal formada → 400». E2E: «clave de otro hito → 400 sin registrar», «PDF inválido…» (por arrastre: el hito quedó PRESENTADO) | Unit `Tests: 4 failed, 36 passed, 40 total`; E2E `Tests: 2 failed, 11 passed, 13 total` |
| M6: aceptar PRESENTADO | Doble envío | Unitarias: «PRESENTADO → Ya hay un informe en revisión…», «hito PRESENTADO → 409 sin firmar URL», «hito PRESENTADO → 409 sin verificar el archivo…», «el estado cambió a PRESENTADO antes del bloqueo → 409 y rollback», «escritura › hito PRESENTADO → 409». E2E: «hito presentado → 409 en upload-url y en submit, sin registrar» | Unit `Tests: 5 failed, 154 passed, 159 total`; E2E `Tests: 1 failed, 12 passed, 13 total` |
| M7: GET con `ORDER BY ie.fecha_entrega ASC, ie.id ASC` | Devuelve el primer informe | Unitaria: «SG07: la consulta toma el último informe por fecha_entrega e id». E2E schedule: «SG07: informe = último por fecha_entrega (no por id)…»; E2E submit: «OBSERVADO → resubida 201…» | Unit `Tests: 1 failed, 14 passed, 15 total`; E2E schedule `Tests: 1 failed, 13 passed, 14 total`; E2E submit `Tests: 1 failed, 12 passed, 13 total` |
| M8: política, lectura `INFORME_SEGUIMIENTO` sin comprobación | Cualquiera lee el informe | «lectura › investigador principal → permitido» (espera la consulta del protocolo), «lectura › otro investigador → 404», «lectura › EVALUACION_INFORMES sin RESOLUCION_HISTORIAL → 404», «lectura › protocolo inexistente → 404» | `Tests: 4 failed, 115 passed, 119 total` |

  - Notas:
    - En M6, la E2E «doble envío sobre el hito ya PRESENTADO» no falla: el índice único parcial devuelve el mismo 409. Por eso el hito `presentado` de la E2E se siembra sin fila de informe.
    - En M5 la reversión automática no aplicó (texto vacío); se restauró editando y se comprobó con la copia de respaldo y con la unitaria (40/40).
    - NO EJECUTADO: la suite E2E completa (la corre la usuaria).

---

### TSK-016-SG08: Conectar informes en Sección III de la Convocatoria — DIVIDIDA
- **Estado**: DIVIDIDA (14/12/2026, spec v1.7.35, decisión 41) en SG08a a SG08e. El Paso 0 de SG08 se hizo sobre `dev` 1eb326a; sus decisiones son las 35 a 41 de la spec v1.7.35.
- **Texto original conservado**: ~~La Secretaría puede incluir informes de seguimiento (`PRESENTADO`) en la Sección III de una Convocatoria al Pleno. Requiere análisis de columnas adicionales en `evaluacion.convocatoria_protocolos` (pendiente 9 del spec). Coordinar con RF-09.2. Tests: E2E: informe PRESENTADO aparece en Sección III; informe sin PRESENTADO no aparece. Hecho cuando: spec pendiente #9 cerrado; E2E pasa.~~

---

### TSK-016-SG08a: Migración y modelo — `convocatoria_protocolos` admite informes de seguimiento
- **Estado**: PENDIENTE
- **Prerequisito**: SG06 (tabla `seguimiento.informes_entregados`), SG07
- **Bloquea**: SG08b a SG08e
- **Descripción (spec v1.7.35, RF-15.2 «Enlace con la convocatoria»)**: migración `2000000000010` sobre `evaluacion.convocatoria_protocolos`:
  1. Verificación previa: si hay filas con `protocolo_id` o `version_id` NULL, aborta con un mensaje que dice cuántas (no corrige datos).
  2. `item_tipo varchar(30) NOT NULL DEFAULT 'PROTOCOLO'` (rellena las filas existentes); el DEFAULT se conserva (ajuste de la usuaria del 14/12/2026: `createCall` legacy y los INSERT de las E2E no envían la columna); CHECK `ck_cp_item_tipo` `IN ('PROTOCOLO', 'INFORME_SEGUIMIENTO')`.
  3. `informe_entregado_id integer NULL`, FK `fk_cp_informe_entregado` a `seguimiento.informes_entregados(id)` ON DELETE RESTRICT, índice `idx_cp_informe_entregado_id`.
  4. `version_id` DROP NOT NULL; `protocolo_id` queda NOT NULL; CHECK `ck_cp_item_coherencia`: (`PROTOCOLO` con `version_id` y sin `informe_entregado_id`) o (`INFORME_SEGUIMIENTO` con `informe_entregado_id` y sin `version_id`), y `protocolo_id IS NOT NULL` en ambos casos.
  5. UNIQUE `uq_convocatoria_protocolos_informe` `(convocatoria_id, informe_entregado_id)`; la UNIQUE `(convocatoria_id, version_id)` se mantiene.
  6. `down()`: aborta si hay filas `INFORME_SEGUIMIENTO`; si no, quita restricciones, índice y columnas y vuelve `version_id` a NOT NULL.
  Entidad: `@Column` para `item_tipo` e `informe_entregado_id`; el placeholder `informeSeguimientoId` pasa a ser `informeEntregadoId` (columna real). Enum `ConvocatoriaItemTipo` junto a `AgendaItemType` (este es el tipo de punto del orden del día; aquel, la clase de ítem). `saveMeetingWithAtomicNumber` graba `item_tipo = 'PROTOCOLO'` en las filas de protocolo. El guard `SEGUIMIENTO_NO_DISPONIBLE` se mantiene; no se tocan `create-meeting`, los endpoints, el PDF ni el almacenamiento.
- **Requisito**: RF-15.2, RF-09.2 (pendiente #9 cerrado en v1.7.35)
- **Archivos afectados**:
  - Acción CREAR: `src/migrations/2000000000010-ConvocatoriaItemTipoInformes.ts`
  - Acción EDITAR: `src/modules/evaluations/infrastructure/database/entities/convocatoria-protocolo.orm-entity.ts` y su `.spec.ts`
  - Acción EDITAR: `src/shared/enums/agenda-section.enum.ts` (enum `ConvocatoriaItemTipo`, junto a `AgendaItemType`)
  - Acción EDITAR: `src/modules/evaluations/infrastructure/repositories/meeting-typeorm.repository.ts` (`item_tipo = 'PROTOCOLO'`; renombre del placeholder) y su `.spec.ts` (con el DEFAULT, la base no detecta la omisión de `item_tipo`; lo detecta la unitaria)
  - Acción CREAR: `test/convocatoria-item-tipo.e2e-spec.ts`
- **Tests**: integración sobre `ceish_test_db`: fila `PROTOCOLO` válida e `INFORME_SEGUIMIENTO` válida pasan; `INFORME` sin `informe_entregado_id`, `INFORME` con `version_id`, `PROTOCOLO` con `informe_entregado_id`, fila sin `protocolo_id`, `item_tipo` inválido, el mismo informe dos veces en la convocatoria y un `informe_entregado_id` inexistente fallan; `saveMeetingWithAtomicNumber` graba `PROTOCOLO`. Migración aplica, revierte y vuelve a aplicar.
- **Hecho cuando**: `\d` muestra columnas, CHECK, FK, índice y UNIQUE; `migration:revert` deja la tabla como antes; pruebas pasan; mutaciones detectadas.
- [x] **Resultados (14/12/2026)**. Rama `feat/SG08a-convocatoria-item-tipo` desde `dev` 1eb326a. Commits: `ead8e7b` (docs), `9d39a48` (docs, ajuste del DEFAULT), `66ea9be` (código y pruebas).
  - Conteo previo en `ceish_test_db` (punto 4): 0 filas con `protocolo_id` NULL y 0 con `version_id` NULL, de 8. Antes de la migración las dos columnas ya eran NOT NULL.
  - Cambios de la usuaria durante la implementación: (1) `item_tipo` **conserva** `DEFAULT 'PROTOCOLO'`, porque sin él fallaban la ruta legacy `createCall` (`calls.service.ts`, que no se toca) y unos 25 INSERT de 10 suites E2E. Por eso la omisión de `item_tipo` en `saveMeetingWithAtomicNumber` la detecta una unitaria y no la base. (2) Se autorizó ajustar `test/follow-up-informes-entregados.e2e-spec.ts`: su prueba de `down()` de la 009 ejecuta antes `down()` de la 010 en la misma transacción con ROLLBACK, que es el orden real de `migration:revert`, porque la FK `fk_cp_informe_entregado` impide borrar la tabla.
  - Archivos fuera de la lista inicial: `meeting-typeorm.repository.spec.ts` (unitaria SG08a-U-01) y `test/follow-up-informes-entregados.e2e-spec.ts` (+3 líneas).
  - El enum `ConvocatoriaItemTipo` va en `src/shared/enums/agenda-section.enum.ts`, junto a `AgendaItemType`, porque no hay un archivo de enums en el dominio de meetings. Grep de `ItemTipo|ConvocatoriaItem|item_tipo` en `src/` antes de crearlo: sin resultados.
  - Migración en `ceish_test_db`: `migration:run` agrega `item_tipo` (NOT NULL, DEFAULT `'PROTOCOLO'`) e `informe_entregado_id`, `version_id` pasa a admitir NULL y se crean `ck_cp_item_tipo`, `ck_cp_item_coherencia`, `fk_cp_informe_entregado` (ON DELETE RESTRICT), `idx_cp_informe_entregado_id` y `uq_convocatoria_protocolos_informe`; `uq_convocatoria_protocolos_version` se mantiene. `SELECT item_tipo, count(*)` da `PROTOCOLO | 8`. `migration:revert` deja `\d` igual a la línea base y `migration:run` la vuelve a aplicar. `migration:show`: `[X] 129 ConvocatoriaItemTipoInformes2000000000010`.
  - Verificación, dos rondas con resultados iguales:
    - `npx tsc --noEmit`: solo los 2 errores preexistentes (`test/reception-checklist-version.e2e-spec.ts:328`, TS18048).
    - `npx jest`: `Test Suites: 94 passed, 94 total`; `Tests: 1515 passed, 1515 total` (+1: SG08a-U-01).
    - E2E (9 suites, `--runInBand`): `convocatoria-item-tipo` 12/12, `meetings` 16/16, `meetings-concurrency` 3/3, `meeting-candidates-deadline` 10/10, `meetings-pdf` 3/3, `meetings-resultado-pleno` 3/3 y `ciclo-v1-completo` 59/59 pasan. `follow-up-informes-entregados` dio 9/10 antes del ajuste autorizado (falla «sin filas ni referencias borra la tabla y los 3 tipos»: `cannot drop table seguimiento.informes_entregados because other objects depend on it`) y 10/10 después, en dos rondas. `meetings-next`: 0/17 en las dos rondas, todas con `ABORT: falta E2E_TEST_ACCOUNTS_PASSWORD`; la sesión no tenía esa variable y no se leyó `.env`. **NO EJECUTADO** en la práctica: la corre la usuaria.
    - ESLint sobre los 8 archivos tocados: 0 problemas.
    - `ceish_test_db`: 0 protocolos `ZZ_TEST_%`, 0 usuarios y 0 convocatorias de SG08a, 0 filas `INFORME_SEGUIMIENTO`, 0 `informes_entregados`; convocatorias huérfanas: 57, igual que en SG06.
  - Mutaciones (cada una revertida editando; la migración y el repositorio quedan idénticos a su copia de referencia por hash; migración final aplicada):

| Mutación | Qué se rompió | Prueba que falla | Resultado |
|---|---|---|---|
| M1: CHECK de coherencia sin `AND version_id IS NULL` en la rama de informe | INFORME con `version_id` | «INFORME_SEGUIMIENTO con version_id viola el CHECK de coherencia» | `Tests: 1 failed, 11 passed, 12 total` |
| M2: sin `protocolo_id IS NOT NULL` en el CHECK y `protocolo_id DROP NOT NULL` | Filas sin protocolo | «cualquier fila sin protocolo_id falla (PROTOCOLO e INFORME_SEGUIMIENTO)» | `Tests: 1 failed, 11 passed, 12 total` |
| M3: sin `uq_convocatoria_protocolos_informe` | El mismo informe dos veces en una convocatoria | «el mismo informe dos veces en la misma convocatoria viola la UNIQUE» | `Tests: 1 failed, 11 passed, 12 total` |
| M4: `saveMeetingWithAtomicNumber` sin `cp.itemTipo = PROTOCOLO` | Fila de protocolo sin clase explícita | Unitaria «SG08a-U-01: las filas de protocolo se guardan con item_tipo PROTOCOLO explícito y sin informe». La E2E no lo detecta (`Tests: 12 passed, 12 total`) porque el DEFAULT conservado graba `PROTOCOLO` | Unit `Tests: 1 failed, 24 passed, 25 total` |

  - Notas:
    - Un `item_tipo` inválido lo rechazan los dos CHECK; Postgres informa `ck_cp_item_coherencia` porque evalúa por nombre. La prueba acepta cualquiera de los dos.
    - La prueba del flujo actual usa `saveMeetingWithAtomicNumber` (el que escribe las filas), no `POST /evaluations/meetings`, y aumenta `secuencias_convocatoria` del año, igual que `meetings.e2e-spec.ts`.
    - NO EJECUTADO: la migración en `ceish_db` (la aplica la usuaria), `meetings-next` (falta la variable) y la suite E2E completa.

---

### TSK-016-SG08b: Creación de la convocatoria con informes de seguimiento

- **Estado**: [x] HECHO — 2026-12-14
- **Prerequisito**: SG08a (migración 2000000000010 aplicada)
- **ID tarea**: TSK-016-SG08b
- **Descripción**: `POST /evaluations/meetings` acepta `followUpReportIds` (ids enteros de `informes_entregados`). Retira el guard `SEGUIMIENTO_NO_DISPONIBLE` (create-meeting.use-case.ts líneas 124-129). Valida elegibilidad (V1-V4) antes de llamar al repositorio. `saveMeetingWithAtomicNumber` graba la fila INFORME_SEGUIMIENTO con `SELECT ... FOR UPDATE` sobre el informe (revalida dentro de la transacción) y sin asignar `tipoPuntoAgenda` (no es columna). `GET /meetings/:id` devuelve por ítem `itemTipo`, `informeEntregadoId`, `tipoHito`, `numeroSecuencia` y `tipoPuntoAgenda` derivado; para ítems PROTOCOLO esos campos valen null. Nuevo endpoint `GET /pending-follow-up-reports` lista informes disponibles. Los informes se incorporan solo al crear (decisión 40).
- **Archivos afectados**:
  - MODIFICAR `src/modules/evaluations/domain/ports/meeting-repository.port.ts`
  - MODIFICAR `src/modules/evaluations/domain/entities/meeting.entity.ts`
  - MODIFICAR `src/modules/evaluations/application/services/create-meeting.use-case.ts`
  - MODIFICAR `src/modules/evaluations/application/services/create-meeting.use-case.spec.ts`
  - MODIFICAR `src/modules/evaluations/infrastructure/repositories/meeting-typeorm.repository.ts`
  - MODIFICAR `src/modules/evaluations/application/dtos/response/meeting-detail.dto.ts`
  - MODIFICAR `src/modules/evaluations/application/dtos/response/pending-protocol.dto.ts`
  - MODIFICAR `src/modules/evaluations/application/mappers/meeting.mapper.ts`
  - MODIFICAR `src/modules/evaluations/infrastructure/controllers/meetings.controller.ts`
  - CREAR `test/meetings-con-informes.e2e-spec.ts`
- **Validaciones**:
  - V1 `400 REPORTES_DUPLICADOS`: IDs repetidos en `followUpReportIds`
  - V2 `404 INFORME_NO_ENCONTRADO`: el informe no existe
  - V3 `409 INFORME_NO_PRESENTADO`: hito no está en `PRESENTADO` o `pronunciamiento IS NOT NULL`
  - V4 `409 INFORME_YA_AGENDADO`: el informe está en otra convocatoria con estado <> `CANCELADA`
- **Concurrencia**: `SELECT ... FOR UPDATE` sobre `informes_entregados` dentro de `saveMeetingWithAtomicNumber`; revalida antes del INSERT; 409 si falla.
- **Nota SG09**: informe en convocatoria CONCLUIDA sin pronunciamiento queda fuera de pendientes (mismo criterio que protocolos); revisarlo al implementar el pronunciamiento.
- **Pruebas**:
  - Unitarias SG08b-U-01…U-07 en `create-meeting.use-case.spec.ts`
  - E2E E1-E11 en `test/meetings-con-informes.e2e-spec.ts` (prefix `ZZ_TEST_SG08B_`, dominio `@e2e-sg08b.test`)
- **Mutaciones**:
  - M1: quitar V4 → E3 falla
  - M2: mapeo de hito incorrecto (todo INFORME_AVANCE) → E7 falla vía GET
  - M3: no grabar `cp.itemTipo = INFORME_SEGUIMIENTO` → E1 falla
  - M4: no grabar `cp.protocoloId` → E1 falla por CHECK `ck_cp_item_coherencia`
  - M5: quitar `FOR UPDATE` y revalidación → E11 falla (concurrencia)
- **Hecho cuando**: tsc sin errores nuevos; unitarias 1515+ pasan; E2E E1-E11 pasan dos veces; mutaciones M1-M5 detectadas.

#### Resultados (2026-12-14, corregidos)
Reemplazan el primer reporte (commits ad81e9b y 505e99b): aquel E2E usaba mocks del repositorio y de `findById`, por lo que M2 y M5 no eran detectables y un defecto quedó oculto.

- **E2E real**: `test/meetings-con-informes.e2e-spec.ts` usa AppModule contra ceish_test_db con repositorios, guards y login reales. Solo se sustituyen correo, auditoría, almacenamiento y el generador del PDF de la agenda (corre en segundo plano tras el 201). Año lectivo dedicado 2093; limpieza en beforeAll y afterAll.
- **Defecto encontrado y corregido**: `findById` llamaba a `mapAgendaItem(cp)` sin los datos del informe, así que `GET /meetings/:id` devolvía `tipoHito`, `numeroSecuencia` y `tipoPuntoAgenda` en null. Con el E2E real, E7 y E8 fallaron (commit fb46e27, en rojo). Corregido en b736e3a: una sola consulta (`informes_entregados` JOIN `agenda_entregables`, `WHERE id = ANY`) para todos los informes de la convocatoria, sin relación TypeORM nueva; `tipoPuntoAgenda` sale de `TIPO_HITO_A_AGENDA_ITEM`.
- **tsc**: solo los 2 errores preexistentes (`test/reception-checklist-version.e2e-spec.ts(328,33)` y `(328,37)`, TS18048), 2 pasadas.
- **Unitarias**: `Tests: 1518 passed, 1518 total` (94 suites), 2 pasadas.
- **E2E** (2 pasadas, mismos totales): meetings-con-informes 11, meetings 16, meetings-concurrency 3, meeting-candidates-deadline 10, convocatoria-item-tipo 12, follow-up-informes-entregados 10, follow-up-submit-deliverable 13, meetings-pdf 3, meetings-resultado-pleno 3 → 81 passed.
- **eslint** (archivos cambiados: `meeting-typeorm.repository.ts`, `meetings-con-informes.e2e-spec.ts`): 0 problemas.
- **ceish_test_db**: residuos `ZZ_TEST_` 0, usuarios `@e2e-sg08b.test` 0, convocatorias y secuencias de 2093 0; convocatorias huérfanas 57 (igual que antes de la tarea).
- **meetings-next**: NO EJECUTADO — falta E2E_TEST_ACCOUNTS_PASSWORD. Suite E2E completa: la corre la usuaria.
- **Mutaciones** (con el fix aplicado; cada una revertida editando, `git diff --stat` sin cambios en `src/`):

| Mutación | Qué se rompió | Prueba que falla | Resultado |
|---|---|---|---|
| M1: quitar V4 (YA_AGENDADO) en el use case | El informe ya agendado se filtra y se crea una convocatoria vacía | E10: informe ya agendado en otra convocatoria activa → 409 INFORME_YA_AGENDADO | Tests: 1 failed, 10 passed, 11 total |
| M2: TIPO_HITO_A_AGENDA_ITEM todo a INFORME_AVANCE | Mapeo de hito a punto del orden del día | E7: GET /meetings/:id con hitos INICIO, AVANCE y FINAL → tipoHito, numeroSecuencia y tipoPuntoAgenda por ítem | Tests: 1 failed, 10 passed, 11 total |
| M3: no grabar `cp.itemTipo = INFORME_SEGUIMIENTO` | Fila queda PROTOCOLO por DEFAULT; viola `ck_cp_item_coherencia` | E1, E2, E7, E8, E9, E10, E11 | Tests: 7 failed, 4 passed, 11 total |
| M4: no grabar `cp.protocoloId` | Viola NOT NULL de `protocolo_id` (no el CHECK, como preveía la tarea) | E1, E2, E7, E8, E9, E10, E11 | Tests: 7 failed, 4 passed, 11 total |
| M5: quitar `FOR UPDATE` y la revalidación | Dos POST simultáneos agendan el mismo informe | E11: dos POST simultáneos con el mismo informe → uno 201 y otro 409 INFORME_YA_AGENDADO (`[201, 201]`, estable en 4 corridas) | Tests: 1 failed, 10 passed, 11 total |
| M6: quitar V2-V4 en el use case | Informes no elegibles se filtran y se crea convocatoria vacía | E5, E6, E10 | Tests: 3 failed, 8 passed, 11 total |
| M7: quitar V1 (REPORTES_DUPLICADOS) | Duplicados llegan al repositorio (409 en vez de 400) | E4: el mismo informe dos veces → 400 REPORTES_DUPLICADOS | Tests: 1 failed, 10 passed, 11 total |
| M8: quitar guard ORDEN_DEL_DIA_VACIO | Acepta convocatoria sin puntos (201) | E3: sin protocolos ni informes → 400 ORDEN_DEL_DIA_VACIO | Tests: 1 failed, 10 passed, 11 total |
| M9: quitar solo `FOR UPDATE` (dejando la revalidación) | — | no detectable: el bloqueo de secuencias_convocatoria del mismo año ya serializa las transacciones | Tests: 11 passed, 11 total (2 corridas) |

- **Limitación de M9**: E11 retiene la fila de `secuencias_convocatoria` de 2093 para que las dos peticiones lleguen juntas a la transacción. Como ambas son del mismo año, el `INSERT … ON CONFLICT` sobre esa fila ya las serializa y la revalidación (lectura nueva en READ COMMITTED) ve el informe agendado por la primera. El `FOR UPDATE` solo protege de verdad entre convocatorias de años distintos, caso que E11 no cubre.
- **Commits**: ad81e9b (código), fb46e27 (E2E real, E7 y E8 en rojo), b736e3a (fix de findById)


### TSK-016-SG08c: Revisores del informe y acceso al PDF
- **Estado**: IMPLEMENTADA (15/12/2026) — pendiente de la decisión de la usuaria sobre `real-db-evaluations` (falla igual en `dev`, ver Resultados)
- **Prerequisito**: SG08b
- **ID tarea**: TSK-016-SG08c
- **Requisito**: RF-15.2, RF-15.3, RF-17.6 (spec v1.7.37, decisiones 37, 38 y 47 a 52)
- **Descripción**: al crear la convocatoria con informes (`POST /evaluations/meetings`), cada informe recibe como revisores a los evaluadores de la versión de la carta vigente `APROBADO_DEFINITIVO` de su protocolo con asignación en 6 o 7, uno por evaluador. Los no elegibles se omiten con `omissionReason` (la regla de la herencia). Las filas van a la tabla nueva `evaluacion.asignaciones_informe`, en estado 6, dentro de la transacción de `saveMeetingWithAtomicNumber` y justo después de las filas `INFORME_SEGUIMIENTO`, con `fecha_limite`/`fecha_limite_ts` = `fecha_entrega_evaluacion`. Con 0 revisores la convocatoria se crea igual. Tras el commit (best-effort) se avisa solo a la Secretaría de los omitidos y de los informes sin revisores; la respuesta agrega `omittedInformeReviewers` y una línea `INFORME_SIN_REVISORES` en `advertencias`. El aviso de omitidos de la herencia v2 se extrae a un helper compartido sin cambiar su comportamiento. Bandeja nueva `GET /api/evaluations/my-follow-up-assignments` (rol EVALUADOR) con las reglas de urgencia de `my-assignments` (reutilizadas); `my-assignments` no cambia. La lectura de almacenamiento `INFORME_SEGUIMIENTO` admite al evaluador con asignación para un informe del mismo hito (incluido el historial `OBSERVADO`); sin asignación, 404.
- **Fuera de alcance (anotado para SG10)**: alerta de incumplimiento RF-09.3 para las asignaciones de informes.
- **Archivos afectados**:
  - Acción CREAR: `src/migrations/2000000000011-CreateAsignacionesInforme.ts`
  - Acción CREAR: `src/modules/evaluations/application/services/omitted-evaluators-notice.ts` (helper compartido del aviso de omitidos a la Secretaría)
  - Acción EDITAR: `src/modules/evaluations/application/use-cases/inherit-evaluators.use-case.ts` (usa el helper)
  - Acción EDITAR: `src/modules/evaluations/domain/ports/meeting-repository.port.ts` (revisores por informe; `findFollowUpReviewerSources`)
  - Acción EDITAR: `src/modules/evaluations/infrastructure/repositories/meeting-typeorm.repository.ts` (lectura de revisores; INSERT en `asignaciones_informe`)
  - Acción EDITAR: `src/modules/evaluations/application/services/create-meeting.use-case.ts` y su `.spec.ts`
  - Acción EDITAR: `src/modules/evaluations/evaluations.module.ts` (dependencias de `CreateMeetingUseCase`)
  - Acción EDITAR: `src/modules/evaluations/infrastructure/controllers/meetings.controller.ts` (`omittedInformeReviewers`)
  - Acción EDITAR: `src/modules/evaluations/domain/ports/evaluation.repository.port.ts` y `src/modules/evaluations/infrastructure/repositories/evaluation.typeorm.repository.ts` (`findFollowUpAssignmentsByEvaluatorId`)
  - Acción EDITAR: `src/modules/evaluations/application/services/evaluations.service.ts` (bandeja y reglas de urgencia compartidas)
  - Acción EDITAR: `src/modules/evaluations/infrastructure/controllers/evaluations.controller.ts` (endpoint nuevo)
  - Acción EDITAR: `src/modules/storage-access/application/storage-key-access.policy.ts` (lectura del revisor)
  - Acción EDITAR: `test/meetings-con-informes.e2e-spec.ts` (limpieza de `asignaciones_informe` y E2E de SG08c)
- **Tests**:
  - Unitarias en `create-meeting.use-case.spec.ts`: omitidos en la respuesta, revisores pasados al repositorio, aviso con 0 revisores.
  - E2E reales en `test/meetings-con-informes.e2e-spec.ts` (AppModule, login real, ceish_test_db; correo, auditoría, storage y PDF de la agenda mockeados): R1 revisores creados con su plazo; R2 evaluador inactivo omitido, con aviso a la Secretaría y `omittedInformeReviewers`; R3 0 revisores activos → 201 con aviso; R4 el revisor lee el PDF del informe y del historial `OBSERVADO`; R5 otro evaluador → 404; R6 el investigador y la Secretaría siguen leyendo; R7 la bandeja nueva devuelve el informe y `my-assignments` no cambia; R8 rollback: si falla la asignación, no queda convocatoria; R9 evaluador con dos asignaciones en la versión → una sola fila.
- **Mutaciones**: no insertar las asignaciones; plazo distinto de `fecha_entrega_evaluacion`; no omitir inactivos; sin DISTINCT; abrir el storage a cualquier evaluador; no avisar a la Secretaría.
- **Hecho cuando**: migración aplicada en ceish_test_db y `down()` probado; tsc sin errores nuevos; unitarias y E2E (meetings-con-informes, storage-access, resolutions-herencia-evaluadores-v2, real-db-evaluations) pasan dos veces; mutaciones detectadas.

#### Resultados (2026-12-15)
Rama `feat/SG08c-revisores-informe` desde `dev` 885ecb7. Commits: `0f83ab8` (spec v1.7.37), `1673ec6` (migración, código y pruebas).

- **E2E real**: R1-R9 en `test/meetings-con-informes.e2e-spec.ts` con AppModule contra ceish_test_db, login real y repositorios reales. Solo se sustituyen correo, auditoría, almacenamiento y el generador del PDF de la agenda. R8 provoca el fallo con una restricción `CHECK … NOT VALID` temporal sobre `asignaciones_informe` (se borra en `finally` y en la limpieza).
- **Migración 2000000000011**: aplicada en ceish_test_db (`migration:show`: `[X] 131 CreateAsignacionesInforme2000000000011`, 0 pendientes). `down()` probado solo en el camino sin filas, dentro de la transacción con ROLLBACK de `follow-up-informes-entregados`; el camino «aborta si hay filas» no tiene prueba automática. No aplicada en ceish_db.
- **Archivos fuera de la lista**:
  - `test/follow-up-informes-entregados.e2e-spec.ts`: la prueba de `009.down()` falló con `cannot drop table seguimiento.informes_entregados because other objects depend on it`, por la FK nueva de la 011. Ahora borra `asignaciones_informe` y ejecuta `011.down()` antes de `010.down()`, en el orden real de `migration:revert` (mismo arreglo que en SG08a).
  - `storage-key-access.policy.spec.ts`: +1 unitaria del revisor con asignación; el caso de 404 ahora simula «sin asignación».
  - `meetings.controller.spec.ts`, `test/meetings.e2e-spec.ts`, `test/meetings-pdf.e2e-spec.ts`, `test/meetings-concurrency.e2e-spec.ts`: se agrega `findFollowUpReviewerSources` a los mocks que ya existían (y `omittedInformeReviewers` en el controlador).
- **tsc**: solo los 2 errores preexistentes (`test/reception-checklist-version.e2e-spec.ts(328,33)` y `(328,37)`, TS18048), 2 pasadas.
- **Unitarias**: `Test Suites: 94 passed, 94 total`; `Tests: 1522 passed, 1522 total` (+4: SG08c-U-01 a U-03 y la de la política de storage), 2 pasadas.
- **E2E** (2 pasadas, `--runInBand`, mismos totales): meetings-con-informes 19/19, meetings 16/16, meetings-concurrency 3/3, meeting-candidates-deadline 10/10, convocatoria-item-tipo 12/12, follow-up-informes-entregados 10/10 (tras el arreglo; en la 1.ª pasada fue 9/10), follow-up-submit-deliverable 13/13, storage-access 31/31, resolutions-herencia-evaluadores-v2 51/51, meetings-pdf 3/3, meetings-resultado-pleno 3/3.
- **real-db-evaluations**: `Tests: 17 failed, 44 passed, 61 total` las 2 veces. Corrido sobre `dev` 885ecb7 (worktree temporal, misma base): `Tests: 17 failed, 44 passed, 61 total`, con las mismas 17 pruebas. No lo causa SG08c. Causas vistas: 409 «El evaluador con ID 901 forma parte del equipo investigador del protocolo» (regla de DT14/DT20, `a81eaf7`) en 1a, 1b, 1d-1f, 6b, 7a-7d, 12a, 12c, 12d, 13b; TEST-N09-01/02 esperan el 400 `SEGUIMIENTO_NO_DISPONIBLE` que SG08b reemplazó (ahora 404); TEST-M1-01 no conoce las 5 claves nuevas del ítem de SG08b. El «Hecho cuando» pide que pase: decide la usuaria.
- **meetings-next**: NO EJECUTADO, falta `E2E_TEST_ACCOUNTS_PASSWORD`. La suite E2E completa la corre la usuaria.
- **eslint** (21 archivos cambiados o nuevos): 0 errores, 2 advertencias que ya están en `dev` (`meetings.controller.spec.ts` no-unsafe-argument; `storage-key-access.policy.spec.ts` directiva eslint-disable sin uso).
- **ceish_test_db**: 0 protocolos `ZZ_TEST_%`, 0 usuarios `@e2e-sg08b.test`, 0 convocatorias y 0 secuencias de 2093, 0 filas en `asignaciones_informe`, restricción `zz_test_sg08c_rollback` ausente; convocatorias huérfanas 57 (igual que antes).
- **Mutaciones** (cada una revertida editando; `git diff --stat` igual a la línea base después de cada reversión):

| Mutación | Qué se rompió | Prueba que falla | Resultado |
|---|---|---|---|
| M1: no insertar las asignaciones (bucle de revisores vacío) | No se crean filas en `asignaciones_informe` | R1/R9: revisores de la carta vigente (6 y 7, sin el 5), uno por evaluador, con el plazo de la convocatoria; R2: evaluador inactivo omitido, en omittedInformeReviewers y en el aviso a la Secretaría; R8: si falla la asignación de revisores, no queda convocatoria ni fila del informe; R4: el revisor lee el PDF del informe y el de la entrega OBSERVADO; R7: la bandeja nueva devuelve el informe; my-assignments no cambia | Tests: 5 failed, 14 passed, 19 total |
| M2: plazo = fecha de la reunión en vez de `fecha_entrega_evaluacion` | `fecha_limite` y `fecha_limite_ts` distintos del plazo de la convocatoria | R1/R9: revisores de la carta vigente (6 y 7, sin el 5), uno por evaluador, con el plazo de la convocatoria; R7: la bandeja nueva devuelve el informe; my-assignments no cambia | Tests: 2 failed, 17 passed, 19 total |
| M3: no omitir inactivos (se ignora `omissionReason`) | El inactivo queda como revisor | R2: evaluador inactivo omitido, en omittedInformeReviewers y en el aviso a la Secretaría; R3: 0 revisores activos → 201, advertencia INFORME_SIN_REVISORES y aviso a la Secretaría | Tests: 2 failed, 17 passed, 19 total |
| M4: sin `DISTINCT ON` | Evaluador con dos asignaciones repetido; viola `uq_asignaciones_informe_evaluador` | R1/R9: revisores de la carta vigente (6 y 7, sin el 5), uno por evaluador, con el plazo de la convocatoria | Tests: 1 failed, 18 passed, 19 total |
| M5: storage abierto a cualquier evaluador (sin `ai.evaluador_id = $1`) | Cualquier lector con un revisor en el hito obtiene el PDF | R5: otro evaluador sin asignación → 404 «Archivo no encontrado.» | Tests: 1 failed, 18 passed, 19 total |
| M6: no avisar a la Secretaría (`notifyFollowUpReviewerIssues` retorna siempre) | Sin correo de omitidos ni de informes sin revisores | R2: evaluador inactivo omitido, en omittedInformeReviewers y en el aviso a la Secretaría; R3: 0 revisores activos → 201, advertencia INFORME_SIN_REVISORES y aviso a la Secretaría | Tests: 2 failed, 17 passed, 19 total |

### TSK-016-SG08d: Entrega del Anexo 19 por el evaluador
- **Estado**: [x] IMPLEMENTADA (15/12/2026) — migración `2000000000012` pendiente de aplicar en ceish_db (la aplica la usuaria)
- **Prerequisito**: SG08c (asignaciones en `evaluacion.asignaciones_informe`)
- **ID tarea**: TSK-016-SG08d
- **Requisito**: RF-15.2, RF-15.3, RF-17.6 (spec v1.7.38, decisiones 53 a 60). Antes de v1.7.38 esta tarea era «Lecturas y conteos», que pasa a SG08e (decisión 53).
- **Descripción**: cada revisor entrega antes del pleno su «informe de evaluación del seguimiento» (Anexo 19, PET 4.4.2): recomendación (`APROBADO`, `OBSERVADO`, `CIERRE_DEFINITIVO`), observaciones (obligatorias con `OBSERVADO` o `CIERRE_DEFINITIVO`) y el PDF firmado que sube él mismo; el sistema no genera el PDF. Dos pasos: `POST /api/evaluations/follow-up-assignments/:id/upload-url` → `{ uploadUrl, claveArchivo }` con la clave `protocols/{id}/follow-up/{hito}/reviews/{asignacionId}.pdf`, y `POST …/submit` con `{ claveArchivo, recomendacion, observaciones? }`, que verifica el PDF igual que SG07 y, en una transacción con `SELECT … FOR UPDATE` de la asignación, graba la revisión con `fecha_entrega_revision = NOW()` y pasa la asignación a 7. Solo con la asignación en 6 (`assignmentStatusRejection`); en 7, 409 sin corrección; se acepta fuera de plazo. Regla de almacenamiento nueva `REVISION_INFORME` (escritura: el dueño con la asignación en 6; lectura: el dueño, `EVALUACION_INFORMES` o `RESOLUCION_HISTORIAL`). `GET /evaluations/my-follow-up-assignments` incluye también las asignaciones en 7 con `entregado`, `recomendacion`, `fechaEntregaRevision` y `rutaInformePdf` (aditivo). Migración `2000000000012` con las columnas y la siembra de `ANEXO_19`.
- **Fuera de alcance**: pronunciamiento del pleno (SG09); generar el PDF del Anexo 19; alerta de incumplimiento RF-09.3 (SG10).
- **Archivos afectados**:
  - Acción CREAR: `src/migrations/2000000000012-RevisionInformeAnexo19.ts`
  - Acción CREAR: `src/modules/evaluations/application/dtos/submit-follow-up-review.dto.ts`
  - Acción CREAR: `src/modules/evaluations/application/use-cases/request-follow-up-review-upload.use-case.ts`
  - Acción CREAR: `src/modules/evaluations/application/use-cases/submit-follow-up-review.use-case.ts`
  - Acción CREAR: `test/follow-up-review-informe.e2e-spec.ts`
  - Acción EDITAR: `src/shared/storage/domain/storage-key.ts` (regla `REVISION_INFORME`)
  - Acción EDITAR: `src/modules/storage-access/application/storage-key-access.policy.ts` y su `.spec.ts` (lectura y escritura de `REVISION_INFORME`)
  - Acción EDITAR: `src/modules/follow-up/application/use-cases/submit-deliverable.use-case.ts` (la verificación del PDF pasa a una función exportada que reutiliza SG08d, sin cambiar su comportamiento)
  - Acción EDITAR: `src/modules/evaluations/infrastructure/controllers/evaluations.controller.ts` y su `.spec.ts` (dos endpoints)
  - Acción EDITAR: `src/modules/evaluations/evaluations.module.ts` (proveedores de los casos de uso)
  - Acción EDITAR: `src/modules/evaluations/domain/ports/evaluation.repository.port.ts` y `src/modules/evaluations/infrastructure/repositories/evaluation.typeorm.repository.ts` (bandeja con estado 7 y campos nuevos)
  - Acción EDITAR: `src/modules/evaluations/application/services/evaluations.service.ts` (urgencia solo para las filas en 6)
  - Acción EDITAR: `test/meetings-con-informes.e2e-spec.ts` (R7 espera los campos nuevos)
- **Tests**:
  - Unitarias en `storage-key-access.policy.spec.ts`: `parseStorageKey` distingue `REVISION_INFORME` de `INFORME_SEGUIMIENTO` y rechaza formas mal escritas; lectura y escritura de la regla.
  - E2E reales en `test/follow-up-review-informe.e2e-spec.ts` (AppModule, login real, ceish_test_db; correo, auditoría y storage en memoria): flujo completo; recomendación inválida 400; `OBSERVADO` sin observaciones 400; doble entrega 409; asignación ajena 404; clave de otra asignación o de `INFORME_SEGUIMIENTO` 400; PDF inválido 400; entrega fuera de plazo aceptada; la bandeja muestra la entrega; lectura del PDF por el dueño, la Secretaría y la Presidencia (200) y por otro evaluador y el investigador (404).
- **Mutaciones**: sin el control de estado 6; sin validar la clave; recomendación sin restricción; no pasar a 7; observaciones no obligatorias con `OBSERVADO`; lectura abierta a otros evaluadores; `parseStorageKey` confunde `reviews` con `INFORME_SEGUIMIENTO`.
- **Hecho cuando**: migración aplicada en ceish_test_db (`migration:show`); tsc sin errores nuevos; unitarias y E2E (follow-up-review-informe, real-db-evaluations, meetings-con-informes, follow-up-submit-deliverable, storage-access, convocatoria-item-tipo) pasan dos veces; mutaciones detectadas.

#### Resultados (2026-12-15)
Rama `feat/SG08d-revision-anexo19` desde `dev` b6167dc. Commits: `118f135` (spec v1.7.38 y esta tarea), `399550d` (migración, código y pruebas).

- **E2E real**: 17 pruebas en `test/follow-up-review-informe.e2e-spec.ts` con AppModule contra ceish_test_db, login real (SECRETARIA, PRESIDENTE, INVESTIGADOR y dos EVALUADOR) y repositorios, guards y política de storage reales. Solo se sustituyen correo, auditoría y el almacenamiento (doble en memoria, como en follow-up-submit-deliverable). Datos `ZZ_TEST_SG08D_`, dominio `@e2e-sg08d.test`, convocatorias del año lectivo 2094 creadas por SQL.
- **Migración 2000000000012**: aplicada en ceish_test_db (`migration:show`: `[X] 132 RevisionInformeAnexo192000000000012`, ninguna `[ ]`); `ANEXO_19` sembrado con id 190. `down()` sin prueba automática (sus dos guardas y el borrado quedan sin ejecutar). No aplicada en ceish_db.
- **Archivos fuera de la lista**: `src/modules/evaluations/domain/enums/assignment-status.enum.ts` (+`revisionInformeRejection` y `MENSAJE_REVISION_INFORME_ENTREGADA`, junto a `assignmentStatusRejection`; ponerlos en el caso de uso habría creado un ciclo de imports política ↔ caso de uso).
- **Reutilizado**: `assignmentStatusRejection`, `PronunciamientoInformeSeguimiento` (valores de la recomendación), la verificación del PDF de SG07 (ahora `verificarPdfSubido`, exportada sin cambiar mensajes ni comportamiento; follow-up-submit-deliverable 13/13), `deadlineUrgency`, `parseStorageKey`.
- **tsc**: solo los 2 errores preexistentes (`test/reception-checklist-version.e2e-spec.ts(328,33)` y `(328,37)`, TS18048), 2 pasadas.
- **Unitarias**: `Test Suites: 94 passed, 94 total`; `Tests: 1544 passed, 1544 total` (+22 en `storage-key-access.policy.spec.ts`), 2 pasadas.
- **E2E** (2 pasadas, `--runInBand`, mismos totales): follow-up-review-informe 17/17, real-db-evaluations 61/61, meetings-con-informes 19/19 (R7 espera los 4 campos nuevos; antes del ajuste: `Tests: 1 failed, 18 passed, 19 total`), follow-up-submit-deliverable 13/13, storage-access 31/31, convocatoria-item-tipo 13/13, follow-up-informes-entregados 10/10 (no pedida; corre 011.down y 009.down).
- **eslint** (17 archivos): 0 errores; 1 advertencia que ya está en `dev` (`storage-key-access.policy.spec.ts`, directiva eslint-disable sin uso).
- **ceish_test_db**: 0 protocolos `ZZ_TEST_%`, 0 usuarios `@e2e-sg08d.test`, 0 convocatorias de 2093 y 2094, 0 filas en `asignaciones_informe`; convocatorias huérfanas 57 (igual que antes).
- **Nota**: en una corrida de mutación (M3, primer intento con `@IsString()`) la suite dio `Tests: 17 failed, 17 total` sin listar pruebas; la salida no se guardó y no se reprodujo en las 5 corridas siguientes de esa suite ni en las 2 pasadas de verificación. Causa desconocida.
- **Mutaciones** (cada una revertida editando; `git diff --stat` igual después de cada reversión):

| Mutación | Qué se rompió | Prueba que falla | Resultado |
|---|---|---|---|
| M1: sin control de estado 6 (sin `assertAsignacionAdmiteRevision` antes y dentro de la transacción del submit) | Se reescribe una revisión entregada y se acepta una asignación ARCHIVADA | doble entrega → 409 sin corrección; upload-url también 409; asignación en un estado no vigente (ARCHIVADA) → 409 en los dos pasos | Tests: 2 failed, 15 passed, 17 total |
| M2: sin validar la clave (`assertClaveDeLaAsignacion`) | Se acepta la clave de otra asignación o de `INFORME_SEGUIMIENTO` | clave de otra asignación o del informe del investigador (INFORME_SEGUIMIENTO) → 400 | Tests: 1 failed, 16 passed, 17 total |
| M3: recomendación sin restricción (`@IsString()` en vez de `@IsEnum`) | `RECHAZADO` llega a la base y el CHECK responde 500 | recomendación no admitida → 400 y la asignación sigue en ASIGNADO | Tests: 1 failed, 16 passed, 17 total |
| M4: no pasar a 7 (UPDATE con `estado_id` = 6) | La asignación queda en ASIGNADO tras entregar | flujo completo…; doble entrega…; entrega después de la fecha límite…; my-follow-up-assignments…; POST /storage/upload-url… | Tests: 5 failed, 12 passed, 17 total |
| M5: observaciones no obligatorias con `OBSERVADO` (sin el `if`) | Se acepta OBSERVADO o CIERRE_DEFINITIVO sin observaciones | OBSERVADO sin observaciones → 400; CIERRE_DEFINITIVO con observaciones en blanco → 400 | Tests: 2 failed, 15 passed, 17 total |
| M6: lectura abierta (`if (asignacion) return;` en vez del dueño) | Cualquiera lee el PDF de la revisión | EVB (otro revisor del mismo informe, investigador principal) → 404; INV (…) → 404 | Tests: 2 failed, 15 passed, 17 total |
| M7: `parseStorageKey` devuelve `INFORME_SEGUIMIENTO` para `reviews` | La clave de revisión cae en la regla del informe del investigador | E2E: 13 pruebas (flujo completo, lecturas, bandeja…); unitarias: «reconoce la revisión con protocolo, hito y asignación» y 8 más | E2E Tests: 13 failed, 4 passed, 17 total; unitarias Tests: 9 failed, 133 passed, 142 total |

### TSK-016-SG08e: Sección III, PDF de la convocatoria, lecturas y contadores
- **Estado**: [x] HECHA (16/12/2026, commit `1815b95`) — `meetings` y `presidente-assignment` fallaron de forma intermitente una vez cada una al correr en serie y pasaron al repetirse solas (ver DT-34)
- **ID tarea**: TSK-016-SG08e
- **Requisito**: RF-09.2, RF-ALR.f.7 (spec v1.7.39, decisiones 61 a 66; decisión 53 absorbe la antigua SG08d)
- **Prerequisito**: SG08b (informe agendado), SG08c (revisores) y SG08d (Anexo 19, v1.7.38)
- **Rama**: `feat/SG08e-seccion-iii-pdf` desde `dev`
- **Descripción**:
  - Defecto (decisión 61): `MeetingPdfGeneratorAdapter` separa los ítems por `protocoloId != null`, lo que mete los `INFORME_SEGUIMIENTO` en la tabla de protocolos. Se corrige filtrando por `itemTipo`.
  - PDF (decisión 62): cuatro secciones; sin ítems en una sección, «Sin puntos en esta sección».
  - `revisionesResumen` (decisión 63): en `GET /meetings/:id`, para ítems `INFORME_SEGUIMIENTO` y solo con `EVALUACION_INFORMES`; `{ total, entregadas, recomendaciones: { APROBADO, OBSERVADO, CIERRE_DEFINITIVO } }`; en otro caso `null`.
  - Conteos (decisión 64): `protocolCount` y `protocolosATratar` solo `PROTOCOLO`; `informesCount` e `informesATratar` con los `INFORME_SEGUIMIENTO`.
- **Archivos afectados**:
  - Acción EDITAR: `src/modules/evaluations/infrastructure/adapters/meeting-pdf-generator.adapter.ts`, `.adapter.spec.ts`
  - Acción EDITAR: `src/shared/utils/pdf-generator.service.ts` (`generateCallPdf`)
  - Acción EDITAR: `src/modules/evaluations/infrastructure/repositories/meeting-typeorm.repository.ts` (`NEXT_MEETING_SQL`, `findById`, `findAll`, `mapAgendaItem`)
  - Acción EDITAR: `src/modules/evaluations/domain/entities/meeting.entity.ts`, `src/modules/evaluations/application/dtos/response/next-meeting.dto.ts`, `src/modules/evaluations/application/dtos/response/meeting-detail.dto.ts`, `meeting-summary.dto.ts`
  - Acción EDITAR (agregados en la revisión del 15/12, necesarios para la decisión 63 y los conteos): `src/modules/evaluations/infrastructure/controllers/meetings.controller.ts` y `.spec.ts` (permisos del lector en `GET :id`), `src/modules/evaluations/application/mappers/meeting.mapper.ts`, `src/modules/evaluations/domain/ports/meeting-repository.port.ts` (`findById` con opción aditiva), `src/modules/evaluations/infrastructure/repositories/meeting-typeorm.repository.spec.ts`
  - Acción EDITAR: `test/meeting-pdf-real.e2e-spec.ts`, `test/meetings-pdf.e2e-spec.ts`, `test/meetings-next.e2e-spec.ts` (contrato exacto), `test/meetings-con-informes.e2e-spec.ts` (`GET /meetings/next` con protocolos e informes), `test/convocatoria-item-tipo.e2e-spec.ts` (`down()` de la migración 2000000000012, dos casos)
- **Tests**: E2E de `meetings`, `meetings-pdf`, `meeting-pdf-real`, `meetings-con-informes`, `convocatoria-item-tipo`, `real-db-evaluations`, `follow-up-review-informe`; `meetings-next` requiere `E2E_TEST_ACCOUNTS_PASSWORD` y lo corre el usuario.
- **Hecho cuando**: `npx tsc --noEmit` sin errores; `npx jest` pasa; E2E indicados pasan dos veces; mutaciones de cada regla detectadas; `npx eslint` sin errores nuevos en archivos tocados.
- **Resultados (16/12/2026, `ceish_test_db`, rama `feat/SG08e-seccion-iii-pdf`; commits `631189b` y `b7681d7` docs del spec, `7cbb310` arreglo del filtro del PDF, `4834b50` merge de `origin/dev` con DT-33, `1815b95` código y pruebas)**:
  - `npx tsc --noEmit` (usuaria): 2 errores, los de DT-31 (`test/reception-checklist-version.e2e-spec.ts`, idéntico a `origin/dev`); ninguno nuevo.
  - Unitarias (usuaria): 1554/1554.
  - E2E, pasada 1 (usuaria, `--runInBand`): `meetings` `16 failed` de 16; las otras 10 pasaron: `meetings-pdf` 3/3, `meeting-pdf-real` 9/9, `meetings-con-informes` 23/23, `convocatoria-item-tipo` 15/15, `real-db-evaluations` 61/61, `follow-up-review-informe` 17/17, `presidente-assignment` 30/30, `evaluations-contract` 31/31, `risk-designation` 8/8, `peer-risk-concurrency` 3/3.
  - `meetings` sola, después de la pasada 1 (usuaria): 16/16.
  - E2E, pasada 2 (usuaria, `--runInBand`): `meetings` 16/16, `meetings-pdf` 3/3, `meeting-pdf-real` 9/9, `meetings-con-informes` 23/23, `convocatoria-item-tipo` 15/15, `real-db-evaluations` 61/61, `follow-up-review-informe` 17/17, `presidente-assignment` `27 failed, 3 passed` de 30, `evaluations-contract` 31/31, `risk-designation` 8/8, `peer-risk-concurrency` 3/3.
  - `presidente-assignment` sola, después de la pasada 2 (usuaria): 30/30.
  - `meetings-next` (usuaria, con `E2E_TEST_ACCOUNTS_PASSWORD`): 17/17.
  - Residuos en `ceish_test_db` (usuaria): 0 / 0 / 57.
  - Evidencia del defecto del PDF (decisión 61): con el filtro del adaptador vuelto temporalmente a `item.protocoloId !== null && item.protocoloId !== undefined`, `meeting-pdf-generator.adapter.spec` dio `Tests: 2 failed, 4 passed, 6 total`; fallan «con un informe agendado, la sección de protocolos del PDF NO debe listarlo» (`expect(callArg.protocols.map((p) => p.ceishCode)).toEqual(['CEISH-2026-010'])`, recibido además `'CEISH-2026-020'`, el informe) y «TSK-016-SG08e: los INFORME_SEGUIMIENTO van a informes (Sección III) con el rótulo del hito, en el orden del día». Restaurado editando; `git diff` vacío.
  - Mutaciones: 12 de 12 detectadas, medidas el 16/12 (una suite o unitaria a la vez, E2E con `--runInBand`; cada una revertida editando y comprobada con `git diff -- src test` vacío):

    | ID | Mutación | Suite | Prueba que falla | `Tests:` |
    |---|---|---|---|---|
    | M1 | Adaptador separa por `protocoloId != null` y no por `itemTipo` | E2E `meeting-pdf-real` (`-t M4-05`) | M4-05 (TSK-016-SG08e): PDF real en 4 secciones; el informe va en la III y no en la tabla de protocolos | 1 failed, 8 skipped, 9 total |
    | M2 | Adaptador no pasa `informes` a `generateCallPdf` | unitaria `meeting-pdf-generator.adapter.spec` | TSK-016-SG08e: los INFORME_SEGUIMIENTO van a informes (Sección III) con el rótulo del hito, en el orden del día | 1 failed, 5 passed, 6 total |
    | M3 | `generateCallPdf` ignora `informes` (lista vacía) | E2E `meeting-pdf-real` (`-t M4-0[56]`) | M4-05 (…); M4-06 (TSK-016-SG08e): solo informes → la Sección II dice «Sin puntos en esta sección» | 2 failed, 7 skipped, 9 total |
    | M4 | Sección II vacía con el texto viejo «No se programaron protocolos para esta sesión.» | E2E `meeting-pdf-real` (`-t M4-0[56]`) | M4-06 (TSK-016-SG08e): solo informes → la Sección II dice «Sin puntos en esta sección» | 1 failed, 7 skipped, 1 passed, 9 total |
    | M5 | `NEXT_MEETING_SQL` sin `AND cp.item_tipo = $4` en `protocolCount` | unitaria `meeting-typeorm.repository.spec` | TSK-016-SG08e: protocolos solo de ítems PROTOCOLO ($4) e informes distintos de INFORME_SEGUIMIENTO ($5) | 1 failed, 29 passed, 30 total |
    | M6 | Mapper devuelve `informesATratar: null` | unitaria `meeting.mapper.spec` | devuelve exactamente los campos del contrato, con la fecha en ISO 8601; informesATratar 0 se mantiene en 0 (TSK-016-SG08e: ya no es null) | 2 failed, 29 passed, 31 total |
    | M7 | `findById`: `protocolCount` = número total de ítems | unitaria `meeting-typeorm.repository.spec` | protocolCount cuenta solo PROTOCOLO e informesCount los INFORME_SEGUIMIENTO | 1 failed, 29 passed, 30 total |
    | M8 | `findAll`: `protocolCount` = número total de ítems | unitaria `meeting-typeorm.repository.spec` | TSK-016-SG08e: protocolCount solo PROTOCOLO e informesCount los INFORME_SEGUIMIENTO | 1 failed, 29 passed, 30 total |
    | M9 | Controlador pide siempre `withReviewSummary` | unitaria `meetings.controller.spec` | sin EVALUACION_INFORMES → findById con withReviewSummary según el permiso | 1 failed, 21 passed, 22 total |
    | M10 | Resumen de revisiones sin filtrar por `convocatoria_id` | unitaria `meeting-typeorm.repository.spec` | con withReviewSummary: resumen por informe de la convocatoria, ceros sin asignaciones, null en PROTOCOLO | 1 failed, 29 passed, 30 total |
    | M11 | `down()` de la 012 sin la guarda de datos de revisión | E2E `convocatoria-item-tipo` (`-t "down() de la migración 2000000000012"`) | aborta si una asignación tiene datos de revisión | 1 failed, 13 skipped, 1 passed, 15 total |
    | M12 | `down()` de la 012 sin la guarda de referencias a `ANEXO_19` | E2E `convocatoria-item-tipo` (mismo filtro) | aborta si ANEXO_19 está referenciado (tipo_documento_estudio) | 1 failed, 13 skipped, 1 passed, 15 total |

    Tras M11 y M12, `ceish_test_db` conserva `ANEXO_19` (1 fila) y la columna `evaluacion.asignaciones_informe.recomendacion` (1): el ROLLBACK de la prueba deshizo el `down()`. M10 no es detectable en E2E (el informe de la prueba está en una sola convocatoria); M6 también lo detecta `meetings.controller.spec` («con reunión → data con el contrato de la tarjeta»), medido en la sesión de implementación y no repetido el 16/12.
  - Archivos fuera de la lista de «Archivos afectados»: `test/real-db-evaluations.e2e-spec.ts` (claves `informesCount` y `revisionesResumen` en los contratos exactos de `GET /meetings` y `GET /meetings/:id`, con `revisionesResumen` null en PROTOCOLO, `protocolCount` 1 e `informesCount` 0) y `src/modules/evaluations/application/mappers/meeting.mapper.spec.ts` (fixtures y dos pruebas nuevas); ambos necesarios porque el contrato exacto cambia por las decisiones 63 y 64.
  - Nota (fallos intermitentes, DT-34): `meetings` (16 failed de 16 en la pasada 1) y `presidente-assignment` (27 failed de 30 en la pasada 2) fallaron una vez cada una al correr en serie con las otras suites sobre `ceish_test_db`, y pasaron al repetirse solas (16/16 y 30/30); en la otra pasada cada una pasó completa. Causa no identificada; registrada como DT-34. Corrige el dato de `1bfead2`, que daba por medida la repetición de `meetings` antes de que la usuaria la midiera.
  - Nota (`meeting-pdf-real` M5-01): falló una vez por tiempo en una corrida del agente durante la implementación; pasó 9/9 en las corridas de la usuaria.
  - Símbolos exportados nuevos: `RevisionesResumenModel`, `RecomendacionesResumenDto`, `RevisionesResumenDto`, `InformeHito`, `findInformeHitos` (extraído del método privado existente `findInformeDataForAgenda`, que ahora delega en él). Archivos nuevos: ninguno.

### TSK-016-SG08f: Clave del informe del investigador en la bandeja del evaluador
- **Estado**: [x] HECHA (16/12/2026, commit `fc8838d`)
- **ID tarea**: TSK-016-SG08f
- **Requisito**: RF-15.2 «Bandeja» (spec v1.7.40, decisión 67)
- **Prerequisito**: SG08c (bandeja y lectura del informe por el evaluador asignado), SG08d (filas entregadas)
- **Rama**: `feat/SG08f-ruta-informe-bandeja` desde `dev`
- **Descripción**: `GET /api/evaluations/my-follow-up-assignments` agrega `rutaInformeInvestigador` (clave `INFORME_SEGUIMIENTO` del informe asignado, `seguimiento.informes_entregados.ruta_archivo`, NOT NULL) en las filas pendientes y en las entregadas, para que el evaluador descargue el PDF del investigador con `POST /api/storage/download-url`. No es `rutaInformePdf` (Anexo 19 del evaluador). Cambio aditivo; la política de storage no cambia (SG08c ya permite la lectura al evaluador asignado). El frontend (F12) espera `rutaInformeInvestigador: string`.
- **Archivos afectados**:
  - Acción EDITAR: `src/modules/evaluations/domain/ports/evaluation.repository.port.ts` (`FollowUpAssignmentRow.rutaInformeInvestigador`)
  - Acción EDITAR: `src/modules/evaluations/infrastructure/repositories/evaluation.typeorm.repository.ts` (`findFollowUpAssignmentsByEvaluatorId`: `ie.ruta_archivo` en el SELECT y en el mapeo)
  - Acción EDITAR: prueba unitaria del repositorio o del servicio con el campo nuevo
  - Acción EDITAR: `test/follow-up-review-informe.e2e-spec.ts` (bandeja con la clave en fila pendiente y entregada; descarga 200 del asignado y 404 de otro evaluador)
  - Acción EDITAR: `test/meetings-con-informes.e2e-spec.ts` (R7, contrato exacto de la bandeja)
- **Tests**: unitaria con el campo nuevo; E2E follow-up-review-informe, meetings-con-informes, real-db-evaluations y storage-access.
- **Mutaciones**: no seleccionar `ie.ruta_archivo` (campo `undefined`); devolver `ai.ruta_informe_pdf` en lugar de `ie.ruta_archivo`.
- **Hecho cuando**: `npx tsc --noEmit` solo con los 2 errores de DT-31; `npx jest` pasa; las 4 E2E pasan dos veces; las 2 mutaciones detectadas.

#### Resultados (2026-12-16)
Rama `feat/SG08f-ruta-informe-bandeja` desde `dev` 80a6a2f. Commits: `7119c7f` (spec v1.7.40 y esta tarea), `fc8838d` (código y pruebas).

- **Cambio**: `ie.ruta_archivo` en el SELECT de `findFollowUpAssignmentsByEvaluatorId`, `ruta_archivo` en el tipo de la fila, `rutaInformeInvestigador: string` en `FollowUpAssignmentRow` y en el mapeo. Los demás campos no cambian. Sin archivos nuevos; sin símbolos exportados nuevos (solo una propiedad en una interfaz existente).
- **Pruebas nuevas**: unitaria en `evaluation.typeorm.repository.spec.ts` («rutaInformeInvestigador = ie.ruta_archivo (clave INFORME_SEGUIMIENTO), distinta de rutaInformePdf (Anexo 19)»); dos E2E en `follow-up-review-informe` («SG08f: rutaInformeInvestigador = informes_entregados.ruta_archivo del informe asignado, en la pendiente y en la entregada»; «SG08f: con la clave de la bandeja, el evaluador asignado obtiene la URL (POST 201, GET 200); otro evaluador sin asignación → 404»); R7 de `meetings-con-informes` con `rutaInformeInvestigador: claveActual` en el contrato exacto.
- **Nota (código de estado)**: `POST /api/storage/download-url` responde 201 (no tiene `@HttpCode(200)`; `storage-access` ya lo espera así), no 200. La prueba verifica POST 201 y además `GET /api/storage/download-url?key=` 200. No se tocó el controlador.
- **tsc**: solo los 2 errores de DT-31 (`test/reception-checklist-version.e2e-spec.ts(328,33)` y `(328,37)`, TS18048), 2 pasadas.
- **Unitarias**: `Test Suites: 94 passed, 94 total`; `Tests: 1555 passed, 1555 total`, 2 pasadas.
- **E2E** (`--runInBand`, una suite a la vez, 2 pasadas con los mismos totales): follow-up-review-informe 19/19, meetings-con-informes 23/23, real-db-evaluations 61/61, storage-access 31/31.
- **eslint** (5 archivos tocados): 0 errores, 0 advertencias, 2 pasadas.
- **ceish_test_db**: 0 protocolos `ZZ_TEST_%`, 0 filas en `asignaciones_informe`, 0 convocatorias de 2093 y 2094; convocatorias huérfanas 57 (igual que antes).
- **Nota (corrida descartada)**: en la primera corrida de M2, `meetings-con-informes` dio `Tests: 23 failed, 23 total`, todas con 403 al crear la convocatoria (`Expected: 201, Received: 403`), una causa ajena a la mutación. Se repitió la suite sola con M2 aplicada y falló solo R7 (fila de la tabla). Las 4 corridas de verificación posteriores pasaron 23/23.
- **Mutaciones** (cada una revertida editando; `git diff --stat` después de cada reversión: `6 files changed, 125 insertions(+), 1 deletion(-)`, igual que antes; incluye `skills-lock.json`, que no es de esta tarea):

| Mutación | Qué se rompió | Prueba que falla | Resultado |
|---|---|---|---|
| M1: sin `ie.ruta_archivo` en el SELECT | `rutaInformeInvestigador` queda `undefined` | unitaria «rutaInformeInvestigador = ie.ruta_archivo (clave INFORME_SEGUIMIENTO), distinta de rutaInformePdf (Anexo 19)»; E2E «SG08f: rutaInformeInvestigador = informes_entregados.ruta_archivo del informe asignado, en la pendiente y en la entregada» y «SG08f: con la clave de la bandeja, el evaluador asignado obtiene la URL (POST 201, GET 200); otro evaluador sin asignación → 404»; «R7: la bandeja nueva devuelve el informe; my-assignments no cambia» | unitaria `Tests: 1 failed, 16 passed, 17 total`; follow-up-review-informe `Tests: 2 failed, 17 passed, 19 total`; meetings-con-informes `Tests: 1 failed, 22 passed, 23 total` |
| M2: `ai.ruta_informe_pdf AS ruta_archivo` en lugar de `ie.ruta_archivo` | Se devuelve la clave del Anexo 19 (null en las pendientes) | las mismas 4 pruebas que M1 | unitaria `Tests: 1 failed, 16 passed, 17 total`; follow-up-review-informe `Tests: 2 failed, 17 passed, 19 total`; meetings-con-informes (repetida sola) `Tests: 1 failed, 22 passed, 23 total` |

---

### TSK-016-SG09: Pronunciamiento del pleno sobre informe de seguimiento
- **Estado**: [x] HECHA (17/12/2026, commit `61f7e25`)
- **Prerequisito**: SG08b (informe agendado en una convocatoria), SG08c (revisores) y SG08d (Anexo 19 de los revisores, v1.7.38); antes decía SG08 (dividida en v1.7.35)
- **Descripción**: La Secretaría registra el pronunciamiento del pleno sobre un informe de seguimiento: `APROBADO`, `OBSERVADO` o `CIERRE_DEFINITIVO` (spec v1.7.44, decisiones 73 a 81). `APROBADO` y `CIERRE_DEFINITIVO` cierran ese hito, y solo ese. `OBSERVADO` deja el hito en `OBSERVADO` con una nueva `fecha_vencimiento`: la fecha del pronunciamiento (America/Guayaquil) más `plazo_observaciones_seguimiento_dias` días hábiles (inicial 30; **desde SG09d, spec v1.7.48: 15 días calendario**). Correo al investigador principal en los tres casos, después del commit.
- **Requisito**: RF-15.3
- **Archivos afectados**:
  - Acción CREAR: `src/modules/follow-up/application/use-cases/record-deliverable-verdict.use-case.ts`
  - Acción CREAR: `src/modules/follow-up/application/use-cases/record-deliverable-verdict.use-case.spec.ts`
  - Acción CREAR: `src/modules/follow-up/application/dtos/record-deliverable-verdict.dto.ts`
  - Acción CREAR: `src/migrations/2000000000013-SeedPlazoObservacionesSeguimientoParam.ts` (siembra el parámetro; reversible)
  - Acción CREAR: `test/follow-up-pronunciamiento-informe.e2e-spec.ts`
  - Acción EDITAR: `src/modules/follow-up/infrastructure/controllers/follow-up.controller.ts` (endpoint)
  - Acción EDITAR: `src/modules/follow-up/follow-up.module.ts` (provider)
  - Acción EDITAR: `src/modules/follow-up/domain/agenda-entregable.enums.ts` (rótulo del informe, movido desde el generador del PDF de la convocatoria para no duplicarlo)
  - Acción EDITAR: `src/modules/evaluations/infrastructure/adapters/meeting-pdf-generator.adapter.ts` (usa ese rótulo; el PDF no cambia)
  - Acción EDITAR: `src/shared/deadlines/deadline-rules.ts` (`PLAZO_OBSERVACIONES_SEGUIMIENTO_DIAS = 30`)
  - Acción EDITAR: `src/modules/sistema/application/services/system-params.service.ts` (clave `plazo_observaciones_seguimiento_dias`)
- **Reutiliza sin cambios**: `evaluarVentanaResultadoPleno`, `BusinessDayCalculator`, `IEmailServicePort.sendHtml`, `PronunciamientoInformeSeguimiento`.
- **Fuera de alcance**: desenlace no válido y revocatoria (RF-15.4, pendiente 24); cierre de todo el seguimiento (pendiente 25); columna para las observaciones (pendiente 26); pantalla en el frontend.
- **Tests**: E2E con AppModule real sobre ceish_test_db: los tres pronunciamientos y sus efectos en el hito; resubida tras `OBSERVADO`; cambio del parámetro; segundo pronunciamiento y dos simultáneos; ventana; 404, 400 y 403; correo; agenda; `down()` y `up()` de la migración. Unitarias: fecha límite con el día de America/Guayaquil y fallo del correo.
- **Hecho cuando**: `npx tsc --noEmit` sin errores nuevos; unitarias y E2E pasan; migración up, down y up en ceish_test_db
- **Resultados (17/12/2026)**, dos corridas iguales, una suite a la vez:
  - `npx tsc --noEmit`: los 2 errores que ya existían en `dev` (`test/reception-checklist-version.e2e-spec.ts:328`), ninguno nuevo. Unitarias: 96 suites, 1600 pruebas (línea base en `dev`: 95 y 1593).
  - E2E: follow-up-pronunciamiento-informe 20/20, follow-up-schedule 14/14, follow-up-submit-deliverable 13/13, follow-up-informes-entregados 10/10, follow-up-review-informe 19/19, meetings-con-informes 23/23, real-db-evaluations 65/65, presidente-assignment 30/30, evaluations-contract 31/31, risk-designation 8/8, peer-risk-concurrency 3/3.
  - Migración `2000000000013` en `ceish_test_db`: run, revert y run correctos. En `ceish_db`: NO EJECUTADO (la aplica la usuaria).
  - `ceish_test_db`: residuos 0; convocatorias huérfanas 57 antes y 57 después (65 en total); el parámetro queda en 30.
- **Notas**:
  - Ningún endpoint devuelve el `convocatoriaProtocoloId` que pide la ruta: `GET /evaluations/meetings/:id` no lo incluye en sus ítems. La pantalla lo necesitará (cambio aditivo, por decidir).
  - `SystemParamsService` lee los parámetros al arrancar: un cambio hecho en la base se aplica al reiniciar el backend. No hay endpoint ni pantalla de Configuración del sistema.
- **Mutaciones** (cada una revertida editando; `git diff --stat` después de cada reversión: `12 files changed, 1308 insertions(+), 27 deletions(-)`, igual que antes; incluye `skills-lock.json`, que no es de esta tarea). Pruebas E2E que fallan, en `test/follow-up-pronunciamiento-informe.e2e-spec.ts`:

| Mutación | Qué se rompió | Prueba que falla | Resultado |
|---|---|---|---|
| M1: días calendario | `ahora` + N × 24 h en lugar de `BusinessDayCalculator` | «OBSERVADO → fecha límite = N días hábiles; …»; «el plazo sale del parámetro: con 7 en la base, …»; unitarias de fecha límite | E2E `Tests: 2 failed, 18 passed, 20 total`; unitaria `Tests: 2 failed, 5 passed, 7 total`. **Cambió de sentido con SG09d (v1.7.48)**: los días calendario son ahora la regla y la mutación equivalente es volver a `BusinessDayCalculator` (M1 de SG09d) |
| M2: 30 fijo | se ignora el parámetro | «el plazo sale del parámetro: con 7 en la base, …»; unitarias de fecha límite | E2E `Tests: 1 failed, 19 passed, 20 total`; unitaria `Tests: 3 failed, 4 passed, 7 total` |
| M3: sin `FOR UPDATE` | las dos llamadas simultáneas pasan | «dos pronunciamientos simultáneos → uno 200 y el otro 409; un solo correo» | E2E `Tests: 1 failed, 19 passed, 20 total` (las 7 unitarias también fallan, pero solo porque su doble reconoce la consulta por ese texto) |
| M4: sin ventana | se acepta antes de la reunión y con la convocatoria cancelada | «reunión no realizada → 409 sin cambios»; «convocatoria CANCELADA → 409 sin cambios» | E2E `Tests: 2 failed, 18 passed, 20 total` |
| M5: `CIERRE_DEFINITIVO` cierra todos los hitos | el `UPDATE` alcanza a todo el protocolo | «CIERRE_DEFINITIVO → cierra solo ese hito; …» | E2E `Tests: 1 failed, 19 passed, 20 total` |
| M6: sin correo | no se llama a `notificarInvestigador` | las 3 «correo de …»; «segundo pronunciamiento → 409 y queda el primero»; «dos pronunciamientos simultáneos → …» | E2E `Tests: 5 failed, 15 passed, 20 total`; unitaria `Tests: 2 failed, 5 passed, 7 total` |
| M7: sin filtro de convocatoria | se acepta un ítem de otra convocatoria | «convocatoria inexistente, ítem de otra convocatoria, …→ 404» | E2E `Tests: 1 failed, 19 passed, 20 total` |
| M8: sin `@Roles` ni `@Permissions` | cualquier usuario se pronuncia | «EVA/INV/PRE (sin PLENO_RESULTADO_REGISTRAR) → 403» | E2E `Tests: 3 failed, 17 passed, 20 total` |

---

### TSK-016-SG09b: Observaciones del pleno guardadas e id del ítem de la convocatoria
- **Estado**: [x] HECHA (17/12/2026, commit `6aac605`; rama `feat/SG09b-observaciones-e-item-id` desde `dev` d8c315a)
- **Prerequisito**: SG09
- **Descripción**: Cierra lo que dejó pendiente SG09 (spec v1.7.45, decisiones 82 a 84): (D1) las observaciones del pleno se guardan en `seguimiento.informes_entregados.observaciones_pleno`, en la misma transacción del pronunciamiento; (D2) la agenda las devuelve en `informe.observacionesPleno`; (D3) `GET /api/evaluations/meetings/:id` devuelve `convocatoriaProtocoloId` en cada ítem. Cambios aditivos.
- **Requisito**: RF-15.3, RF-15.6, RF-09.2
- **Archivos afectados**:
  - Acción CREAR: `src/migrations/2000000000014-AddObservacionesPlenoToInformesEntregados.ts` (columna TEXT NULL; `down()` aborta con datos)
  - Acción EDITAR: `src/modules/follow-up/infrastructure/database/entities/informe-entregado.orm-entity.ts` (columna)
  - Acción EDITAR: `src/modules/follow-up/application/use-cases/record-deliverable-verdict.use-case.ts` (la guarda)
  - Acción EDITAR: `src/modules/follow-up/infrastructure/controllers/follow-up.controller.ts` (solo el comentario de la auditoría, que ya no es el único registro)
  - Acción EDITAR: `src/modules/follow-up/application/use-cases/get-schedule.use-case.ts` (`observacionesPleno`)
  - Acción EDITAR: `src/modules/evaluations/domain/entities/meeting.entity.ts`, `src/modules/evaluations/application/dtos/response/meeting-detail.dto.ts`, `src/modules/evaluations/application/mappers/meeting.mapper.ts`, `src/modules/evaluations/infrastructure/repositories/meeting-typeorm.repository.ts` (`convocatoriaProtocoloId`)
  - Acción EDITAR (pruebas): `get-schedule.use-case.spec.ts`, `meeting.mapper.spec.ts`, `test/follow-up-pronunciamiento-informe.e2e-spec.ts`, `test/meetings-con-informes.e2e-spec.ts`, `test/real-db-evaluations.e2e-spec.ts` (TEST-M1-01)
- **Fuera de alcance**: pantalla del frontend; copiar a la columna las observaciones anteriores que solo están en la auditoría; historial de informes en la agenda.
- **Tests**: E2E con AppModule real sobre ceish_test_db: con observaciones → guardadas y en la agenda; sin campo, vacía o solo espacios → `null`; `GET /meetings/:id` trae el id real de cada ítem (protocolo e informe) y con él funciona el `PATCH`; migración up/down/up y guarda de `down()` con datos.
- **Hecho cuando**: `npx tsc --noEmit` sin errores nuevos; unitarias y E2E pasan dos veces; migración up, down y up en ceish_test_db
- **Resultados (17/12/2026)**, commit `6aac605`; dos corridas iguales, una suite a la vez, memoria libre mínima 4,31 GB:
  - `npx tsc --noEmit`: los 2 errores que ya existían en `dev` (`test/reception-checklist-version.e2e-spec.ts:328`), ninguno nuevo. Unitarias: 96 suites, 1600 pruebas (línea base en `dev`: 96 y 1600; las pruebas nuevas son aserciones dentro de pruebas existentes).
  - E2E: follow-up-pronunciamiento-informe 30/30 (línea base 20/20), follow-up-schedule 14/14, meetings-con-informes 23/23, meetings 16/16, real-db-evaluations 65/65, presidente-assignment 30/30, evaluations-contract 31/31, risk-designation 8/8, peer-risk-concurrency 3/3.
  - meetings-next: NO EJECUTADO en la práctica: las 17 pruebas abortan con «ABORT: falta E2E_TEST_ACCOUNTS_PASSWORD» en las dos corridas y en la línea base de `dev`; la variable no está definida en esta sesión.
  - Migración `2000000000014` en `ceish_test_db`: run, revert y run correctos (la columna aparece, desaparece y vuelve). En `ceish_db`: NO EJECUTADO (la aplica la usuaria).
  - `ceish_test_db`: residuos 0 (protocolos `ZZ_TEST_%`, usuarios `@e2e-*`, convocatorias 2093 a 2095, informes); convocatorias huérfanas 57 antes y 57 después (65 en total); el parámetro sigue en 30.
  - `npx eslint` sobre los 14 archivos tocados: sin errores.
- **Mutaciones** (cada una revertida editando; `git diff --stat` después de cada reversión: `14 files changed, 251 insertions(+), 14 deletions(-)`, igual que antes, con `skills-lock.json`, que no es de esta tarea, y sin contar la migración nueva, que aún no estaba en git):

| Mutación | Qué se rompió | Prueba que falla | Resultado |
|---|---|---|---|
| M1: no guardar las observaciones | el `UPDATE` vuelve al de SG09 (sin `observaciones_pleno`) | las 3 «SG09b: … con observaciones → quedan guardadas …»; «SG09b: un segundo pronunciamiento (409) …» | E2E `Tests: 4 failed, 26 passed, 30 total`; unitaria `7 passed` (su doble no ve la columna) |
| M2: no devolverlas en la agenda | la consulta de la agenda no lee `observaciones_pleno` | las mismas 4 de M1 | E2E `Tests: 4 failed, 26 passed, 30 total`; follow-up-schedule `14 passed` y unitaria `15 passed` (no la detectan: su fila simulada trae el campo) |
| M3: quitar `convocatoriaProtocoloId` | el mapper lo deja `undefined` (desaparece del JSON, igual que antes) | «SG09b: GET /evaluations/meetings/:id trae el convocatoriaProtocoloId real …»; E8 de meetings-con-informes; TEST-M1-01; unitaria «protocols desordenados en el modelo salen por order ASC» | E2E `1 failed, 29 passed, 30 total`; `1 failed, 22 passed, 23 total`; `1 failed, 64 passed, 65 total`; unitaria `1 failed, 30 passed, 31 total` |
| M4: quitar la guarda de `down()` | `down()` borra la columna con datos | «down() aborta si un informe tiene observaciones y la columna sigue con su valor» | E2E `Tests: 1 failed, 29 passed, 30 total` |

- **Notas**:
  - La unitaria de claves del mapper no detecta M3: `Object.keys` incluye una clave con valor `undefined`; la detectan las E2E, que miran el JSON.
  - Los pronunciamientos registrados antes de la migración quedan con `observaciones_pleno` en NULL; sus observaciones siguen solo en el correo y en la auditoría.
  - Cubrir la agenda desde el pronunciamiento real (`test/follow-up-pronunciamiento-informe.e2e-spec.ts`) y no con filas por SQL en follow-up-schedule fue una elección del agente al implementar, no una decisión de la usuaria.

---

### TSK-016-SG09c: Pronunciamiento en la convocatoria
- **Estado**: [ ] EN PROGRESO
- **Prerequisito**: SG09b
- **Descripción**: (spec v1.7.46, decisión 85) `GET /api/evaluations/meetings/:id` devuelve en cada ítem `INFORME_SEGUIMIENTO` los campos `pronunciamiento`, `fechaPronunciamiento` y `observacionesPleno`, leídos de `seguimiento.informes_entregados`. Los ítems `PROTOCOLO` devuelven los tres en `null`. Cambio aditivo; no requiere migración.
- **Requisito**: RF-09.2, RF-15.3
- **Archivos afectados**:
  - Acción EDITAR: `src/modules/evaluations/infrastructure/repositories/meeting-typeorm.repository.ts` (interfaz `InformeHito` y SQL de `findInformeHitos`; `mapAgendaItem`)
  - Acción EDITAR: `src/modules/evaluations/domain/entities/meeting.entity.ts` (`AgendaProtocolModel`)
  - Acción EDITAR: `src/modules/evaluations/application/dtos/response/meeting-detail.dto.ts` (`AgendaProtocolDto`)
  - Acción EDITAR: `src/modules/evaluations/application/mappers/meeting.mapper.ts` (`toAgendaItem`)
  - Acción EDITAR (pruebas): `src/modules/evaluations/application/mappers/meeting.mapper.spec.ts`, `test/meetings-con-informes.e2e-spec.ts`, `test/real-db-evaluations.e2e-spec.ts` (TEST-M1-01)
- **Fuera de alcance**: frontend; histórico de informes; concurrencia (ya cubierta por SG09b).
- **Tests**: E2E con AppModule real sobre ceish_test_db: (a) ítem `INFORME_SEGUIMIENTO` sin pronunciamiento → tres campos `null`; (b) después del `PATCH SG09` con `OBSERVADO` y observaciones → los tres campos con valor; (c) ítem `PROTOCOLO` → tres campos `null`. Actualizar TEST-M1-01 en `real-db-evaluations` con las tres claves nuevas y la aserción de null en PROTOCOLO.
- **Hecho cuando**: `npx tsc --noEmit` sin errores nuevos; unitarias y E2E pasan dos veces
- **Estado**: [x] HECHA (17/12/2026, commits `f959776` docs, `e9e73d3` código+tests; rama `feat/SG09c-pronunciamiento-en-convocatoria` desde `dev` 3377ace)
- **Resultados (17/12/2026)**, dos corridas iguales, una suite a la vez:
  - `npx tsc --noEmit`: los 2 errores que ya existían en `dev` (`test/reception-checklist-version.e2e-spec.ts:328`), ninguno nuevo.
  - Unitarias: 96 suites, 1600 pruebas (igual que la línea base).
  - E2E: follow-up-pronunciamiento-informe **33/33** (antes 30/30; +3 de SG09c), meetings-con-informes 23/23, meetings 16/16, real-db-evaluations **65/65** (TEST-M1-01 con las 3 claves nuevas), presidente-assignment 30/30, evaluations-contract 31/31, risk-designation 8/8, peer-risk-concurrency 3/3.
  - meetings-next: NO EJECUTADO (sigue requiriendo `E2E_TEST_ACCOUNTS_PASSWORD`).
  - `ceish_test_db`: residuos 0; convocatorias huérfanas 57 (65 en total), igual que antes.
  - `npx eslint` sobre los 8 archivos tocados: sin errores.
- **Mutaciones**:

| Mutación | Qué se rompió | Prueba que falla | Resultado |
|---|---|---|---|
| M1: no pasar los campos desde `data` en `mapAgendaItem` (todos null) | `pronunciamiento`, `fechaPronunciamiento` y `observacionesPleno` siempre null | «ítem INFORME_SEGUIMIENTO tras PATCH OBSERVADO con observaciones → tres campos con valor» | E2E `Tests: 1 failed, 32 passed, 33 total` |
| M2: SQL no selecciona las tres columnas de `informes_entregados` | La fila tiene `undefined` y el mapper los pone null | Misma prueba de M1 | E2E `Tests: 1 failed, 32 passed, 33 total` |

---

### TSK-016-SG09d: Plazo de observaciones en días calendario y sin doble correo
- **Estado**: [x] HECHA (18/12/2026, commits `67c1787` docs, `3fc3e95` código y pruebas; rama `fix/SG09d-plazo-observaciones-calendario` desde `dev` 0203da7)
- **Prerequisito**: SG09, SG10
- **Descripción**: Decisiones 96 a 100 del spec v1.7.48 (usuaria, 18/12/2026; reunión del 17/12/2026 con la Presidenta del CEISH y el tutor). (D1) Tras `OBSERVADO`, la nueva `fecha_vencimiento` es la fecha del pronunciamiento en America/Guayaquil más `plazo_observaciones_seguimiento_dias` días calendario. (D2) El parámetro pasa de 30 a 15. (D3) Los umbrales de aviso que la nueva fecha ya alcanza ese día quedan registrados sin correo. (D4) `NO_VALIDO` no se implementa.
- **Requisito**: RF-15.3, RF-15.4, RF-ALR
- **Archivos afectados**:
  - Acción CREAR: `src/migrations/2000000000016-PlazoObservacionesSeguimientoCalendario.ts` (de 30 a 15 y descripción, solo si sigue en 30; reversible)
  - Acción EDITAR: `src/shared/services/deadline-calculator.service.ts` (`addCalendarDaysToDateString`, promovida desde la función privada de `compute-follow-up-schedule.ts`) y su spec
  - Acción EDITAR: `src/modules/follow-up/domain/compute-follow-up-schedule.ts` (la usa; sin cambio de comportamiento)
  - Acción EDITAR: `src/modules/follow-up/application/use-cases/record-deliverable-verdict.use-case.ts` y su spec
  - Acción EDITAR: `src/shared/deadlines/deadline-rules.ts` (`PLAZO_OBSERVACIONES_SEGUIMIENTO_DIAS = 15`)
  - Acción EDITAR: `test/follow-up-pronunciamiento-informe.e2e-spec.ts`, `test/follow-up-alertas-hitos.e2e-spec.ts`
- **Reutiliza sin cambios**: `toCalendarDateString`, `diasEntreFechas`, `SystemParamsService`.
- **Fuera de alcance**: pantalla o endpoint para editar los parámetros (TSK-SIS01); informe final con condicionamiento (pendiente 24); correo del pronunciamiento (no cambia).
- **Tests**: unitarias: fin de semana incluido, paso de año, día de Guayaquil distinto del UTC, filas de avisos por plazo, `APROBADO` y `CIERRE_DEFINITIVO` sin filas, días calendario con 29 de febrero. E2E: plazo en días calendario, parámetro en 7, migración 016 (up con 30, up con otro valor, down), `OBSERVADO` real sin correo del cron ese día y con aviso en la víspera.
- **Hecho cuando**: `npx tsc --noEmit` sin errores nuevos; unitarias y E2E pasan dos veces; migración up, down y up en ceish_test_db; mutaciones detectadas
- **Resultados (18/12/2026)**, dos corridas iguales, una suite E2E a la vez:
  - `npx tsc --noEmit`: los 2 errores que ya existían en `dev` (`test/reception-checklist-version.e2e-spec.ts:328`), ninguno nuevo. `npx eslint` sobre los 9 archivos: sin errores.
  - Unitarias: 97 suites, 1642 pruebas (línea base: 97 y 1624; +18). `compute-follow-up-schedule.spec.ts` no se modificó.
  - E2E: follow-up-pronunciamiento-informe 34/34 (antes 33), follow-up-alertas-hitos 11/11, follow-up-schedule 14/14, follow-up-submit-deliverable 13/13.
  - Migración `2000000000016` en `ceish_test_db`: run (15), revert (30) y run (15) correctos. En `ceish_db`: NO EJECUTADO (la aplica la usuaria).
  - `ceish_test_db`: residuos 0 (protocolos, usuarios y convocatorias de prueba); convocatorias huérfanas 57 de 65, igual que antes. Quedan 2 filas en `alertas_hitos_enviadas` (hitos 1937 y 1940, umbral 15), registradas el 18/12/2026 a las 01:17 de Ecuador, antes de esta tarea y de protocolos que no son de prueba; no se tocaron.
  - Memoria libre durante las E2E: 6,7 a 6,9 GB.
  - Una corrida previa de follow-up-alertas-hitos falló (10/11) porque coincidió con el `revert` de la migración (parámetro en 30); se descartó y se repitieron las dos rondas. La suite comprueba ahora al inicio que el parámetro esté en 15.
- **Mutaciones** (unitarias de `src/modules/follow-up` y `src/shared`, E2E de pronunciamiento y de alertas; cada una revertida editando, con `git diff` vacío contra el índice):

| Mutación | Qué se rompió | Prueba que falla | Resultado |
|---|---|---|---|
| M1: días hábiles (`BusinessDayCalculator`, código de SG09) | La fecha límite salta fines de semana | Unitarias «OBSERVADO en … → fecha límite …» (3) y «SG09d: plazo 15 / 8 …»; E2E «OBSERVADO → fecha límite = N días calendario…», «el plazo sale del parámetro…», «OBSERVADO (PATCH real de SG09)…» | Unit `Tests: 5 failed, 259 passed, 264 total`; E2E `2 failed, 32 passed, 34 total` y `1 failed, 10 passed, 11 total` |
| M2: no registrar los avisos cubiertos (código de SG10) | El cron avisa el mismo día del pronunciamiento | Unitarias «SG09d: plazo 15 / 1 / 8 …»; E2E «OBSERVADO (PATCH real de SG09)…» | Unit `3 failed, 261 passed, 264 total`; E2E `34 passed` y `1 failed, 10 passed, 11 total` |
| M3: registrar todos los umbrales siempre | Se pierde el aviso de 1 día | Unitarias «SG09d: plazo 15 / 20 / 8 / 15 con [10,2] …»; E2E «OBSERVADO (PATCH real de SG09)…» | Unit `4 failed, 260 passed, 264 total`; E2E `34 passed` y `1 failed, 10 passed, 11 total` |
| M4a: plazo fijo en 15 | Se ignora el parámetro del plazo | Unitarias de fecha límite (3) y «SG09d: plazo 20 / 1 / 8 …»; E2E «el plazo sale del parámetro: con 7…» | Unit `6 failed, 258 passed, 264 total`; E2E `1 failed, 33 passed, 34 total` y `11 passed` |
| M4b: umbrales fijos en 15 y 1 | Se ignoran los parámetros de los avisos | Unitarias «SG09d: plazo 8 / 15 con umbrales [10,2] …»; las E2E no lo detectan (usan 15 y 1) | Unit `2 failed, 262 passed, 264 total`; E2E `34 passed` y `11 passed` |
| M5: migración sin la guarda del valor | Pisa un valor elegido por el comité | E2E «SG09d: migración 2000000000016…» | Unit `264 passed`; E2E `1 failed, 33 passed, 34 total` y `11 passed` |
| M6: día UTC en lugar de Guayaquil | De noche en Ecuador la fecha límite se corre un día | Unitaria «OBSERVADO en 2026-12-18T02:00:00.000Z…»; E2E «OBSERVADO → fecha límite…» y «el plazo sale del parámetro…» (la E2E solo lo detecta entre las 19:00 y las 24:00 de Ecuador; se corrió pasadas las 19:00) | Unit `1 failed, 263 passed, 264 total`; E2E `2 failed, 32 passed, 34 total` y `11 passed` |

- **Notas**:
  - Si el valor en `ceish_db` ya no fuera 30, la migración no cambia ni el valor ni la descripción, pero el código cuenta días calendario en todos los casos.
  - Los hitos que ya estaban en `OBSERVADO` conservan la fecha límite calculada en días hábiles.
  - El PET (4.4) dice que un informe no válido lleva a revocar la aprobación; la decisión 99 se aparta de ese texto según la reunión del 17/12/2026.
  - Por decidir en SG11: qué pasa con un hito `OBSERVADO` cuyo plazo vence sin respuesta. RF-15.4 ya no lo cubre y la tarea SG11 solo nombra los hitos `PENDIENTE`.

---

### TSK-016-SG10: Alertas de hitos de seguimiento (TSK-015-N01, RF-ALR)
- **Estado**: [x] HECHA (17/12/2026, commits `bc87ade` docs, `79ad9ed` código y pruebas; rama `feat/SG10-alertas-hitos` desde `dev` 4e88d30)
- **Prerequisito**: SG03
- **Descripción**: Conectar el cron de alertas (RF-ALR) con los hitos de `agenda_entregables`: enviar aviso `aviso_previo_plazo_dias` días antes del vencimiento y el mismo día. Prerequisito de N01 (seguimiento de alertas parametrizadas).
- **Requisito**: RF-ALR, RF-15.1
- **Decisiones (spec v1.7.47, decisiones 86 a 95, usuaria 17/12/2026, tras el Paso 0)**: servicio nuevo con cron 08:00 America/Guayaquil y `checkAndNotify(now?)`; hitos `PENDIENTE`/`OBSERVADO` con fecha >= hoy en Guayaquil; umbrales 15 y 1 en dos parámetros numéricos; tabla `seguimiento.alertas_hitos_enviadas` con `UNIQUE (agenda_entregable_id, offset_dias)` (migración `2000000000015`, que también siembra los parámetros); aviso atrasado = un solo correo con el umbral más cercano alcanzado y los mayores registrados sin correo; `INSERT … ON CONFLICT DO NOTHING` antes del correo; `OBSERVADO` borra las filas del hito en su transacción; solo al investigador principal; fallo de correo en log y auditoría, sin reintento; **solo correo: la notificación interna queda para TSK-015-N01**.
- **Archivos afectados**:
  - Acción CREAR: `src/modules/follow-up/application/services/follow-up-alert.service.ts` (no existía un servicio de alertas reutilizable: el único cron, `UnscheduledProtocolsAlertService`, no registra envíos; se copia su patrón)
  - Acción CREAR: `src/modules/follow-up/domain/follow-up-alert-rules.ts` (regla pura del umbral)
  - Acción CREAR: `src/migrations/2000000000015-CreateAlertasHitosEnviadas.ts`
  - Acción EDITAR: `src/modules/sistema/application/services/system-params.service.ts`, `src/shared/deadlines/deadline-rules.ts` (respaldos 15 y 1), `src/modules/follow-up/follow-up.module.ts`, `src/modules/follow-up/application/use-cases/record-deliverable-verdict.use-case.ts`
- **Nota (SG07, spec v1.7.34, decisión de la usuaria; no implementado)**: avisos al investigador 15 días y 1 día antes de `fecha_vencimiento`, solo si el hito sigue sin informe (`PENDIENTE`, u `OBSERVADO` dentro del plazo); offsets [15, 1] configurables como parámetro del sistema. Revisado en SG07 (solo lectura): `src/shared/deadlines/deadline-rules.ts` tiene `ALERTA_OFFSETS_DIAS = [7, 1]` (sin uso en `src/`) y `ALERTA_RENOVACION_OFFSETS_DIAS = [90, 60, 15]`; `sistema.parametros_sistema` con `SystemParamsService` (`src/modules/sistema/application/services/system-params.service.ts`) solo admite claves numéricas (`get(clave): number`, `SYSTEM_PARAM_FALLBACKS`), sin listas, y no hay clave `aviso_previo_plazo_dias` ni `alerta_offsets_dias` sembrada. Decidir en el Paso 0 de SG10: una lista en `parametros_sistema` (tipo nuevo) o dos claves numéricas, y si [15, 1] reemplaza a `ALERTA_OFFSETS_DIAS` [7, 1].
- **Tests**: unitarias de `checkAndNotify` con reloj fijo (faltan 15 → aviso de 15; faltan 12 sin aviso → aviso de 15; faltan 1 sin ninguno → solo aviso de 1 y se registra también el de 15; faltan 1 con el de 15 enviado → aviso de 1; vence hoy → aviso de 1; estados cerrados y fecha pasada → nada; parámetros cambiados; día de Guayaquil y no de UTC). E2E con AppModule real sobre ceish_test_db (`ZZ_TEST_SG10_`): envía y registra; segunda corrida sin correo; dos corridas simultáneas con un solo correo; `OBSERVADO` real (PATCH de SG09) borra las filas y avisa sobre la nueva fecha; destinatario único. Migración: up, down, up y guarda de `down()` con datos.
- **Hecho cuando**: `npx tsc --noEmit` sin errores nuevos; unitarias y E2E pasan dos veces; migración up, down y up en ceish_test_db; mutaciones detectadas
- **Resultados (17/12/2026)**, dos corridas iguales, una suite a la vez:
  - `npx tsc --noEmit`: los 2 errores que ya existían en `dev` (`test/reception-checklist-version.e2e-spec.ts:328`), ninguno nuevo.
  - Unitarias: 97 suites, 1624 pruebas (línea base: 96 y 1600; +1 suite y +24 pruebas: 21 de `follow-up-alert.service.spec.ts` y 3 de SG10 en `record-deliverable-verdict.use-case.spec.ts`).
  - E2E: follow-up-alertas-hitos **11/11** (nueva), follow-up-pronunciamiento-informe 33/33, follow-up-schedule 14/14, follow-up-submit-deliverable 13/13.
  - Migración `2000000000015` en `ceish_test_db`: run, revert y run correctos (`[X] 138 CreateAlertasHitosEnviadas2000000000015`); la E2E prueba además la guarda de `down()` con datos y `down()`/`up()` dentro de una transacción con ROLLBACK. En `ceish_db`: NO EJECUTADO (la aplica la usuaria).
  - `ceish_test_db`: residuos 0 (protocolos, usuarios, convocatorias 2094, hitos 2094); `alertas_hitos_enviadas` con 0 filas; parámetros en 15 y 1; convocatorias huérfanas 57 (65 en total), igual que antes.
  - `npx eslint` sobre los 10 archivos tocados: sin errores. Memoria libre durante las E2E: 6,4 a 6,6 GB.
- **Mutaciones** (unitarias de `src/modules/follow-up` y E2E de SG10; cada una revertida editando y comparada con la copia de referencia):

| Mutación | Qué se rompió | Prueba que falla | Resultado |
|---|---|---|---|
| M1: sin idempotencia (`yaEnviados: []` y se envía aunque el `INSERT` no inserte) | Correo en cada corrida | Unitarias «faltan 12 con el de 15 enviado → nada», «faltan 1 con los dos enviados → nada», «registra antes de enviar…»; E2E «…una segunda corrida el mismo día no envía», «aviso atrasado…», «dos corridas simultáneas…», «si el correo falla…» | Unit `Tests: 3 failed, 112 passed, 115 total`; E2E `Tests: 4 failed, 7 passed, 11 total` |
| M2: un correo por cada umbral registrado en el aviso atrasado | Dos correos el mismo día | Unitarias de faltan 1 (sin avisos y con el de 15), día 0, parámetros 10 y 2, fallo del correo; E2E «aviso atrasado…», «solo PENDIENTE y OBSERVADO…», «OBSERVADO (PATCH real de SG09)…» | Unit `Tests: 5 failed, 110 passed, 115 total`; E2E `Tests: 3 failed, 8 passed, 11 total` |
| M3: no borrar las filas al `OBSERVADO` (código de SG09) | No hay nuevos avisos tras la nueva fecha | Unitaria «SG10: OBSERVADO borra los avisos previos del hito dentro de la transacción»; E2E «OBSERVADO (PATCH real de SG09) borra los avisos…» | Unit `Tests: 1 failed, 114 passed, 115 total`; E2E `Tests: 1 failed, 10 passed, 11 total` |
| M4: sin filtro de estado | Se avisan hitos cerrados y vencidos | Unitarias «hito PRESENTADO / APROBADO / CIERRE_DEFINITIVO / VENCIDO → nada»; E2E «solo PENDIENTE y OBSERVADO…» | Unit `Tests: 4 failed, 111 passed, 115 total`; E2E `Tests: 1 failed, 10 passed, 11 total` |
| M5: día UTC (`toISOString().slice(0, 10)`) en lugar de America/Guayaquil | Fecha de referencia del día siguiente por la noche | Unitaria «el día es el de America/Guayaquil…»; la E2E no lo detecta (corre a las 10:00 de Ecuador, mismo día en UTC) | Unit `Tests: 1 failed, 114 passed, 115 total`; E2E `Tests: 11 passed, 11 total` |
| M6: umbrales fijos `[15, 1]` | Se ignoran los parámetros | Unitaria «usa los parámetros: con 10 y 2…»; E2E «usa los parámetros de la base…» | Unit `Tests: 1 failed, 114 passed, 115 total`; E2E `Tests: 1 failed, 10 passed, 11 total` |
| M7: correo también a cada usuario con rol SECRETARIA | Destinatarios de más | E2E «el destinatario es solo el investigador principal…» y otras 6 que cuentan correos. En las unitarias fallan 6, pero por otra causa: el doble de la base rechaza el SQL nuevo | E2E `Tests: 7 failed, 4 passed, 11 total` |

- **Notas**:
  - No había servicio de alertas reutilizable: el único cron (`UnscheduledProtocolsAlertService`) no registra envíos. Se copió su patrón (`@Cron('0 8 * * *', { timeZone: 'America/Guayaquil' })` y un método público).
  - El estado y la fecha pasada se deciden en `decidirAvisoHito` (puro); la consulta solo trae los hitos con fecha entre hoy y hoy + el umbral mayor. Fue una elección del agente al implementar, para probar el estado sin base.
  - Elecciones del agente (no de la usuaria): excluir protocolos con `eliminado_en`; `ON DELETE CASCADE` en la FK al hito; si el investigador no tiene correo, no se registra el aviso (sale cuando lo tenga); asunto «CEISH: Recordatorio — {informe} vence en N días — Protocolo {código}» y enlace `${FRONTEND_URL}/dashboard/protocols/workspace/:id/follow-up`.
  - Aislamiento de la E2E: los hitos de prueba vencen en junio de 2094 y el reloj se fija ahí. La prueba de `OBSERVADO` corre con la fecha real que fija el PATCH; los avisos que registre para hitos ajenos se borran al final (sus correos son dobles).
  - Pendientes: reintento del correo fallido (RF-ALR.e, decisión 94); notificación interna (TSK-015-N01); aviso al abrirse el plazo y aviso de la consecuencia (`VENCIDO`, SG11).

---

### TSK-016-SG11: Proceso de vencimiento (PENDIENTE/OBSERVADO → VENCIDO) y prórrogas
- **Estado**: EN PROGRESO (v1.7.52, decisiones 121 a 123)
- **Prerequisito**: SG03
- **Descripción**: Cron diario 08:00 America/Guayaquil (`DeliverableExpirationService.checkAndExpire(now?)`) que detecta hitos `PENDIENTE` u `OBSERVADO` con `fecha_vencimiento` pasada respecto a `NOW()` de la base y los cambia a `VENCIDO`, notificando al investigador principal (advertencia de posible revocatoria) y a la Secretaría (por separado). Idempotente. Prórrogas via `POST /api/follow-up/protocols/:id/deliverables/:deliverableId/prorroga` (solo `SECRETARIA` con `SEGUIMIENTO_RENOVACIONES`), máximo 3 por hito, reabre a `PENDIENTE`, audita `DELIVERABLE_EXTENSION_GRANTED`, parámetro `plazo_prorroga_hito_dias = 15` en SIS01. Avisos de prórroga (`MITAD` con `floor(dias/2)` y `24H` con `<= 1`) en `seguimiento.alertas_prorroga_enviadas`.
- **Requisito**: RF-15.5 (Criterio EARS RF-15.5)
- **Archivos afectados**:
  - Acción CREAR: `src/migrations/2000000000019-CreateProrrogasHito.ts`
  - Acción EDITAR: `src/modules/sistema/application/services/system-params.service.ts`, `src/modules/sistema/domain/parametros-metadata.ts`
  - Acción CREAR: `src/modules/follow-up/domain/deliverable-expiration-rules.ts`, `src/modules/follow-up/domain/deliverable-expiration-rules.spec.ts`
  - Acción CREAR: `src/modules/follow-up/application/services/deliverable-expiration.service.ts`, `src/modules/follow-up/application/services/deliverable-expiration.service.spec.ts`
  - Acción CREAR: `src/modules/follow-up/application/dtos/grant-deliverable-extension.dto.ts`
  - Acción CREAR: `src/modules/follow-up/application/use-cases/grant-deliverable-extension.use-case.ts`, `src/modules/follow-up/application/use-cases/grant-deliverable-extension.use-case.spec.ts`
  - Acción EDITAR: `src/modules/follow-up/infrastructure/controllers/follow-up.controller.ts`, `src/modules/follow-up/follow-up.module.ts`
  - Acción CREAR: `test/follow-up-vencimiento-prorroga.e2e-spec.ts`
- **Tests**: unitarios de reglas puras, `DeliverableExpirationService` (reloj fijo), `GrantDeliverableExtensionUseCase`; E2E `test/follow-up-vencimiento-prorroga.e2e-spec.ts` en `ceish_test_db`.
- **Hecho cuando**: `npx tsc --noEmit`, unitarias, E2E y eslint pasan.

---

### TSK-016-SG12: Dashboard — fila "Informe no entregado" (RF-ALR.f)
- **Estado**: PENDIENTE
- **Prerequisito**: SG11
- **Descripción**: Añadir la fila «Informe no entregado» en el dashboard de pendientes (RF-ALR.f): cuenta protocolos con al menos un hito en estado `VENCIDO`. Acceso: Secretaría.
- **Requisito**: RF-ALR.f
- **Archivos afectados**: a determinar en Paso 0 (depende del módulo de dashboard existente)
- **Tests**: E2E: protocolo con hito VENCIDO aparece en la fila; protocolo con todos los hitos en orden no aparece
- **Hecho cuando**: `npx tsc --noEmit` sin errores; E2E pasa

---

### TSK-016-SG13: Alertas de renovación (TSK-015-N02, RF-16.5 y RF-ALR)
- **Estado**: EN PROGRESO (v1.7.51, decisiones 117 a 120)
- **Prerequisito**: SG02 (`fecha_vencimiento_aprobacion`), SG03c (`duracion_proyecto_meses`)
- **Descripción**: Cron diario 08:00 America/Guayaquil (`RenewalAlertService.checkAndNotify(now?)`) que envía alertas de renovación a `60`, `30` y `7` días antes de `fecha_vencimiento_aprobacion` (decisión del sistema, no del PET) para protocolos vigentes con `duracion_proyecto_meses > 12`. Tabla `seguimiento.alertas_renovacion_enviadas` con `UNIQUE (protocolo_id, offset_dias, fecha_vencimiento_aprobacion)` y 3 parámetros en SIS01 (`alerta_renovacion_offset_1_dias=60`, `_2_dias=30`, `_3_dias=7` con `offset_1 > offset_2 > offset_3`). Destinatario: solo investigador principal. Auditoría `RENEWAL_ALERT_EMAIL_FAILED` si falla el envío.
- **Requisito**: RF-16.5, RF-ALR
- **Archivos afectados**:
  - Acción EDITAR: `src/shared/deadlines/deadline-rules.ts` (`ALERTA_RENOVACION_OFFSETS_DIAS = [60, 30, 7]`)
  - Acción CREAR: `src/migrations/2000000000018-CreateAlertasRenovacionEnviadas.ts`
  - Acción EDITAR: `src/modules/sistema/application/services/system-params.service.ts`, `src/modules/sistema/domain/parametros-metadata.ts`, `src/modules/sistema/application/use-cases/update-system-param.use-case.ts`
  - Acción CREAR: `src/modules/follow-up/domain/renewal-alert-rules.ts`, `src/modules/follow-up/domain/renewal-alert-rules.spec.ts`
  - Acción CREAR: `src/modules/follow-up/application/services/renewal-alert.service.ts`, `src/modules/follow-up/application/services/renewal-alert.service.spec.ts`
  - Acción EDITAR: `src/modules/follow-up/follow-up.module.ts`
  - Acción CREAR: `test/follow-up-alertas-renovacion.e2e-spec.ts`
  - Acción EDITAR: `test/system-params-admin.e2e-spec.ts`
- **Tests**: unitarios de reglas puras y servicio (reloj fijo, `duracion_proyecto_meses > 12` vs `<= 12` o `NULL`, sin duplicado el mismo día, fallo de correo auditado sin reintento); E2E `follow-up-alertas-renovacion` y `system-params-admin`.
- **Hecho cuando**: `npx tsc --noEmit` sin errores nuevos; unitarias, E2E y eslint pasan.

---

### TSK-016-SG14: Flujo de renovación — solicitud, evaluación y extensión de vigencia (ampliada v1.7.54)
- **Estado**: PENDIENTE
- **Prerequisito**: SG09 (pronunciamiento del pleno), SG13 (alertas de renovación)
- **Descripción**: Implementar el flujo completo de RF-16 según las decisiones 124 a 131 (spec v1.7.54):
  1. **RF-16.1** El investigador sube el Anexo 25 y registra la solicitud dentro de la ventana de 60 días calendario previos a `fecha_vencimiento_aprobacion` (se abre 60 días antes, se cierra en la fecha de vencimiento; decisión 124 corrige la ventana vieja de 90–60). La solicitud exige que todos los informes de seguimiento debidos estén en estado `APROBADO` o `PRESENTADO`; con un informe en `VENCIDO`, 409.
  2. **RF-16.2** La Secretaría incorpora la solicitud a la Sección III de la convocatoria al pleno como ítem de tipo `SOLICITUD_RENOVACION` (decisión 126).
  3. **RF-16.3** El pleno pronuncia `APROBADO` o `RECHAZADO`. Si `APROBADO`: se escribe nueva fila en `resolucion.resoluciones` con `fecha_vencimiento_aprobacion` extendida 1 año desde la original y se genera la nueva agenda de entregables con `GenerateScheduleUseCase` (regla D5 de v1.7.50: no se repite `INFORME_INICIO`; `INFORME_AVANCE` a la mitad de los meses restantes; `INFORME_FINAL` 60 días tras `fin_proyecto`). Si `RECHAZADO`: no se toca el estado hasta que llegue `fecha_vencimiento_aprobacion`.
  4. **RF-16.4** El cron de vencimiento (extensión de `DeliverableExpirationService`, decisión 129) pasa a `VENCIDO_SIN_RENOVACION` todo protocolo con `fecha_vencimiento_aprobacion < hoy` sin solicitud `APROBADA`; bloquea subida y envía correo al IP. **v1.7.55 (decisión 132)**: solo protocolos cuya resolución vigente tiene `duracion_proyecto_meses > 12`, el mismo criterio de las alertas de renovación de SG13 (`MIN_DURACION_RENOVACION_MESES`); los de 12 meses o menos no pasan a 22 y suben su `INFORME_FINAL` con normalidad.
- **Requisito**: RF-16.1 a RF-16.4 (criterios EARS RF-16.1 y RF-16.4, corregidos en v1.7.54)
- **Archivos afectados**:
  - **Migraciones (todas aditivas y reversibles; `down()` aborta si hay filas en las tablas nuevas)**
    - Acción CREAR: `src/migrations/2000000000020-AddSolicitudRenovacionConvocatoriaItemTipo.ts` — añade el valor `SOLICITUD_RENOVACION` al tipo PostgreSQL `convocatoria_item_tipo` de la migración `2000000000010`. Decisión 126.
    - Acción CREAR: `src/migrations/2000000000021-SeedEstadoVencidoSinRenovacion.ts` — inserta la fila `(22, 'VENCIDO SIN RENOVACION', 'RENOVACION', 'VENCIDO_SIN_RENOVACION')` en `catalogos.estados` con `ON CONFLICT (id) DO UPDATE` y `setval` de la secuencia. Decisión 125.
    - Acción CREAR: `src/migrations/2000000000022-SeedTipoDocumentoAnexo25.ts` — inserta el tipo de documento `ANEXO_25` en `catalogos.tipos_documento`. Decisión 128.
    - Acción CREAR: `src/migrations/2000000000023-CreateSolicitudesRenovacion.ts` — crea `seguimiento.solicitudes_renovacion` con `id bigserial PK`, `protocolo_id FK public.protocolos(id)`, `version_id FK public.versiones_protocolo(id)`, `fecha_vencimiento_aprobacion date NOT NULL` (copia de la resolución al momento de solicitar), `fecha_solicitud timestamptz NOT NULL DEFAULT NOW()`, `estado enum solicitud_renovacion_estado ('SOLICITADA','EN_PLENO','APROBADA','RECHAZADA') NOT NULL DEFAULT 'SOLICITADA'`, `convocatoria_id uuid NULL FK evaluacion.convocatorias(id)`, `convocatoria_protocolo_id uuid NULL FK evaluacion.convocatoria_protocolos(id)`, `observaciones text NULL`, `archivo_anexo25_clave varchar(500) NOT NULL`, `solicitada_por integer NOT NULL FK catalogos.usuarios(id)`, `pronunciada_por integer NULL FK catalogos.usuarios(id)`, `pronunciamiento_motivo text NULL`, `fecha_pronunciamiento timestamptz NULL`, `created_at`, `updated_at`. Índice `UNIQUE (protocolo_id, fecha_vencimiento_aprobacion) WHERE estado IN ('SOLICITADA','EN_PLENO','APROBADA')` para impedir solicitudes duplicadas vivas por ventana. Decisión 127.
    - Acción CREAR: `src/migrations/2000000000024-ExtendCoherenciaItemSolicitudRenovacion.ts` — **v1.7.56 (decisión 133)**: la `2000000000020` amplió `ck_cp_item_tipo` pero no `ck_cp_item_coherencia` (de la `2000000000010`), así que ninguna fila `SOLICITUD_RENOVACION` podía existir. Vuelve a crear `ck_cp_item_coherencia` con una tercera rama: `item_tipo = 'SOLICITUD_RENOVACION'` con `version_id IS NULL`, `informe_entregado_id IS NULL` y `protocolo_id NOT NULL`. `down()` aborta si existen filas de ese tipo (patrón de la `2000000000020`).
  - **Dominio**
    - Acción EDITAR: `src/modules/protocols/domain/enums/protocol-status.enum.ts` — añadir `VENCIDO_SIN_RENOVACION = 22`.
    - Acción EDITAR: `src/shared/enums/agenda-section.enum.ts` — añadir `SOLICITUD_RENOVACION = 'SOLICITUD_RENOVACION'` al enum `ConvocatoriaItemTipo`.
    - Acción CREAR: `src/modules/follow-up/domain/solicitud-renovacion.enums.ts` — `EstadoSolicitudRenovacion` (SOLICITADA/EN_PLENO/APROBADA/RECHAZADA), mensajes de 409 y la regla pura `estaDentroDeVentanaRenovacion(fechaHoy, fechaVencimiento, diasVentana = 60)` (decisión 124).
    - Acción CREAR: `src/modules/follow-up/domain/solicitud-renovacion.enums.spec.ts`.
  - **Infrastructure**
    - Acción CREAR: `src/modules/follow-up/infrastructure/database/entities/solicitud-renovacion.orm-entity.ts`.
  - **DTOs**
    - Acción CREAR: `src/modules/follow-up/application/dtos/request-renewal.dto.ts` — `{ archivoClave: string }` + validadores `@IsString`, `@MaxLength(500)`.
    - Acción CREAR: `src/modules/follow-up/application/dtos/process-renewal-verdict.dto.ts` — `{ pronunciamiento: 'APROBADO' | 'RECHAZADO', motivo?: string }` + validadores (motivo obligatorio con RECHAZADO).
  - **Casos de uso**
    - Acción CREAR: `src/modules/follow-up/application/use-cases/request-renewal.use-case.ts` — `RequestRenewalUseCase`. Flujo: `SELECT … FOR UPDATE` del protocolo + resolución vigente; `estaDentroDeVentanaRenovacion` con `NOW()` de la base; verificación de informes debidos en estado válido (patrón del GET schedule); `INSERT` de la solicitud con `archivo_anexo25_clave` validada por `StorageKeyAccessPolicy`; auditoría `RENEWAL_REQUEST_CREATED`. 409 en cada violación con mensaje en español.
    - Acción CREAR: `src/modules/follow-up/application/use-cases/process-renewal-verdict.use-case.ts` — `ProcessRenewalVerdictUseCase`. Flujo: `SELECT … FOR UPDATE` de la solicitud en estado `EN_PLENO`; valida ventana del pleno (patrón de `record-deliverable-verdict`); si `APROBADO`, en la misma transacción llama a `GenerateScheduleUseCase.execute` con la nueva `fecha_vencimiento_aprobacion` y marca la solicitud `APROBADA`; si `RECHAZADO`, marca `RECHAZADA` con `pronunciamiento_motivo`. Correo al IP tras el commit (patrón SG09). Auditoría `RENEWAL_VERDICT_RECORDED`. Debe permitir a `GenerateScheduleUseCase` crear una segunda agenda para el mismo protocolo (ajuste: parametrizar la guarda `SKIPPED_EXISTING` por ventana `fecha_vencimiento_aprobacion`).
    - Acción EDITAR: `src/modules/follow-up/application/use-cases/generate-schedule.use-case.ts` — levantar `SKIPPED_EXISTING` cuando ya hay agenda **de la misma resolución**; si la resolución es nueva (renovación), se genera agenda igual. Mantener compatibilidad con el camino actual de SG03.
  - **Servicio de vencimiento (RF-16.4)**
    - Acción EDITAR: `src/modules/follow-up/application/services/deliverable-expiration.service.ts` — tras el bloque de hitos, añadir un segundo bloque transaccional: `UPDATE public.protocolos SET estado_id = 22, updated_at = NOW() WHERE estado_id <> 22 AND id IN ( SELECT r.protocolo_id FROM resolucion.resoluciones r WHERE r.fecha_vencimiento_aprobacion < $1::date AND NOT EXISTS ( SELECT 1 FROM seguimiento.solicitudes_renovacion sr WHERE sr.protocolo_id = r.protocolo_id AND sr.estado = 'APROBADA' AND sr.fecha_vencimiento_aprobacion = r.fecha_vencimiento_aprobacion ) ) RETURNING …`. Correo al IP y auditoría `PROTOCOL_EXPIRED_NO_RENEWAL`. Decisión 129. **v1.7.55 (decisión 132)**: el mismo `UPDATE … FROM` filtra `duracion_proyecto_meses > MIN_DURACION_RENOVACION_MESES` (12) sobre la resolución vigente, el mismo criterio que `RenewalAlertService` (SG13); no es un filtro posterior en código.
  - **Bloqueos de subida tras `VENCIDO_SIN_RENOVACION`**
    - Acción EDITAR: `src/modules/protocols/domain/services/can-submit-protocol.ts` — no-op (opera sobre recepción); añadir helper paralelo `canUploadInProtocolStage(protocolStatusId)` que rechaza 22 para subidas de seguimiento/subsanación.
    - Acción EDITAR: `src/modules/follow-up/application/use-cases/submit-deliverable.use-case.ts` y `request-deliverable-upload.use-case.ts` — guard adicional: si el protocolo está en 22, 409 con mensaje en español.
  - **Agenda del pleno (Sección III)**
    - Acción EDITAR: `src/modules/evaluations/infrastructure/repositories/meeting-typeorm.repository.ts` — las consultas de Sección III (hoy `cp.item_tipo = 'INFORME_SEGUIMIENTO'`) incluyen `cp.item_tipo IN ('INFORME_SEGUIMIENTO','SOLICITUD_RENOVACION')`; al agendar una solicitud de renovación, escribe `cp.item_tipo = 'SOLICITUD_RENOVACION'` y vincula `solicitudes_renovacion.convocatoria_id/convocatoria_protocolo_id`. **v1.7.56 (decisión 133)**: en esta tarea solo la lectura: el GET de la convocatoria trae `solicitudRenovacionId` de `seguimiento.solicitudes_renovacion` por `convocatoria_protocolo_id`. La escritura (agendar la solicitud, vincularla y pasarla a `EN_PLENO`) queda para una tarea aparte (RF-16.2, enganche).
    - Acción EDITAR: `src/modules/evaluations/infrastructure/adapters/meeting-pdf-generator.adapter.ts` — la Sección III del PDF lista también los ítems `SOLICITUD_RENOVACION` con rótulo "Solicitud de renovación del aval (Anexo 25)".
    - Acción EDITAR: `src/modules/evaluations/domain/entities/meeting.entity.ts` + `src/modules/evaluations/application/mappers/meeting.mapper.ts` — soportar el tercer tipo de ítem (mapeo sin cambio de forma de respuesta para `PROTOCOLO`/`INFORME_SEGUIMIENTO`). **v1.7.56 (decisión 133)**: campo aditivo `solicitudRenovacionId: number | null` en el modelo plano, null para los otros dos tipos.
  - **Controller**
    - Acción EDITAR: `src/modules/follow-up/infrastructure/controllers/follow-up.controller.ts`:
      - `POST /follow-up/protocols/:id/renewal-request` — `@Roles(INVESTIGADOR)` + `@Permissions(SEGUIMIENTO_RENOVACIONES)`; el use case valida que el solicitante sea el IP. RF-16.1.
      - `PATCH /follow-up/protocols/:id/renewal-request/pronunciamiento` — `@Roles(SECRETARIA)` + `@Permissions(PLENO_RESULTADO_REGISTRAR)` (reutiliza el permiso del pleno). RF-16.3.
      - Opcional: `GET /follow-up/protocols/:id/renewal-request` para el frontend (lectura de la solicitud vigente; patrón del schedule).
  - **Módulo**
    - Acción EDITAR: `src/modules/follow-up/follow-up.module.ts` — registrar los dos use cases y la entidad ORM si usa `TypeOrmModule.forFeature`.
  - **Pruebas**
    - Acción CREAR: `src/modules/follow-up/application/use-cases/request-renewal.use-case.spec.ts`.
    - Acción CREAR: `src/modules/follow-up/application/use-cases/process-renewal-verdict.use-case.spec.ts`.
    - Acción CREAR: `test/follow-up-renewal.e2e-spec.ts` — todos los E2E listados abajo.
- **Reutiliza sin cambios**: `GenerateScheduleUseCase` (requiere el ajuste del `SKIPPED_EXISTING`), `StorageKeyAccessPolicy`, `AuditService`, `SystemParamsService`, `IEmailServicePort`, `BusinessDayCalculator` (no aplica a esta tarea: ventana en días calendario), `canSubmitProtocol`, `RECEPCION_CERRADA`, patrón de correos de SG09 y SG11, `Permission.SEGUIMIENTO_RENOVACIONES` y `Permission.PLENO_RESULTADO_REGISTRAR`.
- **Tests**
  - Unitarios (rotación de reloj con `jest.useFakeTimers`):
    - `estaDentroDeVentanaRenovacion`: día −61 → false; día −60 (inicio) → true; día −1 → true; día 0 (vencimiento) → true; día +1 → false.
    - `RequestRenewalUseCase`: informes al día dentro de ventana → inserta `SOLICITADA`; informe `VENCIDO` → 409 sin inserción; fuera de ventana (61 días antes y 1 día después del vencimiento) → 409; solicitud duplicada viva para la misma `fecha_vencimiento_aprobacion` → 409 por el UNIQUE parcial; no-IP → 403.
    - `ProcessRenewalVerdictUseCase`: APROBADO → nueva fila en `resoluciones` con `fecha_vencimiento_aprobacion` +1 año y nueva agenda; RECHAZADO + motivo → `RECHAZADA`; RECHAZADO sin motivo → 400; pronunciamiento repetido → 409; ventana del pleno inválida → 409.
    - Extensión de `DeliverableExpirationService`: protocolo con `fecha_vencimiento_aprobacion` del día anterior sin solicitud APROBADA → estado 22; protocolo con solicitud APROBADA cubre la ventana → no toca; idempotente (segunda corrida no re-notifica); v1.7.55: protocolo con `duracion_proyecto_meses` en 12, menor o NULL vencido sin renovación → no pasa a 22 ni se audita.
  - E2E (dos corridas seguidas, limpiando datos de prueba):
    - solicitud con informes al día y día −30 (dentro de ventana) → 201 con `estado = 'SOLICITADA'`;
    - solicitud con informe `VENCIDO` → 409 sin inserción;
    - solicitud a día −61 → 409 (fuera de ventana, antes);
    - solicitud a día +1 → 409 (fuera de ventana, después);
    - renovación `APROBADA` extiende la vigencia 1 año, crea nueva agenda con regla D5 (sin `INFORME_INICIO`) y envía correo al IP;
    - renovación `RECHAZADA` registra motivo y correo al IP, sin cambio de estado;
    - vencimiento llega sin renovación aprobada → cron pasa el protocolo a 22, bloquea `submit-deliverable` con 409 y audita `PROTOCOL_EXPIRED_NO_RENEWAL`;
    - v1.7.55: protocolo de 12 meses o menos vencido sin renovación → el cron no lo pasa a 22, no audita y su `INFORME_FINAL` se sube con normalidad;
    - la Sección III del PDF de la convocatoria lista la solicitud con su rótulo;
    - `GET /evaluations/meetings/:id` devuelve el ítem con `itemTipo = 'SOLICITUD_RENOVACION'`;
    - sin token → 401; rol no autorizado → 403.
- **Hecho cuando**: `npx tsc --noEmit` sin errores nuevos; unitarias, E2E `follow-up-renewal` (dos corridas) y los E2E ya existentes afectados (`follow-up-schedule`, `follow-up-alertas-hitos`, `follow-up-pronunciamiento-informe`, `meetings-*`, `cartas-firmadas`) pasan sin regresión; mutaciones de la ventana (−1 día del inicio y +1 día del fin), del cron de vencimiento (saltarse el filtro de solicitudes APROBADAS) y del guard de subida detectadas; `npx eslint` sin errores en los archivos tocados; residuos de prueba en `ceish_test_db` = 0; migraciones `up → down → up` en `ceish_test_db`.
- **No alcanza esta tarea (dejar para una tarea aparte)**: (a) reactivación de un protocolo `VENCIDO_SIN_RENOVACION` (el spec lo prohíbe: hay que registrar uno nuevo); (b) pantalla del frontend (TSK-016-SG14-F); (c) **v1.7.56 (decisión 133)**: el enganche de RF-16.2 que agenda la solicitud en la convocatoria (ítem `SOLICITUD_RENOVACION` en `convocatoria_protocolos`, `convocatoria_id`/`convocatoria_protocolo_id` en la solicitud, paso a `EN_PLENO`); las E2E de la Sección III insertan la fila por SQL mientras tanto. → Lo cubre **TSK-016-SG14b** (v1.7.57).

---

### TSK-016-SG14b: Agendar la solicitud de renovación en el pleno, veredicto APLAZADO y prórroga de vencimiento (v1.7.57)
- **Estado**: HECHA (código `c90799b`; falta aplicar 025 a 027 en `ceish_db`, y confirmar `fecha_plazo_normativo` y la E2E 28/28 fuera de la franja 00–05 UTC; ver resultados)
- **Prerequisito**: TSK-016-SG14 (v1.7.56)
- **Descripción**: decisiones 134 a 140 (spec v1.7.57).
  - **Parte A — RF-16.2 enganche (134 a 137)**: `renewalRequestIds?: number[]` en `POST /evaluations/meetings`; solicitudes `SOLICITADA` o `APLAZADA`; validación y escritura dentro de la transacción de `saveMeetingWithAtomicNumber` con `SELECT … FOR UPDATE` (404 `SOLICITUD_RENOVACION_NO_ENCONTRADA`, 409 `SOLICITUD_RENOVACION_NO_AGENDABLE`, 409 `SOLICITUD_RENOVACION_INFORMES_VENCIDOS`, 409 `SESION_POSTERIOR_AL_VENCIMIENTO`); 400 `SOLICITUDES_DUPLICADAS` en el caso de uso; ítem `SOLICITUD_RENOVACION` con `solicitud_renovacion_id`; solicitud a `EN_PLENO` con `convocatoria_id` y `convocatoria_protocolo_id`; `GET /evaluations/meetings/pending-renewal-requests`.
  - **Parte B — RF-16.3/RF-16.4 aplazamiento (138 a 140)**: veredicto `APLAZADO` (motivo obligatorio) → estado `APLAZADA`; `POST /follow-up/protocols/:id/renewal-request/prorroga` con `seguimiento.prorrogas_renovacion` y el parámetro `plazo_prorroga_renovacion_dias` (15); el cron `expireProtocolsWithoutRenewal` excluye protocolos con prórroga vigente de una solicitud `APLAZADA` o `EN_PLENO`.
- **Requisito**: RF-16.2, RF-16.3, RF-16.4 (criterios EARS RF-16.2 y RF-16.4 de v1.7.57)
- **Archivos afectados**:
  - Acción CREAR: `src/migrations/2000000000025-AddEstadoAplazadaSolicitudRenovacion.ts` — `chk_sr_estado` e índice `uq_solicitudes_renovacion_ventana_viva` con `APLAZADA`; `down()` aborta si hay filas `APLAZADA`.
  - Acción CREAR: `src/migrations/2000000000026-CreateProrrogasRenovacion.ts` — tabla `seguimiento.prorrogas_renovacion` y parámetro `plazo_prorroga_renovacion_dias = 15`; `down()` aborta si hay filas.
  - Acción CREAR: `src/migrations/2000000000027-AddSolicitudRenovacionIdConvocatoriaProtocolos.ts` — columna `solicitud_renovacion_id`, FK, CHECK, UNIQUE y relleno; `down()` aborta si hay filas con la columna llena.
  - Acción EDITAR: `src/modules/follow-up/domain/solicitud-renovacion.enums.ts` — `APLAZADA`, estados agendables, mensajes.
  - Acción EDITAR: `src/modules/follow-up/application/dtos/process-renewal-verdict.dto.ts` — `APLAZADO`, motivo obligatorio.
  - Acción EDITAR: `src/modules/follow-up/application/dtos/grant-deliverable-extension.dto.ts` — solo la descripción Swagger (se reutiliza el DTO para la prórroga de renovación).
  - Acción EDITAR: `src/modules/follow-up/application/use-cases/process-renewal-verdict.use-case.ts` (+ spec).
  - Acción CREAR: `src/modules/follow-up/application/use-cases/grant-renewal-extension.use-case.ts` (+ `.spec.ts`).
  - Acción EDITAR: `src/modules/follow-up/application/services/deliverable-expiration.service.ts` (+ spec: X-09 a X-12 sin tocar X-01 a X-08).
  - Acción EDITAR: `src/modules/follow-up/infrastructure/controllers/follow-up.controller.ts`, `src/modules/follow-up/follow-up.module.ts`.
  - Acción EDITAR: `src/modules/sistema/application/services/system-params.service.ts`, `src/modules/sistema/domain/parametros-metadata.ts`.
  - Acción EDITAR: `src/modules/evaluations/application/dtos/create-meeting.dto.ts`, `src/modules/evaluations/domain/ports/meeting-repository.port.ts`, `src/modules/evaluations/domain/entities/meeting.entity.ts`, `src/modules/evaluations/application/services/create-meeting.use-case.ts` (+ spec), `src/modules/evaluations/infrastructure/repositories/meeting-typeorm.repository.ts` (+ spec), `src/modules/evaluations/infrastructure/database/entities/convocatoria-protocolo.orm-entity.ts`, `src/modules/evaluations/application/dtos/response/pending-protocol.dto.ts`, `src/modules/evaluations/application/mappers/meeting.mapper.ts`, `src/modules/evaluations/infrastructure/controllers/meetings.controller.ts`.
  - Acción EDITAR (mocks del puerto): `test/meetings.e2e-spec.ts`, `test/meetings-concurrency.e2e-spec.ts`, `test/meetings-pdf.e2e-spec.ts`, `src/modules/evaluations/infrastructure/controllers/meetings.controller.spec.ts`.
  - Acción EDITAR: `test/follow-up-renewal.e2e-spec.ts` (ciclo completo y cron con prórroga), `test/system-params-admin.e2e-spec.ts` (13 → 15 parámetros; ver nota de resultados).
- **Tests**: unitarias de los casos de uso nuevos y editados; X-09 a X-12 del cron (prórroga vigente protege, vencida no, solicitud `APLAZADA` sin prórroga no protege, prórroga de solicitud `RECHAZADA` no protege, prórroga con la solicitud re-agendada en `EN_PLENO` protege); E2E: agendar → aplazar → prórroga → re-agendar → aprobar o rechazar; 409 de sesión posterior al vencimiento; cron respetando y no respetando la prórroga; regresión de la E2E de RF-16.4 dos veces.
- **Hecho cuando**: `npx tsc --noEmit` sin errores nuevos; unitarias y E2E `follow-up-renewal` (dos corridas), `system-params-admin`, `meetings-*` pasan; X-01 a X-08 sin cambios en sus asertos; mutaciones detectadas; eslint sin errores nuevos en los archivos tocados; migraciones `up → down → up` en `ceish_test_db`; residuos de prueba = 0.
- **Resultados (23/12/2026, commit `c90799b`)**:
  - `npx tsc --noEmit`: solo los 2 errores previos de `test/reception-checklist-version.e2e-spec.ts(328)` (TS18048), iguales a la línea base.
  - Unitarias: 109 suites, 1881 pruebas pasan (línea base 108 / 1846).
  - E2E `follow-up-renewal`, dos corridas: 27 de 28 pasan en cada una. Falla `fuera de ventana (vencimiento el día anterior) → 409 sin inserción` (RF-16.1, SG14), que falla igual en `dev` (`df687be`, corrida en un worktree aparte a las 01:41 UTC): el escenario usa `CURRENT_DATE` de la base (UTC) y la regla usa la fecha de Guayaquil, así que entre las 00:00 y las 05:00 UTC «ayer» en UTC es «hoy» en Guayaquil. No es de esta tarea; confirmar 28/28 fuera de esa franja.
  - Las 7 pruebas nuevas de la E2E pasan: ciclo agendar → APLAZADO → dos prórrogas → re-agendar → APROBADO; variante con RECHAZADO; errores al agendar con rollback; guardas de la prórroga; cron con prórroga vigente (APLAZADA y EN_PLENO) y con prórroga vencida o de solicitud RECHAZADA. Las 5 pruebas previas de RF-16.4 pasan en las dos corridas.
  - E2E `system-params-admin`: 28/28, dos corridas. `meetings.e2e` 16/16, `meetings-concurrency` 3/3, `meetings-pdf` 3/3, `meetings-con-informes` 23/23.
  - Migraciones 025 a 027 en `ceish_test_db`: `up → down ×3 → up` sin errores. **Pendientes en `ceish_db`** (las aplica la usuaria con `MIGRATION_CONFIRM_DB`); el ORM ya mapea `solicitud_renovacion_id`, así que las consultas de convocatorias fallan hasta aplicar la 027.
  - Residuos en `ceish_test_db`: protocolos, usuarios, convocatorias de 2097, secuencia de 2097, prórrogas e ítems con `solicitud_renovacion_id` = 0; convocatorias huérfanas = 57 (las históricas; 0 creadas en las últimas 3 horas).
  - eslint en los 33 archivos tocados: 0 errores; 1 aviso `no-unsafe-argument` en `meetings.controller.spec.ts`, idéntico en `dev`.
- **Mutaciones** (revertidas editando; cada archivo quedó idéntico byte a byte y `git diff --stat` igual antes y después):

  | Mutación | Qué se rompió | Pruebas que fallan | Resultado |
  |---|---|---|---|
  | M1 | cron sin el `NOT EXISTS` de prórrogas (código anterior) | SG14b-X-09 | 1 failed, 15 passed |
  | M1-E2E | M1 fiel (sin el bloque y sin `$5`) contra `ceish_test_db` | «prórroga vigente de la solicitud APLAZADA…», «…re-agendada (EN_PLENO) también protege» | 2 failed, 1 passed (la de prórroga vencida → 22 sigue pasando, como debe) |
  | M2 | cron sin `pr.fecha_fin >= hoy` | SG14b-X-09, SG14b-X-10 | 2 failed, 14 passed |
  | M3 | cron sin el filtro de estado de la solicitud | SG14b-X-11 | 1 failed, 15 passed |
  | M4 | cron sin la condición de misma ventana | SG14b-X-12 | 1 failed, 15 passed |
  | M5 | `EN_PLENO` fuera de los estados protegidos | SG14b-X-09, SG14b-X-11 | 2 failed, 14 passed |
  | M6 | `EN_PLENO` agendable | SG14b-R-03 (EN_PLENO), lista de pendientes | 2 failed, 41 passed |
  | M7 | agendar sin validar la fecha de la sesión | SG14b-R-06 | 1 failed, 42 passed |
  | M8 | agendar sin validar informes vencidos | SG14b-R-05 | 1 failed, 42 passed |
  | M9 | ítem sin `solicitud_renovacion_id` | SG14b-R-01 | 1 failed, 42 passed |
  | M10 | prórroga sin exigir `APLAZADA` | SG14b-P-04 ×3 | 3 failed, 5 passed |
  | M11 | prórroga contada desde hoy | SG14b-P-01, SG14b-P-02 | 2 failed, 6 passed |
  | M12 | prórroga sobre fecha efectiva vencida | SG14b-P-06 | 1 failed, 7 passed |
  | M13 | pronunciamiento: búsqueda sin `APLAZADA` (lista anterior) | SG14b-V-15 | 1 failed, 14 passed |
- **Notas**:
  - `system-params-admin` esperaba 13 claves, pero `ceish_test_db` ya tenía 14 antes de esta tarea: SG11 (`908765f`, migración 019, `plazo_prorroga_hito_dias`) agregó una sin actualizar la prueba. Con `plazo_prorroga_renovacion_dias` son 15; solo se cambiaron los dos `toHaveLength`. Los títulos de esas pruebas siguen diciendo «13 claves».
  - `convocatoria_protocolos.fecha_plazo_normativo` es NOT NULL: el ítem `SOLICITUD_RENOVACION` guarda la fecha de entrega de la sesión, igual que `INFORME_SEGUIMIENTO`. El spec no lo fija; **por confirmar**. La E2E lo detectó (500 con `null`).
  - La E2E del ciclo sustituye `MeetingPdfGeneratorAdapter.generateAgendaPdf` por un doble mientras dura su `describe`, para no escribir en `uploads/` ni competir con la limpieza.
  - La limpieza borra las convocatorias antes que las solicitudes (FK `RESTRICT` de la 027).

---

### TSK-016-SG14c: Solicitud de renovación del investigador — duración mayor a 12 meses, correo por informes vencidos y consulta del estado (v1.7.58)
- **Estado**: HECHA (código `426f714`; propuestas de las decisiones 146 y 147 confirmadas por la usuaria; ver resultados)
- **Prerequisito**: TSK-016-SG14b (v1.7.57)
- **Descripción**: decisiones 141 a 147 (spec v1.7.58).
  1. **Duración (145)**: `RequestRenewalUseCase` lee `r.duracion_proyecto_meses` en el mismo `SELECT … FOR UPDATE OF p` y responde `409` (mensaje nuevo en `solicitud-renovacion.enums.ts`) si es NULL o `<= MIN_DURACION_RENOVACION_MESES` (importada de `renewal-alert-rules.ts`, sin duplicar el 12). Orden: después de «sin resolución vigente», antes de la ventana. Sin INSERT ni correo.
  2. **Correo por informes vencidos (141)**: `assertInformesAlDia` devuelve la lista de hitos `INFORME_INICIO`/`INFORME_AVANCE` en `VENCIDO` (tipo, número de secuencia, fecha de vencimiento) en lugar de `LIMIT 1`; el `409` y su mensaje no cambian. Después del rollback, `IEmailServicePort.sendHtml` al `email_institucional` del investigador principal con esa lista (mensaje en español). Un fallo del correo se registra en el log y no cambia el `409`. Ningún otro rechazo envía correo.
  3. **Consulta del estado (147)**: `GET /follow-up/protocols/:id/renewal-request` → `{ solicitud: … | null }` con los campos de la decisión 147; solicitud viva (`SOLICITADA`, `EN_PLENO`, `APLAZADA`) o, si no hay, la última por `fecha_solicitud DESC, id DESC`. Acceso con `canReadSchedule` (investigador principal o `RESOLUCION_HISTORIAL`, si se confirma) y `404 «Protocolo no encontrado.»` para el resto.
  4. **Documentos (146, si se confirma)**: campo aditivo `rutaArchivo` en `ScheduleInformeDto` (`informes_entregados.ruta_archivo`). Sin GET agregador y sin columnas nuevas.
  - **Fuera de alcance**: enmiendas no notificadas (142, Fase 2), revisores de la renovación (143, `TSK-016-SG14d`), estado «suspendido» (144, Fase 2). Sin migraciones.
- **Requisito**: RF-16.1 (criterio EARS de v1.7.58).
- **Archivos afectados** (antes de crear, buscar equivalentes: una constante de estados vivos de la solicitud, el cálculo de la fecha efectiva de vencimiento de SG14b y la plantilla de correo de la renovación; si existen, se reutilizan):
  - Acción EDITAR: `src/modules/follow-up/domain/solicitud-renovacion.enums.ts` — mensaje de duración no aplicable.
  - Acción EDITAR: `src/modules/follow-up/application/use-cases/request-renewal.use-case.ts` (+ `.spec.ts`) — duración y correo.
  - Acción CREAR: `src/modules/follow-up/application/use-cases/get-renewal-request.use-case.ts` (+ `.spec.ts`) — consulta del estado.
  - Acción EDITAR: `src/modules/follow-up/infrastructure/controllers/follow-up.controller.ts`, `src/modules/follow-up/follow-up.module.ts`.
  - Acción EDITAR (si se confirma 146): `src/modules/follow-up/application/use-cases/get-schedule.use-case.ts` (+ `.spec.ts`), `test/follow-up-schedule.e2e-spec.ts`.
  - Acción EDITAR: `test/follow-up-renewal.e2e-spec.ts`.
- **Tests mínimos**:
  - Unitarias de `RequestRenewalUseCase`: SG14c-D-01 duración NULL → 409 sin INSERT ni correo; SG14c-D-02 duración 12 → 409; SG14c-D-03 duración 13 → 201; SG14c-C-01 dos informes vencidos → 409 con el mismo mensaje, `sendHtml` una vez al correo del IP con los dos hitos y sin INSERT; SG14c-C-02 `sendHtml` rechaza → el mismo 409; SG14c-C-03 fuera de ventana, duración no aplicable y duplicada → 409 sin correo.
  - Unitarias de `GetRenewalRequestUseCase`: SG14c-G-01 hay solicitud viva → la devuelve; SG14c-G-02 sin viva → la última; SG14c-G-03 sin solicitudes → `{ solicitud: null }`; SG14c-G-04 con dos prórrogas → `fechaVencimientoEfectiva` = `fecha_fin` de la última y `prorrogas` ordenadas; SG14c-G-05 lector ajeno sin `RESOLUCION_HISTORIAL` → 404; SG14c-G-06 lector con `RESOLUCION_HISTORIAL` → 200 (si se confirma); SG14c-G-07 protocolo inexistente → 404.
  - (Si se confirma 146) unitaria y E2E de la agenda: `hitos[].informe.rutaArchivo` igual a `informes_entregados.ruta_archivo`.
  - E2E reales en `ceish_test_db` (`follow-up-renewal`): duración 12 → 409 sin fila; informe vencido → 409 sin fila y el doble del puerto de correo recibe un envío con el hito; GET a lo largo del ciclo `null` → `SOLICITADA` → `EN_PLENO` → `APLAZADA` → `APROBADA`; GET de un investigador ajeno → 404. Las pruebas que ya existen en la E2E deben usar protocolos con `duracion_proyecto_meses > 12` (revisar sus datos antes de tocar la regla).
- **Mutaciones esperadas** (reproducen el código anterior o quitan la regla):
  | Mutación | Qué se rompe | Prueba que debe fallar |
  |---|---|---|
  | M1 | sin la validación de duración (código anterior) | SG14c-D-01, SG14c-D-02, E2E duración 12 |
  | M2 | `< MIN_DURACION_RENOVACION_MESES` en lugar de `<=` | SG14c-D-02 |
  | M3 | NULL tratado como aplicable | SG14c-D-01 |
  | M4 | sin el envío del correo (código anterior) | SG14c-C-01, E2E informe vencido |
  | M5 | el error del correo se propaga | SG14c-C-02 |
  | M6 | correo también en los demás 409 | SG14c-C-03 |
  | M7 | GET sin preferir la viva (solo la más reciente) | SG14c-G-01 si el doble lo distingue; si no, «no detectable: con el índice de ventana viva, la viva es siempre la más reciente» |
  | M8 | fecha efectiva sin prórrogas | SG14c-G-04 |
  | M9 | GET sin la regla de acceso | SG14c-G-05, E2E investigador ajeno |
  | M10 | (si se confirma 146) agenda sin `rutaArchivo` | unitaria y E2E de la agenda |
- **Hecho cuando**: `npx tsc --noEmit` sin errores nuevos; unitarias y E2E `follow-up-renewal` (dos corridas) y, si se confirma 146, `follow-up-schedule` pasan; mutaciones detectadas o marcadas «no detectable» con razón; eslint sin errores nuevos en los archivos tocados; residuos en `ceish_test_db` = 0.
- **Resultados (25/12/2026, commit `426f714`, rama `feat/tsk-016-sg14c-solicitud-renovacion`)**: la usuaria confirmó las propuestas de las decisiones 146 (`rutaArchivo`) y 147 (acceso con `RESOLUCION_HISTORIAL`) antes del Paso 2.
  - `npx tsc --noEmit`: solo los 2 errores previos de `test/reception-checklist-version.e2e-spec.ts(328)` (TS18048), iguales a la línea base.
  - Unitarias (dos pasadas): 110 suites, 1897 pruebas pasan (línea base 109 / 1881). Las 16 nuevas son 9 de `request-renewal.use-case.spec.ts` (SG14c-D-01 a D-04, C-01, C-02 y C-03 en 3 variantes) y 7 de la suite nueva `get-renewal-request.use-case.spec.ts` (SG14c-G-01 a G-07). En `get-schedule.use-case.spec.ts` no hay casos nuevos: la prueba SG07 que ya existía ahora también comprueba `rutaArchivo`.
  - E2E `follow-up-renewal`, dos pasadas (01:35 y 01:39 UTC): 29 de 30 pasan en cada una. Falla `fuera de ventana (vencimiento el día anterior) → 409 sin inserción`, que en `dev` (`c565371`, worktree aparte, 01:18 UTC) falla igual (27 de 28): es la prueba de la franja 00–05 UTC ya anotada en SG14b. Pruebas nuevas o ampliadas: «duración de 12 meses → 409…», «GET renewal-request → null…», el correo en «informe VENCIDO → 409…» y el GET en cada estado del «ciclo completo» de SG14b.
  - E2E `follow-up-schedule`: 15 de 15, dos pasadas.
  - eslint en los 11 archivos tocados: 0 errores y 0 avisos. Prettier solo sobre esos archivos.
  - Residuos en `ceish_test_db`: el `afterAll` de la suite comprueba que no queden protocolos, usuarios, solicitudes, convocatorias ni prórrogas huérfanas de prueba (pasa). **NO EJECUTADO**: la consulta de convocatorias huérfanas y la suite E2E completa.
- **Mutaciones** (revertidas editando; md5 de los archivos igual al original después de cada una y `git diff --stat` final igual al de la base):

  | Mutación | Qué se rompió | Pruebas que fallan | Resultado |
  |---|---|---|---|
  | M1 | sin la validación de duración (código anterior) | SG14c-D-01, D-02, C-03 (duración no aplicable); E2E «duración de 12 meses…» | unit 3 failed, 14 passed; E2E 2 failed, 28 passed (una es la falla de la franja UTC) |
  | M2 | `<` en lugar de `<=` | SG14c-D-02 | 1 failed, 16 passed |
  | M3 | NULL tratado como aplicable | SG14c-D-01 | 1 failed, 16 passed |
  | M4 | sin el envío del correo (código anterior) | SG14c-C-01, C-02; E2E «informe VENCIDO…» | unit 2 failed, 15 passed; E2E 2 failed, 28 passed (una es la falla de la franja UTC) |
  | M5 | el error del correo se propaga | SG14c-C-02 | 1 failed, 16 passed |
  | M6 | correo en todos los 409 | SG14c-D-01, D-02, C-03 ×3 | 5 failed, 12 passed |
  | M7 | GET sin preferir la solicitud en trámite | SG14c-G-01 (solo revisa el texto del SQL) | unit 1 failed, 6 passed; E2E no detectable: con el índice de ventana viva, la solicitud en trámite es siempre la más reciente (1 failed, 29 passed, solo la falla de la franja UTC) |
  | M8 | fecha efectiva sin prórrogas | SG14c-G-04; E2E «ciclo completo…» | unit 1 failed, 6 passed; E2E 2 failed, 28 passed (una es la falla de la franja UTC) |
  | M9 | GET sin la regla de acceso | SG14c-G-05; E2E «GET renewal-request…» | unit 1 failed, 6 passed; E2E 2 failed, 28 passed (una es la falla de la franja UTC) |
  | M10 | la agenda no lee `ruta_archivo` | E2E «SG07: informe = último…» (la unitaria no lo detecta: el doble ya entrega la columna) | E2E 1 failed, 14 passed |
  | M11 | quitar `r.duracion_proyecto_meses` del SELECT | se espera SG14c-D-04 y la E2E de duración | **NO EJECUTADA** |
- **Notas**:
  - **SG14c-D-04** (agregada; la tarea pedía D-01 a D-03) comprueba que el `SELECT … FOR UPDATE OF p` lee `r.duracion_proyecto_meses` de la resolución vigente. Sin esa columna, la regla se apaga sin error: `undefined !== null` y `Number(undefined) <= 12` da `false`. D-01 a D-03 no lo detectan porque su doble ya entrega el campo. Su mutación (M11) no se ejecutó. No cubre el orden respecto a «sin resolución vigente»; ninguna prueba nueva cubre ese orden.
  - `crearProtocoloYVersion` de la E2E dejaba `duracion_proyecto_meses` en NULL en todas las resoluciones de prueba. Ahora usa 24 por defecto (parámetro opcional). Las pruebas del cron que fijan 12 o NULL a propósito (incluida la de la línea 879 original) no cambiaron.
  - La constante `ESTADOS_SOLICITUD_VIVA` (SOLICITADA, EN_PLENO, APLAZADA) no es la lista del índice `uq_solicitudes_renovacion_ventana_viva`, que además incluye `APROBADA`.
  - Archivos nuevos: `get-renewal-request.use-case.ts` y su `.spec.ts` (decisión 147). Exportados nuevos: `MENSAJE_RENOVACION_DURACION_NO_APLICA`, `ESTADOS_SOLICITUD_VIVA`, `GetRenewalRequestUseCase`, `RenewalRequestStatusDto` y `RenewalRequestStatusResponse`; no había equivalentes (las listas existentes son `ESTADOS_SOLICITUD_AGENDABLES` y `ESTADOS_SOLICITUD_PROTEGIDOS_POR_PRORROGA`, con otro uso). Reutilizados: `SQL_FECHA_VENCIMIENTO_EFECTIVA`, `canReadSchedule`, `ScheduleProrrogaDto`, `etiquetaInformeSeguimiento`, `escapeHtml`, `toDayMonthYear` y `MIN_DURACION_RENOVACION_MESES`.

### TSK-016-SG14d: Revisores de la solicitud de renovación (pendiente, sin diseño)
- **Estado**: PENDIENTE — no diseñada (spec v1.7.58, decisión 143).
- **Alcance a definir**: asignar a la solicitud de renovación los mismos evaluadores de la versión vigente (PET 4.7). Hasta entonces rige la decisión 134: sin revisores, directo al pleno. Se diseña después de TSK-016-SG14c.

---

### TSK-SIS01: Consulta y edición de los parámetros del sistema por la Secretaría
- **Estado**: HECHO (spec v1.7.49, decisiones 101 a 110)
- **Origen**: reunión del 17/12/2026 con la Presidenta del CEISH y el tutor: el tutor pidió que todo valor normativo sea parametrizable por la Secretaría (spec v1.7.48, decisión 100).
- **Descripción**: `GET /api/sistema/parametros` y `PUT /api/sistema/parametros/:clave` con guards `JwtAuthGuard`, `RolesGuard`, `PermissionsGuard`, `@Roles(SECRETARIA)` y `@Permissions(CONFIG_PARAMETROS)`. Metadata por clave (unidad, min, max, alcance). Validación del PUT con class-validator y regla entre claves (offset_1 > offset_2). Transacción con `SELECT … FOR UPDATE`, refresh del caché, auditoría con AuditService. GET lee de la base, no del caché. Sin migración (columnas `actualizado_por` y `fecha_actualizacion` ya existen).
- **Archivos afectados**:
  - Acción EDITAR: `src/modules/sistema/sistema.module.ts` (registrar controlador y use case)
  - Acción EDITAR: `src/modules/sistema/infrastructure/database/system-param.entity.orm.ts` (mapear `actualizado_por`, `fecha_actualizacion`)
  - Acción CREAR: `src/modules/sistema/domain/parametros-metadata.ts` (diccionario de metadata)
  - Acción CREAR: `src/modules/sistema/application/dtos/update-system-param.dto.ts` (DTO del PUT)
  - Acción CREAR: `src/modules/sistema/application/use-cases/update-system-param.use-case.ts` (caso de uso del PUT)
  - Acción CREAR: `src/modules/sistema/application/use-cases/get-system-params.use-case.ts` (caso de uso del GET)
  - Acción CREAR: `src/modules/sistema/infrastructure/controllers/sistema.controller.ts` (controlador)
  - Acción CREAR: `src/modules/sistema/application/use-cases/update-system-param.use-case.spec.ts` (unitarias del use case)
  - Acción CREAR: `src/modules/sistema/infrastructure/controllers/sistema.controller.spec.ts` (unitarias del controlador)
  - Acción CREAR: `test/system-params-admin.e2e-spec.ts` (E2E)
- **Reutiliza sin cambios**: `SystemParamsService`, `AuditService`, `Permission.CONFIG_PARAMETROS`, `RoleCode.SECRETARIA`, `JwtAuthGuard`, `RolesGuard`, `PermissionsGuard`.
- **Tests**: unitarias del use case y controlador (validación de cada clave en los límites, texto, decimal, 0, negativo, null, fuera de rango, regla offset_1 > offset_2, valor igual sin escritura, clave desconocida, refresh tras escritura, respuesta con valorAnterior, metadata sincronizada con SYSTEM_PARAM_FALLBACKS). E2E con AppModule sobre ceish_test_db (SECRETARIA lee y edita; PRESIDENTE/EVALUADOR/INVESTIGADOR → 403; sin token → 401; PUT válido reflejado en GET con actualizado_por y fecha; evento de auditoría; casos inválidos → 400; restauración de valores originales).
- **Hecho cuando**: `npx tsc --noEmit` sin errores nuevos; unitarias y E2E pasan dos veces; mutaciones detectadas; parámetros restaurados a su valor original.
- **Resultados (medidos)**:
  - `npx tsc --noEmit`: 0 errores nuevos (2 preexistentes en reception-checklist-version)
  - Unitarias: 99 suites, 1716 tests (antes 97/1642), 2 suites nuevas (+74 tests)
  - E2E system-params-admin: 27/27, dos corridas, 0 residuos
  - E2E follow-up-alertas-hitos: 11/11, dos corridas
  - E2E follow-up-pronunciamiento-informe: 34/34, dos corridas
  - ESLint: 0 errores en los 10 archivos tocados
  - Convocatorias huerfanas: 57 (preexistente, igual que antes)
  - Mutaciones:

| Mutacion | Que se rompio | Prueba que falla | Linea Tests |
|---|---|---|---|
| Sin validar el rango | el PUT acepta valores fuera del limite | 36 tests de rango (spec) | Tests: 36 failed, 35 passed |
| Sin refresh() tras escribir | el cache conserva el valor anterior | valor distinto escribe audita y refresca (spec) | Tests: 1 failed, 70 passed |
| Sin la regla offset_1 > offset_2 | el PUT acepta offset_1 <= offset_2 | 4 tests de regla offset (spec) | Tests: 4 failed, 67 passed |
| Escribir aunque el valor sea igual | se escribe y audita sin cambio real | valor igual al actual no escribe ni audita (spec) | Tests: 1 failed, 70 passed |
| Sin los guards de rol o permiso | PRESIDENTE/EVALUADOR/INVESTIGADOR acceden | 6 tests de autorizacion (E2E) | Tests: 6 failed, 21 skipped |
| No guardar actualizado_por | el GET no muestra quien edito | PUT valido se refleja en GET (E2E) | Tests: 1 failed, 26 skipped |
| GET leyendo el cache en vez de la base | el GET no refleja el PUT | PUT valido se refleja en GET (E2E) | Tests: 1 failed, 26 skipped |

- **Pendientes registrados**: (a) TSK-SIS01-F (pantalla del frontend); (b) migrar `PLAZO_NORMATIVO_EXPEDITA_DIAS`, `PLAZO_NORMATIVO_PLENO_DIAS`, `PLAZO_INFORME_INICIO_DIAS`, `PLAZO_INFORME_FINAL_DIAS` a parámetros; (c) SG03c (periodicidad del seguimiento por duración del proyecto)

### TSK-016-SG03c: Periodicidad del seguimiento según la duración del proyecto en meses
- **Estado**: HECHA (rama `feat/SG03c-duracion-proyecto`)
- **Prerequisito**: TSK-016-SG03, TSK-SIS01
- **Descripción**: Reemplazar la restricción cerrada de `[90, 180, 365]` días por el cálculo de agenda basado en `duracion_proyecto_meses` (3–120 meses) en la carta `APROBADO_DEFINITIVO`, manteniendo `followUpPeriodDays` (1–365 días) como frecuencia manual opcional del comité.
- **Archivos afectados**:
  - `src/migrations/2000000000017-AddDuracionProyectoMesesResoluciones.ts` (CREAR)
  - `src/modules/resolutions/infrastructure/database/resolution.entity.orm.ts` (MODIFICAR)
  - `src/modules/resolutions/application/dtos/cartas-firmadas.dto.ts` (MODIFICAR)
  - `src/modules/resolutions/application/services/cartas-firmadas.service.ts` (MODIFICAR)
  - `src/modules/follow-up/domain/compute-follow-up-schedule.ts` (MODIFICAR)
  - `src/modules/follow-up/application/use-cases/generate-schedule.use-case.ts` (MODIFICAR)
  - `src/modules/follow-up/application/use-cases/get-schedule.use-case.ts` (MODIFICAR)
  - `src/modules/follow-up/domain/compute-follow-up-schedule.spec.ts` (MODIFICAR)
  - `src/modules/follow-up/application/use-cases/get-schedule.use-case.spec.ts` (MODIFICAR)
  - `src/modules/resolutions/application/services/cartas-firmadas.service.spec.ts` (MODIFICAR)
  - `test/cartas-firmadas.e2e-spec.ts` (MODIFICAR)
  - `test/follow-up-schedule.e2e-spec.ts` (MODIFICAR)
- **Tests**: Unitarias del algoritmo (tabla D5), servicio de carta, `GenerateScheduleUseCase` y `GetScheduleUseCase`; E2E reales en `ceish_test_db` (`cartas-firmadas`, `follow-up-schedule`, `follow-up-backfill`, `resolutions-legacy-v1-v3`).
- **Hecho cuando**: `npx tsc --noEmit`, unitarias, los 4 E2E, ESLint y mutaciones pasan sin regresiones.
- **Resultados (medidos)**:
  - Migración `2000000000017` (`ceish_test_db`): `up` → `down` → `up` exitosos.
  - `npx tsc --noEmit`: 0 errores nuevos (2 preexistentes en `test/reception-checklist-version.e2e-spec.ts`).
  - Unitarias (`npx jest`): 99 suites passed, 1734 tests passed; módulos tocados (pasada 2): 8 suites passed, 219 tests passed.
  - E2E (`ceish_test_db`): `follow-up-schedule` 14/14, `cartas-firmadas` 32/32, `follow-up-backfill` 6/6, `resolutions-legacy-v1-v3` 2/2.
  - ESLint: 0 errores, 0 warnings en los 12 archivos tocados.
  - Mutaciones (8/8 detectadas):
    1. Mitad en meses enteros → `Tests: 6 failed, 22 passed, 28 total`
    2. Informe final a `fin_proyecto - 30` días → `Tests: 9 failed, 19 passed, 28 total`
    3. No omitir avance que choca con `INFORME_INICIO` → `Tests: 1 failed, 27 passed, 28 total`
    4. Agendar `INFORME_FINAL` en `M > 12` → `Tests: 4 failed, 24 passed, 28 total`
    5. Ignorar duración y usar siempre vencimiento → `Tests: 12 failed, 16 passed, 28 total`
    6. Suma de meses sin ajuste de fin de mes → `Tests: 2 failed, 26 passed, 28 total`
    7. Permitir `followUpPeriodDays > 365` → `Tests: 1 failed, 81 passed, 82 total`
    8. Guardar duración fuera de `APROBADO_DEFINITIVO` → `Tests: 1 failed, 81 passed, 82 total`
