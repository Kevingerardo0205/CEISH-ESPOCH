import { Logger } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import type {
  IInheritedEvaluatorsActivationPort,
  PendingActivationNotice,
} from '../../../reception/domain/ports/inherited-evaluators-activation.port';
import {
  SP_PLAZO_REVISION_OFICIO,
  SystemParamsService,
} from '../../../sistema/application/services/system-params.service';
import { toEvaluatorProfile } from '../../../../shared/enums/evaluator-enums';
import { toCalendarDateString } from '../../../../shared/services/deadline-calculator.service';
import { AssignmentStatus } from '../../domain/enums/assignment-status.enum';
import { computeReviewDeadline } from '../../domain/services/review-deadline';
import type { EvaluatorOmissionStage } from '../../infrastructure/database/entities/evaluator-inheritance.orm-entity';
import type {
  EvaluatorCandidateRow,
  IEvaluationRepository,
} from '../../domain/ports/evaluation.repository.port';
import { emitEvaluatorAssigned } from './assign-evaluators.use-case';
import type {
  EvaluatorAssignedNotice,
  IEventEmitter,
} from './assign-evaluators.use-case';
import type {
  InheritEvaluatorsUseCase,
  OmittedEvaluator,
} from './inherit-evaluators.use-case';

export type ActivateInheritedEvaluatorsRepository = Pick<
  IEvaluationRepository,
  | 'findEvaluatorCandidates'
  | 'findActiveConvocatoriaDeadline'
  | 'findEnrichmentInfo'
>;

/** Elegibilidad y aviso a la Secretaría de la herencia (RF-14.5). */
export type InheritedEvaluatorsRules = Pick<
  InheritEvaluatorsUseCase,
  'omissionReason' | 'notifyOmitted'
>;

interface InheritedRow {
  id: number;
  evaluador_id: number;
  perfil_id: number | null;
}

interface ActivatedRow extends InheritedRow {
  es_asignado_anexo_10: boolean | null;
}

const NOTHING_TO_SEND: PendingActivationNotice = {
  send: () => Promise.resolve(),
};

/**
 * TSK-015-N28-6b (spec-003 RF-14.12 v1.7.7): activa los evaluadores heredados (estado 5) de una
 * versión cuya recepción queda completa. Los elegibles pasan a 6 con fecha de asignación y plazo;
 * los demás, a 8, y su motivo queda en el registro de la herencia (TSK-015-N28-6c-1). No cambia el
 * estado del protocolo.
 */
export class ActivateInheritedEvaluatorsUseCase implements IInheritedEvaluatorsActivationPort {
  private readonly logger = new Logger(ActivateInheritedEvaluatorsUseCase.name);

  constructor(
    private readonly evaluationRepository: ActivateInheritedEvaluatorsRepository,
    private readonly inheritance: InheritedEvaluatorsRules,
    private readonly eventEmitter: IEventEmitter,
    private readonly systemParams: Pick<SystemParamsService, 'get'>,
  ) {}

  /**
   * `transaction` es el `EntityManager` de quien guarda la recepción. El bloqueo de las filas en 5
   * y el filtro por estado del UPDATE hacen que una segunda activación no cambie nada.
   */
  public async activate(
    transaction: unknown,
    params: {
      protocolId: number;
      versionId: number;
      protocolCode?: string | null;
    },
  ): Promise<PendingActivationNotice> {
    const manager = transaction as EntityManager;
    const { protocolId, versionId, protocolCode } = params;

    const inherited = await manager.query<InheritedRow[]>(
      `SELECT id, evaluador_id, perfil_id
         FROM evaluacion.asignaciones_evaluacion
        WHERE version_id = $1 AND estado_id = $2
        ORDER BY id
          FOR UPDATE`,
      [versionId, AssignmentStatus.SUGGESTED],
    );
    if (inherited.length === 0) return NOTHING_TO_SEND;

    // La elegibilidad se comprueba otra vez: pudo cambiar desde la copia.
    const candidates = await this.evaluationRepository.findEvaluatorCandidates(
      inherited.map((row) => Number(row.evaluador_id)),
    );
    const candidateById = new Map(candidates.map((c) => [c.userId, c]));
    const omitted: OmittedEvaluator[] = [];
    const archivedIds: number[] = [];
    for (const row of inherited) {
      const reason = this.inheritance.omissionReason(
        candidateById.get(Number(row.evaluador_id)),
        row.perfil_id,
      );
      if (reason) {
        omitted.push({ evaluatorId: Number(row.evaluador_id), reason });
        archivedIds.push(Number(row.id));
      }
    }
    if (archivedIds.length > 0) {
      await manager.query(
        `UPDATE evaluacion.asignaciones_evaluacion SET estado_id = $2
          WHERE id = ANY($1::int[])`,
        [archivedIds, AssignmentStatus.ARCHIVED],
      );
      // TSK-015-N28-6c-1: solo UPDATE; una versión sin historial sigue sin él y no se pisa
      // un motivo ya registrado.
      const stage: EvaluatorOmissionStage = 'ACTIVACION';
      await manager.query(
        `UPDATE evaluacion.herencia_evaluadores AS h
            SET motivo_omision = o.motivo, momento = $4
           FROM unnest($2::int[], $3::text[]) AS o(evaluador_id, motivo)
          WHERE h.version_id = $1 AND h.evaluador_id = o.evaluador_id
            AND h.motivo_omision IS NULL`,
        [
          versionId,
          omitted.map((o) => o.evaluatorId),
          omitted.map((o) => o.reason),
          stage,
        ],
      );
    }

    // NOW() es fijo dentro de la transacción: coincide con la fecha_asignacion del UPDATE.
    const [{ now }] = await manager.query<Array<{ now: Date }>>(
      'SELECT NOW() AS now',
    );
    const reviewBusinessDays = this.systemParams.get(SP_PLAZO_REVISION_OFICIO);
    const reviewDeadline = computeReviewDeadline(
      new Date(now),
      reviewBusinessDays,
    );
    // Como en la v1: fecha de entrega solo si la versión ya está en una convocatoria vigente.
    const convocatoriaDeadline =
      await this.evaluationRepository.findActiveConvocatoriaDeadline(versionId);
    const deadlineDate = convocatoriaDeadline
      ? toCalendarDateString(convocatoriaDeadline)
      : null;

    const [activated] = await manager.query<[ActivatedRow[], number]>(
      `UPDATE evaluacion.asignaciones_evaluacion
          SET estado_id = $3,
              fecha_asignacion = NOW(),
              fecha_limite_revision = $4,
              fecha_limite = $5,
              fecha_limite_ts = $6
        WHERE version_id = $1 AND estado_id = $2
        RETURNING id, evaluador_id, perfil_id, es_asignado_anexo_10`,
      [
        versionId,
        AssignmentStatus.SUGGESTED,
        AssignmentStatus.ASSIGNED,
        reviewDeadline,
        deadlineDate,
        convocatoriaDeadline,
      ],
    );

    const reviewDeadlineDate = toCalendarDateString(reviewDeadline);
    const notices = [...activated]
      .sort((a, b) => Number(a.id) - Number(b.id))
      .map((row): EvaluatorAssignedNotice => {
        const evaluatorProfile = this.profileOf(
          candidateById.get(Number(row.evaluador_id)),
          row.perfil_id,
        );
        return {
          assignmentId: Number(row.id),
          protocolId,
          evaluatorId: Number(row.evaluador_id),
          ...(evaluatorProfile ? { evaluatorProfile } : {}),
          isAssignedForAnnex10: row.es_asignado_anexo_10 ?? false,
          deadlineDate,
          reviewBusinessDays,
          reviewDeadlineDate,
        };
      });

    return {
      send: () => this.send({ protocolId, protocolCode }, notices, omitted),
    };
  }

  /** Perfil de la asignación entre los activos de la persona; sin `perfil_id`, ninguno. */
  private profileOf(
    candidate: EvaluatorCandidateRow | undefined,
    profileId: number | null,
  ): EvaluatorAssignedNotice['evaluatorProfile'] {
    const profile = candidate?.profiles.find((p) => p.profileId === profileId);
    return toEvaluatorProfile(profile?.profileName) ?? undefined;
  }

  /** Un evento por fila activada y, si hubo archivadas, el aviso a la Secretaría. No lanza. */
  private async send(
    protocol: { protocolId: number; protocolCode?: string | null },
    notices: EvaluatorAssignedNotice[],
    omitted: OmittedEvaluator[],
  ): Promise<void> {
    for (const notice of notices) {
      await emitEvaluatorAssigned(
        {
          evaluationRepository: this.evaluationRepository,
          eventEmitter: this.eventEmitter,
          logger: this.logger,
        },
        notice,
      );
    }
    await this.inheritance.notifyOmitted(protocol, omitted);
  }
}
