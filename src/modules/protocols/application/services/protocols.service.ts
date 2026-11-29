import {
  Injectable,
  NotFoundException,
  ConflictException,
  Inject,
  forwardRef,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  FindAllProtocolsOptions,
  IProtocolRepository,
} from '../../domain/ports/protocol.repository.port';
import {
  canSubmitProtocol,
  mensajeSolicitudesSinDocumento,
} from '../../domain/services/can-submit-protocol';
import { ProtocolOrmEntity } from '../../infrastructure/database/protocol.entity.orm';
import { StudyTypeOrmEntity } from '../../infrastructure/database/study-type.entity.orm';
import { RiskLevelOrmEntity } from '../../infrastructure/database/risk-level.entity.orm';
import { CreateProtocolDto } from '../dtos/create-protocol.dto';
import { ListProtocolsQueryDto } from '../dtos/list-protocols-query.dto';
import { InvestigatorOrmEntity } from '../../infrastructure/database/investigator.entity.orm';
import { UserOrmEntity } from '../../../auth/infrastructure/database/user.entity.orm';
import { InvestigatorRole } from '../../domain/enums/investigator-role.enum';
import { ParticipatingInstitutionOrmEntity } from '../../infrastructure/database/participating-institution.entity.orm';
import { ProtocolRequirementOrmEntity } from '../../infrastructure/database/protocol-requirement.entity.orm';
import { ProtocolMapper } from '../mappers/protocol.mapper';
import { paginate } from '../../../../shared/db/pagination.helper';
import { ReceptionService } from '../../../reception/application/services/reception.service';
import { RequirementsService } from './requirements.service';
import { StudyTypeCode } from '../../domain/enums/study-type.enum';
import { UploadDocumentDto } from '../../../reception/application/dtos/upload-document.dto';
import { ReceptionStatus } from '../../domain/enums/reception-status.enum';
import { Permission } from '../../../../shared/enums/permission.enum';
import { AssignmentStatus } from '../../../evaluations/domain/enums/assignment-status.enum';

/** RF-02.10 a (TSK-001.26): estados de la asignación que dejan leer el protocolo al evaluador. */
const READER_ASSIGNMENT_STATUS_IDS: readonly number[] = [
  AssignmentStatus.SUGGESTED,
  AssignmentStatus.ASSIGNED,
  AssignmentStatus.COMPLETED,
];

/** Usuario autenticado tal como lo deja `JwtStrategy.validate` en `req.user`. */
interface ProtocolReader {
  id: number;
  permissions?: string[];
}

@Injectable()
export class ProtocolsService {
  constructor(
    private readonly protocolsRepository: IProtocolRepository,
    @InjectRepository(StudyTypeOrmEntity)
    private readonly studyTypeRepository: Repository<StudyTypeOrmEntity>,
    @InjectRepository(RiskLevelOrmEntity)
    private readonly riskLevelRepository: Repository<RiskLevelOrmEntity>,
    @InjectRepository(InvestigatorOrmEntity)
    private readonly investigatorRepository: Repository<InvestigatorOrmEntity>,
    @InjectRepository(UserOrmEntity)
    private readonly userRepository: Repository<UserOrmEntity>,
    @InjectRepository(ParticipatingInstitutionOrmEntity)
    private readonly institutionRepository: Repository<ParticipatingInstitutionOrmEntity>,
    @InjectRepository(ProtocolRequirementOrmEntity)
    private readonly requirementRepository: Repository<ProtocolRequirementOrmEntity>,

    private readonly requirementsService: RequirementsService,

    @Inject(forwardRef(() => ReceptionService))
    private readonly receptionService: ReceptionService,
  ) {}

  async findAll(
    query: ListProtocolsQueryDto,
    options?: FindAllProtocolsOptions,
  ) {
    const [data, total] = await this.protocolsRepository.findAll(
      query,
      options,
    );
    return paginate(
      data.map((p) => ProtocolMapper.toListResponse(p)),
      total,
      query,
    );
  }

  async findOne(id: number) {
    if (!id || isNaN(id)) {
      throw new BadRequestException('ID de protocolo inválido');
    }
    const protocol = await this.protocolsRepository.findById(id);
    if (!protocol)
      throw new NotFoundException(`Protocol with ID ${id} not found`);
    return protocol;
  }

  /**
   * RF-02.10 (TSK-001.26): GET /protocols/:id. Leen el investigador principal, quien tiene
   * PROTOCOLOS_LISTAR (salvo un borrador, como en el listado) y el evaluador con una asignación
   * en estado 5, 6 o 7 en alguna versión. Sin coinvestigadores por ahora. Los demás: 404.
   */
  async findOneForReader(id: number, reader: ProtocolReader) {
    if (!id || isNaN(id)) {
      throw new BadRequestException('ID de protocolo inválido');
    }
    const notFound = new NotFoundException('Protocolo no encontrado.');
    const protocol = await this.protocolsRepository.findByIdForReader(id);
    if (!protocol) throw notFound;

    if (protocol.principalInvestigatorId === reader.id) return protocol;

    const canList = (reader.permissions ?? []).includes(
      Permission.PROTOCOLOS_LISTAR,
    );
    if (canList && protocol.receptionStatus !== ReceptionStatus.BORRADOR) {
      return protocol;
    }

    if (
      await this.protocolsRepository.hasEvaluatorAssignment(
        id,
        reader.id,
        READER_ASSIGNMENT_STATUS_IDS,
      )
    ) {
      return protocol;
    }

    throw notFound;
  }

  async findAllStudyTypes() {
    return this.studyTypeRepository.find({
      where: { isActive: true },
      order: { name: 'ASC' },
    });
  }

  async findAllRiskLevels() {
    return this.riskLevelRepository.find({
      where: { isActive: true },
      order: { id: 'ASC' },
    });
  }

  /**
   * Delegar subida de documentos al servicio de recepción
   */
  async uploadDocument(dto: UploadDocumentDto, userId: number) {
    return this.receptionService.uploadDocument(dto, userId);
  }

  /**
   * Finalizar la subida y enviar el protocolo para revisión técnica de secretaría
   */
  async submit(id: number) {
    const protocol = await this.findOne(id);

    // RF-02.3 c, e y e.1 (TSK-001.5): solo desde 9, 11 o 20; el UPDATE repite la condición
    // para que dos envíos simultáneos no pasen los dos.
    const receptionStatusId = protocol.activeVersion?.reception?.statusId;
    if (!canSubmitProtocol(receptionStatusId)) {
      throw new ConflictException(
        'El protocolo no se puede enviar en su estado actual: solo se envía un borrador o un protocolo con documentación incompleta o por subsanar.',
      );
    }
    // TSK-015-N28-4 (RF-14.8): comprobación previa para dar el mensaje; el UPDATE repite la guarda.
    const pendientes =
      await this.protocolsRepository.findSolicitudesSinDocumento(id);
    if (pendientes.length > 0) {
      throw new ConflictException(mensajeSolicitudesSinDocumento(pendientes));
    }
    if (!(await this.protocolsRepository.submitActiveReception(id))) {
      throw new ConflictException(
        'El protocolo no se puede enviar en su estado actual: solo se envía un borrador o un protocolo con documentación incompleta o por subsanar.',
      );
    }

    return {
      message: 'Protocolo enviado exitosamente para revisión técnica.',
      status: ReceptionStatus.EN_REVISION_SECRETARIA,
    };
  }

  /**
   * Refactored Create: Fix for NaN/Null ID issue and robust persistence
   */
  async create(dto: CreateProtocolDto, userId: number, ipAddress: string) {
    // 1. Validaciones iniciales
    if (!dto.isAffidavitAccepted) {
      throw new BadRequestException(
        'Debe aceptar la declaración jurada antes de enviar el protocolo',
      );
    }

    const studyType = await this.studyTypeRepository.findOne({
      where: { id: dto.studyTypeId },
    });
    if (!studyType)
      throw new NotFoundException('Tipo de estudio no encontrado');

    // RF-02.9 a y b (TSK-001.22): el investigador principal es el usuario autenticado.
    // principalInvestigatorId es obsoleto: si viene, debe ser el mismo usuario.
    if (
      dto.principalInvestigatorId !== undefined &&
      dto.principalInvestigatorId !== null &&
      dto.principalInvestigatorId !== userId
    ) {
      throw new BadRequestException(
        'No puede crear un protocolo a nombre de otro investigador.',
      );
    }

    const principalInvestigator = await this.userRepository.findOne({
      where: { id: userId },
      relations: ['investigatorProfile'],
    });
    if (!principalInvestigator)
      throw new NotFoundException('Investigador principal no encontrado');

    // 2. Limpieza de datos (Evitar que 'id' u otros campos basura se filtren desde el DTO)
    const { investigators, institutions, ...cleanData } = dto;

    // Eliminamos explícitamente cualquier 'id' que pueda venir en el spread
    const protocolToSave = this.protocolsRepository.save({
      title: cleanData.title,
      studyTypeId: cleanData.studyTypeId,
      principalInvestigatorId: principalInvestigator.id,
      financingAmount: cleanData.financingAmount,
      financingSources: cleanData.financingSources,
      sponsorRuc: cleanData.sponsorRuc,
      sponsorPhone: cleanData.sponsorPhone,
      sponsorAddress: cleanData.sponsorAddress,
      sponsorWeb: cleanData.sponsorWeb,
      sponsorExecutingAgency: cleanData.sponsorExecutingAgency,
      estimatedStartDate: cleanData.estimatedStartDate,
      estimatedEndDate: cleanData.estimatedEndDate,
      geographicCoverage: cleanData.geographicCoverage,
      studyDurationMonths: cleanData.studyDurationMonths,
      isVulnerablePopulation: cleanData.isVulnerablePopulation || false,
      usesBiologicalSamples: cleanData.usesBiologicalSamples || false,
      isMulticentric: cleanData.isMulticentric || false,
      hasExternalInstitutions: cleanData.hasExternalInstitutions || false,
      isIndigenousPopulation: cleanData.isIndigenousPopulation || false,
      isThesis: cleanData.isThesis || false,
      isAffidavitAccepted: true,
      affidavitDate: new Date(),
      affidavitIp: ipAddress,
    });

    try {
      // 3. Persistencia Core
      const savedProtocol = await protocolToSave;

      if (!savedProtocol || !savedProtocol.id) {
        throw new Error(
          'Error crítico: El protocolo fue guardado pero no se obtuvo un ID válido.',
        );
      }

      // 4. Investigador Principal (Fuente de verdad E3)
      const piRecord = await this.investigatorRepository.save({
        protocolId: savedProtocol.id,
        userId: principalInvestigator.id,
        fullName: principalInvestigator.fullName,
        identification: principalInvestigator.nationalId,
        position:
          principalInvestigator.investigatorProfile?.position || 'Investigador',
        institution:
          principalInvestigator.investigatorProfile?.institution || 'ESPOCH',
        email: principalInvestigator.institutionalEmail,
        phone: principalInvestigator.investigatorProfile?.phone || '',
        education: 'Información en perfil',
        role: InvestigatorRole.PRINCIPAL,
      } as any);

      // 5. Co-investigadores e Instituciones
      if (investigators?.length > 0) {
        const otherInv = investigators
          .filter((inv) => inv.role !== InvestigatorRole.PRINCIPAL)
          .map((inv) => ({
            ...inv,
            protocolId: savedProtocol.id,
            role: inv.role || InvestigatorRole.CO_INVESTIGADOR,
          }));
        if (otherInv.length > 0)
          await this.investigatorRepository.save(otherInv as any);
      }

      if (institutions?.length > 0) {
        const instToSave = institutions.map((inst) => ({
          ...inst,
          protocolId: savedProtocol.id,
        }));
        await this.institutionRepository.save(instToSave as any);
      }

      // 6. Iniciar Recepción (Maneja el Checklist Dinámico internamente)
      await this.receptionService.iniciarRecepcion(savedProtocol.id, userId);

      return await this.findOne(savedProtocol.id);
    } catch (error: any) {
      console.error('Error in ProtocolsService.create:', error);
      if (error.code === '23505')
        throw new ConflictException('Conflicto: Código o registro duplicado.');
      throw error;
    }
  }

  /**
   * Investigador acepta los tiempos y reglamentos del comité
   */
  async acceptTimeline(id: number, userId: number, ipAddress: string) {
    const protocol = await this.findOne(id);

    // Validar propiedad
    if (protocol.principalInvestigatorId !== userId) {
      throw new BadRequestException(
        'Solo el investigador principal puede aceptar el sometimiento a tiempos de este protocolo',
      );
    }

    if (protocol.receptionStatus !== ReceptionStatus.COMPLETO) {
      throw new BadRequestException(
        'La documentación del protocolo debe estar en estado COMPLETO para poder aceptar el sometimiento a tiempos',
      );
    }

    if (protocol.isTimelineTermsAccepted) {
      throw new BadRequestException(
        'El sometimiento a los tiempos y reglamentos ya fue aceptado anteriormente',
      );
    }

    // Actualizar campos
    await this.protocolsRepository.update(id, {
      isTimelineTermsAccepted: true,
      timelineTermsAcceptedAt: new Date(),
      timelineTermsAcceptedIp: ipAddress,
    });

    return {
      message:
        'Sometimiento a tiempos y reglamentos del comité aceptado con éxito.',
      isTimelineTermsAccepted: true,
      timelineTermsAcceptedAt: new Date(),
    };
  }
}
