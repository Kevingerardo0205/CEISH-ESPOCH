import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Request,
  UseGuards,
} from '@nestjs/common';
import { Audit } from '../../../../shared/decorators/audit.decorator';
import { Permissions } from '../../../../shared/decorators/permissions.decorator';
import { Roles } from '../../../../shared/decorators/roles.decorator';
import { Permission } from '../../../../shared/enums/permission.enum';
import { JwtAuthGuard } from '../../../../shared/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../../../shared/guards/permissions.guard';
import { RolesGuard } from '../../../../shared/guards/roles.guard';
import { RoleCode } from '../../../auth/domain/enums/role.enum';
import { GetRenewalRequestUseCase } from '../../application/use-cases/get-renewal-request.use-case';
import { GetScheduleUseCase } from '../../application/use-cases/get-schedule.use-case';
import { GrantDeliverableExtensionUseCase } from '../../application/use-cases/grant-deliverable-extension.use-case';
import { GrantRenewalExtensionUseCase } from '../../application/use-cases/grant-renewal-extension.use-case';
import { RecordDeliverableVerdictUseCase } from '../../application/use-cases/record-deliverable-verdict.use-case';
import { ProcessRenewalVerdictUseCase } from '../../application/use-cases/process-renewal-verdict.use-case';
import { RequestDeliverableUploadUseCase } from '../../application/use-cases/request-deliverable-upload.use-case';
import { RequestRenewalUseCase } from '../../application/use-cases/request-renewal.use-case';
import { SubmitDeliverableUseCase } from '../../application/use-cases/submit-deliverable.use-case';
import { GrantDeliverableExtensionDto } from '../../application/dtos/grant-deliverable-extension.dto';
import { ProcessRenewalVerdictDto } from '../../application/dtos/process-renewal-verdict.dto';
import { RecordDeliverableVerdictDto } from '../../application/dtos/record-deliverable-verdict.dto';
import { RequestRenewalDto } from '../../application/dtos/request-renewal.dto';
import {
  RequestDeliverableUploadDto,
  SubmitDeliverableDto,
} from '../../application/dtos/submit-deliverable.dto';

interface FollowUpRequestWithUser {
  user: { id: number; permissions?: string[] };
  auditDetails?: Record<string, unknown>;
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
 * RESOLUCION_HISTORIAL) lo verifican los casos de uso. Excepción: el pronunciamiento del pleno
 * (TSK-016-SG09 — RF-15.3 v1.7.44), solo para la Secretaría.
 */
@Controller('follow-up')
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
export class FollowUpController {
  constructor(
    private readonly getScheduleUseCase: GetScheduleUseCase,
    private readonly requestDeliverableUploadUseCase: RequestDeliverableUploadUseCase,
    private readonly submitDeliverableUseCase: SubmitDeliverableUseCase,
    private readonly recordDeliverableVerdictUseCase: RecordDeliverableVerdictUseCase,
    private readonly grantDeliverableExtensionUseCase: GrantDeliverableExtensionUseCase,
    private readonly requestRenewalUseCase: RequestRenewalUseCase,
    private readonly processRenewalVerdictUseCase: ProcessRenewalVerdictUseCase,
    private readonly grantRenewalExtensionUseCase: GrantRenewalExtensionUseCase,
    private readonly getRenewalRequestUseCase: GetRenewalRequestUseCase,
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

  @Patch(
    'meetings/:convocatoriaId/informes/:convocatoriaProtocoloId/pronunciamiento',
  )
  @Roles(RoleCode.SECRETARIA)
  @Permissions(Permission.PLENO_RESULTADO_REGISTRAR)
  @Audit('FOLLOW_UP_VERDICT_RECORDED')
  async recordDeliverableVerdict(
    @Param('convocatoriaId', ParseUUIDPipe) convocatoriaId: string,
    @Param('convocatoriaProtocoloId', ParseUUIDPipe)
    convocatoriaProtocoloId: string,
    @Body() dto: RecordDeliverableVerdictDto,
    @Request() req: FollowUpRequestWithUser,
  ) {
    const result = await this.recordDeliverableVerdictUseCase.execute(
      convocatoriaId,
      convocatoriaProtocoloId,
      dto,
    );
    // La auditoría guarda esto en lugar del cuerpo: la respuesta no incluye las observaciones.
    req.auditDetails = { ...result, observaciones: dto.observaciones ?? null };
    return result;
  }

  @Post('protocols/:id/deliverables/:deliverableId/prorroga')
  @Roles(RoleCode.SECRETARIA)
  @Permissions(Permission.SEGUIMIENTO_RENOVACIONES)
  async grantDeliverableExtension(
    @Param('id', PROTOCOL_ID_PIPE) protocolId: number,
    @Param('deliverableId', DELIVERABLE_ID_PIPE) deliverableId: number,
    @Body() dto: GrantDeliverableExtensionDto,
    @Request() req: FollowUpRequestWithUser,
  ) {
    return this.grantDeliverableExtensionUseCase.execute(
      protocolId,
      deliverableId,
      dto,
      req.user.id,
    );
  }

  /**
   * TSK-016-SG14c — spec-003 RF-16.1 (v1.7.58, decisión 147). Estado de la solicitud de renovación
   * del protocolo (la que está en trámite o la última). Sin @Roles ni @Permissions: el acceso
   * (investigador principal o RESOLUCION_HISTORIAL) lo verifica el caso de uso, como la agenda.
   */
  @Get('protocols/:id/renewal-request')
  async getRenewalRequest(
    @Param('id', PROTOCOL_ID_PIPE) protocolId: number,
    @Request() req: FollowUpRequestWithUser,
  ) {
    return this.getRenewalRequestUseCase.execute(protocolId, req.user);
  }

  /**
   * TSK-016-SG14 — spec-003 RF-16.1 (v1.7.54, decisiones 124 a 128). El investigador principal
   * registra la solicitud de renovación del aval ético subiendo la clave del Anexo 25 ya almacenado.
   * El caso de uso verifica ventana, informes al día y propiedad (IP) y traduce los conflictos a 409.
   */
  @Post('protocols/:id/renewal-request')
  @Roles(RoleCode.INVESTIGADOR)
  @Permissions(Permission.SEGUIMIENTO_RENOVACIONES)
  @Audit('RENEWAL_REQUEST_CREATED')
  async requestRenewal(
    @Param('id', PROTOCOL_ID_PIPE) protocolId: number,
    @Body() dto: RequestRenewalDto,
    @Request() req: FollowUpRequestWithUser,
  ) {
    const result = await this.requestRenewalUseCase.execute(
      protocolId,
      dto,
      req.user,
    );
    req.auditDetails = {
      protocoloId: result.protocoloId,
      versionId: result.versionId,
      fechaVencimientoAprobacion: result.fechaVencimientoAprobacion,
      estado: result.estado,
    };
    return result;
  }

  /**
   * TSK-016-SG14 — spec-003 RF-16.3 (v1.7.54, decisiones 124 a 131). La Secretaría registra el
   * pronunciamiento del pleno sobre la solicitud de renovación. Si APROBADO, en la misma
   * transacción se inserta una nueva fila en `resolucion.resoluciones` con
   * `fecha_vencimiento_aprobacion = original + 1 año` y se crea la agenda del nuevo período
   * (regla D5 v1.7.50). Si RECHAZADO, se registra el motivo. El cambio de estado del protocolo a
   * `VENCIDO_SIN_RENOVACION` queda a cargo del cron de RF-16.4 (fase posterior).
   */
  @Patch('protocols/:id/renewal-request/pronunciamiento')
  @Roles(RoleCode.SECRETARIA)
  @Permissions(Permission.PLENO_RESULTADO_REGISTRAR)
  @Audit('RENEWAL_VERDICT_RECORDED')
  async processRenewalVerdict(
    @Param('id', PROTOCOL_ID_PIPE) protocolId: number,
    @Body() dto: ProcessRenewalVerdictDto,
    @Request() req: FollowUpRequestWithUser,
  ) {
    const result = await this.processRenewalVerdictUseCase.execute(
      protocolId,
      dto,
      req.user,
    );
    req.auditDetails = {
      protocoloId: result.protocoloId,
      versionId: result.versionId,
      estado: result.estado,
      pronunciamiento: result.pronunciamiento,
      nuevaResolucionId: result.nuevaResolucionId ?? null,
      nuevaFechaVencimientoAprobacion:
        result.nuevaFechaVencimientoAprobacion ?? null,
    };
    return result;
  }

  /**
   * TSK-016-SG14b — spec-003 RF-16.3/RF-16.4 (v1.7.57, decisión 139). La Secretaría otorga una
   * prórroga de vencimiento sobre la solicitud de renovación APLAZADA del protocolo; mientras esté
   * vigente, el cron de RF-16.4 no vence el protocolo. Auditoría en el caso de uso.
   */
  @Post('protocols/:id/renewal-request/prorroga')
  @Roles(RoleCode.SECRETARIA)
  @Permissions(Permission.SEGUIMIENTO_RENOVACIONES)
  async grantRenewalExtension(
    @Param('id', PROTOCOL_ID_PIPE) protocolId: number,
    @Body() dto: GrantDeliverableExtensionDto,
    @Request() req: FollowUpRequestWithUser,
  ) {
    return this.grantRenewalExtensionUseCase.execute(
      protocolId,
      dto,
      req.user.id,
    );
  }
}
