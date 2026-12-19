# Plan de Arquitectura y Diseño Técnico: RF-15/RF-16 Seguimiento Post-Aprobación y Renovación (Anexo 17 Avance, Anexo 18 Final, Anexo 19 Evaluación, Anexo 25 Renovación)

**Especificación de Referencia:** `specs/003-flujo-mvp/spec.md` (Versión 1.7.30, HU-015, RF-15, RF-16; Algoritmo A actualizado el 09/12/2026 con TSK-016-SG03)  
**Proyecto:** CEISH-ESPOCH Backend  
**Documento Target:** `specs/003-flujo-mvp/plan-rf15-seguimiento.md`  
**Cumplimiento Constitucional:** `docs/doc_base/constitution.md` y `AGENTS.md` (Arquitectura Hexagonal, NestJS, TypeORM, PostgreSQL, cero dependencias no autorizadas).

---

## 1. Mapeo de Criterios EARS y Requisitos Funcionales

| Criterio EARS / Requisito | Ubicación en este Plan | Descripción de Cobertura |
|---|---|---|
| **RF-15.1 (EARS 1)**: Pre-llenado de Agenda y Configuración por la Secretaría | Sección 3 (Algoritmo A), Sección 2 (Modelos) y Sección 4 (Endpoints) | Pre-cálculo de fechas sugeridas (Inicio 30 días, Avances Anexo 17, Final Anexo 18 a 60 días) con configuración por la Secretaría al emitir la carta. |
| **RF-15.1 (EARS 2)**: Recepción de Entregables Oficiales (Anexo 18 y Anexo 8) | Sección 2 (Módulos), Sección 3 (Modelo JSON) y Sección 4 (Contrato API) | Recepción y validación estricta de Anexo 17 (Informe de Avance) para seguimiento periódico y Anexo 18 (Informe Final) para cierre. |
| **RF-15.1 / RF-15.2 (EARS 3)**: Alertas Parametrizadas y Vencimiento | Sección 3 (Algoritmos B y C), Sección 5 (Decisiones) y Sección 6 (Estrategia TDD) | Alertas preventivas según RF-ALR (hitos de seguimiento: 15 y 1 días antes, parámetros `aviso_hito_seguimiento_offset_1_dias` y `aviso_hito_seguimiento_offset_2_dias`, spec v1.7.47, TSK-016-SG10; `alerta_offsets_dias` [7, 1] sigue para los demás hitos generales; `alerta_renovacion_offsets_dias` [90, 60, 15] para renovación) y cambio directo a `VENCIDO` + aviso a la Secretaría al vencer el plazo. Sin gracia automática. |

---

## 2. Estructura de Módulos (Arquitectura Hexagonal)

El módulo se ubica en el bounded context de `follow-up` en `src/modules/follow-up/`.

```
src/modules/follow-up/
├── domain/
│   ├── entities/
│   │   ├── deliverable-schedule.entity.ts   # Entidad de Dominio Agenda de Entregables
│   │   └── deliverable-report.entity.ts     # Entidad de Dominio Informe Presentado (Anexo 17/18)
│   └── ports/
│       ├── follow-up-repository.port.ts     # Puerto de persistencia de seguimiento
│       └── notification-scheduler.port.ts   # Puerto para programación de alertas por hito
├── application/
│   ├── dtos/
│   │   ├── configure-schedule.dto.ts        # DTO de configuración de agenda por la Secretaría
│   │   ├── submit-report.dto.ts             # DTO de carga de Anexo 18 / Anexo 8
│   │   └── schedule-response.dto.ts         # DTO de respuesta con estado de cumplimiento
│   ├── services/
│   │   ├── generate-schedule.use-case.ts    # Caso de Uso: Pre-calcular agenda post-aprobación
│   │   ├── update-schedule.use-case.ts      # Caso de Uso: Configuración de agenda por la Secretaría
│   │   ├── process-deliverable.use-case.ts  # Caso de Uso: Procesar Anexo 18 / Anexo 8
│   │   └── check-deliverable-deadlines.service.ts # Cron/Servicio: Control de vencimiento directo (sin gracia)
│   └── mappers/
│       └── follow-up.mapper.ts
└── infrastructure/
    ├── database/
    │   ├── entities/
    │   │   ├── agenda-entregable.orm-entity.ts # Mapea a schema 'seguimiento', tabla 'agenda_entregables'
    │   │   └── informe-seguimiento.orm-entity.ts # Mapea a schema 'seguimiento', tabla 'informes_seguimiento'
    │   └── repositories/
    │       └── follow-up-typeorm.repository.ts
    └── controllers/
        └── follow-up.controller.ts          # Endpoints REST (/api/follow-up)
```

---

## 3. Modelo de Datos JSON: Agenda Pre-llenada de Protocolo Aprobado

```json
{
  "protocolId": "c2ffcd77-7b0a-2ef6-994b-4aa7ac160a33",
  "approvalDate": "2026-10-01T00:00:00.000Z",
  "studyDurationMonths": 12,
  "expirationDate": "2027-10-01T00:00:00.000Z",
  "isPresidencyCustomized": false,
  "deliverables": [
    {
      "id": "del-001",
      "milestoneType": "INFORME_INICIO",
      "name": "Informe de Inicio de Actividades (Anexo 18)",
      "dueDate": "2026-10-31T23:59:59.000Z",
      "requiredDocumentType": "ANEXO_18",
      "status": "PENDIENTE",
      "alertsConfig": [7, 1],
      "gracePeriodDaysRemaining": null
    },
    {
      "id": "del-002",
      "milestoneType": "INFORME_AVANCE_TRIMESTRAL",
      "name": "Primer Informe Periódico de Avance (Anexo 18)",
      "dueDate": "2027-01-31T23:59:59.000Z",
      "requiredDocumentType": "ANEXO_18",
      "status": "PENDIENTE",
      "alertsConfig": [15, 5],
      "gracePeriodDaysRemaining": null
    },
    {
      "id": "del-003",
      "milestoneType": "RENOVACION_AVAL",
      "name": "Solicitud de Renovación del Aval Ético",
      "dueDate": "2027-08-02T23:59:59.000Z",
      "requiredDocumentType": "ANEXO_18",
      "status": "PENDIENTE",
      "alertsConfig": [90, 60, 15],
      "gracePeriodDaysRemaining": null
    },
    {
      "id": "del-004",
      "milestoneType": "INFORME_FINAL_CIERRE",
      "name": "Informe Final de Cierre del Estudio (Anexo 8)",
      "dueDate": "2027-11-30T23:59:59.000Z",
      "requiredDocumentType": "ANEXO_8",
      "status": "PENDIENTE",
      "alertsConfig": [60, 30, 7],
      "gracePeriodDaysRemaining": null
    }
  ]
}
```

---

## 4. Algoritmos en Pseudocódigo

### Algoritmo A: Pre-cálculo y Configuración por la Secretaría (EARS 1)
```text
ALGORITMO GenerateSchedule(qr: QueryRunner, protocolId: Integer, versionId: Integer)
// TSK-016-SG03 (spec-003 v1.7.30, RF-15.1). Lo invoca CartasFirmadasService.registrar() con la carta
// APROBADO_DEFINITIVO, dentro de su transacción: después de puenteResoluciones() y antes del commit.
// Si falla, se revierte todo el registro de la carta. No usa renovación (RF-16 queda fuera).
ENTRADA: qr (transacción del registro), protocolId, versionId (versión aprobada)
SALIDA: hitos insertados en seguimiento.agenda_entregables y resoluciones.fecha_vencimiento_aprobacion

PASO 1: Si ya existe alguna fila de agenda_entregables del protocolo → no hacer nada y terminar
        (reemplazo de la carta: no borra, no duplica, no cambia el vencimiento).

PASO 2: Leer en la misma transacción:
        protocolos.fecha_aprobacion (YYYY-MM-DD), tipos_estudio.codigo, periodicidad_informe_dias,
        requiere_informe_inicio, requiere_informe_final, y de resoluciones (version_id = versionId):
        id, vigencia_aprobacion_anios, periodo_seguimiento_dias.
        Si tipo = 'EX' → terminar sin agenda.

PASO 3: Calcular con la función pura de dominio computeFollowUpSchedule (días calendario):
        base        = fecha_aprobacion
        vencimiento = base + vigencia_aprobacion_anios años   // 29/02 → 28/02 si el año no es bisiesto
        SI requiere_informe_inicio = true:
            INFORME_INICIO #1 = base + PLAZO_INFORME_INICIO_DIAS (30)
        periodicidad = periodo_seguimiento_dias ?? periodicidad_informe_dias
        SI periodicidad > 0 Y periodicidad < 365:             // 0/NULL: sin avances; anual: sin avances
            k = 1
            MIENTRAS (base + periodicidad × k) < vencimiento:  // el día del vencimiento no cuenta
                INFORME_AVANCE #k = base + periodicidad × k
                k = k + 1
        SI requiere_informe_final = true:
            INFORME_FINAL #1 = vencimiento + PLAZO_INFORME_FINAL_DIAS (60)

PASO 4: UPDATE resolucion.resoluciones SET fecha_vencimiento_aprobacion = vencimiento WHERE id = resolucion.id
PASO 5: INSERT INTO seguimiento.agenda_entregables (protocolo_id, tipo_hito, numero_secuencia, fecha_vencimiento)
        una fila por hito (estado por defecto PENDIENTE).

Backfill (TSK-016-SG03b, spec-003 v1.7.43): preview() ejecuta los pasos 1 a 3 sin escribir; execute() ejecuta
        los 5. Con baseDate (solo --base=hoy), INICIO y AVANCE usan baseDate en lugar de base en el PASO 3;
        vencimiento y FINAL siguen usando fecha_aprobacion.

Ejemplo de control: base 15/01/2027 → vencimiento 15/01/2028; inicio 14/02/2027;
avances con 90: 15/04/2027, 14/07/2027, 12/10/2027, 10/01/2028; con 180: 14/07/2027, 10/01/2028;
con 365: ninguno; final 15/03/2028.
FIN ALGORITMO

ALGORITMO OverrideScheduleByPresidency(protocolId: UUID, customItems: List<ConfigureScheduleItemDto>)
ENTRADA: protocolId, customItems (fechas y tipos de hito configurados por la Secretaría al emitir la carta)
SALIDA: Agenda actualizada

PASO 1: Eliminar o actualizar hitos no bloqueados de 'agenda_entregables' para el protocolo.
PASO 2: PARA CADA item EN customItems HACER
            UPDATE agenda_entregables 
            SET fecha_vencimiento = item.dueDate,
                tipo_documento_requerido = item.requiredDocumentType
            WHERE id = item.id AND protocolo_id = protocolId;
        FIN PARA
PASO 3: Marcar bandera 'configurada_por_secretaria = true' en la agenda.
FIN ALGORITMO
```

---

### Algoritmo B: Alertas Preventivas Parametrizadas por Hito (EARS 3)

> **Actualizado en spec v1.7.47 (TSK-016-SG10, decisiones 86 a 95)**; el pseudocódigo de abajo es el original. Umbrales [15, 1] (dos parámetros numéricos, no [7, 1]); hitos `PENDIENTE` u `OBSERVADO` con `fecha_vencimiento >=` hoy en America/Guayaquil; se toma el umbral más cercano ya alcanzado sin fila en `seguimiento.alertas_hitos_enviadas` y se registran también los mayores alcanzados (un solo correo); la fila se inserta con `ON CONFLICT DO NOTHING` antes del correo; destinatario: solo el investigador principal; `OBSERVADO` borra las filas del hito y, desde v1.7.48 (TSK-016-SG09d, decisión 98), registra sin correo los umbrales mayores o iguales que los días que faltan para la nueva fecha (fecha del pronunciamiento + `plazo_observaciones_seguimiento_dias` días calendario, 15). Implementación: `src/modules/follow-up/application/services/follow-up-alert.service.ts` y `src/modules/follow-up/domain/follow-up-alert-rules.ts`.

```text
ALGORITMO AuditDeliverableAlerts()
SALIDA: Notificaciones preventivas enviadas por correo

PASO 1: Consultar todos los entregables pendientes en BD:
        pendingDeliverables = Query("SELECT * FROM agenda_entregables WHERE estado = 'PENDIENTE'")

PASO 2: PARA CADA item EN pendingDeliverables HACER
            diasRestantes = CalculateDaysBetween(FechaActual(), item.fecha_vencimiento)
            
            // Obtener configuración de alertas del hito (ej. [7, 1] o [90, 60, 15])
            alertDaysList = GetAlertDaysConfig(item.tipo_hito)
            
            IF alertDaysList.contains(diasRestantes) Y NOT AlertAlreadySentToday(item.id, diasRestantes) ENTONCES
                SendPreventiveEmail(item.protocolo_id, item.tipo_hito, diasRestantes)
                RecordAlertLog(item.id, diasRestantes)
            FIN IF
        FIN PARA
FIN ALGORITMO
```

---

### Algoritmo C: Transición directa a `VENCIDO` al expirar el plazo (EARS 3)

> **Decisión 08/12/2026**: sin gracia automática. La suspensión es una decisión del comité (Anexo 26). El parámetro `plazo_gracia_seguimiento_dias` no se usa en la fase 1.

```text
ALGORITMO CheckExpiredDeliverables()
SALIDA: Hitos PENDIENTE vencidos marcados VENCIDO; Secretaría notificada

PASO 1: Consultar hitos cuyo vencimiento haya sido superado sin recepción:
        expiredItems = Query("SELECT * FROM agenda_entregables
                              WHERE fecha_vencimiento < NOW() AND estado = 'PENDIENTE'")

PASO 2: PARA CADA item EN expiredItems HACER
            UPDATE agenda_entregables 
            SET estado = 'VENCIDO'
            WHERE id = item.id;

            NotificarSecretaria(item.protocolo_id, "ENTREGABLE_VENCIDO")
        FIN PARA
FIN ALGORITMO
```

---

## 5. Contrato de API REST

### Endpoint 1: Configurar Agenda de Entregables (Secretaría al emitir la carta)
- **Método / Ruta**: `PUT /api/follow-up/protocols/:id/schedule`
- **Guards**: `JwtAuthGuard`, `RolesGuard('PRESIDENTE', 'ADMIN')`
- **Request DTO (`ConfigureScheduleDto`)**:
  ```json
  {
    "deliverables": [
      {
        "id": "del-001",
        "dueDate": "2026-11-15T23:59:59.000Z"
      }
    ]
  }
  ```

---

### Endpoint 2: Cargar Informe de Seguimiento (Anexo 18 / Anexo 8)
- **Método / Ruta**: `POST /api/follow-up/protocols/:id/deliverables/:deliverableId/submit`
- **Guards**: `JwtAuthGuard`, `RolesGuard('INVESTIGADOR')`
- **Request Payload (`SubmitReportDto`)**: Multipart Form Data (`documentType`: `ANEXO_18` | `ANEXO_8`, `file`: Buffer PDF).
- **Response HTTP 200 OK**:
  ```json
  {
    "statusCode": 200,
    "message": "Informe Anexo 17 registrado exitosamente. Estado de cumplimiento actualizado.",
    "data": {
      "deliverableId": "del-001",
      "status": "ENTREGADO",
      "submissionDate": "2026-10-25T14:30:00.000Z",
      "gracePeriodDeactivated": true
    }
  }
  ```

---

## 6. Decisiones Técnicas Justificadas

### Decisión: Agenda con Periodicidad Configurable por la Secretaría vs. Fórmula Cerrada Rígida
- **Decisión**: El sistema pre-calcula sugerencias por defecto, pero la Secretaría elige la periodicidad al emitir la carta de aprobación (decisión de la usuaria, 08/12/2026).
- **Justificación**: Cumple con la realidad del CEISH. No todas las investigaciones tienen el mismo nivel de riesgo; ensayos clínicos de alto riesgo requieren informes trimestrales, mientras que estudios observacionales simples requieren solo reporte semestral o anual.
- **Alternativa descartada**: Imponer una fórmula matemática rígida. Descartada porque violaría la flexibilidad operativa requerida por la Secretaría.

---

## 7. Estrategia de Pruebas (TDD)

1. **Pruebas Unitarias (`npm test`)**:
   - `generate-schedule.use-case.spec.ts`: Validar pre-cálculo sugerido para 12 meses.
   - `check-deliverable-deadlines.service.spec.ts`: Verificar el cambio directo a `VENCIDO` al expirar el plazo y la notificación a la Secretaría.
2. **Pruebas E2E (`npm run test:e2e`)**:
   - `follow-up.e2e-spec.ts`: Simular flujo post-aprobación, configuración de agenda por Secretaría, carga de Anexo 17 / Anexo 18 por Investigador y verificación de estado `PRESENTADO`; hito vencido sin entrega → `VENCIDO`.

---

## 8. Modelo de Datos (Fase 1)

> **Decisiones de la usuaria (08/12/2026, TSK-016-SG02):** `numero_secuencia` NOT NULL (1 para inicio y final; 1, 2, 3… para avances); estados canónicos sin `NO_VALIDO` (pendiente #24); sin columna `configurada_por_secretaria`; `fecha_vencimiento_aprobacion` se calcula a partir de `protocolos.fecha_aprobacion` (no de `resoluciones.fecha_emision`); restricción UNIQUE en (protocolo_id, tipo_hito, numero_secuencia); índice parcial para el proceso de vencimiento SG11.

### Tablas nuevas

**`seguimiento.agenda_entregables`**

| Columna | Tipo | Restricciones | Descripción |
|---|---|---|---|
| `id` | SERIAL | PK | — |
| `protocolo_id` | INTEGER | NOT NULL, FK `public.protocolos(id)` | Protocolo al que pertenece el hito |
| `tipo_hito` | VARCHAR(30) | NOT NULL, CHECK (`INFORME_INICIO`, `INFORME_AVANCE`, `INFORME_FINAL`) | Tipo de hito de seguimiento |
| `numero_secuencia` | INTEGER | NOT NULL | Ordinal del hito: 1 para `INFORME_INICIO` e `INFORME_FINAL`; 1, 2, 3… para cada `INFORME_AVANCE` |
| `fecha_vencimiento` | DATE | NOT NULL | Fecha límite para la entrega del informe |
| `estado` | VARCHAR(30) | NOT NULL, DEFAULT `PENDIENTE`, CHECK (`PENDIENTE`, `PRESENTADO`, `APROBADO`, `OBSERVADO`, `CIERRE_DEFINITIVO`, `VENCIDO`) | Estado del hito |
| `created_at` | TIMESTAMP | NOT NULL, DEFAULT NOW() | — |
| `updated_at` | TIMESTAMP | NOT NULL, DEFAULT NOW() | — |

**Restricciones e índices de `seguimiento.agenda_entregables`**

| Nombre | Tipo | Columnas / Expresión |
|---|---|---|
| `pk_agenda_entregables` | PK | `id` |
| `uq_ae_protocolo_hito_seq` | UNIQUE | `(protocolo_id, tipo_hito, numero_secuencia)` |
| `idx_ae_protocolo_id` | ÍNDICE | `protocolo_id` |
| `idx_ae_pendientes_vencimiento` | ÍNDICE PARCIAL | `(estado, fecha_vencimiento) WHERE estado = 'PENDIENTE'` — para el proceso de vencimiento SG11 |

**`seguimiento.informes_entregados`**

| Columna | Tipo | Restricciones | Descripción |
|---|---|---|---|
| `id` | SERIAL | PK | — |
| `agenda_entregable_id` | INTEGER | NOT NULL, FK `agenda_entregables.id` | Hito al que corresponde este informe |
| `protocolo_id` | INTEGER | NOT NULL, FK `protocolos.id` | Desnormalizado para facilitar queries |
| `subido_por` | INTEGER | NOT NULL, FK `catalogos.usuarios.id` | Investigador que sube el documento |
| `ruta_archivo` | VARCHAR(500) | NOT NULL | Ruta del PDF en el almacenamiento (S3/minio): `protocols/{id}/follow-up/{agendaEntregableId}/{archivo}.pdf` (regla de almacenamiento en SG07) |
| `fecha_entrega` | TIMESTAMP | NOT NULL, DEFAULT NOW() | Momento de la subida |
| `pronunciamiento` | VARCHAR(30) | NULL, CHECK (`APROBADO`, `OBSERVADO`, `CIERRE_DEFINITIVO`) | NULL hasta el pronunciamiento del pleno; sin `CONVALIDADO` |
| `fecha_pronunciamiento` | TIMESTAMP | NULL | — |
| `observaciones_pleno` | TEXT | NULL | Observaciones del pleno sobre este informe (v1.7.45, TSK-016-SG09b, migración `2000000000014`) |
| `created_at` | TIMESTAMP | NOT NULL, DEFAULT NOW() | — |
| `updated_at` | TIMESTAMP | NOT NULL, DEFAULT NOW() | — |

> **Decisiones de la usuaria (09/12/2026, TSK-016-SG06, spec v1.7.33):** sin columna `convocatoria_id`; el enlace con la convocatoria se decide en SG08 (preferencia: generalizar `evaluacion.convocatoria_protocolos` con un tipo de ítem). Si se agrega, el id de `evaluacion.convocatorias` es **UUID**, no INTEGER. Las fechas son `timestamp` sin zona, igual que `agenda_entregables`. La misma migración siembra los tipos de documento `ANEXO_17`, `ANEXO_18` e `INFORME_INICIO`.

**Restricciones e índices de `seguimiento.informes_entregados`**

| Nombre | Tipo | Columnas / Expresión |
|---|---|---|
| `pk_informes_entregados` | PK | `id` |
| `fk_ie_agenda_entregable` | FK | `agenda_entregable_id` → `seguimiento.agenda_entregables(id)` |
| `fk_ie_protocolo` | FK | `protocolo_id` → `public.protocolos(id)` |
| `fk_ie_subido_por` | FK | `subido_por` → `catalogos.usuarios(id)` |
| `ck_ie_pronunciamiento` | CHECK | `pronunciamiento IS NULL OR pronunciamiento IN ('APROBADO', 'OBSERVADO', 'CIERRE_DEFINITIVO')` |
| `uq_ie_hito_en_revision` | ÍNDICE ÚNICO PARCIAL | `(agenda_entregable_id) WHERE pronunciamiento IS NULL` — un solo informe en revisión por hito |
| `idx_ie_agenda_entregable_id` | ÍNDICE | `agenda_entregable_id` |
| `idx_ie_protocolo_id` | ÍNDICE | `protocolo_id` |

### Columnas reutilizadas

| Tabla | Columna | Estado actual | Uso en seguimiento |
|---|---|---|---|
| `resolucion.resoluciones` | `vigencia_aprobacion_anios` | Existe, DEFAULT 1 | Calcula `fecha_vencimiento_aprobacion = protocolos.fecha_aprobacion + vigencia_aprobacion_anios años` (fuente: `protocolos.fecha_aprobacion`, no `resoluciones.fecha_emision`; lo escribe SG03) |
| `resolucion.resoluciones` | `periodo_seguimiento_dias` | Existe, siempre NULL en el flujo nuevo | Periodicidad de hitos INFORME_AVANCE; si NULL, se usa `tipos_estudio.periodicidad_informe_dias`; TSK-016-SG01 lo poblará |
| `catalogos.tipos_estudio` | `periodicidad_informe_dias` | Existe | Periodicidad de respaldo cuando `periodo_seguimiento_dias` es NULL |
| `catalogos.tipos_estudio` | `requiere_informe_inicio` | Existe | Determina si se genera hito INFORME_INICIO |
| `catalogos.tipos_estudio` | `requiere_informe_final` | Existe | Determina si se genera hito INFORME_FINAL |

### Columnas faltantes (a añadir en migración)

| Tabla | Columna propuesta | Tipo | Justificación |
|---|---|---|---|
| `resolucion.resoluciones` | `fecha_vencimiento_aprobacion` | DATE NULL | No está almacenada; hoy se calcula en memoria. Persistirla evita recalcular y la requieren las alertas de renovación RF-16/RF-ALR. Se añade en TSK-016-SG02 junto con la agenda. |

### Tablas legacy del schema `seguimiento` (NO reutilizar en esta fase)

Las tablas `seguimiento.seguimientos`, `seguimiento.informes_seguimiento`, `seguimiento.informe_documento` y `seguimiento.eventos_adversos` corresponden al flujo legacy sin ORM. **No se modifican ni reutilizan** en esta fase; se crean las tablas nuevas `agenda_entregables` e `informes_entregados` para el flujo canónico.
