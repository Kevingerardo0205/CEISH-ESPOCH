import { ConflictException, NotFoundException } from '@nestjs/common';
import {
  EvaluatorProfile,
  toEvaluatorProfile,
} from '../../../../shared/enums/evaluator-enums';
import { ProtocolStatus } from '../../../protocols/domain/enums/protocol-status.enum';
import {
  ACTIVE_ASSIGNMENT_STATES,
  AssignmentStatus,
} from '../../domain/enums/assignment-status.enum';
import { MIN_ASSIGNED_EVALUATORS } from '../../domain/services/quota-evaluator-validator.service';
import type { MissingComposition } from '../../domain/services/quota-evaluator-validator.service';
import {
  evaluateGroup,
  INCOMPLETE_GROUP_STAGE,
  isVersionActivated,
} from '../../domain/services/replenishment-rules';
import type { IEvaluationRepository } from '../../domain/ports/evaluation.repository.port';
import type { ConflictOfInterestService } from '../services/conflict-of-interest.service';
import { PRECONDITION_MESSAGES } from './assign-evaluators.use-case';
import type {
  InheritEvaluatorsUseCase,
  OmittedEvaluatorReason,
} from './inherit-evaluators.use-case';
import {
  findEligibleActiveRows,
  findReplenishmentExclusion,
} from './replenish-evaluator.use-case';
import type { ReplenishmentExclusion } from './replenish-evaluator.use-case';

/** Estados que cuenta la consulta. */
const COUNTED_STATES: readonly AssignmentStatus[] = [
  AssignmentStatus.SUGGESTED,
  AssignmentStatus.ASSIGNED,
  AssignmentStatus.COMPLETED,
  AssignmentStatus.ARCHIVED,
  AssignmentStatus.REASIGNED_VENCIMIENTO,
  AssignmentStatus.REASIGNED_COI,
];

export type CandidateExclusionReason =
  OmittedEvaluatorReason | 'SIN_PERFIL_ACTIVO' | ReplenishmentExclusion;

export interface ReplenishmentCandidate {
  evaluatorId: number;
  fullName: string;
  profiles: Array<{
    profileId: number;
    name: string;
    profile: EvaluatorProfile | null;
  }>;
  /** Asignaciones en estado 6 sin entregar. */
  currentLoad: number;
  /** null si la persona se puede elegir. */
  exclusionReason: CandidateExclusionReason | null;
}

export interface ReplenishmentStatus {
  protocolId: number;
  versionId: number;
  versionNumber: number;
  stage: typeof INCOMPLETE_GROUP_STAGE | null;
  missingComposition: MissingComposition | null;
  activated: boolean;
  scheduled: boolean;
  goal: number;
  required: number;
  floor: number;
  cap: number;
  countByStatus: Record<number, number>;
  omitted: Array<{
    evaluatorId: number;
    evaluatorName: string | null;
    profile: EvaluatorProfile | null;
    profileName: string | null;
    reason: string;
    stage: string | null;
  }>;
  candidates: ReplenishmentCandidate[];
  assignments: Array<{
    assignmentId: number;
    evaluatorId: number;
    evaluatorName: string | null;
    profile: EvaluatorProfile | null;
    profileName: string | null;
    statusId: number;
  }>;
}

/** Fila de la lista de versiones en espera (TSK-015-N28-6c-3); campos de `ReplenishmentStatus`. */
export interface WaitingVersionSummary {
  protocolId: number;
  protocolCode: string | null;
  versionId: number;
  versionNumber: number;
  stage: typeof INCOMPLETE_GROUP_STAGE | null;
  missingComposition: MissingComposition | null;
  /** Filas elegibles en 5. */
  activeCount: number;
  goal: number;
  required: number;
}

export type GetEvaluatorReplenishmentRepository = Pick<
  IEvaluationRepository,
  | 'findWaitingProtocolIds'
  | 'findReplenishmentContext'
  | 'findAssignmentsByVersionId'
  | 'isVersionScheduled'
  | 'countOriginEvaluators'
  | 'findInheritanceOmissions'
  | 'findEvaluatorsWithWorkload'
  | 'findEvaluatorCandidates'
  | 'hasAssignmentInProtocol'
>;

/** Fila de `findEvaluatorsWithWorkload` que usa la consulta; el correo no se expone. */
interface WorkloadRow {
  id: number;
  fullName: string;
  currentLoad: number;
}

/**
 * TSK-015-N28-6c-2 (spec-003 RF-14.15): estado de la reposición de la versión vigente. Todo se
 * deriva de los datos actuales; no se guarda la etapa ni depende de intentos de activación.
 */
export class GetEvaluatorReplenishmentUseCase {
  constructor(
    private readonly repository: GetEvaluatorReplenishmentRepository,
    private readonly eligibility: Pick<
      InheritEvaluatorsUseCase,
      'omissionReason'
    >,
    private readonly conflicts: Pick<
      ConflictOfInterestService,
      'checkConflict'
    >,
  ) {}

  public async execute(protocolId: number): Promise<ReplenishmentStatus> {
    const derived = await this.derive(protocolId);
    return {
      ...derived.status,
      candidates: await this.candidates(
        protocolId,
        derived.principalInvestigatorId,
        derived.assignments,
      ),
    };
  }

  /**
   * TSK-015-N28-6c-3: versiones en espera (vigente mayor que 1, sin activar ni agendar) con la
   * misma etapa y composición del `GET` de estado, sin los candidatos (que son costosos). Lista de
   * pendientes de la Presidencia y alerta de no agendados.
   */
  public async listWaiting(): Promise<WaitingVersionSummary[]> {
    const protocolIds = await this.repository.findWaitingProtocolIds();
    const summaries: WaitingVersionSummary[] = [];
    // En serie: cada derivación consulta la base y no debe acaparar el pool.
    for (const protocolId of protocolIds) {
      const derived = await this.derive(protocolId);
      if (!derived.waiting || derived.status.scheduled) continue;
      summaries.push({
        protocolId,
        protocolCode: derived.protocolCode,
        versionId: derived.status.versionId,
        versionNumber: derived.status.versionNumber,
        stage: derived.status.stage,
        missingComposition: derived.status.missingComposition,
        activeCount: derived.activeCount,
        goal: derived.status.goal,
        required: derived.status.required,
      });
    }
    return summaries;
  }

  private async derive(protocolId: number): Promise<{
    status: Omit<ReplenishmentStatus, 'candidates'>;
    assignments: Awaited<
      ReturnType<IEvaluationRepository['findAssignmentsByVersionId']>
    >;
    principalInvestigatorId: number | null;
    protocolCode: string | null;
    /** Filas elegibles en 5: la «n» de «n de m». */
    activeCount: number;
    waiting: boolean;
  }> {
    const context = await this.repository.findReplenishmentContext(protocolId);
    if (!context) {
      throw new NotFoundException(PRECONDITION_MESSAGES.PROTOCOL_NOT_FOUND);
    }
    const { versionId } = context;
    if (versionId === null) {
      throw new ConflictException(PRECONDITION_MESSAGES.NO_ACTIVE_VERSION);
    }
    const versionNumber = context.versionNumber ?? 1;

    const assignments =
      await this.repository.findAssignmentsByVersionId(versionId);
    const scheduled = await this.repository.isVersionScheduled(versionId);
    const goal = await this.repository.countOriginEvaluators(protocolId);
    const omissions = await this.repository.findInheritanceOmissions(versionId);

    const rows = assignments.map((a) => ({
      assignmentId: Number(a.id),
      evaluatorId: Number(a.evaluatorId),
      evaluatorName: a.evaluator?.fullName ?? null,
      profile: toEvaluatorProfile(a.profile?.name),
      profileName: a.profile?.name ?? null,
      statusId: Number(a.statusId),
    }));
    const activated = isVersionActivated(rows.map((r) => r.statusId));
    // La etapa y la composición cuentan solo las filas elegibles en 5 (RF-14.15 v1.7.17).
    const eligible = await findEligibleActiveRows(
      { repository: this.repository, eligibility: this.eligibility },
      assignments,
    );
    const group = evaluateGroup(
      eligible
        .filter(
          (a) => Number(a.statusId) === Number(AssignmentStatus.SUGGESTED),
        )
        .map((a) => toEvaluatorProfile(a.profile?.name)),
      goal,
    );
    // En espera: versión posterior a la primera y sin activar.
    const waiting = versionNumber > 1 && !activated;
    const receptionComplete =
      context.receptionStatusId === Number(ProtocolStatus.COMPLETO);

    const countByStatus: Record<number, number> = {};
    for (const state of COUNTED_STATES) {
      countByStatus[state] = rows.filter(
        (r) => r.statusId === Number(state),
      ).length;
    }

    const status: Omit<ReplenishmentStatus, 'candidates'> = {
      protocolId,
      versionId,
      versionNumber,
      stage:
        waiting && receptionComplete && !group.complete
          ? INCOMPLETE_GROUP_STAGE
          : null,
      missingComposition: waiting ? group.missingComposition : null,
      activated,
      scheduled,
      goal,
      required: group.required,
      floor: MIN_ASSIGNED_EVALUATORS,
      cap: group.required,
      countByStatus,
      omitted: omissions.map((o) => ({
        evaluatorId: o.evaluatorId,
        evaluatorName: o.evaluatorName,
        profile: toEvaluatorProfile(o.profileName),
        profileName: o.profileName,
        reason: o.reason,
        stage: o.stage,
      })),
      assignments: rows.filter((r) =>
        ACTIVE_ASSIGNMENT_STATES.some((state) => +state === r.statusId),
      ),
    };
    return {
      status,
      assignments,
      principalInvestigatorId: context.principalInvestigatorId,
      protocolCode: context.protocolCode,
      activeCount: group.count,
      waiting,
    };
  }

  /** Personas con rol de evaluador, con su carga y, si no se pueden elegir, el motivo. */
  private async candidates(
    protocolId: number,
    principalInvestigatorId: number | null,
    assignments: Awaited<
      ReturnType<IEvaluationRepository['findAssignmentsByVersionId']>
    >,
  ): Promise<ReplenishmentCandidate[]> {
    const workload =
      (await this.repository.findEvaluatorsWithWorkload()) as unknown as WorkloadRow[];
    const eligibility = await this.repository.findEvaluatorCandidates(
      workload.map((w) => Number(w.id)),
    );
    const byId = new Map(eligibility.map((c) => [c.userId, c]));

    const candidates: ReplenishmentCandidate[] = [];
    // En serie: cada comprobación consulta la base y no debe acaparar el pool.
    for (const person of workload) {
      const evaluatorId = Number(person.id);
      const candidate = byId.get(evaluatorId);
      const profiles = candidate?.profiles ?? [];
      const exclusionReason: CandidateExclusionReason | null =
        this.eligibility.omissionReason(candidate, null) ??
        (profiles.length === 0
          ? 'SIN_PERFIL_ACTIVO'
          : await findReplenishmentExclusion(
              { repository: this.repository, conflicts: this.conflicts },
              {
                protocolId,
                principalInvestigatorId,
                assignments,
                evaluatorId,
              },
            ));
      candidates.push({
        evaluatorId,
        fullName: person.fullName,
        profiles: profiles.map((p) => ({
          profileId: p.profileId,
          name: p.profileName,
          profile: toEvaluatorProfile(p.profileName),
        })),
        currentLoad: person.currentLoad,
        exclusionReason,
      });
    }
    return candidates;
  }
}
