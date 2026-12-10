import { Module } from '@nestjs/common';
import { GenerateScheduleUseCase } from './application/use-cases/generate-schedule.use-case';
import { GetScheduleUseCase } from './application/use-cases/get-schedule.use-case';
import { FollowUpController } from './infrastructure/controllers/follow-up.controller';

/**
 * TSK-016-SG03/SG04 — spec-003 RF-15.1/RF-15.6.
 * Exporta GenerateScheduleUseCase (usado por ResolutionsModule).
 * GetScheduleUseCase inyecta DataSource directamente (sin TypeOrmModule.forFeature).
 */
@Module({
  controllers: [FollowUpController],
  providers: [GenerateScheduleUseCase, GetScheduleUseCase],
  exports: [GenerateScheduleUseCase],
})
export class FollowUpModule {}
