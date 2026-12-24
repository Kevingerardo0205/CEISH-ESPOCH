import { addCalendarDaysToDateString } from '../../../shared/services/deadline-calculator.service';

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
}

/** Días calendario de la ventana de renovación por defecto (RF-16.1, decisión 124). */
export const RENOVACION_VENTANA_DIAS = 60 as const;

/** Mensajes de 409 que levantan los casos de uso de renovación (RF-16.1 y RF-16.3). */
export const MENSAJE_RENOVACION_FUERA_DE_VENTANA =
  'La solicitud de renovación solo se admite dentro de los 60 días calendario previos al vencimiento del aval.';
export const MENSAJE_RENOVACION_INFORME_VENCIDO =
  'No se puede solicitar la renovación: existen informes de seguimiento vencidos.';
export const MENSAJE_RENOVACION_DUPLICADA =
  'Ya existe una solicitud de renovación vigente para este protocolo.';
export const MENSAJE_RENOVACION_SOLICITANTE_NO_IP =
  'Solo el investigador principal del protocolo puede registrar la solicitud de renovación.';
export const MENSAJE_RENOVACION_PRONUNCIAMIENTO_REPETIDO =
  'Esta solicitud de renovación ya tiene un pronunciamiento registrado.';
export const MENSAJE_RENOVACION_VENTANA_PLENO_INVALIDA =
  'El pronunciamiento del pleno sobre la solicitud de renovación está fuera de la ventana permitida.';
export const MENSAJE_RENOVACION_MOTIVO_REQUERIDO =
  'El motivo es obligatorio cuando el pronunciamiento es RECHAZADO.';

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
