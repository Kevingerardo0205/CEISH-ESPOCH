import {
  Injectable,
  Inject,
  BadRequestException,
  ConflictException,
  NotFoundException,
  Logger,
} from '@nestjs/common';
import type {
  CreateMeetingParams,
  IMeetingRepositoryPort,
  AssignedEvaluatorInfo,
  ReviewDeadlinePendingVersion,
  VersionEvaluatorGroup,
  FollowUpReportInfo,
} from '../../domain/ports/meeting-repository.port';
import type { IEvaluationRepository } from '../../domain/ports/evaluation.repository.port';
import type { InheritEvaluatorsUseCase } from '../use-cases/inherit-evaluators.use-case';
import {
  escapeHtml,
  sendOmittedEvaluatorsNotice,
} from './omitted-evaluators-notice';
import type {
  ISecretaryNoticeUsers,
  OmittedEvaluatorReason,
} from './omitted-evaluators-notice';
import {
  MIN_ASSIGNED_EVALUATORS,
  QuotaEvaluatorValidatorService,
} from '../../domain/services/quota-evaluator-validator.service';
import { MISSING_COMPOSITION_PHRASES } from '../../domain/services/replenishment-rules';
import { toEvaluatorProfile } from '../../../../shared/enums/evaluator-enums';
import type { MeetingEntity } from '../../domain/entities/meeting.entity';
import type { IMeetingPdfGeneratorPort } from '../../domain/ports/meeting-pdf-generator.port';
import {
  CalculateMeetingDatesService,
  type ProtocolNormativeSnapshot,
} from './calculate-meeting-dates.service';
import { MeetingDatesValueObject } from '../../domain/value-objects/meeting-dates.vo';
import { ENTREGA_EVALUACION_HORA_CORTE } from '../../../../shared/deadlines/deadline-rules';
import { meetingPdfUrl } from '../../../../shared/utils/meeting-pdf-url.helper';
import { IEmailServicePort } from '../../../notifications/domain/ports/email.service.port';
import { IUserRepository } from '../../../auth/domain/ports/user.repository.port';
import { RoleCode } from '../../../auth/domain/enums/role.enum';
import {
  toCalendarDateString,
  toDayMonthYear,
} from '../../../../shared/services/deadline-calculator.service';

/** Una línea del 409 PLAZO_EVALUACION_NO_VENCIDO por versión (RF-12.7 c.2, TSK-002-N57). */
function describeReviewDeadlinePending(
  version: ReviewDeadlinePendingVersion,
): string {
  if (!version.hasActiveAssignments) {
    return `El protocolo ${version.protocolCode} no tiene evaluadores asignados; no se puede agendar.`;
  }
  if (!version.reviewDeadline) {
    return `El protocolo ${version.protocolCode} no tiene fecha límite del plazo de evaluación; no se puede agendar.`;
  }
  const deadline = toDayMonthYear(toCalendarDateString(version.reviewDeadline));
  return `El plazo de evaluación de los pares vence el ${deadline} (hora de Ecuador); el protocolo ${version.protocolCode} se podrá agendar desde el día siguiente.`;
}

/**
 * Una línea del 409 GRUPO_EVALUADORES_INCOMPLETO por versión mayor que 1 (TSK-015-N28-6c-3,
 * spec-003 RF-14.15), o null si cumple: al menos 2 asignaciones en 6 o 7 y la composición de
 * RF-12.1 c. Una fila sin perfil cuenta como persona y no como Sociedad civil. No promete
 * reposición: una versión que llega aquí ya está activada.
 */
function describeEvaluatorGroupShortfall(
  group: VersionEvaluatorGroup,
): string | null {
  const subject = `El protocolo ${group.protocolCode} (versión ${group.versionNumber})`;
  const sentences: string[] = [];
  if (group.profileNames.length < MIN_ASSIGNED_EVALUATORS) {
    sentences.push(
      `${subject} tiene ${group.profileNames.length} evaluador(es) con asignación vigente; se requieren al menos ${MIN_ASSIGNED_EVALUATORS} para agendarlo.`,
    );
  }
  const missing = QuotaEvaluatorValidatorService.missingComposition(
    group.profileNames.map((name) => toEvaluatorProfile(name)),
  );
  if (missing) {
    sentences.push(
      `${subject} no cumple la composición de evaluadores: ${MISSING_COMPOSITION_PHRASES[missing]}.`,
    );
  }
  return sentences.length > 0 ? sentences.join(' ') : null;
}

interface IEvaluatorEventEmitter {
  emit(event: string, payload: Record<string, unknown>): void;
}

/**
 * TSK-016-SG08c: dependencias de los revisores de informes de seguimiento: estado de los
 * evaluadores, la regla de elegibilidad de la herencia (`omissionReason`) y los usuarios de la
 * Secretaría para el aviso.
 */
export interface IFollowUpReviewerSupport {
  candidates: Pick<IEvaluationRepository, 'findEvaluatorCandidates'>;
  eligibility: Pick<InheritEvaluatorsUseCase, 'omissionReason'>;
  users: ISecretaryNoticeUsers;
}

/** TSK-016-SG08c: informes con sus revisores elegibles y los omitidos. */
interface ResolvedFollowUpReviewers {
  infos: FollowUpReportInfo[];
  omitted: OmittedInformeReviewer[];
}

/** TSK-016-SG08c: revisor omitido de un informe, tal como sale en la respuesta del POST. */
export interface OmittedInformeReviewer {
  informeEntregadoId: number;
  evaluatorId: number;
  reason: OmittedEvaluatorReason;
}

@Injectable()
export class CreateMeetingUseCase {
  private readonly logger = new Logger(CreateMeetingUseCase.name);

  constructor(
    @Inject('IMeetingRepositoryPort')
    private readonly meetingRepository: IMeetingRepositoryPort,
    @Inject('IMeetingPdfGeneratorPort')
    private readonly pdfGenerator: IMeetingPdfGeneratorPort,
    private readonly calculateDatesService: CalculateMeetingDatesService,
    @Inject(IEmailServicePort)
    private readonly emailService: IEmailServicePort,
    @Inject(IUserRepository)
    private readonly userRepository: IUserRepository,
    private readonly evaluatorEmitter: IEvaluatorEventEmitter,
    private readonly followUpReviewers: IFollowUpReviewerSupport,
  ) {}

  async execute(params: CreateMeetingParams): Promise<{
    id: string;
    meetingNumber: string;
    pdfUrl: string;
    warnings: string[];
    omittedInformeReviewers: OmittedInformeReviewer[];
  }> {
    // Guard TSK-009-N10: protocolVersionIds no puede contener IDs repetidos
    if (params.protocolVersionIds && params.protocolVersionIds.length > 0) {
      const seen = new Set<number>();
      const duplicates: number[] = [];
      for (const id of params.protocolVersionIds) {
        if (seen.has(id)) {
          if (!duplicates.includes(id)) duplicates.push(id);
        } else {
          seen.add(id);
        }
      }
      if (duplicates.length > 0) {
        throw new BadRequestException(
          `VERSIONES_DUPLICADAS: Los siguientes IDs de versión de protocolo están repetidos en el Orden del Día: ${duplicates.join(', ')}.`,
        );
      }
    }

    // TSK-016-SG08b V1: followUpReportIds no puede contener IDs repetidos
    if (params.followUpReportIds && params.followUpReportIds.length > 0) {
      const seen = new Set<number>();
      const duplicates: number[] = [];
      for (const id of params.followUpReportIds) {
        if (seen.has(id)) {
          if (!duplicates.includes(id)) duplicates.push(id);
        } else {
          seen.add(id);
        }
      }
      if (duplicates.length > 0) {
        throw new BadRequestException(
          `REPORTES_DUPLICADOS: Los siguientes IDs de informe de seguimiento están repetidos en el Orden del Día: ${duplicates.join(', ')}.`,
        );
      }
    }

    // TSK-016-SG14b (decisión 134): renewalRequestIds no puede contener IDs repetidos
    if (params.renewalRequestIds && params.renewalRequestIds.length > 0) {
      const duplicates = params.renewalRequestIds.filter(
        (id, index, ids) => ids.indexOf(id) !== index,
      );
      if (duplicates.length > 0) {
        throw new BadRequestException(
          `SOLICITUDES_DUPLICADAS: Los siguientes IDs de solicitud de renovación están repetidos en el Orden del Día: ${[...new Set(duplicates)].join(', ')}.`,
        );
      }
    }

    // 1. Validar que exista al menos un punto en el Orden del Día (evaluación o seguimiento)
    const hasProtocols =
      Array.isArray(params.protocolVersionIds) &&
      params.protocolVersionIds.length > 0;
    const hasFollowUpReports =
      Array.isArray(params.followUpReportIds) &&
      params.followUpReportIds.length > 0;
    const hasRenewalRequests =
      Array.isArray(params.renewalRequestIds) &&
      params.renewalRequestIds.length > 0;

    if (!hasProtocols && !hasFollowUpReports && !hasRenewalRequests) {
      throw new BadRequestException(
        'ORDEN_DEL_DIA_VACIO: La convocatoria debe incluir al menos un punto en el orden del día (evaluación de protocolo, informe de seguimiento o solicitud de renovación).',
      );
    }

    let omittedInformeReviewers: OmittedInformeReviewer[] = [];

    // TSK-016-SG08b V2-V4: validar elegibilidad de los informes de seguimiento
    if (hasFollowUpReports) {
      const reportInfos =
        await this.meetingRepository.findFollowUpReportsForScheduling(
          params.followUpReportIds!,
        );
      for (const info of reportInfos) {
        if (info.reason === 'NOT_FOUND') {
          throw new NotFoundException(
            `INFORME_NO_ENCONTRADO: El informe de seguimiento con ID ${info.id} no fue encontrado.`,
          );
        }
        if (info.reason === 'NO_PRESENTADO') {
          throw new ConflictException(
            `INFORME_NO_PRESENTADO: El informe con ID ${info.id} no está disponible para agendarse (hito no PRESENTADO o ya tiene pronunciamiento).`,
          );
        }
        if (info.reason === 'YA_AGENDADO') {
          throw new ConflictException(
            `INFORME_YA_AGENDADO: El informe con ID ${info.id} ya está incluido en una convocatoria activa.`,
          );
        }
      }
      // TSK-016-SG08c: revisores de cada informe; los no elegibles se omiten.
      const withReviewers = await this.resolveFollowUpReviewers(
        reportInfos
          .filter((r) => r.isEligible)
          .map((r) => ({
            id: r.id,
            protocoloId: r.protocoloId,
            tipoHito: r.tipoHito,
          })),
      );
      omittedInformeReviewers = withReviewers.omitted;
      params = { ...params, followUpReportInfos: withReviewers.infos };
    }

    // 2. Pre-calcular o usar la fecha de entrega de evaluación indicada
    const evalDeadline =
      params.evalSubmissionDeadline ||
      this.calculateDatesService.calculateSuggestedEvalDeadline(
        params.meetingDate,
      );

    // 3. Validar restricción dura: fecha de entrega debe ser estrictamente posterior a la reunión
    const datesVo = new MeetingDatesValueObject(
      params.meetingDate,
      evalDeadline,
    );

    // 4. RF-12.7 c.2 (TSK-002-N57): solo se agendan versiones con el plazo de evaluación vencido
    if (hasProtocols) {
      const pending =
        await this.meetingRepository.findVersionsWithReviewDeadlinePending(
          params.protocolVersionIds!,
        );
      if (pending.length > 0) {
        throw new ConflictException(
          `PLAZO_EVALUACION_NO_VENCIDO: ${pending.map(describeReviewDeadlinePending).join('\n')}`,
        );
      }

      // 4a. TSK-015-N28-6c-3 (RF-14.15): después del plazo, las versiones mayores que 1 deben
      // tener al menos 2 asignaciones en 6 o 7 y la composición de RF-12.1 c. La v1 no cambia.
      const groups =
        await this.meetingRepository.findEvaluatorGroupsForVersions(
          params.protocolVersionIds!,
        );
      const shortfalls = groups
        .map(describeEvaluatorGroupShortfall)
        .filter((line): line is string => line !== null);
      if (shortfalls.length > 0) {
        throw new ConflictException(
          `GRUPO_EVALUADORES_INCOMPLETO: ${shortfalls.join('\n')}`,
        );
      }
    }

    // 4b. Obtener datos crudos para calcular plazos normativos (TSK-009-N06)
    const normativeInputs = hasProtocols
      ? await this.meetingRepository.findNormativeDeadlineInputs(
          params.protocolVersionIds!,
        )
      : [];

    const normativeSnapshots: ProtocolNormativeSnapshot[] = normativeInputs
      .map((input) => {
        const normativeDeadline =
          CalculateMeetingDatesService.computeNormativeDeadline(
            input.reviewType,
            input.receptionDate,
          );
        if (!normativeDeadline) {
          this.logger.warn(
            `TSK-009-N06: protocolo ${input.protocolCode} sin receptionDate o reviewType, omitiendo advertencia normativa.`,
          );
          return null;
        }
        return {
          protocolCode: input.protocolCode,
          normativeDeadline,
        };
      })
      .filter((s): s is ProtocolNormativeSnapshot => s !== null);

    // 5. Evaluar advertencias no bloqueantes (plazo normativo)
    const warnings = this.calculateDatesService.evaluateSoftWarnings(
      normativeSnapshots,
      evalDeadline,
    );

    // 6. Persistir atómicamente asignando el siguiente número correlativo (001-2026)
    // Snapshot de los parámetros de entrega usados (TSK-009-N04): getEntregaDias() es la
    // misma fuente que usa calculateSuggestedEvalDeadline(), garantizando coherencia.
    const academicYear = params.meetingDate.getFullYear();
    const repoParams: CreateMeetingParams = {
      ...params,
      entregaDiasHabiles: this.calculateDatesService.getEntregaDias(),
      entregaHoraCorte: ENTREGA_EVALUACION_HORA_CORTE,
    };
    const savedMeeting =
      await this.meetingRepository.saveMeetingWithAtomicNumber(
        repoParams,
        `${academicYear}`,
        datesVo.evalSubmissionDeadline,
      );

    // 6b. TSK-016-SG08c: informes sin revisores (advertencia) y aviso a la Secretaría tras el
    // commit; best-effort, nunca lanza.
    const withoutReviewers = (repoParams.followUpReportInfos ?? [])
      .filter((r) => (r.reviewers ?? []).length === 0)
      .map((r) => r.id);
    for (const id of withoutReviewers) {
      warnings.push(
        `INFORME_SIN_REVISORES: El informe de seguimiento con ID ${id} quedó sin revisores activos; la Secretaría fue avisada.`,
      );
    }
    await this.notifyFollowUpReviewerIssues(
      savedMeeting.numeroConvocatoria,
      omittedInformeReviewers,
      withoutReviewers,
    );

    // 7. URL del PDF es determinista; la generación y envío de correos son fire-and-forget
    const pdfUrl = meetingPdfUrl(savedMeeting.id);
    void this.notifyMembersAsync(savedMeeting, params);
    void this.notifyAssignedEvaluatorsAsync(
      params,
      datesVo.evalSubmissionDeadline,
    );

    return {
      id: savedMeeting.id,
      meetingNumber: savedMeeting.numeroConvocatoria,
      pdfUrl,
      warnings,
      omittedInformeReviewers,
    };
  }

  /**
   * TSK-016-SG08c (spec-003 RF-15.2 v1.7.37): revisores de cada informe = evaluadores de la versión
   * de la carta vigente APROBADO_DEFINITIVO con asignación en 6 o 7 (uno por evaluador), menos los
   * que no pasan `omissionReason`.
   */
  private async resolveFollowUpReviewers(
    infos: FollowUpReportInfo[],
  ): Promise<ResolvedFollowUpReviewers> {
    const sources = await this.meetingRepository.findFollowUpReviewerSources(
      infos.map((i) => i.id),
    );
    const candidates =
      await this.followUpReviewers.candidates.findEvaluatorCandidates([
        ...new Set(sources.map((s) => s.evaluatorId)),
      ]);
    const candidateById = new Map(candidates.map((c) => [c.userId, c]));
    const omitted: OmittedInformeReviewer[] = [];
    const withReviewers = infos.map((info) => {
      const reviewers: FollowUpReportInfo['reviewers'] = [];
      for (const source of sources) {
        if (source.informeEntregadoId !== info.id) continue;
        const reason = this.followUpReviewers.eligibility.omissionReason(
          candidateById.get(source.evaluatorId),
          source.profileId,
        );
        if (reason) {
          omitted.push({
            informeEntregadoId: info.id,
            evaluatorId: source.evaluatorId,
            reason,
          });
          continue;
        }
        reviewers.push({
          evaluatorId: source.evaluatorId,
          profileId: source.profileId,
        });
      }
      return { ...info, reviewers };
    });
    return { infos: withReviewers, omitted };
  }

  /** TSK-016-SG08c: aviso a la Secretaría de omitidos e informes sin revisores (best-effort). */
  private async notifyFollowUpReviewerIssues(
    meetingNumber: string,
    omitted: OmittedInformeReviewer[],
    withoutReviewers: number[],
  ): Promise<void> {
    if (omitted.length === 0 && withoutReviewers.length === 0) return;
    const sinRevisores =
      withoutReviewers.length > 0
        ? `<p>Informes que quedaron sin revisores: ${withoutReviewers.map((id) => `informe ${id}`).join(', ')}.</p>`
        : '';
    await sendOmittedEvaluatorsNotice(
      {
        users: this.followUpReviewers.users,
        mailer: this.emailService,
        logger: this.logger,
      },
      omitted.map((o) => ({
        evaluatorId: o.evaluatorId,
        reason: o.reason,
        context: `informe ${o.informeEntregadoId}`,
      })),
      {
        logTag: '[SG08c]',
        logMessage: `[SG08c] Convocatoria ${meetingNumber}: revisores omitidos: ${
          omitted
            .map(
              (o) =>
                `usuario ${o.evaluatorId} (${o.reason}, informe ${o.informeEntregadoId})`,
            )
            .join(', ') || 'ninguno'
        }; informes sin revisores: ${withoutReviewers.join(', ') || 'ninguno'}`,
        subject: `CEISH: revisores omitidos en los informes de seguimiento de la convocatoria ${meetingNumber}`,
        introHtml:
          `<p>En la convocatoria <b>${escapeHtml(meetingNumber)}</b> no se asignó como revisor de informes de seguimiento a:</p>` +
          (omitted.length === 0 ? '<p>(ningún evaluador omitido)</p>' : ''),
        closingHtml:
          sinRevisores +
          '<p>Consulte a la Presidencia cómo completar la revisión de estos informes.</p>',
      },
    );
  }

  private async notifyAssignedEvaluatorsAsync(
    params: CreateMeetingParams,
    deadline: Date,
  ): Promise<void> {
    if (!params.protocolVersionIds?.length) return;
    let assigned: AssignedEvaluatorInfo[];
    try {
      assigned = await this.meetingRepository.findAssignedEvaluatorsForVersions(
        params.protocolVersionIds,
      );
    } catch (e) {
      this.logger.error(
        `[N41] Error al buscar evaluadores asignados para versiones ${params.protocolVersionIds.join(',')}: ${e instanceof Error ? e.message : String(e)}`,
      );
      return;
    }
    const deadlineDate = toCalendarDateString(deadline);
    for (const ev of assigned) {
      try {
        this.evaluatorEmitter.emit('evaluator.assigned', {
          assignmentId: String(ev.assignmentId),
          protocolId: String(ev.protocolId),
          evaluatorId: String(ev.evaluatorId),
          evaluatorProfile: ev.evaluatorProfile,
          isAssignedForAnnex10: ev.isAssignedForAnnex10,
          deadlineDate,
          evaluatorEmail: ev.evaluatorEmail ?? undefined,
          evaluatorFullName: ev.evaluatorFullName ?? undefined,
          protocolCode: ev.protocolCode ?? undefined,
        });
      } catch (e) {
        this.logger.error(
          `[N41] Error al emitir evento para assignmentId=${ev.assignmentId}: ${e instanceof Error ? e.message : String(e)}`,
        );
      }
    }
  }

  private async notifyMembersAsync(
    savedMeeting: MeetingEntity,
    params: CreateMeetingParams,
  ): Promise<void> {
    try {
      let pdfResult: { url: string; buffer: Buffer };
      try {
        pdfResult = await this.pdfGenerator.generateAgendaPdf(savedMeeting.id);
      } catch (pdfError) {
        this.logger.error(
          `TSK-009-N08: error generando PDF para convocatoria ${savedMeeting.id}`,
          pdfError,
        );
        return;
      }

      const place = params.locationId
        ? await this.meetingRepository.findPlaceById(params.locationId)
        : null;
      const placeName = place?.name ?? 'Sala de Sesiones CEISH-ESPOCH';

      const callTime = new Intl.DateTimeFormat('es-EC', {
        timeZone: 'America/Guayaquil',
        hour: '2-digit',
        minute: '2-digit',
      }).format(params.meetingDate);

      const members = await this.userRepository.findByRoleCodes([
        RoleCode.EVALUADOR,
        RoleCode.PRESIDENTE,
      ]);

      if (!members.length) {
        this.logger.log(
          'TSK-009-N08: sin miembros activos con rol EVALUADOR/PRESIDENTE; correo omitido.',
        );
        return;
      }

      await Promise.allSettled(
        members.map((m) =>
          this.emailService
            .sendCallNotification(
              m.institutionalEmail,
              m.fullName,
              savedMeeting.numeroConvocatoria,
              savedMeeting.fechaReunion,
              callTime,
              placeName,
              pdfResult.buffer,
            )
            .catch((e: unknown) =>
              this.logger.error(
                `TSK-009-N08: error enviando correo a ${m.institutionalEmail}`,
                e,
              ),
            ),
        ),
      );
    } catch (e) {
      this.logger.error(
        `TSK-009-N08: error inesperado en notifyMembersAsync para convocatoria ${savedMeeting.id}`,
        e,
      );
    }
  }
}
