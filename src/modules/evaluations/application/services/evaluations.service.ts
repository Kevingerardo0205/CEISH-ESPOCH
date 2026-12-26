import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
  Inject,
  ForbiddenException,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, IsNull, In, DataSource, EntityManager } from 'typeorm';
import { Permission } from '../../../../shared/enums/permission.enum';

/**
 * Catálogo canónico de ítems del Anexo 9 (Guía de Evaluación Técnica).
 * Solo los códigos se persisten en BD; las descripciones viven aquí.
 */
const ANNEX9_ITEM_CATALOG: Record<string, string> = {
  // Ética (10 ítems)
  ET_1: 'Respeta a la persona y comunidad que participa en el estudio.',
  ET_2: 'Autonomía: Consentimiento informado/Idoneidad del formulario escrito y del proceso de obtención. Voluntariedad.',
  ET_3: 'Beneficencia (Valoración del estudio para la persona, comunidad y país).',
  ET_4: 'Confidencialidad.',
  ET_5: 'Aleatorización equitativa de la muestra.',
  ET_6: 'Protección de la población vulnerable.',
  ET_7: 'Riesgos potenciales del estudio.',
  ET_8: 'Beneficios potenciales del estudio.',
  ET_9: 'Competencias éticas y experticia del investigador.',
  ET_10: 'Declaración de conflicto de intereses.',
  // Metodología (12 ítems)
  MET_1:
    'Coherencia entre título, objetivos, hipótesis (de ser pertinente), introducción y justificación. Marco teórico y problema de investigación.',
  MET_2: 'Metodología - Diseño del estudio.',
  MET_3: 'Metodología - Sujetos y tamaño de la muestra.',
  MET_4: 'Metodología - Definición de variables.',
  MET_5: 'Metodología - Medición de variables y procedimientos.',
  MET_6: 'Metodología - Estandarización.',
  MET_7: 'Metodología - Manejo de datos.',
  MET_8: 'Metodología - Análisis estadístico.',
  MET_9: 'Metodología - Resultados y beneficios esperados.',
  MET_10: 'Metodología - Referencias Bibliográficas.',
  MET_11:
    'Metodología - Coherencia entre cronograma, financiamiento y personal.',
  MET_12: 'Metodología - Anexos.',
  // Jurídica (5 ítems)
  JUR_1:
    'La investigación está acorde a la legislación y normativa vigente nacional e internacional.',
  JUR_2:
    'Es un estudio multicéntrico y cuenta con la aprobación del Comité de Ética del país donde radica el patrocinador del estudio.',
  JUR_3: 'Existe contrato entre el promotor del estudio y los investigadores.',
  JUR_4:
    'Existen acuerdos relevantes entre el promotor de la investigación y el sitio clínico en donde ésta se realice.',
  JUR_5:
    'Existe póliza de seguro que cubra las responsabilidades de todos los implicados y prevea compensaciones.',
};
import { IEvaluationRepository } from '../../domain/ports/evaluation.repository.port';
import type { FollowUpAssignmentRow } from '../../domain/ports/evaluation.repository.port';
import { IProtocolRepository } from '../../../protocols/domain/ports/protocol.repository.port';
import { ProtocolDeadlineService } from '../../../protocols/application/services/protocol-deadline.service';
import {
  SubmitEvaluationDto,
  EvaluationResult,
} from '../dtos/submit-evaluation.dto';
import {
  AspectResult,
  GlobalResult,
  ChecklistItemState,
  EvaluationItemResponseDto,
  Annex9AspectDetailDto,
} from '../dtos/annexes/evaluation-forms.dto';
import {
  EvaluationResponseDetailOrmEntity,
  EvaluationCriterionType,
} from '../../infrastructure/database/evaluation-response-detail.entity.orm';
import {
  CreateEvaluatorProfileDto,
  UpdateEvaluatorProfileDto,
} from '../dtos/evaluator-profile-crud.dto';
import { ReviewType } from '../../../protocols/domain/enums/review-type.enum';
import { EvaluationAssignmentOrmEntity } from '../../infrastructure/database/evaluation-assignment.entity.orm';
import { EvaluationOrmEntity } from '../../infrastructure/database/evaluation.entity.orm';
import {
  AssignmentStatus,
  assignmentStatusRejection,
} from '../../domain/enums/assignment-status.enum';
import { IEmailServicePort } from '../../../notifications/domain/ports/email.service.port';
import { ConflictOfInterestService } from './conflict-of-interest.service';
import { ReceptionStatus } from '../../../protocols/domain/enums/reception-status.enum';
import { PeerRiskAssignmentOrmEntity } from '../../infrastructure/database/peer-assignment.entity.orm';
import { RiskLevelOrmEntity } from '../../../protocols/infrastructure/database/risk-level.entity.orm';
import { ProtocolOrmEntity } from '../../../protocols/infrastructure/database/protocol.entity.orm';
import {
  ProtocolMapper,
  ProtocolWithLimitedInvestigator,
} from '../../../protocols/application/mappers/protocol.mapper';
import { UserOrmEntity } from '../../../auth/infrastructure/database/user.entity.orm';
import { AssignPeerEvaluatorsDto } from '../dtos/assign-peer-evaluators.dto';
import { SubmitPeerRiskDto } from '../dtos/submit-peer-risk.dto';
import { InvestigatorProfileOrmEntity } from '../../../auth/infrastructure/database/investigator-profile.entity.orm';
import { EvaluatorProfileUserOrmEntity } from '../../infrastructure/database/evaluator-profile-user.entity.orm';
import { EvaluatorProfileOrmEntity } from '../../infrastructure/database/evaluator-profile.entity.orm';
import { PdfGeneratorService } from '../../../../shared/utils/pdf-generator.service';
import { IStorageService } from '../../../../shared/storage/domain/ports/storage.service.port';
import {
  ParsedStorageKey,
  parseStorageKey,
} from '../../../../shared/storage/domain/storage-key';

/** TSK-015-DT09: respuesta 400 cuando `reportPath` no es un informe del protocolo de la asignación. */
const INFORME_DE_OTRO_PROTOCOLO =
  'La clave del informe no corresponde a este protocolo.';
import { DocxGeneratorService } from '../../../../shared/utils/docx-generator.service';
import { EvaluatorProfile } from '../../../../shared/enums/evaluator-enums';
import { RandomRiskSelectorService } from '../../domain/services/random-risk-selector.service';
import { calcularResultadoPleno } from '../../domain/services/calcular-resultado-pleno';
import { RiskProposalOrmEntity } from '../../infrastructure/database/entities/risk-proposal.orm-entity';
import { endOfDayGuayaquil } from '../../../../shared/services/deadline-calculator.service';
import { ProtocolStatus } from '../../../protocols/domain/enums/protocol-status.enum';
import { AuditLogOrmEntity } from '../../../audit/infrastructure/database/audit-log.entity.orm';
import {
  SystemParamsService,
  SP_EVALUADOR_URGENTE_UMBRAL,
} from '../../../sistema/application/services/system-params.service';
import { RoleCode } from '../../../auth/domain/enums/role.enum';
import { ConvocatoriaProtocoloOrmEntity } from '../../infrastructure/database/entities/convocatoria-protocolo.orm-entity';
import { DesignatePlenumRiskDto } from '../dtos/evaluator-dtos';

export interface PendingPeerRiskAssignmentItem {
  id: number;
  evaluatorId: number;
  protocolId?: number;
  assignedAt: Date;
  deadline?: string | null;
  submittedAt: Date | null;
  proposedRiskLevelId: number | null;
  observations: string | null;
  reportPath: string | null;
  protocol?: ProtocolWithLimitedInvestigator;
}

/** Asignación legacy (`asignaciones_pares_riesgo`) con el investigador principal limitado. */
type LegacyPeerRiskAssignmentItem = Omit<
  PeerRiskAssignmentOrmEntity,
  'protocol'
> & { protocol?: ProtocolWithLimitedInvestigator };

@Injectable()
export class EvaluationsService {
  constructor(
    @Inject(IEvaluationRepository)
    private readonly evaluationRepository: IEvaluationRepository,
    private readonly protocolRepository: IProtocolRepository,
    private readonly deadlineService: ProtocolDeadlineService,
    private readonly emailService: IEmailServicePort,
    private readonly conflictService: ConflictOfInterestService,
    @InjectRepository(EvaluationAssignmentOrmEntity)
    private readonly evalAssignmentRepo: Repository<EvaluationAssignmentOrmEntity>,
    @InjectRepository(RiskProposalOrmEntity)
    private readonly riskProposalRepo: Repository<RiskProposalOrmEntity>,
    @InjectRepository(PeerRiskAssignmentOrmEntity)
    private readonly peerRiskRepository: Repository<PeerRiskAssignmentOrmEntity>,
    @InjectRepository(RiskLevelOrmEntity)
    private readonly riskLevelRepository: Repository<RiskLevelOrmEntity>,
    @InjectRepository(ProtocolOrmEntity)
    private readonly protocolOrmRepository: Repository<ProtocolOrmEntity>,
    @InjectRepository(UserOrmEntity)
    private readonly userRepository: Repository<UserOrmEntity>,
    @InjectRepository(InvestigatorProfileOrmEntity)
    private readonly profileRepo: Repository<InvestigatorProfileOrmEntity>,
    @InjectRepository(EvaluatorProfileUserOrmEntity)
    private readonly evaluatorProfileUserRepo: Repository<EvaluatorProfileUserOrmEntity>,
    @InjectRepository(ConvocatoriaProtocoloOrmEntity)
    private readonly convocatoriaProtocoloRepo: Repository<ConvocatoriaProtocoloOrmEntity>,
    private readonly pdfGeneratorService: PdfGeneratorService,
    private readonly docxGeneratorService: DocxGeneratorService,
    @Inject(IStorageService)
    private readonly storageService: IStorageService,
    private readonly dataSource: DataSource,
    private readonly systemParams: SystemParamsService,
  ) {}

  private readonly logger = new Logger(EvaluationsService.name);

  /**
   * HU-004: Dashboard de carga por evaluador y protocolos pendientes
   */
  async getEvaluatorsDashboard(profileId?: number) {
    const evaluators =
      (await this.evaluationRepository.findEvaluatorsWithWorkload(
        profileId,
      )) as Array<{
        id: number;
        fullName: string;
        currentLoad: number;
        [key: string]: unknown;
      }>;

    // Solo se listan en el dashboard de la Presidenta si la recepción está COMPLETA y el nivel de riesgo ha sido consolidado
    const protocols = await this.protocolOrmRepository.find({
      where: {
        activeVersion: {
          reception: {
            statusId: 10, // 10 is COMPLETO
          },
        },
        isRiskLevelDesignated: true,
      },
      relations: ['studyType', 'activeVersion', 'activeVersion.reception'],
      order: {
        activeVersion: {
          reception: {
            receptionDate: 'DESC',
          },
        },
      },
    });

    // Filtrar los que no tienen asignaciones vigentes (opcional según lógica de negocio, por ahora enviamos todos los COMPLETOS)
    const mappedProtocols = protocols.map((p) => {
      let typeCode = 'EI'; // Default PLENO
      if (p.reviewType === ReviewType.EXPEDITA) typeCode = 'IO';
      if (p.reviewType === ReviewType.ENSAYO_CLINICO) typeCode = 'EC';

      return {
        id: p.id,
        ceishCode: p.ceishCode,
        title: p.title,
        receptionDate: p.receptionDate,
        type: typeCode, // Mapeo solicitado por el Frontend
        reviewType: p.reviewType,
      };
    });

    return {
      evaluators: evaluators.sort((a, b) => a.currentLoad - b.currentLoad),
      pendingProtocols: mappedProtocols,
    };
  }

  /**
   * HU-005: Obtener asignaciones con alertas de plazo y sugerencia de Anexo
   */
  async getMyAssignments(evaluatorId: number) {
    const assignments =
      await this.evaluationRepository.findAssignmentsByEvaluatorId(evaluatorId);

    const panelAssignments = assignments.filter(
      (assignment) => assignment.statusId === +AssignmentStatus.ASSIGNED,
    );
    const currentRiskProposals =
      panelAssignments.length &&
      typeof this.riskProposalRepo.find === 'function'
        ? ((await this.riskProposalRepo.find({
            where: panelAssignments.map((assignment) => ({
              assignmentId: assignment.id,
              isCurrent: true,
            })),
            select: ['assignmentId'],
          })) ?? [])
        : [];
    const assignmentsWithRiskProposal = new Set(
      currentRiskProposals.map((proposal) => proposal.assignmentId),
    );

    // TSK-002-N52: RF-12.7 (4) y (4b) derogados; el evaluador trabaja su asignación desde que se asigna, sin esperar la convocatoria.
    const now = new Date();

    return panelAssignments.map((a) => {
      const {
        daysRemaining: diffDays,
        isUrgent,
        isExpired,
      } = this.deadlineUrgency(a.deadline, now);

      const isRiskDesignated = a.version?.protocol?.isRiskLevelDesignated;
      const reviewType = a.version?.protocol?.reviewType;
      const isAnnex9Unlocked =
        !a.isAssignedForAnnex10 || assignmentsWithRiskProposal.has(a.id);
      let annexSuggestion: string | null = null;

      if (reviewType === ReviewType.EXPEDITA && isAnnex9Unlocked) {
        if (reviewType === ReviewType.EXPEDITA)
          annexSuggestion = 'Anexo 9 (Revisión Expedita)';
        else if (reviewType === ReviewType.ENSAYO_CLINICO)
          annexSuggestion = 'Anexo 11 (Ensayos Clínicos)';
        else annexSuggestion = 'Anexo 10 (Revisión Plena)';
      } else if (
        isRiskDesignated &&
        reviewType &&
        reviewType !== ReviewType.EXPEDITA
      ) {
        if (reviewType === ReviewType.ENSAYO_CLINICO)
          annexSuggestion = 'Anexo 11 (Ensayos Cl\\u00ednicos)';
        else annexSuggestion = 'Anexo 10 (Revisi\\u00f3n Plena)';
      }

      return {
        ...a,
        isUrgent,
        isExpired,
        daysRemaining: diffDays,
        annexToUse: annexSuggestion,
        isAnnex9Unlocked,
      };
    });
  }

  /**
   * Reglas de plazo de la bandeja del evaluador (HU-005), compartidas por `my-assignments` y
   * `my-follow-up-assignments` (TSK-016-SG08c). El fin del día de Ecuador evita que el día límite
   * aparezca vencido antes de la medianoche de Ecuador (new Date('YYYY-MM-DD') = medianoche UTC).
   */
  private deadlineUrgency(
    deadlineDate: string | null | undefined,
    now: Date,
  ): { daysRemaining: number | null; isUrgent: boolean; isExpired: boolean } {
    const deadline = deadlineDate ? endOfDayGuayaquil(deadlineDate) : null;
    let daysRemaining: number | null = null;
    let isUrgent = false;
    let isExpired = false;
    if (deadline) {
      const diffTime = deadline.getTime() - now.getTime();
      daysRemaining = Math.floor(diffTime / (1000 * 60 * 60 * 24));
      isExpired = diffTime < 0;
      isUrgent =
        !isExpired &&
        daysRemaining <= this.systemParams.get(SP_EVALUADOR_URGENTE_UMBRAL);
    }
    return { daysRemaining, isUrgent, isExpired };
  }

  /**
   * TSK-016-SG08c (spec-003 RF-15.2 v1.7.37): bandeja de informes de seguimiento del evaluador,
   * con las mismas reglas de plazo que `getMyAssignments`.
   * TSK-016-SG08d (v1.7.38): las revisiones entregadas ya no tienen plazo pendiente.
   */
  async getMyFollowUpAssignments(evaluatorId: number): Promise<
    Array<
      FollowUpAssignmentRow & {
        daysRemaining: number | null;
        isUrgent: boolean;
        isExpired: boolean;
      }
    >
  > {
    const rows =
      await this.evaluationRepository.findFollowUpAssignmentsByEvaluatorId(
        evaluatorId,
      );
    const now = new Date();
    return rows.map((row) => ({
      ...row,
      ...(row.entregado
        ? { daysRemaining: null, isUrgent: false, isExpired: false }
        : this.deadlineUrgency(row.fechaLimite, now)),
    }));
  }

  /**
   * HU-005: Registrar evaluación con DTO estructurado (Anexos 9, 10, 11)
   * Aplica la Fase 5: Digitalización de Anexos
   */
  /**
   * Helper privado TSK-002-N43: resolver evaluación y/o asignación a partir de un ID
   * que puede ser identificador de evaluación o identificador de asignación.
   */
  private async resolveEvaluationAndAssignment(id: number): Promise<{
    evaluation: EvaluationOrmEntity | null;
    assignment: EvaluationAssignmentOrmEntity | null;
  }> {
    let evaluation = await this.evaluationRepository.findEvaluationById(id);
    let assignment: EvaluationAssignmentOrmEntity | null = null;

    if (evaluation) {
      assignment = await this.evaluationRepository.findAssignmentById(
        evaluation.assignmentId,
      );
    } else {
      evaluation =
        await this.evaluationRepository.findEvaluationByAssignmentId(id);
      if (evaluation) {
        assignment = await this.evaluationRepository.findAssignmentById(
          evaluation.assignmentId,
        );
      } else {
        assignment = await this.evaluationRepository.findAssignmentById(id);
      }
    }

    return { evaluation, assignment };
  }

  async submitEvaluation(dto: SubmitEvaluationDto, evaluatorId: number) {
    const assignment = await this.evaluationRepository.findAssignmentById(
      dto.assignmentId,
    );

    if (!assignment) throw new NotFoundException('Asignación no encontrada');
    if (assignment.evaluatorId !== evaluatorId) {
      throw new BadRequestException(
        'No tiene permisos para evaluar esta asignación.',
      );
    }

    // TSK-002-N52: RF-12.7 (4) y (4b) derogados; el evaluador trabaja su asignación desde que se asigna, sin esperar la convocatoria (antes guard N43).
    this.assertAssignmentAdmitsSubmission(assignment.statusId);

    const reviewType =
      assignment.version?.protocol?.reviewType || ReviewType.PLENO;
    let ethicalAspects: Record<string, unknown> = {};
    let methodologicalAspects: Record<string, unknown> = {};
    let legalAspects: Record<string, unknown> = {};

    // 1. Validar y extraer datos según el tipo de revisión (Digitalización Refactorizada)
    switch (reviewType) {
      case ReviewType.EXPEDITA: {
        if (!dto.annex9) {
          throw new BadRequestException(
            'Debe completar el Anexo 9 para revisiones expeditas.',
          );
        }

        // Helper para validar cada aspecto (Ético, Metodológico, Jurídico)
        const validateAspect = (
          aspect: Annex9AspectDetailDto,
          aspectName: string,
        ) => {
          if (!aspect) {
            throw new BadRequestException(
              `Debe proporcionar la evaluación de ${aspectName}.`,
            );
          }
          if (!aspect.items || !Array.isArray(aspect.items)) {
            throw new BadRequestException(
              `Debe proporcionar el checklist de ítems para la evaluación de ${aspectName}.`,
            );
          }

          // Verificar si algún ítem está en NC
          const hasNC = aspect.items.some(
            (it: EvaluationItemResponseDto) =>
              it.estado === ChecklistItemState.NC,
          );
          if (hasNC && aspect.resultado === AspectResult.APROBADO) {
            throw new BadRequestException(
              `El resultado de la evaluación de ${aspectName} no puede ser APROBADO si contiene algún ítem en estado NC (No cumple).`,
            );
          }

          // Validación de observaciones si el aspecto está CON_OBSERVACIONES
          if (
            aspect.resultado === AspectResult.CON_OBSERVACIONES &&
            (!aspect.observaciones || !aspect.observaciones.trim())
          ) {
            throw new BadRequestException(
              `Debe detallar las observaciones generales para la evaluación de ${aspectName}.`,
            );
          }

          // Validación de observaciones para ítems específicos en NC
          for (const item of aspect.items) {
            if (
              item.estado === ChecklistItemState.NC &&
              (!item.observaciones || !item.observaciones.trim())
            ) {
              throw new BadRequestException(
                `Debe detallar la observación específica para el ítem ${item.itemCodigo} de ${aspectName} por estar en estado NC (No cumple).`,
              );
            }
          }
        };

        validateAspect(dto.annex9.etica, 'Ética');
        validateAspect(dto.annex9.metodologia, 'Metodología');
        validateAspect(dto.annex9.juridica, 'Jurídica');

        // Criterios Técnicos PET: Consistencia de Resultados
        const hasObservations =
          dto.annex9.etica.resultado === AspectResult.CON_OBSERVACIONES ||
          dto.annex9.metodologia.resultado === AspectResult.CON_OBSERVACIONES ||
          dto.annex9.juridica.resultado === AspectResult.CON_OBSERVACIONES;

        const hasNoAprobado =
          dto.annex9.etica.resultado === AspectResult.NO_APROBADO ||
          dto.annex9.metodologia.resultado === AspectResult.NO_APROBADO ||
          dto.annex9.juridica.resultado === AspectResult.NO_APROBADO;

        if (hasNoAprobado && dto.result === EvaluationResult.APROBADO) {
          throw new BadRequestException(
            'El dictamen global no puede ser APROBADO si algún componente tiene resultado NO APROBADO.',
          );
        }

        if (hasObservations && dto.result === EvaluationResult.APROBADO) {
          throw new BadRequestException(
            'El dictamen global no puede ser APROBADO si algún componente tiene observaciones. Debe ser APROBADO_CON_OBSERVACIONES.',
          );
        }

        ethicalAspects = {
          resultado: dto.annex9.etica.resultado,
          plazo: dto.annex9.etica.plazo,
          observaciones: dto.annex9.etica.observaciones,
          items: dto.annex9.etica.items,
        };
        methodologicalAspects = {
          resultado: dto.annex9.metodologia.resultado,
          plazo: dto.annex9.metodologia.plazo,
          observaciones: dto.annex9.metodologia.observaciones,
          items: dto.annex9.metodologia.items,
        };
        legalAspects = {
          resultado: dto.annex9.juridica.resultado,
          plazo: dto.annex9.juridica.plazo,
          observaciones: dto.annex9.juridica.observaciones,
          items: dto.annex9.juridica.items,
        };
        break;
      }

      case ReviewType.PLENO: {
        if (!dto.annex10)
          throw new BadRequestException(
            'Debe completar el Anexo 10 para revisiones en pleno.',
          );
        ethicalAspects = {
          resultado: dto.annex10.resultado,
          condiciones: dto.annex10.condicionesDescripcion,
        };
        break;
      }

      case ReviewType.ENSAYO_CLINICO: {
        if (!dto.annex11)
          throw new BadRequestException(
            'Debe completar el Anexo 11 para ensayos clínicos.',
          );
        ethicalAspects = {
          resultado: dto.annex11.resultado,
          fechaEvaluacion: dto.annex11.fechaEvaluacion,
        };
        break;
      }
    }

    // 2. Validación de Informe Consolidado (PDF/Word obligatorio siempre en el PET, excepto si es borrador)
    if (!dto.isDraft && (!dto.reportPath || !dto.reportPath.trim())) {
      throw new BadRequestException(
        'Debe subir obligatoriamente el Documento Consolidado (PDF/Word) firmado para registrar la evaluación.',
      );
    }
    // TSK-015-DT09: antes de cualquier escritura (evaluación, criterios y asignación).
    // TSK-015-DT09b (v1.7.41): solo en el envío definitivo; el borrador trae el marcador "draft".
    if (!dto.isDraft) {
      this.assertReportPathOfProtocol(
        dto.reportPath,
        assignment.version?.protocolId,
      );
    }

    // 3.1. Determinar valores para cada uno de los 3 criterios técnicos del PET
    let eticaAprobado = false;
    let metodologiaAprobado = false;
    let juridicaAprobado = false;

    if (reviewType === ReviewType.EXPEDITA && dto.annex9) {
      eticaAprobado = dto.annex9.etica.resultado === AspectResult.APROBADO;
      metodologiaAprobado =
        dto.annex9.metodologia.resultado === AspectResult.APROBADO;
      juridicaAprobado =
        dto.annex9.juridica.resultado === AspectResult.APROBADO;
    } else if (reviewType === ReviewType.PLENO && dto.annex10) {
      const isApprovedOrCond =
        dto.annex10.resultado === GlobalResult.APROBADO ||
        dto.annex10.resultado === GlobalResult.APROBADO_CONDICIONADO;
      eticaAprobado = isApprovedOrCond;
      metodologiaAprobado = isApprovedOrCond;
      juridicaAprobado = isApprovedOrCond;
    } else if (reviewType === ReviewType.ENSAYO_CLINICO && dto.annex11) {
      const isApprovedOrCond =
        dto.annex11.resultado === GlobalResult.APROBADO ||
        dto.annex11.resultado === GlobalResult.APROBADO_CONDICIONADO;
      eticaAprobado = isApprovedOrCond;
      metodologiaAprobado = isApprovedOrCond;
      juridicaAprobado = isApprovedOrCond;
    }

    // 3.2. Calcular y guardar el plazo de subsanación de 30 días laborables si requiere correcciones
    const needsCorrection =
      !dto.isDraft &&
      (dto.result === EvaluationResult.APROBADO_CON_OBSERVACIONES ||
        (reviewType === ReviewType.EXPEDITA &&
          (dto.annex9?.etica.resultado === AspectResult.CON_OBSERVACIONES ||
            dto.annex9?.metodologia.resultado ===
              AspectResult.CON_OBSERVACIONES ||
            dto.annex9?.juridica.resultado ===
              AspectResult.CON_OBSERVACIONES)));

    // RF-14.19 (TSK-015-DT36): se bloquea la asignación y se vuelve a comprobar su estado; de dos
    // peticiones simultáneas, la segunda decide con lo que dejó la primera. Todo o nada.
    const evaluation = await this.evaluationRepository.runInTransaction(
      async (tx) => {
        // La versión se escribe antes de bloquear la asignación: mismo orden de bloqueo que la carta.
        if (needsCorrection) {
          const deadlineDate =
            this.deadlineService.calculateSubsanacionDeadline(new Date());
          await this.evaluationRepository.saveVersion(
            {
              id: assignment.versionId,
              correctionDeadlineDays: this.deadlineService.getCondicionDias(),
              correctionDeadlineDate: deadlineDate,
            },
            tx,
          );
        }

        const locked = await this.evaluationRepository.lockAssignment(
          assignment.id,
          tx,
        );
        if (!locked) throw new NotFoundException('Asignación no encontrada');
        this.assertAssignmentAdmitsSubmission(locked.statusId);

        // Buscar si ya existe una evaluación previa para esta asignación (por ejemplo, un borrador guardado)
        const existingEvaluation =
          await this.evaluationRepository.findEvaluationByAssignmentId(
            dto.assignmentId,
            tx,
          );

        // 3. Guardar o actualizar evaluación en BD (JSONB fields)
        const saved = await this.evaluationRepository.saveEvaluation(
          {
            ...(existingEvaluation || {}),
            assignmentId: dto.assignmentId,
            ethicalAspects,
            methodologicalAspects,
            legalAspects,
            result: dto.result,
            observations: dto.observations,
            // TSK-015-DT09b: el borrador no escribe ruta_informe_pdf; queda la que ya hubiera.
            reportPath: dto.isDraft
              ? existingEvaluation?.reportPath
              : dto.reportPath,
            evaluatedByUserId: evaluatorId,
            evaluationDate: new Date(),
          },
          tx,
        );

        // Guardar los detalles individuales del checklist en la BD (Opción A Relacional)
        if (reviewType === ReviewType.EXPEDITA && dto.annex9) {
          const detailsToSave: EvaluationResponseDetailOrmEntity[] = [];

          const buildDetailsForAspect = (
            items: EvaluationItemResponseDto[],
            type: EvaluationCriterionType,
          ) => {
            items.forEach((item) => {
              const detail = new EvaluationResponseDetailOrmEntity();
              detail.evaluacionId = saved.id;
              detail.criterioTipo = type;
              detail.itemCodigo = item.itemCodigo;
              detail.estado = item.estado;
              detail.observaciones = item.observaciones;
              detailsToSave.push(detail);
            });
          };

          buildDetailsForAspect(
            dto.annex9.etica.items,
            EvaluationCriterionType.ETICA,
          );
          buildDetailsForAspect(
            dto.annex9.metodologia.items,
            EvaluationCriterionType.METODOLOGIA,
          );
          buildDetailsForAspect(
            dto.annex9.juridica.items,
            EvaluationCriterionType.JURIDICA,
          );

          if (existingEvaluation) {
            await this.evaluationRepository.deleteEvaluationResponseDetails(
              existingEvaluation.id,
              tx,
            );
          }

          await this.evaluationRepository.saveEvaluationResponseDetails(
            detailsToSave,
            tx,
          );
        }

        // Guardar relaciones en la tabla pivote evaluacion_criterio (IDs: 1 = Ética, 2 = Metodológica, 3 = Jurídica)
        await this.evaluationRepository.saveEvaluationCriteria(
          saved.id,
          1,
          eticaAprobado,
          tx,
        );
        await this.evaluationRepository.saveEvaluationCriteria(
          saved.id,
          2,
          metodologiaAprobado,
          tx,
        );
        await this.evaluationRepository.saveEvaluationCriteria(
          saved.id,
          3,
          juridicaAprobado,
          tx,
        );

        // Si es un borrador (isDraft === true), actualizamos el estado temporal en la asignación pero manteniendo el status en ASSIGNED (6)
        if (dto.isDraft) {
          await this.evaluationRepository.saveAssignment(
            {
              ...locked,
              recommendation: dto.result,
              evaluationReport: dto.observations,
              // TSK-015-DT09b: sin reportPath; el spread conserva la ruta que ya tenía la asignación.
              statusId: AssignmentStatus.ASSIGNED,
            },
            tx,
          );
          return saved;
        }

        // 4. Actualizar estado de la asignación
        await this.evaluationRepository.saveAssignment(
          {
            ...locked,
            actualSubmissionDate: new Date(),
            recommendation: dto.result,
            evaluationReport: dto.observations,
            reportPath: dto.reportPath,
            statusId: AssignmentStatus.COMPLETED,
          },
          tx,
        );

        return saved;
      },
    );

    if (reviewType === ReviewType.EXPEDITA && dto.annex9) {
      // ─────────────────────────────────────────────────────────────────────
      // FASE 2: Generar PDF + DOCX del Anexo 9 y subir a Cloudflare R2
      // ─────────────────────────────────────────────────────────────────────
      try {
        const protocol = await this.protocolRepository.findById(
          assignment.version.protocolId,
        );
        const evaluator = assignment.evaluator;
        const now = new Date();

        // Función compartida: mapear ítems con descripción canónica
        const mapItems = (items: EvaluationItemResponseDto[]) =>
          items.map((it) => ({
            label: ANNEX9_ITEM_CATALOG[it.itemCodigo] ?? it.itemCodigo,
            text: ANNEX9_ITEM_CATALOG[it.itemCodigo] ?? it.itemCodigo,
            c: it.estado === ChecklistItemState.C,
            nc: it.estado === ChecklistItemState.NC,
            na: it.estado === ChecklistItemState.NA,
            obs: it.observaciones,
            observaciones: it.observaciones,
          }));

        const ethicalMapped = mapItems(dto.annex9.etica.items);
        const methodologicalMapped = mapItems(dto.annex9.metodologia.items);
        const legalMapped = mapItems(dto.annex9.juridica.items);

        const commonData = {
          ceishCode: protocol?.ceishCode || 'S/C',
          investigatorName:
            protocol?.principalInvestigator?.fullName ||
            evaluator?.fullName ||
            'Evaluador',
          protocolTitle: protocol?.title || 'Sin título',
          studyType: protocol?.studyType?.name || 'Observacional',
          ethicalResult: dto.annex9.etica.resultado,
          ethicalPlazo: dto.annex9.etica.plazo,
          methodologicalResult: dto.annex9.metodologia.resultado,
          methodologicalPlazo: dto.annex9.metodologia.plazo,
          legalResult: dto.annex9.juridica.resultado,
          legalPlazo: dto.annex9.juridica.plazo,
        };

        const timestamp = Date.now();
        const evalId = evaluation.id;

        // Generar PDF y DOCX en paralelo
        const [pdfBuffer, docxBuffer] = await Promise.all([
          this.pdfGeneratorService.generateAnnex9Report({
            ...commonData,
            date: now,
            ethicalChecklist: ethicalMapped,
            methodologicalChecklist: methodologicalMapped,
            legalChecklist: legalMapped,
            observations: [
              dto.annex9.etica.observaciones,
              dto.annex9.metodologia.observaciones,
              dto.annex9.juridica.observaciones,
              dto.observations,
            ].filter((o): o is string => !!o && o.trim().length > 0),
            revisores: evaluator?.fullName ? [evaluator.fullName] : undefined,
          }),
          this.docxGeneratorService.generateAnnex9Docx({
            ...commonData,
            evaluationDate: now,
            ethicalItems: ethicalMapped,
            methodologicalItems: methodologicalMapped,
            legalItems: legalMapped,
            revisorName: evaluator?.fullName,
          }),
        ]);

        // Subir ambos a Cloudflare R2 en paralelo
        const r2KeyPdf = `evaluations/anexo9/${evalId}-${timestamp}.pdf`;
        const r2KeyDocx = `evaluations/anexo9/${evalId}-${timestamp}.docx`;

        await Promise.all([
          this.storageService.uploadFile(
            r2KeyPdf,
            pdfBuffer,
            'application/pdf',
          ),
          this.storageService.uploadFile(
            r2KeyDocx,
            docxBuffer,
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          ),
        ]);

        // Persistir ambas rutas en BD
        const savedFiles = await this.saveAnnex9Files(
          assignment.id,
          { id: evalId, rutaPdf: r2KeyPdf, rutaDocx: r2KeyDocx },
          dto.isDraft === true,
        );
        if (savedFiles) {
          evaluation.rutaPdf = r2KeyPdf;
          evaluation.rutaDocx = r2KeyDocx;
        }

        this.logger.log(
          `Anexo 9 generado (PDF + DOCX) y subido a R2 para evaluación #${evalId}`,
        );
      } catch (genErr) {
        // No bloquear la evaluación si la generación falla; se loguea
        this.logger.error(
          `Error generando documentos Anexo 9 para evaluación #${evaluation.id}:`,
          genErr,
        );
      }
    }

    if (dto.isDraft) return evaluation;

    // 5. Notificar a secretaría
    const protocol = await this.protocolRepository.findById(
      assignment.version.protocolId,
    );
    if (protocol && assignment.evaluator) {
      // Nota: Aquí se debería obtener la lista de secretarias de la BD o usar el correo institucional del comité
      await this.emailService
        .sendEvaluationSubmitted(
          process.env.COMMITTEE_EMAIL || 'secretaria.ceish@espoch.edu.ec',
          assignment.evaluator.fullName,
          protocol.ceishCode || 'S/C',
        )
        .catch((err) =>
          console.error('Error enviando email de evaluación entregada:', err),
        );
    }

    // 6. Verificar si todas las evaluaciones activas de la versión han finalizado.
    // TSK-002-N34: findActiveAssignmentsByVersionId excluye REASIGNADO_COI (27) y
    // REASIGNADO_VENCIMIENTO (26), que no participan en el dictamen final.
    const activeAssignments =
      await this.evaluationRepository.findActiveAssignmentsByVersionId(
        assignment.versionId,
      );
    // TSK-015-N28-6h: EVALUADO solo cuando calcularResultadoPleno da CALCULADO (sin número fijo de
    // evaluadores; sin asignaciones activas no avanza; una asignación en 5 bloquea).
    const calculo = calcularResultadoPleno(
      activeAssignments.map((a) => ({
        estadoId: a.statusId,
        resultadoId: a.resultadoId,
      })),
    );

    // TSK-015-DT15 (RF-12.4 a, RF-14.17): sin riesgo designado el dictamen se guarda, pero no avanza.
    if (calculo.estado === 'CALCULADO' && protocol?.isRiskLevelDesignated) {
      // Todas las evaluaciones activas están entregadas con dictamen válido
      // El protocolo pasa a 'EVALUADO' (ID: 14)
      await this.protocolRepository.update(assignment.version.protocolId, {
        statusId: 14,
      });
    }

    return evaluation;
  }

  /** RF-14.13: borrador y envío solo con la asignación en estado 6; 400 si ya se envió. */
  private assertAssignmentAdmitsSubmission(statusId: number): void {
    if (statusId === +AssignmentStatus.COMPLETED) {
      throw new BadRequestException(
        'Esta evaluación ya ha sido enviada anteriormente.',
      );
    }
    const rejection = assignmentStatusRejection(statusId, [
      AssignmentStatus.ASSIGNED,
    ]);
    if (rejection) throw new ConflictException(rejection);
  }

  /**
   * RF-14.19: guarda solo las rutas del Anexo 9 generado. Los archivos de un borrador no reemplazan
   * los de un dictamen que se envió mientras se generaban; en ese caso devuelve false.
   */
  private async saveAnnex9Files(
    assignmentId: number,
    files: { id: number; rutaPdf: string; rutaDocx: string },
    isDraft: boolean,
  ): Promise<boolean> {
    return this.evaluationRepository.runInTransaction(async (tx) => {
      const locked = await this.evaluationRepository.lockAssignment(
        assignmentId,
        tx,
      );
      if (isDraft && locked?.statusId !== +AssignmentStatus.ASSIGNED) {
        return false;
      }
      await this.evaluationRepository.saveEvaluation(files, tx);
      return true;
    });
  }

  async getProfiles() {
    return this.evaluationRepository.findProfiles();
  }

  /** TSK-001.16: el DTO (nombre, descripcion, ordenPrioridad) se mapea a la entidad (name, …). */
  async createProfile(
    dto: CreateEvaluatorProfileDto,
  ): Promise<EvaluatorProfileOrmEntity> {
    try {
      return await this.evaluationRepository.saveProfile({
        name: dto.nombre,
        description: dto.descripcion,
        priorityOrder: dto.ordenPrioridad ?? 0,
        isActive: true,
      });
    } catch (error: unknown) {
      throw this.toProfileNameConflict(error);
    }
  }

  /** TSK-001.16: solo aplica los campos recibidos; sin campos no llama a update. */
  async updateProfile(
    id: number,
    dto: UpdateEvaluatorProfileDto,
  ): Promise<EvaluatorProfileOrmEntity | null> {
    const profile = await this.evaluationRepository.findProfileById(id);
    if (!profile)
      throw new NotFoundException('Perfil de evaluador no encontrado');

    const changes: Partial<EvaluatorProfileOrmEntity> = {};
    if (dto.nombre !== undefined) changes.name = dto.nombre;
    if (dto.descripcion !== undefined) changes.description = dto.descripcion;
    if (dto.ordenPrioridad !== undefined)
      changes.priorityOrder = dto.ordenPrioridad;
    if (Object.keys(changes).length === 0) return profile;

    try {
      await this.evaluationRepository.updateProfile(id, changes);
    } catch (error: unknown) {
      throw this.toProfileNameConflict(error);
    }
    return this.evaluationRepository.findProfileById(id);
  }

  /**
   * TSK-015-DT09 (RF-17.6 v1.7.21): el informe del evaluador debe ser una clave
   * `PROTOCOLO_EVALUACION` del protocolo de la asignación. Sin `reportPath` no valida nada
   * (el borrador sin informe sigue permitido; el envío definitivo tiene su propio 400).
   */
  private assertReportPathOfProtocol(
    reportPath: string | undefined,
    protocolId: number | undefined,
  ): void {
    if (!reportPath) return;
    let clave: ParsedStorageKey;
    try {
      clave = parseStorageKey(reportPath);
    } catch {
      throw new BadRequestException(INFORME_DE_OTRO_PROTOCOLO);
    }
    if (
      clave.rule !== 'PROTOCOLO_EVALUACION' ||
      protocolId === undefined ||
      clave.protocolId !== protocolId
    ) {
      throw new BadRequestException(INFORME_DE_OTRO_PROTOCOLO);
    }
  }

  /** Unicidad de `perfiles_evaluador.nombre` (Postgres 23505) → 409; otro error, tal cual. */
  private toProfileNameConflict(error: unknown): unknown {
    if ((error as { code?: string } | null)?.code === '23505') {
      return new ConflictException('Ya existe un perfil con ese nombre');
    }
    return error;
  }

  async deleteProfile(id: number) {
    const profile = await this.evaluationRepository.findProfileById(id);
    if (!profile)
      throw new NotFoundException('Perfil de evaluador no encontrado');

    await this.evaluationRepository.deleteProfile(id);
    return {
      message: 'Perfil de evaluador eliminado exitosamente (soft-delete)',
    };
  }

  /**
   * Obtener protocolos completados que requieren asignación de pares evaluadores (Secretaría)
   */
  async getProtocolsPendingPeerAssignment(): Promise<
    ProtocolWithLimitedInvestigator[]
  > {
    const protocols = await this.protocolOrmRepository.find({
      where: {
        activeVersion: {
          reception: {
            statusId: 10, // 10 is COMPLETO
          },
        },
        isRiskLevelDesignated: false,
        isTimelineTermsAccepted: true,
        statusId: IsNull(),
      },
      relations: [
        'studyType',
        'principalInvestigator',
        'activeVersion',
        'activeVersion.reception',
      ],
      order: { createdAt: 'DESC' },
    });
    return protocols.map((p) => ProtocolMapper.withLimitedInvestigator(p));
  }

  /**
   * Asignar evaluadores a un protocolo (Secretaría)
   * Regla de negocio CEISH: Mínimo 4 evaluadores.
   * - TODOS evalúan el protocolo completo (dictamen ético).
   * - El sistema selecciona ALEATORIAMENTE 2 de ellos para la estratificación de riesgo.
   * - Se pueden asignar más de 4 dependiendo del caso del protocolo.
   */
  async assignPeerEvaluators(
    protocolId: number,
    dto: AssignPeerEvaluatorsDto,
    assignedBy?: number,
  ) {
    const protocol = await this.protocolOrmRepository.findOne({
      where: { id: protocolId },
      relations: ['activeVersion', 'activeVersion.reception'],
    });
    if (!protocol)
      throw new NotFoundException(`Protocolo ${protocolId} no encontrado`);
    if (protocol.receptionStatus !== ReceptionStatus.COMPLETO) {
      throw new BadRequestException(
        'El protocolo debe estar en estado COMPLETO de recepción.',
      );
    }
    if (!protocol.isTimelineTermsAccepted) {
      throw new BadRequestException(
        'El investigador principal debe aceptar el sometimiento a los tiempos y reglamentos del comité antes de asignar evaluadores.',
      );
    }
    if (protocol.isRiskLevelDesignated) {
      throw new BadRequestException(
        'El nivel de riesgo de este protocolo ya fue designado y confirmado.',
      );
    }

    const { evaluatorIds } = dto;

    // Validar mínimo 4 evaluadores
    if (evaluatorIds.length < 4) {
      throw new BadRequestException(
        `Debe asignar un mínimo de 4 evaluadores. Se recibieron ${evaluatorIds.length}.`,
      );
    }

    // Validar que no haya IDs duplicados
    const uniqueIds = new Set(evaluatorIds);
    if (uniqueIds.size !== evaluatorIds.length) {
      throw new BadRequestException(
        'No se permiten evaluadores duplicados en la asignación.',
      );
    }

    // Validar conflicto de interés para todos los evaluadores
    let ipProfile: InvestigatorProfileOrmEntity | undefined;
    if (protocol.principalInvestigatorId) {
      ipProfile =
        (await this.profileRepo.findOne({
          where: { userId: protocol.principalInvestigatorId },
        })) ?? undefined;
    }

    for (const evaluatorId of evaluatorIds) {
      const conflict = await this.conflictService.checkConflict(
        protocolId,
        evaluatorId,
        ipProfile,
      );
      if (conflict.hasConflict && conflict.critical) {
        throw new ConflictException(
          `Conflicto Ético Crítico con el Evaluador ${evaluatorId}: ${conflict.reason}`,
        );
      }
    }

    // ──────────────────────────────────────────────────────────────────
    // PASO 1: Buscar o crear la versión del protocolo (FK requerida por
    //         asignaciones_evaluacion.version_id)
    // ──────────────────────────────────────────────────────────────────
    let version = await this.evaluationRepository.findVersionByProtocolId(
      protocolId,
      1,
    );
    if (!version) {
      version = await this.evaluationRepository.saveVersion({
        protocolId,
        versionNumber: 1,
        submissionDate: protocol.receptionDate || new Date(),
      });
    }

    // ──────────────────────────────────────────────────────────────────
    // PASO 2: Limpiar asignaciones previas si es re-asignación
    // ──────────────────────────────────────────────────────────────────
    await this.peerRiskRepository.delete({ protocolId });

    const existingAssignments =
      await this.evaluationRepository.findAssignmentsByVersionId(version.id);
    for (const existing of existingAssignments) {
      if (
        existing.statusId === +AssignmentStatus.SUGGESTED ||
        existing.statusId === +AssignmentStatus.ASSIGNED
      ) {
        await this.evaluationRepository.deleteAssignment(existing.id);
      }
    }

    // ──────────────────────────────────────────────────────────────────
    // PASO 3: Resolver perfiles y seleccionar ALEATORIAMENTE 2 evaluadores
    //         para riesgo excluyendo estrictamente e innegociablemente a
    //         SOCIEDAD_CIVIL [RF-12.2]
    // ──────────────────────────────────────────────────────────────────
    const evaluatorCandidates = await Promise.all(
      evaluatorIds.map(async (evalId) => {
        const userProfile = await this.evaluatorProfileUserRepo.findOne({
          where: { userId: evalId, isActive: true },
          relations: ['profile'],
        });
        const rawName = userProfile?.profile?.name?.toUpperCase() || '';
        let profileEnum = EvaluatorProfile.SALUD;
        if (rawName.includes('SOCIEDAD')) {
          profileEnum = EvaluatorProfile.SOCIEDAD_CIVIL;
        } else if (rawName.includes('JURIDIC')) {
          profileEnum = EvaluatorProfile.JURIDICO;
        } else if (rawName.includes('METODOL')) {
          profileEnum = EvaluatorProfile.METODOLOGICO;
        }
        return {
          evaluatorId: evalId,
          profile: profileEnum,
          profileId: userProfile?.profileId,
        };
      }),
    );

    const riskEvaluatorIdsStr =
      RandomRiskSelectorService.selectAnnex10Evaluators(
        evaluatorCandidates.map((c) => ({
          evaluatorId: String(c.evaluatorId),
          profile: c.profile,
        })),
      );
    const riskEvaluatorIds = riskEvaluatorIdsStr.map((id) => Number(id));

    const riskAssignments = riskEvaluatorIds.map((evaluatorId) => {
      const assignment = new PeerRiskAssignmentOrmEntity();
      assignment.protocolId = protocolId;
      assignment.evaluatorId = evaluatorId;
      return assignment;
    });

    await this.peerRiskRepository.save(riskAssignments);

    // ──────────────────────────────────────────────────────────────────
    // PASO 4: Crear asignaciones de evaluación para TODOS los evaluadores
    //         (asignaciones_evaluacion — la tabla que alimenta el flujo
    //          de dictámenes éticos, my-assignments, submit, etc.)
    // ──────────────────────────────────────────────────────────────────
    const deadline: string | null = null;

    const createdAssignments: EvaluationAssignmentOrmEntity[] = [];
    for (const candidate of evaluatorCandidates) {
      const isAssignedForAnnex10 = riskEvaluatorIds.includes(
        candidate.evaluatorId,
      );

      const evalAssignment = await this.evaluationRepository.saveAssignment({
        versionId: version.id,
        evaluatorId: candidate.evaluatorId,
        profileId: candidate.profileId,
        statusId: AssignmentStatus.ASSIGNED,
        isAssignedForAnnex10,
        deadline,
        assignedByUserId: assignedBy,
      });
      createdAssignments.push(evalAssignment);
    }

    // Enviar notificación por correo a todos los evaluadores asignados
    for (const evaluatorId of evaluatorIds) {
      const evaluator = await this.userRepository.findOne({
        where: { id: evaluatorId },
      });
      if (evaluator) {
        await this.emailService
          .sendEvaluationAssignment(
            evaluator.institutionalEmail,
            evaluator.fullName,
            protocol.ceishCode || `PROTOCOLO-${protocolId}`,
            null,
          )
          .catch((e) =>
            console.error(
              `Error enviando notificación al evaluador ${evaluatorId}:`,
              e,
            ),
          );
      }
    }

    // Actualizar el protocolo a estado 'EN EVALUACIÓN' (statusId: 13)
    if (protocol.statusId !== 13) {
      await this.protocolOrmRepository.update(protocolId, { statusId: 13 });
    }

    return {
      message: `${evaluatorIds.length} evaluadores asignados exitosamente al protocolo.`,
      totalEvaluators: evaluatorIds.length,
      riskEvaluators: riskEvaluatorIds,
      allEvaluators: evaluatorIds,
      versionId: version.id,
      evaluationAssignmentIds: createdAssignments.map((a) => a.id),
      deadline,
    };
  }

  /**
   * Obtener asignaciones de riesgo pendientes para el evaluador logueado
   */
  async getMyPendingPeerAssignments(
    evaluatorId: number,
  ): Promise<
    Array<PendingPeerRiskAssignmentItem | LegacyPeerRiskAssignmentItem>
  > {
    // 1. Asignaciones canónicas (asignaciones_evaluacion con es_asignado_anexo_10 = true)
    const canonicalAssignments = await this.evalAssignmentRepo.find({
      where: {
        evaluatorId,
        isAssignedForAnnex10: true,
        // TSK-015-N28-6a (RF-14.13): el estado 5 (heredada sin activar) no se lista.
        statusId: In([AssignmentStatus.ASSIGNED]),
      },
      relations: [
        'version',
        'version.protocol',
        'version.protocol.studyType',
        'version.protocol.principalInvestigator',
      ],
      order: { assignedAt: 'DESC' },
    });

    // TSK-002-N52: RF-12.7 (4) y (4b) derogados; el evaluador trabaja su asignación desde que se asigna, sin esperar la convocatoria (antes filtro N42).
    const canonicalMapped: PendingPeerRiskAssignmentItem[] = [];
    for (const a of canonicalAssignments) {
      const activeProposal = await this.riskProposalRepo.findOne({
        where: { assignmentId: a.id, isCurrent: true },
      });
      if (!activeProposal) {
        canonicalMapped.push({
          id: a.id,
          evaluatorId: a.evaluatorId,
          protocolId: a.version?.protocolId,
          assignedAt: a.assignedAt,
          deadline: a.deadline,
          submittedAt: null,
          proposedRiskLevelId: null,
          observations: null,
          reportPath: null,
          protocol:
            a.version?.protocol &&
            ProtocolMapper.withLimitedInvestigator(a.version.protocol),
        });
      }
    }

    // 2. Asignaciones legacy si existiesen
    // TODO: [LEGACY-RETIREMENT] Retirar fallback a peerRiskRepository una vez ejecutada la migración de datos y verificado que 0 registros activos dependan de asignaciones_pares_riesgo.
    const legacyAssignments = await this.peerRiskRepository.find({
      where: {
        evaluatorId,
        submittedAt: IsNull(),
      },
      relations: [
        'protocol',
        'protocol.studyType',
        'protocol.principalInvestigator',
      ],
      order: { assignedAt: 'DESC' },
    });

    // Combinar evitando duplicados de protocolo
    const canonicalProtocolIds = new Set(
      canonicalMapped
        .map((c) => c.protocolId)
        .filter((id): id is number => typeof id === 'number'),
    );

    // TSK-002-N52: RF-12.7 (4) y (4b) derogados; el evaluador trabaja su asignación desde que se asigna, sin esperar la convocatoria (antes filtro N42 legacy).
    const filteredLegacy = legacyAssignments
      .filter((l) => !canonicalProtocolIds.has(l.protocolId))
      .map((l) => ({
        ...l,
        protocol:
          l.protocol && ProtocolMapper.withLimitedInvestigator(l.protocol),
      }));

    return [...canonicalMapped, ...filteredLegacy];
  }

  /**
   * Enviar propuesta de nivel de riesgo por parte de un par evaluador
   * TODO: [ARCHITECTURE-EXTRACTION] Extraer la lógica completa de evaluación de pares de riesgo a un caso de uso dedicado SubmitPeerRiskUseCase una vez retirado el soporte legacy.
   */
  async submitPeerRiskLevel(
    assignmentId: number,
    evaluatorId: number,
    dto: SubmitPeerRiskDto,
  ) {
    const notify: { fn: (() => Promise<void>) | null } = { fn: null };

    const txResult = await this.dataSource.transaction(async (manager) => {
      const evalAssignmentRepo = manager.getRepository(
        EvaluationAssignmentOrmEntity,
      );
      const riskProposalRepo = manager.getRepository(RiskProposalOrmEntity);
      const peerRiskRepo = manager.getRepository(PeerRiskAssignmentOrmEntity);
      const riskLevelRepo = manager.getRepository(RiskLevelOrmEntity);
      const protocolOrmRepo = manager.getRepository(ProtocolOrmEntity);

      // 1. Intentar encontrar la asignación en el modelo canónico
      const canonicalAssignment = await evalAssignmentRepo.findOne({
        where: { id: assignmentId },
        relations: ['version', 'version.protocol'],
      });

      if (canonicalAssignment) {
        if (canonicalAssignment.evaluatorId !== evaluatorId) {
          throw new BadRequestException(
            'No tiene permisos para responder esta asignación.',
          );
        }
        // TSK-002-N28-6g (H1): con el riesgo ya designado, una propuesta no modifica nada (409 sin escritura).
        if (canonicalAssignment.version?.protocol?.isRiskLevelDesignated) {
          throw new ConflictException(
            'El nivel de riesgo ya fue designado en la versión 1 y no puede modificarse.',
          );
        }
        // TSK-002-N52: RF-12.7 (4) y (4b) derogados; el evaluador trabaja su asignación desde que se asigna, sin esperar la convocatoria (antes guard N48).

        if (
          canonicalAssignment.statusId === +AssignmentStatus.REASIGNED_COI ||
          canonicalAssignment.statusId ===
            +AssignmentStatus.REASIGNED_VENCIMIENTO
        ) {
          throw new BadRequestException(
            'Esta asignación ha sido reasignada y ya no está vigente.',
          );
        }
        // TSK-015-N28-6a (RF-14.13): el 7 se acepta porque el dictamen puede enviarse antes.
        const riskRejection = assignmentStatusRejection(
          canonicalAssignment.statusId,
          [AssignmentStatus.ASSIGNED, AssignmentStatus.COMPLETED],
        );
        if (riskRejection) throw new ConflictException(riskRejection);
        if (!canonicalAssignment.isAssignedForAnnex10) {
          throw new BadRequestException(
            'Esta asignación no corresponde al Anexo 10 (evaluación de riesgo).',
          );
        }
        // TSK-015-DT09: antes de crear la propuesta (el camino legacy no se toca, DT-13).
        this.assertReportPathOfProtocol(
          dto.reportPath,
          canonicalAssignment.version?.protocolId,
        );

        // Bloqueo pesimista sobre las asignaciones de Anexo 10 vigentes de esta versión para evitar condiciones de carrera
        const annex10Assignments = await evalAssignmentRepo
          .createQueryBuilder('asg')
          .setLock('pessimistic_write')
          .where('asg.versionId = :versionId', {
            versionId: canonicalAssignment.versionId,
          })
          .andWhere('asg.isAssignedForAnnex10 = true')
          .andWhere('asg.statusId IN (:...activeStatuses)', {
            activeStatuses: [
              AssignmentStatus.SUGGESTED,
              AssignmentStatus.ASSIGNED,
              AssignmentStatus.COMPLETED,
            ],
          })
          .orderBy('asg.id', 'ASC')
          .getMany();

        const existingProposal = await riskProposalRepo.findOne({
          where: { assignmentId, isCurrent: true },
        });
        if (existingProposal) {
          throw new BadRequestException(
            'Esta asignación ya ha sido evaluada y enviada para la ronda actual.',
          );
        }

        const riskLevel = await riskLevelRepo.findOne({
          where: { id: dto.riskLevelId, isActive: true },
        });
        if (!riskLevel) {
          throw new NotFoundException(
            `Nivel de riesgo con ID ${dto.riskLevelId} no encontrado o inactivo.`,
          );
        }

        // Determinar la ronda
        const priorCount = await riskProposalRepo.count({
          where: { assignmentId },
        });
        const currentRound = priorCount + 1;

        // Crear la propuesta en la entidad canónica separada (RiskProposalOrmEntity)
        const proposal = riskProposalRepo.create({
          assignmentId,
          riskLevelId: dto.riskLevelId,
          observations: dto.observations,
          reportPath: dto.reportPath,
          round: currentRound,
          isCurrent: true,
        });
        await riskProposalRepo.save(proposal);

        // RF-12.2c — auditoría individual de la propuesta
        const auditRepo = manager.getRepository(AuditLogOrmEntity);
        await auditRepo.save(
          auditRepo.create({
            userId: evaluatorId,
            action: 'RISK_PROPOSAL_SUBMITTED',
            table: 'evaluacion.propuestas_riesgo',
            recordId: canonicalAssignment.version?.protocolId,
            newData: {
              riskLevelId: dto.riskLevelId,
              round: currentRound,
              assignmentId,
            },
          }),
        );

        // RF-12.2d/e: verificar todas las asignaciones activas de Anexo 10 de esta versión.
        if (annex10Assignments.length >= 1) {
          const foundProposals = await riskProposalRepo.find({
            where: annex10Assignments.map((assignment) => ({
              assignmentId: assignment.id,
              isCurrent: true,
            })),
          });
          const proposals =
            foundProposals ??
            (
              await Promise.all(
                annex10Assignments.map((assignment) =>
                  riskProposalRepo.findOne({
                    where: { assignmentId: assignment.id, isCurrent: true },
                  }),
                ),
              )
            ).filter(
              (proposal): proposal is RiskProposalOrmEntity => !!proposal,
            );

          if (proposals.length === annex10Assignments.length) {
            const p1Proposal = proposals[0];
            const p2Proposal = proposals[1] ?? proposals[0];
            const protocolId = canonicalAssignment.version?.protocolId;
            const protocol = protocolId
              ? await protocolOrmRepo.findOne({
                  where: { id: protocolId },
                })
              : null;

            if (protocol) {
              if (
                new Set(proposals.map((proposal) => proposal.riskLevelId))
                  .size === 1
              ) {
                const finalRiskLevelId = p1Proposal.riskLevelId;
                const finalRiskLevel = await riskLevelRepo.findOne({
                  where: { id: finalRiskLevelId },
                });

                if (finalRiskLevel) {
                  protocol.riskLevelId = finalRiskLevelId;
                  protocol.isRiskLevelDesignated = true;
                  // TSK-015-DT23: si los dictamenes ya estan completos pasa directamente a 14
                  protocol.statusId = protocol.versionActualId
                    ? await this.resolverEstadoTrasDesignacion(
                        manager,
                        protocol.versionActualId,
                      )
                    : ProtocolStatus.EN_EVALUACION;
                  await protocolOrmRepo.save(protocol);

                  // RF-12.2d — auditoría de designación automática (origen SISTEMA)
                  await auditRepo.save(
                    auditRepo.create({
                      action: 'RISK_LEVEL_AUTO_DESIGNATED',
                      table: 'public.protocolos',
                      recordId: protocolId,
                      protocolCode: protocol.ceishCode,
                      newData: {
                        riskLevelId: finalRiskLevelId,
                        round: currentRound,
                        assignmentIds: annex10Assignments.map((a) => a.id),
                      },
                    }),
                  );

                  // capturar datos para notificación post-commit (best-effort)
                  const versionIdForNotif = canonicalAssignment.versionId;
                  const protocolCodeForNotif = protocol.ceishCode ?? 'S/C';
                  const reviewTypeForNotif = String(
                    protocol.reviewType ?? ReviewType.PLENO,
                  );
                  notify.fn = async (): Promise<void> => {
                    try {
                      const allAssignments = await this.evalAssignmentRepo.find(
                        {
                          where: { versionId: versionIdForNotif },
                          select: ['evaluatorId'],
                        },
                      );
                      const userIds = [
                        ...new Set(
                          (allAssignments ?? []).map((a) => a.evaluatorId),
                        ),
                      ];
                      const users = await this.userRepository.find({
                        where: { id: In(userIds) },
                        select: ['id', 'fullName', 'institutionalEmail'],
                      });
                      for (const user of users) {
                        await this.emailService
                          .sendRiskLevelDesignated(
                            user.institutionalEmail,
                            user.fullName,
                            protocolCodeForNotif,
                            reviewTypeForNotif,
                          )
                          .catch((err: unknown) =>
                            this.logger.warn(
                              `[N24] Error notif designación a ${user.institutionalEmail}: ${err instanceof Error ? err.message : String(err)}`,
                            ),
                          );
                      }
                    } catch (err: unknown) {
                      this.logger.warn(
                        `[N24] Error post-commit notif designación: ${err instanceof Error ? err.message : String(err)}`,
                      );
                    }
                  };
                }
              } else {
                // Discrepancia: El sistema pasa el protocolo a estado DISCREPANCIA_RIESGO
                protocol.statusId = ProtocolStatus.DISCREPANCIA_RIESGO;
                protocol.isRiskLevelDesignated = false;
                await protocolOrmRepo.save(protocol);

                // NO borrar: marcar las propuestas actuales como es_vigente = false para abrir una nueva ronda
                for (const proposalItem of proposals) {
                  proposalItem.isCurrent = false;
                }
                await riskProposalRepo.save(proposals);

                // RF-12.2e — auditoría de discrepancia (origen SISTEMA)
                const p1Level = await riskLevelRepo.findOne({
                  where: { id: p1Proposal.riskLevelId },
                  select: ['id', 'code'],
                });
                const p2Level = await riskLevelRepo.findOne({
                  where: { id: p2Proposal.riskLevelId },
                  select: ['id', 'code'],
                });
                await auditRepo.save(
                  auditRepo.create({
                    action: 'RISK_LEVEL_DISCREPANCY',
                    table: 'public.protocolos',
                    recordId: protocolId,
                    protocolCode: protocol.ceishCode,
                    newData: {
                      p1: {
                        riskLevelId: p1Proposal.riskLevelId,
                        code: p1Level?.code,
                      },
                      p2: {
                        riskLevelId: p2Proposal.riskLevelId,
                        code: p2Level?.code,
                      },
                      proposalIds: proposals.map((proposal) => proposal.id),
                      assignmentIds: annex10Assignments.map((a) => a.id),
                      round: currentRound,
                    },
                  }),
                );

                // capturar datos para notificación post-commit (best-effort)
                const protocolCodeDisc = protocol.ceishCode ?? 'S/C';
                const codesProposed = [
                  p1Level?.code ?? String(p1Proposal.riskLevelId),
                  p2Level?.code ?? String(p2Proposal.riskLevelId),
                ];
                notify.fn = async (): Promise<void> => {
                  try {
                    const secretarias = await this.userRepository.find({
                      where: {
                        isActive: true,
                        roles: { code: RoleCode.SECRETARIA },
                      },
                      relations: ['roles'],
                      select: { id: true, institutionalEmail: true },
                    });
                    if (secretarias.length === 0) {
                      this.logger.warn(
                        '[N24] Sin usuarios con rol SECRETARIA para notificar discrepancia.',
                      );
                      return;
                    }
                    for (const sec of secretarias) {
                      await this.emailService
                        .sendRiskDiscrepancyAlert(
                          sec.institutionalEmail,
                          protocolCodeDisc,
                          codesProposed,
                        )
                        .catch((err: unknown) =>
                          this.logger.warn(
                            `[N24] Error notif discrepancia a ${sec.institutionalEmail}: ${err instanceof Error ? err.message : String(err)}`,
                          ),
                        );
                    }
                  } catch (err: unknown) {
                    this.logger.warn(
                      `[N24] Error post-commit notif discrepancia: ${err instanceof Error ? err.message : String(err)}`,
                    );
                  }
                };

                return {
                  message:
                    'Se ha detectado una discrepancia en las propuestas del nivel de riesgo. El nivel de riesgo será decidido en la sesión del pleno y registrado por la Secretaría.',
                };
              }
            }
          }
        }

        return {
          message: 'Propuesta de nivel de riesgo enviada exitosamente.',
        };
      }

      // 2. Fallback al modelo legacy
      // TODO: [LEGACY-RETIREMENT] Retirar fallback a peerRiskRepository una vez ejecutada la migración de datos y verificado que 0 registros activos dependan de asignaciones_pares_riesgo.
      const assignment = await peerRiskRepo.findOne({
        where: { id: assignmentId },
        relations: ['protocol'],
      });

      if (!assignment)
        throw new NotFoundException('Asignación de par no encontrada.');
      if (assignment.evaluatorId !== evaluatorId) {
        throw new BadRequestException(
          'No tiene permisos para responder esta asignación.',
        );
      }

      // TSK-002-N28-6g (H1): mismo criterio que el camino canónico; con el riesgo designado no se guarda nada.
      if (assignment.protocol?.isRiskLevelDesignated) {
        throw new ConflictException(
          'El nivel de riesgo ya fue designado en la versión 1 y no puede modificarse.',
        );
      }
      // TSK-002-N52: RF-12.7 (4) y (4b) derogados; el evaluador trabaja su asignación desde que se asigna, sin esperar la convocatoria (antes guard N48 legacy).

      if (assignment.submittedAt) {
        throw new BadRequestException(
          'Esta asignación ya ha sido evaluada y enviada.',
        );
      }

      const riskLevel = await riskLevelRepo.findOne({
        where: { id: dto.riskLevelId, isActive: true },
      });
      if (!riskLevel)
        throw new NotFoundException(
          `Nivel de riesgo con ID ${dto.riskLevelId} no encontrado o inactivo.`,
        );

      // Registrar la propuesta del evaluador
      assignment.proposedRiskLevelId = dto.riskLevelId;
      assignment.observations = dto.observations;
      assignment.reportPath = dto.reportPath;
      assignment.submittedAt = new Date();
      await peerRiskRepo.save(assignment);

      // Verificar si el otro par de riesgo (seleccionado aleatoriamente) ya respondió
      const peerAssignments = await peerRiskRepo.find({
        where: { protocolId: assignment.protocolId },
        relations: ['proposedRiskLevel'],
      });

      const allSubmitted = peerAssignments.every((a) => a.submittedAt !== null);

      if (allSubmitted && peerAssignments.length === 2) {
        // Ambos evaluadores de riesgo (seleccionados aleatoriamente) han respondido
        const [p1, p2] = peerAssignments;

        if (p1.proposedRiskLevelId === p2.proposedRiskLevelId) {
          // Coinciden en el riesgo: consolidamos
          const finalRiskLevelId = p1.proposedRiskLevelId!;

          // Obtener los detalles del nivel de riesgo final seleccionado
          const finalRiskLevel = await riskLevelRepo.findOne({
            where: { id: finalRiskLevelId },
          });

          if (finalRiskLevel) {
            // Actualizar el protocolo con el riesgo oficial y marcarlo como designado
            const protocol = assignment.protocol;
            protocol.riskLevelId = finalRiskLevelId;

            // Mapear reviewType según el tipo_revision del nivel de riesgo
            // (tipo_revision es 'EXPEDITA' o 'PLENO' o 'ENSAYO_CLINICO')
            protocol.isRiskLevelDesignated = true; // nivel_riesgo_confirmado = true
            protocol.statusId = ProtocolStatus.EN_EVALUACION;

            await protocolOrmRepo.save(protocol);
          }
        } else {
          // Discrepancia (legacy): pasar el protocolo a estado DISCREPANCIA_RIESGO.
          const protocol = assignment.protocol;
          protocol.statusId = ProtocolStatus.DISCREPANCIA_RIESGO;
          protocol.isRiskLevelDesignated = false;
          await protocolOrmRepo.save(protocol);

          // TODO: [refactor/remove-legacy-evaluations] Retirar bloque legacy completo. El reset destructivo de las propuestas ya no se aplica; las propuestas se archivan solo en el path canónico (isCurrent = false).

          return {
            message:
              'Se ha detectado una discrepancia en las propuestas del nivel de riesgo. El nivel de riesgo será decidido en la sesión del pleno y registrado por la Secretaría.',
          };
        }
      }

      return { message: 'Propuesta de nivel de riesgo enviada exitosamente.' };
    });

    if (notify.fn) {
      notify
        .fn()
        .catch((err: unknown) =>
          this.logger.warn(
            `[N24] Error en notificación post-commit: ${err instanceof Error ? err.message : String(err)}`,
          ),
        );
    }

    return txResult;
  }

  /**
   * RF-12.2f — designación en pleno por Secretaría.
   * Registra el nivel de riesgo acordado en sesión de pleno sobre un protocolo en DISCREPANCIA_RIESGO.
   */
  async designatePlenumRiskLevel(
    protocolId: number,
    dto: DesignatePlenumRiskDto,
    userId: number,
  ): Promise<{
    message: string;
    riskLevelId: number;
    reviewType: ReviewType;
    statusId: number;
  }> {
    // Validación 2: protocolo existe
    const protocol = await this.protocolOrmRepository.findOne({
      where: { id: protocolId },
    });
    if (!protocol) {
      throw new NotFoundException(
        `Protocolo con ID ${protocolId} no encontrado.`,
      );
    }

    // Validación 3: estado DISCREPANCIA_RIESGO
    if (protocol.statusId !== ProtocolStatus.DISCREPANCIA_RIESGO) {
      throw new ConflictException(
        'El protocolo no está en estado de discrepancia de riesgo.',
      );
    }

    // Validación 4: nivel de riesgo activo
    const riskLevel = await this.riskLevelRepository.findOne({
      where: { id: dto.riskLevelId, isActive: true },
    });
    if (!riskLevel) {
      throw new NotFoundException(
        `Nivel de riesgo con ID ${dto.riskLevelId} no encontrado o inactivo.`,
      );
    }

    // Validación 5: convocatoria incluye la versión actual del protocolo
    const convocatoriaItem = await this.convocatoriaProtocoloRepo.findOne({
      where: {
        convocatoriaId: dto.meetingId,
        versionId: protocol.versionActualId,
      },
    });
    if (!convocatoriaItem) {
      throw new ConflictException(
        'La convocatoria indicada no incluye este protocolo.',
      );
    }

    const meetingRepository = this
      .convocatoriaProtocoloRepo as Repository<ConvocatoriaProtocoloOrmEntity> & {
      createQueryBuilder?: Repository<ConvocatoriaProtocoloOrmEntity>['createQueryBuilder'];
    };
    if (meetingRepository.createQueryBuilder) {
      const meetingOnOrAfterToday = await meetingRepository
        .createQueryBuilder('item')
        .innerJoin('item.convocatoria', 'convocatoria')
        .where('item.id = :itemId', { itemId: convocatoriaItem.id })
        .andWhere(
          `NOW() >= (date_trunc('day', convocatoria.fechaReunion AT TIME ZONE 'America/Guayaquil') AT TIME ZONE 'America/Guayaquil')`,
        )
        .getOne();
      if (!meetingOnOrAfterToday) {
        throw new ConflictException(
          'El nivel de riesgo solo puede registrarse desde el d\\u00eda de la reuni\\u00f3n de la convocatoria.',
        );
      }
    }

    const txResult = await this.dataSource.transaction(async (manager) => {
      const protocolRepo = manager.getRepository(ProtocolOrmEntity);
      const auditRepo = manager.getRepository(AuditLogOrmEntity);

      protocol.riskLevelId = dto.riskLevelId;
      protocol.isRiskLevelDesignated = true;
      // TSK-015-DT23: si los dictamenes ya estan completos pasa directamente a 14
      protocol.statusId = protocol.versionActualId
        ? await this.resolverEstadoTrasDesignacion(
            manager,
            protocol.versionActualId,
          )
        : ProtocolStatus.EN_EVALUACION;
      await protocolRepo.save(protocol);

      await auditRepo.save(
        auditRepo.create({
          userId,
          action: 'RISK_LEVEL_PLENO_DESIGNATED',
          table: 'public.protocolos',
          recordId: protocolId,
          newData: {
            riskLevelId: dto.riskLevelId,
            meetingId: dto.meetingId,
            round: 'pleno',
          },
        }),
      );

      return {
        message: 'Nivel de riesgo designado en pleno exitosamente.',
        riskLevelId: dto.riskLevelId,
        reviewType: protocol.reviewType ?? ReviewType.PLENO,
        statusId: protocol.statusId,
      };
    });

    // Notificación post-commit best-effort a los evaluadores asignados
    (async () => {
      try {
        const ceishCode = protocol.ceishCode ?? 'S/C';
        const assignments = await this.evalAssignmentRepo.find({
          where: { versionId: protocol.versionActualId },
          select: ['evaluatorId'],
        });
        const userIds = [
          ...new Set(assignments.map((a) => a.evaluatorId).filter(Boolean)),
        ];
        const users = await this.userRepository.find({
          where: { id: In(userIds) },
          select: ['id', 'fullName', 'institutionalEmail'],
        });
        for (const user of users) {
          await this.emailService
            .sendRiskLevelDesignated(
              user.institutionalEmail,
              user.fullName,
              ceishCode,
              protocol.reviewType ?? ReviewType.PLENO,
            )
            .catch((err: unknown) =>
              this.logger.warn(
                `[N25] Error notif pleno a ${user.institutionalEmail}: ${err instanceof Error ? err.message : String(err)}`,
              ),
            );
        }
      } catch (err: unknown) {
        this.logger.warn(
          `[N25] Error post-commit notif pleno: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    })().catch(() => undefined);

    return txResult;
  }

  /**
   * Obtener lista ligera de evaluadores activos para el modal de asignación de pares (Secretaría y Presidenta)
   * Busca los usuarios activos registrados con el rol de 'EVALUADOR' en la base de datos
   */
  async getActiveEvaluators() {
    return this.userRepository.find({
      where: {
        isActive: true,
        roles: {
          code: 'EVALUADOR',
        },
      },
      select: {
        id: true,
        fullName: true,
        institutionalEmail: true,
      },
    });
  }

  /**
   * Obtener información sobre el estado de la conformidad y evaluaciones de un protocolo
   */
  async getSubmitProtocolInfo(protocolId: number, _userId: number) {
    void _userId;
    const protocol = await this.protocolOrmRepository.findOne({
      where: { id: protocolId },
      relations: [
        'studyType',
        'activeVersion',
        'activeVersion.reception',
        'versions',
      ],
    });

    if (!protocol) {
      throw new NotFoundException(`Protocolo ${protocolId} no encontrado`);
    }

    // TSK-015-N28-6j: asignaciones de la versión activa; sin versión activa, la 1.
    const version = await this.evaluationRepository.findVersionByProtocolId(
      protocolId,
      protocol.activeVersion?.versionNumber ?? 1,
    );
    if (!version) {
      return [];
    }

    const assignments =
      await this.evaluationRepository.findAssignmentsByVersionId(version.id);

    // Buscar asignaciones de pares de riesgo para identificar quién es evaluador de riesgo
    const currentRiskProposals =
      assignments.length && typeof this.riskProposalRepo.find === 'function'
        ? ((await this.riskProposalRepo.find({
            where: assignments.map((assignment) => ({
              assignmentId: assignment.id,
              isCurrent: true,
            })),
            select: ['assignmentId'],
          })) ?? [])
        : [];
    const assignmentsWithRiskProposal = new Set(
      currentRiskProposals.map((proposal) => proposal.assignmentId),
    );

    return assignments.map((a) => ({
      id: a.id.toString(),
      protocolId: protocolId.toString(),
      evaluatorId: a.evaluatorId.toString(),
      investigator: a.evaluator?.fullName || 'Evaluador Asignado',
      status:
        a.statusId === +AssignmentStatus.COMPLETED ? 'COMPLETED' : 'PENDING',
      reviewType: protocol.reviewType || 'PLENO',
      isRiskEvaluator: a.isAssignedForAnnex10,
      isAnnex9Unlocked:
        !a.isAssignedForAnnex10 || assignmentsWithRiskProposal.has(a.id),
      deadline: a.deadline,
      assignedAt: a.assignedAt ?? null,
      estadoConvocatoria: a.deadline
        ? 'Con plazo asignado'
        : 'Pendiente de convocatoria',
      evaluationDate: a.actualSubmissionDate || null,
    }));
  }

  /**
   * Consultar los detalles relacionales del checklist (Anexo 9) de una evaluación.
   * Enriquece cada ítem con su descripción canónica del catálogo y genera
   * estadísticas de cumplimiento por criterio técnico.
   */
  async getEvaluationChecklistDetails(id: number) {
    const { evaluation } = await this.resolveEvaluationAndAssignment(id);

    // Si no se encuentra evaluación o detalles (formulario nuevo sin borrador), retornar objeto estructurado con hasDraft: false
    if (!evaluation) {
      return {
        hasDraft: false,
        evaluacionId: null,
        items: [],
        stats: {},
      };
    }

    const details =
      await this.evaluationRepository.findEvaluationDetailsByEvaluationId(
        evaluation.id,
      );

    if (!details || details.length === 0) {
      return {
        hasDraft: false,
        evaluacionId: evaluation.id,
        items: [],
        stats: {},
      };
    }

    // Enriquecer con descripción canónica
    const enrichedItems = details.map((d) => ({
      id: d.id,
      evaluacionId: d.evaluacionId,
      criterioTipo: d.criterioTipo,
      itemCodigo: d.itemCodigo,
      descripcion: ANNEX9_ITEM_CATALOG[d.itemCodigo] ?? `Ítem ${d.itemCodigo}`,
      estado: d.estado,
      observaciones: d.observaciones ?? null,
      creadoEn: d.createdAt,
    }));

    // Estadísticas de cumplimiento por criterio
    const criterios = ['ETICA', 'METODOLOGIA', 'JURIDICA'] as const;
    const stats = criterios.reduce(
      (acc, criterio) => {
        const criterioItems = enrichedItems.filter(
          (i) => (i.criterioTipo as string) === criterio,
        );
        acc[criterio] = {
          total: criterioItems.length,
          cumple: criterioItems.filter((i) => (i.estado as string) === 'C')
            .length,
          noCumple: criterioItems.filter((i) => (i.estado as string) === 'NC')
            .length,
          noAplica: criterioItems.filter((i) => (i.estado as string) === 'NA')
            .length,
        };
        return acc;
      },
      {} as Record<
        string,
        { total: number; cumple: number; noCumple: number; noAplica: number }
      >,
    );

    return {
      hasDraft: true,
      evaluacionId: evaluation.id,
      totalItems: enrichedItems.length,
      estadisticas: stats,
      items: enrichedItems,
    };
  }

  /**
   * TSK-015-N22a (hallazgo Evaluador / tarea B7): el Anexo 9 lo ve solo el evaluador dueño de
   * la asignación, o quien tiene EVALUACION_INFORMES. Otro evaluador recibe 404 igual que si
   * la evaluación no existiera.
   */
  private assertPuedeVerAnexo9(
    id: number,
    assignment: EvaluationAssignmentOrmEntity | null,
    reader: { id: number; permissions?: string[] },
  ): void {
    const tieneInformes = (reader.permissions ?? []).includes(
      Permission.EVALUACION_INFORMES,
    );
    if (tieneInformes || assignment?.evaluatorId === reader.id) return;
    throw new NotFoundException(
      `No se encontró ninguna evaluación con ID de evaluación o ID de asignación igual a ${id}.`,
    );
  }

  /**
   * Fase 2: Obtener URL firmada (30 min) para descargar el PDF del Anexo 9
   * generado automáticamente desde Cloudflare R2.
   */
  async getEvaluationDocumentUrl(
    id: number,
    reader: { id: number; permissions?: string[] },
  ): Promise<{
    evaluacionId: number;
    downloadUrl: string;
    expiresInSeconds: number;
    r2Key: string;
  }> {
    const { evaluation, assignment } =
      await this.resolveEvaluationAndAssignment(id);

    if (!evaluation && !assignment) {
      throw new NotFoundException(
        `No se encontró ninguna evaluación con ID de evaluación o ID de asignación igual a ${id}.`,
      );
    }

    if (!evaluation) {
      throw new NotFoundException(
        `No se encontró ninguna evaluación con ID de evaluación o ID de asignación igual a ${id}.`,
      );
    }

    this.assertPuedeVerAnexo9(id, assignment, reader);

    if (!evaluation.rutaPdf) {
      throw new NotFoundException(
        `No existe un PDF del Anexo 9 generado para la evaluación #${evaluation.id}. ` +
          `El documento se genera automáticamente al registrar una evaluación EXPEDITA. ` +
          `Verifique que la evaluación sea de tipo Revisión Expedita.`,
      );
    }

    const SIGNED_URL_EXPIRY = 1800; // 30 minutos
    const downloadUrl = await this.storageService.getDownloadUrl(
      evaluation.rutaPdf,
      SIGNED_URL_EXPIRY,
    );

    return {
      evaluacionId: evaluation.id,
      downloadUrl,
      expiresInSeconds: SIGNED_URL_EXPIRY,
      r2Key: evaluation.rutaPdf,
    };
  }

  /**
   * Fase 2: Obtener URL firmada (30 min) para descargar el DOCX del Anexo 9
   * generado automáticamente desde Cloudflare R2.
   */
  async getEvaluationDocxUrl(
    id: number,
    reader: { id: number; permissions?: string[] },
  ): Promise<{
    evaluacionId: number;
    downloadUrl: string;
    expiresInSeconds: number;
    r2Key: string;
    filename: string;
  }> {
    const { evaluation, assignment } =
      await this.resolveEvaluationAndAssignment(id);

    if (!evaluation && !assignment) {
      throw new NotFoundException(
        `No se encontró ninguna evaluación con ID de evaluación o ID de asignación igual a ${id}.`,
      );
    }

    if (!evaluation) {
      throw new NotFoundException(
        `No se encontró ninguna evaluación con ID de evaluación o ID de asignación igual a ${id}.`,
      );
    }

    this.assertPuedeVerAnexo9(id, assignment, reader);

    if (!evaluation.rutaDocx) {
      throw new NotFoundException(
        `No existe un DOCX del Anexo 9 generado para la evaluación #${evaluation.id}. ` +
          `El documento Word se genera automáticamente al registrar una evaluación EXPEDITA. ` +
          `Verifique que la evaluación sea de tipo Revisión Expedita.`,
      );
    }

    const SIGNED_URL_EXPIRY = 1800; // 30 minutos
    const downloadUrl = await this.storageService.getDownloadUrl(
      evaluation.rutaDocx,
      SIGNED_URL_EXPIRY,
    );

    // Nombre sugerido de archivo para la descarga
    const filename = `Anexo9_Evaluacion_${evaluation.id}.docx`;

    return {
      evaluacionId: evaluation.id,
      downloadUrl,
      expiresInSeconds: SIGNED_URL_EXPIRY,
      r2Key: evaluation.rutaDocx,
      filename,
    };
  }

  async getObservationsForInvestigator(
    protocolId: number,
    userId: number,
    userPermissions: string[],
  ) {
    const protocol = await this.protocolOrmRepository.findOne({
      where: { id: protocolId },
      relations: ['investigators'],
    });
    if (!protocol) throw new NotFoundException('Protocolo no encontrado');

    const isOwner = protocol.principalInvestigatorId === userId;
    const isCoInvestigator = protocol.investigators?.some(
      (inv) => inv.userId === userId,
    );
    const hasOfficialPermission = userPermissions?.some((p) =>
      [
        Permission.EVALUACION_INFORMES,
        Permission.RESOLUCION_CREAR,
        Permission.RESOLUCION_FIRMAR,
        Permission.RECEPTION_VIEW,
      ].includes(p as Permission),
    );

    if (!isOwner && !isCoInvestigator && !hasOfficialPermission) {
      throw new ForbiddenException(
        'No tienes permiso para acceder a las observaciones de este protocolo.',
      );
    }

    const version = await this.evaluationRepository.findVersionByProtocolId(
      protocolId,
      protocol.currentVersion,
    );
    if (!version) {
      return {
        protocolId,
        observations: [],
        message: 'No hay evaluaciones registradas para este protocolo.',
      };
    }

    const assignments =
      await this.evaluationRepository.findAssignmentsByVersionId(version.id);
    const completedAssignments = assignments.filter(
      (a) => a.statusId === +AssignmentStatus.COMPLETED,
    );

    const observations: Array<{
      evaluatorProfile: string;
      result: number | undefined;
      reportPath: string | undefined;
    }> = [];
    for (const assignment of completedAssignments) {
      const evaluation =
        await this.evaluationRepository.findEvaluationByAssignmentId(
          assignment.id,
        );
      if (evaluation) {
        observations.push({
          evaluatorProfile: assignment.profile?.name || 'Evaluador',
          result: evaluation.result,
          reportPath: evaluation.reportPath || assignment.reportPath,
        });
      }
    }

    return {
      protocolId,
      versionNumber: version.versionNumber,
      observations,
    };
  }
  // TSK-015-DT23 (RF-14.17 v1.7.25): comprueba si las asignaciones activas (5,6,7) de la version
  // ya estan todas en COMPLETED con dictamen valido, usando el manager de la transaccion en curso.
  private async resolverEstadoTrasDesignacion(
    manager: EntityManager,
    versionActualId: number,
  ): Promise<ProtocolStatus.EN_EVALUACION | ProtocolStatus.EVALUADO> {
    const assignmentRepo = manager.getRepository(EvaluationAssignmentOrmEntity);
    const evaluationRepo = manager.getRepository(EvaluationOrmEntity);
    const filas = await assignmentRepo.find({
      where: {
        versionId: versionActualId,
        statusId: In([
          AssignmentStatus.SUGGESTED,
          AssignmentStatus.ASSIGNED,
          AssignmentStatus.COMPLETED,
        ]),
      },
      select: ['id', 'statusId'],
    });
    if (filas.length === 0) return ProtocolStatus.EN_EVALUACION;
    const evaluaciones = await evaluationRepo.find({
      where: { assignmentId: In(filas.map((f) => f.id)) },
      select: ['assignmentId', 'result'],
      order: { id: 'DESC' },
    });
    const resultadoPorAsignacion = new Map<number, number | null>();
    for (const ev of evaluaciones) {
      if (!resultadoPorAsignacion.has(ev.assignmentId)) {
        resultadoPorAsignacion.set(ev.assignmentId, ev.result ?? null);
      }
    }
    const calculo = calcularResultadoPleno(
      filas.map((f) => ({
        estadoId: f.statusId,
        resultadoId: resultadoPorAsignacion.get(f.id) ?? null,
      })),
    );
    return calculo.estado === 'CALCULADO'
      ? ProtocolStatus.EVALUADO
      : ProtocolStatus.EN_EVALUACION;
  }
}
