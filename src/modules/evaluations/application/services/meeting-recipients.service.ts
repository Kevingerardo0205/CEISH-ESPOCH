import { Inject, Injectable } from '@nestjs/common';
import { IUserRepository } from '../../../auth/domain/ports/user.repository.port';
import type { UserByRole } from '../../../auth/domain/ports/user.repository.port';
import { RoleCode } from '../../../auth/domain/enums/role.enum';
import type {
  AssignedEvaluatorInfo,
  IMeetingRepositoryPort,
} from '../../domain/ports/meeting-repository.port';

/** Roles que reciben la convocatoria con el PDF, en el orden en que se listan. */
export const CALL_MEMBER_ROLES = [
  RoleCode.PRESIDENTE,
  RoleCode.EVALUADOR,
] as const;

export type CallMemberRole = (typeof CALL_MEMBER_ROLES)[number];

/** Selección todavía no guardada; los informes y las renovaciones no agregan destinatarios. */
export interface MeetingSelection {
  protocolVersionIds?: number[];
  followUpReportIds?: number[];
  renewalRequestIds?: number[];
}

export interface MeetingRecipient {
  userId: number;
  fullName: string;
  roles: CallMemberRole[];
}

/**
 * TSK-009-N29 (spec-003 RF-09.7): única fuente de los destinatarios de una convocatoria. La usan
 * los envíos reales de `CreateMeetingUseCase` y la consulta de convocados del frontend.
 */
@Injectable()
export class MeetingRecipientsService {
  constructor(
    @Inject('IMeetingRepositoryPort')
    private readonly meetingRepository: IMeetingRepositoryPort,
    @Inject(IUserRepository)
    private readonly userRepository: IUserRepository,
  ) {}

  /** Destinatarios de la convocatoria con el PDF: usuarios activos con rol EVALUADOR o PRESIDENTE. */
  findCallMembers(): Promise<UserByRole[]> {
    return this.userRepository.findByRoleCodes([...CALL_MEMBER_ROLES]);
  }

  /** Destinatarios del aviso de fecha de entrega: asignaciones en ASIGNADO de las versiones. */
  findDeadlineRecipients(
    versionIds: number[],
  ): Promise<AssignedEvaluatorInfo[]> {
    return this.meetingRepository.findAssignedEvaluatorsForVersions(versionIds);
  }

  /** Unión sin repetidos de los dos grupos. No guarda ni envía nada. */
  async preview(selection: MeetingSelection): Promise<MeetingRecipient[]> {
    const [members, assigned] = await Promise.all([
      this.findCallMembers(),
      this.findDeadlineRecipients(selection.protocolVersionIds ?? []),
    ]);

    const byUser = new Map<number, MeetingRecipient>();
    for (const member of members) {
      byUser.set(member.id, {
        userId: member.id,
        fullName: member.fullName,
        roles: CALL_MEMBER_ROLES.filter((r) => member.roleCodes.includes(r)),
      });
    }
    // Ese envío no comprueba que el usuario siga activo ni con el rol; sin correo no se envía.
    for (const evaluator of assigned) {
      if (!evaluator.evaluatorEmail || byUser.has(evaluator.evaluatorId)) {
        continue;
      }
      byUser.set(evaluator.evaluatorId, {
        userId: evaluator.evaluatorId,
        fullName: evaluator.evaluatorFullName ?? '',
        roles: [RoleCode.EVALUADOR],
      });
    }

    const rank = (r: MeetingRecipient): number =>
      r.roles.includes(RoleCode.PRESIDENTE) ? 0 : 1;
    return [...byUser.values()].sort(
      (a, b) =>
        rank(a) - rank(b) ||
        a.fullName.localeCompare(b.fullName, 'es') ||
        a.userId - b.userId,
    );
  }
}
