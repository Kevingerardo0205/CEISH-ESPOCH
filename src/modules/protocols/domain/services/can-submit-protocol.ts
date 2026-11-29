import { ProtocolStatus } from '../enums/protocol-status.enum';

/**
 * Estados de la recepción de la versión activa desde los que el investigador principal
 * puede enviar o reenviar el protocolo (spec-001 RF-02.3 c y e, v3.7.1):
 * INICIADO (9, borrador), INCOMPLETO (11) y REQUIERE_SUBSANACION_DOC (20).
 */
export const SUBMITTABLE_RECEPTION_STATUS_IDS: readonly number[] = [
  ProtocolStatus.INICIADO,
  ProtocolStatus.INCOMPLETO,
  ProtocolStatus.REQUIERE_SUBSANACION_DOC,
];

/**
 * TSK-015-N28-4 (RF-14.8, v1.7.4): mensaje del 409 de submit y de finalizar cuando hay requisitos
 * solicitados por la Secretaría sin documento en la versión vigente.
 */
export function mensajeSolicitudesSinDocumento(nombres: string[]): string {
  return `Hay requisitos solicitados por la Secretaría sin documento en la versión vigente: ${nombres.join(', ')}.`;
}

/** RF-02.3 e.1: en cualquier otro estado (o sin recepción) el envío se rechaza. */
export function canSubmitProtocol(
  receptionStatusId: number | null | undefined,
): boolean {
  return (
    receptionStatusId !== null &&
    receptionStatusId !== undefined &&
    SUBMITTABLE_RECEPTION_STATUS_IDS.includes(receptionStatusId)
  );
}
