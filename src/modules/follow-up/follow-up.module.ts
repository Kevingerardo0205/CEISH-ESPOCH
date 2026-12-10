import { Module } from '@nestjs/common';
import { GenerateScheduleUseCase } from './application/use-cases/generate-schedule.use-case';
import { GetScheduleUseCase } from './application/use-cases/get-schedule.use-case';
import { RequestDeliverableUploadUseCase } from './application/use-cases/request-deliverable-upload.use-case';
import { SubmitDeliverableUseCase } from './application/use-cases/submit-deliverable.use-case';
import { FollowUpController } from './infrastructure/controllers/follow-up.controller';

/**
 * TSK-016-SG03/SG04/SG07 — spec-003 RF-15.1/RF-15.6/RF-15.2.
 * Exporta GenerateScheduleUseCase (usado por ResolutionsModule).
 * Los casos de uso inyectan DataSource directamente (sin TypeOrmModule.forFeature);
 * IStorageService es global (shared/storage).
 */
@Module({
  controllers: [FollowUpController],
  providers: [
    GenerateScheduleUseCase,
    GetScheduleUseCase,
    RequestDeliverableUploadUseCase,
    SubmitDeliverableUseCase,
  ],
  exports: [GenerateScheduleUseCase],
})
export class FollowUpModule {}
