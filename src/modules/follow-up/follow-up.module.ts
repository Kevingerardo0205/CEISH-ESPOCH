import { Module } from '@nestjs/common';
import { DeliverableExpirationService } from './application/services/deliverable-expiration.service';
import { FollowUpAlertService } from './application/services/follow-up-alert.service';
import { RenewalAlertService } from './application/services/renewal-alert.service';
import { GenerateScheduleUseCase } from './application/use-cases/generate-schedule.use-case';
import { GetScheduleUseCase } from './application/use-cases/get-schedule.use-case';
import { GrantDeliverableExtensionUseCase } from './application/use-cases/grant-deliverable-extension.use-case';
import { RecordDeliverableVerdictUseCase } from './application/use-cases/record-deliverable-verdict.use-case';
import { RequestDeliverableUploadUseCase } from './application/use-cases/request-deliverable-upload.use-case';
import { SubmitDeliverableUseCase } from './application/use-cases/submit-deliverable.use-case';
import { FollowUpController } from './infrastructure/controllers/follow-up.controller';

/**
 * TSK-016-SG03/SG04/SG07/SG09/SG10 — spec-003 RF-15.1/RF-15.6/RF-15.2/RF-15.3/RF-ALR.
 * Exporta GenerateScheduleUseCase (usado por ResolutionsModule).
 * Los casos de uso inyectan DataSource directamente (sin TypeOrmModule.forFeature);
 * IStorageService (shared/storage), IEmailServicePort (notifications), SystemParamsService (sistema)
 * y AuditService (audit) son globales.
 */
@Module({
  controllers: [FollowUpController],
  providers: [
    DeliverableExpirationService,
    FollowUpAlertService,
    RenewalAlertService,
    GenerateScheduleUseCase,
    GetScheduleUseCase,
    GrantDeliverableExtensionUseCase,
    RecordDeliverableVerdictUseCase,
    RequestDeliverableUploadUseCase,
    SubmitDeliverableUseCase,
  ],
  exports: [GenerateScheduleUseCase],
})
export class FollowUpModule {}
