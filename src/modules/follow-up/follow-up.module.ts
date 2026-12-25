import { forwardRef, Module } from '@nestjs/common';
import { StorageAccessModule } from '../storage-access/storage-access.module';
import { DeliverableExpirationService } from './application/services/deliverable-expiration.service';
import { FollowUpAlertService } from './application/services/follow-up-alert.service';
import { RenewalAlertService } from './application/services/renewal-alert.service';
import { GenerateScheduleUseCase } from './application/use-cases/generate-schedule.use-case';
import { GetRenewalRequestUseCase } from './application/use-cases/get-renewal-request.use-case';
import { GetScheduleUseCase } from './application/use-cases/get-schedule.use-case';
import { GrantDeliverableExtensionUseCase } from './application/use-cases/grant-deliverable-extension.use-case';
import { GrantRenewalExtensionUseCase } from './application/use-cases/grant-renewal-extension.use-case';
import { ProcessRenewalVerdictUseCase } from './application/use-cases/process-renewal-verdict.use-case';
import { RecordDeliverableVerdictUseCase } from './application/use-cases/record-deliverable-verdict.use-case';
import { RequestDeliverableUploadUseCase } from './application/use-cases/request-deliverable-upload.use-case';
import { RequestRenewalUseCase } from './application/use-cases/request-renewal.use-case';
import { SubmitDeliverableUseCase } from './application/use-cases/submit-deliverable.use-case';
import { FollowUpController } from './infrastructure/controllers/follow-up.controller';

/**
 * TSK-016-SG03/SG04/SG07/SG09/SG10/SG14 — spec-003 RF-15.1/RF-15.6/RF-15.2/RF-15.3/RF-ALR/RF-16.1.
 * Exporta GenerateScheduleUseCase (usado por ResolutionsModule).
 * Los casos de uso inyectan DataSource directamente (sin TypeOrmModule.forFeature);
 * IStorageService (shared/storage), IEmailServicePort (notifications), SystemParamsService (sistema)
 * y AuditService (audit) son globales. StorageKeyAccessPolicy se expone por StorageAccessModule.
 */
@Module({
  imports: [forwardRef(() => StorageAccessModule)],
  controllers: [FollowUpController],
  providers: [
    DeliverableExpirationService,
    FollowUpAlertService,
    RenewalAlertService,
    GenerateScheduleUseCase,
    GetRenewalRequestUseCase,
    GetScheduleUseCase,
    GrantDeliverableExtensionUseCase,
    GrantRenewalExtensionUseCase,
    ProcessRenewalVerdictUseCase,
    RecordDeliverableVerdictUseCase,
    RequestDeliverableUploadUseCase,
    RequestRenewalUseCase,
    SubmitDeliverableUseCase,
  ],
  exports: [GenerateScheduleUseCase],
})
export class FollowUpModule {}
