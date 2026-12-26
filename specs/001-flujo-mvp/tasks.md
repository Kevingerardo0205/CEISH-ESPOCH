# Plan de Tareas de Implementación: CEISH-ESPOCH Backend (RF-12 a RF-19)

**Código de Especificación Activa:** `specs/001-flujo-mvp/spec.md` (v3.3.1)  
**Ubicación de Plan:** `specs/001-flujo-mvp/plan.md`  
**Ubicación de Tareas:** `specs/001-flujo-mvp/tasks.md`  
**Alcance Solicitado:** Tareas de granularidad fina (20-30 min) desde el **Requerimiento Funcional 12 en adelante** (`RF-12` a `RF-19`).

---

## 📋 Lista de Tareas por Módulo y Orden de Dependencia

### Módulo: Autenticación y RBAC (`auth`)

- [x] **TSK-001.1a**: Matriz de roles fija — migración + enum + sesión + guards + E2E + mutaciones *(subdividida en 1a/1b/1c — ver plan.md §1b)*
  - **Subtareas:** [x] 1a · [x] 1a.1 · [x] 1b Segregación INVESTIGADOR y unicidad SECRETARIA · [x] 1c Retirar RolesController/PermissionsController + limpiar ADMIN_TI
  - **Resultados TSK-001.1a:** 202 E2E / 454 unit · 12 mutaciones detectadas (10 nombradas + MUT-2b + MUT-4b)
  - **Resultados TSK-001.1a.1:** 207 E2E / 454 unit · 3 nuevas mutaciones detectadas
  - **Resultados TSK-001.1b:** 221 E2E / 467 unit · 10 mutaciones detectadas (M1 a M10)
  - **Resultados TSK-001.1c (PR #63):** 234 E2E (14 suites; fixed-roles-matrix 69, estable en 4 corridas seguidas) / 469 unit · 7 mutaciones detectadas (MUT-A, MUT-B, MUT-D, MUT-E, MUT-E2, MUT-F, MUT-H) y 1 no detectable (MUT-G) · Incluye la corrección de un fallo intermitente que venía de TSK-001.1b: fecha_inicio se guardaba con el reloj de la API y el guard compara con NOW() de Postgres; causa probable, desfase entre el reloj de Windows y el de Postgres en Docker (medido entre −385 y −484 ms en un momento dado, variable). Se reproduce con una E2E que adelanta el reloj de la API 120 s · El spec v3.5.3 (5ec6269) se actualizó después del primer commit de código (82193b3).

  | Mutación | Condición eliminada | Prueba que falla |
  |---|---|---|
  | MUT-1 sesión | `fecha_fin >= NOW()` en `buildActiveSessionData` | REVOCADO: login devuelve roles=[] y permissions=[] + REVOCADO-SEC: login no incluye RECEPCION_LISTA |
  | MUT-2 sesión | `r.activo = true` en `buildActiveSessionData` | ROL INACTIVO: login no incluye RECEPCION_LISTA |
  | MUT-2b sesión | `r.eliminado_en IS NULL` en `buildActiveSessionData` | ROL ELIMINADO: login no incluye RECEPCION_LISTA |
  | MUT-3 sesión | `p.eliminado_en IS NULL` en `buildActiveSessionData` | PERMISO RETIRADO: GET /auth/me no incluye PERMISOS_GESTIONAR |
  | MUT-4 guard | `r.activo = true` en `PermissionsGuard` | ROL INACTIVO: GET /reception/protocols → 403 |
  | MUT-4b guard | `r.eliminado_en IS NULL` en `PermissionsGuard` | ROL ELIMINADO: GET /reception/protocols → 403 |
  | MUT-5 guard | `p.eliminado_en IS NULL` en `PermissionsGuard` | PERMISO RETIRADO: GET /auth/roles → 403 |
  | MUT-6 guard | `fecha_fin >= NOW()` en `PermissionsGuard` | REVOCADO-SEC: GET /reception/protocols → 403 |
  | MUT-7 enum | `EVALUATORS_WORKLOAD_VIEW = 'EVALUACION_RIESGO'` | EVALUADOR: GET /evaluations/evaluators/dashboard → 403 |
  | MUT-8 enum | `ROLES_ASSIGN = 'PERMISOS_GESTIONAR'` | SECRETARIA: PATCH /auth/users/:id/roles → no 403 |
  | MUT-9 enum | `PERMISSIONS_MANAGE = 'PERMISOS_GESTIONAR'` | SECRETARIA: POST /evaluations/profiles → no 403 |
  | MUT-10 migración | Quitar aborto por falta de secretaria@test.com | MIGRACIÓN: up() lanza [TSK-001.1a] ABORT |

  ##### Mutaciones TSK-001.1a.1 (Vigencia temporalRoles y down() rol 43)

  | Mutación | Condición eliminada | Prueba que falla |
  |---|---|---|
  | MUT-1a.1-1 temporalRoles | `r.activo = true AND r.eliminado_en IS NULL` en `temporalRolesRaw` | ROL INACTIVO con @Roles: el token decodificado no debe contener el código en roles ni en temporalRoles con isExpired = false |
  | MUT-1a.1-2 temporalRoles | `(ur.fecha_inicio IS NOT NULL AND ur.fecha_inicio > NOW())` en `is_expired` | ROL PROGRAMADO: en temporalRoles aparece con isExpired = true |
  | MUT-1a.1-3 migración down | `activo = true` en `UPDATE catalogos.roles WHERE codigo = '43'` en `down()` | down() del rol 43: dentro de transacción con ROLLBACK, 43 queda con activo=false y eliminado_en=NULL, y ADMIN_TI con activo=true |

  ##### Mutaciones TSK-001.1c (Retirar RolesController/PermissionsController + validación de códigos de rol)

  | Mutación | Condición alterada / eliminada | Prueba que falla (nombre exacto) | Tests |
  |---|---|---|---|
  | MUT-A getRoles | `activo = true AND eliminado_en IS NULL` en `getRoles` | `GET /auth/roles → devuelve exactamente 4 roles activos (SECRETARIA, PRESIDENTE, EVALUADOR, INVESTIGADOR)` | detectada (sin conteo registrado) |
  | MUT-B IA | Validación de código SECRETARIA exclusivo en `ai-assistant-admin` | `PUT /admin/ai-assistant/roles → 403 con PRESIDENTE (solo SECRETARIA tiene acceso)` | detectada (sin conteo registrado) |
  | MUT-D guard | `@Permissions(Permission.USERS_VIEW)` en `GET /auth/roles` | `GET /auth/roles → 200 con SECRETARIA (tiene USUARIOS_VER)` | detectada (sin conteo registrado) |
  | MUT-E activos | `isActive: true` en `find()` de `updateUserRoles` | `PATCH /auth/users/:id/roles con rol inactivo → 400 (activo=false excluido)` | 1 failed, 67 passed |
  | MUT-E2 eliminados | añade `withDeleted: true` al `find()` de `updateUserRoles` (evita el `@DeleteDateColumn` de BaseOrmEntity) | `PATCH /auth/users/:id/roles con ZZ_TEST_DEL (activo=true, eliminado_en=NOW) → 400` | 6 failed, 62 passed |
  | MUT-F código inexistente | elimina `throw BadRequestException` cuando `invalidCodes.length > 0` | `PATCH /auth/users/:id/roles con ["ADMIN_TI"] → 400` · `PATCH /auth/users/:id/roles con ["FOO","EVALUADOR"] → 400` | 4 failed, 64 passed |
  | MUT-G búsqueda por name | añade `...map(c => ({ name: c, isActive: true }))` al `where` del `find()` | **MUT-G no detectable**: ningún nombre de rol activo coincide con los códigos de prueba; la condición adicional nunca retorna filas | 0 failed, 68 passed |
  | MUT-H clock-skew | vuelve a `new Date()` y `fecha_inicio = $n` sin COALESCE en el INSERT y el UPDATE | `sin validFrom: fecha_inicio ≤ NOW() y el guard acepta EVALUADOR (200, no 403)` · 2 unitarias de COALESCE en users.service.spec.ts | 1 E2E failed, 68 skipped · 2 unit failed |

  > **MUT-H0**: pasar `null` sin `COALESCE` guarda `fecha_inicio = NULL`; el guard lo acepta (`fecha_inicio IS NULL OR …`), pero eso no representa el código anterior. No cuenta como detección del reloj.

  ##### Mutaciones TSK-001.1b (Segregación INVESTIGADOR y unicidad SECRETARIA)

  | Mutación | Condición alterada / eliminada | Prueba que falla |
  |---|---|---|
  | M1 SoD | Permitir INVESTIGADOR + Comité en `validateRoleChange` | `debe rechazar mezclar INVESTIGADOR con roles de comité` |
  | M2 SoD comité a inv | Permitir Comité -> INVESTIGADOR en `validateRoleChange` | `debe rechazar asignar INVESTIGADOR si ya tiene rol de comité` |
  | M3 SoD protocolos | Permitir cambio de INVESTIGADOR a Comité con protocolos activos (`count > 0`) | `debe rechazar cambio si tiene protocolos en curso como IP` |
  | M4 Unicidad SECRETARIA | Ignorar superposición de períodos en `validateSingleSecretaria` | `debe rechazar segunda SECRETARIA si los períodos se superponen` |
  | M5 Co-investigador | Omitir conteo de co-investigadores en `users.service.ts:395` | E2E: `rechaza cambio de INVESTIGADOR a comité si es co-investigador de protocolo en curso` (esperaba 400, recibió 200) |
  | M6 Transacción createUser | Guardar usuario antes de validar roles fuera de transacción | E2E: `no persiste el usuario si la asignación de roles viola segregación` (conteo aumentó de 39 a 40) |
  | M7 Unicidad extend | Omitir validación de unicidad de SECRETARIA en `extendTemporaryRole` | E2E: `rechaza prorrogar SECRETARIA si se superpone con otra titular activa` (esperaba 400, recibió 200) |
  | M8 SoD extend | Omitir validación de segregación en `extendTemporaryRole` | E2E: `rechaza prorrogar SECRETARIA si el usuario tiene rol INVESTIGADOR vigente` (esperaba 400, recibió 200) |
  | M9 Concurrencia FOR UPDATE | Omitir `FOR UPDATE` sobre SECRETARIA en `updateUserRoles` | E2E: `dos peticiones concurrentes de asignación de SECRETARIA a usuarios distintos` (ambas tuvieron éxito 200 en lugar de 1 rechazo 400) |
  | M10 Cédula register | Omitir validación previa de cédula única en `register` de `auth.service.ts` | E2E: `rechaza registro con cédula ya registrada (400 con mensaje claro)` (esperaba 400, recibió 500 por error interno de BD) |
  - **Requisitos cubiertos:** `HU-001` (puntos a–j), `RF-001`
  - **Hecho cuando:**
    - La migración, aplicada por el agente solo en `ceish_test_db`, siembra la matriz de permisos canónica (`USUARIOS_GESTIONAR` y todos los permisos de HU-001 c), retira con `eliminado_en` los permisos `PERMISOS_GESTIONAR`, `SEGUIMIENTO_ENMIENDAS`, `TRADUCCION_ANCESTRAL`, `DASHBOARD_SLA` y `CONFIG_INTEGRACIONES`, aplica las reglas de datos existentes del punto h) (revocación de `ADMIN_TI`, unicidad de `SECRETARIA`, segregación `INVESTIGADOR`+`SECRETARIA`, rol inactivo provisional).
    - La migración guarda una copia de `rol_permisos` en una tabla de respaldo antes de reemplazarla, y `down()` la restaura.
    - Si no existe la cuenta de prueba que conserva `SECRETARIA`, la migración falla (no revoca `SECRETARIA` a todos).
    - Solo se desactivan las cuentas con `ADMIN_TI` vigente.
    - La migración quita `ADMIN_TI` de `ai_assistant_config.allowed_roles`.
    - Se retiran RolesController y PermissionsController completos.
    - `ADMIN_TI` y el identificador `ADMIN` salen del código, de los presets de seed y de las pruebas.
    - `Permission.ROLES_ASSIGN` apunta a `USUARIOS_GESTIONAR`.
    - Los alias del enum `Permission` cumplen el punto i).
    - Login, `/auth/me`, refresh y los dos guards aplican el punto j).
    - La segregación de funciones (`INVESTIGADOR` excluyente de roles del comité) se aplica en el registro y en la asignación de roles.
    - La asignación del rol `SECRETARIA` rechaza a un segundo titular vigente (unicidad b2).
    - `allowed_roles` del módulo de IA queda sin `ADMIN_TI`.
    - Hay pruebas E2E con el `PermissionsGuard` REAL (sin `overrideGuard`) que confirman, por cada rol, al menos un permiso permitido y uno denegado.
    - Hay pruebas E2E de la segregación de funciones y de la regla de una sola Secretaría.
    - Hay pruebas E2E con login real que confirman que una cuenta a la que se le revocó `SECRETARIA` recibe 403 tanto en un endpoint con `@Permissions` como en uno con `@Roles`.
    - Hay mutaciones que comprueban que esas pruebas fallan si se quita cada regla.
    - El lint se corre solo sobre los archivos cambiados (`npx eslint <archivos>`, sin `--fix`).

- [x] **TSK-001.1d**: Rechazos del login con código estable y mensajes en español (HU-001 k, spec v3.5.4 — 04/11/2026)
  - **Archivos:** CREAR `src/modules/auth/domain/enums/login-error-code.enum.ts` (`LoginErrorCode`, `LOGIN_ERROR_MESSAGES`) · MODIFICAR `src/modules/auth/application/services/auth.service.ts` (`validateUser`) · CREAR `test/login-errors.e2e-spec.ts`
  - **Cambio:** cada rechazo de `POST /auth/login` devuelve `code` (`INVALID_CREDENTIALS`, `ACCOUNT_DISABLED`, `EMAIL_NOT_VERIFIED`, `ACCOUNT_LOCKED`) en `body.error.code`, con la forma previa (`statusCode`, `message`, `error`). Sin cambios en status, orden de validaciones, lógica de bloqueo ni en `HttpExceptionFilter`.
  - **Resultados (04/11/2026):** 469 unit (58 suites) · E2E `login-errors` 8 + `fixed-roles-matrix` 69 = 77, estable en 2 corridas seguidas · tsc 0 errores · eslint sin errores en los 3 archivos · residuos `@e2e-login.test` en `ceish_test_db` = 0 · suite E2E completa: NO EJECUTADO (la corre el usuario)

  | Mutación | Qué se rompió | Prueba que falla (nombre exacto) | Tests |
  |---|---|---|---|
  | MUT-L1 sin code en bloqueo | `ACCOUNT_LOCKED` lanza `{ statusCode, message, error }` sin `code` | `cuenta bloqueada → 403, ACCOUNT_LOCKED, mensaje en español` · `bloqueo sin cambios: el 3.er fallo responde INVALID_CREDENTIALS y el siguiente ACCOUNT_LOCKED` | 2 failed, 6 passed |
  | MUT-L2 mensaje de verificación | `EMAIL_NOT_VERIFIED` → "Debe verificar su correo electrónico antes de iniciar sesión." (sin "confirma tu correo") | `correo sin verificar → 403, EMAIL_NOT_VERIFIED, mensaje de verificación sin cambios` | 1 failed, 7 passed |
  | MUT-L3 distinguir correo inexistente | correo inexistente → mensaje "El correo no está registrado." | `correo inexistente → 401, INVALID_CREDENTIALS, "Correo o contraseña incorrectos."` · `correo inexistente y contraseña incorrecta devuelven el mismo cuerpo de error` | 2 failed, 6 passed |

  - **Nota frontend:** el mensaje de bloqueo ya no contiene "locked"; el frontend debe reconocer ese caso por `code === 'ACCOUNT_LOCKED'`.

### Módulo: Catálogo de Estados y Etapas del Protocolo (`protocols` / `reception`)

- [x] **TSK-001.2**: Etapa y orden en `catalogos.estados`, y la etapa en los listados de protocolos (RF-EST.1, RF-EST.2 parcial — spec v3.5.5, 04/11/2026)
  - **Requisitos cubiertos:** `RF-EST.1`, `RF-EST.2` (parcial)
  - **Archivos:**
    - CREAR `src/migrations/1890000000000-AddEtapaOrdenToEstados.ts` — columnas `etapa` (varchar, NULL, CHECK de las 6 etapas) y `orden` (smallint, NULL, CHECK 1-6) y siembra por id; `down` quita los CHECK y las columnas.
    - CREAR `src/modules/protocols/infrastructure/database/status.entity.orm.ts` (`StatusOrmEntity`, `catalogos.estados`).
    - CREAR `src/modules/protocols/domain/enums/protocol-stage.enum.ts` (`ProtocolStage`, `PROTOCOL_STAGE_ORDER`).
    - CREAR `src/modules/protocols/domain/services/resolve-protocol-stage.ts` y su `resolve-protocol-stage.spec.ts` (`resolveProtocolStage`).
    - CREAR `test/protocol-stage.e2e-spec.ts`.
    - MODIFICAR `src/modules/protocols/infrastructure/database/protocol.entity.orm.ts` (relación `status`), `src/modules/reception/infrastructure/database/reception.entity.orm.ts` (relación `status`), `src/modules/evaluations/infrastructure/database/protocol-version.entity.orm.ts` (relación `resolutions`, para E4), `src/modules/protocols/protocols.module.ts` (registra `StatusOrmEntity`), `src/modules/protocols/infrastructure/repositories/protocol.typeorm.repository.ts` (joins en `findAll` y `findProtocolsForReception`), `src/modules/protocols/application/mappers/protocol.mapper.ts`, `src/modules/protocols/application/services/protocols.service.ts` (`findAll`), `src/modules/reception/application/services/reception.service.ts` (`getProtocolsForReception`).
  - **Cambio:** `GET /protocols` (y `mis-protocolos`, `mis-subsanaciones`, que usan el mismo `findAll`) y `GET /reception/protocols` agregan `etapa` (código) y `etapaOrden` (1-6, o null). La etapa sale de `resolveProtocolStage` con la regla de RF-EST.1 (protocolo → recepción → RECEPCION; APROBADO pasa a SEGUIMIENTO con resolución emitida para la versión activa). Sin otros cambios en esas respuestas. `findById` no se toca, porque sus llamadores guardan la entidad después y una relación `status` cargada podría pisar `estado_id`.
  - **Pruebas:** unitarias de `resolveProtocolStage` (cada fila de la tabla, la precedencia y la excepción APROBADO); E2E `test/protocol-stage.e2e-spec.ts` contra `ceish_test_db` con datos `ZZ_TEST_` (catálogo por id; `GET /protocols` y `GET /reception/protocols` para NULL+COMPLETO → ASIGNACION, EN_EVALUACION → EVALUACION, APROBADO sin resolución → RESOLUCION, APROBADO con resolución → SEGUIMIENTO, NULL+INICIADO → RECEPCION).
  - **Hecho cuando:** la migración corre en `ceish_test_db` (en `ceish_db` la aplica el usuario), las pruebas nuevas y las existentes pasan, y las mutaciones (precedencia invertida, APROBADO siempre SEGUIMIENTO, COMPLETO → RECEPCION en la semilla, sin join del estado de la recepción, orden por estado) hacen fallar al menos una prueba cada una.
  - **Resultados (04/11/2026):** 509 unit (59 suites; +40 de `resolve-protocol-stage.spec.ts`) · E2E `protocol-stage` 12 + `fixed-roles-matrix` 69 + `login-errors` 8 = 89, estable en 2 corridas seguidas · tsc 0 errores · eslint: 0 errores en los archivos tocados salvo `protocols.service.ts` (10, igual que en `dev`) · migración aplicada en `ceish_test_db` (up, down y up de nuevo); en `ceish_db`: NO EJECUTADO (la aplica el usuario) · convocatorias huérfanas en `ceish_test_db` = 57 · residuos `ZZ_TEST_` y `@e2e-etapas.test` = 0 · suite E2E completa: NO EJECUTADO (la corre el usuario)
  - **Consultas:** `GET /protocols` = 2 SELECT (ids distintos para paginar + principal, como antes) y `GET /reception/protocols` = 1 SELECT; los estados y las resoluciones van por `LEFT JOIN` (`catalogos.estados` ×2, `resolucion.resoluciones`), sin consultas por fila.

  | Mutación | Qué se rompió | Prueba que falla (nombre exacto) | Tests |
  |---|---|---|---|
  | MUT-E1 precedencia invertida | `receptionStatus ?? protocolStatus` | unit: `el estado del protocolo manda sobre el de la recepción` · `APROBADO sin resolución emitida → RESOLUCION (4)` · E2E (en los dos endpoints): `EN_EVALUACION → etapa EVALUACION, etapaOrden 3` · `APROBADO_SIN_RES → etapa RESOLUCION, etapaOrden 4` | unit 2 failed, 38 passed · E2E 4 failed, 8 passed |
  | MUT-E2 APROBADO siempre SEGUIMIENTO | se ignora `resolutionEmitted` | unit: `estado 17 → etapa RESOLUCION` · `APROBADO sin resolución emitida → RESOLUCION (4)` · E2E (en los dos endpoints): `APROBADO_SIN_RES → etapa RESOLUCION, etapaOrden 4` | unit 2 failed, 38 passed · E2E 2 failed, 10 passed |
  | MUT-E3 semilla COMPLETO → RECEPCION | migración: id 10 con `RECEPCION`/1 (revert + run en `ceish_test_db`) | `el catálogo tiene la etapa y el orden esperados por id (E3)` · (en los dos endpoints) `NULL_COMPLETO → etapa ASIGNACION, etapaOrden 2` | E2E 3 failed, 9 passed |
  | MUT-E4 sin join del estado de la recepción | se quita `leftJoinAndSelect('reception.status', …)` en los dos listados | (en los dos endpoints) `NULL_COMPLETO → etapa ASIGNACION, etapaOrden 2` | E2E 2 failed, 10 passed |
  | MUT-E5 orden por estado | `order` = id del estado en lugar de la posición de la etapa | unit: 25 casos (p. ej. `estado 9 → etapa RECEPCION`, `estado 10 → etapa ASIGNACION`) · E2E: 10 casos (todos los de los dos endpoints salvo `NULL_SIN_RECEPCION`) | unit 25 failed, 15 passed · E2E 10 failed, 2 passed |

  - **Notas:**
    - `ProtocolMapper.toResponse` no cambia: lo usan también `GET /protocols/:id` y `POST /protocols`, que cargan el protocolo con `findById` sin los joins. Los listados usan `ProtocolMapper.toListResponse` (= `toResponse` + `toStage`) y `GET /reception/protocols` usa `ProtocolMapper.toStage`.
    - Marca de «resolución emitida» (E4): fila en `resolucion.resoluciones` con `version_id` = versión activa (`fecha_emision` NOT NULL, DEFAULT now()). Hoy `resolutions.service.ts` crea esa fila en la misma transacción en la que pone el protocolo en APROBADO, así que «APROBADO sin resolución» solo aparece con datos cargados fuera de ese flujo.
    - En `ceish_db` el usuario aplica la migración con `MIGRATION_CONFIRM_DB=ceish_db npm run migration:run`.

- [ ] **TSK-001.3**: `etapa` y `etapaOrden` en el resto de endpoints con datos de protocolo (RF-EST.2, resto)
  - **Requisitos cubiertos:** `RF-EST.2`
  - **Endpoints:** `GET /protocols/:id`, `POST /protocols` (requieren cargar el estado sin arriesgar los `save` que siguen a `findById`), `GET /reception/protocol/:id`, `GET /evaluations/protocols/pending-peer-assignment`, `GET /evaluations/my-assignments`, `GET /evaluations/evaluators/dashboard`, `GET /evaluations/peer-assignments/my-pending`, `GET /evaluations/meetings/pending-protocols`, `GET /evaluations/meetings`, `GET /resolutions/protocol/:protocolId`. `CallsController` queda fuera (legacy).
  - **Hecho cuando:** cada endpoint devuelve la etapa calculada con `resolveProtocolStage`, con pruebas E2E.

- [x] **TSK-001.4**: Filtros y acceso de `GET /api/protocols` (RF-EST.3 — spec v3.5.6, 04/11/2026)
  - **Requisitos cubiertos:** `RF-EST.3` (búsqueda, año, etapa), HU-001 c (`PROTOCOLOS_LISTAR`)
  - **Archivos:**
    - CREAR `src/migrations/1900000000000-AddProtocolosListarPermission.ts`: inserta `PROTOCOLOS_LISTAR` («Listar protocolos», `MOD_RECEPCION`) y lo asigna a SECRETARIA y PRESIDENTE (patrón de `FixedRolesMatrix1880000000000`); `down` borra esas 2 filas de `rol_permisos` y el permiso.
    - CREAR `src/modules/protocols/application/dtos/list-protocols-query.dto.ts` (`ListProtocolsQueryDto extends QueryProtocolDto`: `search`, `year`, `etapa`, `limit` máximo 100) y `list-protocols-query.dto.spec.ts`. Es un DTO propio de `@Get()` para que `mis-protocolos` no cambie.
    - CREAR `src/modules/protocols/domain/services/protocol-stage.sql.ts` (`protocolStageSql`: CASE que replica `resolveProtocolStage`).
    - CREAR `src/shared/db/like-pattern.ts` (`escapeLikePattern`) y `like-pattern.spec.ts`.
    - CREAR `test/protocols-list.e2e-spec.ts`.
    - MODIFICAR `src/shared/enums/permission.enum.ts` (`PROTOCOLOS_LISTAR`), `src/modules/protocols/infrastructure/controllers/protocol.controller.ts` (solo el handler `@Get()`), `src/modules/protocols/application/services/protocols.service.ts`, `src/modules/protocols/domain/ports/protocol.repository.port.ts`, `src/modules/protocols/infrastructure/repositories/protocol.typeorm.repository.ts` (`findAll`), `src/modules/protocols/application/mappers/protocol.mapper.ts` (`toListResponse` con `principalInvestigator`), `src/modules/protocols/domain/services/resolve-protocol-stage.ts` (comentario cruzado), `test/fixed-roles-matrix.e2e-spec.ts` (totales 36/22/9/8 = 75).
  - **Cambio:** contrato de RF-EST.3 en spec v3.5.6 (acceso, `search`, `year`, `etapa`, `limit`, `principalInvestigator`). El orden y los campos existentes no cambian.
  - **Pruebas:** unitarias del DTO (`year`, `etapa`, `search` vacío y largo, `limit` 101) y de `escapeLikePattern`. E2E `test/protocols-list.e2e-spec.ts` con guards reales y login real (`secretaria@test.com` y `presidente@test.com` con `E2E_TEST_ACCOUNTS_PASSWORD`; EVALUADOR e INVESTIGADOR `ZZ_TEST_PLIST_` con contraseña generada): 401, 200, 403, `mis-protocolos` 200 para INVESTIGADOR, regresión `?statusId=14`, búsqueda por código, título, coinvestigador y principal, año con y sin recepción (borde 31/12 en hora de Ecuador), etapa (items y suma de totales por etapa = total sin filtro), paginación por etapa, 400 de `limit` y `etapa`, `principalInvestigator`. Datos `ZZ_TEST_PLIST_`, residuos = 0.
  - **Hecho cuando:** la migración pasa up/down/up en `ceish_test_db` (en `ceish_db` la aplica el usuario), las pruebas nuevas y las existentes pasan (E2E completa dos veces) y al menos 6 mutaciones (rol, permiso, escape, EXISTS, año, una rama del CASE) hacen fallar una prueba cada una.
  - **Resultados (04/11/2026, commit 53d2bec):** 561 unit (63 suites; antes 530: +27 de `list-protocols-query.dto.spec.ts` y +4 de `like-pattern.spec.ts`) · E2E `protocols-list` 30/30 en 2 corridas seguidas · E2E completa 18 suites, 311 pruebas (279 + 30 + 2 nuevas de `fixed-roles-matrix`) en 2 corridas seguidas · tsc 0 errores · `nest build` OK · eslint: 0 en los archivos tocados salvo `protocols.service.ts` (10) y `protocol.controller.ts` (1 error y 1 warning), iguales que en `dev` · migración en `ceish_test_db`: antes SECRETARIA 35 / PRESIDENTE 21 / EVALUADOR 9 / INVESTIGADOR 8 y permiso 0 → up 36/22/9/8 y 1 → down 35/21/9/8 y 0 → up 36/22/9/8 y 1 (75 filas para los 4 roles); en `ceish_db`: NO EJECUTADO (la aplica el usuario) · totales por etapa en `ceish_test_db` (con los 21 protocolos de prueba): RECEPCION 130, ASIGNACION 6, EVALUACION 15, RESOLUCION 2, SEGUIMIENTO 3, RENOVACION 0 = 156 = total sin filtro · residuos `ZZ_TEST_PLIST_` / `@e2e-plist.test` (protocolos, versiones, recepciones, investigadores, usuarios, roles de usuario) = 0 · convocatorias huérfanas = 57

  | Mutación | Qué se rompió | Prueba que falla (nombre exacto) | Tests |
  |---|---|---|---|
  | M1 rol | `@Roles(SECRETARIA, PRESIDENTE)` → `@Roles(SECRETARIA)` | `acceso › PRESIDENTE → 200, y ?statusId=14 sigue filtrando EVALUADO` | 1 failed, 29 passed |
  | M2 permiso | sin `@Permissions(PROTOCOLOS_LISTAR)` en `@Get()` | `acceso › PRESIDENTE sin PROTOCOLOS_LISTAR en su rol → 403` | 1 failed, 29 passed |
  | M3 escape | `%${search}%` sin `escapeLikePattern` | `search › "%" se busca literal` · `search › por código: "_" se busca literal (no como comodín)` | 2 failed, 28 passed |
  | M4A EXISTS coinvestigador | `OR FALSE AND EXISTS (… protocolo_investigadores` | `search › por coinvestigador: una sola fila aunque coincidan 2, con total correcto` | 1 failed, 29 passed |
  | M4B EXISTS principal | `OR FALSE AND EXISTS (… catalogos.usuarios` | `search › por investigador principal sin fila en protocolo_investigadores` · `respuesta › principalInvestigator { id, fullName } y los campos previos` | 2 failed, 28 passed |
  | M5 año sin zona | sin `AT TIME ZONE 'UTC' AT TIME ZONE 'America/Guayaquil'` | `year (America/Guayaquil) › 2030: recepción del 31/12 a las 23:30 en Ecuador` · `› 2031: recepción a medianoche del 1/1 y creación (sin recepción) del 31/12 a las 23:59` · `› 2032: nada (la creación de las 04:59 UTC sigue siendo 2031 en Ecuador)` | 3 failed, 27 passed |
  | M7 COALESCE invertido | `COALESCE(creado_en, fecha_recepcion)` | `year › 2030: …` · `year › 2031: …` | 2 failed, 28 passed |
  | M6 CASE APROBADO | `THEN 'SEGUIMIENTO'` → `THEN ps.etapa` | `etapa › RESOLUCION: devuelve solo esa etapa` · `etapa › SEGUIMIENTO: devuelve solo esa etapa` · `etapa › sobre todo ceish_test_db: cada item trae la etapa filtrada y la suma por etapa = total sin filtro` (repetida 2 veces, mismo resultado) | 3 failed, 27 passed |
  | M8 CASE recepción | `WHEN rs.id … THEN 'RECEPCION'` | `etapa › ASIGNACION: devuelve solo esa etapa` · `etapa › RECEPCION: devuelve solo esa etapa` · `etapa › sobre todo ceish_test_db: …` | 3 failed, 27 passed |

  - **Notas:**
    - `principalInvestigator` también aparece en `GET /protocols/mis-protocolos` y `mis-subsanaciones`, que usan el mismo `findAll`/`toListResponse` (cambio aditivo). Esos dos handlers siguen validando con `QueryProtocolDto`.
    - Diferencias con nestjs-best-practices/nestjs-patterns, por seguir el repo: respuesta con mappers (no `ClassSerializerInterceptor` ni DTO de respuesta), `ValidationPipe` global del repo sin `enableImplicitConversion` (`@Type(() => Number)` en el DTO), guards en `src/shared/guards`.
    - La migración usa `as Array<{ id: number }>` en lugar del `eslint-disable` de la 1880; tras ese cambio se repitió down/up en `ceish_test_db` (35/21 → 36/22).
    - En `ceish_db` el usuario aplica la migración con `MIGRATION_CONFIRM_DB=ceish_db npm run migration:run`.

- [x] **Corrección: arranque con SWC** (rama `fix/swc-entidades-circulares`, commit 04d8d3f, 04/11/2026)
  - **Causa:** `nest build` y `nest start --watch` compilan con SWC, que emite `design:type` con la clase de cada propiedad decorada. `f0ca23d` (TSK-001.2) añadió `ProtocolVersionOrmEntity.resolutions` e importó `ResolutionOrmEntity`, que cerró el ciclo protocolo → versión → resolución → protocolo. `ResolutionOrmEntity.protocol` y `.version` no iban en `Relation<>`, así que `node dist/main` fallaba con `ReferenceError: Cannot access 'ProtocolOrmEntity' before initialization` (`resolution.entity.orm.ts:22`). ts-jest y `tsc` no lo reproducen. El contenedor `ceish_api` (`npm run build` + `node dist/main`) habría fallado igual en el próximo `docker compose build`.
  - **Cambio:** las 46 propiedades de relación que faltaban en los 20 `*.entity.orm.ts` van ahora en `Relation<>` (`import type { Relation } from 'typeorm'`); ya lo estaban las otras 14. Sin cambios en columnas, nombres, decoradores, lógica, SWC ni esquema (sin migración).
  - **Regresión:** `test/swc-entities-boot.e2e-spec.ts` compila `src/` con `@swc/core` y las mismas opciones que `nest build` (`swcDefaultsFactory` de `@nestjs/cli`) y carga cada una de las 35 entidades como primer módulo de un proceso nuevo, sin base ni `.env`. Con `resolution.entity.orm.ts` como en `dev` falla en 14 entidades (`ReferenceError: Cannot access 'ProtocolOrmEntity'`/`'ProtocolVersionOrmEntity' before initialization`).
  - **Resultados:** `node dist/main` y `npm run start:dev` → «Nest application successfully started» · tsc 0 · `nest build` OK · eslint 0 en los 21 archivos (también 0 en `dev`) · 561 unit · E2E completa 19 suites, 313 pruebas (311 + 2) en 2 corridas seguidas.
  - **Nota (pruebas E2E):** `real-db-evaluations`, `active-assignments` y `reassignment-history` insertan asignaciones con id fijo (9501–9994). Cuando la secuencia `evaluacion.asignaciones_evaluacion_id_seq` de `ceish_test_db` cruzó esa franja (9926), chocaron con ids de la secuencia (`duplicate key … asignaciones_evaluacion_pkey`, Key (id)=(9911)). Se hizo `setval(…, 10000)` en `ceish_test_db`. Pendiente: que esas pruebas no dependan del valor de la secuencia. `meeting-pdf-real` M4-04 superó una vez su timeout de 60 s con la máquina cargada.

- [ ] **Pendiente aparte (E8):** en `ceish_test_db` faltan las FK hacia `catalogos.estados` que crea `1791000000000-RefactorEstadosDictamenes` (asignaciones_evaluacion, versiones_protocolo, recepciones), aunque la migración figura como aplicada. Revisar en otra tarea.

---

### Módulo: Creación del protocolo (`protocols` / `reception` / `audit`) — spec v3.6.0, 09/11/2026

> Origen: pruebas del 09/11/2026 (protocolos 171 y 173), reunión del 06/11/2026 con la Secretaría y la Presidenta, decisiones de la usuaria del 09/11/2026. Diseño en plan.md §1c. Orden sugerido: 001.5 → 001.7 → 001.8 → 001.9 → 001.10 → 001.6 → 001.14; 001.13 aparte; 001.11 con el rediseño del frontend; 001.12 después del 12/11/2026. Todas las E2E con login real, guards reales, datos `ZZ_TEST_` o correos `@e2e-<tarea>.test`, limpieza en `beforeAll` y `afterAll`, `--runInBand`.

- [x] **TSK-001.5**: Borrador invisible para la Secretaría y envío o reenvío desde `INICIADO`, `INCOMPLETO` o `REQUIERE_SUBSANACION_DOC` (RF-02.3, HU-002 3 y 4, RF-EST.3 punto 5)
  - **Requisitos cubiertos:** `RF-02.3 a–e`, `RF-EST.3` punto 5
  - **Archivos:**
    - MODIFICAR `src/modules/protocols/infrastructure/repositories/protocol.typeorm.repository.ts` (`findProtocolsForReception`: `pendientes` = 15, sin filtro excluye 9; `findAll`: opción para excluir borradores)
    - MODIFICAR `src/modules/protocols/domain/ports/protocol.repository.port.ts` (opción de `findAll`, si hace falta)
    - MODIFICAR `src/modules/protocols/application/services/protocols.service.ts` (`findAll` del handler `@Get()` excluye borradores; `submit` acepta 9, 11 y 20 y rechaza con 409 en cualquier otro estado)
    - MODIFICAR `src/modules/reception/application/services/reception.service.ts` (solo si `updateReceptionStatus` necesita el estado de origen)
    - CREAR `test/protocol-draft-submit.e2e-spec.ts`
    - Función de dominio para la regla de envío: buscar antes equivalentes con Grep; si hace falta un archivo nuevo, se reporta antes de crearlo.
  - **Pruebas (E2E):** borrador recién creado → no aparece en `GET /reception/protocols` (sin filtro y con `status=pendientes`) ni en `GET /protocols` (SECRETARIA y PRESIDENTE); sí en `GET /protocols/mis-protocolos` del investigador · `submit` → recepción en 15 y aparece en `GET /reception/protocols?status=pendientes` y en la fila `VALIDAR` de `GET /secretaria/pendientes` · reenvío desde `INCOMPLETO` (11) → 15 · reenvío desde `REQUIERE_SUBSANACION_DOC` (20) → 15 · segundo `submit` (ya en 15) → 409 y el estado no cambia · `submit` con recepción en 10, 12 y 21 → 409 con mensaje en español y el estado no cambia · `submit` de otro investigador → 400 (sin cambios) · `PROTOCOL_SUBMITTED` con `registro_id` = id · regresión de `test/protocols-list.e2e-spec.ts` y `test/secretaria-pendientes.e2e-spec.ts`.
  - **Mutaciones:** (M1) `pendientes` vuelve a `IN (9, 15)` · (M2) quitar la exclusión del 9 sin filtro · (M3) quitar la exclusión en `findAll` de `GET /protocols` · (M4) `submit` sin validar el estado de origen (código actual) · (M5) excluir el 9 también en `mis-protocolos` · (M6) aceptar solo 9 (sin 11 ni 20) · (M7) aceptar también 15.
  - **Hecho cuando:** las pruebas nuevas y las existentes pasan dos veces seguidas, cada mutación hace fallar al menos una prueba con su nombre exacto, `npx tsc --noEmit` sin errores y `npx eslint` de los archivos tocados no empeora frente a `dev`.
  - **Hecho (09/11/2026, commit 8779421).** Decisiones de la usuaria del 09/11/2026 (A–E): (A) `protocol.controller.ts:61` pasa `{ excludeDrafts: true }` solo en el handler `@Get()`; el filtro `(reception.statusId IS NULL OR reception.statusId <> 9)` va antes de paginar y cuenta en el total · (B) en `test/protocols-list.e2e-spec.ts`, `YEAR_REC_BORDE`, `YEAR_REC_MEDIANOCHE` y `ST_REC` pasan de recepción 9 a 15 (mismas fechas e intención) · (C) CREAR `src/modules/protocols/domain/services/can-submit-protocol.ts` y `.spec.ts` (`SUBMITTABLE_RECEPTION_STATUS_IDS`, `canSubmitProtocol`; sin equivalentes previos); el 409 lo lanza el servicio · (D) 11 y 12 por endpoints reales (`finalize`, `archive-vencimiento`); 10, 20 y 21 con un `UPDATE` solo sobre la recepción del protocolo `ZZ_TEST_DSUB_` creado por la prueba · (E) `submitActiveReception` en el puerto y el repositorio de protocolos: `UPDATE recepcion.recepciones … AND r.estado_id = ANY(9, 11, 20)`, 0 filas → 409. Regresión no prevista: `test/protocol-stage.e2e-spec.ts` (`NULL_INICIADO`, recepción en 9) pasa a esperar que el borrador no aparezca en `GET /protocols` ni en `GET /reception/protocols` (decisión de la usuaria). `reception.service.ts` no se tocó; `updateReceptionStatus` quedó sin uso (su retiro, en otra tarea).
  - **Resultados (09/11/2026):** unit 582 (64 suites; antes 573 en 63: +9 de `can-submit-protocol.spec.ts`) en 2 corridas · E2E `protocol-draft-submit` 20/20 · E2E completa 21 suites, 350 pruebas en 2 corridas seguidas (línea base en `dev`: 20 suites, 330 pruebas; 329 pasan y `swc-entities-boot` falla solo en el worktree temporal por `reflect-metadata` fuera de `node_modules`, y pasa 2/2 en la carpeta del repo) · tsc 0 errores · eslint de los archivos tocados: 13 (10 errores, 3 avisos) frente a 14 en `dev` (`protocols.service.ts` 10 → 9; `protocol.controller.ts` 1 error y 1 aviso, y `protocol-stage.e2e-spec.ts` 2 avisos, iguales; archivos nuevos y `protocols-list` 0) · residuos `ZZ_TEST_DSUB_` / `@e2e-tsk-001-5.test` (protocolos, usuarios, `audit_log`) = 0 · convocatorias huérfanas = 57.
  - **Mutaciones (E2E `protocol-draft-submit`; cada una revertida editando y comprobada con `cmp` contra la copia previa):**

    | Mutación | Prueba que falla | Resultado |
    |---|---|---|
    | M1 `pendientes` vuelve a `IN (9, 15)` | no aparece en GET /reception/protocols?status=pendientes | 1 failed, 19 passed |
    | M2 sin la exclusión del 9 sin filtro | no aparece en GET /reception/protocols sin filtro | 1 failed, 19 passed |
    | M3 sin la exclusión en `findAll` de GET /protocols | no aparece en GET /protocols para SECRETARIA, tampoco en el total · no aparece en GET /protocols para PRESIDENTE | 2 failed, 18 passed |
    | M4 `submit` sin validar el estado de origen (código anterior) | segundo submit (ya en 15) → 409… · submit con la recepción en ARCHIVADO_VENCIMIENTO (12…) → 409… · …COMPLETO (10)… · …EN_CONTROL_DOCUMENTAL (21)… · dos submit simultáneos del mismo borrador: uno 201 y el otro 409 | 5 failed, 15 passed |
    | M5 excluir el 9 también en `mis-protocolos` | sí aparece en GET /protocols/mis-protocolos del investigador | 1 failed, 19 passed |
    | M6 aceptar solo 9 | reenvío desde INCOMPLETO (11, por POST finalize de la Secretaría) → 15 · reenvío desde REQUIERE_SUBSANACION_DOC (20) → 15 (unit: 3 failed, 6 passed) | 2 failed, 18 passed |
    | M7 aceptar también 15 | segundo submit (ya en 15) → 409… · dos submit simultáneos del mismo borrador: uno 201 y el otro 409 (unit: 2 failed, 7 passed) | 2 failed, 18 passed |

  - **Deuda técnica:** `submitActiveReception` escribe en `recepcion.recepciones` desde el módulo de protocolos; lo ideal sería un método en `IReceptionRepository`. **TSK-001.6:** agrega `fecha_recepcion = COALESCE(r.fecha_recepcion, NOW())` al `SET` de ese mismo `UPDATE`; la condición del estado de origen ya está.

- [ ] **TSK-001.6**: `fecha_recepcion` NULL al crear, `NOW()` al enviar y sin pisar al completar; `fecha_constancia` como fecha de documentación completa (RF-02.4, RF-NORM.1) — desbloqueada: pendiente 13 cerrado el 09/11/2026
  - **Requisitos cubiertos:** `RF-02.4 a–g`, `RF-NORM.1` (origen del plazo); cierra los pendientes 10 y 13 de la sección 11
  - **Dependencias:** TSK-001.5 (el `submit` con estado de origen 9)
  - **Archivos:**
    - CREAR `src/migrations/1910000000000-NullableFechaRecepcion.ts` (`DROP NOT NULL`, `DROP DEFAULT`; `down()` rellena NULL con `COALESCE(v.fecha_envio, p.creado_en)` y restaura `NOT NULL DEFAULT now()`). Timestamp a confirmar contra la última migración al implementar.
    - MODIFICAR `src/modules/reception/infrastructure/database/reception.entity.orm.ts` (`nullable: true`, sin `default`), `src/modules/reception/domain/entities/reception.entity.ts` (tipo con null)
    - MODIFICAR `src/modules/reception/application/services/reception.service.ts` (`iniciarRecepcion` :437 con null; `finalizarRevision` :277 y `verificarRequisitos` :660 sin escribir `receptionDate`)
    - MODIFICAR `src/modules/protocols/application/services/protocols.service.ts` (`submit`: `UPDATE … SET fecha_recepcion = COALESCE(fecha_recepcion, NOW()), estado_id = 15 WHERE id = $1 AND estado_id IN (9, 11, 20)`)
    - MODIFICAR `src/modules/reception/application/services/reception.service.ts` también en `finalizarRevision` y `verificarRequisitos` (fijar `fecha_constancia = NOW()` al pasar a 10) y en `emitirConstancia` :835 (`COALESCE(fecha_constancia, NOW())`)
    - MODIFICAR los consumidores del plazo normativo para leer `fecha_constancia` y los demás para tolerar NULL (lista en plan.md §1c)
    - En la misma migración o en una segunda (se decide al implementar y se lista aquí antes de crearla): relleno de `fecha_constancia = fecha_recepcion` donde es NULL y la recepción ya pasó por `COMPLETO` (aprobado el 09/11/2026; reversible: `down()` vuelve a NULL solo las filas que rellenó; el agente la corre solo en `ceish_test_db`, la usuaria en `ceish_db`)
    - CREAR `test/reception-date.e2e-spec.ts`
  - **Pruebas (E2E):** al crear, `fecha_recepcion` IS NULL en la base · tras `submit`, `fecha_recepcion` está entre el `NOW()` de la base antes y después de la petición (sin desfase de zona: comparar con `NOW()`, no con el reloj de Node) · tras `finalizarRevision` y tras `verificarRequisitos(isComplete=true)`, `fecha_recepcion` no cambia · reenvío desde 11 y desde 20 → `fecha_recepcion` sigue siendo la del primer envío · un `submit` rechazado (409) no cambia `fecha_recepcion` · `GET /protocols?year=` con borrador sin fecha usa `creado_en` · la migración pasa up/down/up en `ceish_test_db` · reloj de la API adelantado (como MUT-H de TSK-001.1c) no cambia la fecha guardada · al aprobar (por `finalizarRevision` y por `verificarRequisitos`), `fecha_constancia` queda con `NOW()` de la base · `emitirConstancia` después de aprobar no cambia `fecha_constancia` · el plazo normativo (`responseDeadline` y la advertencia de la convocatoria) cuenta desde `fecha_constancia`, no desde el envío (protocolo con envío y aprobación en días distintos) · para un protocolo ya completo antes de la migración, el plazo calculado es el mismo antes y después del relleno.
  - **Mutaciones:** (M1) `iniciarRecepcion` vuelve a `new Date()` (código actual) · (M2) `submit` con `new Date()` de Node · (M3) `finalizarRevision` vuelve a `receptionDate = now` · (M4) `verificarRequisitos` vuelve a `receptionDate = now` · (M5) quitar `AND estado_id IN (9, 11, 20)` del `UPDATE` · (M5b) `fecha_recepcion = NOW()` sin `COALESCE` (un reenvío pisa el primer envío) · (M6) aprobar sin fijar `fecha_constancia` (código actual) · (M7) `emitirConstancia` vuelve a `certificateDate = now` (código actual) · (M8) `responseDeadline` vuelve a leer `fecha_recepcion` (código actual).
  - **Hecho cuando:** la migración corre en `ceish_test_db` (en `ceish_db` la aplica el usuario con `MIGRATION_CONFIRM_DB`), los cálculos del plazo normativo siguen dando lo mismo para protocolos ya completos, las pruebas pasan dos veces y cada mutación es detectada.

- [x] **TSK-001.7**: `receptionStatus = BORRADOR` con la recepción en `INICIADO` y versión activa 1 (RF-02.5 v3.7.2, HU-002 3)
  - **Requisitos cubiertos:** `RF-02.5`
  - **Archivos:** MODIFICAR `src/modules/protocols/domain/enums/reception-status.enum.ts` (`BORRADOR`), `src/modules/protocols/infrastructure/database/protocol.entity.orm.ts` (getter :162-175) · CREAR `src/modules/protocols/infrastructure/database/protocol.entity.orm.spec.ts` (no había prueba del getter; aprobado el 09/11/2026) · casos en `test/protocol-draft-submit.e2e-spec.ts`.
  - **Pruebas:** unitarias por estado (9 con versión 1 → `BORRADOR`; 9 con versión > 1 → `EVALUACION_SUBSANACIONES` como hoy; 10, 11, 12, 15 sin cambios; sin recepción → lo mismo que hoy) · E2E: `POST /protocols` y `GET /protocols/mis-protocolos` devuelven `BORRADOR`; tras `submit`, `EN_REVISION_SECRETARIA`.
  - **Mutaciones:** (M1) quitar la rama del 9 (código actual: `PENDIENTE_SUBSANACION`) · (M2) devolver `BORRADOR` también para 9 con versión > 1 · (M3) devolver `BORRADOR` también para 15 · (M4) quitar la condición de versión 1 (todo 9 → `BORRADOR`).
  - **Hecho cuando:** pruebas y mutaciones como arriba, y el valor nuevo queda anotado para el contrato del frontend.
  - **Hecho (09/11/2026).** Decisiones de la usuaria del 09/11/2026: (1) `BORRADOR` solo con 9 y versión activa 1 (spec v3.7.2, RF-02.5 y alcance de RF-02.7) · (2) `?receptionStatus=BORRADOR` queda aceptado tal como resulta del enum (`@IsEnum` en `query-protocol.dto.ts:14-17`): cae en `reception.statusId = 9` por la rama por defecto; en `GET /protocols` no devuelve nada (TSK-001.5 excluye los borradores) y en `mis-protocolos` filtra los borradores del investigador; el DTO no se tocó · (3) CREAR `protocol.entity.orm.spec.ts`. Además, con aprobación: cast solo de tipo en `protocol.typeorm.repository.ts:148` (`(receptionStatus as string) === 'ARCHIVADO'`), porque con el valor nuevo tsc daba TS2367; no cambia el comportamiento. Ningún consumidor del backend dependía de que 9 devolviera `PENDIENTE_SUBSANACION`.
  - **Resultados (09/11/2026):** unit 595 (65 suites; antes 582 en 64: +13 de `protocol.entity.orm.spec.ts`) en 2 corridas · E2E `protocol-draft-submit` 23/23 (+3 de TSK-001.7) · E2E completa 21 suites, 353 pruebas en 2 corridas seguidas (antes 350), incluida `swc-entities-boot` · tsc 0 errores · eslint de los archivos tocados: 0 (en `dev`, 0; el archivo del repositorio de `dev` analizado con el enum nuevo da 1, el mismo TS2367 que resuelve el cast) · residuos `ZZ_TEST_DSUB_` / `@e2e-tsk-001-5.test` = 0 · convocatorias huérfanas = 57.
  - **Mutaciones (unitaria `protocol.entity.orm.spec.ts` y E2E `protocol-draft-submit`; cada una revertida editando y comprobada con `cmp`):**

    | Mutación | Prueba que falla | Resultado |
    |---|---|---|
    | M1 quitar la rama del 9 | unit: recepción 9, versión 1 → BORRADOR · E2E: POST /api/protocols responde receptionStatus BORRADOR · GET /protocols/mis-protocolos devuelve receptionStatus BORRADOR | unit 1 failed, 12 passed · E2E 2 failed, 21 passed |
    | M2 `BORRADOR` también para 9 con versión > 1 | unit: recepción 9, versión 2 → EVALUACION_SUBSANACIONES | unit 1 failed, 12 passed · E2E 0 failed (no hay caso E2E de versión 2) |
    | M3 `BORRADOR` también para 15 | unit: recepción 15, versión 1 → EN_REVISION_SECRETARIA · recepción 15, versión 2 → EN_REVISION_SECRETARIA · E2E: después de submit, mis-protocolos devuelve receptionStatus EN_REVISION_SECRETARIA (ya no BORRADOR) | unit 2 failed, 11 passed · E2E 1 failed, 22 passed |
    | M4 quitar la condición de versión 1 | unit: recepción 9, versión 2 → EVALUACION_SUBSANACIONES | unit 1 failed, 12 passed · E2E 0 failed |

  - **Dependencia del frontend (tarea en el repo del frontend):** el valor nuevo `BORRADOR` llega en `receptionStatus`. Ya existe: alias `BORRADOR → INICIADO` (`estado.alias.ts:5`), `ProtocolStatus.BORRADOR` y `EstadoProtocolo.BORRADOR`, etiqueta «Borrador» (`protocol-workspace.component.ts:732`, `dashboard-home.page.ts:599`), botón «Completar / Editar» para `BORRADOR` (`detalle-protocolo.page.ts:194-205`) y `estado: p.receptionStatus` en `protocolo.service.ts:312, 364, 392`. Falta: verificar en pantalla que el borrador ya no se muestra como «requiere subsanación» (antes llegaba `PENDIENTE_SUBSANACION`, que `estado.alias.ts:10` traduce a `REQUIERE_SUBSANACION_DOC`) y que `mis-protocolos` no ofrece «Subir correcciones» a un borrador.
  - **Hallazgos para tareas aparte (no se arreglaron):** (a) el getter devuelve `'ARCHIVADO'` para 12, que no está en `ReceptionStatus` · (b) frontend `subsanacion.page.ts:1124-1129` filtra `GET /reception/protocols` por `EVALUACION_SUBSANACIONES`, y desde TSK-001.5 esa bandeja ya no recibe el 9: revisar si esa pantalla dejó de mostrar protocolos · (c) sugerencia: mover la regla del getter a una función de dominio pura.

- [x] **TSK-001.8**: Título con trim y entre 20 y 200 caracteres (RF-02.2, HU-002 1)
  - **Requisitos cubiertos:** `RF-02.2`
  - **Archivos:** MODIFICAR `src/modules/protocols/application/dtos/create-protocol.dto.ts` · CREAR `src/modules/protocols/application/dtos/create-protocol.dto.spec.ts` · casos E2E en `test/protocol-draft-submit.e2e-spec.ts`.
  - **Pruebas:** unitarias con `plainToInstance` + `validate`: 19 caracteres → error; 20 → válido; 200 → válido; 201 → error; `"   " + 19 caracteres + "   "` → error; `"  " + 20 caracteres + "  "` → válido y guardado sin espacios; solo espacios → error; no string → error. E2E: `POST /protocols` con título corto → 400 con mensaje en español; con espacios alrededor → 201 y `title` recortado en la respuesta y en la base.
  - **Mutaciones:** (M1) sin `@Transform` (trim) · (M2) `@Length(20, 1000)` · (M3) sin `@Length` (código actual: solo `@IsNotEmpty`).
  - **Edición (spec v3.6.1, pendiente 16 cerrado):** hoy no hay endpoint ni DTO de edición del protocolo en el backend (verificado el 09/11/2026: sin `@Put`/`@Patch` en `protocol.controller.ts`, sin `UpdateProtocolDto`), así que esta tarea no tiene nada más que tocar. Si una tarea futura crea un DTO de edición con `title`, debe reutilizar esta misma validación (no duplicarla) y probar los mismos bordes.
  - **Hecho cuando:** pruebas y mutaciones como arriba; la regla del frontend va en su propia tarea del repo del frontend.
  - **Hecho (09/11/2026, 826142c).** `title` en `CreateProtocolDto`: `@Transform` con trim solo si es string, `@IsString` y `@Length(20, 200)` con el mensaje «El título debe tener entre 20 y 200 caracteres»; sale `@IsNotEmpty` (lo cubre `@Length`). El `ValidationPipe` global ya tenía `transform: true` (`validation.pipe.ts:9`, `main.ts:40`). El servicio no cambió: guarda `cleanData.title` (`protocols.service.ts:156`), que ya llega recortado. No había helper de trim en el repo (los `@Transform` de `create-place.dto.ts` y `create-call.dto.ts` son alias de nombres). Sin archivo ni decorador nuevo para la edición: TSK-001.14 deriva su DTO con `PartialType`/`OmitType` de `@nestjs/swagger`, que heredan los metadatos de class-validator y class-transformer. En la E2E, la limpieza usa `ltrim(titulo) LIKE` para borrar también un título guardado con espacios si el recorte fallara. Sin migraciones; la columna sigue en 1000 y los protocolos existentes no se tocan.
  - **Resultados (09/11/2026):** unit 607 (66 suites; antes 595 en 65: +12 de `create-protocol.dto.spec.ts`) en 2 corridas · E2E `protocol-draft-submit` 25/25 (+2 de TSK-001.8) · E2E completa 21 suites, 355 pruebas en 2 corridas seguidas (antes 353), incluida `swc-entities-boot` · tsc 0 errores · eslint de los archivos tocados: 0 (en `dev`, 0).
  - **Mutaciones (unitaria `create-protocol.dto.spec.ts` y E2E `protocol-draft-submit`; cada una revertida editando y comprobada con `cmp`):**

    | Mutación | Prueba que falla | Resultado |
    |---|---|---|
    | M1 sin `@Transform` (sin trim) | unit: "   " + 19 caracteres + "   " → error (se valida después del recorte) · "  " + 20 caracteres + "  " → válido y queda sin espacios · solo espacios → error · E2E: POST /api/protocols con espacios alrededor → 201 y title recortado en la respuesta y en la base | unit 3 failed, 9 passed · E2E 1 failed, 24 passed |
    | M2 `@Length(20, 1000)` | unit: 201 caracteres → error con el mensaje del rango | unit 1 failed, 11 passed · E2E 0 failed (no hay caso E2E de más de 200) |
    | M3 sin `@Length` (solo `@IsNotEmpty`, código anterior) | unit: 19 caracteres → error con el mensaje del rango · 201 caracteres → error con el mensaje del rango · "   " + 19 caracteres + "   " → error (se valida después del recorte) · E2E: POST /api/protocols con un título corto → 400 con el mensaje en español y sin protocolo | unit 3 failed, 9 passed · E2E 1 failed, 24 passed |

- [x] **TSK-001.9**: `PROTOCOL_CREATED` con `registro_id` y sin cédulas ni teléfonos (RF-02.6)
  - **Requisitos cubiertos:** `RF-02.6 a–b`
  - **Archivos:** MODIFICAR `src/shared/interceptors/audit.interceptor.ts`, `src/modules/protocols/infrastructure/controllers/protocol.controller.ts` (solo el handler `create`, para dejar `request.auditDetails` saneado) · función pura de saneo: buscar antes equivalentes; archivo nuevo solo si se reporta · CREAR `test/protocol-created-audit.e2e-spec.ts`.
  - **Pruebas:** primero una E2E que reproduce el fallo (fila `PROTOCOL_CREATED` con `registro_id` NULL) · después: `registro_id` = id del protocolo creado; `datos_nuevos` sin `identification`, `phone` ni `sponsorPhone` en ningún nivel (también dentro de `investigators`), con el resto de campos · `PROTOCOL_SUBMITTED` y `DOCUMENT_UPLOADED` siguen con su `registro_id` · unitarias de la función de saneo.
  - **Mutaciones:** (M1) volver a `data?.id` (código actual) · (M2) `auditDetails` = `request.body` sin sanear (código actual) · (M3) sanear solo el primer nivel (deja las cédulas de `investigators`).
  - **Hecho cuando:** pruebas y mutaciones como arriba y la causa confirmada queda escrita en las notas de la tarea.
  - **Hecho (09/11/2026, e9f88e7).** Causa confirmada: `AuditInterceptor` se registra como `APP_INTERCEPTOR` durante `NestFactory.create` (`scanner.js:375`), antes de `app.useGlobalInterceptors(new ResponseInterceptor())` (`main.ts:39`); el primero de la lista global es el exterior (`interceptors-consumer.js:21`), así que la auditoría recibe `{ data, statusCode, message }` y `data.id` es undefined. La E2E con `ResponseInterceptor` registrado como en `main.ts` lo reprodujo antes del cambio (`registro_id` Expected: id, Received: null; `datos_nuevos` con `identification`, `phone` y `sponsorPhone`). Cambios: (1) `audit.interceptor.ts`: `registro_id = data.id || :id || data.data.id`, y `data.data.id` solo si la ruta no tiene ningún parámetro y el id es entero (decisión A del 09/11/2026; `registro_id` es INT: un uuid hace fallar el INSERT y el `catch` del interceptor pierde la fila). No cambian el orden de los interceptores ni el contrato de la respuesta. (2) CREAR `src/shared/utils/omit-personal-data.ts` (+ `.spec.ts`): copia profunda sin las claves dadas en ningún nivel, sin modificar el original (decisión B: en `shared/utils` porque la usarán otros módulos; no había equivalente, solo `sanitizeFilenameBackend`). (3) Handler `create` de `protocol.controller.ts`: `req.auditDetails = omitPersonalData(req.body, PROTOCOL_AUDIT_OMITTED_KEYS)`; la lista (`identification`, `phone`, `sponsorPhone`, `contactPhone`, `sponsorRuc`, decisión D) vive en el controlador, junto al futuro handler de `PROTOCOL_UPDATED` (TSK-001.14). Nombres y correos se quedan. (4) CREAR `src/shared/interceptors/audit.interceptor.spec.ts` (unitarias del interceptor sin la app, pedidas en el prompt). No se tocaron filas existentes de `audit_log` ni hubo migraciones.
  - **Acciones que empiezan a guardar `registro_id`** (rutas sin parámetros con id entero en la respuesta): `PROTOCOL_CREATED` (id del protocolo, E2E), `USER_CREATED` (id del usuario, E2E), `RESOLUTION_CREATED` y `EVALUATION_SUBMITTED` (id entero del registro creado, según lo que devuelve el servicio; sin E2E propia) y `EVALUATOR_PROFILE_CREATED` (lo haría cuando el endpoint deje de responder 500, ver Notas). **Sin cambio:** las rutas con `:id` (`PROTOCOL_SUBMITTED`, `DOCUMENT_UPLOADED` de protocols, `PROTOCOL_TIMELINE_ACCEPTED`, `USER_*` con `:id`, `PLACE_UPDATED/DELETED`, `EVALUATOR_PROFILE_UPDATED/DELETED`, `MINUTES_SIGNED`, `PEER_RISK_SUBMITTED`, `assign-peer-evaluators`); las rutas con `:protocolId`, `:documentId` u otros (`RECEPTION_*`, `REQUIREMENTS_VERIFIED`, `DOCUMENT_UPLOADED` de recepción, `DOCUMENTS_BULK_UPLOADED`, `DOCUMENT_VALIDATED`, `DOCUMENT_VIEWED`, `DOCUMENT_DOWNLOAD_URL_GENERATED`, `REQUIREMENT_STATUS_UPDATED`); `PLACE_CREATED` y `CALL_CREATED` (id uuid: siguen con NULL y la fila se guarda, E2E); `PEER_EVALUATORS_ASSIGNED` (`/assign`, arreglo), `EVALUATOR_REASSIGNED` (objeto sin `id`) y `PLACE_CREATED` de meetings (ya devuelve `{ data }`, queda doblemente envuelto).
  - **Notas:** `POST /evaluations/profiles` responde 500 hoy (`null value in column "nombre"`: el DTO trae `nombre` y la entidad mapea `name`); no se corrigió aquí, por eso la E2E de otro módulo usa `USER_CREATED`. Hallazgo de seguridad reportado aparte (cuerpos con contraseña en `datos_nuevos` cuando nadie llena `auditDetails`).
  - **Resultados (09/11/2026):** unit 617 (68 suites; antes 607 en 66: +5 de `omit-personal-data.spec.ts` y +5 de `audit.interceptor.spec.ts`) en 2 corridas · E2E `protocol-created-audit` 7/7 · E2E completa 22 suites, 362 pruebas en 2 corridas seguidas (antes 21 y 355), incluida `swc-entities-boot` · tsc 0 errores · eslint: `audit.interceptor.ts` 18 problemas (17 errores, 1 aviso), igual que en `dev`; `protocol.controller.ts` 2 (1 error, 1 aviso), igual que en `dev`; archivos nuevos 0 · residuos en `ceish_test_db` después de las corridas: 0 protocolos, 0 usuarios, 0 lugares y 0 filas de `audit_log` de la prueba.
  - **Mutaciones (unitarias `audit.interceptor.spec.ts` y `omit-personal-data.spec.ts`, E2E `protocol-created-audit`; cada una revertida editando y comprobada con `cmp`):**

    | Mutación | Prueba que falla | Resultado |
    |---|---|---|
    | M1 solo `data.id` (código anterior) | unit: id en data.data.id (respuesta envuelta por ResponseInterceptor) sin parámetros de ruta · E2E: POST /protocols deja una fila PROTOCOL_CREATED con registro_id = id del protocolo creado · USER_CREATED (POST /auth/users) guarda registro_id = id del usuario creado | unit 1 failed, 4 passed · E2E 2 failed, 5 passed · cmp OK |
    | M2 sin saneo (cuerpo completo, código anterior) | E2E: datos_nuevos no contiene ninguna cédula ni teléfono de los enviados (en todo el JSON) · datos_nuevos no tiene las claves identification, phone ni sponsorPhone y conserva el resto | E2E 2 failed, 5 passed · cmp OK |
    | M3 saneo solo del primer nivel | unit: quita las claves dentro de los arreglos y de objetos anidados · no toca los demás campos · no modifica el objeto original · E2E: las dos de M2 | unit 3 failed, 2 passed · E2E 2 failed, 5 passed · cmp OK |
    | M4 el saneo modifica el objeto original | unit: no modifica el objeto original | unit 1 failed, 4 passed · E2E 0 failed (con `transform: true` el DTO es otro objeto) · cmp OK |
    | M5 sin exigir id entero (acepta uuid) | unit: un id de respuesta que no es entero (uuid) no se usa: registro_id es INT · E2E: PLACE_CREATED (id uuid) sigue guardando su fila, con registro_id NULL (`invalid input syntax for type integer`) | unit 1 failed, 4 passed · E2E 1 failed, 6 passed · cmp OK |
    | M6 sin exigir ruta sin parámetros | unit: con otro parámetro de ruta (:protocolId) no toma el id de la respuesta envuelta | unit 1 failed, 4 passed · E2E 0 failed (no hay caso E2E con :protocolId) · cmp OK |

- [ ] **TSK-001.10**: Catálogo: CONFIDENCIALIDAD, CONFLICTO_INTERES y ANEXO_5 obligatorios en EI e IO (RF-03.3)
  - **Requisitos cubiertos:** `RF-03.3 a–c`
  - **Archivos:** CREAR `src/migrations/1920000000000-RequisitosObligatoriosEiIo.ts` (timestamp a confirmar; por `codigo_anexo`, aborta si falta un código o su relación EI/IO; `down()` restaura las condiciones anteriores por código) · CREAR `test/requirements-by-type.e2e-spec.ts`.
  - **Pruebas:** E2E: crear EI sin marcas → 10 requisitos (lista exacta de RF-03.3); IO sin marcas → 9; EI con población indígena → 12; IO con población indígena → 11; EC sin cambios frente a antes · el checklist de un protocolo `ZZ_TEST_` creado antes de la migración no cambia · migración up/down/up en `ceish_test_db` con conteos antes y después · la migración no usa ids (revisión del archivo).
  - **Mutaciones:** (M1) dejar `CONFIDENCIALIDAD` con `["muestras","vulnerable"]` (catálogo actual) → EI 9 / IO 8 · (M2) actualizar solo EI → IO sin marcas sigue en 6 · (M3) `UPDATE` por id en lugar de por código con un id distinto en `ceish_test_db` (si no se puede reproducir, «no detectable: <razón>»).
  - **Hecho cuando:** la migración corre en `ceish_test_db` (en `ceish_db` la aplica el usuario), pruebas y mutaciones como arriba. La reconstrucción del catálogo en una base nueva va en TSK-001.13.

- [ ] **TSK-001.11** *(para después, con el rediseño del frontend)*: Ciclo del borrador (RF-02.7)
  - **Requisitos cubiertos:** `RF-02.7 a–d`
  - **Alcance (pendiente 14 cerrado el 09/11/2026; precisado en spec v3.7.2):** todo aplica **solo a la versión 1 con su recepción en 9**; una versión > 1 en 9 es una subsanación en curso y no se elimina, no cuenta como borrador abierto ni se puede descartar. Eliminación automática a los 8 días de calendario desde la creación sin envío (`eliminado_en` + borrado de archivos en R2), fecha de eliminación en las respuestas del borrador para mostrarla en pantalla, un solo borrador abierto por investigador (rechazo en `POST /protocols`), «Descartar borrador». Sin avisos por correo.
  - **Dependencias:** TSK-001.5 (borrador = recepción en 9), rediseño del frontend (pantalla con la fecha de eliminación y botón «Descartar»).
  - **Archivos:** se definen con el diseño del frontend; los nuevos se listan aquí con Acción CREAR antes de implementar.
  - **Pruebas y mutaciones (previstas):** reloj forzado (`jest.useFakeTimers` o `NOW()` simulado) en los días 7, 8 y 9 de calendario, incluido un borrador creado a las 23:30 de Ecuador (borde de día en America/Guayaquil); la fecha de eliminación de la respuesta coincide con la del job; editar el borrador no mueve la fecha; segundo borrador rechazado; descartar borra el protocolo y sus archivos (almacenamiento simulado en unitarias); mutaciones: sin filtro de estado 9 (borraría protocolos enviados), sin la condición de versión 1 (borraría una subsanación de versión en curso), sin `eliminado_en IS NULL` en el conteo de borradores, borrado físico en lugar de soft delete, días laborables en lugar de calendario, contar desde la última modificación.
  - **Hecho cuando:** el frontend tiene el flujo y las pruebas y mutaciones pasan como en las demás tareas.

- [x] **TSK-001.12**: Trabajo de titulación (tesis) al crear el protocolo (RF-19.1 v3.7.4, pendiente 11 cerrado el 14/11/2026)
  - **Requisitos cubiertos:** `RF-19.1`, `RF-19.1 a–d`
  - **Decisión (usuaria, 14/11/2026):** bandera `isThesis` (`public.protocolos.es_tesis`, `false` por defecto). Con tesis, el checklist suma `TESIS_ANTIPLAGIO` «Captura del informe antiplagio» y `TESIS_OFICIO_TUTOR` «Oficio o certificado del tutor», obligatorios, en todos los tipos de estudio (`IO`, `EI`, `EC`, `EX`; `EX` está inactivo y se incluye igual). Se suben en PDF como el resto: `isValidPdfExtension` no cambia. Reemplazan a TSK-19.1. `riesgoMayor` (pendiente 15) y los formatos descargables (pendiente 18) pasan a TSK-001.17 y TSK-001.18.
  - **Archivos:**
    - CREAR `src/migrations/1940000000000-AddThesisFlagAndRequirements.ts`: `ADD COLUMN IF NOT EXISTS es_tesis BOOLEAN NOT NULL DEFAULT FALSE`; inserta los dos códigos en `catalogos.tipos_documento` por `codigo_anexo` solo si no existen, con `condicion_json.condiciones_por_tipo` = `["tesis"]` para cada código de `catalogos.tipos_estudio`, y sus filas en `catalogos.tipo_documento_estudio` (obligatorio); `down()` borra las filas de los dos códigos y la columna. Se aplica en `ceish_test_db`; en `ceish_db` la aplica la usuaria con `MIGRATION_CONFIRM_DB`.
    - MODIFICAR `src/modules/protocols/application/dtos/create-protocol.dto.ts` (`isThesis?: boolean`, `@IsOptional() @IsBoolean()`).
    - MODIFICAR `src/modules/protocols/infrastructure/database/protocol.entity.orm.ts` (columna `es_tesis`).
    - MODIFICAR `src/modules/protocols/application/services/protocols.service.ts` (guarda `isThesis`).
    - MODIFICAR `src/modules/protocols/application/services/requirements.service.ts` (flag `tesis`).
    - MODIFICAR `src/modules/reception/application/services/reception.service.ts` (pasa `tesis` en `finalizarRevision`, `iniciarRecepcion` y `verificarRequisitos`).
    - MODIFICAR `src/modules/protocols/infrastructure/controllers/protocol.controller.ts` (`GET /protocols/requirements?tesis=`).
    - MODIFICAR `src/modules/protocols/application/mappers/protocol.mapper.ts` (`isThesis` en `toResponse`; `hasExternalInstitutions` e `isIndigenousPopulation` quedan fuera, pendiente 20).
    - CREAR `src/modules/protocols/application/services/requirements.service.spec.ts`.
    - CREAR `test/protocol-thesis.e2e-spec.ts`.
  - **Pruebas:** unitarias de `calcularRequeridos` (con `tesis: true` aparecen los dos códigos; con `false` o sin el flag, no; tesis + `poblacionIndigena` suma los de ambos). E2E con login real, títulos `ZZ_TEST_`, limpieza en `beforeAll` y `afterAll`: `POST /protocols` con `isThesis: true` deja 2 requisitos más que con `false`; `GET /protocols/:id` devuelve `isThesis`; `GET /protocols/requirements?tesis=true` devuelve 2 más; subir PDF a `TESIS_ANTIPLAGIO` responde 201 y un `.png` responde 400; residuos en 0.
  - **Mutaciones:** (M1) sin `tesis` en `iniciarRecepcion` · (M2) sin guardar `isThesis` en `protocols.service.ts` · (M3) sin `isThesis` en el mapper · (M4) `condicion_json` vacío (el requisito sale siempre) · (M5) sin `tesis` en `verificarRequisitos`.
  - **Hecho cuando:** pruebas nuevas y existentes pasan dos veces, mutaciones detectadas, `tsc` sin errores, eslint de los archivos tocados sin empeorar, residuos en 0 en `ceish_test_db`.
  - **Resultados (14/11/2026, código `5744458`, docs `86cd53a`):**
    - Migración `1940000000000` aplicada solo en `ceish_test_db` (antes: 0 filas con `TESIS_%` y sin `es_tesis`; después: 2 tipos de documento, 8 filas en `tipo_documento_estudio` (IO, EI, EC, EX), columna `es_tesis`; `revert` y `run` probados). En `ceish_db`: pendiente, la aplica la usuaria.
    - `npx tsc --noEmit`: exit 0 (dos veces). Unitarias: `Tests: 641 passed, 641 total` (dos veces; línea base 636 + 5 nuevas).
    - `test/protocol-thesis.e2e-spec.ts`: 14 de 15 pasan. El caso «verificación de la Secretaría» (agregado para detectar M5: `PATCH /reception/protocol/:id/verify` con tesis y sin los 2 documentos → 400 que los nombra) **NO EJECUTADO**: falta `E2E_TEST_ACCOUNTS_PASSWORD` en el entorno del agente.
    - E2E completa `--runInBand`, dos veces: `Test Suites: 17 passed, 8 failed, 25 total` · `Tests: 272 passed, 115 failed, 387 total`. Las 115 fallas son todas `ABORT: falta E2E_TEST_ACCOUNTS_PASSWORD` (protocol-thesis 1, protocol-draft-submit 25, protocols-list 30, meetings-next 17, protocol-created-audit 7, secretaria-pendientes 25, audit-secrets 3, evaluator-profiles 7). Con la contraseña: NO EJECUTADO.
    - Residuos `ZZ_TEST_` y `@e2e-tsk-001-12.test`: 0. Convocatorias huérfanas: 57 (igual que antes).
    - eslint: archivos nuevos 0 problemas; modificados igual que `dev` (protocols.service 9 = 9, requirements.service 5 = 5, protocol.controller 2 = 2, los demás 0 = 0).
  - **Mutaciones** (E2E `protocol-thesis`; el total incluye el caso de la Secretaría, que falla por la contraseña):

    | Mutación | Qué se rompió | Pruebas que fallan | Línea |
    |---|---|---|---|
    | M1 | sin `tesis` en `iniciarRecepcion` | checklist con 2 más; .png 400; PDF en TESIS_ANTIPLAGIO y TESIS_OFICIO_TUTOR | `Tests: 5 failed, 10 passed, 15 total` |
    | M2 | sin guardar `isThesis` en `protocols.service.ts` | es_tesis guardado; checklist; GET /:id true; mis-protocolos; .png; 2 PDF | `Tests: 8 failed, 7 passed, 15 total` |
    | M3 | sin `isThesis` en `ProtocolMapper.toResponse` | GET /:id true y false; mis-protocolos | `Tests: 4 failed, 11 passed, 15 total` |
    | M4 | `condiciones_por_tipo: {}` en la migración (aplicada en `ceish_test_db`, luego restaurada) | checklist con 2 más; sin tesis no los tiene; requirements IO, EI, EC y EX | `Tests: 7 failed, 8 passed, 15 total` |
    | M5 | sin `tesis` en `verificarRequisitos` | «con tesis y solo los demás requisitos subidos responde 400 y nombra los 2 documentos de tesis» (`Expected: 400`, `Received: 200`) | `Tests: 1 failed, 14 passed, 15 total` |

    Después de cada reversión: `git diff --stat -- src` → `7 files changed, 25 insertions(+)` (sin la mutación). M5 (15/11/2026, sobre `5744458` ya commiteado): revertida editando; `cmp` contra la copia previa → idénticos; `git diff --stat -- src` vacío.
  - **Cierre (15/11/2026, con `E2E_TEST_ACCOUNTS_PASSWORD` en el entorno; código sin cambios desde `5744458`):**
    - `test/protocol-thesis.e2e-spec.ts --runInBand`: `Tests: 15 passed, 15 total` (incluye el caso de la Secretaría).
    - M5 detectada (ver tabla).
    - E2E completa `--runInBand`, dos veces: `Test Suites: 25 passed, 25 total` · `Tests: 387 passed, 387 total` (las 8 suites que fallaban por la contraseña pasan).
    - `npx tsc --noEmit`: exit 0. Unitarias: `Test Suites: 71 passed, 71 total` · `Tests: 641 passed, 641 total`.
    - `ceish_test_db` (`SELECT current_database()` → `ceish_test_db`): protocolos `ZZ_TEST_%` 0, usuarios `@e2e-tsk-001-12.test` 0; convocatorias huérfanas 57 (igual que antes).
    - Pendiente fuera de esta marca: aplicar la migración `1940000000000` en `ceish_db` (la aplica la usuaria con `MIGRATION_CONFIRM_DB`). `finalizarRevision` también recibe `tesis` y no tiene prueba propia.

- [ ] **TSK-001.17** *(Por hacer; no se implementa en TSK-001.12)*: `POLIZA_RC` e `IDONEIDAD_INST` con `riesgoMayor` (pendiente 15)
  - **Requisitos cubiertos:** `RF-03.3`
  - **Hecho cuando:** la Secretaría confirma en qué etapa y con qué plazo se piden, el spec se actualiza con RF y EARS, y la tarea lista archivos, pruebas y mutaciones.

- [x] **TSK-001.18**: Requisito → plantilla para «Descargar formato» del investigador (RF-18.1 v3.7.5, pendiente 18 cerrado el 16/11/2026)
  - **Requisitos cubiertos:** `RF-18.1 a–d`
  - **Decisión (usuaria, 15/11/2026 y 16/11/2026):** un botón «Descargar formato» por requisito que tenga plantilla, sin ZIP para el investigador. Relación con la columna `catalogos.tipos_documento.codigo_plantilla` (clave foránea a `sistema.plantillas_documentos(codigo)`), sin convención implícita. El checklist devuelve `templateCode` (no una URL) y la descarga `{ downloadUrl }`. El fallo de `GET /resolutions/templates/observations-response` va en TSK-001.19.
  - **Línea base (Paso 0, 16/11/2026):** `GET /documents/templates/:code/download` usa `@Redirect` y el `ResponseInterceptor` global envuelve el retorno en `{ data, statusCode, message }`; NestJS lee `result.url` del valor envuelto (`router-response-controller.js:18-25`) y redirige a `https://nestjs.com`. En `ceish_test_db` solo existe la plantilla `RESPUESTA_OBSERVACIONES`; nada relaciona requisitos con plantillas; `codigo_anexo` no es UNIQUE (0 duplicados). El consentimiento informado del catálogo es `CONSENTIMIENTO` (id 21, «Formulario de Consentimiento Informado»).
  - **Archivos:**
    - CREAR `src/migrations/1950000000000-AddTemplateCodeToRequirements.ts`: valida primero (bloque `DO` con `RAISE EXCEPTION`) que cada `codigo_anexo` de la relación exista exactamente una vez con `eliminado_en IS NULL`; `ADD COLUMN IF NOT EXISTS codigo_plantilla VARCHAR(100) NULL` con la clave foránea; inserta las 8 plantillas (`ANEXO_1` a `ANEXO_6`, `CONFIDENCIALIDAD`, `CONFLICTO_INTERES`) con `ruta_archivo` NULL y `ON CONFLICT (codigo) DO NOTHING`; relaciona `ANEXO_1`, `ANEXO_2`, `ANEXO_4`, `ANEXO_5`, `ANEXO_6`, `CONFIDENCIALIDAD`, `CONFLICTO_INTERES` con su mismo código y `CONSENTIMIENTO` con `ANEXO_3`. `down()` quita la columna y borra esas 8 plantillas solo si siguen sin archivo. Se aplica en `ceish_test_db`; en `ceish_db` la aplica la usuaria con `MIGRATION_CONFIRM_DB`.
    - MODIFICAR `src/modules/protocols/infrastructure/database/tipo-documento.entity.orm.ts` (columna `codigo_plantilla` y relación `plantilla` con `DocumentTemplateOrmEntity` por `codigo`).
    - MODIFICAR `src/modules/protocols/application/services/requirements.service.ts` (`resolveTemplateCodes(codes)`: código del requisito → código de plantilla o `null`, solo con plantilla activa y con archivo).
    - MODIFICAR `src/modules/protocols/application/services/requirements.service.spec.ts` (repositorio nuevo en el módulo de prueba y casos de `resolveTemplateCodes`).
    - MODIFICAR `src/modules/protocols/infrastructure/controllers/protocol.controller.ts` (`getChecklist` agrega `templateCode` a cada fila, sin quitar ni renombrar campos).
    - MODIFICAR `src/modules/documents/infrastructure/controllers/documents.controller.ts` (sin `@Redirect`; devuelve `{ downloadUrl }`; el 404 de `documents.service.ts:62-66` no cambia).
    - CREAR `test/requirement-templates.e2e-spec.ts`.
  - **Pruebas:** unitarias de `resolveTemplateCodes`: plantilla activa con archivo → código; sin archivo → `null`; inactiva → `null`; requisito sin relación → `null`; código que no está en el catálogo → `null`; lista vacía sin consultar. E2E con login real (investigador `ZZ_TEST_PLT_`, correo `@e2e-tsk-001-18.test`, contraseña generada), plantillas de prueba `ZZ_TEST_PLT_*` y limpieza en `beforeAll` y `afterAll`: `GET /protocols/checklist/:id` trae `templateCode` en cada fila, con plantilla activa y con archivo el código, sin archivo o inactiva `null`, sin relación `null`, y los campos existentes siguen; `GET /documents/templates/:code/download` responde 200 con `data.downloadUrl` (almacenamiento simulado de forma explícita, se comprueba la clave pedida) y 404 en español sin archivo, inactiva o inexistente; migración en `ceish_test_db`: relación de los 8 requisitos y `NULL` en el resto, y dentro de una transacción revertida, `up()` aborta si falta un código o está repetido. Residuos en 0.
  - **Mutaciones:** (M1) `templateCode` sin revisar `ruta_archivo` · (M2) sin revisar `activo` · (M3) la descarga vuelve a `@Redirect` · (M4) la migración no aborta con un código faltante.
  - **Hecho cuando:** pruebas nuevas y existentes pasan dos veces, mutaciones detectadas, `tsc` sin errores, eslint de los archivos tocados sin empeorar respecto de `dev`, residuos en 0 en `ceish_test_db`.
  - **Resultados (16/11/2026, código `cd8c92c`, docs `96231bf`):**
    - Migración `1950000000000` aplicada solo en `ceish_test_db` (antes: 1 plantilla, `RESPUESTA_OBSERVACIONES`, y sin `codigo_plantilla`; después: 9 plantillas, las 8 nuevas sin archivo, 8 requisitos relacionados (ids 19 `ANEXO_1`, 20 `ANEXO_2`, 21 `CONSENTIMIENTO`→`ANEXO_3`, 24 `ANEXO_4`, 27 `CONFIDENCIALIDAD`, 28 `CONFLICTO_INTERES`, 29 `ANEXO_5`, 33 `ANEXO_6`), 32 en NULL, clave foránea `fk_tipos_documento_codigo_plantilla` con `ON UPDATE CASCADE ON DELETE SET NULL`). `revert` (1 plantilla, sin columna) y `run` otra vez probados. En `ceish_db`: pendiente, la aplica la usuaria.
    - `npx tsc --noEmit`: exit 0 (dos veces). Unitarias: `Test Suites: 71 passed, 71 total` · `Tests: 648 passed, 648 total` (dos veces; línea base 641 + 7 nuevas).
    - `test/requirement-templates.e2e-spec.ts`: `Tests: 15 passed, 15 total`. No necesita `E2E_TEST_ACCOUNTS_PASSWORD` (investigador con contraseña generada). El caso «código viejo fuera del catálogo» solo tiene prueba unitaria: por la API no se puede crear una fila de checklist con un código fuera del catálogo.
    - E2E completa `--runInBand`, dos veces: `Test Suites: 8 failed, 18 passed, 26 total` · `Tests: 115 failed, 287 passed, 402 total`. Las 115 fallas son todas `ABORT: falta E2E_TEST_ACCOUNTS_PASSWORD` (las mismas 8 suites que en TSK-001.12; 0 fallas por otra causa en la segunda ronda, contadas en el JSON de la salida). Con la contraseña: ver la línea siguiente.
    - E2E completa `--runInBand` con `E2E_TEST_ACCOUNTS_PASSWORD=<contraseña de prueba>` (17/11/2026, mismo código `cd8c92c`), tras una sola prueba de login de `secretaria@test.com` contra `ceish_test_db` (`201` con token):
      - Ronda 1: `Test Suites: 26 passed, 26 total` · `Tests: 402 passed, 402 total`.
      - Ronda 2: `Test Suites: 1 failed, 25 passed, 26 total` · `Tests: 1 failed, 401 passed, 402 total`. Única falla: `test/meeting-pdf-real.e2e-spec.ts` «M4-02: GET pdf de convocatoria sin protocolos en agenda → 200 application/pdf», `Exceeded timeout of 30000 ms for a test` (31,4 s). Suite del PDF real de convocatorias, ajena a TSK-001.18; se anota como prueba inestable por tiempo.
      - Ronda 3: `Test Suites: 26 passed, 26 total` · `Tests: 402 passed, 402 total`. Las rondas 1 y 3 son las dos limpias.
      - Tiempos de `meeting-pdf-real` (M4-01 / M4-02 / M4-04 / M4-03 / M5-01 / M5-02 / M5-03): ronda 1 27,3 / 14,9 / 38,0 / 23,8 / 19,2 / 14,3 / 16,6 s; ronda 2 29,7 / 31,4 (falla) / 42,7 / 38,5 / 15,3 / 21,8 / 13,6 s; ronda 3 35,5 / 29,0 / 37,2 / 52,0 / 20,1 / 23,1 / 20,4 s. El límite de tiempo no se cambió en esta tarea.
      - Residuos después de las rondas 2 y 3 (`current_database()` → `ceish_test_db`): protocolos `ZZ_TEST_%` 0, usuarios `@e2e-%` 0, plantillas `ZZ_TEST_%` 0, filas del catálogo `ZZ_TEST_%` 0, relaciones a plantillas `ZZ_TEST_%` 0, tipos de documento con `eliminado_en` 0, cuentas con intentos fallidos o bloqueadas 0; relaciones requisito → plantilla 8 y plantillas 9 (intactas).
      - En una corrida previa del mismo día la variable no coincidía con las cuentas de prueba (116 fallas por login 401/403 y bloqueo temporal de `secretaria@test.com` hasta 09:36:44 UTC, que venció solo); no se desbloqueó a mano.
    - Residuos en `ceish_test_db` (`SELECT current_database()` → `ceish_test_db`): protocolos `ZZ_TEST_%` 0, usuarios `@e2e-tsk-001-18.test` 0, plantillas `ZZ_TEST_%` 0, filas del catálogo `ZZ_TEST_%` 0, relaciones 8 (restauradas), tipos de documento con `eliminado_en` 0. Convocatorias huérfanas: 57 (igual que antes).
    - eslint (comparado con `dev`): `requirements.service.ts` 5 = 5, `protocol.controller.ts` 2 = 2, `documents.controller.ts` 0 = 0, `tipo-documento.entity.orm.ts` 0 = 0, `requirements.service.spec.ts` 0 = 0; nuevos (migración y E2E) 0.
  - **Mutaciones** (revertidas copiando el archivo guardado antes; `cmp` → idénticos; `git diff --stat -- src` después de cada una: `5 files changed, 193 insertions(+), 9 deletions(-)`, sin la mutación):

    | Mutación | Qué se rompió | Prueba que falla | Línea |
    |---|---|---|---|
    | M1 | `if (template.isActive)` sin `filePath` en `resolveTemplateCodes` | unitaria «con plantilla sin archivo devuelve null»; E2E «GET /protocols/checklist/:id con templateCode (RF-18.1 b) › con plantilla sin archivo devuelve null» | unitarias `Tests: 1 failed, 11 passed, 12 total` · E2E `Tests: 1 failed, 14 passed, 15 total` |
    | M2 | `if (template.filePath)` sin `isActive` | unitaria «con plantilla inactiva devuelve null»; E2E «… › con plantilla inactiva devuelve null» | unitarias `Tests: 1 failed, 11 passed, 12 total` · E2E `Tests: 1 failed, 14 passed, 15 total` |
    | M3 | `documents.controller.ts` de `dev` (con `@Redirect`) | E2E «GET /documents/templates/:code/download (RF-18.1 c) › con plantilla activa y con archivo responde 200 con data.downloadUrl, sin redirección». Respuesta real con `@Redirect`: status `200` y `Location: https://nestjs.com` (confirma el hallazgo del Paso 0) | `Tests: 1 failed, 14 passed, 15 total` |
    | M4 | migración sin el bloque de validación (`RAISE EXCEPTION`) | E2E «migración 1950000000000 (RF-18.1 a) › up() aborta si un codigo_anexo de la relación no existe» y «… está repetido» | `Tests: 2 failed, 13 passed, 15 total` |

  - **Pendiente:** aplicar la migración `1950000000000` en `ceish_db` (usuaria). Mientras no se aplique en una base, la entidad `TipoDocumentoOrmEntity` pide `codigo_plantilla` y fallarían las consultas al catálogo de requisitos en esa base. Frontend: F09 usa hoy `plantillaUrl`; debe leer `templateCode` y pedir `GET /documents/templates/:code/download` con el token al hacer clic.

- [ ] **TSK-001.19** *(Por hacer; detectada en TSK-001.18)*: `GET /resolutions/templates/observations-response` no entrega el formato
  - **Problema:** `resolutions.controller.ts:58-67` usa `@Redirect('https://nestjs.com', 302)` y devuelve `{ url, statusCode }`; el `ResponseInterceptor` global (`main.ts:39`) lo envuelve en `{ data, … }` y NestJS redirige a `https://nestjs.com`. Mismo fallo que tenía `GET /documents/templates/:code/download` antes de TSK-001.18.
  - **Hecho cuando:** responde `{ downloadUrl }` (o se retira en favor de `GET /documents/templates/RESPUESTA_OBSERVACIONES/download`, a decidir), con E2E y mutación como en TSK-001.18.

- [ ] **TSK-001.20** *(Por hacer; prioridad alta, seguridad; detectada en TSK-001.18)*: `GET /documents`, `GET /documents/protocol/:id` y `POST /documents` sin permisos
  - **Problema:** `documents.controller.ts:26-42` no tiene `@Roles` ni `@Permissions`, y los guards dejan pasar sin metadatos (`roles.guard.ts:19-21`, `permissions.guard.ts:38-40`): cualquier usuario con sesión podría listar los documentos de todos los protocolos o registrar uno. Sin probar en ejecución (análisis estático del 16/11/2026).
  - **Hecho cuando:** la usuaria decide permisos y propiedad por endpoint, el spec lo recoge y la tarea lista archivos, E2E (403 para un investigador ajeno) y mutaciones.
  - **Agregado en TSK-001.22 (17/11/2026):** `POST /documents` recibe `Partial<DocumentOrmEntity>` (`documents.controller.ts:20`), que incluye `uploadedByUserId` (`document.entity.orm.ts:71`): quien sube el documento sale del cuerpo y no del token. Debe salir de `req.user.id`.

- [ ] **TSK-001.21** *(En espera: la plataforma no admite coinvestigadores por ahora (usuaria, 17/11/2026); detectada en TSK-001.18)*: coinvestigadores en `GET /protocols/checklist/:id`
  - **Nota (TSK-001.26, 17/11/2026):** cuando se retome, el checklist y la subida de documentos (`protocol.controller.ts:137,196`) deberán seguir la misma regla que `GET /protocols/:id` (RF-02.10): sin coinvestigadores, solo el investigador principal. Esta tarea no los toca.
  - **Problema:** `getChecklist` revisa `protocol.investigators` (`protocol.controller.ts`), pero `findById` no carga esa relación (`protocol.typeorm.repository.ts:41-46`): por el código, un coinvestigador recibiría 400. Sin probar en ejecución.
  - **Hecho cuando:** E2E con login real de un coinvestigador (200) y de un usuario ajeno (rechazo), y mutación que quite la carga de la relación.

- [x] **TSK-001.22**: `POST /protocols` toma el investigador principal del JWT, no del cuerpo (RF-02.9 v3.7.6; seguridad, prioridad alta)
  - **Requisitos cubiertos:** `RF-02.1` (modificado), `RF-02.9 a–d`
  - **Hallazgo (14/11/2026):** `protocols.service.ts:144-149` busca el investigador principal con `dto.principalInvestigatorId` y `:158` lo guarda; `create` (`protocol.controller.ts:306-329`) solo tiene `JwtAuthGuard`. Un usuario con sesión, de cualquier rol, puede crear un protocolo a nombre de otro.
  - **Decisión (usuaria, 17/11/2026):** opción B, transitoria. El investigador principal sale siempre de `req.user.id`. `principalInvestigatorId` queda opcional y marcado como obsoleto en `CreateProtocolDto`: distinto del id del token → 400 «No puede crear un protocolo a nombre de otro investigador.» sin crear nada; igual → se ignora. Solo el rol INVESTIGADOR crea (`@UseGuards(RolesGuard)` + `@Roles(RoleCode.INVESTIGADOR)`, como `auth.controller.ts:227-228`). El retiro final del campo va en TSK-001.24.
  - **Línea base (Paso 0, 17/11/2026, rama desde `dev` `e0c5dec`):** `tsc` exit 0; unitarias `Tests: 648 passed, 648 total`; eslint: `protocols.service.ts` 9, `protocol.controller.ts` 2, `create-protocol.dto.ts` 0, `create-protocol.dto.spec.ts` 0. El frontend envía `principalInvestigatorId: Number(user?.id)` (`nuevo-protocolo.page.ts:547`).
  - **Archivos:**
    - MODIFICAR `src/modules/protocols/application/dtos/create-protocol.dto.ts` (`principalInvestigatorId` opcional, `@deprecated` y `deprecated` en Swagger).
    - MODIFICAR `src/modules/protocols/application/dtos/create-protocol.dto.spec.ts` (sin el campo es válido; con un número es válido; con un texto no).
    - MODIFICAR `src/modules/protocols/application/services/protocols.service.ts` (`create` usa `userId`; 400 si el cuerpo trae otro id, antes de cualquier escritura).
    - MODIFICAR `src/modules/protocols/infrastructure/controllers/protocol.controller.ts` (`RolesGuard` y `@Roles(RoleCode.INVESTIGADOR)` en `create`).
    - CREAR `test/protocol-principal-jwt.e2e-spec.ts`.
    - Las 4 E2E que ya crean protocolos (`protocol-created-audit`, `protocol-draft-submit`, `protocol-thesis`, `requirement-templates`) no se tocan: siguen enviando el campo igual al usuario del token.
  - **Pruebas:** DTO (arriba). E2E con login real (2 investigadores y 1 EVALUADOR `ZZ_TEST_PIJWT_`, correo `@e2e-tsk-001-22.test`, contraseñas generadas dentro de la prueba, mock de correo explícito, limpieza en `beforeAll` y `afterAll`): primero se reproduce el fallo con el código anterior (un investigador envía el id del otro → el protocolo queda a nombre del otro); después: id de otro → 400 con el mensaje en español y sin protocolo nuevo; sin el campo → a nombre del usuario del token (columna y fila PRINCIPAL en `protocolo_investigadores`); con el mismo id → igual; EVALUADOR → 403 sin protocolo nuevo; `PROTOCOL_CREATED` con `usuario_id` = investigador principal guardado y `registro_id` = id del protocolo. Residuos en 0.
  - **Mutaciones:** (M1) `create` vuelve a usar `dto.principalInvestigatorId` · (M2) sin `@Roles(RoleCode.INVESTIGADOR)`. Las dos deben detectarse en la E2E.
  - **Hecho cuando:** pruebas nuevas y existentes pasan dos veces, mutaciones detectadas, `tsc` sin errores, eslint de los archivos tocados sin empeorar respecto de `dev`, residuos en 0 en `ceish_test_db`.
  - **Observación (sin tarea):** `POST /auth/refresh` recibe `userId` del cuerpo junto con `refreshToken` (`auth.controller.ts:107-112`). Es aceptable solo si `refreshTokens` compara el token con el hash guardado de ese usuario; no se verificó en TSK-001.22.
  - **Resultados (17/11/2026, código `eb53ef9`, docs `a26c6da`):**
    - Fallo reproducido antes del cambio: con el código anterior, «con el id de otro investigador responde 400…» encontró el protocolo creado (id 3175) con `investigador_principal_id` = el otro investigador (5153); `Tests: 5 failed, 3 passed, 8 total`.
    - `npx tsc --noEmit`: exit 0 (dos veces). Unitarias: `Test Suites: 71 passed, 71 total` · `Tests: 654 passed, 654 total` (dos veces; línea base 648 + 6 del DTO).
    - `test/protocol-principal-jwt.e2e-spec.ts`: `Tests: 8 passed, 8 total` (dos veces seguidas, y en las dos rondas completas).
    - E2E completa `--runInBand` con `E2E_TEST_ACCOUNTS_PASSWORD=<contraseña de prueba>`: ronda 1 `Test Suites: 1 failed, 26 passed, 27 total` · `Tests: 1 failed, 409 passed, 410 total`; ronda 2 `Test Suites: 1 failed, 26 passed, 27 total` · `Tests: 4 failed, 406 passed, 410 total`. Todas las fallas son `Exceeded timeout` en `test/meeting-pdf-real.e2e-spec.ts` (ronda 1: M4-04; ronda 2: M4-01, M5-01, M5-02, M5-03), suite del PDF real de convocatorias, ajena a TSK-001.22; se anota como prueba inestable por tiempo (TSK-001.25). Las otras 26 suites pasan en las dos rondas, incluidas las 4 E2E que siguen enviando `principalInvestigatorId` igual al usuario del token. Decisión de la usuaria (17/11/2026): se cierra con estas dos rondas.
    - Tiempos de `meeting-pdf-real` (en segundos; límite 30 s, salvo M4-01, M4-03 y M4-04 con 60 s, según los mensajes `Exceeded timeout` observados; «F» = falla por tiempo):

      | Corrida | M4-01 | M4-02 | M4-03 | M4-04 | M5-01 | M5-02 | M5-03 |
      |---|---|---|---|---|---|---|---|
      | TSK-001.18 ronda 1 | 27,3 | 14,9 | 23,8 | 38,0 | 19,2 | 14,3 | 16,6 |
      | TSK-001.18 ronda 2 | 29,7 | 31,4 F | 38,5 | 42,7 | 15,3 | 21,8 | 13,6 |
      | TSK-001.18 ronda 3 | 35,5 | 29,0 | 52,0 | 37,2 | 20,1 | 23,1 | 20,4 |
      | TSK-001.22 ronda 1 | 44,1 | 27,6 | 51,9 | 62,2 F | 26,9 | 26,2 | 27,2 |
      | TSK-001.22 ronda 2 | 66,5 F | 27,5 | 50,8 | 47,9 | 30,0 F | 30,9 F | 34,6 F |

    - Residuos en `ceish_test_db` (`current_database()` → `ceish_test_db`): protocolos `ZZ_TEST_%` 0, usuarios `@e2e-%` 0, usuarios con cédula `ZZPIJ%` 0, cuentas con intentos fallidos o bloqueadas 0. Convocatorias huérfanas: 57 (igual que antes).
    - eslint (comparado con `dev`): `protocols.service.ts` 9 = 9, `protocol.controller.ts` 2 = 2, `create-protocol.dto.ts` 0 = 0, `create-protocol.dto.spec.ts` 0 = 0; nuevo `protocol-principal-jwt.e2e-spec.ts` 0.
    - Nota: la respuesta de `POST /protocols` no trae `principalInvestigator` (relación sin cargar); la E2E comprueba el investigador principal en la base.
  - **Mutaciones** (revertidas copiando el archivo guardado antes; `cmp` → idénticos; `git diff --stat -- src` después de cada una: `4 files changed, 63 insertions(+), 6 deletions(-)`, sin la mutación):

    | Mutación | Qué se rompió | Prueba que falla | Línea |
    |---|---|---|---|
    | M1 | `create` vuelve al código anterior (`findOne` con `dto.principalInvestigatorId`, guarda `cleanData.principalInvestigatorId`, sin la comprobación; con M1 el `git diff` del servicio contra `HEAD` quedó vacío) | «con el id de otro investigador responde 400 en español y no crea ningún protocolo», «sin el campo, el protocolo queda a nombre del usuario del token», «PROTOCOL_CREATED tiene usuario_id = investigador principal guardado y registro_id = id del protocolo», «toda fila PROTOCOL_CREATED de los usuarios de prueba tiene usuario_id = investigador principal del protocolo» | `Tests: 4 failed, 4 passed, 8 total` |
    | M2 | sin `@Roles(RoleCode.INVESTIGADOR)` en `create` | «un EVALUADOR recibe 403 y no se crea ningún protocolo», «un EVALUADOR con su propio id en el cuerpo también recibe 403» | `Tests: 2 failed, 6 passed, 8 total` |

  - **Pendiente:** frontend (F09): quitar `principalInvestigatorId` del payload (`nuevo-protocolo.page.ts:547`, `crear-protocolo.dto.ts:59`); después, TSK-001.24.

- [ ] **TSK-001.25** *(Por hacer; prioridad media: hoy bloquea el cierre limpio de todas las tareas; detectada en TSK-001.18 y TSK-001.22)*: `test/meeting-pdf-real.e2e-spec.ts` inestable por tiempo
  - **Problema:** M4-01, M4-03, M4-04 y M5-01 a M5-03 superan a veces sus límites de 30 s y 60 s (tabla de tiempos en TSK-001.22), y los tiempos suben entre corridas. La suite genera el PDF real de la convocatoria (`MeetingPdfGeneratorAdapter`, TSK-009-N21/N24).
  - **Hacer:** medir con evidencia cuánto tarda de verdad generar el PDF (arranque del generador, plantilla, consultas) dentro y fuera de la E2E completa; decidir con la usuaria si se optimiza la generación o si se sube el límite solo en esa suite. No cambiar límites sin esa decisión.
  - **Hecho cuando:** la decisión queda en el spec o en la tarea, y la suite pasa tres corridas completas seguidas `--runInBand` sin `Exceeded timeout`.
  - **Evidencia (TSK-001.26, 17/11/2026):** dos corridas completas sin fallas, con tiempos mucho menores (M4-01 / M4-02 / M4-04 / M4-03 / M5-01 / M5-02 / M5-03): ronda 1 16,7 / 7,9 / 15,4 / 15,0 / 7,1 / 7,2 / 8,1 s; ronda 2 23,7 / 11,2 / 23,3 / 23,4 / 11,9 / 10,4 / 11,7 s. Sugiere que los tiempos dependen de la carga de la máquina; falta medir.

- [ ] **TSK-001.23** *(En espera: la plataforma no admite coinvestigadores por ahora (usuaria, 17/11/2026); seguridad; detectada en TSK-001.22)*: coinvestigadores agregados en `POST /protocols` sin verificación
  - **Problema:** `investigators[].userId` (`create-investigator.dto.ts:35-37`) se guarda tal cual (`protocols.service.ts:208-218`): quien crea el protocolo puede agregar a cualquier usuario como coinvestigador, y eso le da acceso al checklist y a la subida de documentos (`protocol.controller.ts:137,196`). Solo se descartan las filas con rol PRINCIPAL. Sin probar en ejecución.
  - **Hecho cuando:** la usuaria decide cómo se vincula un coinvestigador (invitación, rol INVESTIGADOR, sin `userId`), el spec lo recoge y la tarea lista archivos, E2E y mutaciones.

- [ ] **TSK-001.24** *(Por hacer; depende de la tarea del frontend que quita `principalInvestigatorId` del payload de `nuevo-protocolo.page.ts:547` y de `crear-protocolo.dto.ts:59`)*: retiro final de `principalInvestigatorId` de `CreateProtocolDto` (opción A de RF-02.9 b)
  - **Cambio:** se quita el campo del DTO; con el `ValidationPipe` global (`forbidNonWhitelisted: true`) enviarlo responde 400. Se quita también de las 4 E2E que lo envían y de `create-protocol.dto.spec.ts`, y se borra la comprobación transitoria del servicio.
  - **Hecho cuando:** E2E con el campo → 400 sin protocolo nuevo; sin el campo → a nombre del usuario del token; mutación que vuelva a aceptar el campo.

- [x] **TSK-001.26**: control de acceso en `GET /protocols/:id` (RF-02.10 v3.7.7; seguridad, prioridad alta; hallazgo 6b, TSK-F02-9 del frontend)
  - **Requisitos cubiertos:** `RF-02.10 a–b`
  - **Hallazgo:** `findOne` (`protocol.controller.ts:239-256`) solo tiene el `JwtAuthGuard` de la clase (`:57`) y no recibe `req.user`: cualquier usuario con sesión lee cualquier protocolo.
  - **Decisión (usuaria, 17/11/2026):** leen el investigador principal; quien tiene `PROTOCOLOS_LISTAR` (SECRETARIA y PRESIDENTE), salvo un borrador; y el evaluador con una asignación en estado 5, 6 o 7 en alguna versión. Sin coinvestigadores por ahora. Los demás: 404 «Protocolo no encontrado.». La respuesta no cambia (eso va en TSK-001.27).
  - **Línea base (Paso 0, 17/11/2026, rama desde `dev` `2d5cc0a`):** `tsc` exit 0; unitarias `Tests: 654 passed, 654 total`; eslint: `protocol.controller.ts` 2, `protocols.service.ts` 9, `protocol.typeorm.repository.ts` 0, `protocol.repository.port.ts` 0. Única E2E existente que llama a `GET /:id`: `protocol-thesis.e2e-spec.ts:305,311` (investigador dueño).
  - **Archivos:**
    - MODIFICAR `src/modules/protocols/infrastructure/controllers/protocol.controller.ts` (`findOne` pasa `req.user` al servicio).
    - MODIFICAR `src/modules/protocols/application/services/protocols.service.ts` (`findOneForReader`: comprueba el acceso y responde 404).
    - MODIFICAR `src/modules/protocols/domain/ports/protocol.repository.port.ts` y `src/modules/protocols/infrastructure/repositories/protocol.typeorm.repository.ts` (`hasEvaluatorAssignment(protocolId, userId, statusIds)`).
    - CREAR `test/protocol-read-access.e2e-spec.ts`.
  - **Pruebas:** E2E con login real, primero reproduciendo el fallo con el código anterior. 200 para el investigador dueño, SECRETARIA y PRESIDENTE (`secretaria@test.com` y `presidente@test.com` con `E2E_TEST_ACCOUNTS_PASSWORD`) y evaluadores con asignación en 5, 6 y 7. 404 «Protocolo no encontrado.» para un investigador ajeno, un usuario que figura como coinvestigador, un evaluador sin asignación, un evaluador con asignación en 8 y la SECRETARIA con un borrador. 401 sin token. Datos `ZZ_TEST_PREAD_`, correo `@e2e-tsk-001-26.test`, contraseñas generadas dentro de la prueba, mock de correo explícito, limpieza en `beforeAll` y `afterAll`, residuos en 0. `protocol-thesis` sigue pasando.
  - **Mutaciones:** (M1) sin la comprobación del dueño · (M2) la asignación ignora el estado · (M3) el coinvestigador lee · (M4) sin la comprobación del permiso · (M5) la SECRETARIA lee un borrador.
  - **Hecho cuando:** pruebas nuevas y existentes pasan dos veces, mutaciones detectadas, `tsc` sin errores, eslint de los archivos tocados sin empeorar respecto de `dev`, residuos en 0 en `ceish_test_db`.
  - **Decisión (usuaria, 17/11/2026):** `PROTOCOLOS_LISTAR` se lee del token, con el desfase de hasta 15 minutos aceptado (nota en RF-02.10).
  - **Resultados (17/11/2026, código `aff732e`, docs `21fe91f`):**
    - Fallo reproducido con el handler anterior (`protocol.controller.ts` de `HEAD`; `git diff` del controlador contra `HEAD` vacío): `Tests: 8 failed, 9 passed, 17 total`. Las 8 pruebas de 404 fallan: un investigador ajeno, el coinvestigador, los evaluadores sin asignación y en 8, la SECRETARIA y el PRESIDENTE con un borrador recibían 200 con el protocolo; un protocolo inexistente respondía `Protocol with ID … not found` en inglés.
    - `test/protocol-read-access.e2e-spec.ts` + `test/protocol-thesis.e2e-spec.ts`: `Test Suites: 2 passed, 2 total` · `Tests: 32 passed, 32 total` (dos veces seguidas).
    - `npx tsc --noEmit`: exit 0 (dos veces). Unitarias: `Test Suites: 71 passed, 71 total` · `Tests: 654 passed, 654 total` (dos veces).
    - E2E completa `--runInBand` con `E2E_TEST_ACCOUNTS_PASSWORD=<contraseña de prueba>`, dos veces: `Test Suites: 28 passed, 28 total` · `Tests: 427 passed, 427 total`. `meeting-pdf-real` pasó en las dos (tiempos en TSK-001.25).
    - Residuos en `ceish_test_db` (`current_database()` → `ceish_test_db`): protocolos `ZZ_TEST_%` 0, usuarios `@e2e-%` 0, usuarios con cédula `ZZPRD%` 0, asignaciones sin versión 0, cuentas con intentos fallidos o bloqueadas 0. Convocatorias huérfanas: 57 (igual que antes).
    - eslint (comparado con `dev`): `protocols.service.ts` 9 = 9, `protocol.controller.ts` 2 = 2, `protocol.repository.port.ts` 0 = 0, `protocol.typeorm.repository.ts` 0 = 0; nuevo `protocol-read-access.e2e-spec.ts` 0.
  - **Mutaciones** (revertidas copiando el archivo guardado antes; `cmp` → idénticos; `git diff --stat -- src` después de cada una: `4 files changed, 92 insertions(+), 2 deletions(-)`, sin la mutación):

    | Mutación | Qué se rompió | Prueba que falla | Línea |
    |---|---|---|---|
    | M1 | sin `if (protocol.principalInvestigatorId === reader.id) return protocol;` | «el investigador principal (protocolo enviado)», «el investigador principal (su borrador)» | `Tests: 2 failed, 15 passed, 17 total` |
    | M2 | `hasEvaluatorAssignment` sin `ae.estado_id = ANY($3)` | «un evaluador con asignación en estado 8» | `Tests: 1 failed, 16 passed, 17 total` |
    | M3 | el dueño o un coinvestigador (relación `investigators` cargada, como en el checklist) | «un usuario que figura como coinvestigador» | `Tests: 1 failed, 16 passed, 17 total` |
    | M4 | sin la comprobación de `PROTOCOLOS_LISTAR` (`false && canList`) | «la SECRETARIA (PROTOCOLOS_LISTAR)», «el PRESIDENTE (PROTOCOLOS_LISTAR)» | `Tests: 2 failed, 15 passed, 17 total` |
    | M5 | `if (canList)` sin excluir el borrador | «la SECRETARIA con un borrador», «el PRESIDENTE con un borrador» | `Tests: 2 failed, 15 passed, 17 total` |

  - **Pendiente:** frontend: los casos que ahora reciben 404 (por ejemplo, un evaluador cuya asignación pasó a 8, 26 o 27 al abrir `evaluation-form`) caen en el estado «no encontrado» de F10 D14.

- [ ] **TSK-001.29** *(Por hacer; a la espera de la decisión de la usuaria; detectada en TSK-001.26)*: código del protocolo según el PET 4.1.6
  - **PET 4.1.6:** `CEISH-ESPOCH-{IO|EI|EC}-{número de ingreso secuencial por año}-{año}`; el PET escribe el número como «1, 2, 3, 4…».
  - **Hoy (análisis estático del 17/11/2026):** el código se asigna cuando la recepción queda completa (estado 10), en `reception.service.ts:279-284` y `:665-672`, con `catalogos.generate_codigo_ceish` (`reception.typeorm.repository.ts:127-133`; función definida en `1786000000000-DatabaseRefactoringAndNormalizations.ts:47-73`, igual en `ceish_test_db`):
    - rellena con ceros a 3 dígitos (`LPAD(v_secuencial::text, 3, '0')`, `:70`): `CEISH-ESPOCH-IO-001-2026`, el PET escribe «1»;
    - reinicia cada año (máximo del año + 1);
    - cuenta por tipo de estudio (filtra por la sigla, `:68`); si el PET quiere un número de ingreso único por año para todos los tipos, no coincide;
    - genera la sigla `EX` para el tipo EX, que el PET no menciona;
    - el año sale de `now.getFullYear()` en Node, no de la zona America/Guayaquil;
    - `MAX + 1` sin bloqueo: dos recepciones completas a la vez podrían calcular el mismo número (la columna `codigo_ceish` es UNIQUE, así que una fallaría). Sin probar en ejecución.
    - `ProtocolCodeGenerator` (`protocol-code-generator.service.ts:12-16`, también con 3 dígitos) está registrado en `protocols.module.ts:45,58`, pero nadie llama a `generate`.
  - **A decidir (usuaria):** ceros a la izquierda o no; secuencia por tipo o general; qué hacer con EX; qué pasa con los códigos ya emitidos.

- [x] **TSK-001.27** *(Hecho, 18/11/2026; depende de TSK-001.26; cubre la parte de `GET /protocols/:id` de TSK-001.3)*: encabezado del protocolo en `GET /protocols/:id` (RF-EST.2)
  - **Problema (Paso 0 de TSK-001.26):** `findById` (`protocol.typeorm.repository.ts:36-50`) solo carga `checklist`, `activeVersion`, `activeVersion.reception` y `versions`: `studyType`, `studyTypeCode` y `riskLevel` (`protocol.mapper.ts:52-54`) salen undefined, y no hay `etapa`, `etapaOrden` ni `principalInvestigator`. `findById` tiene 19 llamadas, muchas seguidas de un `save`: no se toca.
  - **Decisión (usuaria, 17/11/2026):** se mantienen los textos actuales (`studyType`, `studyTypeCode`, `riskLevel`, que el frontend usa como texto en `protocolo.service.ts:357,401,429`) y se agregan `riskLevelCode`, `principalInvestigator { id, fullName }`, `etapa` y `etapaOrden` (con `resolveProtocolStage`, incluida APROBADO→SEGUIMIENTO con resolución emitida). Sin `investigators` ni `institutions` (cédulas y teléfonos).
  - **Cambio mínimo propuesto:** método nuevo del repositorio solo para `GET /:id`, con los joins de `findAll` (`repo:95-107`: `studyType`, `riskLevel`, `principalInvestigator`, `status`, `reception.status`, `activeVersion.resolutions`), y respuesta con `ProtocolMapper.toListResponse` (`mapper:31-43`) más `riskLevelCode`.
  - **Pruebas:** E2E con datos creados por la prueba (`ZZ_TEST_`, reutilizando los helpers de TSK-001.2 si existen; nada de SQL a mano sobre datos existentes): borrador → RECEPCION 1; APROBADO con resolución → SEGUIMIENTO 5; APROBADO sin resolución → RESOLUCION 4; campos nuevos llenos; los existentes siguen; sin cédulas ni teléfonos. Mutaciones: sin el join de resoluciones · sin el de `principalInvestigator` · `toResponse` en lugar de `toListResponse`.
  - **Paso 0 (18/11/2026, rama desde `dev` `a0f86c7`):** `GET /:id` → `findOneForReader` (`protocols.service.ts:102-130`) → `findById` → `ProtocolMapper.toResponse` (`protocol.controller.ts:264-269`), envuelto en `{ data, statusCode, message }` (`response.interceptor.ts:33-37`). Frontend (leído sin modificar): el encabezado (`protocol-header.mapper.ts`) lee `ceishCode`, `version`, `title` y `riskLevel` como texto; la pestaña Información (`protocol-api.adapter.ts:358-411`) lee `String(raw.principalInvestigator)` o, si falta, `investigators[PRINCIPAL].fullName`: hoy no llega ninguno y muestra «Cargando...» (`protocol-detail-tab.component.ts:58`); la barra de etapas se calcula en el frontend desde el estado (D13 temporal, `protocol-workspace.component.ts:335-338`).
  - **Origen de los datos (una consulta):** `public.protocolos p` con `catalogos.tipos_estudio` (`tipo_estudio_id`), `catalogos.niveles_riesgo` (`nivel_riesgo_id`, LEFT: null si no está fijado), `catalogos.usuarios` (`investigador_principal_id`, solo `id` y `nombres_completos`), y para la etapa `catalogos.estados` (`p.estado_id`), `versiones_protocolo` (`version_actual_id`) → `recepcion.recepciones` → `catalogos.estados`, y `resolucion.resoluciones` (`version_id`, solo el id). El código es `p.codigo_ceish` (null hasta la recepción completa; la regla del código va en TSK-001.29). Más `checklist` y `versions`, como hoy.
  - **Decisiones (usuaria, 18/11/2026):** `principalInvestigator { id, fullName }` como en los listados (opción a); `riskLevelCode` dentro de `toListResponse` (también llega a `GET /protocols`, `mis-protocolos` y `mis-subsanaciones`, solo agregado); el controlador pasa a `toListResponse` solo si no pierde ninguna clave de `toResponse`; `findByIdForReader` reutiliza `resolveProtocolStage` (vía `ProtocolMapper.toStage`) y la misma construcción de joins de etapa que `findAll`, sin copiar la regla. El acceso de TSK-001.26 no cambia.
  - **Claves:** `toListResponse` = `{ ...toResponse, ...toStage, principalInvestigator }` (`mapper:31-43`), así que contiene las 36 claves de `toResponse`: `id`, `ceishCode`, `title`, `version`, `studyType`, `studyTypeCode`, `riskLevel`, `receptionStatus`, `reviewType`, `statusId`, `versionLock`, `receptionDate`, `submissionDeadline`, `responseDeadline`, `approvalDate`, `expirationDate`, `completionDate`, `renewalRequestDeadline`, `financingAmount`, `financingSources`, `isVulnerablePopulation`, `usesBiologicalSamples`, `isMulticentric`, `isThesis`, `currentVersion`, `isTimelineTermsAccepted`, `timelineTermsAcceptedAt`, `timelineTermsAcceptedIp`, `missingRequirements`, `isPresidentNotified`, `presidentNotificationDate`, `investigators`, `institutions`, `checklist`, `createdAt`, `updatedAt`. Nuevas: `etapa`, `etapaOrden`, `principalInvestigator`, `riskLevelCode`. `investigators` e `institutions` siguen sin cargarse (undefined, no salen en el JSON), como hoy.
  - **Archivos:**
    - MODIFICAR `src/modules/protocols/domain/ports/protocol.repository.port.ts` (`findByIdForReader(id)`).
    - MODIFICAR `src/modules/protocols/infrastructure/repositories/protocol.typeorm.repository.ts` (`findByIdForReader` y un método privado con los joins de etapa, que también usa `findAll`).
    - MODIFICAR `src/modules/protocols/application/services/protocols.service.ts` (`findOneForReader` usa `findByIdForReader`).
    - MODIFICAR `src/modules/protocols/application/mappers/protocol.mapper.ts` (`riskLevelCode` en `toListResponse`).
    - MODIFICAR `src/modules/protocols/infrastructure/controllers/protocol.controller.ts` (`toListResponse`).
    - MODIFICAR `test/protocol-read-access.e2e-spec.ts` (campos nuevos con el investigador, la SECRETARIA y el evaluador asignado; borrador → RECEPCION 1; las claves de hoy siguen con el mismo tipo; sin cédula, correo ni teléfonos).
    - MODIFICAR `test/protocol-stage.e2e-spec.ts` (`GET /api/protocols/:id`: APROBADO con resolución → SEGUIMIENTO 5, sin resolución → RESOLUCION 4).
  - **Mutaciones:** (M1) sin el join de resoluciones · (M2) sin el join de `principalInvestigator` · (M3) el controlador vuelve a `toResponse` · (M4) sin el join de `riskLevel` · (M5) `findOneForReader` vuelve a `findById` (código anterior).
  - **Hecho cuando:** las E2E nuevas fallan con el código anterior y pasan dos veces; mutaciones M1-M5 detectadas; `tsc` sin errores; unitarias y E2E completa (`--runInBand`) en verde; eslint de los archivos tocados sin errores nuevos (controlador 2, servicio 9, `protocol-stage` 2, los demás 0); residuos en 0 en `ceish_test_db` antes y después.
  - **Pendiente del frontend (EP1b, decisión de la usuaria 18/11/2026):** `mapToEntity` lee `principalInvestigator.fullName` (hoy `String(objeto)` daría «[object Object]»); la pestaña Información muestra `studyType` (nombre) en vez del código; la barra de etapas usa `etapa`/`etapaOrden` del backend en vez del cálculo temporal D13; `riskLevel` se lee como texto.
  - **Resultados (18/11/2026, código `dbbabf9`):**
    - Fallo reproducido con el código anterior (`git diff --stat -- src` vacío, solo las E2E nuevas): `protocol-read-access` + `protocol-stage`: `Tests: 10 failed, 32 passed, 42 total` (las 4 pruebas de los campos del encabezado y las 6 de `GET /api/protocols/:id` por etapa; las de claves anteriores y sin datos personales ya pasaban, como se espera).
    - `findAll` usa ahora el mismo método privado `joinStageRelations` que `findByIdForReader` (los mismos joins, mismo orden); `findProtocolsForReception` no se tocó.
    - `riskLevel` en `toListResponse` es `null` si el nivel no está fijado (antes la clave no salía en los listados); `toResponse` no cambia.
    - `protocol-read-access` + `protocol-stage` + `protocol-thesis` + `protocols-list`: `Test Suites: 4 passed, 4 total` · `Tests: 87 passed, 87 total` (dos veces; línea base 74).
    - `npx tsc --noEmit`: exit 0 (dos veces). Unitarias: `Test Suites: 70 passed, 70 total` · `Tests: 697 passed, 697 total` (dos veces).
    - E2E completa `--runInBand` con `E2E_TEST_ACCOUNTS_PASSWORD` (longitud 8): `Test Suites: 28 passed, 28 total` · `Tests: 441 passed, 441 total` (una vez).
    - Residuos en `ceish_test_db` (`docker exec ceish_postgres psql -U "$POSTGRES_USER"`, `current_database()` → `ceish_test_db`), antes y después: protocolos `ZZ_TEST_%` 0, usuarios `@e2e-%` 0, cédulas `ZZ%` 0, asignaciones sin versión 0, cuentas con intentos fallidos o bloqueadas 0; convocatorias huérfanas 57 (igual).
    - eslint (igual que `dev`): `protocol.controller.ts` 2, `protocols.service.ts` 9, `protocol-stage.e2e-spec.ts` 2, `protocol.mapper.ts`, `protocol.repository.port.ts`, `protocol.typeorm.repository.ts` y `protocol-read-access.e2e-spec.ts` 0.
  - **Mutaciones** (revertidas copiando el archivo guardado antes; `cmp` → idénticos; `git diff --stat -- src` después de cada una: `5 files changed, 56 insertions(+), 20 deletions(-)`, sin la mutación; corridas `protocol-read-access` + `protocol-stage`):

    | Mutación | Qué se rompió | Prueba que falla | Línea |
    |---|---|---|---|
    | M1 | `joinStageRelations` sin el join de `activeVersion.resolutions` (también afecta a `findAll`) | «APROBADO_CON_RES → etapa SEGUIMIENTO, etapaOrden 5» en `GET /api/protocols` y en `GET /api/protocols/:id` | `Tests: 2 failed, 40 passed, 42 total` |
    | M2 | `findByIdForReader` sin el join de `principalInvestigator` | «el investigador principal / la SECRETARIA / el evaluador asignado (estado 5) recibe etapa, investigador principal, tipo de estudio y nivel de riesgo», «el borrador: etapa RECEPCION 1 y nivel de riesgo null» | `Tests: 4 failed, 38 passed, 42 total` |
    | M3 | el controlador vuelve a `toResponse` | las 4 anteriores y las 6 de `GET /api/protocols/:id` por etapa | `Tests: 10 failed, 32 passed, 42 total` |
    | M4 | `findByIdForReader` sin el join de `riskLevel` | las 3 de «… recibe etapa, investigador principal, tipo de estudio y nivel de riesgo» | `Tests: 3 failed, 39 passed, 42 total` |
    | M5 | `findOneForReader` vuelve a `findById` (código anterior) | las 4 del encabezado y NULL_COMPLETO, EN_EVALUACION, APROBADO_SIN_RES, APROBADO_CON_RES de `GET /api/protocols/:id` (NULL_INICIADO y NULL_SIN_RECEPCION pasan porque sin estados cargados la etapa cae en RECEPCION) | `Tests: 8 failed, 34 passed, 42 total` |


- [ ] **TSK-001.28** *(Por hacer; la regla se decide en su Paso 0)*: última sesión del protocolo `{ number, date }` o null en `GET /protocols/:id`
  - **Contexto (Paso 0 de TSK-001.26):** la sesión es la convocatoria: `evaluacion.convocatorias` (`numero_convocatoria` varchar único, `fecha_reunion` timestamptz que puede ser NULL, `estado` PROGRAMADA, EN_CURSO, CONCLUIDA, CANCELADA; `convocatoria.orm-entity.ts:20-25,32-52,84-90`), ligada por `evaluacion.convocatoria_protocolos` (`protocolo_id`, `version_id`, `UNIQUE (convocatoria_id, version_id)`; `convocatoria-protocolo.orm-entity.ts:28-40`). `evaluacion.sesiones.convocatoria_id` guarda la sesión realizada (`session.entity.orm.ts:32`). El repositorio de reuniones no tiene un método por protocolo.
  - **A decidir:** qué es la «última sesión» (incluida una PROGRAMADA futura), qué se muestra con `fecha_reunion` NULL y qué módulo hace la consulta (protocols leería tablas de evaluations).

- [ ] **TSK-001.13** *(aparte; no se implementa en esta rama)*: Reconstrucción del catálogo de requisitos por `codigo_anexo` en una base nueva (RF-03.3, pendiente 17 cerrado el 09/11/2026)
  - **Requisitos cubiertos:** `RF-03.3` (nota del catálogo), `RF-03.1`
  - **Problema:** `1778800000000-SeedTiposDocumento` inserta por `nombre` con el id de la secuencia, y `1778850000000-ForceDocumentCodesById` y `1778870000000-FixAllDocumentCodes` escriben `codigo_anexo` por `id`; en una base nueva (con `script.sql`, sin filas previas) los códigos no quedan como en `ceish_db` (19 ANEXO_1 … 45 APROB_ORIGEN). Análisis estático del 09/11/2026; no ejecutado en una base nueva.
  - **Archivos:** CREAR una migración nueva (nombre y timestamp al implementar, después de la de TSK-001.10) · CREAR una E2E o script de verificación que levante una base vacía (nombre a definir; si hace falta otro archivo, se reporta antes). Las migraciones viejas no se modifican.
  - **Cambio:** deja `catalogos.tipos_documento` (código, nombre, tipos de estudio, `condicion_json`, `es_obligatorio`) y `catalogos.tipo_documento_estudio` como en `ceish_db` después de TSK-001.10, identificando cada fila por `codigo_anexo` (inserta si falta, actualiza si existe); idempotente; en `ceish_db` no cambia nada.
  - **Pruebas:** base vacía + `script.sql` + todas las migraciones → mismo conjunto de (código, tipos, condiciones, obligatoriedad) que `ceish_db` y mismos conteos de RF-03.3 (EI 10, IO 9, con indígena 12 y 11) · correrla dos veces no cambia nada · en `ceish_test_db` no cambia ninguna fila.
  - **Mutaciones:** (M1) actualizar por id (como 1778870000000) · (M2) omitir la relación en `tipo_documento_estudio` de un código · (M3) quitar la idempotencia (insert sin comprobar).
  - **Hecho cuando:** la comparación con `ceish_db` da 0 diferencias en la base nueva, pruebas y mutaciones como en las demás tareas.

- [ ] **TSK-001.14**: Edición del borrador con `PATCH /protocols/:id` (RF-02.8, HU-002 5)
  - **Requisitos cubiertos:** `RF-02.8 a–g`
  - **Dependencias:** TSK-001.5 (borrador = recepción en 9), TSK-001.8 (validación del título, se reutiliza), TSK-001.9 (saneo de `datos_nuevos`, se reutiliza para `PROTOCOL_UPDATED`). **Frontend:** tarea en el repo del frontend para cambiar `PUT /protocols/:id` por `PATCH` en `protocolo.service.ts:472-476` y permitir la edición solo en borrador (`editar-protocolo.page.ts`); hasta entonces la pantalla sigue fallando.
  - **Archivos:**
    - MODIFICAR `src/modules/protocols/infrastructure/controllers/protocol.controller.ts` (handler `@Patch(':id')` con `@Audit('PROTOCOL_UPDATED')`)
    - MODIFICAR `src/modules/protocols/application/services/protocols.service.ts` (`update`: propiedad, estado 9, transacción, recálculo y conciliación del checklist)
    - CREAR `src/modules/protocols/application/dtos/update-protocol.dto.ts` (derivado de `CreateProtocolDto`, sin `principalInvestigatorId` ni `isAffidavitAccepted`) y `update-protocol.dto.spec.ts`
    - CREAR `test/protocol-edit-draft.e2e-spec.ts`
    - Antes de crear: Grep de `UpdateProtocolDto`, `PartialType`, `OmitType` y de una función de conciliación de checklist ya existente.
  - **Pruebas:** unitarias del DTO (título con los bordes de TSK-001.8, indicadores no booleanos → error, `riskLevelId` → rechazado por el pipe global, `principalInvestigatorId` → rechazado) · E2E: el investigador principal edita el borrador → 200 y cambios guardados · otro investigador → rechazo sin cambios · recepción en 15 y en 10 → 409 con mensaje en español, sin cambios · cambio de IO a EI sin marcas → el checklist pasa de 9 a 10 requisitos y el documento ya subido de un requisito que sigue aplicando conserva su estado y su `requisito_id` · desmarcar población indígena con documento subido en `TRADUCCION_ANCESTRAL` → ese requisito queda `NO_APLICA` y el documento y su archivo siguen (RF-02.8 f) · volver a marcarla → el requisito recupera su estado con el mismo documento · requisito sin documento que deja de aplicar → se quita · `fecha_recepcion` sigue NULL y `creado_en` no cambia · fila `PROTOCOL_UPDATED` con `registro_id` y sin cédulas ni teléfonos · un fallo a mitad del recálculo no deja cambios parciales (transacción).
  - **Mutaciones:** (M1) sin la comprobación del estado 9 · (M2) sin la comprobación de investigador principal · (M3) recalcular borrando y recreando todo el checklist (pierde `requisito_id` y estados) · (M4) borrar el documento del requisito que deja de aplicar · (M5) no recalcular cuando solo cambia un indicador · (M6) DTO sin la validación de título.
  - **Hecho cuando:** las pruebas nuevas y las existentes pasan dos veces seguidas, cada mutación es detectada, `tsc` sin errores, eslint de los archivos tocados sin empeorar frente a `dev`, y la tarea del frontend queda anotada como dependencia abierta.

---

### Módulo: Auditoría (`audit`) y perfiles de evaluador — spec v3.7.3, 10/11/2026

> Origen: hallazgo de seguridad de TSK-001.9 (10/11/2026) y decisiones de la usuaria del 10/11/2026. Diseño en plan.md §1d.

- [x] **TSK-001.15**: Secretos fuera de la auditoría (RF-AUD.1) — Hecho 10/11/2026 (`7f921ab`)
  - **Requisitos cubiertos:** `RF-AUD.1 a–b`
  - **Archivos:**
    - CREAR `src/shared/utils/omit-secrets.ts` (+ `.spec.ts`): independiente de `omitPersonalData`, que no cambia.
    - MODIFICAR `src/shared/interceptors/audit.interceptor.ts` (`datos_nuevos` saneado, venga de `auditDetails` o del cuerpo) y `src/shared/interceptors/audit.interceptor.spec.ts`.
    - CREAR `src/migrations/1930000000000-StripSecretsFromAuditLog.ts`.
    - CREAR `test/audit-secrets.e2e-spec.ts`.
  - **Pruebas:** unitarias de `omitSecrets` (`password` y `token` arriba y anidados; variantes `Password`, `refresh_token`, `access-token`, `newPassword`; `codigo_anexo` y `code` se quedan; el resto queda; no modifica el original) · unitarias del interceptor (se sanea el cuerpo y también `auditDetails`) · E2E con `ResponseInterceptor` como en `main.ts`: `POST /auth/users` con contraseña → la fila `USER_CREATED` no contiene la contraseña como texto ni la clave `password`, conserva `email` y `fullName`, `registro_id` = id del usuario · `PATCH /auth/users/:id` con contraseña → la fila no la contiene · migración: filas `ZZ_TEST_` con secretos anidados y con variantes → `up()` los quita y el resto del JSON queda igual · regresión: `test/protocol-created-audit.e2e-spec.ts`.
  - **Mutaciones:** (M1) sin saneo (código actual) · (M2) solo el primer nivel · (M3) sanea el cuerpo pero no `auditDetails` · (M4) comparación exacta sin normalizar (`refresh_token` se escapa) · (M5) sin `password` en la lista · (M6) la migración solo limpia el primer nivel.
  - **Excepción aprobada (10/11/2026):** la Regla 14 de la constitución (`constitution_v2.md:103-108`) pide migraciones reversibles; el `down()` de esta migración no restaura nada porque los secretos no deben volver (motivo de seguridad). La migración no conserva los valores en ninguna tabla.
  - **Deuda:** los escritores directos de `audit_log` (`evaluations.service.ts:1286, 1342, 1418, 1692`; `dos-defense.middleware.ts:304-316`) no pasan por el interceptor; hoy guardan campos explícitos sin secretos. Un `@BeforeInsert` en `AuditLogOrmEntity` los cubriría; no se agrega (decisión 10/11/2026).
  - **Hecho cuando:** pruebas y mutaciones como arriba, dos rondas completas iguales, residuos en `ceish_test_db` en 0, la migración registrada en `ceish_test_db` sin filas con secretos. En `ceish_db` la aplica la usuaria.
  - **Resultado (10/11/2026, `7f921ab`):**
    - Antes (sin cambiar el interceptor): unitarias 617/617; E2E 362 (355 pasan, 7 de `meeting-pdf-real` por timeout, ver nota). Las 2 unitarias nuevas del interceptor fallan; en la E2E nueva fallan `POST` y `PATCH /auth/users` (la contraseña está en `datos_nuevos`) y la de la migración pasa.
    - Después: `tsc` 0; unitarias 626/626 (69 suites, +7 `omitSecrets`, +2 interceptor); E2E 365/365 (23 suites, +3 `audit-secrets`) en las rondas 1 y 3. En la ronda 2: 364/365 (falló `meeting-pdf-real › M4-03` por timeout de 60 s).
    - Lint: `audit.interceptor.ts` 18 problemas, igual que en `dev` y con las mismas reglas; los archivos nuevos y `audit.interceptor.spec.ts`, 0.
    - La prueba E2E de la migración corre `up()` dentro de una transacción de un solo `QueryRunner` y siempre hace rollback (la función de `pg_temp` está en esa misma conexión). No deja filas.
    - `ceish_test_db`: conteo previo (claves secretas en cualquier nivel, normalizadas) 1 fila (`datos_nuevos` 1, `datos_anteriores` 0) de 3761. Migración por el script de `package.json` con `DB_NAME=ceish_test_db MIGRATION_CONFIRM_DB=ceish_test_db`: «1 filas depuradas», registrada (`migrations.id` 80, `1930000000000`). Conteo posterior 0, y 0 después de cada ronda. Residuos `ZZ_TEST_SEC_` y `@e2e-tsk-001-15.test` en 0.
  - **Mutaciones** (revertidas editando; `cmp` contra la copia previa sin diferencias):

    | Mutación | Qué se rompió | Pruebas que fallan | Tests |
    |---|---|---|---|
    | M1 | interceptor sin `omitSecrets` (código de `dev`, `cmp` idéntico) | unit: «sanea el cuerpo de la petición en cualquier nivel», «sanea también request.auditDetails cuando el handler lo deja»; E2E: «POST /auth/users con password: …», «PATCH /auth/users/:id con password: …» | unit 2 failed, 12 passed; E2E 2 failed, 1 passed |
    | M2 | `omitSecrets` solo en el primer nivel | unit: «quita las variantes … en objetos anidados», «quita las claves secretas dentro de los arreglos …», «no modifica el objeto original», «sanea el cuerpo …», «sanea también request.auditDetails …» | unit 5 failed, 9 passed; E2E 0 failed (no tiene secretos anidados) |
    | M3 | sanea el cuerpo pero no `auditDetails` | unit: «sanea también request.auditDetails cuando el handler lo deja» | unit 1 failed, 13 passed; E2E 0 failed (`/auth/users` no usa `auditDetails`) |
    | M4 | comparación exacta sin normalizar | unit: «quita las variantes … en objetos anidados», «quita las claves secretas dentro de los arreglos …», «sanea el cuerpo …» | unit 3 failed, 11 passed; E2E 0 failed (la clave es `password` exacta) |
    | M5 | sin `password` en la lista | unit: «quita password y token del primer nivel», «quita las variantes …», «quita las claves secretas dentro de los arreglos …», «quita la clave aunque el valor sea un hash bcrypt», «sanea el cuerpo …»; E2E: «POST …», «PATCH …» | unit 5 failed, 9 passed; E2E 2 failed, 1 passed |
    | M6 | la migración solo limpia el primer nivel | E2E: «up() quita los secretos en cualquier nivel, con variantes y en datos_anteriores, …» | E2E 1 failed, 2 passed |

  - **Nota (`meeting-pdf-real`):** en la línea base falló 7/7 por timeout en 3 corridas con `audit.interceptor.ts` igual a `dev`. Esas pruebas tardaron 31–80 s, frente a 10–32 s en las rondas de TSK-001.9, con los contenedores de Airflow usando 77–188 % de CPU. pdfmake y `package*.json` no cambiaron. Pasó completa en las rondas 1 y 3. No tiene relación con la auditoría (es un `GET`, `newData` = null).
  - **Pendiente de la usuaria:** aplicar la migración en `ceish_db` con `MIGRATION_CONFIRM_DB`.

- [x] **TSK-001.16**: `POST` y `PATCH /evaluations/profiles` responden 500 (`nombre` frente a `name`) — Hecho 10/11/2026 (`6ee0fdb`)
  - **Origen:** E2E de TSK-001.9 (10/11/2026): `null value in column "nombre" of relation "perfiles_evaluador"`.
  - **Causa:** `createProfile` (`evaluations.service.ts:804-811`) arma `{ nombre, descripcion, ordenPrioridad }` y la entidad mapea `name`, `description` y `priorityOrder` (`evaluator-profile.entity.orm.ts:8-9`); el cast `as unknown as Partial<EvaluatorProfileOrmEntity>` lo oculta. `updateProfile` (:813-820) pasa el DTO con el mismo cast (a verificar si ignora `nombre`).
  - **Archivos:** MODIFICAR `src/modules/evaluations/application/services/evaluations.service.ts` · E2E de `POST` y `PATCH /evaluations/profiles` con SECRETARIA (archivo a definir al implementar).
  - **Mutaciones:** (M1) volver al mapeo actual.
  - **Hecho cuando:** `POST` responde 201 y guarda el nombre; `PATCH` cambia el nombre; `EVALUATOR_PROFILE_CREATED` guarda `registro_id` (TSK-001.9).
  - **Decisiones (10/11/2026):**
    - A: el servicio mapea el DTO a la entidad, sin el cast; el DTO no cambia.
    - B: `updateProfile` solo aplica los campos recibidos, comparando con `!== undefined` (`ordenPrioridad` 0 se guarda).
    - `PATCH` con cuerpo vacío: 200 con el perfil actual, sin llamar a `update`.
    - Nombre duplicado (23505) en `POST` y `PATCH`: 409 `Ya existe un perfil con ese nombre`, capturado en el servicio sin pre-chequeo. Sigue el patrón de `protocols.service.ts:233`.
    - C: sin perfil Bioético ni permisos nuevos. Solo `secretaria` tiene `EVALUADORES_PERFILES` en `ceish_test_db`.
  - **Causa confirmada:** antes del cambio, los 7 casos de la E2E daban 500:
    - `POST` (también el de nombre duplicado): `QueryFailedError: null value in column "nombre" of relation "perfiles_evaluador" violates not-null constraint`.
    - `PATCH` con campos: `EntityPropertyNotFoundError: Property "nombre" was not found in "EvaluatorProfileOrmEntity"` (o `"ordenPrioridad"`). No ignoraba el nombre en silencio.
    - `PATCH {}`: `UpdateValuesMissingError`.
  - **Archivos:** MODIFICAR `evaluations.service.ts` (`createProfile`, `updateProfile`, privado `toProfileNameConflict`); CREAR `src/modules/evaluations/application/services/evaluator-profiles.spec.ts` (10 unitarias) y `test/evaluator-profiles.e2e-spec.ts` (7 E2E, perfiles `ZZ_TEST_PERF_`, los de `PATCH` insertados por SQL).
  - **Resultado:**
    - Antes: unitarias 626/626; E2E 365/365. En las pruebas nuevas, 8 de las 10 unitarias y las 7 E2E fallaban.
    - Después, dos rondas iguales: `tsc` 0; eslint 0 en los tres archivos (`evaluations.service.ts` tenía 0 en `dev`); unitarias 636/636 (70 suites); E2E 372/372 (24 suites).
    - `meeting-pdf-real` sin timeouts (8–22 s). Siguen en verde `protocol-created-audit` (001.9), `audit-secrets` (001.15) y `fixed-roles-matrix`. Residuos `ZZ_TEST_PERF_` y `EVALUATOR_PROFILE_%` en 0.
  - **Mutaciones** (revertidas editando; `cmp` contra la copia previa sin diferencias):

    | Mutación | Qué se rompió | Pruebas que fallan | Tests |
    |---|---|---|---|
    | M1 | mapeo anterior (`nombre`/`descripcion`/`ordenPrioridad` y el DTO con el cast) | unit: «guarda name, description y priorityOrder…», «sin ordenPrioridad guarda priorityOrder 0», «con nombre cambia name…», «mapea descripcion y ordenPrioridad…», «ordenPrioridad 0 se aplica»; E2E: «responde 201…», «con un nombre que ya existe responde 409…», «cambia el nombre…», «con ordenPrioridad 0 guarda el 0», «renombrar al mismo nombre responde 200», «con el nombre de otro perfil responde 409…» | unit 5 failed, 5 passed; E2E 6 failed, 1 passed |
    | M2 | `updateProfile` ignora el nombre | unit: «con nombre cambia name…», «un nombre duplicado (23505)…» (update); E2E: «cambia el nombre…», «con el nombre de otro perfil responde 409…» | unit 2 failed, 8 passed; E2E 2 failed, 5 passed |
    | M3 | `createProfile` devuelve la entidad sin `id` | unit: «guarda name, description y priorityOrder…»; E2E: «responde 201…» (`registro_id`: Expected 63, Received null) | unit 1 failed, 9 passed; E2E 1 failed, 6 passed |
    | M4 | sin manejo de 23505 | unit: «un nombre duplicado (23505)…» (create y update); E2E: los dos 409 | unit 2 failed, 8 passed; E2E 2 failed, 5 passed |
    | M5 | `ordenPrioridad` por truthiness en `updateProfile` | unit: «ordenPrioridad 0 se aplica»; E2E: «con ordenPrioridad 0 guarda el 0» | unit 1 failed, 9 passed; E2E 1 failed, 6 passed |

  - **Nota:** con M3, la primera versión de la E2E fallaba antes, al comprobar el `id` de la respuesta. Se reordenó para buscar la fila de auditoría por `datos_nuevos->>'nombre'` y comprobar su `registro_id` antes que el `id` de la respuesta.
  - **Reportado, fuera de alcance:** `GET /evaluations/profiles` no tiene `@Permissions`; `PRESIDENTE` no tiene `EVALUADORES_PERFILES` (decisión C).

---

### Módulo: Seguridad de la sesión (`auth`) — spec v3.7.11, 24/12/2026

> Origen: Paso 0 de autenticación del 24/12/2026 y alcance confirmado por la usuaria ese día. Diseño en plan.md §1e. La serie TSK-SEC empieza en specs/003 (`tasks-rf09-convocatorias.md`): TSK-SEC-01 (pendiente, `X-Forwarded-For`) y TSK-SEC-02 (hecha, allowlist detrás de Cloudflare).

- [ ] **TSK-SEC-03** *(Parte A, backend: hecha el 25/12/2026, `ccab775`; parte B, frontend: por hacer; seguridad, prioridad alta)*: renovación de sesión verificada, cierre de sesión en el servidor y códigos de 6 dígitos con vencimiento e intentos
  - **Requisitos cubiertos:** `HU-001 l)`, `m)`, `n)`, `o)`; decisiones 148 a 160
  - **Parte A — backend.** Archivos:
    - CREAR `src/migrations/2000000000028-AddVencimientoIntentosCodigosAuth.ts`: 3 columnas aditivas en `catalogos.usuarios`; `down()` las quita.
    - CREAR `src/modules/auth/application/dtos/refresh-token.dto.ts`: `RefreshTokenDto { refreshToken }`.
    - CREAR `src/modules/auth/domain/enums/auth-error-code.enum.ts`: `INVALID_REFRESH_TOKEN`, `CODE_INVALID`, `CODE_EXPIRED`, `CODE_ATTEMPTS_EXCEEDED` y sus mensajes.
    - CREAR `src/modules/auth/domain/services/refresh-token-hash.ts` (+ `.spec.ts`): SHA-256 y comparación en tiempo constante.
    - CREAR `src/modules/auth/domain/services/otp-code.ts` (+ `.spec.ts`): generación con `crypto.randomInt`.
    - MODIFICAR `src/modules/auth/application/services/auth.service.ts`: `refreshTokens`, `generateTokens`, `updateRefreshToken`, `logout` (nuevo), `validateUser` (extraer el estado de la cuenta), `register`, `setupAccount`, `confirmEmail`, `resendConfirmation`, `forgotPassword`, `resetPassword`.
    - MODIFICAR `src/modules/auth/application/services/users.service.ts`: código de invitación con vencimiento; el cambio de contraseña borra el hash de renovación; las columnas nuevas no salen en las respuestas.
    - MODIFICAR `src/modules/auth/domain/ports/user.repository.port.ts` y `src/modules/auth/infrastructure/repositories/user.typeorm.repository.ts`: rotación condicionada, reserva de intento y emisión del código.
    - MODIFICAR `src/modules/auth/infrastructure/database/user.entity.orm.ts` (3 columnas), `.../controllers/auth.controller.ts` (`refresh` con DTO, `POST logout`) y `.../strategies/jwt.strategy.ts` (+ `.spec.ts`; rechaza `tokenUse: 'refresh'`).
    - MODIFICAR `src/shared/deadlines/deadline-rules.ts` (+ `.spec.ts`): vigencias 15 min, 72 h y 2 h, y 5 intentos.
    - MODIFICAR `src/modules/notifications/infrastructure/templates/email-templates.ts`: indicar la vigencia en los correos de confirmación e invitación.
    - CREAR `src/modules/auth/application/services/auth-refresh.spec.ts` y `src/modules/auth/application/services/auth-codes.spec.ts`; MODIFICAR `users.service.spec.ts`.
    - CREAR `test/auth-session.e2e-spec.ts`.
  - **Parte B — frontend** (repo aparte, otra rama y otro PR, después de la parte A; antes de su código se registra en `specs/F00-base/tasks.md` de ese repo). Archivos, todos MODIFICAR:
    - `src/infrastructure/api/endpoints.constant.ts` (`LOGOUT`) y `src/domain/ports/IAuthRepositoryPort.ts` (`logout`).
    - `src/infrastructure/adapters/auth-api.adapter.ts`: `logout`; `resetPassword` envía `newPassword`.
    - `src/features/auth/facades/auth.facade.ts` (+ `.spec.ts`): cierre de sesión con llamada al servidor separado de la limpieza local; renovación con `navigator.locks`; renovar al iniciar si `/auth/me` da 401.
    - `src/infrastructure/interceptors/error.interceptor.ts` (+ `.spec.ts`): un 401 de `/auth/me` intenta renovar una vez; un 401 o 403 de `/auth/refresh` solo limpia lo local, sin llamar a logout, para no entrar en bucle.
    - `src/features/shell/infrastructure/auth-session.adapter.ts` y `src/features/shell/presentation/app-shell/app-shell.component.ts` (+ `.spec.ts` de ambos): el botón usa el cierre en el servidor.
    - CREAR `src/infrastructure/adapters/auth-api.adapter.spec.ts` (no existe).
  - **Pruebas mínimas, unitarias (con `JwtService` y hash reales):**
    - Se rechazan con 401 `INVALID_REFRESH_TOKEN` y **sin ninguna consulta a la base**: vencido, firmado con otro secreto, fabricado solo con el correo, access token, access token firmado con el mismo secreto que el refresh, mal formado y con otro algoritmo.
    - Token con los mismos primeros 72 caracteres que el guardado y firma válida → 401. Hash bcrypt anterior → 401, no 500.
    - **Rotación:** después de renovar, el token anterior → 401 y el nuevo → 201. Login y renovación en el mismo segundo (reloj fijo) producen tokens distintos.
    - Cuenta desactivada, sin verificar y bloqueada → status y `code` del login, sin emitir tokens. `JwtStrategy` rechaza un refresh token.
    - Los códigos no usan `Math.random` (espía con 0 llamadas), tienen 6 dígitos y están entre 100000 y 999999.
  - **Pruebas mínimas, E2E (`ceish_test_db`, login real, usuarios `@e2e-auth-session.test` borrados al inicio y al final):**
    - Login → refresh con solo `{ refreshToken }` → 201 y el access nuevo sirve en `/auth/me`. Con `userId` en el cuerpo → 400. Sin `refreshToken` → 400.
    - Token rotado → 401. Dos renovaciones simultáneas con el mismo token → un 201 y un 401. Segundo login → el refresh del primero da 401.
    - Logout → 200, hash NULL, refresh → 401; sin access token → 401; repetido → 200.
    - Restablecer la contraseña y cambiarla desde `PATCH /auth/users/:id` → el refresh anterior da 401. Cuentas desactivada y bloqueada → rechazo.
    - En `confirm-email`, `setup-account` y `reset-password`: código correcto dentro de la vigencia → 200; vencido → 400; sexto intento con el código correcto → 400; reenvío → el nuevo sirve y el contador vuelve a 0; código pendiente con vencimiento NULL → 400. Diez intentos fallidos simultáneos dejan el contador en 5.
    - `reset-password` responde el mismo cuerpo para correo inexistente, código vencido, código incorrecto e intentos agotados.
    - Migración `up` / `down` / `up`. Regresión: `login-errors` y `fixed-roles-matrix`.
  - **Pruebas mínimas, frontend:** el cuerpo de `reset-password` lleva `newPassword`; cerrar sesión llama a `/auth/logout` y limpia lo local también si falla; un 401 de `/auth/me` renueva y conserva la sesión; un 401 y un 403 de `/auth/refresh` cierran sin bucle; con el token ya renovado por otra pestaña no se envía otra renovación.
  - **Mutaciones:** (M1) sin `verifyAsync` · (M2) `ignoreExpiration: true` · (M3) sin comprobar `tokenUse` · (M4) volver a bcrypt para el refresh · (M5) sin `jti` · (M6) rotación sin la condición del hash anterior · (M7) sin estado de la cuenta al renovar · (M8) logout sin borrar el hash · (M9) `resetPassword` sin borrar el hash · (M10) `Math.random` en el generador · (M11) sin vencimiento · (M12) sin tope de intentos · (M13) contar el intento después de comparar · (M14) vencimiento NULL aceptado.
  - **Fuera de alcance:** `X-Forwarded-For` (TSK-SEC-01); duración de 15 minutos y 7 días de los tokens; cualquier cambio en `ceish_db`; varias sesiones por usuario; contraseñas de más de 72 bytes, que bcrypt también trunca (Paso 0, impacto bajo); los mensajes de `confirm-email` y `setup-account` que revelan si el correo existe.
  - **Pendiente de la usuaria:** aplicar la migración en `ceish_db` con `MIGRATION_CONFIRM_DB` **antes** de arrancar el backend nuevo, e invalidar a mano los 22 hashes existentes después del despliegue.
  - **Hecho cuando:** unitarias y E2E como arriba, dos rondas iguales; M1 a M14 detectadas o marcadas «no detectable» con su razón; residuos en `ceish_test_db` en 0; la parte B con pruebas, lint y build dos veces.
  - **Resultados de la parte A (25/12/2026, `ccab775`):**
    - Unitarias: 114 suites, 1935/1935 (antes 110 suites, 1897).
    - E2E `auth-session` 26/26, `login-errors` 8/8 y `fixed-roles-matrix` 82/82: 116/116 en dos rondas seguidas.
    - E2E completa (62 suites, en 8 bloques, una ronda): 1117 pruebas, 971 pasan, 143 fallan y 3 son `todo`. De las fallas, 140 (9 suites) abortan por falta de `E2E_TEST_ACCOUNTS_PASSWORD`, así que esas pruebas no verifican este cambio: `evaluator-profiles`, `protocol-read-access`, `audit-secrets`, `protocol-created-audit`, `protocol-draft-submit`, `secretaria-pendientes`, `protocol-thesis` (1 de 15), `protocols-list` y `meetings-next`. Las otras 3 (`follow-up-vencimiento-prorroga`) fueron por timeout: Windows suspendió el equipo unos 21 minutos durante esa suite; repetida sola, 3/3 en tres corridas.
    - `tsc`: 2 errores en `test/reception-checklist-version.e2e-spec.ts:328`, iguales que en `dev`. Lint: archivos nuevos 0; ningún archivo empeora (`user.typeorm.repository.ts` 14 y `users.service.spec.ts` 8, igual que en `dev`; `jwt.strategy.spec.ts` 2 → 0).
    - Migración `2000000000028`: `up` / `down` / `up` en `ceish_test_db`. En `ceish_db`: pendiente de la usuaria, después del merge.
    - `ceish_test_db`: residuos `@e2e-auth-session.test` 0; convocatorias huérfanas 57.
  - **Mutaciones de la parte A** (revertidas y comprobadas por hash del archivo; M9b y M15 se agregaron a la lista; en las E2E, `skipped` son las pruebas fuera del filtro):

    | Mutación | Qué se rompió | Pruebas que fallan | Tests |
    |---|---|---|---|
    | M1 | sin `verifyAsync` (solo decodifica) | unit: «vencido», «firmado con otro secreto», «sin firma (alg none)», «firmado con otro algoritmo» | 4 failed, 68 passed |
    | M2 | `ignoreExpiration: true` | unit: «vencido» | 1 failed, 71 passed |
    | M3 | sin comprobar `tokenUse` | unit: «firma válida sin tokenUse», «un access token, aunque los dos secretos sean iguales» | 2 failed, 70 passed |
    | M4 | bcrypt en lugar de SHA-256 | unit: «firma válida y mismos primeros 72 caracteres que el guardado → 401», «rotación en el mismo segundo: …», «hash bcrypt anterior o sin hash → 401», «el estado de la cuenta no se revela …» y las 3 de `refresh-token-hash.spec.ts` | 7 failed, 65 passed |
    | M5 | sin `jti` | unit: «rotación en el mismo segundo: …», «el refresh token lleva solo sub, tokenUse, jti y fechas», «el estado de la cuenta no se revela …» | 3 failed, 69 passed |
    | M6 | rotación sin la condición del hash anterior | E2E: «dos renovaciones simultáneas con el mismo token → una sola tiene éxito» | 1 failed, 19 skipped, 6 passed |
    | M7 | sin estado de la cuenta al renovar | unit: «cuenta desactivada / sin verificar / bloqueada → mismo rechazo que el login» | 3 failed, 69 passed |
    | M8 | logout sin borrar el hash | unit: «logout borra el hash y el refresh token deja de servir» | 1 failed, 71 passed |
    | M9 | `resetPassword` sin borrar el hash | unit: «con el código correcto borra el código y el hash de renovación» | 1 failed, 71 passed |
    | M9b | `updateUser` con contraseña sin borrar el hash | unit: «cambiar la contraseña borra el hash de renovación» | 1 failed, 71 passed |
    | M10 | `Math.random` en el generador | unit: «siempre tiene 6 dígitos entre 100000 y 999999 y no usa Math.random», «recuperación: 2 horas, y el código no sale de Math.random» | 2 failed, 70 passed |
    | M11 | sin vencimiento | E2E: «código vencido o sin fecha de vencimiento → 400 aunque sea correcto» (3 endpoints) | 3 failed, 14 skipped, 9 passed |
    | M12 | sin tope de intentos | E2E: «5 intentos fallidos → el sexto se rechaza …», «10 intentos fallidos simultáneos …» (3 endpoints) | 6 failed, 14 skipped, 6 passed |
    | M13 | contar el intento después de comparar | unit: «código correcto con intento EXPIRED / EXHAUSTED» (`confirm-email` y `setup-account`), «todos los rechazos devuelven el mismo cuerpo» | 5 failed, 67 passed |
    | M14 | vencimiento NULL aceptado | E2E: «código vencido o sin fecha de vencimiento → 400 aunque sea correcto» (3 endpoints) | 3 failed, 14 skipped, 9 passed |
    | M15 | `JwtStrategy` acepta un refresh token | unit: «TSK-SEC-03: rechaza un refresh token usado como access token» | 1 failed, 71 passed |

  - **Nota (M6):** la primera versión de la prueba de simultaneidad no la detectaba (7 passed); se agregó una barrera para que las dos peticiones lleguen juntas a la escritura. En la primera corrida con la barrera falló otra prueba («el token rotado → 401 y el nuevo → 201») en lugar de esa; no se guardó la salida y no se conoce la causa. En las 4 corridas siguientes con M6 falló siempre la de simultaneidad, y sin la mutación el grupo pasó en 3 de 3.

- [x] **TSK-SEC-04** *(Hecha el 26/12/2026, verificada sobre TSK-SEC-05 y TSK-015-DT36; seguridad, prioridad alta; **despliegue bloqueado** hasta que exista el aviso en el frontend, decisión 167)*: cierre de sesión por 1 hora de inactividad
  - **Requisitos cubiertos:** `HU-001 p)`; decisiones 161 a 167. Diseño en plan.md §1f.
  - **Archivos** (ninguno nuevo, sin migración), todos MODIFICAR:
    - `src/modules/auth/infrastructure/strategies/jwt.strategy.ts` (+ `.spec.ts`): `validate` asíncrono que registra la actividad.
    - `src/modules/auth/domain/ports/user.repository.port.ts` y `src/modules/auth/infrastructure/repositories/user.typeorm.repository.ts`: `recordActivity` y `startSession` (escritura del hash en el login); el login y la rotación fijan también `ultimo_acceso`.
    - `src/modules/auth/application/services/auth.service.ts`: condición de inactividad en `refreshTokens`; `updateRefreshToken`.
    - `src/modules/auth/infrastructure/database/user.entity.orm.ts` (+ `.spec.ts`, creada en TSK-SEC-05): `select: false` y sin valor inicial.
    - `src/shared/deadlines/deadline-rules.ts` (+ `.spec.ts`): 60 minutos y 60 segundos.
    - `src/modules/auth/application/services/auth-refresh.spec.ts` y `test/auth-session.e2e-spec.ts`.
  - **Pruebas mínimas, unitarias:**
    - `JwtStrategy`: registra la actividad del `sub` y devuelve el mismo payload; con un refresh token responde 401 y no registra; si el registro falla, devuelve el payload igual.
    - `refreshTokens`: sin fila por inactividad → 401 `INVALID_REFRESH_TOKEN`, sin emitir ni rotar.
    - Una entidad de usuario nueva no trae `lastAccess`.
  - **Pruebas mínimas, E2E (`ceish_test_db`, login real; la inactividad se fuerza en la base sobre usuarios `@e2e-auth-session.test`):**
    - Última actividad hace 61 minutos → refresh 401 `INVALID_REFRESH_TOKEN`; hace 58 minutos → 201. NULL → 401. Los rechazos tienen el mismo cuerpo que un token rotado.
    - Cuenta desactivada e inactiva → `INVALID_REFRESH_TOKEN`, no `ACCOUNT_DISABLED`.
    - Una petición autenticada con la última actividad de hace 61 segundos o más la actualiza; con menos de 60 segundos no la cambia. Una que responde 403 también cuenta. `actualizado_en` no cambia.
    - Última actividad hace 61 minutos, petición con el access token aún vigente y después refresh → 201.
    - Login con un valor viejo o NULL → queda en `NOW()`. Una renovación con éxito también lo actualiza.
    - `GET /auth/users` no incluye `lastAccess`. Guardar un usuario cargado sin la columna no la borra.
    - Regresión: el resto de `auth-session`, `login-errors` y `fixed-roles-matrix`.
  - **Mutaciones:** (M1) sin la condición de inactividad · (M2) NULL aceptado · (M3) revisar el estado de la cuenta antes que la inactividad · (M4) escribir en cada petición, sin los 60 segundos · (M5) login sin fijar `ultimo_acceso` · (M6) renovación sin fijarlo · (M7) `JwtStrategy` sin registrar · (M8) propagar el error del registro · (M9) sin `select: false` · (M10) devolver el valor inicial `= null` · (M11) registrar con `update()` de TypeORM · (M12) registrar antes de rechazar un refresh token.
  - **Fuera de alcance:** el aviso en el frontend; el autoguardado de formularios; un tope total de la sesión; la duración de los tokens; TSK-SEC-05; cualquier cambio en `ceish_db`.
  - **Condición de despliegue (decisión 167):** no arrancar contra `ceish_db` un backend que incluya esta tarea hasta que el aviso del frontend esté desplegado o se despliegue junto con él. TSK-SEC-03 se despliega en el VPS antes de fusionar TSK-SEC-04 a `dev`.
  - **Hecho cuando:** unitarias y E2E como arriba, dos rondas iguales; M1 a M12 detectadas o marcadas «no detectable» con su razón; residuos en `ceish_test_db` en 0. El despliegue no forma parte de este cierre.
  - **Resultados (25/12/2026), dos rondas:** unitarias 115 suites / 1955 pruebas pasan en las dos. E2E, 34 suites / 795 pruebas (3 `todo`): ronda 1, 791 pasan y 1 falla; ronda 2, 792 pasan. `auth-session` 39 de 39 en las dos. `tsc`: los 2 errores que ya tenía `dev`. eslint: sin errores nuevos (`user.typeorm.repository.ts` conserva sus 14). `ceish_test_db`: usuarios de prueba 0, convocatorias huérfanas 57, usuarios 33. NO EJECUTADAS: 9 suites con login real que necesitan `E2E_TEST_ACCOUNTS_PASSWORD`.
  - **Fallo de la ronda 1 (DT-36):** `ciclo-v2-completo`, «dos envíos simultáneos del mismo dictamen dejan una sola evaluación…»: 2 evaluaciones en lugar de 1. La carrera ya existe en `dev`. Corrida sola, 10 veces por rama y el mismo día: `dev` falla 2 de 10; esta rama, 6 de 10. La muestra no basta para afirmar ni descartar que esta tarea la haga más frecuente, pero es posible: la consulta que se agrega a cada petición cambia los tiempos y abre antes las conexiones del pool, y DT-36 ya anotó que con varias conexiones abiertas `dev` falló 4 de 4. No se corrige aquí.
  - **Verificación final (26/12/2026, sobre el merge de `dev` `a9582c0`, commit `f349765`; sin conflictos y sin cambios en el código de esta tarea), dos rondas iguales:** unitarias 115 suites / 1960 pruebas pasan. E2E, 42 suites / 903 pruebas: 901 pasan, 2 `todo`, ninguna falla; las 903 dan el mismo resultado en las dos. `auth-session` 39 de 39. El doble dictamen de `ciclo-v2-completo`, solo, pasa 10 de 10 (antes de TSK-015-DT36, 4 de 10). `tsc` y eslint: igual que `dev` (2 y 14 errores). `ceish_test_db`: residuos 0, convocatorias huérfanas 57, usuarios 33. NO EJECUTADO: las 9 suites que piden `E2E_TEST_ACCOUNTS_PASSWORD`; las mutaciones no se repitieron.
  - **Rondas anteriores no válidas (25/12/2026, noche):** fallaron 1 y 4 pruebas por causas ajenas: la prueba de `follow-up-renewal` que depende de la hora (DT-43, también falla en `dev`) y una suspensión del equipo durante `follow-up-vencimiento-prorroga`.
  - **Mutaciones (91 unitarias de `auth` y plazos, y 39 E2E de `auth-session` por cada una):**

    | Mutación | Unitarias | E2E | Prueba que falla (una de ellas) |
    |---|---|---|---|
    | M1 sin la condición | 2 failed, 89 passed | 4 failed, 35 passed | «61 minutos → 401 con el mismo cuerpo que un token rotado» |
    | M2 NULL aceptado | 0 failed, 91 passed | 1 failed, 38 passed | «sin actividad registrada → 401 con el mismo cuerpo que un token rotado» |
    | M3 estado de la cuenta antes | 1 failed, 90 passed | 1 failed, 38 passed | «cuenta desactivada e inactiva → INVALID_REFRESH_TOKEN, no ACCOUNT_DISABLED» |
    | M4 sin los 60 segundos | 0 failed, 91 passed | 1 failed, 38 passed | «con la última actividad de hace menos de 60 segundos no escribe» |
    | M5 login sin fijarla | 0 failed, 91 passed | 9 failed, 30 passed | «login con NULL → última actividad ahora» |
    | M6 renovación sin fijarla | 0 failed, 91 passed | 1 failed, 38 passed | «58 minutos → 201 y la renovación cuenta como actividad» |
    | M7 sin registrar | 2 failed, 89 passed | 3 failed, 36 passed | «61 minutos, petición con el access token vigente y después refresh → 201» |
    | M8 propagar el error | 1 failed, 90 passed | 0 failed, 39 passed | «TSK-SEC-04: si falla el registro de la actividad, la petición se atiende igual» |
    | M9 sin `select: false` | 1 failed, 90 passed | 2 failed, 37 passed | «TSK-SEC-04: GET /auth/users no incluye lastAccess» |
    | M10 valor inicial `= null` | 1 failed, 90 passed | 2 failed, 37 passed | «guardar un usuario cargado sin la columna no la borra» |
    | M11 `update()` de TypeORM | 0 failed, 91 passed | 2 failed, 37 passed | «una petición que responde 200 registra la actividad sin tocar actualizado_en» |
    | M12 registrar antes de rechazar | 1 failed, 90 passed | 0 failed, 39 passed | «TSK-SEC-03: rechaza un refresh token usado como access token y no registra actividad» |

- [x] **TSK-SEC-05** *(Hecha el 25/12/2026; seguridad, prioridad alta; va antes que TSK-SEC-04)*: los hashes de los códigos y los datos del investigador principal no salen en las respuestas
  - **Requisitos cubiertos:** `HU-001 q)`; decisiones 168 a 172. Diseño en plan.md §1g.
  - **Archivos:**
    - MODIFICAR `src/modules/auth/infrastructure/database/user.entity.orm.ts`: `select: false` y sin valor inicial en las 3 columnas.
    - CREAR `src/modules/auth/infrastructure/database/user.entity.orm.spec.ts`.
    - MODIFICAR `src/modules/protocols/application/mappers/protocol.mapper.ts`: investigador limitado, reutilizado por `toListResponse`.
    - MODIFICAR `src/modules/evaluations/application/services/evaluations.service.ts` (+ `evaluations-urgency.service.spec.ts`).
    - MODIFICAR `src/modules/evaluations/application/services/calls.service.ts` (+ `.spec.ts`): excepción de la decisión 170.
    - CREAR `test/response-secrets.e2e-spec.ts`.
  - **Pruebas mínimas:**
    - Unitarias: las 5 columnas secretas de `UserOrmEntity` tienen `select: false`; una entidad nueva no trae las 3 claves; los 4 endpoints (y los dos caminos de `my-pending`) devuelven exactamente `{ id, fullName }`, y `null` sin investigador.
    - E2E (`ceish_test_db`, login real, usuarios `@e2e-response-secrets.test` con códigos de recuperación emitidos): todas las rutas GET con los 4 roles, sin hashes; los 4 endpoints responden 200, incluyen el protocolo de prueba y limitan al investigador; la cédula de otra persona solo llega a la SECRETARIA en `GET /auth/users`.
    - Regresión: `auth-session` (los códigos siguen funcionando), `login-errors`, `fixed-roles-matrix`, `real-db-evaluations`, `evaluations-contract` y `resolutions-herencia-evaluadores-v2`.
  - **Mutaciones:** (M1) código anterior completo: sin `select: false` y sin limitar en los 4 endpoints · (M2) solo sin `select: false` · (M3) valor inicial `= null` · (M4) `pending-peer-assignment` sin limitar · (M5) `my-pending` canónico sin limitar · (M6) `my-pending` legacy sin limitar · (M7) `calls/protocols/pending` sin limitar · (M8) `calls/:id/protocols` sin limitar · (M9) una ruta GET nueva con parámetros desconocidos.
  - **Fuera de alcance:** retirar los endpoints de `/evaluations/calls`; el resto de los datos del protocolo que devuelven estos endpoints (RUC, teléfono y dirección del patrocinador, IP de las aceptaciones), sin decidir; TSK-SEC-06; TSK-SEC-07.
  - **Hecho cuando:** unitarias y E2E como arriba, dos rondas iguales; M1 a M9 detectadas o marcadas «no detectable» con su razón; residuos en `ceish_test_db` en 0.
  - **Resultados (25/12/2026), dos rondas iguales:** unitarias 115 suites / 1949 pruebas pasan (en `dev`, 114 / 1935). E2E: 9 suites / 287 pruebas pasan (`response-secrets` 13, y la regresión: `auth-session`, `login-errors`, `fixed-roles-matrix`, `real-db-evaluations`, `evaluations-contract`, `resolutions-herencia-evaluadores-v2`, `peer-risk-concurrency`, `risk-designation`). `tsc`: los 2 errores que ya tenía `dev` (`test/reception-checklist-version.e2e-spec.ts:328`). eslint: 0 errores en los archivos tocados. `ceish_test_db`: residuos 0, convocatorias huérfanas 57, usuarios 33. La suite E2E completa: NO EJECUTADA.
  - **Mutaciones (48 unitarias relacionadas y 13 E2E por cada una):**

    | Mutación | Unitarias | E2E `response-secrets` | Prueba que falla (una de ellas) |
    |---|---|---|---|
    | M1 código anterior completo | 12 failed, 36 passed | 11 failed, 2 passed | «ninguna respuesta trae un valor de hash, sea cual sea su clave» |
    | M2 sin `select: false` | 3 failed, 45 passed | 0 failed, 13 passed | «confirmationTokenHash tiene select: false» |
    | M3 valor inicial `= null` | 4 failed, 44 passed | 1 failed, 12 passed | «ninguna respuesta trae una clave de hash, ni siquiera vacía» |
    | M4 `pending-peer-assignment` | 1 failed, 47 passed | 3 failed, 10 passed | «pending-peer-assignment» |
    | M5 `my-pending` canónico | 1 failed, 47 passed | 2 failed, 11 passed | «my-pending, asignación canónica» |
    | M6 `my-pending` legacy | 1 failed, 47 passed | 2 failed, 11 passed | «my-pending, asignación legacy» |
    | M7 `calls/protocols/pending` | 1 failed, 47 passed | 3 failed, 10 passed | «getPendingProtocolsForCall devuelve { id, fullName } y conserva el resto» |
    | M8 `calls/:id/protocols` | 1 failed, 47 passed | 4 failed, 9 passed | «findProtocolsByCallId devuelve { id, fullName } y admite un ítem sin protocolo» |
    | M9 ruta GET nueva | 0 failed, 48 passed | 1 failed, 12 passed | «conoce los parámetros de todas las rutas GET registradas» |

  - **Notas:** con M2 la E2E no falla porque el investigador limitado ya tapa los hashes; lo detecta la unitaria. La E2E encontró la clave `refreshTokenHash` (siempre `null`) en `GET /evaluations/evaluators/active`, que el Paso 0 no había visto. La E2E solo cubre rutas GET: las respuestas de POST, PATCH y DELETE no se recorren, y las rutas que responden error con los datos de prueba no muestran su cuerpo normal.

- [ ] **TSK-SEC-06** *(Registrada el 25/12/2026, sin implementar; seguridad)*: códigos de 6 dígitos combinados con una clave del servidor (HMAC)
  - **Origen:** Paso 0 de TSK-SEC-05 y decisión 172. Un hash bcrypt de un código de 6 dígitos se puede descifrar si se filtra; sin la clave del servidor, no se puede probar.
  - **Alcance previsto:** aplicar HMAC al código con una clave nueva antes de guardarlo y al validarlo, en los tres tipos (confirmación, invitación y recuperación). Requiere una variable de entorno nueva, que pone la usuaria cuando llegue el momento; el agente no toca `.env`.
  - **Por decidir en su Paso 0:** nombre de la variable, si el arranque falla cuando falta, y qué pasa con los códigos pendientes al desplegar.

- [ ] **TSK-SEC-07** *(Registrada el 25/12/2026, sin implementar; seguridad, **prioridad alta**, igual de seria que TSK-SEC-05)*: la auditoría es visible para cualquier usuario autenticado
  - **Hallazgo:** `GET /audit` y `GET /audit/protocol/:id` solo usan `JwtAuthGuard` (`audit.controller.ts:8`), sin rol ni permiso. En el Paso 0 de TSK-SEC-05 respondieron 200 a SECRETARIA, PRESIDENTE, EVALUADOR e INVESTIGADOR. Devuelven toda la auditoría: nombres, roles, IP y datos de las acciones.
  - **Alcance previsto:** exigir rol o permiso. La matriz de HU-001 c) ya da `AUDITORIA_ACCESOS` y `REPORTES_AUDITORIA` solo a SECRETARIA y PRESIDENTE.
  - **Por comprobar en su Paso 0:** qué pantallas del frontend llaman a `/audit` con otros roles (hay un historial en el perfil del usuario) y si `GET /audit` necesita paginación, porque hoy devuelve todas las filas.

---

### Módulo: Evaluaciones y Cuotas por Perfil (`evaluations`)

- [ ] **TSK-12.1**: Implementar la entidad y DTO para asignación de evaluadores con su rol/perfil profesional (`ETICA_METODOLOGICO_SALUD`, `JURIDICO`, `SOCIEDAD_CIVIL`).
  - **Requisitos cubiertos:** `RF-12.1`
  - **Hecho cuando:** La entidad `EvaluationAssignmentOrmEntity` almacena `evaluatorRole` y las validaciones DTO rechazan roles inválidos.

- [ ] **TSK-12.2**: Implementar el servicio de dominio `QuotaValidatorService` para verificar cuotas de evaluadores por protocolo.
  - **Requisitos cubiertos:** `RF-12.1`
  - **Hecho cuando:** La función de validación retorna `false` o lanza un error explicativo en español cuando se intenta asignar un 2do evaluador de cualquier perfil (`JURIDICO`, `SOCIEDAD_CIVIL`, `METODOLOGICO`, `SALUD`) al mismo protocolo.

- [ ] **TSK-12.3**: Crear las pruebas unitarias en `src/modules/evaluations/domain/services/quota-validator.service.spec.ts`.
  - **Requisitos cubiertos:** `RF-12.1`
  - **Hecho cuando:** `npm test` ejecuta los casos de prueba probando asignaciones válidas (1 Jurídico, 1 Sociedad Civil, 1 Metodológico, 1 Salud) y rechaza combinaciones excedidas o incompletas.

- [ ] **TSK-13.1**: Extender la entidad `ChecklistItemOrmEntity` para soportar campo de observación multilínea (`observationText`).
  - **Requisitos cubiertos:** `RF-13.1`, `RF-18.3`
  - **Hecho cuando:** La columna `observation_text` en la DB acepte texto multilínea sin scroll perezoso ni truncamiento.

- [ ] **TSK-13.2**: Crear endpoint de auditoría documental por ítem de checklist (`PATCH /api/reception/checklist/:id/audit`).
  - **Requisitos cubiertos:** `RF-13.1`, `RF-05.1`
  - **Hecho cuando:** La Secretaria envía un estado `OBSERVED` junto a su `observationText` y el backend actualiza el ítem y consolida las observaciones.

---

### Módulo: Control Multiversión y Ciclo de Vida (`protocols`)

- [ ] **TSK-14.1**: Crear el servicio de migración de versión `VersioningService` (v1.0 ➔ v2.0 ➔ v3.0).
  - **Requisitos cubiertos:** `RF-14.1`
  - **Hecho cuando:** Al invocarse con un dictamen de "Aprobado con Observaciones" (`resolutionTypeId: 2`), congela la versión actual y crea la v2.0.

- [ ] **TSK-14.2**: Implementar la herencia de requisitos inmutables en `ChecklistService`.
  - **Requisitos cubiertos:** `RF-14.1`, `RF-04.2`
  - **Hecho cuando:** Los requisitos previamente calificados como `APPROVED` mantengan `isLocked = true` en v2.0 y los observados cambien a `NO_PRESENTADO` para re-subida.

- [ ] **TSK-14.3**: Integrar el cálculo de `plazo_condicion_dias` días hábiles en `VersioningService`.
  - **Requisitos cubiertos:** `RF-14.1`, `RF-07.1`
  - **Hecho cuando:** Invocación a `BusinessDayCalculator.calculateDeadline` con `plazo_condicion_dias` (inicial 30 días hábiles) asignando `correctionDeadlineDate`.

---

### Módulo: Seguimiento Post-Aprobación, Avance y Cierre (`follow-up`)

- [ ] **TSK-15.1**: Crear entidad y migraciones para la agenda de entregables (`FollowUpScheduleOrmEntity`).
  - **Requisitos cubiertos:** `RF-15.1`
  - **Hecho cuando:** Se registren automáticamente los hitos de entrega periódica (semestral/anual) e Informe Final al aprobar la versión final del protocolo.

- [ ] **TSK-15.2**: Crear comando CLI `npm run cli:notify-deliverables` para alertas preventivas de entrega.
  - **Requisitos cubiertos:** `RF-15.1`
  - **Hecho cuando:** La ejecución del comando identifique los informes con vencimiento próximo y despache los correos de recordatorio al Investigador Principal.

- [ ] **TSK-16.1**: Implementar endpoint para la recepción de solicitudes de Enmienda (`POST /api/follow-up/amendments`).
  - **Requisitos cubiertos:** `RF-16.1`
  - **Hecho cuando:** El Investigador envíe el documento de cambios justificados y el sistema registre la solicitud en estado `SEGUIMIENTO_ENMIENDAS`.

- [ ] **TSK-16.2**: Implementar el servicio de Alerta Roja por Evento Adverso Grave (EAG) (`POST /api/follow-up/adverse-events`).
  - **Requisitos cubiertos:** `RF-16.1`
  - **Hecho cuando:** Al registrar un EAG, el sistema genere un log de urgencia y notifique por correo prioritario (alerta roja) al Presidente y Secretaria en un plazo no mayor a 24-48h.

- [ ] **TSK-17.1**: Implementar endpoint de Suspensión / Revocatoria ética del Pleno (`POST /api/resolutions/suspend`).
  - **Requisitos cubiertos:** `RF-17.1`
  - **Hecho cuando:** El Pleno cambie el estado del protocolo a `SUSPENDIDO` o `REVOCADO`, inhabilitando la carga de nuevos entregables y notificando por correo interno.

---

### Módulo: Usabilidad, Plantillas, Tesis, Anexos e Integración Quipux (`documents` / `reception` / `resolutions`)

- [ ] ~~**TSK-18.1**~~ *(reemplazada por TSK-001.18, 16/11/2026; RF-18.1 v3.7.5)*: Extender el catálogo de requisitos para retornar `downloadTemplateUrl`.
  - **Requisitos cubiertos:** `RF-18.1`
  - **Hecho cuando:** `GET /api/reception/requirements` retorne la URL de descarga del formato oficial Word/PDF para cada Anexo.

- [ ] **TSK-18.2**: Configurar enlaces Deep-Linking en notificaciones por correo.
  - **Requisitos cubiertos:** `RF-18.2`
  - **Hecho cuando:** El cuerpo del correo de recepción contenga el enlace que redirige directamente a la pantalla de Aceptación Explícita de Plazos de ese protocolo (`/protocols/:id/explicit-acceptance`).

- [ ] ~~**TSK-19.1**~~ *(reemplazada por TSK-001.12, 14/11/2026; RF-19.1 v3.7.4)*: Inyectar requisitos de Tesis de Grado/Posgrado en `ChecklistService`.
  - **Requisitos cubiertos:** `RF-19.1`
  - **Hecho cuando:** Si `isThesis = true`, el checklist incluya automáticamente los ítems obligatorios: *Acta de Aprobación de Tema* y *Certificado del Director de Tesis*.

- [ ] **TSK-19.2**: Permitir la subida de Informe Narrativo de Evaluador en `POST /api/evaluations/narrative-report`.
  - **Requisitos cubiertos:** `RF-19.2`
  - **Hecho cuando:** El Evaluador pueda subir su informe detallado (Word/PDF) junto a los dictámenes digitalizados de los Anexos 9 y 10.

- [ ] **TSK-19.3**: Añadir el campo de referencia Quipux en Convocatorias y Comunicados (`quipuxReferenceNumber`).
  - **Requisitos cubiertos:** `RF-19.3`
  - **Hecho cuando:** Al agendar una Convocatoria (`001-2026`), el campo opcional `quipuxReferenceNumber` se guarde en la DB y se imprima en la cabecera del PDF oficial.

---

## 🧪 Verificación Final de Tareas

- [ ] **TSK-V.1**: Ejecutar suite completa de linters y pruebas unitarias (`npm run lint` && `npm test`).
  - **Hecho cuando:** No existan errores de linting en TypeScript y los 16+ tests pasen limpiamente en 0 errores.
