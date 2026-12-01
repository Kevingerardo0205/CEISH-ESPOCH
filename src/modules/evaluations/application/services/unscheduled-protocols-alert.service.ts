import { Injectable, Logger, Inject } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import type {
  IMeetingRepositoryPort,
  UnscheduledVersionInfo,
} from '../../domain/ports/meeting-repository.port';
import { IEmailServicePort } from '../../../notifications/domain/ports/email.service.port';
import { IUserRepository } from '../../../auth/domain/ports/user.repository.port';
import {
  SystemParamsService,
  SP_DIAS_MAX_SIN_CONVOCATORIA,
  SP_DIAS_ALERTA_NORMATIVO_SIN_CONVOCATORIA,
} from '../../../sistema/application/services/system-params.service';
import { BusinessDayCalculator } from '../../../../shared/services/deadline-calculator.service';
import { CalculateMeetingDatesService } from './calculate-meeting-dates.service';
import { RoleCode } from '../../../auth/domain/enums/role.enum';
import { incompleteGroupPhrase } from '../../domain/services/replenishment-rules';
import { GetEvaluatorReplenishmentUseCase } from '../use-cases/get-evaluator-replenishment.use-case';

export interface EligibleVersionAlert {
  versionId: number;
  protocolCode: string;
  reason: string;
}

@Injectable()
export class UnscheduledProtocolsAlertService {
  private readonly logger = new Logger(UnscheduledProtocolsAlertService.name);

  constructor(
    @Inject('IMeetingRepositoryPort')
    private readonly meetingRepository: IMeetingRepositoryPort,
    private readonly emailService: IEmailServicePort,
    private readonly userRepository: IUserRepository,
    private readonly systemParams: SystemParamsService,
    private readonly replenishment: GetEvaluatorReplenishmentUseCase,
  ) {}

  @Cron('0 8 * * *', { timeZone: 'America/Guayaquil' })
  async runDailyCheck(): Promise<void> {
    this.logger.log(
      'TSK-002-N03: iniciando verificación diaria de protocolos sin convocatoria',
    );
    try {
      await this.checkAndNotify(new Date());
    } catch (error) {
      this.logger.error('TSK-002-N03: error en verificación diaria', error);
    }
  }

  async checkAndNotify(now: Date): Promise<void> {
    const diasMax = this.systemParams.get(SP_DIAS_MAX_SIN_CONVOCATORIA);
    const diasAlerta = this.systemParams.get(
      SP_DIAS_ALERTA_NORMATIVO_SIN_CONVOCATORIA,
    );

    const snapshots = this.withWaitingVersions(
      await this.meetingRepository.findAssignedVersionsWithoutScheduledMeeting(),
      await this.findWaitingGroupReasons(),
    );
    if (!snapshots.length) {
      this.logger.log(
        'TSK-002-N03: sin protocolos sin convocatoria — sin alerta',
      );
      return;
    }

    const eligible = this.evaluateEligibility(
      snapshots,
      now,
      diasMax,
      diasAlerta,
    );
    if (!eligible.length) {
      this.logger.log(
        'TSK-002-N03: ningún protocolo supera los umbrales — sin alerta',
      );
      return;
    }

    const recipients = await this.userRepository.findByRoleCodes([
      RoleCode.SECRETARIA,
      RoleCode.PRESIDENTE,
    ]);
    if (!recipients.length) {
      this.logger.warn(
        'TSK-002-N03: sin destinatarios con rol SECRETARIA o PRESIDENTE',
      );
      return;
    }

    const protocols = eligible.map((e) => ({
      code: e.protocolCode,
      reason: e.reason,
    }));
    for (const recipient of recipients) {
      try {
        await this.emailService.sendUnscheduledProtocolsAlert(
          recipient.institutionalEmail,
          recipient.fullName,
          protocols,
        );
      } catch (error) {
        this.logger.error(
          `TSK-002-N03: fallo al enviar a ${recipient.institutionalEmail}`,
          error,
        );
      }
    }
    this.logger.log(
      `TSK-002-N03: alerta enviada a ${recipients.length} destinatario(s), ${eligible.length} protocolo(s)`,
    );
  }

  /**
   * TSK-015-N28-6c-3 (spec-003 RF-14.15): versiones en espera con la recepción en 10 y el grupo
   * incompleto («Falta completar evaluadores»), con su motivo «falta completar evaluadores (n de m)»
   * y lo que falte de la composición. Un fallo se registra y la alerta sigue sin ellas.
   */
  private async findWaitingGroupReasons(): Promise<
    Array<{ versionId: number; protocolCode: string; reason: string }>
  > {
    try {
      const waiting = await this.replenishment.listWaiting();
      return waiting
        .filter((version) => version.stage !== null)
        .map((version) => ({
          versionId: version.versionId,
          protocolCode: version.protocolCode ?? String(version.protocolId),
          reason: incompleteGroupPhrase({
            count: version.activeCount,
            required: version.required,
            missingComposition: version.missingComposition,
            complete: false,
          }),
        }));
    } catch (error) {
      this.logger.error(
        'TSK-002-N03: no se pudieron listar las versiones en espera',
        error,
      );
      return [];
    }
  }

  /** Marca las versiones ya presentes y agrega las que no tienen filas activas (H8). */
  private withWaitingVersions(
    snapshots: UnscheduledVersionInfo[],
    waiting: Array<{ versionId: number; protocolCode: string; reason: string }>,
  ): UnscheduledVersionInfo[] {
    const reasonByVersion = new Map(waiting.map((w) => [w.versionId, w]));
    const merged = snapshots.map((snap) => ({
      ...snap,
      waitingGroupReason: reasonByVersion.get(snap.versionId)?.reason,
    }));
    const present = new Set(snapshots.map((snap) => snap.versionId));
    for (const version of waiting) {
      if (present.has(version.versionId)) continue;
      merged.push({
        versionId: version.versionId,
        protocolCode: version.protocolCode,
        reviewDeadline: null,
        reviewDeadlineExpired: false,
        reviewType: undefined,
        receptionDate: undefined,
        waitingGroupReason: version.reason,
      });
    }
    return merged;
  }

  evaluateEligibility(
    snapshots: UnscheduledVersionInfo[],
    now: Date,
    diasMax: number,
    diasAlerta: number,
  ): EligibleVersionAlert[] {
    const alerts: EligibleVersionAlert[] = [];

    for (const snap of snapshots) {
      // TSK-015-N28-6c-3: una versión en espera alerta por lo que le falta al grupo, sin plazos.
      if (snap.waitingGroupReason) {
        alerts.push({
          versionId: snap.versionId,
          protocolCode: snap.protocolCode,
          reason: snap.waitingGroupReason,
        });
        continue;
      }
      const cond1 = this.checkCondition1(snap, now, diasMax);
      const cond2 = this.checkCondition2(
        snap.reviewType,
        snap.receptionDate,
        now,
        diasAlerta,
      );

      if (!cond1 && !cond2) continue;

      let reason: string;
      if (cond1 && cond2) {
        reason = `≥ ${diasMax} días hábiles desde el vencimiento del plazo de evaluación y plazo normativo en ≤ ${diasAlerta} días hábiles`;
      } else if (cond1) {
        reason = `≥ ${diasMax} días hábiles desde el vencimiento del plazo de evaluación sin convocatoria`;
      } else {
        reason = `plazo normativo vence en ≤ ${diasAlerta} días hábiles`;
      }

      alerts.push({
        versionId: snap.versionId,
        protocolCode: snap.protocolCode,
        reason,
      });
    }

    return alerts;
  }

  /**
   * RF-12.7 d (TSK-002-N58): días hábiles desde el vencimiento del plazo de evaluación; sin alerta
   * por antigüedad mientras ese plazo no haya vencido.
   */
  private checkCondition1(
    snap: UnscheduledVersionInfo,
    now: Date,
    diasMax: number,
  ): boolean {
    if (!snap.reviewDeadlineExpired || !snap.reviewDeadline) return false;
    const businessDays = BusinessDayCalculator.countBusinessDays(
      snap.reviewDeadline,
      now,
    );
    return businessDays >= diasMax;
  }

  private checkCondition2(
    reviewType: string | undefined,
    receptionDate: Date | undefined,
    now: Date,
    diasAlerta: number,
  ): boolean {
    const normativeDeadline =
      CalculateMeetingDatesService.computeNormativeDeadline(
        reviewType,
        receptionDate,
      );
    if (!normativeDeadline) {
      if (reviewType !== undefined || receptionDate !== undefined) {
        this.logger.warn(
          `TSK-002-N03: protocolo sin receptionDate o reviewType — condición 2 omitida`,
        );
      }
      return false;
    }
    const daysRemaining = BusinessDayCalculator.countBusinessDays(
      now,
      normativeDeadline,
    );
    return daysRemaining <= diasAlerta;
  }
}
