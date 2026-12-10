import {
  BadRequestException,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Request,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../../../../shared/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../../../shared/guards/permissions.guard';
import { RolesGuard } from '../../../../shared/guards/roles.guard';
import { GetScheduleUseCase } from '../../application/use-cases/get-schedule.use-case';

interface FollowUpRequestWithUser {
  user: { id: number; permissions?: string[] };
}

/**
 * TSK-016-SG04 — spec-003 RF-15.6 v1.7.31.
 * Sin @Permissions: el acceso (investigador principal o RESOLUCION_HISTORIAL) lo verifica GetScheduleUseCase.
 */
@Controller('follow-up')
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
export class FollowUpController {
  constructor(private readonly getScheduleUseCase: GetScheduleUseCase) {}

  @Get('protocols/:id/schedule')
  async getProtocolSchedule(
    @Param(
      'id',
      new ParseIntPipe({
        exceptionFactory: () =>
          new BadRequestException('ID de protocolo inválido'),
      }),
    )
    protocolId: number,
    @Request() req: FollowUpRequestWithUser,
  ) {
    return this.getScheduleUseCase.execute(protocolId, req.user);
  }
}
