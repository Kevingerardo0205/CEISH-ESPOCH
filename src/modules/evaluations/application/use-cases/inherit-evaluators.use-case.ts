import { Logger } from '@nestjs/common';
import { EntityManager, FindManyOptions, In } from 'typeorm';
import { AssignmentStatus } from '../../domain/enums/assignment-status.enum';
import { incompleteGroupPhrase } from '../../domain/services/replenishment-rules';
import type { EvaluatorGroup } from '../../domain/services/replenishment-rules';
import { IEvaluationRepository } from '../../domain/ports/evaluation.repository.port';
import type { EvaluatorCandidateRow } from '../../domain/ports/evaluation.repository.port';
import { EvaluationAssignmentOrmEntity } from '../../infrastructure/database/evaluation-assignment.entity.orm';
import { EvaluatorInheritanceOrmEntity } from '../../infrastructure/database/entities/evaluator-inheritance.orm-entity';
import { UserOrmEntity } from '../../../auth/infrastructure/database/user.entity.orm';
import { RoleCode } from '../../../auth/domain/enums/role.enum';

export type IInheritEvaluatorsRepository = Pick<
  IEvaluationRepository,
  'findEvaluatorCandidates'
>;

/** Lectura de usuarios para los avisos a la Secretaría y a la Presidencia. */
export interface ISecretaryNoticeUsers {
  find(options: FindManyOptions<UserOrmEntity>): Promise<UserOrmEntity[]>;
}

export interface ISecretaryNoticeMailer {
  sendHtml(email: string, subject: string, html: string): Promise<void>;
}

export type OmittedEvaluatorReason =
  'USUARIO_INACTIVO' | 'SIN_ROL_EVALUADOR' | 'PERFIL_INACTIVO';

/** Evaluador de la versión anterior que no pasa a la versión nueva (RF-14.5). */
export interface OmittedEvaluator {
  evaluatorId: number;
  reason: OmittedEvaluatorReason;
}

export interface InheritEvaluatorsResult {
  inherited: EvaluationAssignmentOrmEntity[];
  omitted: OmittedEvaluator[];
}

/** Piso de la copia (RF-14.15): por debajo de este número de heredados se avisa a la Presidencia. */
const FLOOR_MIN_INHERITED = 2;

const OMISSION_REASON_TEXT: Record<OmittedEvaluatorReason, string> = {
  USUARIO_INACTIVO: 'usuario inactivo o eliminado',
  SIN_ROL_EVALUADOR: 'sin el rol de evaluador vigente',
  PERFIL_INACTIVO: 'perfil de evaluación inactivo',
};

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * TSK-015-N28-6a (spec-003 RF-14.5 v1.7.7): copia a la versión nueva las asignaciones de la versión
 * anterior, en estado 5 («heredada, pendiente de activación»), sin plazo ni aviso al evaluador.
 * TSK-015-N28-6c-1 (RF-14.15): registra cada evaluador de origen y, si se omite, el motivo.
 */
export class InheritEvaluatorsUseCase {
  private readonly logger = new Logger(InheritEvaluatorsUseCase.name);

  constructor(
    private readonly evaluationRepository: IInheritEvaluatorsRepository,
    private readonly users: ISecretaryNoticeUsers,
    private readonly mailer: ISecretaryNoticeMailer,
  ) {}

  /**
   * Se ejecuta dentro de la transacción que crea la versión: lee y escribe con ese `manager`.
   * Origen: estados 6 y 7, una fila por evaluador (la de `id` mayor). No hay número mínimo.
   */
  public async execute(
    manager: EntityManager,
    params: { previousVersionId: number; newVersionId: number },
  ): Promise<InheritEvaluatorsResult> {
    const sources = await manager.find(EvaluationAssignmentOrmEntity, {
      where: {
        versionId: params.previousVersionId,
        statusId: In([AssignmentStatus.ASSIGNED, AssignmentStatus.COMPLETED]),
      },
      order: { id: 'DESC' },
    });

    const latestByEvaluator = new Map<number, EvaluationAssignmentOrmEntity>();
    for (const source of sources) {
      if (!latestByEvaluator.has(source.evaluatorId)) {
        latestByEvaluator.set(source.evaluatorId, source);
      }
    }
    const unique = [...latestByEvaluator.values()].sort((a, b) => a.id - b.id);
    if (unique.length === 0) return { inherited: [], omitted: [] };

    const candidates = await this.evaluationRepository.findEvaluatorCandidates(
      unique.map((source) => source.evaluatorId),
    );
    const candidateById = new Map(candidates.map((c) => [c.userId, c]));

    const rows: EvaluationAssignmentOrmEntity[] = [];
    const omitted: OmittedEvaluator[] = [];
    const history: EvaluatorInheritanceOrmEntity[] = [];
    for (const source of unique) {
      const reason = this.omissionReason(
        candidateById.get(source.evaluatorId),
        source.profileId,
      );
      history.push(
        manager.create(EvaluatorInheritanceOrmEntity, {
          versionId: params.newVersionId,
          evaluatorId: source.evaluatorId,
          sourceAssignmentId: source.id,
          profileId: source.profileId ?? null,
          omissionReason: reason,
          omissionStage: reason ? 'COPIA' : null,
        }),
      );
      if (reason) {
        omitted.push({ evaluatorId: source.evaluatorId, reason });
        continue;
      }
      rows.push(
        manager.create(EvaluationAssignmentOrmEntity, {
          versionId: params.newVersionId,
          evaluatorId: source.evaluatorId,
          profileId: source.profileId,
          modalityId: source.modalityId,
          statusId: AssignmentStatus.SUGGESTED,
          isAssignedForAnnex10: false,
          deadline: null,
          deadlineTimestamp: null,
          reviewDeadline: null,
        }),
      );
    }

    // También cuando no se copia a nadie: los omitidos solo quedan aquí.
    await manager.save(EvaluatorInheritanceOrmEntity, history);

    const inherited =
      rows.length > 0
        ? await manager.save(EvaluationAssignmentOrmEntity, rows)
        : [];
    return { inherited, omitted };
  }

  /**
   * Aviso de omitidos, solo a la Secretaría. Se llama después del commit: es best-effort y nunca
   * lanza, así que un fallo de correo no revierte nada ni cambia la respuesta.
   */
  public async notifyOmitted(
    protocol: { protocolId: number; protocolCode?: string | null },
    omitted: OmittedEvaluator[],
  ): Promise<void> {
    if (omitted.length === 0) return;
    const code = protocol.protocolCode || 'S/C';
    this.logger.warn(
      `[N28-6] Protocolo ${protocol.protocolId} (${code}): evaluadores omitidos en la herencia: ${omitted
        .map((o) => `usuario ${o.evaluatorId} (${o.reason})`)
        .join(', ')}`,
    );
    try {
      const secretaries = await this.users.find(
        this.activeUsersWithRole(RoleCode.SECRETARIA),
      );
      if (secretaries.length === 0) {
        this.logger.warn(
          '[N28-6] Sin usuarios con rol SECRETARIA para avisar de los evaluadores omitidos.',
        );
        return;
      }
      // withDeleted: un omitido puede estar eliminado y aun así hay que nombrarlo.
      const people = await this.users.find({
        where: { id: In(omitted.map((o) => o.evaluatorId)) },
        select: { id: true, fullName: true },
        withDeleted: true,
      });
      const nameById = new Map(people.map((p) => [p.id, p.fullName]));
      const items = omitted
        .map((o) => {
          const name = nameById.get(o.evaluatorId) ?? 'Sin nombre';
          return `<li>${escapeHtml(name)} (usuario ${o.evaluatorId}): ${OMISSION_REASON_TEXT[o.reason]}</li>`;
        })
        .join('');
      const subject = `CEISH: evaluadores omitidos en la nueva versión del protocolo ${code}`;
      const html =
        `<p>En la herencia de evaluadores de la nueva versión del protocolo <b>${escapeHtml(code)}</b> no se asignó a:</p>` +
        `<ul>${items}</ul>` +
        '<p>Consulte a la Presidencia el reemplazo: la Presidencia lo designa y lo registra.</p>';
      for (const secretary of secretaries) {
        await this.mailer
          .sendHtml(secretary.institutionalEmail, subject, html)
          .catch((err: unknown) =>
            this.logger.warn(
              `[N28-6] Error al avisar a la Secretaría (usuario ${secretary.id}): ${err instanceof Error ? err.message : String(err)}`,
            ),
          );
      }
    } catch (err: unknown) {
      this.logger.warn(
        `[N28-6] Error al preparar el aviso de evaluadores omitidos: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  /**
   * TSK-015-N28-6c-2 (RF-14.12): aviso «falta completar evaluadores», solo a la Presidencia. Se
   * llama después del commit: es best-effort y nunca lanza.
   */
  public async notifyIncompleteGroup(
    protocol: { protocolId: number; protocolCode?: string | null },
    group: EvaluatorGroup,
  ): Promise<void> {
    const code = protocol.protocolCode || 'S/C';
    const phrase = incompleteGroupPhrase(group);
    this.logger.warn(
      `[N28-6c] Protocolo ${protocol.protocolId} (${code}): ${phrase}`,
    );
    try {
      const presidents = await this.users.find(
        this.activeUsersWithRole(RoleCode.PRESIDENTE),
      );
      if (presidents.length === 0) {
        this.logger.warn(
          '[N28-6c] Sin usuarios con rol PRESIDENTE para avisar del grupo incompleto.',
        );
        return;
      }
      const subject = `CEISH: falta completar evaluadores del protocolo ${code}`;
      const html = `<p>La nueva versión del protocolo <b>${escapeHtml(code)}</b> no se activó: ${phrase}.</p>`;
      for (const president of presidents) {
        await this.mailer
          .sendHtml(president.institutionalEmail, subject, html)
          .catch((err: unknown) =>
            this.logger.warn(
              `[N28-6c] Error al avisar a la Presidencia (usuario ${president.id}): ${err instanceof Error ? err.message : String(err)}`,
            ),
          );
      }
    } catch (err: unknown) {
      this.logger.warn(
        `[N28-6c] Error al preparar el aviso de grupo incompleto: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  /**
   * TSK-015-N28-6c-3b (spec-003 RF-14.15, «Aviso del piso»): aviso «pocos evaluadores heredados», solo
   * a la Presidencia, cuando la copia deja menos de 2 evaluadores en estado 5. Una vez por copia; se
   * llama después del commit del llamador. Best-effort: nunca lanza.
   */
  public async notifyFloor(
    protocol: { protocolId: number; protocolCode?: string | null },
    versionNumber: number,
    inheritedCount: number,
  ): Promise<void> {
    if (inheritedCount >= FLOOR_MIN_INHERITED) return;
    const code = protocol.protocolCode || 'S/C';
    this.logger.warn(
      `[N28-6c-3b] Protocolo ${protocol.protocolId} (${code}) versión ${versionNumber}: ${inheritedCount} evaluador(es) heredado(s), por debajo del mínimo de ${FLOOR_MIN_INHERITED}.`,
    );
    try {
      const presidents = await this.users.find(
        this.activeUsersWithRole(RoleCode.PRESIDENTE),
      );
      if (presidents.length === 0) {
        this.logger.warn(
          '[N28-6c-3b] Sin usuarios con rol PRESIDENTE para avisar del piso de evaluadores.',
        );
        return;
      }
      const subject = `CEISH: pocos evaluadores heredados en la nueva versión del protocolo ${code}`;
      const html =
        `<p>La versión ${versionNumber} del protocolo <b>${escapeHtml(code)}</b> quedó con ${inheritedCount} evaluador(es) heredado(s), por debajo del mínimo de ${FLOOR_MIN_INHERITED}. ` +
        'Revise la asignación antes de activar la convocatoria.</p>';
      for (const president of presidents) {
        await this.mailer
          .sendHtml(president.institutionalEmail, subject, html)
          .catch((err: unknown) =>
            this.logger.warn(
              `[N28-6c-3b] Error al avisar a la Presidencia (usuario ${president.id}): ${err instanceof Error ? err.message : String(err)}`,
            ),
          );
      }
    } catch (err: unknown) {
      this.logger.warn(
        `[N28-6c-3b] Error al preparar el aviso del piso de evaluadores: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  /** Destinatarios de un aviso: usuarios activos con el rol, solo id y correo. */
  private activeUsersWithRole(role: RoleCode): FindManyOptions<UserOrmEntity> {
    return {
      where: { isActive: true, roles: { code: role } },
      relations: ['roles'],
      select: { id: true, institutionalEmail: true },
    };
  }

  /**
   * Elegibilidad de RF-14.5, la misma al copiar y al activar (N28-6b): motivo de omisión o null.
   * Sin `profileId` en la asignación, se decide solo por la persona.
   */
  public omissionReason(
    candidate: EvaluatorCandidateRow | undefined,
    profileId: number | null | undefined,
  ): OmittedEvaluatorReason | null {
    if (!candidate?.isActive) return 'USUARIO_INACTIVO';
    if (!candidate.hasEvaluatorRole) return 'SIN_ROL_EVALUADOR';
    if (
      profileId != null &&
      !candidate.profiles.some((p) => p.profileId === profileId)
    ) {
      return 'PERFIL_INACTIVO';
    }
    return null;
  }
}
