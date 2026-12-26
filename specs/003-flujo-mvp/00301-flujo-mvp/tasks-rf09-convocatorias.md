# Desglose de Tareas de Implementación (TDD): RF-09 Gestión de Convocatorias a Sesiones del Pleno y Orden del Día Clasificado

**Código de Especificación:** `specs/003-flujo-mvp/spec.md` (Versión 1.4.1, HU-007, RF-09.1, RF-09.2, RF-15.2)  
**Plan Técnico de Referencia:** `specs/003-flujo-mvp/00301-flujo-mvp/plan-rf09-convocatorias.md`  
**Ubicación del Documento:** `specs/003-flujo-mvp/00301-flujo-mvp/tasks-rf09-convocatorias.md`  
**Proyecto:** CEISH-ESPOCH Backend  
**Metodología:** TDD Estricto Brownfield (Test Red ➔ Implementation Green ➔ Refactor), Arquitectura Hexagonal.

---

## Leyenda de Notaciones
- `[x] COMPLETADA`: Tarea totalmente implementada, probada y verificada.
- `[ ] PENDIENTE`: Tarea pendiente de ejecución.
- `[P]`: Tarea paralelizable (sin dependencias bloqueantes dentro del mismo bloque).
- `EARS 1`: Numeración correlativa atómica anual (`001-2026`).
- `EARS 2`: Registro de 3 fechas normativas con validación dura `fecha_entrega_evaluacion > fecha_reunion` (entrega DESPUÉS de la reunión, +2 días hábiles a las 12:00 ECT).
- `EARS 3`: Orden del Día clasificado en 4 secciones (Evaluación de Protocolos e Informes de Seguimiento).
- `EARS 4`: Generación de PDF oficial del Orden del Día y despacho de notificaciones a miembros.

---

## Grafo de Dependencias entre Tareas

```text
┌────────────────────────────────────────────────────────┐
│   TSK-009-000: Precondiciones Arquitectónicas RF-09    │
│  (Saneamiento TypeScript, Desacoplamiento Ports, Enums)│
└──────────────────────────┬─────────────────────────────┘
                           │
         ┌─────────────────┴─────────────────┐
         ▼                                   ▼
┌──────────────────┐               ┌──────────────────┐
│   TSK-009-001    │               │   TSK-009-002    │
│ Migración DB DB  │               │ Value Objects    │
│ Secuencias/Backf.│               │ Numbers / Dates  │
└────────┬─────────┘               └────────┬─────────┘
         │                                  │
         └─────────────────┬────────────────┘
                           ▼
                 ┌──────────────────┐
                 │   TSK-009-003    │
                 │ Entidad ORM Item │
                 │ Agenda y Tipos   │
                 └────────┬─────────┘
                          │
         ┌────────────────┴────────────────┐
         ▼                                 ▼
┌──────────────────┐             ┌──────────────────┐
│   TSK-009-004    │             │   TSK-009-005    │
│ CreateMeetingDto │             │ Repository Type  │
│ con followUpIds  │             │ ORM Opción E     │
└────────┬─────────┘             └────────┬─────────┘
         │                                │
         └────────────────┬───────────────┘
                          ▼
                ┌──────────────────┐
                │   TSK-009-006    │
                │ CreateMeeting    │
                │ Use Case         │
                └────────┬─────────┘
                         │
        ┌────────────────┴────────────────┐
        ▼                                 ▼
┌──────────────────┐            ┌──────────────────┐
│   TSK-009-007    │            │   TSK-009-008    │
│ PDF Generator    │            │ MeetingsControl  │
│ Real 4 Secciones │            │ ler & Seguridad  │
└───────┬──────────┘            └────────┬─────────┘
        │                                │
        └────────────────┬───────────────┘
                         ▼
               ┌──────────────────┐
               │   TSK-009-009    │
               │ Tests Concurren- │
               │ cia (2, 5, 10)   │
               └────────┬─────────┘
                        ▼
               ┌──────────────────┐
               │   TSK-009-010    │
               │ Pruebas E2E      │
               │ Meetings Suite   │
               └────────┬─────────┘
                        ▼
               ┌──────────────────┐
               │   TSK-009-011    │
               │ Verificación     │
               │ Constitucional   │
               └──────────────────┘
```

---

## Fase 0: Precondiciones Arquitectónicas Obligatorias

### Task TSK-009-000 - [x] COMPLETADA
- **ID Único**: `TSK-009-000`
- **Requisito Relacionado**: Arquitectura, Calidad de Código
- **Criterio EARS**: Todos
- **Acción**: `REFACTORIZAR`
- **Archivos Afectados**:
  - `src/modules/evaluations/domain/ports/meeting-repository.port.ts`
  - `src/shared/enums/agenda-section.enum.ts`
  - `src/modules/evaluations/infrastructure/controllers/calls.controller.ts`
  - `src/modules/evaluations/application/services/calls.service.ts`
  - `src/modules/evaluations/application/use-cases/submit-evaluation.use-case.ts`
  - `src/modules/evaluations/application/use-cases/assign-evaluators.use-case.ts`
- **Dependencias**: Ninguna
- **Precondiciones**: Ninguna
- **Descripción**:
  1. **Desacoplar Puertos**: Eliminar la importación de `ConvocatoriaOrmEntity` en `meeting-repository.port.ts`. El puerto debe definir y retornar únicamente interfaces planas de dominio (`MeetingResult` o `MeetingEntity`).
  2. **Consolidar Meetings/Calls**: Deprecar `CallsController` y unificar los providers en `EvaluationsModule` para que `MeetingsController` sea el único punto de entrada canónico de Convocatorias.
  3. **Fuente Canónica de Enums**: Crear `src/shared/enums/agenda-section.enum.ts` con `AgendaSectionType` (`ACTA_ANTERIOR`, `EVALUACION_DICTAMEN`, `SEGUIMIENTO_INFORMES`, `ASUNTOS_VARIOS`) y `AgendaItemType` (`EVALUACION_INICIAL`, `SUBSANACION`, `INFORME_INICIO`, `INFORME_AVANCE`, `INFORME_FIN`), garantizando que no existan enums duplicados.
  4. **Saneamiento TypeScript**: Resolver los errores detectados por `npx tsc --noEmit` en use cases de evaluación y repositorios.
- **Tests**: `npx tsc --noEmit`
- **Criterio "Hecho cuando:"**: `npx tsc --noEmit` finaliza con 0 errores de compilación y los puertos de dominio quedan 100% libres de dependencias hacia TypeORM.

---

## Fase 1: Persistencia y Numeración Concurrente Segura (Opción E)

### Task TSK-009-001 - [x] COMPLETADA
- **ID Único**: `TSK-009-001`
- **Requisito Relacionado**: `RF-09.1`
- **Criterio EARS**: `EARS 1`
- **Acción**: `CREAR / MODIFICAR`
- **Archivos Afectados**:
  - `src/migrations/1800000000000-CreateSecuenciasConvocatoriaAndBackfill.ts`
  - `src/modules/evaluations/infrastructure/database/entities/secuencia-convocatoria.orm-entity.ts`
  - `src/modules/evaluations/infrastructure/database/entities/convocatoria.orm-entity.ts`
- **Dependencias**: `TSK-009-000`
- **Precondiciones**: Revisión del estado actual de 10 filas en `evaluacion.convocatorias`.
- **Descripción**:
  1. Crear la entidad ORM y tabla `evaluacion.secuencias_convocatoria` (`anio_lectivo INT PRIMARY KEY`, `ultimo_secuencial INT NOT NULL`).
  2. Migración no destructiva con backfill:
     - Asignar `numero_convocatoria = '000-2026'` al registro huérfano (`id = 'e15834e2...'`).
     - Inicializar `evaluacion.secuencias_convocatoria` con `anio_lectivo = 2026, ultimo_secuencial = 9`.
     - Aplicar `ALTER TABLE evaluacion.convocatorias ALTER COLUMN numero_convocatoria SET NOT NULL;`.
     - Aplicar `ADD CONSTRAINT uq_convocatorias_numero UNIQUE (numero_convocatoria);`.
- **Tests**: `npm run test -- src/modules/evaluations/infrastructure/database/entities/convocatoria.orm-entity.spec.ts`.
- **Criterio "Hecho cuando:"**: La migración se ejecuta limpiamente sin pérdida de datos históricos y la restricción `UNIQUE` queda activa en PostgreSQL.

### Task TSK-009-002 [P] - [x] COMPLETADA
- **ID Único**: `TSK-009-002`
- **Requisito Relacionado**: `RF-09.1`
- **Criterio EARS**: `EARS 1`, `EARS 2`
- **Acción**: `MODIFICAR`
- **Archivos Afectados**:
  - `src/modules/evaluations/domain/value-objects/meeting-number.vo.ts`
  - `src/modules/evaluations/domain/value-objects/meeting-dates.vo.ts`
  - `src/modules/evaluations/application/services/calculate-meeting-dates.service.ts`
- **Dependencias**: Ninguna
- **Precondiciones**: Ninguna
- **Descripción**: Actualizar Value Objects y servicios de dominio para validación dura de precedencia (`fecha_entrega_evaluacion > fecha_reunion`, entrega DESPUÉS de la reunión) y cálculo de +2 días hábiles tras la reunión a las 12:00 ECT (America/Guayaquil). El código actual implementa la regla vieja (`<` y jueves previo).
- **Tests**: `meeting-number.vo.spec.ts`, `meeting-dates.vo.spec.ts`, `calculate-meeting-dates.service.spec.ts`.
- **Criterio "Hecho cuando:"**: Tests unitarios en verde validando nueva regla `>` y cálculo +2 días hábiles a las 12:00 ECT.

### Task TSK-009-003 [P] - [x] COMPLETADA
- **ID Único**: `TSK-009-003`
- **Requisito Relacionado**: `RF-09.2`, `RF-15.2`
- **Criterio EARS**: `EARS 3`
- **Acción**: `MODIFICAR`
- **Archivos Afectados**:
  - `src/modules/evaluations/infrastructure/database/entities/convocatoria-protocolo.orm-entity.ts`
- **Dependencias**: `TSK-009-000`, `TSK-009-001`
- **Precondiciones**: Enums canónicos creados.
- **Descripción**: Extender `ConvocatoriaProtocoloOrmEntity` añadiendo:
  - `tipo_punto_agenda`: Column VARCHAR(50) enum `AgendaItemType` (default `'EVALUACION_INICIAL'`).
  - `informe_seguimiento_id`: Column INTEGER nullable (FK a `seguimiento.informes_seguimiento`).
  - Flexibilizar constraints para admitir ítems de seguimiento sin `version_id` obligatoria.
- **Tests**: `convocatoria-protocolo.orm-entity.spec.ts`.
- **Criterio "Hecho cuando:"**: Mapeo ORM soporta tanto protocolos de evaluación como entregables de seguimiento.

### Task TSK-009-004 [P] - [x] COMPLETADA
- **ID Único**: `TSK-009-004`
- **Requisito Relacionado**: `RF-09.2`
- **Criterio EARS**: `EARS 3`
- **Acción**: `MODIFICAR`
- **Archivos Afectados**:
  - `src/modules/evaluations/application/dtos/create-meeting.dto.ts`
  - `src/modules/evaluations/application/dtos/create-meeting.dto.spec.ts`
- **Dependencias**: `TSK-009-000`
- **Precondiciones**: Ninguna
- **Descripción**: Actualizar `CreateMeetingDto` para recibir `@IsOptional() @IsArray() @IsInt({ each: true }) followUpReportIds?: number[]`.
- **Tests**: `create-meeting.dto.spec.ts`.
- **Criterio "Hecho cuando:"**: La validación de DTO acepta arreglos de IDs de informes y rechaza datos inválidos.

### Task TSK-009-005 - [x] COMPLETADA
- **ID Único**: `TSK-009-005`
- **Requisito Relacionado**: `RF-09.1`, `RF-09.2`
- **Criterio EARS**: `EARS 1`, `EARS 3`
- **Acción**: `MODIFICAR`
- **Archivos Afectados**:
  - `src/modules/evaluations/infrastructure/repositories/meeting-typeorm.repository.ts`
  - `src/modules/evaluations/infrastructure/repositories/meeting-typeorm.repository.spec.ts`
- **Dependencias**: `TSK-009-001`, `TSK-009-003`
- **Precondiciones**: Tabla `secuencias_convocatoria` y puertos limpios.
- **Descripción**: Implementar en `MeetingTypeOrmRepository` el algoritmo Opción E:
  1. Incremento atómico en `evaluacion.secuencias_convocatoria` mediante `INSERT ... ON CONFLICT DO UPDATE RETURNING`.
  2. Persistencia de la Convocatoria y sus puntos clasificados (Sección II y Sección III) en una única transacción.
  3. Retry handler para capturar errores PostgreSQL `23505` y `40001` con reintentos exponenciales suaves.
- **Tests**: `meeting-typeorm.repository.spec.ts`.
- **Criterio "Hecho cuando:"**: Pruebas unitarias mockeando `QueryRunner` y colisiones confirman que no se producen números duplicados.

---

## Fase 2: Aplicación, Use Cases y PDF Oficial

### Task TSK-009-006 - [x] COMPLETADA
- **ID Único**: `TSK-009-006`
- **Requisito Relacionado**: `RF-09.1`, `RF-09.2`, `RF-15.2`
- **Criterio EARS**: `EARS 1`, `EARS 2`, `EARS 3`, `EARS 4`
- **Acción**: `MODIFICAR`
- **Archivos Afectados**:
  - `src/modules/evaluations/application/services/create-meeting.use-case.ts`
  - `src/modules/evaluations/application/services/create-meeting.use-case.spec.ts`
- **Dependencias**: `TSK-009-002`, `TSK-009-004`, `TSK-009-005`
- **Precondiciones**: Repositorio y DTOs listos; TSK-009-002 completada (nueva regla `>`).
- **Descripción**: Modificar `CreateMeetingUseCase` para:
  1. Validar precedencia dura mediante `MeetingDatesVO` con la regla `fecha_entrega_evaluacion > fecha_reunion` (entrega DESPUÉS de la reunión).
  2. Validar que exista al menos un punto en el Orden del Día (evaluación o seguimiento).
  3. Delegar la persistencia atómica al repositorio.
  4. Invocar la generación de PDF oficial estructurado en 4 secciones.
- **Tests**: `create-meeting.use-case.spec.ts`.
- **Criterio "Hecho cuando:"**: Caso de uso coordina la creación completa y retorna el ID, número (`010-2026`) y URL del PDF; rechaza `fecha_entrega_evaluacion <= fecha_reunion`.

### Task TSK-009-007 - [x] COMPLETADA
- **ID Único**: `TSK-009-007`
- **Requisito Relacionado**: `RF-09.1`, `RF-09.2`
- **Criterio EARS**: `EARS 3`, `EARS 4`
- **Acción**: `ADAPTAR`
- **Archivos Afectados**:
  - `src/shared/utils/pdf-generator.service.ts`
  - `src/modules/evaluations/infrastructure/adapters/meeting-pdf-generator.adapter.ts`
- **Dependencias**: `TSK-009-000`
- **Precondiciones**: Enums de secciones disponibles.
- **Descripción**: Implementar en `PdfGeneratorService` y su adaptador `MeetingPdfGeneratorAdapter` el renderizado real del PDF oficial del Orden del Día del Pleno con las 4 secciones normativas:
  - I. Lectura y aprobación del acta anterior.
  - II. Evaluación ética y dictamen de protocolos (nuevos y subsanaciones).
  - III. Conocimiento, revisión y pronunciamiento de Informes de Seguimiento (Inicio, Avance Anexo 18, Fin Anexo 8).
  - IV. Asuntos varios.
- **Tests**: Prueba unitaria de renderizado y estructura de buffer PDF.
- **Criterio "Hecho cuando:"**: El PDF generado contiene encabezados oficiales y el desglose clasificado en 4 secciones.

---

## Fase 3: Controlador REST, Seguridad y Pruebas E2E

### Task TSK-009-008 - [x] COMPLETADA
- **ID Único**: `TSK-009-008`
- **Requisito Relacionado**: `RF-09.1`, `RF-09.2`
- **Criterio EARS**: `EARS 1`, `EARS 2`, `EARS 3`, `EARS 4`
- **Acción**: `ADAPTAR`
- **Archivos Afectados**:
  - `src/modules/evaluations/infrastructure/controllers/meetings.controller.ts`
  - `src/modules/evaluations/infrastructure/controllers/meetings.controller.spec.ts`
- **Dependencias**: `TSK-009-006`, `TSK-009-007`
- **Precondiciones**: Use case y adaptador PDF integrados.
- **Descripción**: Adaptar `MeetingsController` asegurando que todos los endpoints (`POST /api/evaluations/meetings`, `GET /api/evaluations/meetings/:id`, `GET /api/evaluations/meetings/:id/pdf`) estén protegidos con `JwtAuthGuard` y `RolesGuard('SECRETARIA', 'ADMIN')`.
- **Tests**: `meetings.controller.spec.ts`.
- **Criterio "Hecho cuando:"**: Endpoints responden con códigos HTTP 201 y 200 con la estructura JSON completa y rechazan accesos no autorizados.

### Task TSK-009-009 - [x] COMPLETADA
- **ID Único**: `TSK-009-009`
- **Requisito Relacionado**: `RF-09.1`
- **Criterio EARS**: `EARS 1`
- **Acción**: `CREAR`
- **Archivos Afectados**:
  - `test/meetings-concurrency.e2e-spec.ts`
- **Dependencias**: `TSK-009-008`
- **Precondiciones**: API REST operativa.
- **Descripción**: Crear suite de pruebas de estrés y concurrencia simulando **2, 5 y 10 solicitudes simultáneas concurrentes** de creación de convocatorias.
- **Tests**: `npm run test:e2e -- test/meetings-concurrency.e2e-spec.ts`.
- **Criterio "Hecho cuando:"**: Todas las convocatorias creadas concurrentemente obtienen números correlativos únicos consecutivos (`010-2026`, `011-2026`, etc.) sin colisiones `23505` ni números duplicados.

### Task TSK-009-010 - [x] COMPLETADA
- **ID Único**: `TSK-009-010`
- **Requisito Relacionado**: `RF-09.1`, `RF-09.2`
- **Criterio EARS**: `EARS 1`, `EARS 2`, `EARS 3`, `EARS 4`
- **Acción**: `MODIFICAR`
- **Archivos Afectados**:
  - `test/meetings.e2e-spec.ts`
- **Dependencias**: `TSK-009-008`
- **Precondiciones**: API REST operativa.
- **Descripción**: Actualizar la suite E2E general para validar creación HTTP 201 con Orden del Día en 4 secciones, descarga de PDF y rechazo HTTP 400 por precedencia inválida.
- **Tests**: `npm run test:e2e -- test/meetings.e2e-spec.ts`.
- **Criterio "Hecho cuando:"**: Todos los escenarios E2E pasan al 100% en verde.

### Task TSK-009-011 - [x] COMPLETADA
- **ID Único**: `TSK-009-011`
- **Requisito Relacionado**: Calidad Constitucional
- **Criterio EARS**: Todos
- **Acción**: `REUTILIZAR / VERIFICAR`
- **Archivos Afectados**: Todo el repositorio
- **Dependencias**: `TSK-009-009`, `TSK-009-010`
- **Precondiciones**: Todas las tareas anteriores finalizadas.
- **Descripción**: Ejecución obligatoria de la batería de calidad del proyecto:
  1. `npx tsc --noEmit` (0 errores).
  2. `npm test` (100% suites unitarias en verde).
  3. `npm run test:e2e` (100% suites E2E en verde).
  4. `npm run lint` y `npm run format`.
- **Tests**: Ejecución de scripts npm.
- **Criterio "Hecho cuando:"**: Verificación integral superada sin fallos ni advertencias bloqueantes.

---

## Fase 4: Nuevas Tareas RF-09.1 y RF-09.3 (Pendientes de código)

### Task TSK-009-N01 - [x] COMPLETADA
- **ID Único**: `TSK-009-N01`
- **Requisito Relacionado**: `RF-09.1`
- **Criterio EARS**: `EARS 2`
- **Acción**: `MODIFICAR`
- **Archivos Afectados**:
  - `src/modules/evaluations/domain/value-objects/meeting-dates.vo.ts`
  - `src/modules/evaluations/application/services/calculate-meeting-dates.service.ts`
- **Dependencias**: `TSK-009-002`
- **Descripción**: Implementar la nueva regla de `fecha_entrega_evaluacion`: DESPUÉS de la reunión (`fecha_entrega_evaluacion > fecha_reunion`), calculada como `fecha_reunion + entrega_evaluacion_dias_habiles_tras_reunion` días laborables a las `entrega_evaluacion_hora_corte` (12:00) en America/Guayaquil. Usar `Intl.DateTimeFormat` para la zona horaria (nunca `.toISOString().split('T')[0]`).
  - **Constantes (PR-B1 y PR-B2 usan estas mismas)**: N = `ENTREGA_EVALUACION_DIAS_HABILES_TRAS_REUNION = 2` y H = `ENTREGA_EVALUACION_HORA_CORTE = '12:00'` se leen de `src/shared/deadlines/deadline-rules.ts`, **NO** de `sistema.parametros_sistema` (que no existe hasta TSK-015-N03 en PR-C). PR-C añadirá migración para persistir esos valores en BD (TSK-009-N04), pero PR-B1 opera con las constantes.
- **Tests**: `meeting-dates.vo.spec.ts`, `calculate-meeting-dates.service.spec.ts`.
- **Criterio "Hecho cuando:"**: Tests validan la nueva regla `>` y que el cálculo respeta días laborables y zona horaria ECT.

### Task TSK-009-N02 - [ ] PENDIENTE
- **ID Único**: `TSK-009-N02`
- **Requisito Relacionado**: `RF-09.3`
- **Criterio EARS**: aplica RF-ALR
- **Acción**: `CREAR`
- **Archivos Afectados**:
  - `src/modules/evaluations/application/services/meeting-reminders.service.ts`
- **Dependencias**: `TSK-009-N01`
- **Descripción**: Implementar recordatorios de convocatoria parametrizables (RF-09.3): (i) el viernes previo, enviar a los pares la lista de protocolos; (ii) recordar a evaluadores pendientes el día de la sesión por la tarde, el día siguiente por la mañana y 1 hora antes del corte. Al cierre, registrar incumplimiento si un evaluador no entregó. Aplica RF-ALR.
- **Tests**: `meeting-reminders.service.spec.ts`.
- **Criterio "Hecho cuando:"**: Tests unitarios validan los tres momentos de recordatorio y el registro de incumplimiento al cierre.

### Task TSK-009-N03 - [x] COMPLETADA
- **ID Único**: `TSK-009-N03`
- **Requisito Relacionado**: `RF-09.1`, `RF-12.7(b)`
- **PR**: PR-B1 (`feat/meeting-delivery-after-session`)
- **Criterio EARS**: `EARS 2`
- **Acción**: `MODIFICAR`
- **Archivos Afectados**:
  - `src/modules/evaluations/infrastructure/repositories/meeting-typeorm.repository.ts`
  - `src/modules/evaluations/domain/ports/meeting-repository.port.ts`
- **Dependencias**: `TSK-009-N01` (nueva regla `fecha_entrega_evaluacion > fecha_reunion`)
- **Descripción**: Al crear una convocatoria, sobrescribir `fecha_limite` (type `date`, YYYY-MM-DD) en cada registro de `asignaciones_evaluacion` con estado `ASIGNADO` que corresponda a un protocolo agendado. La propagación debe ocurrir dentro de la misma transacción `QueryRunner` de `saveMeetingWithAtomicNumber`. Usa las mismas constantes de `deadline-rules.ts` que TSK-009-N01 (N=2, H=12:00); **NO lee `sistema.parametros_sistema`** (inexistente hasta TSK-015-N03 en PR-C).
  - **Fuente de la fecha (verificado)**: La fecha de entrega vive en `ConvocatoriaOrmEntity.fechaEntregaEvaluacion` (`timestamptz`, nullable; `convocatoria.orm-entity.ts:56-60`) — es **única por sesión**, compartida por todos los protocolos agendados. `ConvocatoriaProtocoloOrmEntity` **NO tiene** `fecha_entrega_evaluacion`; solo tiene `fechaPlazoNormativo` (plazo normativo de revisión del protocolo, `convocatoria-protocolo.orm-entity.ts:46-50`).
  - **Conversión timezone-safe**: `fechaEntregaEvaluacion` es `timestamptz`; `fecha_limite` es `date` (YYYY-MM-DD). Usar `Intl.DateTimeFormat('es-EC', { timeZone: 'America/Guayaquil' })` para extraer la fecha local. **Nunca** usar `.toISOString().split('T')[0]` (produce fecha UTC distinta en horario ECT).
  - **Hallazgo Paso 1 (a)**: `fecha_limite` ya es `nullable: true` y `fecha_asignacion` ya existe como `@CreateDateColumn` — no se necesita migración de BD.
  - **Hallazgo Paso 1 (d)**: `saveMeetingWithAtomicNumber` actualmente no toca `asignaciones_evaluacion` (`meeting-typeorm.repository.ts`). Este es el gap que esta tarea cierra.
- **Tests**: Ver TSK-009-N05 para la tarea específica de actualizar `test/real-db-evaluations.e2e-spec.ts:616` y añadir assertion post-convocatoria.
- **Criterio "Hecho cuando:"**: Al crear una convocatoria cuya `fechaEntregaEvaluacion = '2026-10-14T17:00:00Z'` (= miércoles 12:00 ECT), las asignaciones activas del protocolo agendado tienen `fecha_limite = '2026-10-14'` en BD. Test E2E verifica el valor exacto.

### Task TSK-009-N04 - [x] COMPLETADA (PR-C3)
- **ID Único**: `TSK-009-N04`
- **Requisito Relacionado**: `RF-09.1`
- **PR**: PR-C3 (`feat/convocatoria-params`)
- **Criterio EARS**: `EARS 2`
- **Acción**: `CREAR` (migración + columnas)
- **Archivos Afectados**:
  - `src/migrations/1840000000000-AddConvocatoriaDeliveryParams.ts` (NUEVO)
  - `src/modules/evaluations/infrastructure/database/entities/convocatoria.orm-entity.ts`
  - `src/modules/evaluations/domain/ports/meeting-repository.port.ts`
  - `src/modules/evaluations/application/services/calculate-meeting-dates.service.ts`
  - `src/modules/evaluations/application/services/create-meeting.use-case.ts`
  - `src/modules/evaluations/infrastructure/repositories/meeting-typeorm.repository.ts`
  - `src/modules/evaluations/application/services/calculate-meeting-dates.service.spec.ts`
  - `src/modules/evaluations/application/services/create-meeting.use-case.spec.ts`
  - `test/real-db-evaluations.e2e-spec.ts`
- **Dependencias**: `TSK-015-N03` (tabla `sistema.parametros_sistema` debe existir antes de leer parámetros desde ahí) — completada en PR-C1.
- **Descripción**: Persistir los parámetros de cálculo de fecha de entrega directamente en la tabla `evaluacion.convocatorias` como trazabilidad de la regla usada al crear cada sesión. Columnas añadidas: `entrega_evaluacion_dias_habiles_tras_reunion INTEGER NOT NULL DEFAULT 2` y `entrega_evaluacion_hora_corte VARCHAR(5) NOT NULL DEFAULT '12:00'`. Al crear una convocatoria, `CalculateMeetingDatesService.getEntregaDias()` (misma fuente que `calculateSuggestedEvalDeadline`) provee el valor dinámico; `ENTREGA_EVALUACION_HORA_CORTE` (constante no parametrizable) provee la hora.
  - **Registros existentes**: reciben los defaults automáticamente (equivale a los valores históricos hardcodeados). No se requiere backfill manual.
  - **Snapshot inmutable**: la fecha `fechaEntregaEvaluacion` es la fuente que usa la reasignación de evaluadores. Editar `sistema.parametros_sistema` después de crear una convocatoria no altera retroactivamente su snapshot.
  - **`entregaHoraCorte` es constante**: `ENTREGA_EVALUACION_HORA_CORTE = '12:00'` no es parametrizable vía BD (parte del protocolo institucional).
- **Tests**: Unitarios: `getEntregaDias()` con mock=3, snapshot coherente con fecha calculada. E2E describe 9 (9a defaults, 9b con SP=3).
- **Criterio "Hecho cuando:"**: La tabla `evaluacion.convocatorias` tiene las dos columnas nuevas; el repositorio las persiste al crear; `npm test` verde; E2E 9a y 9b pasan tras aplicar migración 1840000000000 en `ceish_test_db`.

### Task TSK-009-N05 - [x] COMPLETADA
- **ID Único**: `TSK-009-N05`
- **Requisito Relacionado**: `RF-09.1`, `RF-12.7(b)`
- **PR**: PR-B1 (`feat/meeting-delivery-after-session`)
- **Criterio EARS**: `EARS 2`
- **Acción**: `MODIFICAR` (tests)
- **Archivos Afectados**:
  - `test/real-db-evaluations.e2e-spec.ts` (nueva assertion post-convocatoria)
- **Dependencias**: `TSK-009-N03`
- **Descripción**: Añadir assertion E2E que verifique el comportamiento de PR-B1 tras crear una convocatoria:
  - Después de `POST /api/evaluations/meetings`, verificar en BD que `asignaciones_evaluacion.fecha_limite` de cada protocolo agendado = `convocatoria.fechaEntregaEvaluacion` convertida a YYYY-MM-DD en ECT.
  - **Nota**: La línea `:616` (test de reasignación COI sin convocatoria activa; aserta `'2026-03-23'` LEGACY) pertenece a **TSK-002-N07** (PR-B2), no a este PR. Las líneas `:363` y `:372` también pertenecen a TSK-002-N07.
- **Tests**: `npm run test:e2e -- test/real-db-evaluations.e2e-spec.ts`.
- **Criterio "Hecho cuando:"**: Nueva assertion en verde: después de crear convocatoria con `fechaEntregaEvaluacion = '2026-10-14T17:00:00Z'`, las asignaciones activas del protocolo agendado tienen `fecha_limite = '2026-10-14'` en BD.

### Task TSK-009-N06 - [x] COMPLETADA (PR-C4)
- **ID Único**: `TSK-009-N06`
- **Requisito Relacionado**: `RF-09.1`
- **PR**: PR-C4 (`feat/deadline-warnings`)
- **Criterio EARS**: Advertencia suave cuando `fecha_entrega_evaluacion` supera el plazo normativo del protocolo.
- **Archivos Afectados**:
  - `src/modules/evaluations/domain/ports/meeting-repository.port.ts` (MODIFICAR — método `findNormativeDeadlineInputs` + interfaz `NormativeDeadlineInput`)
  - `src/modules/evaluations/infrastructure/repositories/meeting-typeorm.repository.ts` (MODIFICAR — implementación de `findNormativeDeadlineInputs`)
  - `src/modules/evaluations/application/services/calculate-meeting-dates.service.ts` (MODIFICAR — `computeNormativeDeadline` estático + parámetro `evalDeadline` en `evaluateSoftWarnings`)
  - `src/modules/evaluations/application/services/create-meeting.use-case.ts` (MODIFICAR — paso 4b: obtener inputs y construir snapshots normativos)
  - `src/modules/evaluations/application/services/calculate-meeting-dates.service.spec.ts` (MODIFICAR — tests `computeNormativeDeadline` y `evaluateSoftWarnings` con `evalDeadline`)
  - `src/modules/evaluations/application/services/create-meeting.use-case.spec.ts` (MODIFICAR — tests advertencia normativa con mocks)
  - `src/modules/evaluations/infrastructure/controllers/meetings.controller.spec.ts` (MODIFICAR — mock `findNormativeDeadlineInputs`)
  - `test/meetings.e2e-spec.ts` (MODIFICAR — mock `findNormativeDeadlineInputs`)
  - `test/meetings-concurrency.e2e-spec.ts` (MODIFICAR — mock `findNormativeDeadlineInputs`)
  - `test/real-db-evaluations.e2e-spec.ts` (MODIFICAR — describe 10: protocolo 993/994 con receptionDate antigua/reciente)
- **Dependencias**: `TSK-009-N03`, `TSK-009-N04`
- **Descripción**: Emitir advertencia suave (`warnings`) cuando la `fecha_entrega_evaluacion` de la convocatoria supera el plazo normativo de algún protocolo agendado. Implementado con un método de puerto aditivo `findNormativeDeadlineInputs` que retorna datos crudos `{ protocolCode, reviewType, receptionDate }`. El cálculo del plazo normativo (45 días hábiles EXPEDITA, 60 días PLENO/ENSAYO_CLINICO) se realiza en capa `application/` mediante `CalculateMeetingDatesService.computeNormativeDeadline()` estático. Protocolo sin `receptionDate` o `reviewType` omite advertencia con `logger.warn`.
- **Tests**: Test E2E describe 10 en `test/real-db-evaluations.e2e-spec.ts`: protocolos 993 (receptionDate 2025-01-01 → advertencia) y 994 (receptionDate 2026-12-01 → sin advertencia). Tests unitarios en `calculate-meeting-dates.service.spec.ts` y `create-meeting.use-case.spec.ts`.
- **Criterio "Hecho cuando:"**: Crear una convocatoria con protocolo cuyo plazo normativo es anterior a `fecha_entrega_evaluacion` retorna un warning en el campo `advertencias`; los protocolos con plazo normativo posterior no generan warning.

### Task TSK-009-N07 - [x] COMPLETADA (PR-T1)
- **ID Único**: `TSK-009-N07`
- **Requisito Relacionado**: higiene de tests (no RF funcional)
- **PR**: PR-T1 (`test/e2e-cleanup-hygiene`)
- **Criterio EARS**: Cuando se ejecutan 3 corridas E2E consecutivas, el COUNT de `evaluacion.convocatorias` es idéntico al baseline antes y después de cada corrida.
- **Acción**: `MODIFICAR` (tests)
- **Archivos Afectados**:
  - `test/real-db-evaluations.e2e-spec.ts` (orden de DELETE en `beforeAll`/`afterAll` global; `try/finally` con DELETE por `convocatoria_id` en describes 6a y 6b)
- **Dependencias**: ninguna
- **Descripción**: Corregir el leak de filas en `evaluacion.convocatorias` producido por los describes 6a y 6b de `real-db-evaluations.e2e-spec.ts`. El fix tiene dos partes: (1) invertir el orden de DELETE en los bloques de limpieza `beforeAll`/`afterAll` global para que `evaluacion.convocatorias` se borre antes que `evaluacion.convocatoria_protocolos` (la FK es ON DELETE CASCADE); (2) añadir `try/finally` en cada `it` de 6a y 6b con DELETE explícito por `convocatoria_id`, patrón idéntico al de 9a/9b.
  - **Nota de riesgo residual**: el endpoint legacy `POST /api/evaluations/calls` genera `numero_convocatoria` con COUNT+1 no atómico y puede acumular filas espurias bajo carga. Ese problema es independiente y queda fuera de alcance de esta tarea.
- **Tests**: `npx jest --config ./test/jest-e2e.json --forceExit --runInBand` (real-db-evaluations.e2e-spec.ts). Verificar con `SELECT COUNT(*) FROM evaluacion.convocatorias` antes y después de cada corrida.
- **Criterio "Hecho cuando:"**: El COUNT de `evaluacion.convocatorias` es idéntico antes y después de 3 corridas E2E consecutivas (TZ=UTC, TZ=America/Guayaquil, TZ=UTC).

### Task TSK-009-N08 - [x] MERGEADO (PR-X1, dev 699afcf)
- **ID Único**: `TSK-009-N08`
- **Requisito Relacionado**: `RF-09.1` (EARS criterio 4: notificación por correo con PDF al crear convocatoria)
- **PR**: PR-X1 (`feat/meeting-notification-email`)
- **Criterio EARS**: Cuando se crea una convocatoria vía `POST /api/evaluations/meetings`, todos los usuarios con rol `EVALUADOR` o `PRESIDENTE` reciben un correo con el PDF del orden del día adjunto.
- **Archivos Afectados**:
  - `src/modules/evaluations/domain/ports/meeting-pdf-generator.port.ts` (MODIFICAR — return type `Promise<string>` → `Promise<{ url: string; buffer: Buffer }>`)
  - `src/modules/evaluations/infrastructure/adapters/meeting-pdf-generator.adapter.ts` (MODIFICAR — devolver `{ url, buffer }` en lugar de solo la URL)
  - `src/modules/evaluations/application/services/create-meeting.use-case.ts` (MODIFICAR — añadir inyección de `IEmailServicePort` e `IUserRepository`; paso 8 fire-and-forget `notifyMembersAsync`)
  - `src/modules/evaluations/application/services/create-meeting.use-case.spec.ts` (MODIFICAR — mocks de email y users; tests TSK-009-N08 a/b/c/d/e)
  - `src/modules/evaluations/infrastructure/controllers/meetings.controller.spec.ts` (MODIFICAR — actualizar mock de `generateAgendaPdf` a `{ url, buffer }`)
  - `test/meetings.e2e-spec.ts` (MODIFICAR — mock `generateAgendaPdf` a `{ url, buffer }`; añadir `overrideProvider(IEmailServicePort)`)
  - `test/meetings-concurrency.e2e-spec.ts` (MODIFICAR — ídem)
  - `test/real-db-evaluations.e2e-spec.ts` (MODIFICAR — nuevo describe TSK-009-N08: correo y PDF mockeados, verificar `sendCallNotification` llamado)
- **Dependencias**: `TSK-009-N07`
- **Decisiones de paridad**: Flujo legacy `calls.service.ts:322-372` emite correo sincrónicamente. El flujo canónico `/meetings` lo hace fire-and-forget (void) post-commit para no bloquear la respuesta HTTP. Casos C2/C3/C5 descartados por no corresponder al flujo canónico. Caso C4 cubierto por `/api/resolutions` + RF-14. El flujo `/calls` sigue en paralelo sin modificación.
- **Descripción**: Portar la notificación por correo con PDF adjunto a `CreateMeetingUseCase`. La URL del PDF es determinista (`/api/evaluations/meetings/${id}/pdf`) y se devuelve sin `await` del generador. La generación del PDF y el envío de correos se realizan en `notifyMembersAsync` (fire-and-forget): obtiene miembros con roles `EVALUADOR`/`PRESIDENTE` via `IUserRepository.findByRoleCodes`, genera el PDF, y envía correos vía `IEmailServicePort.sendCallNotification`. Errores en el paso asíncrono solo se loguean, nunca propagan al caller.
- **Tests**: Tests unitarios (a–e) en `create-meeting.use-case.spec.ts`. Test E2E describe `TSK-009-N08` en `real-db-evaluations.e2e-spec.ts` (prefijo `TEST-N08-`, COUNT = 65). Tests de regresión en `meetings.e2e-spec.ts` y `meetings-concurrency.e2e-spec.ts`.
- **Criterio "Hecho cuando:"**: `POST /api/evaluations/meetings` retorna HTTP 201 con `agendaPdfUrl`; tras la respuesta, `sendCallNotification` se invoca una vez por cada miembro activo con rol `EVALUADOR` o `PRESIDENTE`, con el buffer del PDF correcto. Fallos en PDF o correo no propagan error HTTP.

### Task TSK-009-N09 - [x] MERGEADO (PR-D1, dev 0b1e1e5)
- **ID Único**: `TSK-009-N09`
- **Requisito Relacionado**: `RF-09.2` / `RF-15.2`
- **PR**: PR-D1 (`feat/meeting-followup-guard`)
- **Criterio EARS**: Guard fail-fast: cuando `POST /api/evaluations/meetings` recibe `followUpReportIds` no vacío, responde 400 con código `SEGUIMIENTO_NO_DISPONIBLE` y no persiste ninguna fila en `evaluacion.convocatorias`.
- **Acción**: `MODIFICAR`
- **Archivos Afectados**:
  - `src/modules/evaluations/application/services/create-meeting.use-case.ts` (MODIFICAR — guard al inicio de `execute()`)
  - `src/modules/evaluations/application/dtos/create-meeting.dto.ts` (MODIFICAR — descripción del campo `followUpReportIds`)
  - `src/modules/evaluations/application/services/create-meeting.use-case.spec.ts` (MODIFICAR — tests unitarios nuevos; reescritura de tests que usaban `followUpReportIds` como entrada válida)
  - `test/meetings.e2e-spec.ts` (MODIFICAR — reemplazar `followUpReportIds` como entrada válida por `protocolVersionIds`)
  - `test/meetings-concurrency.e2e-spec.ts` (MODIFICAR — ídem)
  - `test/real-db-evaluations.e2e-spec.ts` (MODIFICAR — nuevo describe TSK-009-N09)
- **Dependencias**: `TSK-009-N08`
- **Descripción**: Mientras no exista `seguimiento.informes_seguimiento` (PR-F1), `CreateMeetingUseCase` debe rechazar cualquier request con `followUpReportIds` no vacío con `BadRequestException('SEGUIMIENTO_NO_DISPONIBLE: ...')`, sin tocar la BD. La validación actúa también cuando se mezclan `protocolVersionIds` + `followUpReportIds`. Arrays vacíos (`[]`) y `undefined` NO activan el guard. El campo se mantiene en el DTO (no es breaking change del contrato JSON); solo se actualiza su descripción Swagger.
- **Tests**:
  1. Unit: `followUpReportIds` no vacío → 400 con código; mocks de repo/pdf/email NO llamados.
  2. Unit: mezcla `protocolVersionIds` + `followUpReportIds` → también 400; sin persistencia.
  3. Unit: `followUpReportIds: []` y `undefined` + `protocolVersionIds` → pasa el guard, crea convocatoria.
  4. E2E real-db: COUNT(*) de `evaluacion.convocatorias` idéntico antes y después; `finally` limpia cualquier fila espuria.
- **Criterio "Hecho cuando:"**: `POST /api/evaluations/meetings` con `followUpReportIds` no vacío responde 400 con código `SEGUIMIENTO_NO_DISPONIBLE` y no persiste nada en BD. `npm test` verde. E2E pendiente de ejecución por el usuario.

### Task TSK-009-N10 - [x] MERGEADO (PR-D2, dev f3fdbf9)
- **ID Único**: `TSK-009-N10`
- **Requisito Relacionado**: `RF-09.1` (integridad del Orden del Día)
- **PR**: PR-D2 (`feat/meeting-version-unique`)
- **Criterio EARS**: Guard fail-fast y constraint de BD: `protocolVersionIds` con elementos repetidos → 400 `VERSIONES_DUPLICADAS` listando los IDs repetidos; UNIQUE en BD como defensa en profundidad.
- **Acción**: `MODIFICAR` (use case + ORM) / `CREAR` (migración)
- **Archivos Afectados**:
  - `src/modules/evaluations/application/services/create-meeting.use-case.ts` (MODIFICAR — guard `VERSIONES_DUPLICADAS` al inicio de `execute()`, antes del guard `SEGUIMIENTO_NO_DISPONIBLE`)
  - `src/migrations/1851000000000-AddUniqueConvocatoriaProtocolosVersion.ts` (CREAR — constraint `uq_convocatoria_protocolos_version UNIQUE (convocatoria_id, version_id)`; idempotente; pre-check que aborta si hay duplicados en BD)
  - `src/modules/evaluations/infrastructure/database/entities/convocatoria-protocolo.orm-entity.ts` (MODIFICAR — `@Unique('uq_convocatoria_protocolos_version', ['convocatoriaId', 'versionId'])`)
  - `src/modules/evaluations/application/services/create-meeting.use-case.spec.ts` (MODIFICAR — describe TSK-009-N10, tests N10-a/b/c)
  - `test/real-db-evaluations.e2e-spec.ts` (MODIFICAR — describe TSK-009-N10, tests TEST-N10-01/02)
- **Dependencias**: `TSK-009-N09`
- **Descripción**: Cierra el bug latente diagnosticado en PR-D1: si `protocolVersionIds` contiene el mismo ID más de una vez, `CreateMeetingUseCase` debe lanzar `BadRequestException('VERSIONES_DUPLICADAS: ...')` listando los IDs repetidos, sin llegar a la BD. El guard actúa antes del guard `SEGUIMIENTO_NO_DISPONIBLE`. No se deduplica en silencio. La migración 1851 añade `UNIQUE (convocatoria_id, version_id)` en `evaluacion.convocatoria_protocolos` (constraint `uq_convocatoria_protocolos_version`) como defensa en profundidad: pre-verifica ausencia de duplicados, es idempotente y usa `DROP CONSTRAINT IF EXISTS` en `down()`.
- **Tests**:
  1. Unit (N10-a): `protocolVersionIds: [100, 101, 100]` → `BadRequestException` con `VERSIONES_DUPLICADAS` y `"100"` en el mensaje; repo/pdf/email NO llamados.
  2. Unit (N10-b): `protocolVersionIds: [137, 138]` → no lanza excepción (pasa el guard).
  3. Unit (N10-c): `protocolVersionIds: [137]` → no lanza excepción (pasa el guard).
  4. E2E real-db (TEST-N10-01): `POST /api/evaluations/meetings` con `protocolVersionIds: [991, 991]` → 400 `VERSIONES_DUPLICADAS`; COUNT(*) de `evaluacion.convocatorias` idéntico antes y después.
  5. E2E real-db (TEST-N10-02): inserción directa de dos filas con el mismo `(convocatoria_id, version_id)` en `evaluacion.convocatoria_protocolos` → error PostgreSQL código `23505`. **REQUIERE migración 1851 aplicada en `ceish_test_db` antes de ejecutar**.
- **Criterio "Hecho cuando:"**: Guard rechaza 400 con `VERSIONES_DUPLICADAS` antes de tocar BD; migración 1851 crea el UNIQUE idempotentemente en ambas bases; `npm test` verde; E2E pendiente de ejecución por el usuario.

---

### Task TSK-009-N11 - [x] COMPLETADA
- **ID Único**: `TSK-009-N11`
- **Requisito Relacionado**: `RF-09.1` (contrato estable de la API de convocatorias)
- **PR**: PR-M1 (`feat/meeting-stable-contract`)
- **Criterio EARS**: DTOs de respuesta estables para GET /meetings, GET /meetings/:id, GET /meetings/pending-protocols. Sin fuga de ORM ni PII. Swagger documentado.
- **Acción**: `CREAR` (DTOs, mappers, helper) / `MODIFICAR` (entidad de dominio, port, repositorio, controller, tests)
- **Archivos Afectados**:
  - `src/modules/evaluations/application/dtos/response/meeting-summary.dto.ts` (CREAR)
  - `src/modules/evaluations/application/dtos/response/meeting-detail.dto.ts` (CREAR)
  - `src/modules/evaluations/application/dtos/response/pending-protocol.dto.ts` (CREAR)
  - `src/modules/evaluations/application/mappers/meeting.mapper.ts` (CREAR)
  - `src/modules/evaluations/application/mappers/meeting.mapper.spec.ts` (CREAR)
  - `src/shared/utils/meeting-pdf-url.helper.ts` (CREAR)
  - `src/modules/evaluations/domain/entities/meeting.entity.ts` (MODIFICAR — añadir MeetingDetailEntity, AgendaProtocolItem, PendingProtocolItem)
  - `src/modules/evaluations/domain/ports/meeting-repository.port.ts` (MODIFICAR — tipos honestos en findById/findAll/findPendingProtocols)
  - `src/modules/evaluations/infrastructure/repositories/meeting-typeorm.repository.ts` (MODIFICAR — mapeo ORM→dominio)
  - `src/modules/evaluations/infrastructure/controllers/meetings.controller.ts` (MODIFICAR — usar mappers, @ApiOkResponse)
  - `src/modules/evaluations/application/services/create-meeting.use-case.ts` (MODIFICAR — helper PDF URL)
  - `src/modules/evaluations/infrastructure/adapters/meeting-pdf-generator.adapter.ts` (MODIFICAR — helper PDF URL)
  - `src/shared/utils/to-safe-date.util.ts` (CREAR — normaliza `Date|string|null → Date|null`)
  - `src/shared/utils/to-safe-date.util.spec.ts` (CREAR — 7 tests)
  - `src/modules/evaluations/infrastructure/repositories/meeting-typeorm.repository.spec.ts` (CREAR — tolerancia a fechas string del ORM)
  - `src/modules/evaluations/infrastructure/controllers/meetings.controller.spec.ts` (MODIFICAR — nuevo contrato)
  - `test/meetings.e2e-spec.ts` (MODIFICAR — nuevo contrato)
  - `test/evaluations-contract.e2e-spec.ts` (MODIFICAR — mocks con MeetingDetailModel / MeetingSummaryModel)
  - `test/real-db-evaluations.e2e-spec.ts` (MODIFICAR — TEST-M1-01, TEST-M1-02, TEST-M1-03)
- **Dependencias**: `TSK-009-N10`
- **Descripción**:
  1. Crear `MeetingSummaryDto`, `MeetingDetailDto`, `PendingProtocolDto` en `application/dtos/response/`.
  2. Crear `meeting.mapper.ts` con funciones puras `toSummary()`, `toDetail()`, `toPendingProtocol()`.
  3. Extraer helper `meetingPdfUrl(id: string): string` en `shared/utils/`, reemplazando las dos fuentes actuales.
  4. Ampliar `meeting.entity.ts` con `MeetingDetailEntity`, `AgendaProtocolItem`, `PendingProtocolItem`.
  5. Hacer honestos los tipos de `findById`, `findAll`, `findPendingProtocols` en el port.
  6. Mapear ORM→dominio en `findById`, `findAll`, `findPendingProtocols` del repositorio TypeORM.
  7. Quitar joins innecesarios de `findAll` (solo `lugar` y count de protocolos).
  8. Actualizar `getMeeting`, `getMeetings`, `getPendingProtocols` en el controller para usar los mappers.
  9. Documentar con `@ApiOkResponse` en Swagger.
  10. Actualizar `meetings.controller.spec.ts` y `test/meetings.e2e-spec.ts`.
- **Tests**:
  1. Unit mapper: detalle completo; place null; protocols vacíos; investigador null; fechas ISO; exactitud de claves.
  2. Unit mapper pending: `protocolId ≠ versionId`; email no aparece en respuesta.
  3. Controller spec: actualizado para el nuevo contrato.
  4. E2E meetings: `GET /meetings` → `data[]` con campos ingleses; `GET /meetings/:id` → `data.meetingNumber`; `GET /pending-protocols` → `data[]` con `protocolId`, `versionId`.
- **Criterio "Hecho cuando:"**: `npx tsc --noEmit` limpio; `npm test` verde (≥257 tests); E2E meetings verde; ningún campo ORM ni PII (email/teléfono) en respuestas; `agendaPdfUrl` generado por helper único.

**Contrato final de los 3 endpoints (Ronda 3):**

Raíz del 500 original: `meetingDate` y `evalSubmissionDeadline` son nullable en el ORM; el repositorio no asume no-nulos — `toSafeDate()` normaliza `Date|string|null → Date|null` antes de serializar.

- `GET /api/evaluations/meetings` → `{ statusCode, message, data: MeetingSummaryDto[], meta: { total, page, limit } }`. Campos `meetingDate` y `evalSubmissionDeadline`: `string | null` (ISO 8601). Campo adicional `agendaPdfUrl: string` en cada elemento. Orden: `fechaReunion` descendente, NULLS LAST.
- `GET /api/evaluations/meetings/:id` → `{ statusCode, message, data: MeetingDetailDto }`. Incluye `protocols: AgendaProtocolDto[]` ordenados por `order` ASC. `normativeDeadline: string | null`. `protocolId` y `versionId` son `number | null` (ítems de seguimiento pueden tener ambos nulos).
- `GET /api/evaluations/meetings/pending-protocols` → `{ statusCode, message, data: PendingProtocolDto[] }`. Campos `receptionDate` y `deadline`: `string | null`. `protocolId ≠ versionId` (son IDs distintos de tablas distintas).
- Ningún campo de ORM ni PII (email, teléfono) aparece en ninguna respuesta.
- `meetingDate` y `evalSubmissionDeadline` son nullable (timestamptz NULL en BD); en ceish_test_db 1 de 65 convocatorias (`000-2026`) las tiene en NULL. La lista ordena `fechaReunion` descendente con NULLS LAST.

Resultados finales: `npm test` 290 tests, 49 suites ✓ — E2E 93 tests, 7 suites ✓ — `npx tsc --noEmit` limpio ✓.

---

### Task TSK-009-N12 - [ ] PENDIENTE
- **ID Único**: `TSK-009-N12`
- **Requisito Relacionado**: `RF-09.1` (integridad del adapter de PDF)
- **PR**: PR-X2 (pendiente)
- **Criterio EARS**: `generateAgendaPdf` no reinserta una convocatoria borrada entre el `findOne` y la escritura del campo `ordenDiaPdfPath`.
- **Acción**: `MODIFICAR`
- **Archivos Afectados**:
  - `src/modules/evaluations/infrastructure/adapters/meeting-pdf-generator.adapter.ts` (MODIFICAR — reemplazar `save(meeting)` por `update(id, { ordenDiaPdfPath })` parcial)
  - `src/modules/evaluations/infrastructure/adapters/meeting-pdf-generator.adapter.spec.ts` (MODIFICAR — test que borra la convocatoria entre `findOne` y la escritura)
- **Dependencias**: `TSK-009-N11`
- **Descripción**:
  En `meeting-pdf-generator.adapter.ts:24-27` se carga la entidad con `findOne`; en las líneas 82-83 se asigna `meeting.ordenDiaPdfPath = relativeUrl` y se persiste con `convocatoriaRepo.save(meeting)`. TypeORM `save()` con un entity que tiene `id` definido intenta `UPDATE`; si la fila fue borrada entre el `findOne` y el `save` (ventana de carrera con `notifyMembersAsync` fire-and-forget en `create-meeting.use-case.ts:158`), TypeORM hace `INSERT` y **reinserta la fila borrada**.
  Fix: reemplazar `convocatoriaRepo.save(meeting)` por `convocatoriaRepo.update(meeting.id, { ordenDiaPdfPath: relativeUrl })`. El método `update()` emite solo un `UPDATE ... WHERE id = $1` sin `INSERT` de respaldo; si la fila no existe, el comando no afecta ninguna fila (no lanza ni reinserta).
  Test a añadir: spy sobre `convocatoriaRepo.delete` o `convocatoriaRepo.remove` — borra la fila entre `findOne` y la escritura y verifica que la fila sigue sin existir después del `update`.
- **Tests**:
  1. Unit: mock de `convocatoriaRepo.findOne` que devuelve la entidad, luego `delete` que borra la fila, luego verificación de que `convocatoriaRepo.update` fue llamado con `(id, { ordenDiaPdfPath })` y NO con `save`.
  2. Unit negativo: si `findOne` retorna `null`, el adapter lanza `NotFoundException` (comportamiento existente, sin cambio).
- **Criterio "Hecho cuando:"**: `convocatoriaRepo.update` reemplaza a `convocatoriaRepo.save` en el adapter; test unitario que simula la carrera pasa; `npx tsc --noEmit` limpio; `npm test` verde.

### Task TSK-009-N13 - [x] COMPLETADA
- **ID Único**: `TSK-009-N13`
- **Requisito Relacionado**: `RF-09.1` (legibilidad/contrato API — lugares)
- **PR**: PR-M2 (`feat/meeting-places-contract`)
- **Criterio EARS**: Los endpoints de `/meetings/places` no exponen campos ORM ni PII; retornan envelope `{statusCode, message, data}`; el listado excluye inactivos por defecto.
- **Acción**: `MODIFICAR` + `CREAR`
- **Archivos Afectados**:
  - `src/modules/evaluations/domain/entities/meeting.entity.ts` (MODIFICAR — añadir `MeetingPlaceFullModel`)
  - `src/modules/evaluations/domain/ports/meeting-repository.port.ts` (MODIFICAR — reemplazar `MeetingPlaceItem` → `MeetingPlaceFullModel`, añadir `FindPlacesOptions`)
  - `src/modules/evaluations/infrastructure/repositories/meeting-typeorm.repository.ts` (MODIFICAR — `mapPlaceFull`, filtro `activo=true` por defecto, retornos tipados)
  - `src/modules/evaluations/application/services/create-meeting.use-case.ts` (MODIFICAR — `place?.nombre` → `place?.name`)
  - `src/modules/evaluations/application/dtos/response/meeting-summary.dto.ts` (MODIFICAR — renombrar `MeetingPlaceDto` → `PlaceEmbedDto`)
  - `src/modules/evaluations/application/dtos/response/meeting-place.dto.ts` (CREAR — `MeetingPlaceDto` con `isActive`, `PlaceListResponseDto`, `PlaceSingleResponseDto`)
  - `src/modules/evaluations/application/dtos/find-places-query.dto.ts` (CREAR — `FindPlacesQueryDto` con `includeInactive` booleano)
  - `src/modules/evaluations/application/mappers/meeting-place.mapper.ts` (CREAR — `toPlaceDto`)
  - `src/modules/evaluations/application/mappers/meeting-place.mapper.spec.ts` (CREAR — 5 tests del mapper)
  - `src/modules/evaluations/infrastructure/controllers/meetings.controller.ts` (MODIFICAR — envelope en 5 rutas places, `@ApiQuery`, `@ApiCreatedResponse`)
  - `src/modules/evaluations/infrastructure/controllers/meetings.controller.spec.ts` (MODIFICAR — 8 tests nuevos de places)
  - `test/evaluations-contract.e2e-spec.ts` (MODIFICAR — mocks MeetingPlaceFullModel, aserciones envelope)
  - `test/meetings.e2e-spec.ts` (MODIFICAR — mocks createPlace/updatePlace → MeetingPlaceFullModel)
  - `test/real-db-evaluations.e2e-spec.ts` (MODIFICAR — body.id → body.data?.id, añadir describe TEST-M2 con 7 tests)
- **Dependencias**: `TSK-009-N11`
- **Descripción**:
  Los endpoints de `/meetings/places` devolvían directamente objetos ORM (`LugarOrmEntity`) con nombres en español (`nombre`, `esVirtual`, `activo`) y sin envelope. Esta tarea estabiliza el contrato:
  - `GET /meetings/places` → `data: MeetingPlaceDto[]` (solo activos por defecto; `includeInactive=true` opcional; 400 si valor inválido)
  - `GET /meetings/places/:id` → `data: MeetingPlaceDto` (ParseUUIDPipe; 404 si no existe; inactivo SÍ accesible por id)
  - `POST /meetings/places` → 201, `data: MeetingPlaceDto`
  - `PATCH /meetings/places/:id` → 200, `data: MeetingPlaceDto`
  - `DELETE /meetings/places/:id` → soft delete, `{statusCode, message}`
  `MeetingPlaceDto = { id, name, address, isVirtual, meetingLink, isActive }` (inglés camelCase, sin ORM leak).
  `CreatePlaceDto/UpdatePlaceDto` mantienen `@Transform` por compatibilidad con nombres en español.
- **Tests**:
  1. Unit mapper: 5 tests (claves exactas, sin ORM leak, nulls, isActive, virtual).
  2. Unit controller: 8 tests (GET list + filtro + sin ORM leak, GET by id + 404, POST 201, PATCH, DELETE).
  3. E2E TEST-M2 (real-db): 7 tests (POST, GET list, GET/:id, soft-delete + includeInactive + GET/:id inactivo, PATCH, includeInactive=invalido→400, baseline). M2-06 eliminado: `@Transform` legacy no actúa sin la clave canónica (ver TSK-009-N15). `DELETE /places/:id` responde `{statusCode, message}` sin campo `data`. Las requests HTTP de TEST-M2 llevan `x-forwarded-for: 10.0.0.1` para evitar el límite de DosDefenseMiddleware (ver TSK-SEC-01).
- **Criterio "Hecho cuando:"**: `npx tsc --noEmit` limpio; `npm test` verde (309/309); E2E 100/100; contrato de places documentado.

### Task TSK-009-N15 - [ ] PENDIENTE
- **ID Único**: `TSK-009-N15`
- **Requisito Relacionado**: `RF-09.1` (alias legacy en DTOs de places)
- **Descripción**:
  `CreatePlaceDto/UpdatePlaceDto` declaran `@Transform` en el campo `name` para leer `obj.nombre` cuando `name` no viene en el body. Sin embargo, en class-transformer 0.5.1 el `@Transform` no se ejecuta si la clave decorada (`name`) está ausente del objeto plano de entrada. Consecuencia: `POST /meetings/places` con solo `{ nombre: 'X' }` devuelve 400 (falló `@IsNotEmpty()` en `name`), a pesar de que el `@Transform` debería cubrir ese caso. Verificado con `plainToInstance + validate`: solo `{ nombre: X }` → `name: undefined, errors: [name:isNotEmpty,isString]`; solo `{ name: X }` → NONE.
  Decidir: (a) corregir los alias usando `@Transform` en el campo `nombre` para poblarlo desde `name` cuando el cliente envía la clave canónica, o usar un DTO separado de entrada; (b) eliminar los alias legacy para simplificar el contrato y documentar que solo se aceptan las claves canónicas (`name`, `location`, `isVirtual`, etc.). No implementar sin decisión explícita.
- **Archivos Afectados**: `src/modules/evaluations/application/dtos/create-place.dto.ts` (MODIFICAR)
- **Dependencias**: `TSK-009-N13`

### Task TSK-009-N14 - [ ] PENDIENTE
- **ID Único**: `TSK-009-N14`
- **Requisito Relacionado**: `RF-09.1` (integridad de lugares en convocatoria)
- **Descripción**:
  `POST /meetings` acepta `locationId` de un lugar inactivo (`activo = false`). `CreateMeetingUseCase` llama a `findPlaceById`, que devuelve el lugar sin filtrar por `activo`. Si la secretaría desactiva un lugar y luego crea una convocatoria con ese `locationId`, la convocatoria queda ligada a un lugar fuera de servicio sin aviso. Validar en el use case: si el lugar existe pero `isActive = false`, rechazar con 400 y código `LUGAR_INACTIVO`. No implementado.
- **Archivos Afectados**: `src/modules/evaluations/application/services/create-meeting.use-case.ts` (MODIFICAR)
- **Dependencias**: `TSK-009-N13`

### Task TSK-009-N16 - [x] COMPLETADA
- **ID Único**: `TSK-009-N16`
- **Requisito Relacionado**: `RF-09.2 (EARS 4)` (descarga PDF oficial del Orden del Día)
- **PR**: PR-M3 (`fix/meeting-pdf-download`)
- **Descripción**:
  Dos defectos en `GET /api/evaluations/meetings/:id/pdf`:
  1. **PDF falso** — `downloadMeetingPdf` retornaba siempre `Buffer.from('%PDF-1.4 Default PDF buffer')` cuando el archivo no existía en disco, devolviendo 200 con datos falsos en lugar de indicar que el documento no está disponible.
  2. **ResponseInterceptor envolvía StreamableFile como JSON** — `ResponseInterceptor.intercept` no tenía guardia para `StreamableFile`, por lo que el buffer binario quedaba serializado como `{data: {}, statusCode: 200, message: 'Success'}`, corrompiendo la descarga. En producción el cuerpo lleva doble envoltorio: el controlador devuelve `{statusCode, message, data[, meta]}` y el interceptor añade un segundo `{data, statusCode, message: 'Success'}` encima; los tests E2E normales no registran el interceptor (a diferencia de `main.ts:39`) y por eso no detectaban el bug.
  **Correcciones implementadas**:
  - `src/shared/interceptors/response.interceptor.ts`: añadir guardia `if (data instanceof StreamableFile) return data` antes del envoltorio.
  - `src/modules/evaluations/infrastructure/controllers/meetings.controller.ts`: eliminar `Buffer.from('%PDF-1.4 Default PDF buffer')`; si el archivo no existe después de `generateAgendaPdf`, lanzar `NotFoundException('El PDF de la convocatoria no está disponible.')`.
- **Tests**:
  1. Unit spec `response.interceptor.spec.ts`: 6 tests (objeto plano, array, null, undefined, StreamableFile sin envolver, statusCode real).
  2. Unit spec `meetings.controller.spec.ts` (bloque `downloadMeetingPdf`): 3 tests (archivo existe → StreamableFile; meeting no existe → 404; archivo no existe tras generación → 404).
  3. E2E `test/meetings-pdf.e2e-spec.ts` (nuevo archivo): PDF-01 bytes reales; PDF-02 meeting inexistente → 404; PDF-03 archivo no disponible → 404.
  4. E2E `test/meetings.e2e-spec.ts` (modificado): test existente de 200 crea el archivo real en disco antes del GET y lo limpia en `finally`.
- **Archivos Afectados**:
  - `src/shared/interceptors/response.interceptor.ts` (MODIFICAR)
  - `src/shared/interceptors/response.interceptor.spec.ts` (CREAR)
  - `src/modules/evaluations/infrastructure/controllers/meetings.controller.ts` (MODIFICAR)
  - `src/modules/evaluations/infrastructure/controllers/meetings.controller.spec.ts` (MODIFICAR)
  - `test/meetings-pdf.e2e-spec.ts` (CREAR)
  - `test/meetings.e2e-spec.ts` (MODIFICAR)
- **Commits**: `981ad3f`, `a55e57a`, `a4ba721`
- **Criterio "Hecho cuando:"**: `npx tsc --noEmit` limpio; `npm test` 316/316; E2E `--runInBand --forceExit` 103/103. `GET /:id/pdf` con archivo en disco → HTTP 200 `application/pdf` con bytes reales; sin archivo → 404; meeting inexistente → 404.

### Task TSK-009-N17 - [ ] PENDIENTE
- **ID Único**: `TSK-009-N17`
- **Requisito Relacionado**: `RF-09.1` (legibilidad/contrato API)
- **Descripción**:
  `GET /meetings` ordena por `fechaReunion DESC NULLS LAST` sin criterio de desempate. Varias convocatorias pueden compartir `fechaReunion` (p. ej. `2026-04-16`) y sin un segundo criterio determinista la paginación puede repetir u omitir filas entre páginas. Añadir un segundo criterio de ordenación determinista (por ejemplo `numeroConvocatoria` o `id`) en el repositorio y un test con fechas repetidas que verifique orden estable entre páginas.
- **Archivos Afectados**:
  - `src/modules/evaluations/infrastructure/database/repositories/meeting-typeorm.repository.ts` (MODIFICAR)
  - spec/test correspondiente (MODIFICAR)
- **Dependencias**: `TSK-009-N16`

### Task TSK-009-N18 - [ ] PENDIENTE
- **ID Único**: `TSK-009-N18`
- **Requisito Relacionado**: `RF-09.2` (protocolos pendientes)
- **Descripción**:
  En `GET /meetings/pending-protocols` el campo `deadline` cae a `receptionDate`/`createdAt` cuando no existe un plazo real de respuesta; en datos reales 10 de 16 filas tienen `deadline` igual a `receptionDate`. Definir con la secretaría qué significa ese campo y si debe devolverse `null` cuando no hay plazo real; ajustar el mapper, el DTO y el Swagger según lo definido. No implementado.
- **Archivos Afectados**:
  - mapper/DTO de `pending-protocols` (MODIFICAR)
  - tests correspondientes (MODIFICAR)
- **Dependencias**: `TSK-009-N16`

### Task TSK-009-N19 - [ ] PENDIENTE
- **ID Único**: `TSK-009-N19`
- **Requisito Relacionado**: `RF-09.2 (EARS 4)` (generación real de PDF en disco)
- **Descripción**:
  `MeetingPdfGeneratorAdapter` (la implementación real de `IMeetingPdfGeneratorPort`) genera el archivo en `uploads/convocatorias/convocatoria-{meetingNumber}-orden-del-dia.pdf`, pero esa ruta no está cubierta por tests de integración; los tests E2E actuales crean el archivo manualmente antes del GET. Añadir test de integración que llame al generador real y verifique que el archivo resultante inicia con `%PDF-`.
- **Archivos Afectados**: test de integración (CREAR)
- **Dependencias**: `TSK-009-N16`

### Task TSK-009-N20 - [ ] PENDIENTE
- **ID Único**: `TSK-009-N20`
- **Requisito Relacionado**: `RF-09.2 (EARS 4)` (notificaciones a miembros tras crear convocatoria)
- **Descripción**:
  `CreateMeetingUseCase` llama a `emailService.sendCallNotification` después de generar la convocatoria, pero no existe test E2E ni de integración que verifique que la notificación se despacha con los datos correctos (la lista de vocales, la fecha de la reunión, la URL del PDF). Añadir test que mockee `IEmailServicePort` y verifique la llamada con los parámetros esperados.
- **Archivos Afectados**: test existente (MODIFICAR) o nuevo test de integración (CREAR)
- **Dependencias**: `TSK-009-N16`

### Task TSK-009-N21 - [x] COMPLETADA
- **ID Único**: `TSK-009-N21`
- **Requisito Relacionado**: `RF-09.2 (EARS 4)` (generación de PDF del Orden del Día)
- **PR**: PR-M4 (`fix/meeting-pdf-generator-relations`)
- **Descripción**:
  `MeetingPdfGeneratorAdapter.generateAgendaPdf` fallaba con HTTP 500: "Property 'investigadorPrincipal' was not found in 'ProtocolOrmEntity'". La relación solicitada en TypeORM era `'protocolo.investigadorPrincipal'` pero el nombre real en `ProtocolOrmEntity` es `principalInvestigator`. Además, el campo `investigatorName` estaba hardcodeado a `'Investigador Principal'`, por lo que la relación nunca se usaba en el mapeo.
  **Causa raíz**: la relación se llamó con el nombre en español (convención antigua) en lugar del nombre real de la propiedad TypeScript. Los tests E2E anteriores mockeaban `IMeetingPdfGeneratorPort` completo y nunca ejercitaban el adaptador real; los tests unitarios del adaptador usaban un mock de TypeORM que no valida nombres de relaciones.
  **Efecto colateral**: `CreateMeetingUseCase` llama al generador dentro de `notifyMembersAsync` (fire-and-forget, ver TSK-009-N08), que captura la excepción y solo la loguea. Las convocatorias creadas hasta ahora se guardaron sin PDF en disco; al descargar el PDF por primera vez el controlador llama al generador de nuevo (y fallaba). Ver TSK-009-N22 y TSK-009-N23.
  **Fix**: eliminar `'protocolo.investigadorPrincipal'` de la lista de `relations` en el adaptador (línea 40).
- **Tests**:
  1. `test/meeting-pdf-real.e2e-spec.ts` (CREAR): TEST-M4 contra `ceish_test_db` sin mock del generador ni de `PdfGeneratorService`. M4-01: convocatoria con 1 protocolo y lugar=null → 200 `%PDF-`; M4-02: convocatoria sin protocolos en agenda (insertada vía SQL) → 200 `%PDF-`; M4-03: convocatoria con lugar asignado → 200 `%PDF-`.
  2. `adapters/meeting-pdf-generator.adapter.spec.ts` (MODIFICAR): mock actualizado a `ceishCode`/`title`/`principalInvestigator` (nombres reales de `ProtocolOrmEntity`).
  3. `.gitignore` (MODIFICAR): añadir `/uploads`.
- **Archivos Afectados**:
  - `src/modules/evaluations/infrastructure/adapters/meeting-pdf-generator.adapter.ts` (MODIFICAR)
  - `src/modules/evaluations/infrastructure/adapters/meeting-pdf-generator.adapter.spec.ts` (MODIFICAR)
  - `test/meeting-pdf-real.e2e-spec.ts` (CREAR)
  - `.gitignore` (MODIFICAR)
- **Commit**: `c6994a6`
- **Criterio "Hecho cuando:"**: `npx tsc --noEmit` limpio; `npm test` 316/316; E2E 106/106 (dos corridas). `GET /:id/pdf` con datos reales → HTTP 200 `application/pdf` bytes `%PDF-`; `uploads/convocatorias/` vacío tras los tests.

### Task TSK-009-N22 - [ ] PENDIENTE
- **ID Único**: `TSK-009-N22`
- **Requisito Relacionado**: `RF-09.2 (EARS 4)` (convocatorias sin PDF)
- **Descripción**:
  Las convocatorias creadas antes de corregir TSK-009-N21 se guardaron sin PDF en `uploads/convocatorias/`. Al hacer `GET /:id/pdf` el controlador llama al generador de nuevo (lazy generation), por lo que el PDF se genera en la primera descarga. Decidir con la secretaría si se prefiere: (a) regeneración bajo demanda (comportamiento actual, ya funcional); (b) script/backfill que regenere todos los PDFs faltantes en arranque o de forma programada. No implementado.
- **Archivos Afectados**: a definir según decisión
- **Dependencias**: `TSK-009-N21`

### Task TSK-009-N23 - [ ] PENDIENTE
- **ID Único**: `TSK-009-N23`
- **Requisito Relacionado**: `RF-09.2 (EARS 4)` (visibilidad del fallo de PDF)
- **Descripción**:
  `CreateMeetingUseCase.notifyMembersAsync` captura el error del generador PDF y solo lo loguea (TSK-009-N08), de modo que `POST /meetings` responde 201 aunque el PDF no se haya generado. Decidir si el fallo de generación debe reflejarse como advertencia en la respuesta (`warnings[]`) o como error bloqueante. Si se expone en `warnings`, actualizar el DTO de respuesta y los tests.
- **Archivos Afectados**:
  - `src/modules/evaluations/application/services/create-meeting.use-case.ts` (MODIFICAR)
  - tests correspondientes (MODIFICAR)
- **Dependencias**: `TSK-009-N21`

### Task TSK-009-N24 - [x] COMPLETADA
- **ID Único**: `TSK-009-N24`
- **Requisito Relacionado**: `RF-09.2 (EARS 4)` (contenido correcto del PDF Orden del Día)
- **Descripción**:
  En `MeetingPdfGeneratorAdapter.generateAgendaPdf`, el campo `investigatorName` estaba fijado al texto `'Investigador Principal'` para todos los protocolos, ignorando la relación `principalInvestigator → UserOrmEntity.fullName`. Se añadió `'protocolo.principalInvestigator'` a la lista de relaciones y se usa `item.protocolo?.principalInvestigator?.fullName ?? 'Investigador Principal'` como respaldo explícito solo cuando el campo sea null. El unit spec del adaptador ya tenía el mock correcto (`principalInvestigator: { fullName: ... }`); se añadió la aserción que verifica que `generateCallPdf` recibe ese nombre. El E2E `test/meeting-pdf-real.e2e-spec.ts` incluye el test M4-04 que espía `PdfGeneratorService.prototype.generateCallPdf` (sin mock) y verifica que `investigatorName` es el nombre real del investigador sembrado (`'Dr. M4 Investigador'`), no el texto fijo. Confirmado ROJO antes del fix y VERDE después.
- **Archivos Afectados**:
  - `src/modules/evaluations/infrastructure/adapters/meeting-pdf-generator.adapter.ts` (MODIFICAR)
  - `src/modules/evaluations/infrastructure/adapters/meeting-pdf-generator.adapter.spec.ts` (MODIFICAR)
  - `test/meeting-pdf-real.e2e-spec.ts` (MODIFICAR — añadir M4-04)
- **Tests**:
  - Unit: 316/316 (51 suites)
  - E2E: 107/107 (9 suites, incluye M4-04 nuevo)
- **Dependencias**: `TSK-009-N21`
- **Hecho cuando**: `generateCallPdf` recibe el nombre real del investigador; fallback solo cuando `principalInvestigator` sea null.

### Task TSK-009-N25 - [ ] PENDIENTE
- **ID Único**: `TSK-009-N25`
- **Requisito Relacionado**: Higiene del repositorio (transversal)
- **Descripción**:
  `uploads/` contiene unos 230 PDFs con nombre de marca de tiempo (aparentes salidas de pruebas) y `docx_extracted/` versionados en git. Revisar si contienen datos reales o personales, decidir qué conservar como recurso (logos del generador de PDF) y qué sacar del repositorio con `git rm --cached`. No se hace en PR-M4.
- **Archivos Afectados**: `.gitignore` (MODIFICAR si se amplía la regla), archivos a retirar con `git rm --cached`
- **Dependencias**: ninguna

### Task TSK-009-N26 - [x] COMPLETADA
- **ID Único**: `TSK-009-N26`
- **Requisito Relacionado**: `RF-09.2 (EARS 4)` (integridad del PDF Orden del Día)
- **PR**: PR-M5 (`fix/meeting-pdf-missing-data`)
- **Descripción**:
  `MeetingPdfGeneratorAdapter.generateAgendaPdf` usaba defaults inventados cuando `fechaReunion` o `lugar` eran NULL en BD: (a) `date: meeting.fechaReunion || new Date()` → el PDF mostraba la fecha del día de la descarga; (b) `meetingTime` fallback `'09:00'` → el PDF mostraba "09:00" en lugar de indicar que la hora no está definida; (c) `placeName = meeting.lugar?.nombre || 'Sala de Sesiones CEISH-ESPOCH'` → el PDF mostraba un lugar inventado; (d) `toLocaleTimeString` sin `timeZone` → la hora dependía de la TZ del proceso y mostraba "05:00" en la máquina de desarrollo (zona horaria de Bogotá/Guayaquil, UTC-5) y otro valor en entornos con otra zona horaria. El documento oficial así generado contenía datos falsos que podían inducir a error a los miembros del comité.
  **Causa raíz**: defaults optimistas añadidos sin considerar que una convocatoria puede crearse sin fecha ni lugar; la convocatoria heredada 000-2026 tiene `fecha_reunion` y `lugar_id` nulos, y `locationId` es opcional al crear una convocatoria.
  **Fix**: (1) `date: (meeting.fechaReunion as Date | null) ?? null`; (2) `time: 'Por definir'` cuando `fechaReunion` es null, con `timeZone: 'America/Guayaquil'` explícito cuando no lo es; (3) `placeName: meeting.lugar?.nombre ?? 'Por definir'`; (4) `PdfGeneratorService.generateCallPdf` acepta ahora `date: Date | null` y formatea la fecha con `timeZone: 'America/Guayaquil'` o muestra `'Por definir'`.
  **No tocado (PR-X2)**: `convocatoriaRepo.save(meeting)` en el adaptador modifica `updated_at` y `orden_dia_pdf_path`; la caché por nombre de archivo no se invalida si cambian fecha, hora o lugar. Ver TSK-009-N27.
- **Archivos Afectados**:
  - `src/modules/evaluations/infrastructure/adapters/meeting-pdf-generator.adapter.ts` (MODIFICAR)
  - `src/modules/evaluations/infrastructure/adapters/meeting-pdf-generator.adapter.spec.ts` (MODIFICAR)
  - `src/shared/utils/pdf-generator.service.ts` (MODIFICAR)
  - `test/meeting-pdf-real.e2e-spec.ts` (MODIFICAR — añadir bloque TEST-M5)
- **Tests**:
  - Unit: 318/318 (51 suites, +2 casos: fecha nula y lugar nulo)
  - E2E: 110/110 (9 suites, incluye M5-01/02/03)
- **Dependencias**: `TSK-009-N21`, `TSK-009-N24`
- **Hecho cuando**: PDF con `fechaReunion=NULL` muestra `'Por definir'` en fecha, hora y lugar; con fecha válida la hora se formatea en America/Guayaquil independientemente de la TZ del proceso.

### Task TSK-009-N27 - [ ] PENDIENTE
- **ID Único**: `TSK-009-N27`
- **Requisito Relacionado**: `RF-09.2 (EARS 4)` (coherencia del caché de PDF)
- **Descripción**:
  `GET /meetings/:id/pdf` modifica datos: el generador hace `save()` de la convocatoria y cambia `updated_at` y `orden_dia_pdf_path`; además el PDF se cachea en disco por número de convocatoria y no se regenera si luego cambian fecha, hora o lugar. Decidir invalidación de caché y cambiar `save()` por actualización parcial (PR-X2).
- **Archivos Afectados**:
  - `src/modules/evaluations/infrastructure/adapters/meeting-pdf-generator.adapter.ts` (MODIFICAR)
- **Dependencias**: `TSK-009-N26`

### Task TSK-009-N28 - [ ] PENDIENTE
- **ID Único**: `TSK-009-N28`
- **Requisito Relacionado**: `RF-09.2 (EARS 4)` (aislamiento de archivos entre entornos)
- **Descripción**:
  Los PDFs de convocatorias se guardan en `uploads/convocatorias/convocatoria-{número}-orden-del-dia.pdf`, carpeta compartida entre `ceish_db` (desarrollo) y `ceish_test_db` (E2E). Los números de convocatoria no son únicos entre bases: una corrida E2E puede borrar o sobrescribir el PDF guardado de una convocatoria real de desarrollo con el mismo número (se observó un PDF huérfano `convocatoria-009-2026` creado por pruebas), y el controlador sirve el archivo guardado si existe, por lo que puede entregar el PDF de otra convocatoria. Nombrar el archivo por UUID de la convocatoria o usar una carpeta distinta para pruebas (variable de entorno). Mientras tanto, vaciar `uploads/convocatorias` antes de pruebas manuales.
- **Archivos Afectados**:
  - `src/modules/evaluations/infrastructure/adapters/meeting-pdf-generator.adapter.ts` (MODIFICAR)
  - `src/modules/evaluations/infrastructure/controllers/meetings.controller.ts` (MODIFICAR)
  - tests (MODIFICAR)
- **Dependencias**: `TSK-009-N27`

### Task TSK-009-N29 - [x] COMPLETADA (rama `feat/tsk-009-n29-datos-nueva-convocatoria`, commit de código `5a612cd`; spec v1.7.60)
- **ID Único**: `TSK-009-N29`
- **Requisito Relacionado**: `RF-09.6`, `RF-09.7` (decisiones 177 a 182). Frontend: F04-T05b (spec-ui v0.6, P1, P2 y P4).
- **Descripción**:
  Datos que necesita el rediseño de «Nueva convocatoria»: (a) `evaluators` y (b) `riskDiscrepancy` en `GET /evaluations/meetings/pending-protocols`; (c) `POST /evaluations/meetings/recipients-preview` con la lista de convocados, calculada por el mismo servicio que usa el envío real. Cambios aditivos, sin migración.
- **Fuera de alcance**: estado de revisión del informe (decisión 179); chip «Listo» o campo de dictámenes completos (decisión 182); cálculo del plazo de entrega y CS-06 (decisión 181, PR de docs aparte); a quién se envían los correos; correo a los revisores de informes; asistencia y quórum (RF-09.5); excluir de `pending-protocols` las versiones ya agendadas.
- **Archivos Afectados**:
  - `src/modules/evaluations/application/services/meeting-recipients.service.ts` (CREAR)
  - `src/modules/evaluations/application/services/meeting-recipients.service.spec.ts` (CREAR)
  - `src/modules/evaluations/application/dtos/meeting-recipients-preview.dto.ts` (CREAR; reutiliza los validadores de `CreateMeetingDto`)
  - `src/modules/evaluations/application/dtos/response/meeting-recipients.dto.ts` (CREAR)
  - `test/meeting-recipients.e2e-spec.ts` (CREAR; base real `ceish_test_db`)
  - `src/modules/evaluations/application/services/create-meeting.use-case.ts` y su spec (MODIFICAR)
  - `src/modules/evaluations/application/dtos/response/pending-protocol.dto.ts` (MODIFICAR)
  - `src/modules/evaluations/application/mappers/meeting.mapper.ts` y su spec (MODIFICAR)
  - `src/modules/evaluations/domain/entities/meeting.entity.ts` (MODIFICAR)
  - `src/modules/evaluations/domain/ports/meeting-repository.port.ts` (MODIFICAR)
  - `src/modules/evaluations/infrastructure/repositories/meeting-typeorm.repository.ts` y su spec (MODIFICAR)
  - `src/modules/evaluations/infrastructure/controllers/meetings.controller.ts` y su spec (MODIFICAR)
  - `src/modules/evaluations/evaluations.module.ts` (MODIFICAR)
  - `src/modules/auth/domain/ports/user.repository.port.ts` y `src/modules/auth/infrastructure/repositories/user.typeorm.repository.ts` (MODIFICAR: `roleCodes` en `findByRoleCodes`)
  - Mocks de `findByRoleCodes` y del módulo en `test/meetings*.e2e-spec.ts` y `unscheduled-protocols-alert.service.spec.ts` (MODIFICAR solo si dejan de compilar)
- **Tests**:
  - Evaluadores: 6 y 7 entran; 5, 8, 26 y 27 no; persona repetida → una entrada (asignación de `id` mayor); sin 6 ni 7 → `[]`; una sola consulta para todas las versiones.
  - Discrepancia: estado 16 → `true`; otro estado o `null` → `false`; con las propuestas archivadas sigue `true`.
  - Correo: un evaluador en 7 no recibe el aviso de fecha de entrega (sin cambios) y la llamada sigue siendo con un solo argumento.
  - Convocados: Presidencia y evaluadores activos entran; usuario solo `SECRETARIA` no; `SECRETARIA` + `EVALUADOR` entra con `['EVALUADOR']`; Presidencia que también es evaluadora → una entrada con los dos roles; asignado en 6 inactivo o sin rol → entra; revisor de informe → una sola entrada; selección vacía → 200; id no entero → 400; `INVESTIGADOR` o `EVALUADOR` → 403.
  - Paridad: con la misma selección, `recipients` coincide con los usuarios a los que el `POST /evaluations/meetings` intenta notificar.
  - Sin efectos: la consulta no crea convocatorias ni envía correos.
- **Mutaciones mínimas**: valor por defecto con 6 y 7; quitar el 7 en `pending-protocols`; aceptar también 26 y 27 en `pending-protocols`; comparar propuestas en vez del estado 16; agregar `SECRETARIA` a los roles; quitar la unión del segundo grupo; quitar la deduplicación.
- **Dependencias**: ninguna.
- **Hecho cuando**: los dos endpoints cumplen RF-09.6 y RF-09.7, los correos de la convocatoria salen a los mismos destinatarios que antes, y pasan `npx tsc --noEmit`, `npx jest` y las E2E tocadas dos veces seguidas.
- **Resultados medidos (26/12/2026)**:
  - **Unitarias**: antes `Tests: 1960 passed` (115 suites); después `Test Suites: 116 passed, 116 total | Tests: 1975 passed, 1975 total`, dos veces.
  - **`npx tsc --noEmit`**: solo los 2 errores previos de `test/reception-checklist-version.e2e-spec.ts:328`.
  - **E2E nueva** `test/meeting-recipients.e2e-spec.ts`: 13/13, dos veces. Comprueba al final que no deja protocolos, usuarios ni convocatorias de prueba.
  - **E2E relacionadas**, dos rondas: `meetings` 16/16, `meetings-concurrency` 3/3, `meetings-pdf` 3/3, `meetings-con-informes` 23/23, `meetings-resultado-pleno` 3/3, `meeting-pdf-real` 9/9, `meeting-candidates-deadline` 10/10, `real-db-evaluations` 65/65, `fixed-roles-matrix` 82/82, `swc-entities-boot` 2/2.
  - **`evaluations-contract`**: 0/31 en la primera ronda por este cambio (arma el módulo a mano y le faltaba `MeetingRecipientsService`). Con el proveedor agregado, 31/31 en tres corridas.
  - **`meetings-next`**: **NO VERIFICADA** (0/17 en las dos rondas): aborta porque falta `E2E_TEST_ACCOUNTS_PASSWORD`.
  - **Suite E2E completa**: **NO EJECUTADO**; la corre la usuaria.
  - **ESLint**: sin problemas nuevos; `user.typeorm.repository.ts` (14 errores) y `meetings.controller.spec.ts` (1 aviso) quedan igual que en `dev`.
- **Mutaciones** (unitarias: 104 pruebas de 3 specs; E2E: 13 de `meeting-recipients`; todas revertidas editando, con el diff idéntico al anterior):

  | # | Mutación | Unitaria que falla | E2E que falla | Unitarias | E2E |
  |---|---|---|---|---|---|
  | M1 | Valor por defecto con 6 y 7 | `findAssignedEvaluatorsForVersions sin estados consulta solo ASIGNADO (6)` | C2 y C5 | 1 failed, 103 passed | 2 failed, 11 passed |
  | M2 | Quitar el 7 de `pending-protocols` | `una sola consulta para todas las versiones, con los estados 6 y 7…` | P1 | 1 failed, 103 passed | 1 failed, 12 passed |
  | M3 | Aceptar 26 y 27 | la misma de M2 | P1 | 1 failed, 103 passed | 1 failed, 12 passed |
  | M4 | Comparar propuestas vigentes en vez del estado 16 | `estado 16 → riskDiscrepancy true` y la de M2 | P3 | 2 failed, 102 passed | 1 failed, 12 passed |
  | M5 | Agregar `SECRETARIA` a los roles | `pide solo los roles PRESIDENTE y EVALUADOR (la Secretaría no)` | C1 | 1 failed, 103 passed | 1 failed, 12 passed |
  | M6 | Quitar la unión del segundo grupo | `une los dos grupos sin repetidos…` | C2 y C5 | 1 failed, 103 passed | 2 failed, 11 passed |
  | M7 | Quitar la deduplicación de convocados | la misma de M6 | C5 | 1 failed, 103 passed | 1 failed, 12 passed |
  | M8 | Quitar la deduplicación de `evaluators` | `persona repetida → una entrada…` | P1 | 1 failed, 103 passed | 1 failed, 12 passed |
- **Notas**:
  - Archivos modificados fuera de la lista inicial: `test/real-db-evaluations.e2e-spec.ts` (claves del contrato y `roleCodes` en un mock) y `test/evaluations-contract.e2e-spec.ts` (proveedor nuevo). `unscheduled-protocols-alert.service.spec.ts` y `test/meetings*.e2e-spec.ts` no hicieron falta.
  - `CreateMeetingUseCase` recibe `MeetingRecipientsService` en lugar de `IUserRepository`; no le quedaba otro uso.

### Task TSK-SEC-01 - [ ] PENDIENTE
- **ID Único**: `TSK-SEC-01`
- **Requisito Relacionado**: Seguridad transversal (DosDefenseMiddleware)
- **Descripción**:
  `DosDefenseMiddleware.extractIp` confía en `X-Forwarded-For` sin validar que el proxy emisor sea de confianza: un cliente externo puede evadir el rate limit y la lista negra rotando ese header libremente. Adicionalmente, `requestHistory` y `blacklist` son `Map` en memoria sin tope máximo de entradas ni TTL de expiración por inactividad; bajo un ataque con IPs inventadas el mapa crece sin límite. Correcciones a implementar en PR aparte (`fix/dos-defense-forwarded-for`): (a) configurar trust proxy explícito en `main.ts`/Express y usar `req.ip` en lugar de leer `X-Forwarded-For` directamente; (b) añadir tope de tamaño al mapa o expiración activa de entradas inactivas. Descubierto durante PR-M2 (workaround de tests: `x-forwarded-for: 10.0.0.1`); no tocado aquí.
- **Archivos Afectados**: `src/shared/middleware/dos-defense.middleware.ts` (MODIFICAR), `src/main.ts` (MODIFICAR)
- **Dependencias**: ninguna

### Task TSK-SEC-02 - [x] HECHO (rama `feat/dos-allowlist-cf-connecting-ip`, commit `be084cb`)
- **ID Único**: `TSK-SEC-02`
- **Requisito Relacionado**: ISO/IEC 25010 — soporte a pruebas de carga detrás de Cloudflare Tunnel (complementa `DOS_ALLOWLIST_IPS` de PR #164).
- **Descripción**:
  La allowlist introducida en PR #164 compara contra `req.socket.remoteAddress` para no heredar la debilidad de `extractIp` (TSK-SEC-01). En producción la API corre solo detrás de Cloudflare Tunnel (contenedor `cloudflared`, red docker `edge`) sin puerto publicado al host: el socket siempre muestra la IP interna del túnel (p. ej. `172.19.0.3`), nunca la IP pública real del cliente — la allowlist así configurada no es utilizable sin reabrir un hueco grave. Se añade una fuente adicional segura para la allowlist: el header `CF-Connecting-IP`, que Cloudflare pone en el borde y que un cliente externo no puede inyectar antes de ese borde porque no existe otro camino de entrada al servicio. El PASO 0 del middleware ahora usa `extractCloudflareIp(req) ?? extractSocketIp(req)` solo para la comparación de la allowlist; `extractIp()`, blacklist y rate limit siguen intactos. TSK-SEC-01 **no se cierra**.
- **Archivos Afectados**:
  - `src/shared/middleware/dos-defense.middleware.ts` (MODIFICAR)
  - `src/shared/middleware/dos-defense.middleware.spec.ts` (MODIFICAR)
- **Dependencias**: ninguna
- **Hecho cuando**: `npx jest src/shared/middleware/dos-defense.middleware.spec.ts` verde, al menos una E2E sanity que use `x-forwarded-for` como workaround de TSK-SEC-01 no regresa, mutaciones detectables.
- **Resultados medidos**:
  - **Unitarias (`dos-defense.middleware.spec.ts`)**: `Tests: 19 passed, 19 total` (13 previas + 6 nuevas de Cloudflare Tunnel, reforzada la de "CF inválido" con `audit.createLog`).
  - **Unitarias totales del repo**: `Test Suites: 105 passed, 105 total | Tests: 1802 passed, 1802 total` (antes 1796, +6 nuevas).
  - **E2E sanity (`test/active-assignments.e2e-spec.ts`, `--runInBand --forceExit`)**: `Tests: 15 passed, 15 total` (12.08 s). Esta suite usa `x-forwarded-for: TEST_AA_IP` activamente — sin regresión.
  - **Mutaciones**:

    | # | Mutación aplicada | Prueba(s) que falló(aron) | Resultado jest |
    |---|---|---|---|
    | A | Comentar lookup de `cf-connecting-ip` en PASO 0 (solo socket) | `CF-Connecting-IP=10.0.0.5 con socket=172.19.0.3 → exento` + `audita IP_ALLOWLISTED con la IP del header…` | 2 failed, 17 passed |
    | B | `extractCloudflareIp`: aceptar cualquier string sin `net.isIP` | `CF-Connecting-IP inválido (no es IP) y socket=10.0.0.5 → exento por fallback al socket y audita con la IP del socket` | 1 failed, 18 passed |
    | C | PASO 0 usa `extractIp()` en vez de `extractCloudflareIp ?? extractSocketIp` | `atacante con X-Forwarded-For=10.0.0.5 pero remoteAddress distinto NO evade` + `CF=10.0.0.5 con socket=172.19.0.3 → exento` + `audita IP_ALLOWLISTED con la IP del header` | 3 failed, 16 passed |

    Las tres se revirtieron editando. Base post-reversión: `Tests: 19 passed, 19 total`.
  - **Verificación final**: `npx tsc --noEmit` solo arrastra 2 errores preexistentes en `test/reception-checklist-version.e2e-spec.ts:328` (idénticos en `dev`, ajenos al cambio). `npx prettier --write` sobre los 2 archivos tocados. `npx eslint` sobre los mismos: `exit 0`.
- **Notas**:
  - Esta tarea **no corrige** TSK-SEC-01: `extractIp()` sigue leyendo `x-forwarded-for`. Es una mitigación acotada a la allowlist.
  - Con la rama mergeada: definir en el `.env` del VPS `DOS_ALLOWLIST_IPS=<IP pública real>` y JMeter/K6 desde esa IP saltará el rate limit detrás del túnel; cualquier otra IP sigue limitada.
