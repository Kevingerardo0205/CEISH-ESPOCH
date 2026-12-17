import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { Permission } from '../../../../shared/enums/permission.enum';
import { IReceptionRepository } from '../../domain/ports/reception.repository.port';
import { IProtocolRepository } from '../../../protocols/domain/ports/protocol.repository.port';
import { mensajeSolicitudesSinDocumento } from '../../../protocols/domain/services/can-submit-protocol';
import { ProtocolDeadlineService } from '../../../protocols/application/services/protocol-deadline.service';
import { RequirementsService } from '../../../protocols/application/services/requirements.service';
import { ReceptionMapper } from '../mappers/reception.mapper';
import { DocumentValidationMapper } from '../mappers/document-validation.mapper';
import { ReceptionStatus } from '../../../protocols/domain/enums/reception-status.enum';
import { ProtocolStatus } from '../../../protocols/domain/enums/protocol-status.enum';
import { StudyTypeCode } from '../../../protocols/domain/enums/study-type.enum';
import { RequirementStatus } from '../../../protocols/domain/enums/requirement-status.enum';
import {
  UploadDocumentDto,
  UploadMultipleDocumentsDto,
} from '../dtos/upload-document.dto';
import { DocumentOrmEntity } from '../../../documents/infrastructure/database/document.entity.orm';
import { ProtocolRequirementOrmEntity } from '../../../protocols/infrastructure/database/protocol-requirement.entity.orm';
import { ProtocolVersionOrmEntity } from '../../../evaluations/infrastructure/database/protocol-version.entity.orm';
import { ProtocolOrmEntity } from '../../../protocols/infrastructure/database/protocol.entity.orm';
import { ReceptionOrmEntity } from '../../infrastructure/database/reception.entity.orm';
import { RequirementMapper } from '../../../protocols/application/mappers/requirement.mapper';
import { ProtocolMapper } from '../../../protocols/application/mappers/protocol.mapper';
import {
  ParsedStorageKey,
  parseStorageKey,
} from '../../../../shared/storage/domain/storage-key';

/** TSK-015-DT03 (RF-17.6 v1.7.19): clave de un registro de documento. */
const MENSAJE_CLAVE_OBLIGATORIA =
  'La ruta/clave (path) del archivo es obligatoria';
const MENSAJE_CLAVE_OTRO_PROTOCOLO =
  'La clave del archivo no corresponde a este protocolo.';

/**
 * TSK-015-DT03 (RF-17.6 v1.7.19): la clave debe ser de requisito (`REQUISITO`) del mismo protocolo
 * y, si trae versión, de la versión activa. Si no, 400 sin guardar nada.
 */
function assertClaveDeRequisito(
  path: string | undefined,
  protocolId: number,
  versionActiva: number | undefined,
): void {
  if (!path || !path.trim()) {
    throw new BadRequestException(MENSAJE_CLAVE_OBLIGATORIA);
  }
  let clave: ParsedStorageKey;
  try {
    clave = parseStorageKey(path);
  } catch {
    throw new BadRequestException(MENSAJE_CLAVE_OTRO_PROTOCOLO);
  }
  if (
    clave.rule !== 'REQUISITO' ||
    clave.protocolId !== protocolId ||
    (clave.version !== undefined && clave.version !== versionActiva)
  ) {
    throw new BadRequestException(MENSAJE_CLAVE_OTRO_PROTOCOLO);
  }
}

const MENSAJE_REQUISITO_OTRA_VERSION =
  'El requisito no pertenece a la versión vigente del protocolo.';

/** TSK-015-N28-5 (RF-14.7 v1.7.5): fila espejo de la v2.0, que no admite subida ni cambios. */
const MENSAJE_FILA_ESPEJO =
  'El requisito se conserva de la versión anterior y no admite subida ni cambios en esta versión del protocolo.';

/** TSK-015-N28-5 (ajuste final): APROBADO o NO_APLICA en v>1. Mensaje propio, no reutilizar. */
const MENSAJE_APROBADO_VERSION_SUBSANACION =
  'El requisito ya fue aprobado en esta versión del protocolo y no admite una nueva subida.';

/** TSK-015-DT01 (RF-14.18 v1.7.42): estados en que la recepción de la versión vigente está cerrada. */
const RECEPCION_CERRADA: Readonly<Record<number, string>> = {
  [ProtocolStatus.COMPLETO]: 'COMPLETO',
  [ProtocolStatus.INCOMPLETO]: 'INCOMPLETO',
  [ProtocolStatus.ARCHIVADO_VENCIMIENTO]: 'ARCHIVADO',
};

/** TSK-015-DT01 (RF-14.18): finalizar o verificar una recepción cerrada responde 409. */
function assertRecepcionAbierta(estadoId: number | null | undefined): void {
  const cerrada =
    estadoId == null ? undefined : RECEPCION_CERRADA[Number(estadoId)];
  if (cerrada) {
    throw new ConflictException(
      `La recepción de la versión vigente ya está cerrada (${cerrada}); no se puede volver a finalizar ni verificar.`,
    );
  }
}

/** TSK-015-N28-5: la versión vigente es una subsanación (v>1). */
function esVersionSubsanacion(protocolo: {
  currentVersion: number;
  activeVersion?: { versionNumber?: number } | null;
}): boolean {
  return (
    protocolo.currentVersion > 1 ||
    (protocolo.activeVersion?.versionNumber ?? 0) > 1
  );
}

/**
 * TSK-015-N28-5: fila espejo = requisito heredado de una v>1, sin solicitud de la Secretaría y en
 * estado APROBADO o NO_APLICA. En v1 no existe.
 */
function esFilaEspejo(
  requisito: { status: RequirementStatus; solicitudTipo?: string | null },
  versionSubsanacion: boolean,
): boolean {
  return (
    versionSubsanacion &&
    !requisito.solicitudTipo &&
    (requisito.status === RequirementStatus.APROBADO ||
      requisito.status === RequirementStatus.NO_APLICA)
  );
}

import { DocumentValidationStatus } from '../../domain/enums/document-validation-status.enum';

import { PdfGeneratorService } from '../../../../shared/utils/pdf-generator.service';
import { IEmailServicePort } from '../../../notifications/domain/ports/email.service.port';
import {
  IInheritedEvaluatorsActivationPort,
  PendingActivationNotice,
} from '../../domain/ports/inherited-evaluators-activation.port';

@Injectable()
export class ReceptionService {
  constructor(
    private readonly receptionRepository: IReceptionRepository,
    private readonly protocolRepository: IProtocolRepository,
    private readonly deadlineService: ProtocolDeadlineService,
    private readonly requirementsService: RequirementsService,
    private readonly pdfGenerator: PdfGeneratorService,
    private readonly emailService: IEmailServicePort,

    @InjectRepository(ProtocolRequirementOrmEntity)
    private readonly requirementRepository: Repository<ProtocolRequirementOrmEntity>,

    @InjectRepository(ProtocolVersionOrmEntity)
    private readonly versionRepository: Repository<ProtocolVersionOrmEntity>,

    private readonly dataSource: DataSource,

    private readonly inheritedEvaluators: IInheritedEvaluatorsActivationPort,
  ) {}

  /**
   * TSK-015-DT01 (RF-14.18 v1.7.42): único camino que cierra la recepción de la versión vigente
   * (10 u 11). Bloquea la fila, vuelve a comprobar que siga abierta (409 si no) y ejecuta
   * `escribir` en la misma transacción: de dos cierres simultáneos, el segundo espera el bloqueo y
   * recibe el 409. Sin filtrar por estado: el mismo bloqueo serializa con la reposición de
   * evaluadores (TSK-015-N28-6c-2).
   */
  private async cerrarRecepcion<T>(
    receptionId: number,
    escribir: (
      manager: EntityManager,
      estadoPrevio: number | null,
    ) => Promise<T>,
  ): Promise<T> {
    return this.dataSource.transaction(async (manager) => {
      const [previo] = await manager.query<Array<{ estado_id: number | null }>>(
        `SELECT estado_id FROM recepcion.recepciones WHERE id = $1 FOR UPDATE`,
        [receptionId],
      );
      const estadoPrevio =
        previo?.estado_id == null ? null : Number(previo.estado_id);
      assertRecepcionAbierta(estadoPrevio);
      return escribir(manager, estadoPrevio);
    });
  }

  /**
   * Único punto que guarda una recepción en COMPLETO (10). TSK-015-DT01 (RF-14.18): el código
   * CEISH nuevo (si falta), la recepción y, en una versión mayor que 1, la activación de los
   * evaluadores heredados (TSK-015-N28-6b, RF-14.12) comparten la transacción de
   * `cerrarRecepcion`; si algo falla, la recepción no queda en 10. El código se calcula antes de
   * abrirla: usa otra conexión del pool y no debe pedirse con la transacción abierta. Con el grupo
   * de evaluadores incompleto la recepción queda en 10 sin activar (TSK-015-N28-6c-2). Los avisos
   * de la activación van después del commit.
   */
  private async guardarRecepcionCompleta(
    reception: ReceptionOrmEntity,
    protocol: { id: number; ceishCode?: string | null },
    tipoEstudioId: number,
    fecha: Date,
  ): Promise<void> {
    const requiereCodigo = !protocol.ceishCode;
    if (requiereCodigo) {
      protocol.ceishCode = await this.receptionRepository.generateCeishCode(
        tipoEstudioId,
        fecha.getFullYear(),
      );
    }
    const notice = await this.cerrarRecepcion(
      reception.id,
      async (
        manager,
        estadoPrevio,
      ): Promise<PendingActivationNotice | null> => {
        if (requiereCodigo) {
          await manager.update(ProtocolOrmEntity, protocol.id, {
            ceishCode: protocol.ceishCode ?? undefined,
          });
        }
        await manager.save(ReceptionOrmEntity, reception);
        if ((reception.version.versionNumber ?? 1) <= 1) return null;
        return this.inheritedEvaluators.activate(manager, {
          protocolId: protocol.id,
          versionId: reception.versionId,
          protocolCode: protocol.ceishCode,
          becameComplete: estadoPrevio !== Number(ProtocolStatus.COMPLETO),
        });
      },
    );
    await notice?.send();
  }

  /**
   * Obtiene el detalle completo para la pantalla de validación (Checklist)
   */
  async getValidationDetail(
    protocolId: number,
    userId: number,
    userPermissions: string[],
  ) {
    const protocol = await this.protocolRepository.findById(protocolId, {
      relations: [
        'studyType',
        'principalInvestigator',
        'checklist',
        'investigators',
        // TSK-015-N28-5: necesario para saber si la versión vigente es una subsanación (v>1).
        'activeVersion',
        // TSK-015-DT35 (RF-14.18): sin ella, globalStatus no ve el estado real de la recepción.
        'activeVersion.reception',
      ],
    });
    if (!protocol) throw new NotFoundException('Protocolo no encontrado');

    const hasOfficialPermission = userPermissions?.some((p) =>
      [
        Permission.RECEPTION_VIEW,
        Permission.EVALUACION_RIESGO,
        Permission.EVALUATION_VIEW_MINE,
      ].includes(p as Permission),
    );

    const isOwner = protocol.principalInvestigatorId === userId;
    const isCoInvestigator = protocol.investigators?.some(
      (inv) => inv.userId === userId,
    );

    if (!hasOfficialPermission && !isOwner && !isCoInvestigator) {
      throw new ForbiddenException(
        'No tienes permisos para acceder al detalle de validación de este protocolo',
      );
    }

    const reception =
      await this.receptionRepository.findByProtocolId(protocolId);
    const documents =
      await this.receptionRepository.findDocumentsByProtocolId(protocolId);

    // Mapeo robusto de requerimientos con sus documentos adjuntos
    const unmappedDocs = [...documents];

    const versionSubsanacion = esVersionSubsanacion(protocol);
    const checklistWithDocs = RequirementMapper.delaVersion(
      protocol.checklist,
      protocol.versionActualId,
    ).map((req) => {
      // 1. Intentar match por ID directo (3FN)
      let docIndex = unmappedDocs.findIndex((d) => d.requirementId === req.id);

      // 2. Si falla, intentar match por código o nombre
      if (docIndex === -1) {
        docIndex = unmappedDocs.findIndex(
          (d) =>
            (d.fileName &&
              d.fileName
                .toLowerCase()
                .includes(req.requirementName.toLowerCase())) ||
            (d.fileName &&
              d.fileName
                .toLowerCase()
                .includes(req.requirementCode.toLowerCase())),
        );
      }

      // 3. Fallback final (Secuencial): Tomar el primer documento disponible si el requerimiento está marcado como PRESENTADO
      // Esto es útil para los datos antiguos o uploads de prueba masivos
      if (
        docIndex === -1 &&
        (req.status === RequirementStatus.PRESENTADO ||
          req.status === RequirementStatus.APROBADO) &&
        unmappedDocs.length > 0
      ) {
        docIndex = 0;
      }

      let doc: DocumentOrmEntity | null = null;
      if (docIndex !== -1) {
        doc = unmappedDocs[docIndex];
        // Remover el documento asignado para no asignarlo a otro requerimiento
        unmappedDocs.splice(docIndex, 1);
      }

      return {
        ...RequirementMapper.toResponse(req),
        // TSK-015-N28-5 (RF-14.7): solo el espejo con documento enlazado a esta fila (no el cruce posicional).
        esReferencia:
          doc !== null &&
          doc.requirementId === req.id &&
          req.status === RequirementStatus.APROBADO &&
          esFilaEspejo(req, versionSubsanacion),
        attachedDocument: doc
          ? {
              id: doc.id,
              fileName: doc.fileName,
              path: doc.path,
              isValidated: doc.isValidatedBySecretary,
              uploadedAt: doc.createdAt,
              pageCount: doc.pageCount,
            }
          : null,
      };
    });

    return {
      header: {
        id: protocol.id,
        ceishCode: protocol.ceishCode || 'TRÁMITE EN PROCESO',
        title: protocol.title,
        submissionDate: protocol.receptionDate || protocol.createdAt,
        investigator: protocol.principalInvestigator?.fullName || 'No asignado',
        studyType: protocol.studyType?.name || 'No especificado',
      },
      checklist: checklistWithDocs,
      globalStatus: {
        isComplete: protocol.receptionStatus === ReceptionStatus.COMPLETO,
        status: protocol.receptionStatus,
        version: protocol.version || 1,
        hasMissingItems: reception?.hasMissingItems || false,
        missingItemsList:
          reception?.missingItemsList || protocol.missingRequirements,
        submissionDeadline: protocol.submissionDeadline,
      },
    };
  }

  /**
   * Obtiene la lista completa de protocolos en bandeja de secretaría (optimizada y sin paginación)
   */
  async getProtocolsForReception(status?: string) {
    const data =
      await this.protocolRepository.findProtocolsForReception(status);

    return data.map((p) => ({
      id: p.id,
      ceishCode: p.ceishCode,
      title: p.title,
      receptionStatus: p.receptionStatus,
      receptionDate: p.receptionDate,
      submissionDeadline: p.submissionDeadline,
      studyType: p.studyType ? p.studyType.name : null,
      principalInvestigator: p.principalInvestigator
        ? p.principalInvestigator.fullName
        : null,
      ...ProtocolMapper.toStage(p),
    }));
  }

  /**
   * Fase 3 y 4: Motor de Decisión y Notificaciones Automáticas
   */

  async finalizarRevision(protocolId: number) {
    const reception =
      await this.receptionRepository.findByProtocolId(protocolId);
    if (!reception) throw new NotFoundException('Recepción no encontrada');
    // TSK-015-DT01 (RF-14.18): antes que las demás guardas; se repite con bloqueo al cerrar.
    assertRecepcionAbierta(reception.statusId);

    const protocol = await this.protocolRepository.findById(protocolId, {
      relations: ['principalInvestigator', 'studyType', 'checklist'],
    });
    if (!protocol) throw new NotFoundException('Protocolo no encontrado');

    const investigator = protocol.principalInvestigator;
    // Checklist de la versión vigente (TSK-015-N28-3): no mezclar filas de otras versiones.
    const checklistVigente = RequirementMapper.delaVersion(
      protocol.checklist,
      protocol.versionActualId,
    );

    // TSK-015-N28-4 (RF-14.8, v1.7.4): no finalizar con solicitudes sin documento en la versión vigente.
    const pendientes =
      await this.protocolRepository.findSolicitudesSinDocumento(protocolId);
    if (pendientes.length > 0) {
      throw new ConflictException(mensajeSolicitudesSinDocumento(pendientes));
    }

    // ── NUEVO: Validar que no queden documentos sin calificar por secretaría ──
    const uploadedDocs =
      await this.receptionRepository.findDocumentsByProtocolId(protocolId);
    const unvalidatedDocs = uploadedDocs.filter(
      (d) => !d.isValidatedBySecretary,
    );
    if (unvalidatedDocs.length > 0) {
      throw new BadRequestException(
        `No se puede finalizar la revisión: existen ${unvalidatedDocs.length} documentos subidos pendientes de validación por parte de la Secretaría.`,
      );
    }

    const studyTypeCode =
      (protocol.studyType?.code as StudyTypeCode) || StudyTypeCode.IO;
    const requiredDocs = await this.requirementsService.calcularRequeridos(
      studyTypeCode,
      {
        muestras: protocol.usesBiologicalSamples,
        vulnerable: protocol.isVulnerablePopulation,
        multicentrico: protocol.isMulticentric,
        institucionesPublicas: protocol.hasExternalInstitutions,
        poblacionIndigena: protocol.isIndigenousPopulation,
        tesis: protocol.isThesis,
      },
    );

    const missingRequirements: string[] = [];

    for (const req of requiredDocs) {
      if (!req.isRequired) continue;

      // 1. Intentar buscar el estado del requisito en la lista de verificación (checklist) real de la DB
      const checklistItem = checklistVigente.find(
        (c) => c.requirementCode === req.code,
      );

      if (checklistItem) {
        if (
          checklistItem.status === RequirementStatus.APROBADO ||
          checklistItem.status === RequirementStatus.NO_APLICA
        ) {
          // Si ya está aprobado o validado por la Secretaría, no falta ni requiere subsanación
          continue;
        }

        if (checklistItem.status === RequirementStatus.RECHAZADO) {
          const obs = checklistItem.observations
            ? `: ${checklistItem.observations}`
            : ' (Sin observaciones específicas)';
          missingRequirements.push(`- ${req.name} requiere corrección${obs}`);
          continue;
        }

        // Si está PENDIENTE o NO_PRESENTADO, se considera faltante
        missingRequirements.push(`- Falta documento obligatorio: ${req.name}`);
        continue;
      }

      // Si el requisito no tiene checklist, es faltante (sin fallback por nombre)
      missingRequirements.push(`- Falta documento obligatorio: ${req.name}`);
    }

    const now = new Date();

    if (missingRequirements.length === 0) {
      reception.statusId = 10;
      reception.receptionDate = now;
      await this.guardarRecepcionCompleta(
        reception,
        protocol,
        protocol.studyTypeId || protocol.studyType?.id || 1,
        now,
      );

      // CRÍTICO 4: Crear automáticamente la Versión 1 en versiones_protocolo
      const existingVersion = await this.versionRepository.findOne({
        where: { protocolId, versionNumber: 1 },
      });
      if (!existingVersion) {
        await this.versionRepository.save({
          protocolId,
          versionNumber: 1,
          submissionDate: now,
          statusId: 1, // Estado inicial
        });
      }

      const ceishCode = protocol.ceishCode || 'PENDIENTE-ASIGNACION';

      const pdfBuffer = await this.pdfGenerator.generateReceptionCertificate({
        ceishCode: ceishCode,
        investigatorName: investigator?.fullName || 'Investigador',
        protocolTitle: protocol.title || 'Sin Título',
        date: now,
        studyType: protocol.studyType?.name || 'Observacional',
        version: 1,
        checklist: checklistVigente.map((c) => ({
          requirementName: c.requirementName,
          status: c.status,
          pageCount: c.pageCount || 0,
        })),
      });

      await this.emailService
        .sendReceptionComplete(
          investigator?.institutionalEmail || '',
          investigator?.fullName || 'Investigador',
          protocol.title || 'Sin Título',
          ceishCode,
          pdfBuffer,
        )
        .catch((e) => console.error('Error enviando email completo:', e));

      await this.emailService
        .notifyPresidentNewProtocol(
          'presidente.ceish@espoch.edu.ec',
          protocol.title || 'Sin Título',
          ceishCode,
        )
        .catch((e) => console.error('Error notificando al presidente:', e));

      return {
        status: ReceptionStatus.COMPLETO,
        ceishCode: ceishCode,
        message:
          'Protocolo completado. Se ha enviado la constancia por correo al investigador.',
      };
    } else {
      reception.statusId = 11;
      reception.completionDeadlineDate =
        this.deadlineService.calculateSubmissionDeadline(now);
      const plazo = this.deadlineService.getSubmissionDias();
      const missingList = missingRequirements.join('\n');
      reception.missingItemsList = missingList;
      reception.hasMissingItems = true;

      await this.cerrarRecepcion(reception.id, (manager) =>
        manager.save(ReceptionOrmEntity, reception),
      );

      await this.emailService
        .sendReceptionIncomplete(
          investigator?.institutionalEmail || '',
          investigator?.fullName || 'Investigador',
          protocol.title || 'Sin Título',
          missingList,
          reception.completionDeadlineDate,
          plazo,
        )
        .catch((e) => console.error('Error enviando email incompleto:', e));

      return {
        status: ReceptionStatus.INCOMPLETO,
        message:
          'Se han detectado observaciones. Se ha notificado al investigador.',
        missingItems: missingRequirements,
        deadline: reception.completionDeadlineDate,
      };
    }
  }

  async iniciarRecepcion(protocolId: number, createdByUserId: number) {
    const protocol = await this.protocolRepository.findById(protocolId, {
      relations: ['studyType'],
    });
    if (!protocol)
      throw new NotFoundException(`Protocol ${protocolId} not found`);

    const studyTypeCode =
      (protocol.studyType?.code as StudyTypeCode) || StudyTypeCode.IO;
    const calculatedRequirements =
      await this.requirementsService.calcularRequeridos(studyTypeCode, {
        muestras: protocol.usesBiologicalSamples,
        vulnerable: protocol.isVulnerablePopulation,
        multicentrico: protocol.isMulticentric,
        institucionesPublicas: protocol.hasExternalInstitutions,
        poblacionIndigena: protocol.isIndigenousPopulation,
        tesis: protocol.isThesis,
      });

    const mensajeConflicto = `La recepción ya ha sido iniciada para la versión 1 del protocolo ${protocolId}`;

    // Versión 1, recepción y checklist se escriben en una sola transacción (TSK-015-N28-1, RF-14.11).
    // La versión 1 se bloquea con FOR UPDATE; si aún no existe, la restricción única
    // (protocolo_id, numero_version) decide la carrera. El perdedor recibe el mismo 409 que una
    // llamada secuencial y no crea filas.
    let receptionId: number;
    try {
      receptionId = await this.dataSource.transaction(async (manager) => {
        const versionRepo = manager.getRepository(ProtocolVersionOrmEntity);
        let version = await versionRepo.findOne({
          where: { protocolId, versionNumber: 1 },
          lock: { mode: 'pessimistic_write' },
        });
        if (!version) {
          version = await versionRepo.save({
            protocolId,
            versionNumber: 1,
            submissionDate: new Date(),
            statusId: 1, // Estado Inicial
          });
        }

        const existingReception = await manager
          .getRepository(ReceptionOrmEntity)
          .findOne({ where: { versionId: version.id } });
        if (existingReception) throw new ConflictException(mensajeConflicto);

        await manager
          .getRepository(ProtocolOrmEntity)
          .update(protocolId, { versionActualId: version.id });

        const requirementRepo = manager.getRepository(
          ProtocolRequirementOrmEntity,
        );
        const existingRequirements = await requirementRepo.count({
          where: { protocolId, versionId: version.id },
        });
        if (existingRequirements === 0) {
          const checklist = calculatedRequirements.map((req) => ({
            protocolId,
            versionId: version.id,
            requirementCode: req.code,
            requirementName: req.name,
            status: RequirementStatus.NO_PRESENTADO,
            pageCount: 0,
          }));
          await requirementRepo.save(checklist);
        }

        const reception = await manager.getRepository(ReceptionOrmEntity).save({
          versionId: version.id,
          createdByUserId,
          receptionDate: new Date(),
          statusId: 9,
        });
        return reception.id;
      });
    } catch (error) {
      if (this.esViolacionUnica(error))
        throw new ConflictException(mensajeConflicto);
      throw error;
    }

    const fullReception = await this.receptionRepository.findById(receptionId);
    return ReceptionMapper.toResponse(fullReception!);
  }

  private esViolacionUnica(error: unknown): boolean {
    const codigo =
      (error as { code?: string } | null)?.code ??
      (error as { driverError?: { code?: string } } | null)?.driverError?.code;
    return codigo === '23505';
  }

  async findOneByProtocolId(protocolId: number) {
    const reception =
      await this.receptionRepository.findByProtocolId(protocolId);
    if (!reception)
      throw new NotFoundException(
        `Reception for protocol ${protocolId} not found`,
      );
    return ReceptionMapper.toResponse(reception);
  }

  async uploadDocument(dto: UploadDocumentDto, uploadedBy: number) {
    if (!dto.protocolId) {
      throw new BadRequestException('El ID del protocolo es obligatorio');
    }
    const protocol = await this.protocolRepository.findById(dto.protocolId);
    if (!protocol) throw new NotFoundException('Protocolo no encontrado');

    assertClaveDeRequisito(
      dto.path,
      dto.protocolId,
      protocol.activeVersion?.versionNumber,
    );

    // Para las subsanaciones de versión (V2, V3, etc.), la subida debe estar abierta si la versión actual es mayor a 1
    // o si el estado del protocolo es REQUIERE_SUBSANACION (19, 20) o EN_CONTROL_DOCUMENTAL (21).
    const isVersionSubsanacionActive =
      (protocol.currentVersion && protocol.currentVersion > 1) ||
      (protocol.activeVersion?.versionNumber != null &&
        protocol.activeVersion.versionNumber > 1) ||
      protocol.statusId === 19 ||
      protocol.statusId === 20 ||
      protocol.statusId === 21;

    if (
      !isVersionSubsanacionActive &&
      protocol.receptionStatus === ReceptionStatus.EN_REVISION_SECRETARIA
    ) {
      throw new BadRequestException(
        'No puede subir documentos mientras el protocolo está en revisión estricta de secretaría.',
      );
    }

    // Validar inmutabilidad de requisitos aprobados o no aplicables
    let requirement: ProtocolRequirementOrmEntity | null = null;
    if (dto.requirementId) {
      requirement = await this.requirementRepository.findOne({
        where: { id: dto.requirementId },
      });
      // TSK-015-N28-3: el requisito debe pertenecer a la versión vigente.
      if (!requirement || requirement.versionId !== protocol.versionActualId) {
        throw new ConflictException(MENSAJE_REQUISITO_OTRA_VERSION);
      }
    } else if (dto.requirementCode && protocol.versionActualId != null) {
      // Sin versión vigente no se busca: TypeORM ignoraría un versionId undefined.
      requirement = await this.requirementRepository.findOne({
        where: {
          protocolId: dto.protocolId,
          requirementCode: dto.requirementCode,
          versionId: protocol.versionActualId,
        },
      });
      // TSK-015-N28-5: si el código solo existe en otra versión, mismo 409 que por requirementId.
      if (!requirement) {
        const deOtraVersion = await this.requirementRepository.findOne({
          where: {
            protocolId: dto.protocolId,
            requirementCode: dto.requirementCode,
          },
        });
        if (deOtraVersion) {
          throw new ConflictException(MENSAJE_REQUISITO_OTRA_VERSION);
        }
      }
    }

    // TSK-015-N28-5 (RF-14.7 v1.7.5): en v>1 la fila espejo (heredada, sin solicitud) no admite subida.
    if (
      requirement &&
      esFilaEspejo(requirement, esVersionSubsanacion(protocol))
    ) {
      throw new ConflictException(MENSAJE_FILA_ESPEJO);
    }

    // Comportamiento de la v1 anterior a N28-5, sin cambios: APROBADO o NO_APLICA no se vuelve a subir,
    // salvo en los estados 19-21 (exención de isMultiversion; el flujo legado de calls.service.ts
    // reinicia la v1 en sitio y no se ha verificado qué estados deja).
    const exentoEstadoLegadoV1 =
      protocol.statusId === 19 ||
      protocol.statusId === 20 ||
      protocol.statusId === 21;
    if (
      requirement &&
      !esVersionSubsanacion(protocol) &&
      !exentoEstadoLegadoV1 &&
      (requirement.status === RequirementStatus.APROBADO ||
        requirement.status === RequirementStatus.NO_APLICA)
    ) {
      throw new BadRequestException(
        `El requisito '${requirement.requirementName || requirement.requirementCode}' ya se encuentra aprobado o no aplica en la versión previa y no se puede volver a subir.`,
      );
    }

    // TSK-015-N28-5 (decisión del 29/11/2026, ajuste final): en v>1 un APROBADO o NO_APLICA es inmutable (409).
    if (
      requirement &&
      esVersionSubsanacion(protocol) &&
      (requirement.status === RequirementStatus.APROBADO ||
        requirement.status === RequirementStatus.NO_APLICA)
    ) {
      throw new ConflictException(MENSAJE_APROBADO_VERSION_SUBSANACION);
    }

    const document = await this.receptionRepository.saveDocument({
      protocolId: dto.protocolId,
      versionId: protocol.versionActualId, // Asociamos el documento a la versión actual activa
      requirementId: dto.requirementId, // 3FN: Vínculo directo
      fileName: dto.fileName,
      path: dto.path,
      pageCount: dto.pageCount,
      sizeBytes: dto.sizeBytes,
      isConfidential: dto.isConfidential ?? true,
      uploadedByUserId: uploadedBy,
      isValidatedBySecretary: false,
    });

    // Actualizar estado en checklist
    if (dto.requirementId) {
      await this.requirementRepository.update(dto.requirementId, {
        status: RequirementStatus.PRESENTADO,
        pageCount: dto.pageCount || 0,
      });
    } else if (dto.requirementCode) {
      // Fallback por código para compatibilidad
      const req =
        protocol.versionActualId != null
          ? await this.requirementRepository.findOne({
              where: {
                protocolId: dto.protocolId,
                requirementCode: dto.requirementCode,
                versionId: protocol.versionActualId,
              },
            })
          : null;
      if (req) {
        await this.requirementRepository.update(req.id, {
          status: RequirementStatus.PRESENTADO,
          pageCount: dto.pageCount || 0,
        });
      }
    }

    return document;
  }

  async uploadMultipleDocuments(
    dto: UploadMultipleDocumentsDto,
    uploadedBy: number,
  ) {
    const protocol = await this.protocolRepository.findById(dto.protocolId);
    if (!protocol) throw new NotFoundException('Protocolo no encontrado');

    const isVersionSubsanacionActive =
      (protocol.currentVersion && protocol.currentVersion > 1) ||
      (protocol.activeVersion?.versionNumber != null &&
        protocol.activeVersion.versionNumber > 1) ||
      protocol.statusId === 19 ||
      protocol.statusId === 20 ||
      protocol.statusId === 21;

    if (
      !isVersionSubsanacionActive &&
      (protocol.receptionStatus === ReceptionStatus.EN_REVISION_SECRETARIA ||
        protocol.receptionStatus === ReceptionStatus.COMPLETO)
    ) {
      throw new BadRequestException(
        'No puede subir documentos mientras el protocolo está en revisión.',
      );
    }

    if (dto.documents.length > 50) {
      throw new BadRequestException('Máximo 50 archivos permitidos por carga.');
    }

    // TSK-015-DT03: una clave inválida rechaza el lote completo antes de guardar ningún documento.
    for (const docDto of dto.documents) {
      assertClaveDeRequisito(
        docDto.path,
        dto.protocolId,
        protocol.activeVersion?.versionNumber,
      );
    }

    const savedDocuments: DocumentOrmEntity[] = [];
    for (const docDto of dto.documents) {
      const doc = await this.uploadDocument(
        {
          ...docDto,
          protocolId: dto.protocolId,
        },
        uploadedBy,
      );
      savedDocuments.push(doc);
    }
    return savedDocuments;
  }

  async verificarRequisitos(
    protocolId: number,
    isComplete: boolean,
    missingItems?: string,
  ) {
    const reception =
      await this.receptionRepository.findByProtocolId(protocolId);
    if (!reception)
      throw new NotFoundException(
        `Reception for protocol ${protocolId} not found`,
      );
    // TSK-015-DT01 (RF-14.18, D4): verify tampoco reescribe una recepción cerrada.
    assertRecepcionAbierta(reception.statusId);

    const now = new Date();

    if (isComplete) {
      const protocol = await this.protocolRepository.findById(protocolId, {
        relations: ['studyType', 'checklist'],
      });
      if (!protocol) throw new NotFoundException('Protocolo no encontrado');

      const studyTypeCode =
        (protocol.studyType?.code as StudyTypeCode) || StudyTypeCode.IO;
      const requiredDocs = await this.requirementsService.calcularRequeridos(
        studyTypeCode,
        {
          muestras: protocol.usesBiologicalSamples,
          vulnerable: protocol.isVulnerablePopulation,
          multicentrico: protocol.isMulticentric,
          institucionesPublicas: protocol.hasExternalInstitutions,
          poblacionIndigena: protocol.isIndigenousPopulation,
          tesis: protocol.isThesis,
        },
      );

      const missing: string[] = [];
      const checklistVigente = RequirementMapper.delaVersion(
        protocol.checklist,
        protocol.versionActualId,
      );

      for (const req of requiredDocs) {
        if (!req.isRequired) continue;

        const checklistItem = checklistVigente.find(
          (c) => c.requirementCode === req.code,
        );

        if (
          checklistItem &&
          (checklistItem.status === RequirementStatus.APROBADO ||
            checklistItem.status === RequirementStatus.PRESENTADO ||
            checklistItem.status === RequirementStatus.NO_APLICA)
        ) {
          continue;
        }

        missing.push(req.name);
      }

      if (missing.length > 0) {
        throw new BadRequestException(
          `Faltan requisitos obligatorios o corregidos: ${missing.join(', ')}`,
        );
      }

      reception.hasMissingItems = false;
      reception.statusId = 10;
      reception.receptionDate = now;
      await this.guardarRecepcionCompleta(
        reception,
        protocol,
        protocol.studyTypeId || 1,
        now,
      );

      // CRÍTICO 4: Crear automáticamente la Versión 1 en versiones_protocolo
      const existingVersion = await this.versionRepository.findOne({
        where: { protocolId, versionNumber: 1 },
      });
      if (!existingVersion) {
        await this.versionRepository.save({
          protocolId,
          versionNumber: 1,
          submissionDate: now,
          statusId: 1, // Estado inicial
        });
      }
    } else {
      reception.hasMissingItems = true;
      reception.missingItemsList = missingItems;
      reception.statusId = 11;
      reception.completionDeadlineDate =
        this.deadlineService.calculateSubmissionDeadline(now);
      reception.missingItemsNotificationDate = now;
      await this.cerrarRecepcion(reception.id, (manager) =>
        manager.save(ReceptionOrmEntity, reception),
      );
    }

    return ReceptionMapper.toResponse(reception);
  }

  async updateRequirementStatus(
    protocolId: number,
    requirementId: number,
    status: RequirementStatus,
  ) {
    const requirement = await this.requirementRepository.findOne({
      where: { id: requirementId, protocolId },
    });
    if (!requirement) throw new NotFoundException('Requisito no encontrado');

    // TSK-015-N28-3: solo se actualizan requisitos de la versión vigente.
    const protocol = await this.protocolRepository.findById(protocolId);
    if (
      !protocol ||
      protocol.versionActualId == null ||
      requirement.versionId !== protocol.versionActualId
    ) {
      throw new ConflictException(MENSAJE_REQUISITO_OTRA_VERSION);
    }

    // TSK-015-N28-5 (RF-14.7 v1.7.5): la fila espejo de una v>1 no cambia de estado.
    if (esFilaEspejo(requirement, esVersionSubsanacion(protocol))) {
      throw new ConflictException(MENSAJE_FILA_ESPEJO);
    }

    requirement.status = status;
    return this.requirementRepository.save(requirement);
  }

  async validateDocument(
    documentId: number,
    userId: number,
    statusId: number,
    observations?: string,
    pageCount?: number,
  ) {
    const document =
      await this.receptionRepository.findDocumentById(documentId);
    if (!document)
      throw new NotFoundException(`Document ${documentId} not found`);

    if (document.requirementId) {
      const requisito = await this.requirementRepository.findOne({
        where: { id: document.requirementId },
      });
      const protocolo = await this.protocolRepository.findById(
        document.protocolId,
      );
      // TSK-015-DT02 (RF-14.7 v1.7.20): la versión anterior no se modifica al validar.
      if (
        requisito &&
        protocolo &&
        requisito.versionId !== protocolo.versionActualId
      ) {
        throw new ConflictException(MENSAJE_REQUISITO_OTRA_VERSION);
      }
      // TSK-015-N28-5 (RF-14.7 v1.7.5): un documento enlazado a una fila espejo no se valida en v>1.
      if (
        requisito &&
        protocolo &&
        esFilaEspejo(requisito, esVersionSubsanacion(protocolo))
      ) {
        throw new ConflictException(MENSAJE_FILA_ESPEJO);
      }
    }

    // 1. Registrar validación individual (Historial habilitado)
    const validation = await this.receptionRepository.saveValidation({
      documentId,
      statusId,
      observations,
      validatedByUserId: userId,
      validationDate: new Date(),
    });

    // 2. Marcar documento como procesado
    await this.receptionRepository.saveDocument({
      id: document.id,
      isValidatedBySecretary: true,
      pageCount: pageCount !== undefined ? pageCount : document.pageCount,
    });

    // 3. Sincronización Automática con el Checklist (Punto Clave Fase 3)
    if (document.requirementId) {
      let newStatus: RequirementStatus;

      // eslint-disable-next-line @typescript-eslint/no-unsafe-enum-comparison
      if (statusId === DocumentValidationStatus.APROBADO) {
        newStatus = RequirementStatus.APROBADO;
      } else {
        newStatus = RequirementStatus.RECHAZADO;
      }

      await this.requirementRepository.update(document.requirementId, {
        status: newStatus,
        observations: observations || '',
        pageCount: pageCount !== undefined ? pageCount : document.pageCount,
      });
    }

    // 4. Actualizar estado de la recepción si es necesario
    const receptionForVal = await this.receptionRepository.findByProtocolId(
      document.protocolId,
    );
    if (
      receptionForVal &&
      receptionForVal.statusId !== 15 && // EN_REVISION_SECRETARIA
      receptionForVal.statusId !== 10 // COMPLETO
    ) {
      receptionForVal.statusId = 15;
      await this.receptionRepository.save(receptionForVal);
    }

    return DocumentValidationMapper.toResponse(validation);
  }

  async getDocuments(protocolId: number) {
    return this.receptionRepository.findDocumentsByProtocolId(protocolId);
  }

  async findDocumentById(documentId: number) {
    return this.receptionRepository.findDocumentById(documentId);
  }

  async archivarPorVencimiento(protocolId: number) {
    const reception =
      await this.receptionRepository.findByProtocolId(protocolId);
    if (!reception) throw new NotFoundException('Recepción no encontrada');

    reception.statusId = 12; // ARCHIVADO POR VENCIMIENTO
    await this.receptionRepository.save(reception);

    return { message: 'Protocolo archivado por vencimiento de plazo.' };
  }

  async emitirConstancia(protocolId: number) {
    const protocol = await this.protocolRepository.findById(protocolId, {
      relations: ['principalInvestigator', 'studyType', 'checklist'],
    });
    if (!protocol) throw new NotFoundException('Protocolo no encontrado');

    const investigator = protocol.principalInvestigator;
    const ceishCode = protocol.ceishCode || 'PENDIENTE-ASIGNACION';
    const now = new Date();

    const latestVersion = await this.versionRepository.findOne({
      where: { protocolId },
      order: { versionNumber: 'DESC' },
    });
    const versionNum = latestVersion ? latestVersion.versionNumber : 1;

    const pdfBuffer = await this.pdfGenerator.generateReceptionCertificate({
      ceishCode: ceishCode,
      investigatorName: investigator?.fullName || 'Investigador',
      protocolTitle: protocol.title || 'Sin Título',
      date: now,
      studyType: protocol.studyType?.name || 'Observacional',
      version: versionNum,
      checklist: RequirementMapper.delaVersion(
        protocol.checklist,
        protocol.versionActualId,
      ).map((c) => ({
        requirementName: c.requirementName,
        status: c.status,
        pageCount: c.pageCount || 0,
      })),
    });

    await this.emailService.sendReceptionComplete(
      investigator?.institutionalEmail || '',
      investigator?.fullName || 'Investigador',
      protocol.title || 'Sin Título',
      ceishCode,
      pdfBuffer,
    );

    const reception =
      await this.receptionRepository.findByProtocolId(protocolId);
    if (reception) {
      reception.isCertificateIssued = true;
      reception.certificateDate = now;
      await this.receptionRepository.save(reception);
    }

    return { message: 'Constancia emitida y enviada exitosamente.' };
  }

  async updateReceptionStatus(protocolId: number, statusId: number) {
    const reception =
      await this.receptionRepository.findByProtocolId(protocolId);
    if (!reception) {
      throw new NotFoundException(
        `No se encontró la recepción para el protocolo ${protocolId}`,
      );
    }
    reception.statusId = statusId;
    return this.receptionRepository.save(reception);
  }
}
