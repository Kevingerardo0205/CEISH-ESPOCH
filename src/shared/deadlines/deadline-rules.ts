/**
 * Plazos normativos centralizados del CEISH-ESPOCH.
 * Fuente canónica: specs/001-flujo-mvp/spec.md (v3.3.1) RF-NORM, RF-CAL
 *                  specs/002-flujo-mvp/spec.md (v1.1.0) RF-12.7
 *                  specs/003-flujo-mvp/spec.md (v1.4.1) RF-09.1, RF-14.1, RF-15.1, RF-16.1, RF-ALR
 *
 * PR-A: refactor sólo — ningún valor en ejecución cambia.
 * Constantes LEGACY preservan el valor histórico cuando el código difería del spec.
 */

/** RF-07.1 / RF-13 (spec-001/spec-003): plazo_subsanacion_documental_dias = 30 días hábiles. */
export const PLAZO_SUBSANACION_DOCUMENTAL_DIAS = 30 as const;

/** RF-14.1 (spec-003): Días hábiles para subsanar una versión mayor (APROBADO_CON_CONDICIONES). */
export const PLAZO_CONDICION_DIAS = 30 as const;

/** RF-17.3 (spec-003 v1.6.5): horas corridas desde `convocatorias.fecha_reunion` para subir la carta firmada (no son días hábiles; sin BusinessDayCalculator). */
export const PLAZO_RESOLUCION_FIRMADA_HORAS = 96 as const;

/** RF-12.7(c) (spec-002): Plazo de evaluación desde la asignación (días laborables, PET); hasta que vence, el protocolo no puede agendarse (c.2). */
export const PLAZO_REVISION_OFICIO_DIAS = 8 as const;

/** RF-CAL (spec-001): Plazo normativo total para revisión EXPEDITA (días hábiles). */
export const PLAZO_NORMATIVO_EXPEDITA_DIAS = 45 as const;

/** RF-CAL (spec-001): Plazo normativo total para revisión PLENO / Ensayo Clínico (días hábiles). */
export const PLAZO_NORMATIVO_PLENO_DIAS = 60 as const;

/** RF-09.1 (spec-003): Días hábiles DESPUÉS de la reunión para la entrega de evaluación. */
export const ENTREGA_EVALUACION_DIAS_HABILES_TRAS_REUNION = 2 as const;

/** RF-09.1 (spec-003): Hora de corte para entrega de evaluación (formato HH:mm). */
export const ENTREGA_EVALUACION_HORA_CORTE = '12:00' as const;

/** RF-09.1 (spec-003): Zona horaria canónica del CEISH-ESPOCH. */
export const ENTREGA_EVALUACION_ZONA_HORARIA = 'America/Guayaquil' as const;

/**
 * Umbral en días restantes para marcar una asignación como urgente en la UI (RF-09.1).
 * Solo aplica cuando existe `fecha_limite`; con deadline null la urgencia es false.
 */
export const EVALUADOR_URGENTE_UMBRAL_DIAS = 2 as const;

/** RF-12.7(d) (spec-002, TSK-002-N58): días hábiles máximos desde el vencimiento del plazo de evaluación sin convocatoria antes de alertar. */
export const DIAS_MAX_SIN_CONVOCATORIA = 8 as const;

/** RF-12.7(d) (spec-002): días hábiles restantes de plazo normativo que activan la segunda condición de alerta. Provisional; a confirmar con secretaría. */
export const DIAS_ALERTA_NORMATIVO_SIN_CONVOCATORIA = 5 as const;

/** RF-ALR (spec-001/spec-003): Offsets en días para alertas generales de plazo normativo. */
export const ALERTA_OFFSETS_DIAS = [7, 1] as const;

/**
 * RF-ALR / RF-15.1 v1.7.47 (spec-003, TSK-016-SG10): días antes de `fecha_vencimiento` de los avisos
 * previos de un hito de seguimiento. Respaldos de `aviso_hito_seguimiento_offset_1_dias` y `_2_dias`.
 */
export const AVISO_HITO_SEGUIMIENTO_OFFSET_1_DIAS = 15 as const;
export const AVISO_HITO_SEGUIMIENTO_OFFSET_2_DIAS = 1 as const;

/** RF-16.1 (spec-003): Offsets en días para alertas preventivas de renovación. */
export const ALERTA_RENOVACION_OFFSETS_DIAS = [60, 30, 7] as const;

/**
 * RF-15.1 v1.7.28 (spec-003, TSK-016-SG01): periodicidades de seguimiento admitidas en la carta de
 * aprobación definitiva, en días (cada 3 meses, cada 6 meses o anual; el PET no permite más de un año).
 */
export const PERIODOS_SEGUIMIENTO_DIAS = [90, 180, 365] as const;

/** RF-15.2 / RF-16.1 (spec-003): Días de gracia antes de pasar a VENCIDO / SUSPENDIDO. */
export const PLAZO_GRACIA_SEGUIMIENTO_DIAS = 30 as const;

/**
 * RF-15.3 v1.7.48 (spec-003, TSK-016-SG09d): días calendario para subir el informe de seguimiento corregido
 * tras un pronunciamiento OBSERVADO. Respaldo de `plazo_observaciones_seguimiento_dias`.
 */
export const PLAZO_OBSERVACIONES_SEGUIMIENTO_DIAS = 15 as const;

/** RF-15.1 (spec-003): Días desde aprobación hasta el primer informe de inicio. */
export const PLAZO_INFORME_INICIO_DIAS = 30 as const;

/**
 * RF-15.1 v1.7.30 (spec-003, TSK-016-SG03): días calendario desde el vencimiento de la aprobación
 * hasta el informe final (PET 4.6: máximo 60 días desde que el estudio perdió vigencia).
 */
export const PLAZO_INFORME_FINAL_DIAS = 60 as const;

/** HU-001 n) v3.7.11 (spec-001, TSK-SEC-03): vigencia en minutos corridos del código de confirmación de correo (HU-008). */
export const VIGENCIA_CODIGO_CONFIRMACION_MINUTOS = 15 as const;

/** HU-001 n) v3.7.11 (spec-001): vigencia en minutos corridos del código de invitación al comité (72 horas). */
export const VIGENCIA_CODIGO_INVITACION_MINUTOS = 4320 as const;

/** HU-001 n) v3.7.11 (spec-001): vigencia en minutos corridos del código de recuperación de contraseña (2 horas). */
export const VIGENCIA_CODIGO_RECUPERACION_MINUTOS = 120 as const;

/** HU-001 n) v3.7.11 (spec-001): intentos permitidos por cada código de 6 dígitos emitido. */
export const MAX_INTENTOS_CODIGO = 5 as const;

/** HU-001 p) v3.7.12 (spec-001, TSK-SEC-04): minutos sin actividad tras los que la sesión no se renueva. */
export const INACTIVIDAD_SESION_MINUTOS = 60 as const;

/** HU-001 p) v3.7.12 (spec-001): segundos mínimos entre dos escrituras de la última actividad. */
export const INTERVALO_REGISTRO_ACTIVIDAD_SEGUNDOS = 60 as const;
