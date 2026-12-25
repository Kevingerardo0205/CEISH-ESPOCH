import { addCalendarDaysToDateString } from '../../../shared/services/deadline-calculator.service';
import { MIN_DURACION_RENOVACION_MESES } from './renewal-alert-rules';

/**
 * TSK-016-SG14 — spec-003 RF-16.1 a RF-16.4 (v1.7.54, decisiones 124 a 131).
 * Estado del ciclo de vida de una solicitud de renovación del aval
 * (`seguimiento.solicitudes_renovacion.estado`). Decisión 127.
 */
export enum EstadoSolicitudRenovacion {
  SOLICITADA = 'SOLICITADA',
  EN_PLENO = 'EN_PLENO',
  APROBADA = 'APROBADA',
  RECHAZADA = 'RECHAZADA',
  /** TSK-016-SG14b (v1.7.57, decisión 138): el pleno aplazó el pronunciamiento. */
  APLAZADA = 'APLAZADA',
}

/**
 * TSK-016-SG14b (v1.7.57, decisión 134): estados desde los que la Secretaría puede llevar la
 * solicitud a una convocatoria (pasa a EN_PLENO).
 */
export const ESTADOS_SOLICITUD_AGENDABLES: readonly EstadoSolicitudRenovacion[] =
  [EstadoSolicitudRenovacion.SOLICITADA, EstadoSolicitudRenovacion.APLAZADA];

/**
 * TSK-016-SG14b (v1.7.57, decisión 140): estados en los que una prórroga vigente protege al
 * protocolo del cron de RF-16.4 (la solicitud aplazada, también una vez re-agendada).
 */
export const ESTADOS_SOLICITUD_PROTEGIDOS_POR_PRORROGA: readonly EstadoSolicitudRenovacion[] =
  [EstadoSolicitudRenovacion.APLAZADA, EstadoSolicitudRenovacion.EN_PLENO];

/**
 * TSK-016-SG14c (v1.7.58, decisión 147): estados de la solicitud en trámite que devuelve
 * `GET …/renewal-request` antes que la última. No es la lista del índice
 * `uq_solicitudes_renovacion_ventana_viva`, que además incluye `APROBADA`.
 */
export const ESTADOS_SOLICITUD_VIVA: readonly EstadoSolicitudRenovacion[] = [
  EstadoSolicitudRenovacion.SOLICITADA,
  EstadoSolicitudRenovacion.EN_PLENO,
  EstadoSolicitudRenovacion.APLAZADA,
];

/** Días calendario de la ventana de renovación por defecto (RF-16.1, decisión 124). */
export const RENOVACION_VENTANA_DIAS = 60 as const;

/** Mensajes de 409 que levantan los casos de uso de renovación (RF-16.1 y RF-16.3). */
export const MENSAJE_RENOVACION_FUERA_DE_VENTANA =
  'La solicitud de renovación solo se admite dentro de los 60 días calendario previos al vencimiento del aval.';
export const MENSAJE_RENOVACION_INFORME_VENCIDO =
  'No se puede solicitar la renovación: existen informes de seguimiento vencidos.';
export const MENSAJE_RENOVACION_DUPLICADA =
  'Ya existe una solicitud de renovación vigente para este protocolo.';
/** TSK-016-SG14c (v1.7.58, decisión 145): la resolución vigente dura 12 meses o menos, o no la registra. */
export const MENSAJE_RENOVACION_DURACION_NO_APLICA = `La renovación del aval solo aplica a protocolos con una duración mayor a ${MIN_DURACION_RENOVACION_MESES} meses.`;
export const MENSAJE_RENOVACION_SOLICITANTE_NO_IP =
  'Solo el investigador principal del protocolo puede registrar la solicitud de renovación.';
export const MENSAJE_RENOVACION_PRONUNCIAMIENTO_REPETIDO =
  'Esta solicitud de renovación ya tiene un pronunciamiento registrado.';
export const MENSAJE_RENOVACION_VENTANA_PLENO_INVALIDA =
  'El pronunciamiento del pleno sobre la solicitud de renovación está fuera de la ventana permitida.';
export const MENSAJE_RENOVACION_MOTIVO_REQUERIDO =
  'El motivo es obligatorio cuando el pronunciamiento es RECHAZADO.';
/** TSK-016-SG14b (decisión 138). */
export const MENSAJE_RENOVACION_MOTIVO_APLAZADO_REQUERIDO =
  'El motivo es obligatorio cuando el pronunciamiento es APLAZADO.';
/** TSK-016-SG14b (decisión 139): mensajes de 409 de la prórroga de vencimiento. */
export const MENSAJE_PRORROGA_RENOVACION_NO_APLAZADA =
  'Solo se puede otorgar una prórroga a una solicitud de renovación aplazada por el pleno.';
export const MENSAJE_PRORROGA_RENOVACION_PROTOCOLO_VENCIDO =
  'El protocolo ya está vencido sin renovación; no se puede otorgar una prórroga.';
export const MENSAJE_PRORROGA_RENOVACION_FECHA_PASADA =
  'La fecha de vencimiento vigente de la solicitud ya pasó; no se puede otorgar una prórroga.';

/**
 * TSK-016-SG14b (v1.7.57, decisiones 135 y 139): expresión SQL de la fecha efectiva de vencimiento
 * de la solicitud `sr` = la mayor entre su `fecha_vencimiento_aprobacion` y el `fecha_fin` de sus
 * prórrogas. Una sola fuente para la agenda del pleno, la prórroga y la lista de pendientes.
 */
export const SQL_FECHA_VENCIMIENTO_EFECTIVA = `GREATEST(
  sr.fecha_vencimiento_aprobacion,
  COALESCE(
    (SELECT MAX(pr.fecha_fin) FROM seguimiento.prorrogas_renovacion pr
      WHERE pr.solicitud_renovacion_id = sr.id),
    sr.fecha_vencimiento_aprobacion
  )
)`;

/**
 * Rótulo del ítem SOLICITUD_RENOVACION en la Sección III del PDF de la convocatoria
 * (RF-16.2, v1.7.56 decisión 133). No reutiliza el rótulo de los informes de seguimiento.
 */
export const ETIQUETA_SOLICITUD_RENOVACION_AGENDA =
  'Solicitud de renovación del aval (Anexo 25)';

/**
 * RF-16.1 (decisión 124): la ventana se abre `diasVentana` días calendario antes de
 * `fechaVencimiento` y se cierra en el día del vencimiento, ambos extremos inclusive.
 * Puro: no lee reloj ni base de datos. Las fechas vienen en YYYY-MM-DD; la comparación
 * lexicográfica es correcta en ese formato.
 */
export function estaDentroDeVentanaRenovacion(
  fechaHoy: string,
  fechaVencimiento: string,
  diasVentana: number = RENOVACION_VENTANA_DIAS,
): boolean {
  const inicioVentana = addCalendarDaysToDateString(
    fechaVencimiento,
    -diasVentana,
  );
  return fechaHoy >= inicioVentana && fechaHoy <= fechaVencimiento;
}
