import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Between, SelectQueryBuilder } from 'typeorm';
import {
  FindAllProtocolsOptions,
  IProtocolRepository,
} from '../../domain/ports/protocol.repository.port';
import { ProtocolStatus } from '../../domain/enums/protocol-status.enum';
import { SUBMITTABLE_RECEPTION_STATUS_IDS } from '../../domain/services/can-submit-protocol';
import { ProtocolOrmEntity } from '../database/protocol.entity.orm';
import { ListProtocolsQueryDto } from '../../application/dtos/list-protocols-query.dto';
import { BaseTypeOrmRepository } from '../../../../shared/db/base.repository';
import { getPaginationParams } from '../../../../shared/db/pagination.helper';
import { ReceptionStatus } from '../../domain/enums/reception-status.enum';

/**
 * TSK-015-N28-4 (RF-14.8, v1.7.4): condición de la guarda de envío, en SQL. Alias `p` = protocolo
 * (FROM public.protocolos p del UPDATE). Hay una solicitud pendiente si la versión vigente tiene una fila
 * con solicitud sin documento de esa versión.
 */
const SIN_SOLICITUD_PENDIENTE_DE_DOCUMENTO = `NOT EXISTS (
  SELECT 1 FROM public.protocolo_requisitos sr
   WHERE sr.protocolo_id = p.id
     AND sr.version_id = p.version_actual_id
     AND sr.eliminado_en IS NULL
     AND sr.solicitud_tipo IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM recepcion.documentos d
        WHERE d.requisito_id = sr.id AND d.version_id = sr.version_id
     )
)`;
import { protocolStageSql } from '../../domain/services/protocol-stage.sql';
import {
  escapeLikePattern,
  LIKE_ESCAPE_CHAR,
} from '../../../../shared/db/like-pattern';

/** Zona horaria del filtro `year` de GET /protocols (RF-EST.3). */
const PROTOCOL_LIST_TIME_ZONE = 'America/Guayaquil';

@Injectable()
export class ProtocolTypeOrmRepository
  extends BaseTypeOrmRepository<ProtocolOrmEntity>
  implements IProtocolRepository
{
  constructor(
    @InjectRepository(ProtocolOrmEntity)
    private readonly protocolsRepo: Repository<ProtocolOrmEntity>,
  ) {
    super(protocolsRepo);
  }

  async findById(
    id: number,
    options?: Record<string, unknown>,
  ): Promise<ProtocolOrmEntity | null> {
    return this.repo.findOne({
      where: { id },
      relations: [
        'checklist',
        'activeVersion',
        'activeVersion.reception',
        'versions',
      ],
      ...options,
    });
  }

  /**
   * RF-EST.2 (TSK-001.27): GET /protocols/:id. Las relaciones de `findById` más las del
   * encabezado (tipo de estudio, nivel de riesgo, investigador principal con id y nombre) y las
   * de la etapa, en una sola consulta. Solo lectura: no se guarda después.
   */
  async findByIdForReader(id: number): Promise<ProtocolOrmEntity | null> {
    const qb = this.repo
      .createQueryBuilder('p')
      .leftJoinAndSelect(
        'p.checklist',
        'checklist',
        'checklist.versionId = p.versionActualId',
      )
      .leftJoinAndSelect('p.versions', 'versions')
      .leftJoinAndSelect('p.studyType', 'studyType')
      .leftJoinAndSelect('p.riskLevel', 'riskLevel')
      .leftJoin('p.principalInvestigator', 'pi')
      .addSelect(['pi.id', 'pi.fullName']);
    return this.joinStageRelations(qb).where('p.id = :id', { id }).getOne();
  }

  /**
   * Relaciones que necesita `ProtocolMapper.toStage` (RF-EST.1, TSK-001.2): estado del protocolo,
   * versión activa con su recepción y estado, y los ids de las resoluciones de la versión activa.
   */
  private joinStageRelations(
    qb: SelectQueryBuilder<ProtocolOrmEntity>,
  ): SelectQueryBuilder<ProtocolOrmEntity> {
    return qb
      .leftJoinAndSelect('p.activeVersion', 'activeVersion')
      .leftJoinAndSelect('activeVersion.reception', 'reception')
      .leftJoinAndSelect('p.status', 'protocolStatus')
      .leftJoinAndSelect('reception.status', 'receptionStatus')
      .leftJoin('activeVersion.resolutions', 'activeResolutions')
      .addSelect('activeResolutions.id');
  }

  async findProtocolsForReception(
    status?: string,
  ): Promise<ProtocolOrmEntity[]> {
    const qb = this.repo
      .createQueryBuilder('p')
      .leftJoinAndSelect('p.studyType', 'studyType')
      .leftJoinAndSelect('p.principalInvestigator', 'pi')
      .leftJoinAndSelect('p.activeVersion', 'activeVersion')
      .leftJoinAndSelect('activeVersion.reception', 'reception')
      .leftJoinAndSelect('p.status', 'protocolStatus')
      .leftJoinAndSelect('reception.status', 'receptionStatus')
      .leftJoin('activeVersion.resolutions', 'activeResolutions')
      .addSelect('activeResolutions.id')
      .where('reception.statusId IS NOT NULL');

    if (status) {
      if (status === 'pendientes') {
        // RF-02.3 b (TSK-001.5): el borrador (9) no es pendiente de la Secretaría.
        qb.andWhere('reception.statusId = 15');
      } else if (status === 'incompletos') {
        qb.andWhere('reception.statusId = 11');
      } else if (status === 'validados') {
        qb.andWhere('reception.statusId = 10');
      } else if (status === 'archivados') {
        qb.andWhere('reception.statusId = 12');
      }
    } else {
      // RF-02.3 b (TSK-001.5): sin filtro tampoco se muestran los borradores.
      qb.andWhere('reception.statusId <> 9');
    }

    return qb.orderBy('reception.receptionDate', 'DESC').getMany();
  }

  async findAll(
    query: ListProtocolsQueryDto,
    options: FindAllProtocolsOptions = {},
  ): Promise<[ProtocolOrmEntity[], number]> {
    const { limit, skip } = getPaginationParams(query);
    const { studyType, receptionStatus, reviewType } = query;

    const qb = this.joinStageRelations(
      this.repo
        .createQueryBuilder('p')
        .leftJoinAndSelect('p.studyType', 'studyType')
        .leftJoinAndSelect('p.riskLevel', 'riskLevel')
        .leftJoinAndSelect('p.principalInvestigator', 'pi')
        .leftJoinAndSelect('p.investigators', 'investigators')
        .leftJoinAndSelect('p.institutions', 'institutions')
        .leftJoinAndSelect(
          'p.checklist',
          'checklist',
          'checklist.versionId = p.versionActualId',
        ),
    ).leftJoinAndSelect('p.versions', 'versions');

    if (options.excludeDrafts) {
      // RF-EST.3 punto 5 (TSK-001.5): sin borradores, también en el total; se conservan
      // los protocolos sin recepción.
      qb.andWhere('(reception.statusId IS NULL OR reception.statusId <> 9)');
    }

    if (studyType) qb.andWhere('studyType.code = :studyType', { studyType });
    if (query.statusId) {
      const statusParam = Number(query.statusId);
      if (statusParam === 3 || statusParam === 14) {
        qb.andWhere('p.statusId = 14'); // Mapear EVALUADO (antiguo 3 / nuevo 14)
      } else if (statusParam === 2 || statusParam === 13) {
        qb.andWhere('p.statusId = 13'); // Mapear EN EVALUACION (antiguo 2 / nuevo 13)
      } else if (statusParam === 4) {
        qb.andWhere('p.statusId IN (17, 18, 19)'); // Mapear RESUELTO (antiguo 4) a APROBADO (17), RECHAZADO (18), REQUIERE_SUBSANACION_VERSION (19)
      } else {
        qb.andWhere('p.statusId = :statusId', { statusId: statusParam });
      }
    }
    if (query.subsanar === 'true') {
      qb.andWhere(
        '(reception.statusId = 9 OR reception.statusId IS NULL OR reception.id IS NULL OR reception.statusId = 11)',
      );
    } else if (receptionStatus) {
      if (receptionStatus === ReceptionStatus.EVALUACION_SUBSANACIONES) {
        qb.andWhere(
          'reception.statusId = 9 AND activeVersion.versionNumber > 1',
        );
      } else if (receptionStatus === ReceptionStatus.PENDIENTE_SUBSANACION) {
        qb.andWhere(
          '(reception.statusId = 9 OR reception.statusId IS NULL OR reception.id IS NULL) AND (activeVersion.versionNumber = 1 OR activeVersion.id IS NULL)',
        );
      } else {
        let statusId = 9;
        if (receptionStatus === ReceptionStatus.COMPLETO) statusId = 10;
        else if (receptionStatus === ReceptionStatus.INCOMPLETO) statusId = 11;
        else if (receptionStatus === ReceptionStatus.EN_REVISION_SECRETARIA)
          statusId = 15;
        // Cast solo de tipo (TSK-001.7): 'ARCHIVADO' no está en ReceptionStatus; BORRADOR cae en 9.
        else if ((receptionStatus as string) === 'ARCHIVADO') statusId = 12;
        qb.andWhere('reception.statusId = :statusId', { statusId });
      }
    }
    if (reviewType) qb.andWhere('p.reviewType = :reviewType', { reviewType });

    if (query.investigatorId) {
      qb.andWhere(
        '(p.principalInvestigatorId = :invId OR investigators.userId = :invId)',
        { invId: query.investigatorId },
      );
    }

    // RF-EST.3 (TSK-001.4): búsqueda, año y etapa; se combinan con AND y se aplican antes de paginar.
    if (query.search) {
      qb.andWhere(
        `(p.ceishCode ILIKE :searchPattern ESCAPE '${LIKE_ESCAPE_CHAR}'
          OR p.title ILIKE :searchPattern ESCAPE '${LIKE_ESCAPE_CHAR}'
          OR EXISTS (
            SELECT 1 FROM "public"."protocolo_investigadores" "searchCoInv"
            WHERE "searchCoInv"."protocolo_id" = "p"."id"
              AND "searchCoInv"."eliminado_en" IS NULL
              AND "searchCoInv"."nombre_completo" ILIKE :searchPattern ESCAPE '${LIKE_ESCAPE_CHAR}'
          )
          OR EXISTS (
            SELECT 1 FROM "catalogos"."usuarios" "searchPi"
            WHERE "searchPi"."id" = "p"."investigador_principal_id"
              AND "searchPi"."eliminado_en" IS NULL
              AND "searchPi"."nombres_completos" ILIKE :searchPattern ESCAPE '${LIKE_ESCAPE_CHAR}'
          ))`,
        { searchPattern: `%${escapeLikePattern(query.search)}%` },
      );
    }
    if (query.year) {
      // Las dos columnas son timestamp sin zona en UTC (spec-001 v3.5.6, pendiente 10).
      qb.andWhere(
        `EXTRACT(YEAR FROM ((COALESCE("reception"."fecha_recepcion", "p"."creado_en") AT TIME ZONE 'UTC') AT TIME ZONE :yearTimeZone))::int = :year`,
        { year: query.year, yearTimeZone: PROTOCOL_LIST_TIME_ZONE },
      );
    }
    if (query.etapa) {
      qb.andWhere(
        `${protocolStageSql({
          protocolStatus: 'protocolStatus',
          receptionStatus: 'receptionStatus',
          activeVersion: 'activeVersion',
        })} = :etapa`,
        { etapa: query.etapa },
      );
    }

    qb.skip(skip).take(limit);
    qb.orderBy('p.updatedAt', 'DESC');

    return qb.getManyAndCount();
  }

  async submitActiveReception(protocolId: number): Promise<boolean> {
    // RF-02.3 c y e (TSK-001.5): el estado de origen va en el mismo UPDATE, así dos envíos
    // simultáneos no pasan los dos. TSK-001.6 agrega aquí
    // `fecha_recepcion = COALESCE(r.fecha_recepcion, NOW())` al SET.
    const [, affected]: [unknown, number] = await this.repo.manager.query(
      `UPDATE recepcion.recepciones r
          SET estado_id = $2
         FROM public.protocolos p
        WHERE p.id = $1
          AND r.version_id = p.version_actual_id
          AND r.estado_id = ANY($3::int[])
          AND ${SIN_SOLICITUD_PENDIENTE_DE_DOCUMENTO}`,
      [
        protocolId,
        ProtocolStatus.EN_REVISION_SECRETARIA,
        SUBMITTABLE_RECEPTION_STATUS_IDS,
      ],
    );
    return affected > 0;
  }

  /** TSK-015-N28-4 (RF-14.8, v1.7.4): requisitos solicitados de la versión vigente sin documento de esa versión. */
  async findSolicitudesSinDocumento(protocolId: number): Promise<string[]> {
    const filas: Array<{ nombre: string }> = await this.repo.manager.query(
      `SELECT r.nombre_requisito AS nombre
         FROM public.protocolo_requisitos r
         JOIN public.protocolos p
           ON p.id = r.protocolo_id AND r.version_id = p.version_actual_id
        WHERE p.id = $1
          AND r.eliminado_en IS NULL
          AND r.solicitud_tipo IS NOT NULL
          AND NOT EXISTS (
            SELECT 1 FROM recepcion.documentos d
             WHERE d.requisito_id = r.id AND d.version_id = r.version_id
          )
        ORDER BY r.id`,
      [protocolId],
    );
    return filas.map((f) => f.nombre);
  }

  async countByYear(year: number): Promise<number> {
    const startOfYear = new Date(year, 0, 1);
    const endOfYear = new Date(year, 11, 31, 23, 59, 59);
    return this.repo.count({
      where: {
        activeVersion: {
          reception: {
            receptionDate: Between(startOfYear, endOfYear),
          },
        },
      },
      relations: ['activeVersion', 'activeVersion.reception'],
    });
  }

  async hasEvaluatorAssignment(
    protocolId: number,
    userId: number,
    statusIds: readonly number[],
  ): Promise<boolean> {
    const rows: unknown[] = await this.repo.manager.query(
      `SELECT 1
         FROM evaluacion.asignaciones_evaluacion ae
         JOIN public.versiones_protocolo v ON v.id = ae.version_id
        WHERE v.protocolo_id = $1
          AND ae.evaluador_id = $2
          AND ae.estado_id = ANY($3::int[])
        LIMIT 1`,
      [protocolId, userId, statusIds],
    );
    return rows.length > 0;
  }
}
