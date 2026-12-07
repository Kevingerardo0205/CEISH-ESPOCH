import {
  BadRequestException,
  ConflictException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { EvaluationAssignmentEntity } from '../../domain/entities/evaluation-assignment.entity';
import {
  AssignableReviewType,
  EvaluatorCandidateInput,
  EvaluatorCompositionError,
  QuotaEvaluatorValidatorService,
} from '../../domain/services/quota-evaluator-validator.service';
import {
  EvaluatorProfile,
  toEvaluatorProfile,
} from '../../../../shared/enums/evaluator-enums';
import {
  AssignmentPreconditionFailure,
  EvaluatorCandidateRow,
  IEvaluationRepository,
} from '../../domain/ports/evaluation.repository.port';
import { toCalendarDateString } from '../../../../shared/services/deadline-calculator.service';
import { computeReviewDeadline } from '../../domain/services/review-deadline';
import {
  SP_PLAZO_REVISION_OFICIO,
  SystemParamsService,
} from '../../../sistema/application/services/system-params.service';
import type { ConflictOfInterestService } from '../services/conflict-of-interest.service';

/** Comando interno de asignación por la PRESIDENTE (TSK-002-N52). */
export interface AssignEvaluatorsCommand {
  protocolId: number | string;
  versionId?: number;
  reviewType: AssignableReviewType;
  evaluators: EvaluatorCandidateInput[];
  assignedByUserId: number;
}

export type AssignEvaluatorsRepository = Pick<
  IEvaluationRepository,
  | 'findEvaluatorCandidates'
  | 'createAssignmentsForActiveVersion'
  | 'findEnrichmentInfo'
  | 'findReplenishmentContext'
>;

export interface IEventEmitter {
  emit(event: string, payload: Record<string, unknown>): void;
}

/** Datos propios de la asignación en el evento `evaluator.assigned`. */
export interface EvaluatorAssignedNotice {
  assignmentId: number | string;
  protocolId: number;
  evaluatorId: number;
  /** Ausente solo en una asignación heredada sin `perfil_id` (spec-003 RF-14.12 v1.7.9). */
  evaluatorProfile?: EvaluatorProfile;
  isAssignedForAnnex10: boolean;
  deadlineDate: string | null;
  reviewBusinessDays: number;
  reviewDeadlineDate: string;
}

/**
 * Completa el aviso con el correo del evaluador y los datos del protocolo y emite
 * `evaluator.assigned`. Un fallo solo se registra: la asignación ya está guardada.
 */
export async function emitEvaluatorAssigned(
  deps: {
    evaluationRepository: Pick<IEvaluationRepository, 'findEnrichmentInfo'>;
    eventEmitter: IEventEmitter;
    logger: Logger;
  },
  notice: EvaluatorAssignedNotice,
): Promise<void> {
  const { evaluatorId, protocolId } = notice;
  const payload: Record<string, unknown> = { ...notice };

  try {
    const info = await deps.evaluationRepository.findEnrichmentInfo(
      evaluatorId,
      protocolId,
    );
    if (info) {
      payload.evaluatorEmail = info.evaluatorEmail;
      payload.evaluatorFullName = info.evaluatorFullName;
      payload.protocolCode = info.ceishCode;
      payload.protocolTitle = info.protocolTitle ?? null;
    }
  } catch (err: unknown) {
    deps.logger.warn(
      `[N17] Error al enriquecer evento evaluadorId=${evaluatorId}, protocolId=${protocolId}: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  try {
    deps.eventEmitter.emit('evaluator.assigned', payload);
  } catch (err: unknown) {
    deps.logger.error(
      `[N52] Error al emitir el oficio assignmentId=${String(notice.assignmentId)}: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

export const PRECONDITION_MESSAGES: Record<
  AssignmentPreconditionFailure,
  string
> = {
  PROTOCOL_NOT_FOUND: 'El protocolo no existe.',
  NO_ACTIVE_VERSION: 'El protocolo no tiene una versión activa para asignar.',
  VERSION_MISMATCH:
    'La versión indicada no es la versión activa del protocolo.',
  REPLENISHMENT_REQUIRED:
    'El protocolo está en una versión posterior a la primera; los evaluadores no se asignan por esta ruta. Use la reposición de evaluadores (POST /evaluations/protocols/:protocolId/replenishment).',
  RECEPTION_NOT_COMPLETE:
    'La recepción de la versión activa del protocolo no está completa.',
  TERMS_NOT_ACCEPTED:
    'El investigador aún no ha aceptado el sometimiento a los tiempos del CEISH.',
  ALREADY_ASSIGNED:
    'La versión activa del protocolo ya tiene evaluadores asignados.',
};

/** Id entero positivo (número o texto de dígitos); si no, 400. */
export function toPositiveInt(raw: number | string, message: string): number {
  const value =
    typeof raw === 'number'
      ? raw
      : /^\d+$/.test(String(raw).trim())
        ? parseInt(String(raw).trim(), 10)
        : NaN;
  if (!Number.isInteger(value) || value <= 0) {
    throw new BadRequestException(`${message}; se recibió "${String(raw)}".`);
  }
  return value;
}

/**
 * Elegibilidad para asignar (RF-12.1 d): la persona existe, está activa, tiene el rol EVALUADOR y
 * el perfil enviado. Devuelve el `perfilId` del catálogo; si no cumple, 400.
 */
export function resolveEligibleEvaluator(
  candidate: EvaluatorCandidateRow | undefined,
  evaluatorId: number,
  profile: EvaluatorProfile,
): { profileId: number } {
  if (!candidate) {
    throw new BadRequestException(
      `El evaluador con ID ${evaluatorId} no existe.`,
    );
  }
  if (!candidate.isActive) {
    throw new BadRequestException(
      `El evaluador con ID ${evaluatorId} no está activo.`,
    );
  }
  if (!candidate.hasEvaluatorRole) {
    throw new BadRequestException(
      `El usuario con ID ${evaluatorId} no tiene el rol EVALUADOR activo.`,
    );
  }
  const catalogProfile = candidate.profiles.find(
    (p) => toEvaluatorProfile(p.profileName) === profile,
  );
  if (!catalogProfile) {
    throw new BadRequestException(
      `El evaluador con ID ${evaluatorId} no tiene activo el perfil ${profile}.`,
    );
  }
  return { profileId: catalogProfile.profileId };
}

export class AssignEvaluatorsUseCase {
  private readonly logger = new Logger(AssignEvaluatorsUseCase.name);

  constructor(
    private readonly evaluationRepository: AssignEvaluatorsRepository,
    private readonly eventEmitter: IEventEmitter,
    private readonly systemParams: Pick<SystemParamsService, 'get'>,
    private readonly conflicts: Pick<
      ConflictOfInterestService,
      'checkConflict'
    >,
  ) {}

  /**
   * Asignación de evaluadores pares por la PRESIDENTE
   * [RF-12.1 a–e, RF-12.2a, RF-12.REV, RF-12.6, RF-12.7 c.1].
   */
  public async execute(
    command: AssignEvaluatorsCommand,
  ): Promise<EvaluationAssignmentEntity[]> {
    const protocolId = toPositiveInt(
      command.protocolId,
      'El ID del protocolo debe ser un entero positivo',
    );

    // 1. Composición por tipo de revisión (dominio puro) → 400
    try {
      QuotaEvaluatorValidatorService.validateComposition(
        command.reviewType,
        command.evaluators,
      );
    } catch (err: unknown) {
      if (err instanceof EvaluatorCompositionError) {
        throw new BadRequestException(err.message);
      }
      throw err;
    }

    // 2. Cada evaluador: activo, con rol EVALUADOR y con el perfil enviado → perfil_id del catálogo
    const items = command.evaluators.map((e) => ({
      evaluatorId: toPositiveInt(
        e.evaluatorId,
        'El ID del evaluador debe ser un entero positivo',
      ),
      profile: e.profile,
    }));
    const candidates = await this.evaluationRepository.findEvaluatorCandidates(
      items.map((i) => i.evaluatorId),
    );
    const candidateById = new Map(candidates.map((c) => [c.userId, c]));

    const resolved = items.map((item) => {
      const { profileId } = resolveEligibleEvaluator(
        candidateById.get(item.evaluatorId),
        item.evaluatorId,
        item.profile,
      );
      return {
        evaluatorId: item.evaluatorId,
        profile: item.profile,
        profileId,
        // RF-12.2a: Anexo 10 para todos menos Sociedad civil (sin sorteo)
        isAssignedForAnnex10: item.profile !== EvaluatorProfile.SOCIEDAD_CIVIL,
      };
    });

    // 3. Conflicto de interés (RF-14.16, TSK-015-DT14) → 409 sin crear asignaciones
    await this.rejectResearchTeamMembers(
      protocolId,
      resolved.map((r) => r.evaluatorId),
    );

    // 4. Comprobaciones del protocolo y guardado en una transacción con bloqueo
    const reviewBusinessDays = this.systemParams.get(SP_PLAZO_REVISION_OFICIO);
    const result =
      await this.evaluationRepository.createAssignmentsForActiveVersion({
        protocolId,
        expectedVersionId: command.versionId,
        reviewType: command.reviewType,
        assignedByUserId: command.assignedByUserId,
        evaluators: resolved.map((r) => ({
          evaluatorId: r.evaluatorId,
          profileId: r.profileId,
          isAssignedForAnnex10: r.isAssignedForAnnex10,
        })),
        computeReviewDeadline: (assignedAt: Date): Date =>
          computeReviewDeadline(assignedAt, reviewBusinessDays),
      });

    if (!result.ok) {
      const message = PRECONDITION_MESSAGES[result.reason];
      if (result.reason === 'PROTOCOL_NOT_FOUND') {
        throw new NotFoundException(message);
      }
      if (result.reason === 'VERSION_MISMATCH') {
        throw new BadRequestException(message);
      }
      throw new ConflictException(message);
    }

    const profileByEvaluator = new Map(
      resolved.map((r) => [r.evaluatorId, r.profile]),
    );
    const saved = result.assignments.map((orm) => {
      const profile = profileByEvaluator.get(Number(orm.evaluatorId));
      if (profile === undefined) {
        throw new Error(
          `No se encontró el perfil del evaluador con ID ${orm.evaluatorId}.`,
        );
      }
      return new EvaluationAssignmentEntity({
        id: orm.id,
        protocolId,
        evaluatorId: orm.evaluatorId,
        evaluatorProfile: profile,
        isAssignedForAnnex10: orm.isAssignedForAnnex10 ?? false,
        deadlineDate: orm.deadline ?? null,
        status: orm.statusId,
      });
    });

    // 5. Oficio al asignar, esté o no en convocatoria (RF-12.6). Un fallo no deshace la asignación.
    const reviewDeadlineDate = toCalendarDateString(result.reviewDeadline);
    for (const entity of saved) {
      await emitEvaluatorAssigned(
        {
          evaluationRepository: this.evaluationRepository,
          eventEmitter: this.eventEmitter,
          logger: this.logger,
        },
        {
          assignmentId: entity.id!,
          protocolId,
          evaluatorId: Number(entity.evaluatorId),
          evaluatorProfile: entity.evaluatorProfile,
          isAssignedForAnnex10: entity.isAssignedForAnnex10,
          deadlineDate: entity.deadlineDate,
          reviewBusinessDays,
          reviewDeadlineDate,
        },
      );
    }

    return saved;
  }

  /**
   * RF-14.16: rechaza a quien forma parte del equipo investigador del protocolo (conflicto crítico
   * de `checkConflict`) o es su investigador principal, aunque no tenga fila en el equipo. El
   * conflicto institucional no bloquea. Revisa a todos antes de responder.
   */
  private async rejectResearchTeamMembers(
    protocolId: number,
    evaluatorIds: number[],
  ): Promise<void> {
    const context =
      await this.evaluationRepository.findReplenishmentContext(protocolId);
    const principalInvestigatorId = context?.principalInvestigatorId ?? null;
    const inConflict: number[] = [];
    for (const evaluatorId of evaluatorIds) {
      const conflict = await this.conflicts.checkConflict(
        protocolId,
        evaluatorId,
      );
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
}
