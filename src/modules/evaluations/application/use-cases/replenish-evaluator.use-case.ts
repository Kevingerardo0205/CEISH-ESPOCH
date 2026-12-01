import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { EntityManager } from 'typeorm';
import {
  EvaluatorProfile,
  toEvaluatorProfile,
} from '../../../../shared/enums/evaluator-enums';
import { ProtocolStatus } from '../../../protocols/domain/enums/protocol-status.enum';
import {
  ACTIVE_ASSIGNMENT_STATES,
  AssignmentStatus,
} from '../../domain/enums/assignment-status.enum';
import { COMPOSITION_MESSAGES } from '../../domain/services/quota-evaluator-validator.service';
import type { MissingComposition } from '../../domain/services/quota-evaluator-validator.service';
import {
  evaluateGroup,
  incompleteGroupPhrase,
  isVersionActivated,
  replenishmentRejection,
} from '../../domain/services/replenishment-rules';
import type {
  DeclarationRejection,
  EvaluatorGroup,
  ReplenishmentRejection,
} from '../../domain/services/replenishment-rules';
import type { IEvaluationRepository } from '../../domain/ports/evaluation.repository.port';
import type { EvaluationAssignmentOrmEntity } from '../../infrastructure/database/evaluation-assignment.entity.orm';
import type { ConflictOfInterestService } from '../services/conflict-of-interest.service';
import {
  PRECONDITION_MESSAGES,
  resolveEligibleEvaluator,
  toPositiveInt,
} from './assign-evaluators.use-case';
import type {
  ActivateInheritedEvaluatorsUseCase,
  ActivationAttempt,
} from './activate-inherited-evaluators.use-case';
import type { InheritEvaluatorsUseCase } from './inherit-evaluators.use-case';

/** Acción de la fila de auditoría que se guarda dentro de la transacción de la declaración. */
export const GROUP_DECLARED_AUDIT_ACTION = 'EVALUATOR_GROUP_DECLARED';

export const REPLENISHMENT_MESSAGES = {
  mixedForms: 'Envíe una persona o la declaración de grupo completo, no ambas.',
  firstVersion:
    'La reposición solo aplica a una versión posterior a la primera.',
  activated:
    'La versión ya está activada y no admite reposición ni declaración.',
  scheduled:
    'La versión ya está en una convocatoria y no admite reposición ni declaración.',
  tooFew: 'Se necesitan al menos 2 evaluadores elegibles.',
  completeWaiting:
    'Grupo completo; se activará cuando la recepción esté completa.',
} as const;

export type ReplenishmentExclusion =
  'YA_ASIGNADO' | 'CONFLICTO_INTERES' | 'EQUIPO_INVESTIGADOR';

export const EXCLUSION_MESSAGES: Record<ReplenishmentExclusion, string> = {
  YA_ASIGNADO: 'La persona ya está asignada en esta versión.',
  CONFLICTO_INTERES:
    'La persona tiene una reasignación por conflicto de interés en este protocolo.',
  EQUIPO_INVESTIGADOR:
    'La persona forma parte del equipo investigador del protocolo.',
};

/**
 * Exclusiones de P5 (RF-14.15), en este orden: fila activa en la versión; reasignación por conflicto
 * de interés en cualquier versión; equipo investigador, incluido el investigador principal. El
 * conflicto institucional no excluye. La usan la reposición y la consulta de candidatos.
 */
export async function findReplenishmentExclusion(
  deps: {
    repository: Pick<IEvaluationRepository, 'hasAssignmentInProtocol'>;
    conflicts: Pick<ConflictOfInterestService, 'checkConflict'>;
  },
  params: {
    protocolId: number;
    principalInvestigatorId: number | null;
    assignments: EvaluationAssignmentOrmEntity[];
    evaluatorId: number;
  },
  transaction?: unknown,
): Promise<ReplenishmentExclusion | null> {
  const { protocolId, evaluatorId } = params;
  const assigned = params.assignments.some(
    (a) =>
      Number(a.evaluatorId) === evaluatorId &&
      ACTIVE_ASSIGNMENT_STATES.some((state) => +state === Number(a.statusId)),
  );
  if (assigned) return 'YA_ASIGNADO';
  const hasConflictReassignment = await deps.repository.hasAssignmentInProtocol(
    protocolId,
    evaluatorId,
    AssignmentStatus.REASIGNED_COI,
    transaction,
  );
  if (hasConflictReassignment) return 'CONFLICTO_INTERES';
  if (params.principalInvestigatorId === evaluatorId) {
    return 'EQUIPO_INVESTIGADOR';
  }
  const conflict = await deps.conflicts.checkConflict(
    protocolId,
    evaluatorId,
    undefined,
    transaction as EntityManager | undefined,
  );
  return conflict.hasConflict && conflict.critical
    ? 'EQUIPO_INVESTIGADOR'
    : null;
}

/**
 * Filas en 5, 6 y 7 que cuentan para el grupo y el cupo: solo las elegibles de RF-14.5 (spec-003
 * RF-14.15 v1.7.17). Las demás siguen en la versión hasta el intento de activación, que las archiva.
 * La usan la reposición y la consulta de estado.
 */
export async function findEligibleActiveRows(
  deps: {
    repository: Pick<IEvaluationRepository, 'findEvaluatorCandidates'>;
    eligibility: Pick<InheritEvaluatorsUseCase, 'omissionReason'>;
  },
  assignments: EvaluationAssignmentOrmEntity[],
  transaction?: unknown,
): Promise<EvaluationAssignmentOrmEntity[]> {
  const active = assignments.filter((a) =>
    ACTIVE_ASSIGNMENT_STATES.some((state) => +state === Number(a.statusId)),
  );
  const candidates = await deps.repository.findEvaluatorCandidates(
    active.map((a) => Number(a.evaluatorId)),
    transaction,
  );
  const byId = new Map(candidates.map((c) => [c.userId, c]));
  return active.filter(
    (a) =>
      deps.eligibility.omissionReason(
        byId.get(Number(a.evaluatorId)),
        a.profileId,
      ) === null,
  );
}

export interface ReplenishEvaluatorCommand {
  protocolId: number;
  versionId?: number;
  evaluatorId?: number | string;
  profile?: EvaluatorProfile;
  declareComplete?: boolean;
  reason?: string;
  userId: number;
  ipAddress?: string;
}

interface ReplenishmentOutcome {
  protocolId: number;
  versionId: number;
  versionNumber: number;
  activated: boolean;
  /** Filas elegibles de la versión en 5, 6 y 7 tras la operación. */
  activeCount: number;
  /** Meta: evaluadores de la versión 1. */
  goal: number;
  /** El mayor entre la meta y 2. */
  required: number;
  warnings: string[];
}

export interface ReplacementResult extends ReplenishmentOutcome {
  assignmentId: number;
  evaluatorId: number;
  profile: EvaluatorProfile;
  statusId: number;
}

export interface DeclarationResult extends ReplenishmentOutcome {
  declaredComplete: true;
}

export type ReplenishEvaluatorRepository = Pick<
  IEvaluationRepository,
  | 'runInTransaction'
  | 'findReplenishmentContext'
  | 'findAssignmentsByVersionId'
  | 'isVersionScheduled'
  | 'findEvaluatorCandidates'
  | 'hasAssignmentInProtocol'
  | 'countOriginEvaluators'
  | 'saveAssignment'
  | 'saveAuditEntry'
>;

/** Versión vigente ya comprobada: mayor que 1, sin activar y sin agendar. */
interface OpenVersion {
  protocolId: number;
  protocolCode: string | null;
  principalInvestigatorId: number | null;
  versionId: number;
  versionNumber: number;
  receptionComplete: boolean;
  assignments: EvaluationAssignmentOrmEntity[];
}

interface Committed<T> {
  result: T;
  attempt: ActivationAttempt | null;
}

/**
 * TSK-015-N28-6c-2 (spec-003 RF-14.15): la Presidencia completa el grupo de una versión mayor que 1
 * antes de activarla, reponiendo una persona o declarando completo el grupo. Todo se comprueba y se
 * escribe en una transacción que bloquea el protocolo y la recepción; los avisos salen después.
 */
export class ReplenishEvaluatorUseCase {
  constructor(
    private readonly repository: ReplenishEvaluatorRepository,
    private readonly activation: Pick<
      ActivateInheritedEvaluatorsUseCase,
      'attempt'
    >,
    private readonly conflicts: Pick<
      ConflictOfInterestService,
      'checkConflict'
    >,
    private readonly eligibility: Pick<
      InheritEvaluatorsUseCase,
      'omissionReason'
    >,
  ) {}

  public async execute(
    command: ReplenishEvaluatorCommand,
  ): Promise<ReplacementResult | DeclarationResult> {
    const declaring = command.declareComplete !== undefined;
    const mixed = declaring
      ? command.evaluatorId !== undefined || command.profile !== undefined
      : command.reason !== undefined;
    if (mixed) {
      throw new BadRequestException(REPLENISHMENT_MESSAGES.mixedForms);
    }

    const { result, attempt } = await this.repository.runInTransaction(
      async (
        transaction,
      ): Promise<Committed<ReplacementResult | DeclarationResult>> => {
        const version = await this.openVersion(transaction, command);
        return declaring
          ? this.declare(transaction, command, version)
          : this.replace(transaction, command, version);
      },
    );
    await attempt?.send();
    return result;
  }

  private async openVersion(
    transaction: unknown,
    command: ReplenishEvaluatorCommand,
  ): Promise<OpenVersion> {
    const context = await this.repository.findReplenishmentContext(
      command.protocolId,
      transaction,
    );
    if (!context) {
      throw new NotFoundException(PRECONDITION_MESSAGES.PROTOCOL_NOT_FOUND);
    }
    const { versionId } = context;
    if (versionId === null) {
      throw new ConflictException(PRECONDITION_MESSAGES.NO_ACTIVE_VERSION);
    }
    if (
      command.versionId !== undefined &&
      Number(command.versionId) !== versionId
    ) {
      throw new BadRequestException(PRECONDITION_MESSAGES.VERSION_MISMATCH);
    }
    const versionNumber = context.versionNumber ?? 1;
    if (versionNumber <= 1) {
      throw new ConflictException(REPLENISHMENT_MESSAGES.firstVersion);
    }
    const assignments = await this.repository.findAssignmentsByVersionId(
      versionId,
      transaction,
    );
    if (isVersionActivated(assignments.map((a) => Number(a.statusId)))) {
      throw new ConflictException(REPLENISHMENT_MESSAGES.activated);
    }
    if (await this.repository.isVersionScheduled(versionId, transaction)) {
      throw new ConflictException(REPLENISHMENT_MESSAGES.scheduled);
    }
    return {
      protocolId: command.protocolId,
      protocolCode: context.protocolCode,
      principalInvestigatorId: context.principalInvestigatorId,
      versionId,
      versionNumber,
      receptionComplete:
        context.receptionStatusId === Number(ProtocolStatus.COMPLETO),
      assignments,
    };
  }

  /** La fila nace en 5, sin fechas; con la recepción completa se intenta activar el grupo. */
  private async replace(
    transaction: unknown,
    command: ReplenishEvaluatorCommand,
    version: OpenVersion,
  ): Promise<Committed<ReplacementResult>> {
    const { profile } = command;
    if (command.evaluatorId === undefined || profile === undefined) {
      throw new BadRequestException(
        'El evaluador y su perfil son obligatorios.',
      );
    }
    const evaluatorId = toPositiveInt(
      command.evaluatorId,
      'El ID del evaluador debe ser un entero positivo',
    );
    const [candidate] = await this.repository.findEvaluatorCandidates(
      [evaluatorId],
      transaction,
    );
    const { profileId } = resolveEligibleEvaluator(
      candidate,
      evaluatorId,
      profile,
    );
    const exclusion = await findReplenishmentExclusion(
      { repository: this.repository, conflicts: this.conflicts },
      { ...version, evaluatorId },
      transaction,
    );
    if (exclusion) {
      throw new ConflictException(EXCLUSION_MESSAGES[exclusion]);
    }

    const goal = await this.repository.countOriginEvaluators(
      version.protocolId,
      transaction,
    );
    const eligible = await findEligibleActiveRows(
      { repository: this.repository, eligibility: this.eligibility },
      version.assignments,
      transaction,
    );
    const occupied = eligible.map((a) => toEvaluatorProfile(a.profile?.name));
    const rejection = replenishmentRejection(occupied, profile, goal);
    if (rejection) {
      throw new ConflictException(this.replenishmentMessage(rejection));
    }

    const saved = await this.repository.saveAssignment(
      {
        versionId: version.versionId,
        evaluatorId,
        profileId,
        statusId: AssignmentStatus.SUGGESTED,
        isAssignedForAnnex10: false,
        assignedByUserId: command.userId,
        deadline: null,
        deadlineTimestamp: null,
        reviewDeadline: null,
      },
      transaction,
    );
    const attempt = version.receptionComplete
      ? await this.attemptActivation(transaction, version, false)
      : null;
    const group: EvaluatorGroup =
      attempt?.group ?? evaluateGroup([...occupied, profile], goal);
    const activated = attempt?.activated ?? false;

    return {
      attempt,
      result: {
        assignmentId: Number(saved.id),
        protocolId: version.protocolId,
        versionId: version.versionId,
        versionNumber: version.versionNumber,
        evaluatorId,
        profile,
        statusId: activated
          ? AssignmentStatus.ASSIGNED
          : AssignmentStatus.SUGGESTED,
        activated,
        activeCount: group.count,
        goal,
        required: group.required,
        warnings: activated ? [] : [this.waitingWarning(group)],
      },
    };
  }

  /** Por qué la versión sigue sin activar: falta grupo, o está completo y falta la recepción. */
  private waitingWarning(group: EvaluatorGroup): string {
    return group.complete
      ? REPLENISHMENT_MESSAGES.completeWaiting
      : incompleteGroupPhrase(group);
  }

  /**
   * Salida «continuar con 2 o más»: activa en la misma transacción y guarda el motivo en la
   * auditoría. Un rechazo revierte todo, también el archivado de no elegibles.
   */
  private async declare(
    transaction: unknown,
    command: ReplenishEvaluatorCommand,
    version: OpenVersion,
  ): Promise<Committed<DeclarationResult>> {
    if (!version.receptionComplete) {
      throw new ConflictException(PRECONDITION_MESSAGES.RECEPTION_NOT_COMPLETE);
    }
    const attempt = await this.attemptActivation(transaction, version, true);
    if (attempt.declarationRejection) {
      throw new ConflictException(
        this.declarationMessage(attempt.declarationRejection),
      );
    }
    const outcome: DeclarationResult = {
      protocolId: version.protocolId,
      versionId: version.versionId,
      versionNumber: version.versionNumber,
      declaredComplete: true,
      activated: attempt.activated,
      activeCount: attempt.group.count,
      goal: attempt.goal,
      required: attempt.group.required,
      warnings: [],
    };
    await this.repository.saveAuditEntry(
      {
        userId: command.userId,
        action: GROUP_DECLARED_AUDIT_ACTION,
        recordId: version.protocolId,
        ipAddress: command.ipAddress,
        newData: {
          protocolId: version.protocolId,
          versionId: version.versionId,
          versionNumber: version.versionNumber,
          reason: command.reason?.trim(),
          activeCount: outcome.activeCount,
          goal: outcome.goal,
          required: outcome.required,
        },
      },
      transaction,
    );
    return { attempt, result: outcome };
  }

  private async attemptActivation(
    transaction: unknown,
    version: OpenVersion,
    declaration: boolean,
  ): Promise<ActivationAttempt> {
    const attempt = await this.activation.attempt(transaction, {
      protocolId: version.protocolId,
      versionId: version.versionId,
      protocolCode: version.protocolCode,
      // El aviso de grupo incompleto sale solo al completarse la recepción.
      becameComplete: false,
      declaration,
    });
    if (!attempt) {
      throw new ConflictException(REPLENISHMENT_MESSAGES.activated);
    }
    return attempt;
  }

  private replenishmentMessage(rejection: ReplenishmentRejection): string {
    if (rejection.reason === 'CAP_REACHED') {
      return `El grupo ya alcanzó el máximo de ${rejection.cap} evaluadores.`;
    }
    if (rejection.reason === 'EXTRA_WRONG_TYPE') {
      const types: Record<MissingComposition, string> = {
        SOCIEDAD_CIVIL: 'de Sociedad civil',
        NO_SOCIEDAD_CIVIL: 'que no sea de Sociedad civil',
      };
      return `Con el máximo alcanzado solo se admite una persona ${types[rejection.missing]}.`;
    }
    return COMPOSITION_MESSAGES[rejection.missing];
  }

  private declarationMessage(rejection: DeclarationRejection): string {
    if (rejection.reason === 'TOO_FEW') return REPLENISHMENT_MESSAGES.tooFew;
    if (rejection.reason === 'COMPOSITION') {
      return COMPOSITION_MESSAGES[rejection.missing];
    }
    return `El grupo ya alcanza lo requerido (${rejection.required}); no corresponde la declaración.`;
  }
}
