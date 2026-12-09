import { Module } from '@nestjs/common';
import { GenerateScheduleUseCase } from './application/use-cases/generate-schedule.use-case';

/**
 * TSK-016-SG03 — spec-003 RF-15.1: seguimiento post-aprobación. Exporta GenerateScheduleUseCase,
 * que ResolutionsModule usa al registrar la carta APROBADO_DEFINITIVO. No importa ResolutionsModule.
 */
@Module({
  providers: [GenerateScheduleUseCase],
  exports: [GenerateScheduleUseCase],
})
export class FollowUpModule {}
