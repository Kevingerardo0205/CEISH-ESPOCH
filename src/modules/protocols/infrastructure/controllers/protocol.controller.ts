import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Query,
  UseGuards,
  Request,
  BadRequestException,
} from '@nestjs/common';
import { Request as ExpressRequest } from 'express';
import { ProtocolsService } from '../../application/services/protocols.service';
import { RequirementsService } from '../../application/services/requirements.service';
import { RequirementMapper } from '../../application/mappers/requirement.mapper';
import { CreateProtocolDto } from '../../application/dtos/create-protocol.dto';
import { QueryProtocolDto } from '../../application/dtos/query-protocol.dto';
import { ListProtocolsQueryDto } from '../../application/dtos/list-protocols-query.dto';
import { Audit } from '../../../../shared/decorators/audit.decorator';
import { ProtocolMapper } from '../../application/mappers/protocol.mapper';
import { JwtAuthGuard } from '../../../../shared/guards/jwt-auth.guard';
import { RolesGuard } from '../../../../shared/guards/roles.guard';
import { PermissionsGuard } from '../../../../shared/guards/permissions.guard';
import { Roles } from '../../../../shared/decorators/roles.decorator';
import { Permissions } from '../../../../shared/decorators/permissions.decorator';
import { Permission } from '../../../../shared/enums/permission.enum';
import { RoleCode } from '../../../auth/domain/enums/role.enum';
import {
  ApiTags,
  ApiOperation,
  ApiBearerAuth,
  ApiQuery,
} from '@nestjs/swagger';
import { StudyTypeCode } from '../../domain/enums/study-type.enum';
import { ReceptionStatus } from '../../domain/enums/reception-status.enum';
import { UploadDocumentDto } from '../../../reception/application/dtos/upload-document.dto';
import {
  isValidPdfExtension,
  sanitizeFilenameBackend,
} from '../../../../shared/utils/validation';
import { omitPersonalData } from '../../../../shared/utils/omit-personal-data';

/**
 * Claves que no se guardan en `datos_nuevos` de la auditoría del protocolo, en ningún nivel
 * (spec-001 RF-02.6 b, decisión 09/11/2026). Las reutiliza PROTOCOL_UPDATED (RF-02.8 g).
 */
const PROTOCOL_AUDIT_OMITTED_KEYS: readonly string[] = [
  'identification',
  'phone',
  'sponsorPhone',
  'contactPhone',
  'sponsorRuc',
];

@ApiTags('protocols')
@ApiBearerAuth()
@Controller('protocols')
@UseGuards(JwtAuthGuard)
export class ProtocolController {
  constructor(
    private readonly protocolsService: ProtocolsService,
    private readonly requirementsService: RequirementsService,
  ) {}

  /** RF-EST.3 (TSK-001.4): solo SECRETARIA y PRESIDENTE, con PROTOCOLOS_LISTAR. */
  @Get()
  @UseGuards(RolesGuard, PermissionsGuard)
  @Roles(RoleCode.SECRETARIA, RoleCode.PRESIDENTE)
  @Permissions(Permission.PROTOCOLOS_LISTAR)
  @ApiOperation({
    summary:
      'Listar protocolos con búsqueda, año y etapa (SECRETARIA y PRESIDENTE)',
  })
  async findAll(@Query() query: ListProtocolsQueryDto) {
    return this.protocolsService.findAll(query, { excludeDrafts: true });
  }

  // Las rutas estáticas deben ir ANTES de las rutas dinámicas como :id
  @Get('study-types')
  @ApiOperation({ summary: 'Obtener catálogo de tipos de estudio activos' })
  async getStudyTypes() {
    return this.protocolsService.findAllStudyTypes();
  }

  @Get('risk-levels')
  @ApiOperation({ summary: 'Obtener catálogo de niveles de riesgo activos' })
  async getRiskLevels() {
    return this.protocolsService.findAllRiskLevels();
  }

  @Get('mis-protocolos')
  @ApiOperation({ summary: 'Listar los protocolos del investigador logueado' })
  async findMyProtocols(
    @Query() query: QueryProtocolDto,
    @Request()
    req: ExpressRequest & {
      user: { id: number; roles: string[]; permissions: string[] };
    },
  ) {
    query.investigatorId = req.user.id;
    return this.protocolsService.findAll(query);
  }

  @Get('mis-subsanaciones')
  @ApiOperation({
    summary:
      'Listar los protocolos en fase de subsanación de observaciones del investigador logueado',
  })
  async findMySubsanaciones(
    @Request()
    req: ExpressRequest & {
      user: { id: number; roles: string[]; permissions: string[] };
    },
  ) {
    const investigatorId = req.user.id;
    return this.protocolsService.findAll({
      investigatorId,
      receptionStatus: ReceptionStatus.EVALUACION_SUBSANACIONES,
    });
  }

  @Get('checklist/:id')
  @ApiOperation({
    summary: 'Obtener el checklist de requisitos de un protocolo',
  })
  async getChecklist(
    @Param('id') id: string,
    @Request()
    req: ExpressRequest & {
      user: { id: number; roles: string[]; permissions: string[] };
    },
  ) {
    const protocolId = parseInt(id, 10);
    const protocol = await this.protocolsService.findOne(protocolId);

    // Validar propiedad
    const isOwner = protocol.principalInvestigatorId === req.user.id;
    const isCoInvestigator = protocol.investigators?.some(
      (inv) => inv.userId === req.user.id,
    );

    if (!isOwner && !isCoInvestigator) {
      throw new BadRequestException(
        'No tienes permiso para ver el checklist de este protocolo',
      );
    }

    // RF-18.1 b (TSK-001.18): templateCode por fila, sin quitar ni renombrar campos.
    // TSK-015-N28-3: solo el checklist de la versión vigente.
    const checklist = RequirementMapper.delaVersion(
      protocol.checklist,
      protocol.versionActualId,
    );
    const templateCodes = await this.requirementsService.resolveTemplateCodes(
      checklist.map((row) => row.requirementCode),
    );
    return checklist.map((row) => ({
      ...row,
      templateCode: templateCodes.get(row.requirementCode) ?? null,
    }));
  }

  @Post(':id/upload-document')
  @ApiOperation({
    summary:
      'Registrar un documento asociado a un requisito en la DB (Investigador)',
  })
  @Audit('DOCUMENT_UPLOADED')
  async uploadDocument(
    @Param('id') id: string,
    @Body() dto: UploadDocumentDto,
    @Request()
    req: ExpressRequest & {
      user: { id: number; roles: string[]; permissions: string[] };
    },
  ) {
    if (!dto.path) {
      throw new BadRequestException(
        'La ruta/clave (path) del archivo es obligatoria',
      );
    }
    if (!dto.fileName) {
      throw new BadRequestException(
        'El nombre del archivo (fileName) es obligatorio',
      );
    }

    if (!isValidPdfExtension(dto.fileName)) {
      throw new BadRequestException('El archivo debe tener formato PDF');
    }

    dto.fileName = sanitizeFilenameBackend(dto.fileName);

    const protocolId = parseInt(id, 10);
    dto.protocolId = protocolId;

    const protocol = await this.protocolsService.findOne(protocolId);

    // Validar propiedad
    const isOwner = protocol.principalInvestigatorId === req.user.id;
    const isCoInvestigator = protocol.investigators?.some(
      (inv) => inv.userId === req.user.id,
    );

    if (!isOwner && !isCoInvestigator) {
      throw new BadRequestException(
        'No tienes permiso para subir documentos a este protocolo',
      );
    }

    return this.protocolsService.uploadDocument(dto, req.user.id);
  }

  @Get('requirements')
  @ApiOperation({
    summary: 'Obtener requisitos dinámicos según el tipo de estudio y flags',
  })
  @ApiQuery({ name: 'tipo', enum: StudyTypeCode })
  @ApiQuery({ name: 'muestras', type: Boolean, required: false })
  @ApiQuery({ name: 'vulnerable', type: Boolean, required: false })
  @ApiQuery({ name: 'multicentrico', type: Boolean, required: false })
  @ApiQuery({ name: 'riesgoMayor', type: Boolean, required: false })
  @ApiQuery({ name: 'institucionesPublicas', type: Boolean, required: false })
  @ApiQuery({ name: 'tesis', type: Boolean, required: false })
  async getRequirements(
    @Query('tipo') tipo: string,
    @Query('muestras') muestras?: string,
    @Query('vulnerable') vulnerable?: string,
    @Query('multicentrico') multicentrico?: string,
    @Query('riesgoMayor') riesgoMayor?: string,
    @Query('institucionesPublicas') institucionesPublicas?: string,
    @Query('tesis') tesis?: string,
  ) {
    return this.requirementsService.calcularRequeridos(tipo as any, {
      muestras: muestras === 'true',
      vulnerable: vulnerable === 'true',
      multicentrico: multicentrico === 'true',
      riesgoMayor: riesgoMayor === 'true',
      institucionesPublicas: institucionesPublicas === 'true',
      tesis: tesis === 'true',
    });
  }

  /**
   * RF-02.10 (TSK-001.26): investigador principal, PROTOCOLOS_LISTAR (sin borradores) o
   * evaluador asignado; los demás reciben 404.
   */
  @Get(':id')
  @ApiOperation({ summary: 'Obtener un protocolo por ID' })
  async findOne(
    @Param('id') id: string,
    @Request()
    req: ExpressRequest & {
      user: { id: number; roles: string[]; permissions: string[] };
    },
  ) {
    // Si llegamos aquí con 'risk-levels', es que NestJS no hizo match arriba
    if (id === 'risk-levels' || id === 'study-types') {
      throw new BadRequestException(
        `Ruta crítica detectada en findOne: ${id}. Esto no debería pasar.`,
      );
    }

    const numericId = parseInt(id, 10);
    if (isNaN(numericId)) {
      throw new BadRequestException('ID de protocolo debe ser un número');
    }

    const protocol = await this.protocolsService.findOneForReader(
      numericId,
      req.user,
    );
    return ProtocolMapper.toListResponse(protocol);
  }

  @Post(':id/submit')
  @ApiOperation({
    summary: 'Enviar el protocolo para revisión técnica (Investigador)',
  })
  @Audit('PROTOCOL_SUBMITTED')
  async submit(
    @Param('id') id: string,
    @Request()
    req: ExpressRequest & {
      user: { id: number; roles: string[]; permissions: string[] };
    },
  ) {
    const protocolId = parseInt(id, 10);
    const protocol = await this.protocolsService.findOne(protocolId);

    // Validar propiedad
    const isOwner = protocol.principalInvestigatorId === req.user.id;
    if (!isOwner) {
      throw new BadRequestException(
        'Solo el investigador principal puede enviar el protocolo para revisión',
      );
    }

    return this.protocolsService.submit(protocolId);
  }

  @Post(':id/accept-timeline')
  @ApiOperation({
    summary:
      'Aceptar el sometimiento a los tiempos y reglamentos del comité (Investigador)',
  })
  @Audit('PROTOCOL_TIMELINE_ACCEPTED')
  async acceptTimeline(
    @Param('id') id: string,
    @Request()
    req: ExpressRequest & {
      user: { id: number; roles: string[]; permissions: string[] };
    },
  ) {
    const protocolId = parseInt(id, 10);
    const ipAddress = req.ip || req.connection.remoteAddress || 'unknown';
    return this.protocolsService.acceptTimeline(
      protocolId,
      req.user.id,
      ipAddress,
    );
  }

  /** RF-02.9 c (TSK-001.22): solo el rol INVESTIGADOR crea protocolos. */
  @Post()
  @UseGuards(RolesGuard)
  @Roles(RoleCode.INVESTIGADOR)
  @ApiOperation({ summary: 'Crear un nuevo protocolo (INVESTIGADOR)' })
  @Audit('PROTOCOL_CREATED')
  async create(
    @Body() dto: CreateProtocolDto,
    @Request()
    req: ExpressRequest & {
      user: { id: number; roles: string[]; permissions: string[] };
      auditDetails?: unknown;
    },
  ) {
    // RF-02.6 b (TSK-001.9): AuditInterceptor guarda auditDetails en lugar del cuerpo completo.
    req.auditDetails = omitPersonalData(
      req.body as unknown,
      PROTOCOL_AUDIT_OMITTED_KEYS,
    );
    const ipAddress = req.ip || req.connection.remoteAddress || '';
    const protocol = await this.protocolsService.create(
      dto,
      req.user.id,
      ipAddress,
    );
    return ProtocolMapper.toResponse(protocol);
  }
}
