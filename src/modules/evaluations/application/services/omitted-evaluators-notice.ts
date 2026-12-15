import { Logger } from '@nestjs/common';
import { FindManyOptions, In } from 'typeorm';
import { UserOrmEntity } from '../../../auth/infrastructure/database/user.entity.orm';
import { RoleCode } from '../../../auth/domain/enums/role.enum';

/** Lectura de usuarios para los avisos a la Secretaría y a la Presidencia. */
export interface ISecretaryNoticeUsers {
  find(options: FindManyOptions<UserOrmEntity>): Promise<UserOrmEntity[]>;
}

export interface ISecretaryNoticeMailer {
  sendHtml(email: string, subject: string, html: string): Promise<void>;
}

export type OmittedEvaluatorReason =
  'USUARIO_INACTIVO' | 'SIN_ROL_EVALUADOR' | 'PERFIL_INACTIVO';

/** Evaluador que no pasa a la asignación nueva, con su motivo; `context` se agrega al ítem. */
export interface OmittedEvaluatorNoticeItem {
  evaluatorId: number;
  reason: OmittedEvaluatorReason;
  context?: string;
}

/** Textos del aviso; el HTML de `introHtml` y `closingHtml` ya viene escapado. */
export interface OmittedEvaluatorsNoticeContent {
  /** Prefijo de las líneas del log, p. ej. `[N28-6]`. */
  logTag: string;
  /** Línea `warn` que se registra antes de enviar. */
  logMessage: string;
  subject: string;
  introHtml: string;
  closingHtml: string;
}

const OMISSION_REASON_TEXT: Record<OmittedEvaluatorReason, string> = {
  USUARIO_INACTIVO: 'usuario inactivo o eliminado',
  SIN_ROL_EVALUADOR: 'sin el rol de evaluador vigente',
  PERFIL_INACTIVO: 'perfil de evaluación inactivo',
};

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Destinatarios de un aviso: usuarios activos con el rol, solo id y correo. */
export function activeUsersWithRole(
  role: RoleCode,
): FindManyOptions<UserOrmEntity> {
  return {
    where: { isActive: true, roles: { code: role } },
    relations: ['roles'],
    select: { id: true, institutionalEmail: true },
  };
}

/**
 * Aviso de evaluadores omitidos, solo a la Secretaría (TSK-015-N28-6a; compartido con
 * TSK-016-SG08c). Se llama después del commit: es best-effort y nunca lanza. La lista de
 * omitidos puede ir vacía (SG08c: informes sin revisores, descritos en `introHtml`).
 */
export async function sendOmittedEvaluatorsNotice(
  deps: {
    users: ISecretaryNoticeUsers;
    mailer: ISecretaryNoticeMailer;
    logger: Logger;
  },
  omitted: OmittedEvaluatorNoticeItem[],
  content: OmittedEvaluatorsNoticeContent,
): Promise<void> {
  const { users, mailer, logger } = deps;
  logger.warn(content.logMessage);
  try {
    const secretaries = await users.find(
      activeUsersWithRole(RoleCode.SECRETARIA),
    );
    if (secretaries.length === 0) {
      logger.warn(
        `${content.logTag} Sin usuarios con rol SECRETARIA para avisar de los evaluadores omitidos.`,
      );
      return;
    }
    let list = '';
    if (omitted.length > 0) {
      // withDeleted: un omitido puede estar eliminado y aun así hay que nombrarlo.
      const people = await users.find({
        where: { id: In(omitted.map((o) => o.evaluatorId)) },
        select: { id: true, fullName: true },
        withDeleted: true,
      });
      const nameById = new Map(people.map((p) => [p.id, p.fullName]));
      const items = omitted
        .map((o) => {
          const name = nameById.get(o.evaluatorId) ?? 'Sin nombre';
          const context = o.context ? ` (${escapeHtml(o.context)})` : '';
          return `<li>${escapeHtml(name)} (usuario ${o.evaluatorId}): ${OMISSION_REASON_TEXT[o.reason]}${context}</li>`;
        })
        .join('');
      list = `<ul>${items}</ul>`;
    }
    const html = content.introHtml + list + content.closingHtml;
    for (const secretary of secretaries) {
      await mailer
        .sendHtml(secretary.institutionalEmail, content.subject, html)
        .catch((err: unknown) =>
          logger.warn(
            `${content.logTag} Error al avisar a la Secretaría (usuario ${secretary.id}): ${err instanceof Error ? err.message : String(err)}`,
          ),
        );
    }
  } catch (err: unknown) {
    logger.warn(
      `${content.logTag} Error al preparar el aviso de evaluadores omitidos: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}
