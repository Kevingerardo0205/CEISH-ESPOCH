import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Request,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../../../../shared/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../../../shared/guards/permissions.guard';
import { RolesGuard } from '../../../../shared/guards/roles.guard';
import { GetScheduleUseCase } from '../../application/use-cases/get-schedule.use-case';
import { RequestDeliverableUploadUseCase } from '../../application/use-cases/request-deliverable-upload.use-case';
import { SubmitDeliverableUseCase } from '../../application/use-cases/submit-deliverable.use-case';
import {
  RequestDeliverableUploadDto,
  SubmitDeliverableDto,
} from '../../application/dtos/submit-deliverable.dto';

interface FollowUpRequestWithUser {
  user: { id: number; permissions?: string[] };
}

const PROTOCOL_ID_PIPE = new ParseIntPipe({
  exceptionFactory: () => new BadRequestException('ID de protocolo inválido'),
});
const DELIVERABLE_ID_PIPE = new ParseIntPipe({
  exceptionFactory: () => new BadRequestException('ID de hito inválido'),
});

/**
 * TSK-016-SG04 — spec-003 RF-15.6 v1.7.31; TSK-016-SG07 — RF-15.2 v1.7.34.
 * Sin @Permissions: el acceso (investigador principal; para leer la agenda también
 * RESOLUCION_HISTORIAL) lo verifican los casos de uso.
 */
@Controller('follow-up')
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
export class FollowUpController {
  constructor(
    private readonly getScheduleUseCase: GetScheduleUseCase,
    private readonly requestDeliverableUploadUseCase: RequestDeliverableUploadUseCase,
    private readonly submitDeliverableUseCase: SubmitDeliverableUseCase,
  ) {}

  @Get('protocols/:id/schedule')
  async getProtocolSchedule(
    @Param('id', PROTOCOL_ID_PIPE) protocolId: number,
    @Request() req: FollowUpRequestWithUser,
  ) {
    return this.getScheduleUseCase.execute(protocolId, req.user);
  }

  @Post('protocols/:id/deliverables/:deliverableId/upload-url')
  async requestDeliverableUpload(
    @Param('id', PROTOCOL_ID_PIPE) protocolId: number,
    @Param('deliverableId', DELIVERABLE_ID_PIPE) deliverableId: number,
    // El DTO no aporta datos: existe para que ValidationPipe rechace propiedades extra (400).
    @Body() _dto: RequestDeliverableUploadDto,
    @Request() req: FollowUpRequestWithUser,
  ) {
    return this.requestDeliverableUploadUseCase.execute(
      protocolId,
      deliverableId,
      req.user.id,
    );
  }

  @Post('protocols/:id/deliverables/:deliverableId/submit')
  async submitDeliverable(
    @Param('id', PROTOCOL_ID_PIPE) protocolId: number,
    @Param('deliverableId', DELIVERABLE_ID_PIPE) deliverableId: number,
    @Body() dto: SubmitDeliverableDto,
    @Request() req: FollowUpRequestWithUser,
  ) {
    return this.submitDeliverableUseCase.execute(
      protocolId,
      deliverableId,
      dto,
      req.user.id,
    );
  }
}
