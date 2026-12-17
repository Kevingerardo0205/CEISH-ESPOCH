# Plan de Arquitectura y Diseño Técnico Brownfield: Flujo 003 — Convocatorias a Pleno, Subsanaciones y Seguimiento Post-Aprobación

**Código de Especificación:** `specs/003-flujo-mvp/spec.md` (v1.4.1)  
**Ubicación del Plan:** `specs/003-flujo-mvp/plan.md`  
**Estado:** Aprobado para Planificación Técnica  
**Documentos de Referencia:** `docs/doc_base/constitution_v2.md`, `specs/003-flujo-mvp/reconciliation.md`, `AGENTS.md`, `GEMINI.md`  
**Tipo de Plan:** PLAN DELTA (Evolución de Sistema Brownfield con Arquitectura Hexagonal y DDD)

---

## 1. Arquitectura Afectada

El Sprint 003 impacta a 6 bounded contexts interconectados bajo Arquitectura Hexagonal y DDD:
- `evaluations`: Convocatorias a sesiones del Pleno (`RF-09`), agendamiento clasificado en 4 secciones (Evaluaciones iniciales/subsanaciones vs. Informes de seguimiento), numeración atómica correlativa anual (`001-2026`) con estrategia Opción E (tabla `secuencias_convocatoria` + `UNIQUE` constraint + retry handler `23505`/`40001`), precedencia de 3 fechas normativas y generación del PDF oficial del Orden del Día.
- `reception`: Observaciones multilínea por requisito en checklist documental y despacho de notificación consolidada única de `plazo_subsanacion_documental_dias` días hábiles (`RF-13`).
- `protocols`: Modelado de checklist, cálculo de plazos de subsanación y metadatos de versiones.
- `resolutions`: Ciclo multiversión v1.0 ➔ v2.0 tras dictamen "Requiere Subsanación", congelamiento inmutable (🔒) de requisitos aprobados y plazo de `plazo_condicion_dias` días hábiles (`RF-14`).
- `follow-up`: Módulo de seguimiento post-aprobación (`RF-15`), pre-llenado de agenda sugerida editable por Presidencia, recepción de Informes de Inicio, Avances periódicos (Anexo 18) y Cierre Final (Anexo 8), elevación a Pleno y auditoría de 30 días de gracia.
- `notifications`: Plantillas HTML y envío de correos vía `IEmailServicePort`.

```text
src/
├── shared/
│   ├── utils/
│   │   ├── pdf-generator.service.ts         # [MODIFICAR] Plantilla Orden del Día clasificado
│   │   └── deadline-calculator.service.ts   # [REUTILIZAR] Cálculo de `plazo_subsanacion_documental_dias` y `plazo_condicion_dias` días hábiles
│   └── enums/
│       └── agenda-section.enum.ts           # [CREAR] Enumerador de secciones del Orden del Día
└── modules/
    ├── evaluations/
    │   ├── domain/
    │   │   ├── value-objects/
    │   │   │   ├── meeting-number.vo.ts     # [REUTILIZAR] Formateo correlativo 001-2026
    │   │   │   └── meeting-dates.vo.ts      # [REUTILIZAR] Validación dura evalDate < meetingDate
    │   │   ├── ports/
    │   │   │   ├── meeting-repository.port.ts # [MODIFICAR] Soporte de items de seguimiento
    │   │   │   └── meeting-pdf-generator.port.ts # [ADAPTAR] Firma de generación de PDF
    │   │   └── entities/
    │   │       ├── meeting.entity.ts        # [MODIFICAR] Entidad de dominio Convocatoria
    │   │       └── meeting-protocol.entity.ts # [MODIFICAR] Agendamiento con discriminador de tipo
    │   ├── application/
    │   │   ├── dtos/
    │   │   │   ├── create-meeting.dto.ts    # [MODIFICAR] Soporte para followUpReportIds
    │   │   │   └── calculate-eval-date.dto.ts # [MODIFICAR – pendiente de código] Pre-cálculo de fecha de entrega: +2 días hábiles tras la reunión a las 12:00 ECT
    │   │   └── services/
    │   │       ├── create-meeting.use-case.ts # [MODIFICAR] Inclusión de puntos de seguimiento
    │   │       └── calculate-meeting-dates.service.ts # [MODIFICAR – pendiente de código] Lógica de fecha de entrega: +2 días hábiles tras la reunión a las 12:00 ECT
    │   └── infrastructure/
    │       ├── database/entities/
    │       │   ├── convocatoria.orm-entity.ts # [REUTILIZAR] Mapeo a evaluacion.convocatorias
    │       │   ├── convocatoria-protocolo.orm-entity.ts # [MODIFICAR] Mapeo a tipo_punto e informe_id
    │       │   └── lugar.orm-entity.ts      # [REUTILIZAR] Mapeo a evaluacion.lugares
    │       ├── repositories/
    │       │   └── meeting-typeorm.repository.ts # [MODIFICAR] Transacción SERIALIZABLE clasificada
    │       └── controllers/
    │           └── meetings.controller.ts   # [REUTILIZAR / ADAPTAR] Endpoint /api/evaluations/meetings
    ├── reception/
    │   ├── application/
    │   │   ├── dtos/
    │   │   │   └── validate-document.dto.ts # [REUTILIZAR] Soporta observations multilínea
    │   │   └── services/
    │   │       └── reception.service.ts     # [REUTILIZAR / VERIFICAR] Consolidación de observaciones (`plazo_subsanacion_documental_dias`)
    │   └── infrastructure/
    │       └── controllers/
    │           └── reception.controller.ts  # [REUTILIZAR] Endpoint /api/reception/protocols/:id/finalize
    ├── resolutions/
    │   ├── application/
    │   │   └── services/
    │   │       └── resolutions.service.ts   # [REUTILIZAR / VERIFICAR] Creación de v2.0 con `plazo_condicion_dias` días hábiles
    │   └── infrastructure/
    │       └── controllers/
    │           └── resolutions.controller.ts # [REUTILIZAR] Endpoint /api/resolutions
    └── follow-up/                           # [DELTA REAL BROWNFIELD: Implementación del módulo]
        ├── domain/
        │   ├── entities/
        │   │   ├── deliverable-schedule.entity.ts # [CREAR] Agenda de entregables
        │   │   └── deliverable-report.entity.ts   # [CREAR] Informes presentados
        │   ├── enums/
        │   │   ├── milestone-type.enum.ts         # [CREAR] Tipos de hito (INICIO, AVANCE, FIN)
        │   │   └── deliverable-status.enum.ts     # [CREAR] Estados (PENDIENTE, ENTREGADO, VENCIDO)
        │   └── ports/
        │       └── follow-up-repository.port.ts   # [CREAR] Puerto de persistencia de seguimiento
        ├── application/
        │   ├── dtos/
        │   │   ├── configure-schedule.dto.ts      # [CREAR] DTO de personalización Presidencia
        │   │   ├── submit-report.dto.ts           # [CREAR] DTO de entrega Anexo 18 / Anexo 8
        │   │   └── schedule-response.dto.ts       # [CREAR] DTO de salida
        │   ├── services/
        │   │   ├── generate-schedule.use-case.ts  # [CREAR] Pre-cálculo sugerido post-aprobación
        │   │   ├── update-schedule.use-case.ts    # [CREAR] Ajuste manual Presidencia
        │   │   ├── process-deliverable.use-case.ts # [CREAR] Registro y marcado para Pleno
        │   │   └── audit-deliverable-grace.service.ts # [CREAR] Cron de alertas y 30 días de gracia
        │   └── mappers/
        │       └── follow-up.mapper.ts            # [CREAR] Mapeador de Dominio <-> ORM <-> DTO
        └── infrastructure/
            ├── database/entities/
            │   ├── agenda-entregable.orm-entity.ts # [CREAR] Mapeo a seguimiento.agenda_entregables
            │   └── informe-seguimiento.orm-entity.ts # [CREAR] Mapeo a seguimiento.informes_seguimiento
            ├── repositories/
            │   └── follow-up-typeorm.repository.ts # [CREAR] Implementación TypeORM
            └── controllers/
                └── follow-up.controller.ts        # [CREAR] Controlador REST /api/follow-up
```

---

## 2. Flujo Actual (As-Is)

1. **Convocatorias (`RF-09`)**:
   - `MeetingsController` y `CreateMeetingUseCase` crean sesiones asignando número correlativo `001-2026` mediante transacción `SERIALIZABLE` y validan `fecha_entrega_evaluacion > fecha_reunion` (entrega DESPUÉS de la reunión, +2 días hábiles a las 12:00 ECT según RF-09.1). **Nota:** el código actual implementa la regla vieja (`<` y jueves previo); pendiente de PR de código.
   - Sin embargo, el endpoint únicamente recibe una lista plana de IDs de protocolos (`protocolVersionIds`) y no distingue si el protocolo entra para dictamen ético inicial, subsanación, o conocimiento de un informe de seguimiento (Inicio, Avance, Cierre).
   - El PDF generado no segmenta el Orden del Día en las 4 secciones normativas reglamentarias.
2. **Observaciones Multilínea (`RF-13`)**:
   - La tabla `public.protocolo_requisitos` y `recepcion.validaciones_documento` ya disponen de la columna `observaciones text`.
   - `ReceptionService.finalizarRevision` compila las observaciones en la notificación de faltantes/observados calculando el plazo hábil.
3. **Ciclo Multiversión (`RF-14`)**:
   - `ResolutionsService.createResolution()` genera la nueva versión `numero_version + 1` en `evaluacion.versiones_protocolo` al emitir resolución de "Requiere Subsanación", congela los requisitos aprobados y asigna `plazo_condicion_dias` días hábiles (inicial 30).
4. **Seguimiento Post-Aprobación (`RF-15`)**:
   - El módulo `src/modules/follow-up/` se encuentra como scaffolding vacío. No existen tablas en PostgreSQL para `seguimiento.agenda_entregables` ni `seguimiento.informes_seguimiento`.
   - La entrega de Informes de Inicio, Avance (Anexo 18) y Cierre Final (Anexo 8) no se procesa de forma estructurada ni se conecta con la bandeja de convocatorias de la Secretaría.

---

## 3. Flujo Objetivo (To-Be Delta)

### 3.1 Diagrama de Secuencia: Agendamiento de Convocatoria con Orden del Día Clasificado (RF-09 & RF-15)

```mermaid
sequenceDiagram
    autonumber
    actor Sec as Secretaría
    participant Ctrl as MeetingsController
    participant UC as CreateMeetingUseCase
    participant FollowUpRepo as FollowUpRepository
    participant Repo as MeetingTypeOrmRepository
    participant PdfSvc as PdfGeneratorService
    participant Notif as NotificationsDispatcher
    actor Pleno as Miembros del Pleno

    Sec->>Ctrl: POST /api/evaluations/meetings (datos sesión, protocolVersionIds, followUpReportIds)
    Ctrl->>UC: execute(CreateMeetingDto)
    UC->>UC: Validar precedencia: evalSubmissionDeadline < meetingDate [EARS 2]
    UC->>FollowUpRepo: Validar que informes de seguimiento estén en estado 'PRESENTADO'
    UC->>Repo: saveMeetingWithAtomicNumber(params) [SERIALIZABLE]
    Note over Repo: 1. Bloqueo FOR UPDATE sobre max correlativo del año (001-2026)<br/>2. Guardar Convocatoria<br/>3. Guardar items clasificados (Sección II Dictamen vs Sección III Seguimiento)
    UC->>PdfSvc: generateStructuredAgendaPdf(meetingId) [EARS 3]
    Note over PdfSvc: Genera PDF con Secciones I (Acta), II (Dictamen), III (Seguimiento Inicio/Avance/Fin), IV (Varios)
    UC->>Notif: sendMeetingNotification(meetingId, agendaPdfUrl) [EARS 4]
    Notif-->>Pleno: Correo con Orden del Día estructurado y fecha límite de evaluación
    Ctrl-->>Sec: 201 Created (Detalle de Convocatoria, 001-2026, PDF URL, warnings)
```

### 3.2 Diagrama de Secuencia: Carga de Entregables de Seguimiento y Elevación a Pleno (RF-15)

```mermaid
sequenceDiagram
    autonumber
    actor Inv as Investigador Principal
    participant FollowCtrl as FollowUpController
    participant SubmitUC as ProcessDeliverableReportUseCase
    participant FollowRepo as FollowUpRepository
    participant Secr as Secretaría

    Inv->>FollowCtrl: POST /api/follow-up/protocols/:id/deliverables/:delId/submit (PDF Anexo 18 / Anexo 8)
    FollowCtrl->>SubmitUC: execute(SubmitReportDto)
    SubmitUC->>FollowRepo: Guardar informe en 'informes_seguimiento'
    SubmitUC->>FollowRepo: Actualizar entregable a 'ENTREGADO' y desactivar periodo de gracia
    SubmitUC->>FollowRepo: Marcar entregable como 'DISPONIBLE_PARA_PLENO'
    FollowCtrl-->>Inv: 200 OK (Constancia de entrega)
    Note over Secr: La Secretaría visualiza el entregable listo para ser incluido en la Sección III de la próxima Convocatoria
```

---

## 4. Clasificación de Componentes Brownfield

### Matriz de Decisiones: REUTILIZAR / MODIFICAR / ADAPTAR / CREAR

| Componente / Archivo | Clasificación | Responsabilidad Actual | Cambio Requerido / Motivo |
|---|---|---|---|
| `src/modules/evaluations/domain/value-objects/meeting-number.vo.ts` | **REUTILIZAR** | Formateo y validación de `001-2026`. | Ninguno. Totalmente probado y conforme a spec. |
| `src/modules/evaluations/domain/value-objects/meeting-dates.vo.ts` | **MODIFICAR (pendiente de código)** | Validación dura `fecha_entrega_evaluacion > fecha_reunion` (entrega DESPUÉS de la reunión). | Cambiar validación: regla actual es `<` (vieja); nueva regla es `>`. Pendiente PR de código. |
| `src/modules/evaluations/application/services/calculate-meeting-dates.service.ts` | **MODIFICAR (pendiente de código)** | Auto-cálculo de `fecha_entrega_evaluacion` como +2 días hábiles tras la reunión a las 12:00 ECT (America/Guayaquil). | Reemplazar lógica de "jueves previo a las 23:59:59"; nueva regla: `fecha_reunion + entrega_evaluacion_dias_habiles_tras_reunion` días hábiles a `entrega_evaluacion_hora_corte`. Pendiente PR de código. |
| `src/modules/evaluations/domain/ports/meeting-repository.port.ts` | **MODIFICAR** | Define contrato de persistencia de convocatorias. | Extender la interfaz `CreateMeetingParams` para incluir `followUpReportIds: number[]` opcionales. |
| `src/modules/evaluations/application/dtos/create-meeting.dto.ts` | **MODIFICAR** | DTO de entrada para agendamiento. | Añadir validación para `followUpReportIds` (array de enteros opcional). |
| `src/modules/evaluations/application/services/create-meeting.use-case.ts` | **MODIFICAR** | Orquestación de creación de convocatoria. | Procesar tanto protocolos de evaluación (Sección II) como reportes de seguimiento (Sección III). |
| `src/modules/evaluations/infrastructure/database/entities/convocatoria-protocolo.orm-entity.ts` | **MODIFICAR** | Mapea ítems de agenda a la convocatoria. | Añadir columnas `tipo_punto_agenda` (Enum) e `informe_seguimiento_id` (FK nullable). |
| `src/modules/evaluations/infrastructure/repositories/meeting-typeorm.repository.ts` | **MODIFICAR** | Persistencia TypeORM con `SERIALIZABLE`. | Persistir items clasificados de evaluación y de seguimiento en la misma transacción atómica. |
| `src/shared/utils/pdf-generator.service.ts` | **MODIFICAR** | Generación de PDFs del sistema. | Añadir método `generateMeetingAgendaPdf()` estructurado en las 4 secciones normativas. |
| `src/modules/reception/application/services/reception.service.ts` | **REUTILIZAR / VERIFICAR** | Recepción y auditoría de checklist. | Validar que el despacho de correo consolidado incluya lista estructurada y `plazo_subsanacion_documental_dias` días hábiles. |
| `src/modules/resolutions/application/services/resolutions.service.ts` | **REUTILIZAR / VERIFICAR** | Emisión de resolución y generación v2.0. | Confirmar congelamiento inmutable (🔒) de aprobados y `plazo_condicion_dias` días hábiles. |
| `src/modules/follow-up/` (Todo el submódulo) | **CREAR** | Scaffolding vacío. | Implementar entidades de dominio, DTOs, Use Cases, entidades ORM y controlador para RF-15. |

---

## 5. Cambios Detallados por Capa

### 5.1 Cambios de Dominio

#### 1. Enumeradores y Value Objects
- **`src/shared/enums/agenda-section.enum.ts`** [CREAR]:
  ```typescript
  export enum AgendaSectionType {
    ACTA_ANTERIOR = 'ACTA_ANTERIOR',             // Sección I
    EVALUACION_DICTAMEN = 'EVALUACION_DICTAMEN',   // Sección II
    SEGUIMIENTO_INFORMES = 'SEGUIMIENTO_INFORMES', // Sección III (Inicio, Avance Anexo 18, Fin Anexo 8)
    ASUNTOS_VARIOS = 'ASUNTOS_VARIOS',             // Sección IV
  }
  
  export enum AgendaItemType {
    EVALUACION_INICIAL = 'EVALUACION_INICIAL',
    SUBSANACION = 'SUBSANACION',
    INFORME_INICIO = 'INFORME_INICIO',
    INFORME_AVANCE = 'INFORME_AVANCE',
    INFORME_FIN = 'INFORME_FIN',
  }
  ```

- **`src/modules/follow-up/domain/enums/follow-up-enums.ts`** [CREAR]:
  ```typescript
  export enum DeliverableMilestoneType {
    INFORME_INICIO = 'INFORME_INICIO',
    INFORME_AVANCE_TRIMESTRAL = 'INFORME_AVANCE_TRIMESTRAL',
    INFORME_AVANCE_SEMESTRAL = 'INFORME_AVANCE_SEMESTRAL',
    INFORME_AVANCE_ANUAL = 'INFORME_AVANCE_ANUAL',
    RENOVACION_AVAL = 'RENOVACION_AVAL',
    INFORME_FINAL_CIERRE = 'INFORME_FINAL_CIERRE',
  }

  export enum DeliverableStatus {
    PENDIENTE = 'PENDIENTE',
    PRESENTADO = 'PRESENTADO',
    APROBADO_PLENO = 'APROBADO_PLENO',
    OBSERVADO_PLENO = 'OBSERVADO_PLENO',
    VENCIDO = 'VENCIDO',
    SUSPENDIDO = 'SUSPENDIDO',
  }
  ```

#### 2. Entidades de Dominio
- **`src/modules/follow-up/domain/entities/deliverable-schedule.entity.ts`** [CREAR]:
  - Representa cada hito programado en la agenda de entregables post-aprobación.
- **`src/modules/follow-up/domain/entities/deliverable-report.entity.ts`** [CREAR]:
  - Representa el informe cargado formalmente por el Investigador (Anexo 18 o Anexo 8).

#### 3. Puertos de Dominio
- **`src/modules/follow-up/domain/ports/follow-up-repository.port.ts`** [CREAR]:
  - Define contratos para `saveSchedule()`, `getScheduleByProtocolId()`, `submitReport()`, `findPendingAlerts()`, `findExpiredGraceDeliverables()`.

---

### 5.2 Cambios de Aplicación

#### 1. Casos de Uso y Servicios
- **`src/modules/evaluations/application/services/create-meeting.use-case.ts`** [MODIFICAR]:
  - Recibe `CreateMeetingParams` con `protocolVersionIds` y `followUpReportIds`.
  - Coordina la creación transaccional serializable y solicita al generador de PDF el Orden del Día estructurado en 4 secciones.
- **`src/modules/follow-up/application/services/generate-schedule.use-case.ts`** [CREAR]:
  - Pre-calcula la agenda al emitirse la resolución de aprobación:
    - Inicio: +30 días calendario.
    - Avances periódicos: cada 6 o 12 meses según duración.
    - Cierre Final (Anexo 8): duración + 60 días.
    - Renovación de aval: vencimiento - 60 días.
- **`src/modules/follow-up/application/services/update-schedule.use-case.ts`** [CREAR]:
  - Permite a la Presidencia ajustar fechas límites o añadir hitos antes de la emisión final.
- **`src/modules/follow-up/application/services/process-deliverable.use-case.ts`** [CREAR]:
  - Procesa la carga de archivos PDF del Investigador, valida formato Anexo 18/Anexo 8, actualiza el estado a `PRESENTADO` y lo habilita para agendamiento en Pleno.
- **`src/modules/follow-up/application/services/audit-deliverable-grace.service.ts`** [CREAR]:
  - Cron ejecutado periódicamente que detecta fechas superadas, activa contador de 30 días de gracia, cambia a `SUSPENDIDO` y notifica a Secretaría y Presidencia.

#### 2. DTOs de Aplicación
- **`src/modules/evaluations/application/dtos/create-meeting.dto.ts`** [MODIFICAR]:
  - Añadir campo `@IsOptional() @IsArray() @IsInt({ each: true }) followUpReportIds?: number[]`.
- **`src/modules/follow-up/application/dtos/configure-schedule.dto.ts`** [CREAR]:
  - DTO para recibir ajustes manuales de Presidencia.
- **`src/modules/follow-up/application/dtos/submit-report.dto.ts`** [CREAR]:
  - DTO multipart para recibir metadatos y buffer del Anexo 18 / Anexo 8.

---

### 5.3 Cambios de Infraestructura y Base de Datos

#### 1. Entidades ORM TypeORM y Esquemas PostgreSQL
- **Esquema `evaluacion`**:
  - `evaluacion.convocatorias`: [REUTILIZAR] (`id`, `numero_convocatoria`, `anio_lectivo`, `tipo_session`, `fecha_reunion`, `fecha_entrega_evaluacion`, `lugar_id`, `estado`, `orden_dia_pdf_path`).
  - `evaluacion.convocatoria_protocolos`: [MODIFICAR]
    - Añadir columna `tipo_punto_agenda varchar(50) DEFAULT 'EVALUACION_INICIAL'`.
    - Añadir columna `informe_seguimiento_id integer NULL REFERENCES seguimiento.informes_seguimiento(id)`.
- **Esquema `seguimiento`** [NUEVAS TABLAS]:
  - `seguimiento.agenda_entregables`:
    - `id serial PRIMARY KEY`,
    - `protocolo_id integer NOT NULL REFERENCES public.protocolos(id)`,
    - `tipo_hito varchar(50) NOT NULL`,
    - `nombre_hito varchar(255) NOT NULL`,
    - `fecha_vencimiento timestamptz NOT NULL`,
    - `tipo_documento_requerido varchar(50) NOT NULL`, // 'ANEXO_18' | 'ANEXO_8'
    - `estado varchar(50) NOT NULL DEFAULT 'PENDIENTE'`,
    - `es_personalizado_presidencia boolean DEFAULT false`,
    - `inicio_periodo_gracia timestamptz NULL`,
    - `fin_periodo_gracia timestamptz NULL`,
    - `created_at timestamptz DEFAULT NOW()`,
    - `updated_at timestamptz DEFAULT NOW()`.
  - `seguimiento.informes_seguimiento`:
    - `id serial PRIMARY KEY`,
    - `agenda_entregable_id integer NOT NULL REFERENCES seguimiento.agenda_entregables(id)`,
    - `protocolo_id integer NOT NULL REFERENCES public.protocolos(id)`,
    - `tipo_informe varchar(50) NOT NULL`, // 'INFORME_INICIO' | 'INFORME_AVANCE' | 'INFORME_FIN'
    - `documento_id integer NOT NULL REFERENCES public.documentos(id)`,
    - `presentado_por_user_id integer NOT NULL REFERENCES catalogos.usuarios(id)`,
    - `fecha_presentacion timestamptz DEFAULT NOW()`,
    - `estado_dictamen_pleno varchar(50) NULL`, // 'APROBADO', 'OBSERVADO', 'CONVALIDADO'
    - `dictamen_fecha timestamptz NULL`,
    - `observaciones text NULL`,
    - `created_at timestamptz DEFAULT NOW()`,
    - `updated_at timestamptz DEFAULT NOW()`.

#### 2. Repositorios y Adaptadores
- **`src/modules/evaluations/infrastructure/repositories/meeting-typeorm.repository.ts`** [MODIFICAR]:
  - Adaptar la transacción `SERIALIZABLE` para registrar `ConvocatoriaProtocoloOrmEntity` con sus respectivos tipos de punto (Evaluación vs. Seguimiento).
- **`src/modules/follow-up/infrastructure/repositories/follow-up-typeorm.repository.ts`** [CREAR]:
  - Implementa `IFollowUpRepositoryPort` utilizando repositorios TypeORM inyectados para `AgendaEntregableOrmEntity` e `InformeSeguimientoOrmEntity`.

#### 3. Controladores REST
- **`src/modules/evaluations/infrastructure/controllers/meetings.controller.ts`** [REUTILIZAR / ADAPTAR]:
  - Endpoint `POST /api/evaluations/meetings` ya existente; recibe el DTO ampliado.
- **`src/modules/follow-up/infrastructure/controllers/follow-up.controller.ts`** [CREAR]:
  - `GET /api/follow-up/protocols/:id/schedule` (Consulta de agenda).
  - `PUT /api/follow-up/protocols/:id/schedule` (Personalización por Presidencia).
  - `POST /api/follow-up/protocols/:id/deliverables/:deliverableId/submit` (Carga de Anexo 18 / Anexo 8).
  - `GET /api/follow-up/pending-meetings-review` (Bandeja para que Secretaría seleccione entregables a agendar en Pleno).

---

## 6. Cambios de Presentación y Notificaciones

1. **Formateo de Versión en Respuestas (`vX.0`)**:
   - En la base de datos se mantiene `numero_version` entero (`1`, `2`, `3`).
   - En mappers y DTOs de salida se proyecta siempre como `v${versionNumber}.0` (ej. `v1.0`, `v2.0`).
2. **Plantilla PDF del Orden del Día**:
   - Genera documento PDF con encabezado oficial ESPOCH / CEISH, correlativo `001-2026`, lugar y fecha, estructurado en:
     - **I. Lectura y Aprobación del Acta Anterior**.
     - **II. Evaluación Ética y Dictamen de Protocolos de Investigación** (Código, Versión, Título, Investigador).
     - **III. Conocimiento y Pronunciamiento de Informes de Seguimiento** (Código, Título, Tipo de Informe: Inicio / Avance Anexo 18 / Cierre Anexo 8).
     - **IV. Asuntos Varios**.
3. **Notificaciones Consolidadas de Observaciones (RF-13)**:
   - Envío de un correo único al Investigador con lista formateada (Requisito + Observación), fecha límite según `plazo_subsanacion_documental_dias` y enlace directo (`/reception/protocols/:id/remedy`).

---

## 7. Cambios de API REST

| Método | Ruta | Guard / Permisos | Request DTO | Response HTTP | Requisito |
|---|---|---|---|---|---|
| `POST` | `/api/evaluations/meetings/calculate-eval-date` | `JwtAuthGuard` | `CalculateEvalDateDto` | `200 OK` (+2 días hábiles tras la reunión a las 12:00 ECT) | RF-09.1 |
| `POST` | `/api/evaluations/meetings` | `JwtAuthGuard`, `RolesGuard('SECRETARIA', 'ADMIN')` | `CreateMeetingDto` | `201 Created` (`001-2026`, PDF URL, warnings) | RF-09.1, RF-09.2 |
| `GET` | `/api/evaluations/meetings/:id` | `JwtAuthGuard` | N/A | `200 OK` (Convocatoria con 4 secciones; cada ítem trae `convocatoriaProtocoloId`, v1.7.45, TSK-016-SG09b) | RF-09.2 |
| `POST` | `/api/reception/protocols/:id/finalize` | `JwtAuthGuard`, `RolesGuard('SECRETARIA')` | `FinalizeReviewDto` | `200 OK` (Correo consolidado `plazo_subsanacion_documental_dias`) | RF-13.1 |
| `POST` | `/api/resolutions` | `JwtAuthGuard`, `RolesGuard('PRESIDENTE')` | `CreateResolutionDto` | `201 Created` (v2.0 generada, 30d) | RF-14.1 |
| `GET` | `/api/follow-up/protocols/:id/schedule` | `JwtAuthGuard` | N/A | `200 OK` (Agenda de entregables) | RF-15.1 |
| `PUT` | `/api/follow-up/protocols/:id/schedule` | `JwtAuthGuard`, `RolesGuard('PRESIDENTE')` | `ConfigureScheduleDto` | `200 OK` (Agenda actualizada) | RF-15.1 |
| `POST` | `/api/follow-up/protocols/:id/deliverables/:delId/submit` | `JwtAuthGuard`, `RolesGuard('INVESTIGADOR')` | Multipart (PDF Anexo 18/8) | `200 OK` (Entregado / habilitado Pleno) | RF-15.1, RF-15.2 |
| `PATCH` | `/api/follow-up/meetings/:convocatoriaId/informes/:convocatoriaProtocoloId/pronunciamiento` | `JwtAuthGuard`, `RolesGuard('SECRETARIA')`, `PermissionsGuard(PLENO_RESULTADO_REGISTRAR)` | `RecordDeliverableVerdictDto` | `200 OK` (pronunciamiento registrado; v1.7.44, TSK-016-SG09; guarda `observaciones_pleno` desde v1.7.45, TSK-016-SG09b) | RF-15.3 |
| `GET` | `/api/follow-up/pending-meetings-review` | `JwtAuthGuard`, `RolesGuard('SECRETARIA')` | N/A | `200 OK` (Lista para Convocatoria) | RF-15.2 |

---

## 8. Estrategia de Pruebas (TDD)

Siguiendo el mandato de la Constitución (`npm test`, `npm run test:e2e`, `npm run lint`):

### 8.1 Pruebas Unitarias (`npm test`)
1. **Convocatorias (`evaluations`)**:
   - `meeting-dates.vo.spec.ts`: Validar error si `evalSubmissionDeadline <= meetingDate` (entrega debe ser DESPUÉS de la reunión).
   - `calculate-meeting-dates.service.spec.ts`: Validar cálculo de +2 días hábiles tras la reunión a las 12:00 ECT (America/Guayaquil), no "jueves previo".
   - `create-meeting.use-case.spec.ts`: Validar creación con items de evaluación (Sección II) y de seguimiento (Sección III), numeración `001-2026` y warnings si excede plazo normativo.
2. **Observaciones (`reception`)**:
   - `reception.service.spec.ts`: Validar que observaciones multilínea se consoliden en un solo payload para notificación con fecha límite según `plazo_subsanacion_documental_dias`.
3. **Ciclo Multiversión (`resolutions`)**:
   - `resolutions.service.spec.ts`: Validar que dictamen "Requiere Subsanación" incremente a v2.0, congele requisitos aprobados y compute `plazo_condicion_dias` días hábiles (inicial 30).
4. **Seguimiento (`follow-up`)**:
   - `generate-schedule.use-case.spec.ts`: Validar pre-cálculo sugerido para estudios de 12 y 24 meses.
   - `process-deliverable.use-case.spec.ts`: Validar recepción de Anexo 18 y cambio de estado a `PRESENTADO`.
   - `audit-deliverable-grace.service.spec.ts`: Validar cálculo de 30 días de gracia y cambio de estado a `SUSPENDIDO`.

### 8.2 Pruebas E2E (`npm run test:e2e`)
1. `meetings.e2e-spec.ts`:
   - Flujo completo de agendamiento con validación de correlativo atómico `001-2026`, inclusión de entregables de seguimiento en Sección III y verificación de rechazo HTTP 400 ante precedencia inválida.
2. `follow-up.e2e-spec.ts`:
   - Flujo de consulta de agenda, personalización por Presidencia, carga de Anexo 18 por Investigador y verificación en la bandeja de agendamiento de Secretaría.

---

## 9. Compatibilidad con Funcionalidades Existentes y No Regresión

1. **Preservación de Esquemas y Modelos**:
   - No se alteran claves primarias ni tipos existentes. `numero_version` permanece como `integer`.
   - Las convocatorias existentes mantienen total compatibilidad ya que `tipo_punto_agenda` posee valor por defecto `'EVALUACION_INICIAL'`.
2. **Aislamiento del Bounded Context `follow-up`**:
   - La creación del módulo `follow-up` no interfiere con el flujo de recepción ni evaluación inicial, sino que se engancha como consumidor post-resolución de aprobación.

---

## 10. Riesgos Técnicos y Mitigaciones

| Riesgo Técnico | Impacto | Mitigación Arquitectónica |
|---|---|---|
| **Concurrencia en Convocatorias** | Números duplicados (ej. dos `001-2026`). | Aislamiento transaccional `SERIALIZABLE` con bloqueo coercitivo `FOR UPDATE` en TypeORM `QueryRunner`. |
| **Pérdida de inmutabilidad en v2.0** | Investigador altera documentos ya aprobados. | Validación dura en `uploadDocument` y `createResolution` que bloquea la mutación de requisitos con estado `APROBADO` o `NO_APLICA`. |
| **Vencimiento inadvertido en Seguimiento** | Suspensión injustificada de investigaciones. | Cron automatizado con alertas preventivas por hito según RF-ALR (`alerta_offsets_dias` [7, 1] para hitos generales; `alerta_renovacion_offsets_dias` [90, 60, 15] para renovación) y periodo de gracia normativo de 30 días. |

---

## 11. Orden de Implementación y Dependencias entre Tareas

```mermaid
graph TD
    T01[Fase 1: Mapeo y DTOs Convocatorias Orden del Día] --> T02[Fase 2: Adaptación Use Case CreateMeeting]
    T02 --> T03[Fase 3: Plantilla PDF Orden del Día 4 Secciones]
    T03 --> T04[Fase 4: Verificación RF-13 Observaciones 15d]
    T04 --> T05[Fase 5: Verificación RF-14 Multiversión 30d]
    T05 --> T06[Fase 6: Migración DB seguimiento.agenda e informes]
    T06 --> T07[Fase 7: Dominio y Repositorios follow-up]
    T07 --> T08[Fase 8: Use Cases Pre-cálculo y Entrega Anexo 18/8]
    T08 --> T09[Fase 9: Cron Alertas y 30 Días de Gracia]
    T09 --> T10[Fase 10: Controlador REST follow-up]
    T10 --> T11[Fase 11: Pruebas E2E Convocatorias y Seguimiento]
    T11 --> T12[Fase 12: Verificación Constitucional npm test & lint]
```

---

## 12. Criterios de Finalización del Plan (Definition of Done)

1. Trazabilidad completa de los 4 requerimientos (`RF-09`, `RF-13`, `RF-14`, `RF-15`) hacia componentes reales del backend.
2. Clasificación rigurosa de cada componente existente o a crear (`REUTILIZAR`, `MODIFICAR`, `ADAPTAR`, `CREAR`).
3. Estructuración del Orden del Día en 4 secciones y elevación de Informes de Inicio, Avance y Fin a Pleno.
4. Estrategia TDD con pruebas unitarias y E2E definidas sin mocks en código productivo.
5. Cero modificaciones de código fuente durante la presente fase de planificación.

---

## 13. Secuencia de Pull Requests y Decisiones Técnicas de Implementación

### 13.1 Tabla de PRs

| PR | Rama | Spec / RF | Descripción | Estado |
|---|---|---|---|---|
| PR-A | `refactor/deadline-rules` | todos los plazos | Centralizar constantes de plazos en `src/shared/deadlines/deadline-rules.ts`. Sin cambio de valores en ejecución. Constantes LEGACY preservan valores de código cuando difieren del spec. | ✅ Mergeado (a8c3969) |
| PR-B1 | `feat/meeting-delivery-after-session` | RF-09.1, RF-12.7(b), RF-12.7(c) | Al crear convocatoria, sobrescribir `fecha_limite` en cada asignación activa (estado ASIGNADO) de los protocolos agendados con `ConvocatoriaOrmEntity.fechaEntregaEvaluacion` convertida a YYYY-MM-DD en ECT. Usa solo constantes de `deadline-rules.ts` (N=`ENTREGA_EVALUACION_DIAS_HABILES_TRAS_REUNION`, H=`ENTREGA_EVALUACION_HORA_CORTE`). Incluye aviso suave (TSK-002-N05): si `fecha_reunion` está a menos de `PLAZO_REVISION_OFICIO_DIAS` días hábiles de la `fecha_asignacion` activa más antigua de algún protocolo agendado, el response incluye advertencia no bloqueante. | ✅ Mergeado |
| PR-B2 | `feat/assignment-without-deadline` | RF-12.7(a), RF-12.7(e) | Eliminar la fijación de `fecha_limite` al asignar evaluadores — queda `null` ("Pendiente de convocatoria"). PR-B1 ya propaga la fecha al crear la convocatoria; PR-B2 elimina el plazo previo que el código ponía en la asignación. Exponer `assignedAt` y estado semántico en el response. Reasignación hereda `fechaEntregaEvaluacion` vigente. | ✅ Mergeado |
| PR-B3 | `fix/documental-subsanation-30d` | RF-07.1, RF-13, RF-09.1 | Cambiar plazo de subsanación documental de 15 a 30 días hábiles. Umbral `EVALUADOR_URGENTE_UMBRAL_DIAS` aplica solo cuando existe `fecha_limite` definida. Actualizar tests E2E afectados. | ✅ Mergeado |
| TSK-002-N44 | — | RF-12.7(b) | Propagar `fecha_limite_ts` al agendar (ruta canónica `meeting-typeorm.repository.ts:186-196`). Ver `specs/002-flujo-mvp/tasks.md`. | ✅ Mergeado |
| TSK-002-N41 | — | RF-12.7 | Correo individual al evaluador cuando el protocolo entra en convocatoria. Ver `specs/002-flujo-mvp/tasks.md`. | ✅ Mergeado |
| TSK-002-N42 | `feat/n42-filtrar-asignaciones-por-convocatoria` | RF-12.7 | Filtrar `my-assignments`/`peer-assignments` a asignaciones en convocatoria. Ver `specs/002-flujo-mvp/tasks.md`. | ✅ Mergeado |
| TSK-002-N43 | `feat/n43-guard-convocatoria-evaluador` | RF-12.7 | Guard 403 en endpoints del evaluador fuera de convocatoria. Ver `specs/002-flujo-mvp/tasks.md`. | ✅ Mergeado |
| TSK-002-N48 | `feat/n48-guard-submit-risk-convocatoria` | RF-12.7 | Guard 403 en `peer-assignments/:id/submit-risk` (caminos canónico y legacy). Ver `specs/002-flujo-mvp/tasks.md`. | ✅ Mergeado |
| TSK-002-N46 | — | RF-09.1 | Retiro de protocolo de convocatoria → asignaciones vuelven a "Pendiente de convocatoria". Ver `specs/002-flujo-mvp/tasks.md`. | 🔲 Pendiente |
| TSK-002-N45 | — | RF-12.7(e) | Lectores de plazo usan `fecha_limite_ts`; hora en correo de VENCIMIENTO. Ver `specs/002-flujo-mvp/tasks.md`. | 🔲 Pendiente |
| PR-C1 | `feat/system-params` | RF-CAL | Tabla `sistema.parametros_sistema` (TSK-015-N03) y lectura de constantes de `deadline-rules.ts` desde BD con fallback al valor hardcodeado. | ✅ Mergeado |
| PR-C2 | `feat/system-params-followup` | RF-CAL, RF-14.1 | Cablear `plazo_condicion_dias` (TSK-015-N05 C2): semilla, `getCondicionDias()` en `ProtocolDeadlineService`, wiring en `resolutions.service` y `evaluations.service`. Corregir comentario de `PLAZO_REVISION_OFICIO_DIAS`. Actualizar spec N03/N05. | ✅ Mergeado |
| PR-C3 | `feat/convocatoria-params` | RF-09.1 | Copia de parámetros de entrega a la convocatoria (TSK-009-N04, migración). | ✅ Mergeado |
| PR-C4 | `feat/deadline-warnings` | RF-09.1 | Advertencia de plazo normativo al crear convocatoria (TSK-009-N06). TSK-002-N03 movida a PR-C5 (requiere `@nestjs/schedule` no instalado). | 🔨 En progreso |
| PR-T1 | `test/e2e-cleanup-hygiene` | — | Higiene de tests E2E (TSK-009-N07): corregir orden de DELETE en `afterAll`/`beforeAll` y añadir `try/finally` en 6a/6b de `real-db-evaluations.e2e-spec.ts` para que `COUNT(evaluacion.convocatorias)` sea estable por corrida. | ✅ Mergeado |
| PR-C5 | `feat/deadline-alerts` | RF-12.7(d) | Alerta diaria de protocolos con pares sin convocatoria (TSK-002-N03): cron `@nestjs/schedule` a las 08:00 ECT, parámetros `dias_max_sin_convocatoria` y `dias_alerta_normativo_sin_convocatoria`, migración 1850. | ✅ Mergeado |
| PR-X1 | `feat/meeting-notification-email` | RF-09.1 (EARS 4) | Paridad /meetings: notificación por correo con PDF al crear convocatoria (TSK-009-N08). Fire-and-forget post-commit. | ✅ Mergeado |
| PR-X2 | `feat/pdf-adapter-safe-update` | RF-09.1 (integridad) | `generateAgendaPdf`: reemplazar `save(meeting)` por `update(id, { ordenDiaPdfPath })` parcial para evitar reinserción de fila borrada y pérdida de actualizaciones concurrentes. Cita `meeting-pdf-generator.adapter.ts:24-27` y `82-83`. TSK-009-N12. | 🔲 Pendiente |
| PR-D1 | `feat/meeting-followup-guard` | RF-09.2 / RF-15.2 | Guard fail-fast: rechazar `followUpReportIds` con 400 `SEGUIMIENTO_NO_DISPONIBLE` hasta RF-15. Evita el 500 por desfase ORM/BD en `convocatoria_protocolos` (`tipo_punto_agenda` e `informe_seguimiento_id` sin `@Column`; `protocolo_id`/`version_id`/`fecha_plazo_normativo` NOT NULL en BD). | ✅ Mergeado |
| PR-D2 | `feat/meeting-version-unique` | RF-09.1 (integridad) | Guard en use case: rechazar `protocolVersionIds` repetidos con 400 `VERSIONES_DUPLICADAS`. Migración 1851: `UNIQUE (convocatoria_id, version_id)` en `evaluacion.convocatoria_protocolos` (constraint `uq_convocatoria_protocolos_version`; idempotente, pre-check de duplicados). `@Unique` en ORM. TSK-009-N10. | ✅ Mergeado |
| PR-M1 | `feat/meeting-stable-contract` | RF-09.1 (legibilidad/contrato API) | DTOs de respuesta estables para GET /meetings, GET /meetings/:id, GET /meetings/pending-protocols. Elimina fuga de ORM y PII. Mappers ORM→dominio en repositorio; mapper application/mappers/meeting.mapper.ts; wrappers Swagger reales. toSafeDate extrae a shared util; código muerto (pendingDeadline) eliminado; type guard activo; E2E reales TEST-M1-01/02/03; mocks evaluations-contract corregidos. TSK-009-N11. | ✅ Mergeado |
| PR-M2 | `feat/meeting-places-contract` | RF-09.1 (legibilidad/contrato API) | Contrato estable para GET/POST/PATCH/DELETE /meetings/places. Elimina fuga ORM (nombres español), añade isActive, envelope {statusCode,message,data}, filtro activo=true por defecto, includeInactive=true opcional, 404 por id. MeetingPlaceFullModel, FindPlacesOptions, toPlaceDto mapper, FindPlacesQueryDto, PlaceListResponseDto/PlaceSingleResponseDto. E2E TEST-M2 (7 tests; DELETE responde sin data). TSK-009-N13. | ✅ Mergeado |
| PR-M3 | `fix/meeting-pdf-download` | RF-09.2 (descarga de PDF) | `ResponseInterceptor` envolvía `StreamableFile` como JSON en lugar de dejarlo pasar como stream binario (los tests E2E normales no registran el interceptor como `main.ts:39` y no lo detectaban); `downloadMeetingPdf` devolvía un PDF falso con HTTP 200 en lugar de 404 cuando el archivo no existe. Nuevo E2E `meetings-pdf.e2e-spec.ts` registrando el interceptor. TSK-009-N16. | ✅ Listo para PR |
| PR-M4 | `fix/meeting-pdf-generator-relations` | RF-09.2 (generación de PDF) | (1) `MeetingPdfGeneratorAdapter` consultaba la relación inexistente `'protocolo.investigadorPrincipal'`; TypeORM lanzaba 500 (TSK-009-N21). (2) `investigatorName` estaba fijo en `'Investigador Principal'`; ahora usa `principalInvestigator.fullName` con fallback (TSK-009-N24). Nuevo E2E `meeting-pdf-real.e2e-spec.ts` con M4-01/02/03 (flujo end-to-end) y M4-04 (spy en `PdfGeneratorService.prototype.generateCallPdf` verifica nombre real del investigador). | ✅ Listo para PR |
| PR-M5 | `fix/meeting-pdf-missing-data` | RF-09.2 (integridad del PDF) | PDF del Orden del Día inventaba datos cuando `fecha_reunion` o `lugar_id` eran NULL: mostraba la fecha del día de la descarga, "09:00" y "Sala de Sesiones CEISH-ESPOCH" en lugar de indicar que los datos están por definir; además la hora se formateaba con la TZ del proceso en vez de America/Guayaquil. Fix: defaults `'Por definir'`, `timeZone: 'America/Guayaquil'` explícito, `date: Date | null` en `generateCallPdf`. E2E TEST-M5 con M5-01/02/03 (spy en prototipo, sin mocks del generador). TSK-009-N26. | ✅ Listo para PR |
| PR-S1 | `fix/dos-defense-forwarded-for` | Seguridad transversal | DosDefenseMiddleware.extractIp confía en X-Forwarded-For sin validar proxy de confianza: cliente puede evadir rate limit/blacklist rotando ese header; requestHistory/blacklist son Map en memoria sin tope y crecen con IPs inventadas. Corregir: trust proxy explícito en main.ts/Express, usar req.ip, tope de tamaño o expiración de entradas. Descubierto en PR-M2. TSK-SEC-01. | 🔲 Pendiente |
| PR-F1 | `feat/follow-up-base` | RF-15.1 | Base del módulo de seguimiento: entidades hexagonales, ORM `agenda_entregables` / `informes_seguimiento`, migraciones 1855/1860, casos de uso `GenerateSchedule`, `UpdateSchedule`, `ProcessDeliverable`. **Al completarse: eliminar guard `SEGUIMIENTO_NO_DISPONIBLE` de `CreateMeetingUseCase`, añadir `@Column` `tipo_punto_agenda`/`informe_seguimiento_id` al ORM (`convocatoria-protocolo.orm-entity.ts:24,40`) y relajar NOT NULL de `protocolo_id`/`version_id`/`fecha_plazo_normativo`.** | 🔲 Pendiente |
| PR-F2 | `feat/follow-up-alerts` | RF-ALR, RF-15.2 | Alertas con offsets [7,1] (`AuditDeliverableGraceService`, TSK-015-N01) y [90,60,15] (`RenewalAlertService`, TSK-015-N02). Depende de PR-F1. | 🔲 Pendiente |
| PR-C6 | `feat/ecuador-holidays` | RF-CAL | Feriados de Ecuador (TSK-015-N04) integrados en `BusinessDayCalculator`. | ⏸ Diferido (la secretaría contempla feriados y días no laborables al crear convocatorias) |

### 13.2 Decisiones Técnicas Verificadas (Paso 1 de planificación, solo lectura de `src/`)

| Decisión | Verificación | Archivo:Línea |
|---|---|---|
| La fecha de entrega de evaluación (`fecha_entrega_evaluacion`) vive a nivel de **convocatoria** en `ConvocatoriaOrmEntity.fechaEntregaEvaluacion` (`timestamptz`, nullable) — única para toda la sesión | Confirmado. PR-B1 lee este campo y lo convierte a YYYY-MM-DD en ECT para escribir en `fecha_limite` de cada asignación. | `convocatoria.orm-entity.ts:56-60` |
| `ConvocatoriaProtocoloOrmEntity` NO tiene `fecha_entrega_evaluacion` por protocolo — solo tiene `fechaPlazoNormativo` (plazo normativo de revisión del protocolo) | Confirmado. `convocatoria_protocolos` no es la fuente correcta para la fecha de entrega. | `convocatoria-protocolo.orm-entity.ts:46-50` |
| `saveMeetingWithAtomicNumber` NO actualiza `asignaciones_evaluacion`; el puerto de reunión tampoco define método para ello | Confirmado. Gap que PR-B1 debe cerrar extendiendo el `QueryRunner`. | `meeting-typeorm.repository.ts`, `meeting-repository.port.ts` |
| `fecha_limite` (`deadline`) ya es `nullable: true` | Confirmado. No se necesita migración para PR-B2. | `evaluation-assignment.entity.orm.ts` |
| `fecha_asignacion` (`assignedAt`) ya existe como `@CreateDateColumn` | Confirmado. No se necesita nueva columna para PR-B2. | `evaluation-assignment.entity.orm.ts` |
| PR-B1 usa solo constantes de `deadline-rules.ts` (`ENTREGA_EVALUACION_DIAS_HABILES_TRAS_REUNION = 2`, `ENTREGA_EVALUACION_HORA_CORTE = '12:00'`), NO lee `sistema.parametros_sistema` (que no existe hasta TSK-015-N03 en PR-C) | Diseño confirmado. PR-C añadirá migración para persistir esos valores en BD (TSK-009-N04). | `deadline-rules.ts` |
| No existe fuente de feriados en el código actual (`holidays: []` siempre) | Confirmado. PR-C debe crear la fuente (biblioteca interna Ecuador, TSK-015-N04). | `deadline-calculator.service.ts` |
| No existe entidad, repositorio ni servicio para `sistema.parametros_sistema` | Confirmado (búsqueda en `src/` sin resultados). PR-C debe crear el módulo (TSK-015-N03). | — |
| No existe endpoint para remover un protocolo de una convocatoria | Confirmado. Gap pendiente de decisión de diseño en PR-C. | `meetings.controller.ts` |
| El response de asignaciones es un objeto literal inline (sin DTO formal); `assignedAt` no se expone actualmente | Confirmado. PR-B2 debe añadir `assignedAt` y estado semántico (TSK-002-N04). | `evaluations.service.ts:1453-1464` |
| Tests E2E hardcodean `fecha_limite` con valores de 8/15 días hábiles — romperán con PR-B1 y PR-B2 | Confirmado. PR-B2 actualiza líneas 363,372 y `peer-risk-concurrency:202,215,236` (deadline→null). PR-B1 actualiza línea 616 y añade assertion post-convocatoria. | `real-db-evaluations.e2e-spec.ts:363,372,616`, `peer-risk-concurrency.e2e-spec.ts:202,215,236` |

## 14. Decisiones Abiertas

Pendientes de confirmar con presidente/secretaria:

- **Actor para editar parámetros**: reuniones con interesados señalan presidente/secretaria; Casos de Uso ACT-08 indica Administrador TI. Pendiente definir actor y si la v1 tiene endpoint/pantalla o solo BD. _Pendiente de confirmar con presidente/secretaria._
- **Entrega los miércoles a las 12:00**: hora de corte y día fijo no están formalizados en spec. _Pendiente de confirmar con presidente/secretaria._
- **Días laborables vs días calendario**: si el cómputo de plazos aplica días hábiles (sin fines de semana ni feriados) o días corridos. _Pendiente de confirmar con presidente/secretaria._
- **Umbral de urgencia de 2 días** (`EVALUADOR_URGENTE_UMBRAL_DIAS = 2`): valor provisional, no ratificado en reunión. _Pendiente de confirmar con presidente/secretaria._
- **Retirar un protocolo de una convocatoria**: no existe endpoint ni decisión de diseño; comportamiento (cancelar asignaciones, restaurar estado) no está definido. _Pendiente de confirmar con presidente/secretaria._
- **Plazo OBSERVADO 15 días (PET)**: `PLAZO_GRACIA_SEGUIMIENTO_DIAS = 30` existe, pero el plazo del estado OBSERVADO (15 d hábiles según PET) no tiene constante ni confirmación. _Pendiente de confirmar con presidente/secretaria._
- **`dias_alerta_normativo_sin_convocatoria`**: valor provisional = 5 días hábiles (PR-C5). _Pendiente de confirmar con secretaría._
