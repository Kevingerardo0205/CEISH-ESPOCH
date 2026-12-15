import {
  Controller,
  Get,
  Post,
  Body,
  Query,
  UseGuards,
  Request,
  ParseIntPipe,
  Patch,
  Param,
  Delete,
  UnauthorizedException,
  BadRequestException,
} from '@nestjs/common';
import { JwtPayload } from '../../../../modules/auth/infrastructure/strategies/jwt.strategy';
import { EvaluationsService } from '../../application/services/evaluations.service';
import { EvaluationConsolidationService } from '../../application/services/evaluation-consolidation.service';
import { SubmitEvaluationDto } from '../../application/dtos/submit-evaluation.dto';
import {
  CreateEvaluatorProfileDto,
  UpdateEvaluatorProfileDto,
} from '../../application/dtos/evaluator-profile-crud.dto';
import { SubmitPeerRiskDto } from '../../application/dtos/submit-peer-risk.dto';

import { JwtAuthGuard } from '../../../../shared/guards/jwt-auth.guard';
import { RolesGuard } from '../../../../shared/guards/roles.guard';
import { Audit } from '../../../../shared/decorators/audit.decorator';
import { PermissionsGuard } from '../../../../shared/guards/permissions.guard';
import { Permissions } from '../../../../shared/decorators/permissions.decorator';
import { Permission } from '../../../../shared/enums/permission.enum';
import { Roles } from '../../../../shared/decorators/roles.decorator';
import {
  AssignEvaluatorsDto,
  ReassignEvaluatorDto,
  DesignatePlenumRiskDto,
  ReplenishEvaluatorDto,
} from '../../application/dtos/evaluator-dtos';
import { ReplenishEvaluatorUseCase } from '../../application/use-cases/replenish-evaluator.use-case';
import { GetEvaluatorReplenishmentUseCase } from '../../application/use-cases/get-evaluator-replenishment.use-case';
import { AssignEvaluatorsUseCase } from '../../application/use-cases/assign-evaluators.use-case';
import { ReassignEvaluatorUseCase } from '../../application/use-cases/reassign-evaluator.use-case';
import { SubmitEvaluationUseCase } from '../../application/use-cases/submit-evaluation.use-case';
import { GetReassignmentHistoryUseCase } from '../../application/use-cases/get-reassignment-history.use-case';
import { GetActiveAssignmentsUseCase } from '../../application/use-cases/get-active-assignments.use-case';
import { RequestFollowUpReviewUploadUseCase } from '../../application/use-cases/request-follow-up-review-upload.use-case';
import { SubmitFollowUpReviewUseCase } from '../../application/use-cases/submit-follow-up-review.use-case';
import {
  RequestFollowUpReviewUploadDto,
  SubmitFollowUpReviewDto,
} from '../../application/dtos/submit-follow-up-review.dto';
import {
  ApiTags,
  ApiOperation,
  ApiBearerAuth,
  ApiQuery,
} from '@nestjs/swagger';

import { EvaluatorAssignmentAdapterService } from '../../application/services/evaluator-assignment-adapter.service';

/** TSK-016-SG08d: id de la asignación de un informe (evaluacion.asignaciones_informe). */
const FOLLOW_UP_ASSIGNMENT_ID_PIPE = new ParseIntPipe({
  exceptionFactory: () => new BadRequestException('ID de asignación inválido'),
});

@ApiTags('evaluations')
@ApiBearerAuth()
@Controller('evaluations')
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
export class EvaluationsController {
  constructor(
    private readonly evaluationsService: EvaluationsService,
    private readonly consolidationService: EvaluationConsolidationService,
    private readonly assignEvaluatorsUseCase: AssignEvaluatorsUseCase,
    private readonly reassignEvaluatorUseCase: ReassignEvaluatorUseCase,
    private readonly submitEvaluationUseCase: SubmitEvaluationUseCase,
    private readonly assignmentAdapterService: EvaluatorAssignmentAdapterService,
    private readonly getReassignmentHistoryUseCase: GetReassignmentHistoryUseCase,
    private readonly getActiveAssignmentsUseCase: GetActiveAssignmentsUseCase,
    private readonly replenishEvaluatorUseCase: ReplenishEvaluatorUseCase,
    private readonly getEvaluatorReplenishmentUseCase: GetEvaluatorReplenishmentUseCase,
    private readonly requestFollowUpReviewUploadUseCase: RequestFollowUpReviewUploadUseCase,
    private readonly submitFollowUpReviewUseCase: SubmitFollowUpReviewUseCase,
  ) {}

  @Get('consolidate/:protocolId')
  @Permissions(Permission.EVALUACION_INFORMES)
  @ApiOperation({
    summary: 'Consolidar informes de evaluación para un protocolo (Anexo 12)',
  })
  async consolidate(@Param('protocolId', ParseIntPipe) protocolId: number) {
    return this.consolidationService.consolidate(protocolId);
  }

  @Get('evaluators/dashboard')
  @Permissions(Permission.EVALUATORS_WORKLOAD_VIEW)
  @ApiOperation({
    summary: 'Obtener carga de trabajo de evaluadores (Dashboard Presidenta)',
  })
  @ApiQuery({
    name: 'profileId',
    required: false,
    description: 'Filtrar por ID de perfil (Salud, Jurídico, etc.)',
  })
  async getDashboard(@Query('profileId') profileId?: number) {
    return this.evaluationsService.getEvaluatorsDashboard(
      profileId ? +profileId : undefined,
    );
  }

  @Get('my-assignments')
  @Permissions(Permission.EVALUATION_VIEW_MINE)
  @ApiOperation({
    summary: 'Listar protocolos asignados oficialmente al evaluador logueado',
  })
  async getMyAssignments(@Request() req: Request & { user: JwtPayload }) {
    return this.evaluationsService.getMyAssignments(req.user.id);
  }

  @Get('my-follow-up-assignments')
  @Roles('EVALUADOR')
  @ApiOperation({
    summary:
      'Listar informes de seguimiento asignados para revisión al evaluador logueado (TSK-016-SG08c)',
  })
  async getMyFollowUpAssignments(
    @Request() req: Request & { user: JwtPayload },
  ) {
    return this.evaluationsService.getMyFollowUpAssignments(req.user.id);
  }

  @Post('follow-up-assignments/:id/upload-url')
  @Roles('EVALUADOR')
  @ApiOperation({
    summary:
      'URL firmada para subir el PDF del Anexo 19 de una asignación de informe (TSK-016-SG08d)',
  })
  async requestFollowUpReviewUpload(
    @Param('id', FOLLOW_UP_ASSIGNMENT_ID_PIPE) id: number,
    // El DTO no aporta datos: existe para que ValidationPipe rechace propiedades extra (400).
    @Body() _dto: RequestFollowUpReviewUploadDto,
    @Request() req: Request & { user: JwtPayload },
  ) {
    return this.requestFollowUpReviewUploadUseCase.execute(id, req.user.id);
  }

  @Post('follow-up-assignments/:id/submit')
  @Roles('EVALUADOR')
  @Audit('FOLLOW_UP_REVIEW_SUBMITTED')
  @ApiOperation({
    summary:
      'Evaluador entrega el Anexo 19 de un informe de seguimiento (TSK-016-SG08d)',
  })
  async submitFollowUpReview(
    @Param('id', FOLLOW_UP_ASSIGNMENT_ID_PIPE) id: number,
    @Body() dto: SubmitFollowUpReviewDto,
    @Request() req: Request & { user: JwtPayload },
  ) {
    return this.submitFollowUpReviewUseCase.execute(id, dto, req.user.id);
  }

  @Post('submit')
  @Permissions(Permission.EVALUATION_FILL)
  @Audit('EVALUATION_SUBMITTED')
  @ApiOperation({ summary: 'Evaluador envía dictamen final de evaluación' })
  async submit(
    @Body() dto: SubmitEvaluationDto,
    @Request() req: Request & { user: JwtPayload },
  ) {
    return this.evaluationsService.submitEvaluation(dto, req.user.id);
  }

  @Get('profiles')
  @ApiOperation({ summary: 'Listar todos los perfiles de evaluadores' })
  async getProfiles() {
    return this.evaluationsService.getProfiles();
  }

  @Post('profiles')
  @Permissions(Permission.PERMISSIONS_MANAGE)
  @Audit('EVALUATOR_PROFILE_CREATED')
  async createProfile(@Body() dto: CreateEvaluatorProfileDto) {
    return this.evaluationsService.createProfile(dto);
  }

  @Patch('profiles/:id')
  @Permissions(Permission.PERMISSIONS_MANAGE)
  @Audit('EVALUATOR_PROFILE_UPDATED')
  async updateProfile(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateEvaluatorProfileDto,
  ) {
    return this.evaluationsService.updateProfile(id, dto);
  }

  @Delete('profiles/:id')
  @Permissions(Permission.PERMISSIONS_MANAGE)
  @Audit('EVALUATOR_PROFILE_DELETED')
  async deleteProfile(@Param('id', ParseIntPipe) id: number) {
    return this.evaluationsService.deleteProfile(id);
  }

  @Get('protocols/pending-peer-assignment')
  @Permissions(Permission.EVALUATORS_ASSIGN)
  @ApiOperation({
    summary:
      'Listar protocolos completados pendientes de asignación de pares evaluadores (Secretaría)',
  })
  async getProtocolsPendingPeerAssignment() {
    return this.evaluationsService.getProtocolsPendingPeerAssignment();
  }

  // Ruta de dos segmentos: no choca con `protocols/:protocolId/replenishment` (tres).
  @Get('protocols/pending-replenishment')
  @Roles('SECRETARIA', 'PRESIDENTE')
  @Permissions(Permission.EVALUATORS_ASSIGN)
  @ApiOperation({
    summary:
      'Versiones en espera de completar su grupo de evaluadores (versión vigente mayor que 1, sin activar ni agendar): protocolo, versión, etapa, composición que falta, activos, meta y requeridos (spec-003 RF-14.15, TSK-015-N28-6c-3)',
  })
  async getProtocolsPendingReplenishment() {
    return this.getEvaluatorReplenishmentUseCase.listWaiting();
  }

  @Post('protocols/:id/assign-peer-evaluators')
  @Roles('PRESIDENTE')
  @Permissions(Permission.EVALUATORS_ASSIGN)
  @Audit('PEER_EVALUATORS_ASSIGNED')
  @ApiOperation({
    summary:
      'La Presidente asigna los evaluadores pares: tipo de revisión (EXPEDITA o PLENO) y al menos 2 evaluadores con su perfil; Anexo 10 para todos menos Sociedad civil (RF-12.1, RF-12.2a).',
  })
  async assignPeerEvaluators(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: AssignEvaluatorsDto,
    @Request() req: Request & { user?: JwtPayload },
  ) {
    return this.assignmentAdapterService.adaptAndAssign(
      id,
      dto,
      this.requireUserId(req),
    );
  }

  @Post('assign')
  @Roles('PRESIDENTE')
  @Permissions(Permission.EVALUATORS_ASSIGN)
  @Audit('PEER_EVALUATORS_ASSIGNED')
  @ApiOperation({
    summary:
      'La Presidente asigna los evaluadores pares de un protocolo (protocolId obligatorio en el cuerpo): tipo de revisión y al menos 2 evaluadores con su perfil (RF-12.1).',
  })
  async assignEvaluators(
    @Body() dto: AssignEvaluatorsDto,
    @Request() req: Request & { user?: JwtPayload },
  ) {
    if (
      dto.protocolId === undefined ||
      dto.protocolId === null ||
      String(dto.protocolId).trim() === ''
    ) {
      throw new BadRequestException('El ID del protocolo es obligatorio.');
    }
    return this.assignEvaluatorsUseCase.execute({
      protocolId: dto.protocolId,
      versionId: dto.versionId,
      reviewType: dto.reviewType,
      evaluators: dto.evaluators,
      assignedByUserId: this.requireUserId(req),
    });
  }

  @Post('reassign')
  @Roles('SECRETARIA', 'PRESIDENTE')
  @Permissions(Permission.EVALUATORS_ASSIGN)
  @Audit('EVALUATOR_REASSIGNED')
  @ApiOperation({
    summary:
      'Reasignar un evaluador por vencimiento de plazo o conflicto de interés preservando historial inmutable',
  })
  async reassignEvaluator(
    @Body() dto: ReassignEvaluatorDto,
    @Request() req: Request & { user?: JwtPayload },
  ) {
    const adminUserId = this.requireUserId(req);
    return this.reassignEvaluatorUseCase.execute(dto, adminUserId);
  }

  @Get('completion-status/:protocolId')
  @Roles('SECRETARIA', 'PRESIDENTE', 'EVALUADOR')
  @Permissions(Permission.EVALUATORS_ASSIGN, Permission.EVALUATION_VIEW_MINE)
  @ApiOperation({
    summary:
      'Consultar si el protocolo tiene el 100% de evaluaciones completadas',
  })
  async getCompletionStatus(
    @Param('protocolId', ParseIntPipe) protocolId: number,
  ) {
    const isComplete =
      await this.submitEvaluationUseCase.isCompletion100PercentByProtocolId(
        protocolId,
      );
    return {
      protocolId,
      isCompletion100Percent: isComplete,
    };
  }

  @Get('peer-assignments/my-pending')
  @Permissions(Permission.EVALUATION_VIEW_MINE)
  @ApiOperation({
    summary:
      'Listar asignaciones de riesgo pendientes para el evaluador par logueado',
  })
  async getMyPendingPeerAssignments(
    @Request() req: Request & { user: JwtPayload },
  ) {
    return this.evaluationsService.getMyPendingPeerAssignments(req.user.id);
  }

  @Post('peer-assignments/:id/submit-risk')
  @Permissions(Permission.EVALUATION_FILL)
  @Audit('PEER_RISK_SUBMITTED')
  @ApiOperation({
    summary:
      'Evaluador par envía su propuesta de nivel de riesgo para el protocolo',
  })
  async submitPeerRiskLevel(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: SubmitPeerRiskDto,
    @Request() req: Request & { user: JwtPayload },
  ) {
    return this.evaluationsService.submitPeerRiskLevel(id, req.user.id, dto);
  }

  @Patch('protocols/:protocolId/risk-level')
  @Roles('SECRETARIA')
  @Permissions(Permission.EVALUATORS_ASSIGN)
  @ApiOperation({
    summary:
      'Secretaría registra el nivel de riesgo acordado en sesión del pleno (RF-12.2f)',
  })
  async designatePlenumRiskLevel(
    @Param('protocolId', ParseIntPipe) protocolId: number,
    @Body() dto: DesignatePlenumRiskDto,
    @Request() req: Request & { user: JwtPayload },
  ) {
    return this.evaluationsService.designatePlenumRiskLevel(
      protocolId,
      dto,
      req.user.id,
    );
  }

  @Get('evaluators/active')
  @Permissions(Permission.EVALUATORS_ASSIGN, Permission.EVALUATORS_SUGGEST)
  @ApiOperation({
    summary:
      'Listar evaluadores activos del sistema para el modal de asignación de pares',
  })
  async getActiveEvaluators() {
    return this.evaluationsService.getActiveEvaluators();
  }

  @Get('submit/protocol/:protocolId')
  @ApiOperation({
    summary: 'Obtener información de evaluación/conformidad para un protocolo',
  })
  async getSubmitProtocolInfo(
    @Param('protocolId', ParseIntPipe) protocolId: number,
    @Request() req: Request & { user: JwtPayload },
  ) {
    return this.evaluationsService.getSubmitProtocolInfo(
      protocolId,
      req.user.id,
    );
  }

  @Get(':id/checklist-details')
  @Permissions(Permission.EVALUATION_VIEW_MINE)
  @ApiOperation({
    summary:
      'Consultar los ítems relacionales del checklist (Anexo 9) de una evaluación específica. ' +
      'Retorna cada ítem enriquecido con su descripción canónica y estadísticas de cumplimiento por criterio técnico (Ética, Metodología, Jurídica).',
  })
  async getChecklistDetails(@Param('id', ParseIntPipe) id: number) {
    return this.evaluationsService.getEvaluationChecklistDetails(id);
  }

  @Get(':id/document')
  @Permissions(Permission.EVALUATION_VIEW_MINE)
  @ApiOperation({
    summary:
      'Obtener URL firmada (30 min) para descargar el PDF del Anexo 9 auto-generado. ' +
      'Solo disponible para evaluaciones de tipo Revisión Expedita. El PDF se almacena en Cloudflare R2.',
  })
  async getEvaluationDocument(
    @Param('id', ParseIntPipe) id: number,
    @Request() req: Request & { user: JwtPayload },
  ) {
    return this.evaluationsService.getEvaluationDocumentUrl(id, req.user);
  }

  @Get(':id/document/docx')
  @Permissions(Permission.EVALUATION_VIEW_MINE)
  @ApiOperation({
    summary:
      'Obtener URL firmada (30 min) para descargar el DOCX Word del Anexo 9 auto-generado. ' +
      'Solo disponible para evaluaciones de tipo Revisión Expedita. El DOCX se almacena en Cloudflare R2. ' +
      'El campo filename de la respuesta indica el nombre sugerido para guardar el archivo.',
  })
  async getEvaluationDocumentDocx(
    @Param('id', ParseIntPipe) id: number,
    @Request() req: Request & { user: JwtPayload },
  ) {
    return this.evaluationsService.getEvaluationDocxUrl(id, req.user);
  }

  @Get('protocol/:protocolId/observations')
  @ApiOperation({
    summary:
      'Obtener observaciones detalladas y consolidadas de cada evaluador para un protocolo (Investigador/Secretaría)',
  })
  async getProtocolObservationsForInvestigator(
    @Param('protocolId', ParseIntPipe) protocolId: number,
    @Request() req: Request & { user: JwtPayload },
  ) {
    return this.evaluationsService.getObservationsForInvestigator(
      protocolId,
      req.user.id,
      req.user.permissions,
    );
  }

  @Get('protocol/:protocolId/reassignment-history')
  @Roles('SECRETARIA', 'PRESIDENTE')
  @Permissions(Permission.EVALUATORS_ASSIGN)
  @ApiOperation({
    summary:
      'Consultar el historial inmutable de reasignaciones de evaluadores para un protocolo [RF-12.3]',
  })
  async getReassignmentHistory(
    @Param('protocolId', ParseIntPipe) protocolId: number,
  ) {
    return this.getReassignmentHistoryUseCase.execute(protocolId);
  }

  @Get('protocol/:protocolId/active-assignments')
  @Roles('SECRETARIA', 'PRESIDENTE')
  @Permissions(Permission.EVALUATORS_ASSIGN)
  @ApiOperation({
    summary:
      'Listar asignaciones activas (estados SUGGESTED/ASSIGNED/COMPLETED) de la versión activa de un protocolo (o la 1 si no tiene), o de la versión indicada con ?version=N [RF-12.4]',
  })
  @ApiQuery({
    name: 'version',
    required: false,
    type: Number,
    description:
      'Número de versión (entero ≥ 1). Sin valor, la versión activa. Si la versión no existe en el protocolo, 404.',
  })
  async getActiveAssignments(
    @Param('protocolId', ParseIntPipe) protocolId: number,
    @Query('version') versionRaw?: string,
  ) {
    return this.getActiveAssignmentsUseCase.execute(
      protocolId,
      this.parseActiveVersionQuery(versionRaw),
    );
  }

  // TSK-015-N28-6j: version opcional; debe ser un entero ≥ 1 (0, negativos y texto → 400).
  private parseActiveVersionQuery(versionRaw?: string): number | undefined {
    if (versionRaw === undefined) return undefined;
    if (!/^\d+$/.test(versionRaw) || Number(versionRaw) < 1) {
      throw new BadRequestException(
        'El parámetro version debe ser un entero mayor o igual a 1.',
      );
    }
    return Number(versionRaw);
  }

  @Patch('protocols/:protocolId/recalculate-status')
  @Roles('SECRETARIA', 'PRESIDENTE')
  @Permissions(Permission.EVALUATORS_ASSIGN)
  @ApiOperation({
    summary:
      'Recalcular y reparar el estado EVALUADO (14) de un protocolo cuyos dictámenes están completos [TSK-002-N34]',
  })
  async recalculateProtocolStatus(
    @Param('protocolId', ParseIntPipe) protocolId: number,
  ) {
    return this.submitEvaluationUseCase.finalizeIfComplete(protocolId);
  }

  @Post('protocols/:protocolId/replenishment')
  @Roles('PRESIDENTE')
  @Permissions(Permission.EVALUATORS_ASSIGN)
  @Audit('EVALUATOR_REPLENISHMENT')
  @ApiOperation({
    summary:
      'La Presidente repone una persona { evaluatorId, profile } o declara completo el grupo { declareComplete: true, reason } en una versión posterior a la primera sin activar (spec-003 RF-14.15)',
  })
  async replenishEvaluator(
    @Param('protocolId', ParseIntPipe) protocolId: number,
    @Body() dto: ReplenishEvaluatorDto,
    @Request()
    req: Request & {
      user?: JwtPayload;
      ip?: string;
      auditDetails?: Record<string, unknown>;
    },
  ) {
    const result = await this.replenishEvaluatorUseCase.execute({
      protocolId,
      versionId: dto.versionId,
      evaluatorId: dto.evaluatorId,
      profile: dto.profile,
      declareComplete: dto.declareComplete,
      reason: dto.reason,
      userId: this.requireUserId(req),
      ipAddress: req.ip,
    });
    // El interceptor de auditoría guarda estos datos en lugar del cuerpo.
    req.auditDetails = {
      protocolId,
      versionId: result.versionId,
      evaluatorId: dto.evaluatorId,
      profile: dto.profile,
      reason: dto.reason,
      activeCount: result.activeCount,
    };
    return result;
  }

  @Get('protocols/:protocolId/replenishment')
  @Roles('SECRETARIA', 'PRESIDENTE')
  @Permissions(Permission.EVALUATORS_ASSIGN)
  @ApiOperation({
    summary:
      'Estado derivado de la reposición de la versión vigente: etapa, composición, meta, conteos, omitidos, candidatos y asignaciones (spec-003 RF-14.15)',
  })
  async getEvaluatorReplenishment(
    @Param('protocolId', ParseIntPipe) protocolId: number,
  ) {
    return this.getEvaluatorReplenishmentUseCase.execute(protocolId);
  }

  /** Id numérico del usuario autenticado; si no es válido, 401. */
  private requireUserId(req: Request & { user?: JwtPayload }): number {
    const rawId = req.user?.id;
    const n: number =
      typeof rawId === 'number'
        ? rawId
        : typeof rawId === 'string' && /^\d+$/.test(rawId)
          ? Number(rawId)
          : NaN;
    if (!Number.isInteger(n) || n <= 0) {
      throw new UnauthorizedException(
        'El usuario autenticado no tiene un identificador válido.',
      );
    }
    return n;
  }
}
