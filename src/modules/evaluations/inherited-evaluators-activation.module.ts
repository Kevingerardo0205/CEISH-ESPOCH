import { Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule, getRepositoryToken } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { EvaluationAssignmentOrmEntity } from './infrastructure/database/evaluation-assignment.entity.orm';
import { EvaluatorProfileOrmEntity } from './infrastructure/database/evaluator-profile.entity.orm';
import { EvaluatorProfileUserOrmEntity } from './infrastructure/database/evaluator-profile-user.entity.orm';
import { ProtocolVersionOrmEntity } from './infrastructure/database/protocol-version.entity.orm';
import { EvaluationOrmEntity } from './infrastructure/database/evaluation.entity.orm';
import { EvaluationResponseDetailOrmEntity } from './infrastructure/database/evaluation-response-detail.entity.orm';
import { EvaluatorInheritanceOrmEntity } from './infrastructure/database/entities/evaluator-inheritance.orm-entity';
import { UserOrmEntity } from '../auth/infrastructure/database/user.entity.orm';
import { IEvaluationRepository } from './domain/ports/evaluation.repository.port';
import { EvaluationTypeOrmRepository } from './infrastructure/repositories/evaluation.typeorm.repository';
import { MailerNotificationAdapter } from './infrastructure/adapters/mailer-notification.adapter';
import type { EvaluatorAssignedEventPayload } from './infrastructure/adapters/mailer-notification.adapter';
import { InheritEvaluatorsUseCase } from './application/use-cases/inherit-evaluators.use-case';
import { ActivateInheritedEvaluatorsUseCase } from './application/use-cases/activate-inherited-evaluators.use-case';
import { IInheritedEvaluatorsActivationPort } from '../reception/domain/ports/inherited-evaluators-activation.port';
import { IEmailServicePort } from '../notifications/domain/ports/email.service.port';
import { SystemParamsService } from '../sistema/application/services/system-params.service';

/** Puente del evento `evaluator.assigned` al correo; un fallo de envío solo se registra. */
export function buildEvaluatorAssignedBridge(
  mailer: MailerNotificationAdapter,
  label: string,
): { emit(event: string, payload: Record<string, unknown>): void } {
  const logger = new Logger('EvaluationsModule');
  return {
    emit(event: string, payload: Record<string, unknown>): void {
      if (event !== 'evaluator.assigned') return;
      const p = payload as unknown as EvaluatorAssignedEventPayload;
      mailer.handleEvaluatorAssignedEvent(p).catch((err: unknown) => {
        logger.error(
          `[${label}] Error al enviar correo assignmentId=${String(p.assignmentId)}: ${err instanceof Error ? err.message : String(err)}`,
        );
      });
    },
  };
}

/**
 * TSK-015-N28-6b (spec-003 RF-14.12): módulo hoja con la activación de los evaluadores heredados.
 * Lo importan `EvaluationsModule` y `ReceptionModule`; no importa Protocols ni Reception, así que
 * no crea ciclos. El correo, la configuración y los parámetros del sistema son módulos globales.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      EvaluationAssignmentOrmEntity,
      EvaluatorProfileOrmEntity,
      EvaluatorProfileUserOrmEntity,
      ProtocolVersionOrmEntity,
      UserOrmEntity,
      EvaluationOrmEntity,
      EvaluationResponseDetailOrmEntity,
      EvaluatorInheritanceOrmEntity,
    ]),
  ],
  providers: [
    {
      provide: IEvaluationRepository,
      useClass: EvaluationTypeOrmRepository,
    },
    {
      provide: MailerNotificationAdapter,
      useFactory: (
        emailService: IEmailServicePort,
        config: ConfigService,
      ): MailerNotificationAdapter => {
        const frontendUrl = config.get<string>(
          'FRONTEND_URL',
          'https://localhost:4200',
        );
        return new MailerNotificationAdapter(
          {
            sendMail: async (options: {
              to: string;
              subject: string;
              html: string;
            }): Promise<void> => {
              await emailService.sendHtml(
                options.to,
                options.subject,
                options.html,
              );
            },
          },
          frontendUrl,
        );
      },
      inject: [IEmailServicePort, ConfigService],
    },
    {
      provide: InheritEvaluatorsUseCase,
      useFactory: (
        repo: IEvaluationRepository,
        users: Repository<UserOrmEntity>,
        emailService: IEmailServicePort,
      ): InheritEvaluatorsUseCase =>
        new InheritEvaluatorsUseCase(repo, users, emailService),
      inject: [
        IEvaluationRepository,
        getRepositoryToken(UserOrmEntity),
        IEmailServicePort,
      ],
    },
    {
      provide: ActivateInheritedEvaluatorsUseCase,
      useFactory: (
        repo: IEvaluationRepository,
        inheritance: InheritEvaluatorsUseCase,
        mailer: MailerNotificationAdapter,
        systemParams: SystemParamsService,
      ): ActivateInheritedEvaluatorsUseCase =>
        new ActivateInheritedEvaluatorsUseCase(
          repo,
          inheritance,
          buildEvaluatorAssignedBridge(mailer, 'N28-6b'),
          systemParams,
        ),
      inject: [
        IEvaluationRepository,
        InheritEvaluatorsUseCase,
        MailerNotificationAdapter,
        SystemParamsService,
      ],
    },
    // Recepción usa el puerto; la reposición (TSK-015-N28-6c-2), el caso de uso.
    {
      provide: IInheritedEvaluatorsActivationPort,
      useExisting: ActivateInheritedEvaluatorsUseCase,
    },
  ],
  exports: [
    IEvaluationRepository,
    MailerNotificationAdapter,
    InheritEvaluatorsUseCase,
    ActivateInheritedEvaluatorsUseCase,
    IInheritedEvaluatorsActivationPort,
  ],
})
export class InheritedEvaluatorsActivationModule {}
