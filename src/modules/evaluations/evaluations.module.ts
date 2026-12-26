import { Module } from '@nestjs/common';
import { TypeOrmModule, getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { EvaluationAssignmentOrmEntity } from './infrastructure/database/evaluation-assignment.entity.orm';
import { EvaluatorProfileOrmEntity } from './infrastructure/database/evaluator-profile.entity.orm';
import { EvaluatorProfileUserOrmEntity } from './infrastructure/database/evaluator-profile-user.entity.orm';
import { ProtocolVersionOrmEntity } from './infrastructure/database/protocol-version.entity.orm';
import { EvaluationOrmEntity } from './infrastructure/database/evaluation.entity.orm';
import { EvaluationResponseDetailOrmEntity } from './infrastructure/database/evaluation-response-detail.entity.orm';
import { SessionOrmEntity } from './infrastructure/database/session.entity.orm';
import { MinutesOrmEntity } from './infrastructure/database/minutes.entity.orm';
import { UserOrmEntity } from '../auth/infrastructure/database/user.entity.orm';

import { ConvocatoriaOrmEntity } from './infrastructure/database/entities/convocatoria.orm-entity';
import { ConvocatoriaProtocoloOrmEntity } from './infrastructure/database/entities/convocatoria-protocolo.orm-entity';
import { LugarOrmEntity } from './infrastructure/database/entities/lugar.orm-entity';
import { AssignmentHistoryOrmEntity } from './infrastructure/database/entities/assignment-history.orm-entity';
import { SecuenciaConvocatoriaOrmEntity } from './infrastructure/database/entities/secuencia-convocatoria.orm-entity';
import { RiskProposalOrmEntity } from './infrastructure/database/entities/risk-proposal.orm-entity';
import { AuditLogOrmEntity } from '../audit/infrastructure/database/audit-log.entity.orm';

import { EvaluationsService } from './application/services/evaluations.service';
import { ConflictOfInterestService } from './application/services/conflict-of-interest.service';
import { EvaluationConsolidationService } from './application/services/evaluation-consolidation.service';
import { CallsService } from './application/services/calls.service';
import { CreateMeetingUseCase } from './application/services/create-meeting.use-case';
import { MeetingRecipientsService } from './application/services/meeting-recipients.service';
import { CalculateMeetingDatesService } from './application/services/calculate-meeting-dates.service';
import { ConvocatoriaProtocoloResultadoOrmEntity } from './infrastructure/database/entities/convocatoria-protocolo-resultado.orm-entity';
import { AssignEvaluatorsUseCase } from './application/use-cases/assign-evaluators.use-case';
import { ReassignEvaluatorUseCase } from './application/use-cases/reassign-evaluator.use-case';
import { SubmitEvaluationUseCase } from './application/use-cases/submit-evaluation.use-case';
import { GetReassignmentHistoryUseCase } from './application/use-cases/get-reassignment-history.use-case';
import { GetActiveAssignmentsUseCase } from './application/use-cases/get-active-assignments.use-case';
import { MailerNotificationAdapter } from './infrastructure/adapters/mailer-notification.adapter';
import { ReplenishEvaluatorUseCase } from './application/use-cases/replenish-evaluator.use-case';
import { GetEvaluatorReplenishmentUseCase } from './application/use-cases/get-evaluator-replenishment.use-case';
import { ActivateInheritedEvaluatorsUseCase } from './application/use-cases/activate-inherited-evaluators.use-case';
import { InheritEvaluatorsUseCase } from './application/use-cases/inherit-evaluators.use-case';
import { RequestFollowUpReviewUploadUseCase } from './application/use-cases/request-follow-up-review-upload.use-case';
import { SubmitFollowUpReviewUseCase } from './application/use-cases/submit-follow-up-review.use-case';

import { EvaluationsController } from './infrastructure/controllers/evaluations.controller';
import { CallsController } from './infrastructure/controllers/calls.controller';
import { MeetingsController } from './infrastructure/controllers/meetings.controller';

import { IEvaluationRepository } from './domain/ports/evaluation.repository.port';
import { IProtocolRepository } from '../protocols/domain/ports/protocol.repository.port';
import { MeetingTypeOrmRepository } from './infrastructure/repositories/meeting-typeorm.repository';
import { IEmailServicePort } from '../notifications/domain/ports/email.service.port';
import type { IMeetingRepositoryPort } from './domain/ports/meeting-repository.port';
import type { IMeetingPdfGeneratorPort } from './domain/ports/meeting-pdf-generator.port';

import { ProtocolsModule } from '../protocols/protocols.module';
import { forwardRef } from '@nestjs/common';
import { InvestigatorOrmEntity } from '../protocols/infrastructure/database/investigator.entity.orm';
import { InvestigatorProfileOrmEntity } from '../auth/infrastructure/database/investigator-profile.entity.orm';
import { ProtocolOrmEntity } from '../protocols/infrastructure/database/protocol.entity.orm';
import { PeerRiskAssignmentOrmEntity } from './infrastructure/database/peer-assignment.entity.orm';
import { RiskLevelOrmEntity } from '../protocols/infrastructure/database/risk-level.entity.orm';
import { RevisionModalityOrmEntity } from './infrastructure/database/revision-modality.entity.orm';
import { ResolutionTypeOrmEntity } from '../resolutions/infrastructure/database/resolution-type.entity.orm';
import { PdfGeneratorService } from '../../shared/utils/pdf-generator.service';
import { DocxGeneratorService } from '../../shared/utils/docx-generator.service';
import { ProtocolDeadlineService } from '../protocols/application/services/protocol-deadline.service';
import { ReceptionOrmEntity } from '../reception/infrastructure/database/reception.entity.orm';
import { ProtocolRequirementOrmEntity } from '../protocols/infrastructure/database/protocol-requirement.entity.orm';
import { MeetingPdfGeneratorAdapter } from './infrastructure/adapters/meeting-pdf-generator.adapter';

import { EvaluatorAssignmentAdapterService } from './application/services/evaluator-assignment-adapter.service';
import { UnscheduledProtocolsAlertService } from './application/services/unscheduled-protocols-alert.service';
import { AuthModule } from '../auth/auth.module';
import { SystemParamsService } from '../sistema/application/services/system-params.service';
import {
  buildEvaluatorAssignedBridge,
  InheritedEvaluatorsActivationModule,
} from './inherited-evaluators-activation.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      EvaluationAssignmentOrmEntity,
      EvaluatorProfileOrmEntity,
      EvaluatorProfileUserOrmEntity,
      ProtocolVersionOrmEntity,
      EvaluationOrmEntity,
      EvaluationResponseDetailOrmEntity,
      SessionOrmEntity,
      ConvocatoriaOrmEntity,
      ConvocatoriaProtocoloOrmEntity,
      ConvocatoriaProtocoloResultadoOrmEntity,
      LugarOrmEntity,
      AssignmentHistoryOrmEntity,
      SecuenciaConvocatoriaOrmEntity,

      MinutesOrmEntity,
      UserOrmEntity,
      InvestigatorOrmEntity,
      InvestigatorProfileOrmEntity,
      ProtocolOrmEntity,
      PeerRiskAssignmentOrmEntity,
      RiskLevelOrmEntity,
      RevisionModalityOrmEntity,
      ResolutionTypeOrmEntity,
      ReceptionOrmEntity,
      ProtocolRequirementOrmEntity,
      RiskProposalOrmEntity,
      AuditLogOrmEntity,
    ]),

    forwardRef(() => ProtocolsModule),
    AuthModule,
    // Repositorio de evaluaciones, correo de asignación y herencia de evaluadores (N28-6b).
    InheritedEvaluatorsActivationModule,
  ],
  controllers: [EvaluationsController, CallsController, MeetingsController],
  providers: [
    EvaluationsService,
    ConflictOfInterestService,
    EvaluationConsolidationService,
    CallsService,
    EvaluatorAssignmentAdapterService,
    UnscheduledProtocolsAlertService,
    // TSK-016-SG08d: revisión del evaluador (Anexo 19).
    RequestFollowUpReviewUploadUseCase,
    SubmitFollowUpReviewUseCase,
    {
      provide: CreateMeetingUseCase,
      useFactory: (
        meetingRepo: IMeetingRepositoryPort,
        pdfGen: IMeetingPdfGeneratorPort,
        calcDates: CalculateMeetingDatesService,
        emailService: IEmailServicePort,
        recipients: MeetingRecipientsService,
        mailer: MailerNotificationAdapter,
        evaluationRepo: IEvaluationRepository,
        inheritance: InheritEvaluatorsUseCase,
        users: Repository<UserOrmEntity>,
      ): CreateMeetingUseCase =>
        new CreateMeetingUseCase(
          meetingRepo,
          pdfGen,
          calcDates,
          emailService,
          recipients,
          buildEvaluatorAssignedBridge(mailer, 'N41'),
          // TSK-016-SG08c: revisores de informes de seguimiento.
          { candidates: evaluationRepo, eligibility: inheritance, users },
        ),
      inject: [
        'IMeetingRepositoryPort',
        'IMeetingPdfGeneratorPort',
        CalculateMeetingDatesService,
        IEmailServicePort,
        MeetingRecipientsService,
        MailerNotificationAdapter,
        IEvaluationRepository,
        InheritEvaluatorsUseCase,
        getRepositoryToken(UserOrmEntity),
      ],
    },
    CalculateMeetingDatesService,
    MeetingRecipientsService,
    PdfGeneratorService,
    DocxGeneratorService,
    ProtocolDeadlineService,
    {
      provide: 'IMeetingPdfGeneratorPort',
      useClass: MeetingPdfGeneratorAdapter,
    },
    {
      provide: 'IMeetingRepositoryPort',
      useClass: MeetingTypeOrmRepository,
    },
    {
      provide: AssignEvaluatorsUseCase,
      useFactory: (
        repo: IEvaluationRepository,
        mailer: MailerNotificationAdapter,
        systemParams: SystemParamsService,
        conflicts: ConflictOfInterestService,
      ): AssignEvaluatorsUseCase =>
        new AssignEvaluatorsUseCase(
          repo,
          buildEvaluatorAssignedBridge(mailer, 'PR-G'),
          systemParams,
          conflicts,
        ),
      inject: [
        IEvaluationRepository,
        MailerNotificationAdapter,
        SystemParamsService,
        ConflictOfInterestService,
      ],
    },
    {
      provide: ReassignEvaluatorUseCase,
      useFactory: (
        repo: IEvaluationRepository,
        mailer: MailerNotificationAdapter,
        conflicts: ConflictOfInterestService,
      ): ReassignEvaluatorUseCase =>
        new ReassignEvaluatorUseCase(
          repo,
          buildEvaluatorAssignedBridge(mailer, 'PR-G'),
          conflicts,
        ),
      inject: [
        IEvaluationRepository,
        MailerNotificationAdapter,
        ConflictOfInterestService,
      ],
    },
    {
      provide: SubmitEvaluationUseCase,
      useFactory: (
        evalRepo: IEvaluationRepository,
        protocolRepo: IProtocolRepository,
      ): SubmitEvaluationUseCase =>
        new SubmitEvaluationUseCase(evalRepo, protocolRepo),
      inject: [IEvaluationRepository, IProtocolRepository],
    },
    {
      provide: GetReassignmentHistoryUseCase,
      useFactory: (
        repo: IEvaluationRepository,
      ): GetReassignmentHistoryUseCase =>
        new GetReassignmentHistoryUseCase(repo),
      inject: [IEvaluationRepository],
    },
    {
      provide: GetActiveAssignmentsUseCase,
      useFactory: (repo: IEvaluationRepository): GetActiveAssignmentsUseCase =>
        new GetActiveAssignmentsUseCase(repo),
      inject: [IEvaluationRepository],
    },
    {
      provide: ReplenishEvaluatorUseCase,
      useFactory: (
        repo: IEvaluationRepository,
        activation: ActivateInheritedEvaluatorsUseCase,
        conflicts: ConflictOfInterestService,
        inheritance: InheritEvaluatorsUseCase,
      ): ReplenishEvaluatorUseCase =>
        new ReplenishEvaluatorUseCase(repo, activation, conflicts, inheritance),
      inject: [
        IEvaluationRepository,
        ActivateInheritedEvaluatorsUseCase,
        ConflictOfInterestService,
        InheritEvaluatorsUseCase,
      ],
    },
    {
      provide: GetEvaluatorReplenishmentUseCase,
      useFactory: (
        repo: IEvaluationRepository,
        inheritance: InheritEvaluatorsUseCase,
        conflicts: ConflictOfInterestService,
      ): GetEvaluatorReplenishmentUseCase =>
        new GetEvaluatorReplenishmentUseCase(repo, inheritance, conflicts),
      inject: [
        IEvaluationRepository,
        InheritEvaluatorsUseCase,
        ConflictOfInterestService,
      ],
    },
  ],
  exports: [
    EvaluationsService,
    ConflictOfInterestService,
    EvaluationConsolidationService,
    CallsService,
    CreateMeetingUseCase,
    CalculateMeetingDatesService,
    AssignEvaluatorsUseCase,
    ReassignEvaluatorUseCase,
    SubmitEvaluationUseCase,
    GetReassignmentHistoryUseCase,
    GetActiveAssignmentsUseCase,
    // Reexporta IEvaluationRepository, MailerNotificationAdapter e InheritEvaluatorsUseCase.
    InheritedEvaluatorsActivationModule,
    'IMeetingRepositoryPort',
  ],
})
export class EvaluationsModule {}
