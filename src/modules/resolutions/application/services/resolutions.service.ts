/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */
import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
  Inject,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import { ResolutionOrmEntity } from '../../infrastructure/database/resolution.entity.orm';
import { IProtocolRepository } from '../../../protocols/domain/ports/protocol.repository.port';
import { IEvaluationRepository } from '../../../evaluations/domain/ports/evaluation.repository.port';
import { IEmailServicePort } from '../../../notifications/domain/ports/email.service.port';
import { IStorageService } from '../../../../shared/storage/domain/ports/storage.service.port';
import { protocoloDeRuta } from '../../../../shared/storage/domain/storage-key';
import { AssignmentStatus } from '../../../evaluations/domain/enums/assignment-status.enum';
import { ReceptionOrmEntity } from '../../../reception/infrastructure/database/reception.entity.orm';
import { ProtocolRequirementOrmEntity } from '../../../protocols/infrastructure/database/protocol-requirement.entity.orm';
import { ProtocolDeadlineService } from '../../../protocols/application/services/protocol-deadline.service';
import { ProtocolOrmEntity } from '../../../protocols/infrastructure/database/protocol.entity.orm';
import { DocumentTemplateOrmEntity } from '../../../documents/infrastructure/database/document-template.entity.orm';
import { Permission } from '../../../../shared/enums/permission.enum';
import {
  VersionSiguienteResultado,
  VersionSubsanacionService,
} from './version-subsanacion.service';
import {
  ResultadoResolucionService,
  TipoResolucion,
} from './resultado-resolucion.service';

/** Usuario autenticado tal como lo deja `JwtStrategy.validate` (permisos del token). */
export interface ResolutionReader {
  id: number;
  permissions?: string[];
}

/**
 * TSK-015-N17: regla de lectura de la resolución. Puro, sin acceso a datos.
 * Devuelve true si el lector es el investigador principal o tiene RESOLUCION_HISTORIAL.
 */
export function canReadResolution(
  principalInvestigatorId: number | null | undefined,
  reader: ResolutionReader,
): boolean {
  if (
    principalInvestigatorId != null &&
    typeof reader.id === 'number' &&
    principalInvestigatorId === reader.id
  ) {
    return true;
  }
  return (reader.permissions ?? []).includes(Permission.RESOLUCION_HISTORIAL);
}

@Injectable()
export class ResolutionsService {
  private readonly logger = new Logger(ResolutionsService.name);

  constructor(
    @InjectRepository(ResolutionOrmEntity)
    private readonly resolutionRepo: Repository<ResolutionOrmEntity>,
    private readonly protocolRepository: IProtocolRepository,
    private readonly evaluationRepository: IEvaluationRepository,
    private readonly emailService: IEmailServicePort,
    @Inject(IStorageService)
    private readonly storageService: IStorageService,
    @InjectRepository(ReceptionOrmEntity)
    private readonly receptionRepo: Repository<ReceptionOrmEntity>,
    @InjectRepository(ProtocolRequirementOrmEntity)
    private readonly requirementRepo: Repository<ProtocolRequirementOrmEntity>,
    private readonly deadlineService: ProtocolDeadlineService,
    private readonly dataSource: DataSource,
    private readonly versionSubsanacion: VersionSubsanacionService,
    private readonly resultadoResolucion: ResultadoResolucionService,
  ) {}

  /**
   * Determina automáticamente el tipo de resolución global según las evaluaciones individuales de los evaluadores.
   * - Si hay al menos un RECHAZADO (3) -> RECHAZADO (3).
   * - Si no hay rechazos, pero hay al menos un APROBADO_CON_OBSERVACIONES (2) -> APROBADO_CON_OBSERVACIONES (2).
   * - Si todos son APROBADO (1) -> APROBADO (1).
   */
  private determineResolutionType(evaluations: any[]): number {
    const results = evaluations.map((e) => e.result);

    if (results.includes(3)) {
      return 3;
    }
    if (results.includes(2)) {
      return 2;
    }
    return 1;
  }

  async createResolution(dto: any, userId: number, pdfBuffer?: Buffer) {
    const protocol = await this.protocolRepository.findById(dto.protocolId, {
      relations: ['principalInvestigator', 'studyType'],
    });
    if (!protocol)
      throw new NotFoundException(`Protocol ${dto.protocolId} not found`);

    const version = await this.evaluationRepository.findVersionByProtocolId(
      dto.protocolId,
      protocol.currentVersion,
    );
    if (!version)
      throw new BadRequestException(
        'El protocolo no tiene una versión activa para resolución.',
      );

    // Cargar asignaciones e informes de los evaluadores
    const assignments =
      await this.evaluationRepository.findAssignmentsByVersionId(version.id);
    const completedAssignments = assignments.filter(
      (a) => a.statusId === +AssignmentStatus.COMPLETED,
    );

    if (completedAssignments.length === 0) {
      throw new BadRequestException(
        'No existen evaluaciones completadas para calcular el dictamen de resolución.',
      );
    }

    const evaluations: unknown[] = [];
    const additionalAttachments: Array<{ filename: string; content: Buffer }> =
      [];

    for (const assignment of completedAssignments) {
      const evaluation =
        await this.evaluationRepository.findEvaluationByAssignmentId(
          assignment.id,
        );
      if (evaluation) {
        evaluations.push(evaluation);

        const fileKey = evaluation.reportPath || evaluation.rutaPdf;
        // TSK-015-DT09 (RF-17.6 v1.7.21): un informe cuya ruta nombra otro protocolo no se
        // adjunta. Las rutas legacy sin `/` y las `http…` dan null y siguen como antes.
        const protocoloDelInforme = protocoloDeRuta(fileKey);
        if (
          protocoloDelInforme !== null &&
          protocoloDelInforme !== protocol.id
        ) {
          this.logger.warn(
            `Informe de la evaluación ${evaluation.id} no adjuntado: su ruta nombra el protocolo ${protocoloDelInforme} y la resolución es del protocolo ${protocol.id}.`,
          );
        } else if (fileKey) {
          try {
            const url = await this.storageService.getDownloadUrl(fileKey);
            const response = await fetch(url);
            if (response.ok) {
              const arrayBuffer = await response.arrayBuffer();
              const buffer = Buffer.from(arrayBuffer);

              const profileName = assignment.profile?.name || 'Evaluador';
              const extension = fileKey.endsWith('.docx') ? 'docx' : 'pdf';
              const filename =
                `Informe_${profileName}_Evaluador.${extension}`.replace(
                  /\s+/g,
                  '_',
                );

              additionalAttachments.push({
                filename,
                content: buffer,
              });
            }
          } catch (e) {
            console.error(`Error downloading evaluator file ${fileKey}:`, e);
          }
        }
      }
    }

    if (evaluations.length === 0) {
      throw new BadRequestException(
        'No se pudieron cargar los informes detallados de las evaluaciones para calcular la resolución.',
      );
    }

    // Calcular automáticamente el tipo de resolución mediante el motor de decisión
    const resolutionTypeId = this.determineResolutionType(evaluations);

    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    let saved: unknown;
    // TSK-015-N28-6a / 6c-3b: herencia de la v2.0; se avisa (omitidos y piso) tras el commit.
    let creada: VersionSiguienteResultado | null = null;

    try {
      const protocolOrm = await queryRunner.manager.findOne(ProtocolOrmEntity, {
        where: { id: dto.protocolId },
      });
      if (!protocolOrm)
        throw new NotFoundException(`Protocol ${dto.protocolId} not found`);

      if (
        dto.versionLock !== undefined &&
        protocolOrm.versionLock !== dto.versionLock
      ) {
        throw new ConflictException(
          'El expediente de este protocolo ha sido modificado por otro usuario de forma concurrente.',
        );
      }

      const resolution = queryRunner.manager.create(ResolutionOrmEntity, {
        protocolId: dto.protocolId,
        versionId: version.id,
        resolutionTypeId: resolutionTypeId, // Tipo calculado automáticamente
        validityYears: dto.validityYears || 1,
        followUpPeriodDays: dto.followUpPeriodDays,
        observations: dto.observations,
        letterFilePath:
          dto.pdfLetterPath || dto.letterFilePath || dto.archivoCartaPdf,
        createdByUserId: userId,
      } as any);

      saved = await queryRunner.manager.save(ResolutionOrmEntity, resolution);

      // Estado del protocolo y de la versión (TSK-015-N13: servicios compartidos con el flujo de cartas).
      await this.resultadoResolucion.aplicar(queryRunner.manager, {
        protocolOrm,
        versionId: version.id,
        tipo: resolutionTypeId as TipoResolucion,
      });
      if (resolutionTypeId === 2) {
        creada = await this.versionSubsanacion.crearSiguiente(
          queryRunner.manager,
          {
            protocolId: dto.protocolId,
            protocolOrm,
            versionNumber: version.versionNumber,
            userId,
          },
        );
      }

      await queryRunner.commitTransaction();
    } catch (err: any) {
      await queryRunner.rollbackTransaction();
      if (
        err.code === '23505' ||
        err.name === 'OptimisticLockVersionMismatchError'
      ) {
        throw new ConflictException(
          'La versión de este protocolo ya ha sido creada o modificada por otra transacción concurrente.',
        );
      }
      throw err;
    } finally {
      await queryRunner.release();
    }

    const protocoloAviso = {
      protocolId: protocol.id,
      protocolCode: protocol.ceishCode,
    };
    await this.versionSubsanacion.notifyOmitted(
      protocoloAviso,
      creada?.omitted ?? [],
    );
    if (creada) {
      await this.versionSubsanacion.notifyFloor(
        protocoloAviso,
        creada.versionNumber,
        creada.inheritedCount,
      );
    }

    // Resolver el pdfBuffer si se subió a través del path de almacenamiento
    let resolutionPdfBuffer = pdfBuffer;
    const consolidatedPath =
      dto.pdfLetterPath || dto.letterFilePath || dto.archivoCartaPdf;
    if (!resolutionPdfBuffer && consolidatedPath) {
      try {
        const url = await this.storageService.getDownloadUrl(consolidatedPath);
        const response = await fetch(url);
        if (response.ok) {
          const arrayBuffer = await response.arrayBuffer();
          resolutionPdfBuffer = Buffer.from(arrayBuffer);
        }
      } catch (e: any) {
        console.error(`Error downloading consolidated resolution file:`, e);
      }
    }

    // Notificar Automáticamente (Sprint 5)
    if (resolutionPdfBuffer && protocol.principalInvestigator) {
      const resolutionLabel =
        resolutionTypeId === 1
          ? 'Protocolo Aprobado'
          : resolutionTypeId === 3
            ? 'Protocolo Rechazado'
            : 'Aprobado con Observaciones / Subsanación';

      await this.emailService
        .sendResolutionEmail(
          protocol.principalInvestigator.institutionalEmail,
          protocol.principalInvestigator.fullName,
          protocol.title || 'Sin Título',
          protocol.ceishCode || 'S/C',
          resolutionLabel,
          resolutionPdfBuffer,
          additionalAttachments,
        )
        .catch((e) => console.error('Error enviando email de resolución:', e));
    }

    return saved;
  }

  /**
   * TSK-015-N17 (RF-17.6, mismo patrón que RF-02.10): lectura de la resolución de un protocolo.
   * La leen el investigador principal y quien tiene RESOLUCION_HISTORIAL (permiso del token,
   * como RF-02.10). Los demás reciben 404 «Protocolo no encontrado.», igual que un protocolo
   * inexistente. No se devuelven datos de evaluadores.
   */
  async findByProtocolIdForReader(
    protocolId: number,
    reader: ResolutionReader,
  ): Promise<ResolutionOrmEntity[]> {
    if (!Number.isInteger(protocolId) || protocolId <= 0) {
      throw new BadRequestException('ID de protocolo inválido');
    }
    const protocol = await this.protocolRepository.findById(protocolId);
    if (!protocol) throw new NotFoundException('Protocolo no encontrado.');

    if (!canReadResolution(protocol.principalInvestigatorId, reader)) {
      throw new NotFoundException('Protocolo no encontrado.');
    }

    return this.resolutionRepo.find({
      where: { protocolId },
      relations: ['protocol', 'version'],
    });
  }

  async getObservationsResponseTemplateUrl(): Promise<string> {
    const template = await this.dataSource
      .getRepository(DocumentTemplateOrmEntity)
      .findOne({
        where: { code: 'RESPUESTA_OBSERVACIONES', isActive: true },
      });
    const path =
      template?.filePath || 'templates/formato_respuesta_observaciones.docx';
    return this.storageService.getDownloadUrl(path);
  }
}
