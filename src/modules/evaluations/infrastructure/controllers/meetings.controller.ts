import {
  Controller,
  Post,
  Get,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  HttpCode,
  HttpStatus,
  Inject,
  NotFoundException,
  GoneException,
  Req,
  Res,
  StreamableFile,
  ParseUUIDPipe,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  ApiTags,
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
  ApiOkResponse,
  ApiCreatedResponse,
} from '@nestjs/swagger';
import { MeetingDetailResponseDto } from '../../application/dtos/response/meeting-detail.dto';
import { MeetingListResponseDto } from '../../application/dtos/response/meeting-summary.dto';
import {
  NextMeetingDto,
  NextMeetingResponseDto,
} from '../../application/dtos/response/next-meeting.dto';
import {
  PendingProtocolListResponseDto,
  PendingFollowUpReportListResponseDto,
  PendingRenewalRequestListResponseDto,
} from '../../application/dtos/response/pending-protocol.dto';
import {
  MeetingPlaceDto,
  PlaceListResponseDto,
  PlaceSingleResponseDto,
} from '../../application/dtos/response/meeting-place.dto';
import { FindPlacesQueryDto } from '../../application/dtos/find-places-query.dto';
import { toPlaceDto } from '../../application/mappers/meeting-place.mapper';
import {
  toDetail,
  toSummary,
  toPendingProtocol,
  toPendingFollowUpReport,
  toPendingRenewalRequest,
  toNextMeeting,
} from '../../application/mappers/meeting.mapper';
import * as fs from 'fs';
import * as path from 'path';
import { CreateMeetingUseCase } from '../../application/services/create-meeting.use-case';
import { CalculateMeetingDatesService } from '../../application/services/calculate-meeting-dates.service';
import { MeetingRecipientsService } from '../../application/services/meeting-recipients.service';
import { MeetingRecipientsPreviewDto } from '../../application/dtos/meeting-recipients-preview.dto';
import { MeetingRecipientsResponseDto } from '../../application/dtos/response/meeting-recipients.dto';
import { CreateMeetingDto } from '../../application/dtos/create-meeting.dto';
import { CalculateEvalDateDto } from '../../application/dtos/calculate-eval-date.dto';
import {
  CreatePlaceDto,
  UpdatePlaceDto,
} from '../../application/dtos/create-place.dto';
import { JwtAuthGuard } from '../../../../shared/guards/jwt-auth.guard';
import { RolesGuard } from '../../../../shared/guards/roles.guard';
import { PermissionsGuard } from '../../../../shared/guards/permissions.guard';
import { Roles } from '../../../../shared/decorators/roles.decorator';
import { Permissions } from '../../../../shared/decorators/permissions.decorator';
import { Permission } from '../../../../shared/enums/permission.enum';
import { Audit } from '../../../../shared/decorators/audit.decorator';
import { RoleCode } from '../../../auth/domain/enums/role.enum';
import type { JwtPayload } from '../../../auth/infrastructure/strategies/jwt.strategy';
import type { IMeetingRepositoryPort } from '../../domain/ports/meeting-repository.port';
import type { IMeetingPdfGeneratorPort } from '../../domain/ports/meeting-pdf-generator.port';

@ApiTags('meetings')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('evaluations/meetings')
export class MeetingsController {
  constructor(
    private readonly createMeetingUseCase: CreateMeetingUseCase,
    private readonly calculateDatesService: CalculateMeetingDatesService,
    @Inject('IMeetingRepositoryPort')
    private readonly meetingRepository: IMeetingRepositoryPort,
    @Inject('IMeetingPdfGeneratorPort')
    private readonly pdfGenerator: IMeetingPdfGeneratorPort,
    private readonly recipientsService: MeetingRecipientsService,
  ) {}

  // ==========================================
  // PLACES (LUGARES) CANONICAL ENDPOINTS
  // ==========================================

  @Get('places')
  @Roles(RoleCode.SECRETARIA, RoleCode.PRESIDENTE, RoleCode.EVALUADOR)
  @ApiOperation({
    summary: 'Listar lugares de reunión (solo activos por defecto)',
  })
  @ApiQuery({
    name: 'includeInactive',
    required: false,
    type: Boolean,
    description: 'Incluir lugares inactivos (true/false)',
  })
  @ApiOkResponse({ type: PlaceListResponseDto })
  async findAllPlaces(@Query() query: FindPlacesQueryDto): Promise<{
    statusCode: number;
    message: string;
    data: MeetingPlaceDto[];
  }> {
    const places = await this.meetingRepository.findAllPlaces({
      includeInactive: query.includeInactive,
    });
    return {
      statusCode: HttpStatus.OK,
      message: 'Lugares obtenidos exitosamente',
      data: places.map(toPlaceDto),
    };
  }

  @Get('places/:id')
  @Roles(RoleCode.SECRETARIA, RoleCode.PRESIDENTE, RoleCode.EVALUADOR)
  @ApiOperation({ summary: 'Obtener un lugar de reunión por ID' })
  @ApiOkResponse({ type: PlaceSingleResponseDto })
  async findPlaceById(@Param('id', ParseUUIDPipe) id: string): Promise<{
    statusCode: number;
    message: string;
    data: MeetingPlaceDto;
  }> {
    const place = await this.meetingRepository.findPlaceById(id);
    if (!place) {
      throw new NotFoundException(`Lugar con ID ${id} no encontrado.`);
    }
    return {
      statusCode: HttpStatus.OK,
      message: 'Lugar obtenido exitosamente',
      data: toPlaceDto(place),
    };
  }

  @Post('places')
  @HttpCode(HttpStatus.CREATED)
  @Roles(RoleCode.SECRETARIA, RoleCode.PRESIDENTE)
  @Audit('PLACE_CREATED')
  @ApiOperation({
    summary: 'Crear un nuevo lugar de reunión (Secretaría/Presidente)',
  })
  @ApiCreatedResponse({ type: PlaceSingleResponseDto })
  async createPlace(@Body() dto: CreatePlaceDto): Promise<{
    statusCode: number;
    message: string;
    data: MeetingPlaceDto;
  }> {
    const placeName = dto.name || dto.nombre || '';
    const result = await this.meetingRepository.createPlace({
      nombre: placeName,
      direccion: dto.location || dto.direccion,
      esVirtual: dto.esVirtual ?? false,
      enlaceReunion: dto.enlaceReunion,
      activo: dto.isActive ?? dto.activo ?? true,
    });
    return {
      statusCode: HttpStatus.CREATED,
      message: 'Lugar creado exitosamente',
      data: toPlaceDto(result),
    };
  }

  /**
   * TSK-015-N27-5 (spec-003 RF-17.1 v1.6.8): el resultado del pleno lo calcula el sistema a partir de
   * los dictámenes de los pares; ya no se registra a mano. La ruta conserva sus guards (un no
   * autorizado sigue recibiendo 403) y responde 410 Gone. El historial y el permiso se conservan.
   */
  @Patch(':id/protocolos/:convocatoriaProtocoloId/resultado')
  @UseGuards(PermissionsGuard)
  @Roles(RoleCode.SECRETARIA)
  @Permissions(Permission.PLENO_RESULTADO_REGISTRAR)
  @ApiOperation({
    summary:
      'Retirado (410): el resultado del pleno lo calcula el sistema a partir de los dictámenes',
  })
  registrarResultadoPleno(): never {
    throw new GoneException(
      'El resultado del pleno lo calcula el sistema a partir de los dictámenes de los evaluadores; ya no se registra a mano.',
    );
  }

  @Patch('places/:id')
  @Roles(RoleCode.SECRETARIA, RoleCode.PRESIDENTE)
  @Audit('PLACE_UPDATED')
  @ApiOperation({
    summary: 'Actualizar un lugar de reunión (Secretaría/Presidente)',
  })
  @ApiOkResponse({ type: PlaceSingleResponseDto })
  async updatePlace(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePlaceDto,
  ): Promise<{
    statusCode: number;
    message: string;
    data: MeetingPlaceDto;
  }> {
    const result = await this.meetingRepository.updatePlace(id, {
      nombre: dto.name || dto.nombre,
      direccion: dto.location || dto.direccion,
      esVirtual: dto.esVirtual,
      enlaceReunion: dto.enlaceReunion,
      activo: dto.isActive ?? dto.activo,
    });
    return {
      statusCode: HttpStatus.OK,
      message: 'Lugar actualizado exitosamente',
      data: toPlaceDto(result),
    };
  }

  @Delete('places/:id')
  @Roles(RoleCode.SECRETARIA, RoleCode.PRESIDENTE)
  @Audit('PLACE_DELETED')
  @ApiOperation({
    summary: 'Eliminar/desactivar un lugar de reunión (Secretaría/Presidente)',
  })
  async deletePlace(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<{ statusCode: number; message: string }> {
    await this.meetingRepository.deletePlace(id);
    return {
      statusCode: HttpStatus.OK,
      message: 'Lugar de reunión desactivado exitosamente.',
    };
  }

  // ==========================================
  // PENDING PROTOCOLS FOR AGENDAS
  // ==========================================

  @Get('pending-protocols')
  @Roles(RoleCode.SECRETARIA, RoleCode.PRESIDENTE)
  @ApiOperation({
    summary:
      'Obtener listado de protocolos pendientes y priorizados para agendar a Pleno',
  })
  @ApiOkResponse({ type: PendingProtocolListResponseDto })
  async getPendingProtocols() {
    const models = await this.meetingRepository.findPendingProtocols();
    return {
      statusCode: HttpStatus.OK,
      message: 'Protocolos pendientes obtenidos exitosamente',
      data: models.map(toPendingProtocol),
    };
  }

  @Get('pending-follow-up-reports')
  @Roles(RoleCode.SECRETARIA, RoleCode.PRESIDENTE)
  @ApiOperation({
    summary: 'Obtener informes de seguimiento presentados sin convocatoria',
    description:
      'Lista los informes en estado PRESENTADO, sin pronunciamiento y no agendados en ninguna convocatoria activa.',
  })
  @ApiOkResponse({ type: PendingFollowUpReportListResponseDto })
  async getPendingFollowUpReports() {
    const models = await this.meetingRepository.findPendingFollowUpReports();
    return {
      statusCode: HttpStatus.OK,
      message: 'Informes de seguimiento pendientes obtenidos exitosamente',
      data: models.map(toPendingFollowUpReport),
    };
  }

  /** TSK-016-SG14b (v1.7.57, decisión 136): candidatas para `renewalRequestIds`. */
  @Get('pending-renewal-requests')
  @Roles(RoleCode.SECRETARIA, RoleCode.PRESIDENTE)
  @ApiOperation({
    summary: 'Obtener solicitudes de renovación pendientes de agendar',
    description:
      'Lista las solicitudes de renovación SOLICITADA o APLAZADA con su fecha efectiva de vencimiento (la mayor entre el vencimiento del aval y el fin de sus prórrogas).',
  })
  @ApiOkResponse({ type: PendingRenewalRequestListResponseDto })
  async getPendingRenewalRequests() {
    const models = await this.meetingRepository.findPendingRenewalRequests();
    return {
      statusCode: HttpStatus.OK,
      message: 'Solicitudes de renovación pendientes obtenidas exitosamente',
      data: models.map(toPendingRenewalRequest),
    };
  }

  // ==========================================
  // MEETINGS CRUD
  // ==========================================

  @Get()
  @Roles(RoleCode.SECRETARIA, RoleCode.PRESIDENTE, RoleCode.EVALUADOR)
  @ApiOperation({
    summary: 'Listar convocatorias con paginación y filtro por estado',
    description:
      'Orden: fechaReunion descendente; las convocatorias sin fecha van al final (NULLS LAST).',
  })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiQuery({ name: 'status', required: false, type: String })
  @ApiOkResponse({ type: MeetingListResponseDto })
  async getMeetings(
    @Query('page') page?: number,
    @Query('limit') limit?: number,
    @Query('status') status?: string,
  ) {
    const result = await this.meetingRepository.findAll({
      page: page ? +page : undefined,
      limit: limit ? +limit : undefined,
      status,
    });
    return {
      statusCode: HttpStatus.OK,
      message: 'Convocatorias obtenidas exitosamente',
      data: result.items.map(toSummary),
      meta: {
        total: result.total,
        page: result.page,
        limit: result.limit,
      },
    };
  }

  /**
   * Tarjeta «Próxima reunión» de Mis pendientes (spec-003 RF-ALR.f.7, TSK-015-N07).
   * Va antes de GET :id para que "next" no llegue a ParseUUIDPipe.
   */
  @Get('next')
  @UseGuards(PermissionsGuard)
  @Roles(RoleCode.SECRETARIA, RoleCode.PRESIDENTE)
  @Permissions(Permission.RESOLUCION_CONVOCATORIAS)
  @ApiOperation({
    summary: 'Próxima reunión del comité (SECRETARIA y PRESIDENTE)',
    description:
      'Convocatoria PROGRAMADA o EN_CURSO más cercana desde el inicio de hoy en America/Guayaquil. ' +
      'data es null si no hay ninguna; informesATratar cuenta los informes de la Sección III.',
  })
  @ApiOkResponse({ type: NextMeetingResponseDto })
  async getNextMeeting(): Promise<{
    statusCode: number;
    message: string;
    data: NextMeetingDto | null;
  }> {
    const model = await this.meetingRepository.findNextMeeting();
    return {
      statusCode: HttpStatus.OK,
      message: model
        ? 'Próxima reunión obtenida exitosamente'
        : 'No hay reuniones próximas',
      data: model ? toNextMeeting(model) : null,
    };
  }

  @Post('calculate-eval-date')
  @Roles(RoleCode.SECRETARIA, RoleCode.PRESIDENTE)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Calcular fecha sugerida de entrega de evaluaciones',
  })
  calculateEvalDate(@Body() dto: CalculateEvalDateDto) {
    const meetingDate = new Date(dto.meetingDate);
    const suggestedEvalSubmissionDeadline =
      this.calculateDatesService.calculateSuggestedEvalDeadline(meetingDate);

    return {
      statusCode: HttpStatus.OK,
      message: 'Fecha de entrega de evaluación calculada exitosamente',
      data: {
        meetingDate: dto.meetingDate,
        suggestedEvalSubmissionDeadline:
          suggestedEvalSubmissionDeadline.toISOString(),
      },
    };
  }

  /** TSK-009-N29 (RF-09.7): convocados de una selección sin guardar; no escribe ni envía nada. */
  @Post('recipients-preview')
  @Roles(RoleCode.SECRETARIA, RoleCode.PRESIDENTE)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Consultar a quién se notificaría al crear la convocatoria',
    description:
      'Lista sin repetidos de los usuarios que recibirían la convocatoria o el aviso de fecha de entrega con la selección indicada. No guarda ni envía nada, ni valida si la selección se puede agendar.',
  })
  @ApiOkResponse({ type: MeetingRecipientsResponseDto })
  async previewRecipients(
    @Body() dto: MeetingRecipientsPreviewDto,
  ): Promise<MeetingRecipientsResponseDto> {
    const recipients = await this.recipientsService.preview(dto);
    return {
      statusCode: HttpStatus.OK,
      message: 'Convocados obtenidos exitosamente',
      data: { total: recipients.length, recipients },
    };
  }

  @Post()
  @Roles(RoleCode.SECRETARIA, RoleCode.PRESIDENTE)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Crear y agendar una convocatoria a Pleno con Orden del Día',
  })
  async createMeeting(@Body() dto: CreateMeetingDto) {
    const params = {
      sessionType: dto.sessionType,
      meetingDate: new Date(dto.meetingDate),
      evalSubmissionDeadline: dto.evalSubmissionDeadline
        ? new Date(dto.evalSubmissionDeadline)
        : undefined,
      locationId: dto.locationId,
      protocolVersionIds: dto.protocolVersionIds,
      followUpReportIds: dto.followUpReportIds,
      renewalRequestIds: dto.renewalRequestIds,
    };

    const result = await this.createMeetingUseCase.execute(params);

    return {
      statusCode: HttpStatus.CREATED,
      message: `Convocatoria ${result.meetingNumber} creada y agendada exitosamente`,
      data: {
        id: result.id,
        meetingNumber: result.meetingNumber,
        sessionType: dto.sessionType,
        meetingDate: dto.meetingDate,
        evalSubmissionDeadline: dto.evalSubmissionDeadline,
        agendaPdfUrl: result.pdfUrl,
        // TSK-016-SG08c: revisores de informes omitidos (aditivo).
        omittedInformeReviewers: result.omittedInformeReviewers,
      },
      advertencias: result.warnings,
    };
  }

  @Get(':id')
  @Roles(RoleCode.SECRETARIA, RoleCode.PRESIDENTE, RoleCode.EVALUADOR)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Obtener detalle estructurado de una convocatoria por ID',
  })
  @ApiOkResponse({ type: MeetingDetailResponseDto })
  async getMeeting(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request & { user: JwtPayload },
  ) {
    // TSK-016-SG08e (decisión 63): revisionesResumen solo para quien tiene EVALUACION_INFORMES.
    const meeting = await this.meetingRepository.findById(id, {
      withReviewSummary: (req.user?.permissions ?? []).includes(
        Permission.EVALUACION_INFORMES,
      ),
    });
    if (!meeting) {
      throw new NotFoundException(`Convocatoria con ID ${id} no encontrada.`);
    }

    return {
      statusCode: HttpStatus.OK,
      message: 'Convocatoria obtenida exitosamente',
      data: toDetail(meeting),
    };
  }

  @Get(':id/pdf')
  @Roles(RoleCode.SECRETARIA, RoleCode.PRESIDENTE, RoleCode.EVALUADOR)
  @ApiOperation({
    summary: 'Descargar el PDF oficial del Orden del Día de la Convocatoria',
  })
  async downloadMeetingPdf(
    @Param('id', ParseUUIDPipe) id: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const meeting = await this.meetingRepository.findById(id);
    if (!meeting) {
      throw new NotFoundException(`Convocatoria con ID ${id} no encontrada.`);
    }

    const uploadDir = path.resolve(process.cwd(), 'uploads', 'convocatorias');
    const fileName = `convocatoria-${meeting.meetingNumber || id}-orden-del-dia.pdf`;
    const filePath = path.join(uploadDir, fileName);

    let pdfBuffer: Buffer;
    if (fs.existsSync(filePath)) {
      pdfBuffer = fs.readFileSync(filePath);
    } else {
      await this.pdfGenerator.generateAgendaPdf(id);
      if (fs.existsSync(filePath)) {
        pdfBuffer = fs.readFileSync(filePath);
      } else {
        throw new NotFoundException(
          'El PDF de la convocatoria no está disponible.',
        );
      }
    }

    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${fileName}"`,
    });

    return new StreamableFile(pdfBuffer);
  }
}
