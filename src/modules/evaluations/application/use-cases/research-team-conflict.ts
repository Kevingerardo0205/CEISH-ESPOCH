import { ConflictException } from '@nestjs/common';
import type { ConflictOfInterestService } from '../services/conflict-of-interest.service';

/**
 * RF-14.16: rechaza (409) a quien forma parte del equipo investigador del protocolo (conflicto
 * crítico de `checkConflict`) o es su investigador principal, aunque no tenga fila en el equipo.
 * El conflicto institucional no bloquea. Revisa a todos antes de responder.
 */
export async function rejectResearchTeamMembers(
  protocolId: number,
  evaluatorIds: readonly number[],
  principalInvestigatorId: number | null,
  conflicts: Pick<ConflictOfInterestService, 'checkConflict'>,
): Promise<void> {
  const inConflict: number[] = [];
  for (const evaluatorId of evaluatorIds) {
    const conflict = await conflicts.checkConflict(protocolId, evaluatorId);
    if (
      evaluatorId === principalInvestigatorId ||
      (conflict.hasConflict && conflict.critical)
    ) {
      inConflict.push(evaluatorId);
    }
  }
  if (inConflict.length === 0) return;
  throw new ConflictException(
    inConflict.length === 1
      ? `El evaluador con ID ${inConflict[0]} forma parte del equipo investigador del protocolo.`
      : `Los evaluadores con ID ${inConflict.join(', ')} forman parte del equipo investigador del protocolo.`,
  );
}
