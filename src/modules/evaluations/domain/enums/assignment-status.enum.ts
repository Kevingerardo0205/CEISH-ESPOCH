export enum AssignmentStatus {
  SUGGESTED = 5, // Sugerido por Presidenta
  ASSIGNED = 6, // Confirmado por Secretaria (Inicia el plazo)
  COMPLETED = 7, // Evaluación finalizada por Evaluador
  ARCHIVED = 8, // Asignación descartada o vencida
  REASIGNED_VENCIMIENTO = 26, // Reasignado por vencimiento de plazo operativo
  REASIGNED_COI = 27, // Reasignado por conflicto de interés (COI)
}

/**
 * TSK-015-N28-6a (spec-003 RF-14.13): mensaje del rechazo (409) cuando una operación no admite el
 * estado de la asignación; null si lo admite.
 */
export function assignmentStatusRejection(
  statusId: number,
  allowed: readonly AssignmentStatus[],
): string | null {
  if (allowed.some((status) => +status === statusId)) return null;
  return statusId === +AssignmentStatus.SUGGESTED
    ? 'La asignación todavía no está activa: la versión del protocolo no ha ingresado a evaluación.'
    : 'La asignación no está vigente.';
}

/**
 * RF-14.13 y RF-17.1 v1.6.8 (spec-003): motivo del 409 si la asignación no se puede reasignar (solo en
 * ASIGNADO); null si se puede. Una evaluación ya enviada forma parte del resultado del pleno.
 */
export function reassignmentRejection(statusId: number): string | null {
  if (statusId === +AssignmentStatus.COMPLETED) {
    return 'No se puede reasignar una evaluación que ya fue enviada.';
  }
  return assignmentStatusRejection(statusId, [AssignmentStatus.ASSIGNED]);
}

/** TSK-016-SG08d (spec-003 RF-15.2 v1.7.38): la revisión del Anexo 19 no se corrige una vez entregada. */
export const MENSAJE_REVISION_INFORME_ENTREGADA =
  'La revisión de este informe ya fue entregada.';

/**
 * TSK-016-SG08d: motivo del 409 si la asignación de un informe no admite subir ni entregar la
 * revisión (solo ASIGNADO); null si la admite.
 */
export function revisionInformeRejection(statusId: number): string | null {
  if (statusId === +AssignmentStatus.COMPLETED) {
    return MENSAJE_REVISION_INFORME_ENTREGADA;
  }
  return assignmentStatusRejection(statusId, [AssignmentStatus.ASSIGNED]);
}

/** Asignaciones activas de una versión (RF-12.7 c.2; RF-17.1 v1.6.8): SUGERIDO, ASIGNADO, COMPLETADO. */
export const ACTIVE_ASSIGNMENT_STATES: readonly AssignmentStatus[] = [
  AssignmentStatus.SUGGESTED,
  AssignmentStatus.ASSIGNED,
  AssignmentStatus.COMPLETED,
];
