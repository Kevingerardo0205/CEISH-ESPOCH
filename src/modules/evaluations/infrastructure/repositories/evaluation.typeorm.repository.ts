import {
  Injectable,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
import { QueryDeepPartialEntity } from 'typeorm/query-builder/QueryPartialEntity';
import {
  ActiveAssignmentWithResult,
  ActiveVersionRow,
  CreateAssignmentsForActiveVersionParams,
  CreateAssignmentsResult,
  EvaluatorCandidateRow,
  EvaluatorEnrichmentInfo,
  FollowUpAssignmentRow,
  IEvaluationRepository,
  InheritanceOmissionRow,
  ReassignmentHistoryRawRow,
  ReplenishmentContext,
  TransactionalAuditEntry,
} from '../../domain/ports/evaluation.repository.port';
import { EvaluationAssignmentOrmEntity } from '../database/evaluation-assignment.entity.orm';
import { EvaluatorProfileOrmEntity } from '../database/evaluator-profile.entity.orm';
import { EvaluatorProfileUserOrmEntity } from '../database/evaluator-profile-user.entity.orm';
import { ProtocolVersionOrmEntity } from '../database/protocol-version.entity.orm';
import { EvaluationOrmEntity } from '../database/evaluation.entity.orm';
import { EvaluationResponseDetailOrmEntity } from '../database/evaluation-response-detail.entity.orm';
import { AssignmentHistoryOrmEntity } from '../database/entities/assignment-history.orm-entity';
import { UserOrmEntity } from '../../../auth/infrastructure/database/user.entity.orm';
import { AuditLogOrmEntity } from '../../../audit/infrastructure/database/audit-log.entity.orm';
import { omitSecrets } from '../../../../shared/utils/omit-secrets';

import {
  AssignmentStatus,
  reassignmentRejection,
} from '../../domain/enums/assignment-status.enum';
import { ACTIVATED_VERSION_STATES } from '../../domain/services/replenishment-rules';
import { RoleCode } from '../../../auth/domain/enums/role.enum';
import { ConvocatoriaStatus } from '../database/entities/convocatoria.orm-entity';
import { ProtocolStatus } from '../../../protocols/domain/enums/protocol-status.enum';
import { toCalendarDateString } from '../../../../shared/services/deadline-calculator.service';

@Injectable()
export class EvaluationTypeOrmRepository implements IEvaluationRepository {
  constructor(
    @InjectRepository(EvaluationAssignmentOrmEntity)
    private readonly assignmentRepo: Repository<EvaluationAssignmentOrmEntity>,
    @InjectRepository(EvaluatorProfileOrmEntity)
    private readonly profileRepo: Repository<EvaluatorProfileOrmEntity>,
    @InjectRepository(ProtocolVersionOrmEntity)
    private readonly versionRepo: Repository<ProtocolVersionOrmEntity>,
    @InjectRepository(UserOrmEntity)
    private readonly userRepo: Repository<UserOrmEntity>,
    @InjectRepository(EvaluationOrmEntity)
    private readonly evaluationRepo: Repository<EvaluationOrmEntity>,
    @InjectRepository(EvaluationResponseDetailOrmEntity)
    private readonly detailRepo: Repository<EvaluationResponseDetailOrmEntity>,
    private readonly dataSource: DataSource,
  ) {}

  async findAssignmentById(
    id: number,
  ): Promise<EvaluationAssignmentOrmEntity | null> {
    return this.assignmentRepo.findOne({
      where: { id },
      relations: ['evaluator', 'profile', 'version', 'version.protocol'],
    });
  }

  async saveAssignment(
    entity: Partial<EvaluationAssignmentOrmEntity>,
    transaction?: unknown,
  ): Promise<EvaluationAssignmentOrmEntity> {
    return this.assignments(transaction).save(
      entity as EvaluationAssignmentOrmEntity,
    );
  }

  async findAssignmentsByVersionId(
    versionId: number,
    transaction?: unknown,
  ): Promise<EvaluationAssignmentOrmEntity[]> {
    return this.assignments(transaction).find({
      where: { versionId },
      relations: ['evaluator', 'profile'],
    });
  }

  async lockAssignment(
    id: number,
    transaction: unknown,
  ): Promise<EvaluationAssignmentOrmEntity | null> {
    return this.assignments(transaction).findOne({
      where: { id },
      lock: { mode: 'pessimistic_write' },
    });
  }

  /** Repositorio de asignaciones, ligado a la transacción si llega una. */
  private assignments(
    transaction: unknown,
  ): Repository<EvaluationAssignmentOrmEntity> {
    return transaction
      ? (transaction as EntityManager).getRepository(
          EvaluationAssignmentOrmEntity,
        )
      : this.assignmentRepo;
  }

  /** Repositorio de evaluaciones, ligado a la transacción si llega una. */
  private evaluations(transaction: unknown): Repository<EvaluationOrmEntity> {
    return transaction
      ? (transaction as EntityManager).getRepository(EvaluationOrmEntity)
      : this.evaluationRepo;
  }

  /** Repositorio de los ítems de la evaluación, ligado a la transacción si llega una. */
  private details(
    transaction: unknown,
  ): Repository<EvaluationResponseDetailOrmEntity> {
    return transaction
      ? (transaction as EntityManager).getRepository(
          EvaluationResponseDetailOrmEntity,
        )
      : this.detailRepo;
  }

  /** Conexión de las consultas SQL: la de la transacción si llega una; si no, la del pool. */
  private sql(transaction: unknown): Pick<EntityManager, 'query'> {
    return transaction ? (transaction as EntityManager) : this.dataSource;
  }

  /**
   * Asignaciones activas (5, 6, 7) de la versión con `resultadoId`: el dictamen del último registro de
   * `evaluacion.evaluaciones` de cada asignación, o null si no hay ninguno (TSK-015-N28-6h).
   * Dos consultas y no un join: con un join, una asignación con varios registros se duplicaría.
   */
  async findActiveAssignmentsByVersionId(
    versionId: number,
  ): Promise<ActiveAssignmentWithResult[]> {
    const assignments = await this.assignmentRepo.find({
      where: {
        versionId,
        statusId: In([
          AssignmentStatus.SUGGESTED,
          AssignmentStatus.ASSIGNED,
          AssignmentStatus.COMPLETED,
        ]),
      },
      relations: ['evaluator', 'profile', 'version', 'version.protocol'],
    });
    if (assignments.length === 0) return [];

    const evaluaciones = await this.evaluationRepo.find({
      where: { assignmentId: In(assignments.map((a) => a.id)) },
      order: { id: 'DESC' },
    });
    const resultadoPorAsignacion = new Map<number, number | null>();
    for (const evaluacion of evaluaciones) {
      if (!resultadoPorAsignacion.has(evaluacion.assignmentId)) {
        resultadoPorAsignacion.set(
          evaluacion.assignmentId,
          evaluacion.result ?? null,
        );
      }
    }
    return assignments.map((a) =>
      Object.assign(a, {
        resultadoId: resultadoPorAsignacion.get(a.id) ?? null,
      }),
    );
  }

  async filterVersionIdsInActiveConvocatoria(
    versionIds: number[],
  ): Promise<number[]> {
    if (versionIds.length === 0) return [];
    const rows: Array<{ version_id: number }> = await this.dataSource.query(
      `SELECT DISTINCT cp.version_id
       FROM evaluacion.convocatoria_protocolos cp
       JOIN evaluacion.convocatorias c ON c.id = cp.convocatoria_id
       WHERE cp.version_id = ANY($1::int[])
         AND c.estado IN ($2, $3)`,
      [versionIds, ConvocatoriaStatus.PROGRAMADA, ConvocatoriaStatus.EN_CURSO],
    );
    return rows.map((r) => Number(r.version_id));
  }

  async filterProtocolIdsInActiveConvocatoria(
    protocolIds: number[],
  ): Promise<number[]> {
    if (protocolIds.length === 0) return [];
    const rows: Array<{ protocolo_id: number }> = await this.dataSource.query(
      `SELECT DISTINCT cp.protocolo_id
       FROM evaluacion.convocatoria_protocolos cp
       JOIN evaluacion.convocatorias c ON c.id = cp.convocatoria_id
       WHERE cp.protocolo_id = ANY($1::int[])
         AND c.estado IN ($2, $3)`,
      [protocolIds, ConvocatoriaStatus.PROGRAMADA, ConvocatoriaStatus.EN_CURSO],
    );
    return rows.map((r) => Number(r.protocolo_id));
  }

  async findActiveConvocatoriaDeadline(
    versionId: number,
    transaction?: unknown,
  ): Promise<Date | null> {
    // Solo convocatorias vigentes: PROGRAMADA o EN_CURSO excluye CANCELADA y CONCLUIDA
    const rows: Array<{ fecha_entrega_evaluacion: Date | null }> =
      await this.sql(transaction).query(
        `SELECT c.fecha_entrega_evaluacion
         FROM evaluacion.convocatorias c
         JOIN evaluacion.convocatoria_protocolos cp ON cp.convocatoria_id = c.id
         WHERE cp.version_id = $1
           AND c.fecha_entrega_evaluacion IS NOT NULL
           AND c.estado IN ($2, $3)
         ORDER BY c.fecha_reunion DESC
         LIMIT 1`,
        [versionId, ConvocatoriaStatus.PROGRAMADA, ConvocatoriaStatus.EN_CURSO],
      );
    if (!rows.length || !rows[0].fecha_entrega_evaluacion) return null;
    return new Date(rows[0].fecha_entrega_evaluacion);
  }

  async saveAssignmentsTransaction(
    assignments: Partial<EvaluationAssignmentOrmEntity>[],
  ): Promise<EvaluationAssignmentOrmEntity[]> {
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      const entities = assignments.map((a) =>
        queryRunner.manager.create(EvaluationAssignmentOrmEntity, a),
      );
      const saved = await queryRunner.manager.save(
        EvaluationAssignmentOrmEntity,
        entities,
      );
      await queryRunner.commitTransaction();
      return saved;
    } catch (error) {
      await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      await queryRunner.release();
    }
  }

  async executeReassignmentTransaction(params: {
    outgoingAssignmentId: number;
    outgoingStatusId: number;
    newAssignment: Partial<EvaluationAssignmentOrmEntity>;
    auditHistory: Partial<AssignmentHistoryOrmEntity>;
  }): Promise<{
    outgoingAssignment: EvaluationAssignmentOrmEntity;
    newAssignment: EvaluationAssignmentOrmEntity;
    auditHistory: AssignmentHistoryOrmEntity;
  }> {
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      // 1. Obtener y actualizar asignación saliente
      const outgoing = await queryRunner.manager.findOne(
        EvaluationAssignmentOrmEntity,
        {
          where: { id: params.outgoingAssignmentId },
          lock: { mode: 'pessimistic_write' },
        },
      );

      if (!outgoing) {
        throw new NotFoundException(
          `Asignación previa con ID ${params.outgoingAssignmentId} no encontrada.`,
        );
      }

      // RF-14.19 (TSK-015-DT36): otra petición pudo enviarla o reasignarla antes del bloqueo.
      const rechazo = reassignmentRejection(outgoing.statusId);
      if (rechazo) throw new ConflictException(rechazo);

      outgoing.statusId = params.outgoingStatusId;
      const savedOutgoing = await queryRunner.manager.save(
        EvaluationAssignmentOrmEntity,
        outgoing,
      );

      // 2. Crear y guardar la nueva asignación
      const resolvedProfileId =
        outgoing.profileId ?? params.newAssignment.profileId;

      const newAssignmentEntity = queryRunner.manager.create(
        EvaluationAssignmentOrmEntity,
        {
          ...params.newAssignment,
          profileId: resolvedProfileId,
        },
      );
      const savedNewAssignment = await queryRunner.manager.save(
        EvaluationAssignmentOrmEntity,
        newAssignmentEntity,
      );

      // 3. Crear y guardar el historial de auditoría inmutable
      const auditEntity = queryRunner.manager.create(
        AssignmentHistoryOrmEntity,
        {
          ...params.auditHistory,
          profileId: resolvedProfileId,
          previousAssignmentId: savedOutgoing.id,
          newAssignmentId: savedNewAssignment.id,
        },
      );
      const savedAuditHistory = await queryRunner.manager.save(
        AssignmentHistoryOrmEntity,
        auditEntity,
      );

      await queryRunner.commitTransaction();

      return {
        outgoingAssignment: savedOutgoing,
        newAssignment: savedNewAssignment,
        auditHistory: savedAuditHistory,
      };
    } catch (error) {
      await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      await queryRunner.release();
    }
  }

  async findAssignmentsByEvaluatorId(
    evaluatorId: number,
  ): Promise<EvaluationAssignmentOrmEntity[]> {
    return this.assignmentRepo.find({
      where: { evaluatorId },
      relations: ['version', 'version.protocol', 'profile'],
    });
  }

  async findPendingSuggestions(): Promise<EvaluationAssignmentOrmEntity[]> {
    return this.assignmentRepo.find({
      where: { statusId: AssignmentStatus.SUGGESTED },
      relations: ['evaluator', 'profile', 'version', 'version.protocol'],
    });
  }

  async deleteAssignment(id: number): Promise<void> {
    await this.assignmentRepo.delete(id);
  }

  async findEvaluatorsWithWorkload(
    profileId?: number,
  ): Promise<Record<string, unknown>[]> {
    const firstDayOfMonth = new Date();
    firstDayOfMonth.setDate(1);
    firstDayOfMonth.setHours(0, 0, 0, 0);

    const qb = this.userRepo
      .createQueryBuilder('u')
      .innerJoin('u.roles', 'r', 'r.codigo = :roleCode', {
        roleCode: RoleCode.EVALUADOR,
      })
      .leftJoin(
        EvaluatorProfileUserOrmEntity,
        'ep',
        'ep.userId = u.id AND ep.isActive = true',
      )
      .leftJoin(EvaluatorProfileOrmEntity, 'p', 'ep.profileId = p.id')
      .leftJoin(
        EvaluationAssignmentOrmEntity,
        'a_active',
        'a_active.evaluatorId = u.id AND a_active.actualSubmissionDate IS NULL AND a_active.statusId = :assignedStatus',
        { assignedStatus: AssignmentStatus.ASSIGNED },
      )
      .leftJoin(
        EvaluationAssignmentOrmEntity,
        'a_done',
        'a_done.evaluatorId = u.id AND a_done.actualSubmissionDate >= :monthStart',
        { monthStart: firstDayOfMonth },
      )
      .select([
        'u.id',
        'u.fullName',
        'u.institutionalEmail',
        'p.id',
        'p.name',
        'a_active.id',
        'a_done.id',
      ]);

    if (profileId) {
      qb.andWhere('p.id = :profileId', { profileId });
    }

    interface RawEvaluatorRow {
      u_id: number;
      u_nombres_completos: string;
      u_email_institucional: string;
      p_id?: number;
      p_nombre?: string;
      a_active_id?: number;
      a_done_id?: number;
    }
    const rawData = await qb.getRawMany<RawEvaluatorRow>();

    interface EvaluatorData {
      profiles: Map<number, string>;
      activeAssignments: Set<number>;
      completedThisMonth: Set<number>;
      [key: string]: unknown;
    }
    const evaluatorsMap = new Map<number, EvaluatorData>();
    rawData.forEach((row) => {
      let evaluator = evaluatorsMap.get(row.u_id);
      if (!evaluator) {
        evaluator = {
          id: row.u_id,
          fullName: row.u_nombres_completos,
          email: row.u_email_institucional,
          profiles: new Map<number, string>(),
          activeAssignments: new Set<number>(),
          completedThisMonth: new Set<number>(),
        };
        evaluatorsMap.set(row.u_id, evaluator);
      }
      if (row.p_id && row.p_nombre)
        evaluator.profiles.set(row.p_id, row.p_nombre);
      if (row.a_active_id) evaluator.activeAssignments.add(row.a_active_id);
      if (row.a_done_id) evaluator.completedThisMonth.add(row.a_done_id);
    });

    return Array.from(evaluatorsMap.values()).map((e) => ({
      id: e.id,
      fullName: e.fullName,
      email: e.email,
      profiles: Array.from(e.profiles.entries()).map(([id, name]) => ({
        id,
        name,
      })),
      currentLoad: e.activeAssignments.size,
      completedThisMonth: e.completedThisMonth.size,
    }));
  }

  async hasActiveProfile(
    userId: number | string,
    profileId: number,
  ): Promise<boolean> {
    const numUserId =
      typeof userId === 'number' ? userId : parseInt(`${userId}`, 10) || 0;
    const record = await this.dataSource
      .getRepository(EvaluatorProfileUserOrmEntity)
      .findOne({
        where: { userId: numUserId, profileId, isActive: true },
      });
    return !!record;
  }

  async findProfiles(): Promise<EvaluatorProfileOrmEntity[]> {
    return this.profileRepo.find({ where: { isActive: true } });
  }

  async findProfileById(id: number): Promise<EvaluatorProfileOrmEntity | null> {
    return this.profileRepo.findOne({ where: { id } });
  }

  async saveProfile(
    entity: Partial<EvaluatorProfileOrmEntity>,
  ): Promise<EvaluatorProfileOrmEntity> {
    return this.profileRepo.save(entity as EvaluatorProfileOrmEntity);
  }

  async updateProfile(
    id: number,
    entity: Partial<EvaluatorProfileOrmEntity>,
  ): Promise<void> {
    await this.profileRepo.update(
      id,
      entity as QueryDeepPartialEntity<EvaluatorProfileOrmEntity>,
    );
  }

  async deleteProfile(id: number): Promise<void> {
    await this.profileRepo.update(id, { isActive: false }); // Soft delete
  }

  async saveVersion(
    entity: Partial<ProtocolVersionOrmEntity>,
    transaction?: unknown,
  ): Promise<ProtocolVersionOrmEntity> {
    const repo = transaction
      ? (transaction as EntityManager).getRepository(ProtocolVersionOrmEntity)
      : this.versionRepo;
    return repo.save(entity as ProtocolVersionOrmEntity);
  }

  async findVersionById(id: number): Promise<ProtocolVersionOrmEntity | null> {
    return this.versionRepo.findOne({ where: { id } });
  }

  async findVersionByProtocolId(
    protocolId: number,
    versionNumber: number = 1,
  ): Promise<ProtocolVersionOrmEntity | null> {
    return this.versionRepo.findOne({
      where: { protocolId, versionNumber },
    });
  }

  async saveEvaluation(
    entity: Partial<EvaluationOrmEntity>,
    transaction?: unknown,
  ): Promise<EvaluationOrmEntity> {
    return this.evaluations(transaction).save(entity as EvaluationOrmEntity);
  }

  async findEvaluationById(id: number): Promise<EvaluationOrmEntity | null> {
    return this.evaluationRepo.findOne({ where: { id } });
  }

  async findEvaluationByAssignmentId(
    assignmentId: number,
    transaction?: unknown,
  ): Promise<EvaluationOrmEntity | null> {
    return this.evaluations(transaction).findOne({
      where: { assignmentId },
      relations: ['assignment'],
    });
  }

  async saveEvaluationCriteria(
    evaluationId: number,
    criteriaId: number,
    valor: boolean,
    transaction?: unknown,
  ): Promise<void> {
    await this.sql(transaction).query(
      `INSERT INTO evaluacion.evaluacion_criterio (evaluacion_id, criterio_id, valor)
       VALUES ($1, $2, $3)
       ON CONFLICT (evaluacion_id, criterio_id) DO UPDATE SET valor = $3`,
      [evaluationId, criteriaId, valor],
    );
  }

  async saveEvaluationResponseDetails(
    details: EvaluationResponseDetailOrmEntity[],
    transaction?: unknown,
  ): Promise<EvaluationResponseDetailOrmEntity[]> {
    return this.details(transaction).save(details);
  }

  async findEvaluationDetailsByEvaluationId(
    evaluationId: number,
  ): Promise<EvaluationResponseDetailOrmEntity[]> {
    return this.detailRepo.find({
      where: { evaluacionId: evaluationId },
      order: { id: 'ASC' },
    });
  }

  async deleteEvaluationResponseDetails(
    evaluationId: number,
    transaction?: unknown,
  ): Promise<void> {
    await this.details(transaction).delete({ evaluacionId: evaluationId });
  }

  async findReassignmentHistoryByProtocolId(
    protocolId: number,
  ): Promise<ReassignmentHistoryRawRow[]> {
    const rows: ReassignmentHistoryRawRow[] = await this.dataSource.query(
      `SELECT
         h.id                       AS id,
         h.asignacion_anterior_id   AS "assignmentId",
         h.evaluador_anterior_id    AS "previousEvaluatorId",
         u_prev.nombres_completos   AS "previousEvaluatorName",
         h.evaluador_nuevo_id       AS "newEvaluatorId",
         u_new.nombres_completos    AS "newEvaluatorName",
         p.nombre                   AS "profileName",
         h.motivo                   AS "reassignmentReason",
         h.justificacion            AS "reasonDescription",
         h.ejecutado_por            AS "executedByUserId",
         u_exec.nombres_completos   AS "executedByUserName",
         h.creado_en                AS "executedAt"
       FROM evaluacion.asignacion_historial h
       JOIN evaluacion.asignaciones_evaluacion ae
         ON h.asignacion_anterior_id = ae.id
       JOIN public.versiones_protocolo vp
         ON ae.version_id = vp.id
       JOIN catalogos.usuarios u_prev
         ON h.evaluador_anterior_id = u_prev.id
       JOIN catalogos.usuarios u_new
         ON h.evaluador_nuevo_id = u_new.id
       JOIN catalogos.usuarios u_exec
         ON h.ejecutado_por = u_exec.id
       LEFT JOIN catalogos.perfiles_evaluador p
         ON h.perfil_id = p.id
       WHERE vp.protocolo_id = $1
       ORDER BY h.creado_en DESC, h.id DESC`,
      [protocolId],
    );
    return rows;
  }

  // TSK-015-N28-6j (parámetro version): números de versión existentes, ascendente.
  async findVersionNumbersByProtocolId(protocolId: number): Promise<number[]> {
    const versions = await this.versionRepo.find({
      where: { protocolId },
      select: ['versionNumber'],
      order: { versionNumber: 'ASC' },
    });
    // versionNumber viene siempre de la base (select); la entidad lo declara opcional.
    return versions.map((v) => v.versionNumber as number);
  }

  async protocolExists(protocolId: number): Promise<boolean> {
    const rows: Array<{ exists: boolean }> = await this.dataSource.query(
      `SELECT EXISTS(SELECT 1 FROM public.protocolos WHERE id = $1) AS exists`,
      [protocolId],
    );
    return rows[0]?.exists === true;
  }

  // TSK-015-N28-6j: lee la versión activa (protocolos.version_actual_id); si el
  // protocolo no tiene versión activa, usa la versión 1 como antes.
  async findProtocolWithActiveVersion(
    protocolId: number,
  ): Promise<ActiveVersionRow | null> {
    const rows = await this.dataSource.query<
      Array<{
        ceish_code: string | null;
        version_id: number | null;
        version_number: number | null;
      }>
    >(
      `SELECT p.codigo_ceish          AS ceish_code,
              vp.id                   AS version_id,
              vp.numero_version       AS version_number
         FROM public.protocolos p
         LEFT JOIN public.versiones_protocolo vp
               ON vp.id = COALESCE(
                    p.version_actual_id,
                    (SELECT v1.id
                       FROM public.versiones_protocolo v1
                      WHERE v1.protocolo_id = p.id AND v1.numero_version = 1)
                  )
        WHERE p.id = $1`,
      [protocolId],
    );
    if (!rows.length) return null;
    return {
      ceishCode: rows[0].ceish_code ?? null,
      versionId: rows[0].version_id ?? null,
      versionNumber: rows[0].version_number ?? null,
    };
  }

  async findEnrichmentInfo(
    evaluatorId: number,
    protocolId: number,
  ): Promise<EvaluatorEnrichmentInfo | null> {
    const rows = await this.dataSource.query<
      Array<{
        evaluator_full_name: string;
        evaluator_email: string;
        ceish_code: string | null;
        protocol_title: string | null;
      }>
    >(
      `SELECT u.nombres_completos AS evaluator_full_name,
              u.email_institucional AS evaluator_email,
              p.codigo_ceish       AS ceish_code,
              p.titulo             AS protocol_title
         FROM catalogos.usuarios u CROSS JOIN public.protocolos p
        WHERE u.id = $1 AND p.id = $2`,
      [evaluatorId, protocolId],
    );
    if (!rows.length) return null;
    return {
      evaluatorEmail: rows[0].evaluator_email,
      evaluatorFullName: rows[0].evaluator_full_name,
      ceishCode: rows[0].ceish_code ?? null,
      protocolTitle: rows[0].protocol_title ?? null,
    };
  }

  /**
   * TSK-002-N52 (RF-12.1 d): estado de cada usuario para asignarlo como evaluador:
   * activo, con rol EVALUADOR vigente y sus perfiles activos del catálogo.
   */
  async findEvaluatorCandidates(
    userIds: number[],
    transaction?: unknown,
  ): Promise<EvaluatorCandidateRow[]> {
    if (userIds.length === 0) return [];
    const rows = await this.sql(transaction).query<
      Array<{
        user_id: number;
        is_active: boolean;
        has_evaluator_role: boolean;
        profile_id: number | null;
        profile_name: string | null;
      }>
    >(
      `SELECT u.id AS user_id,
              (u.activo = true AND u.eliminado_en IS NULL) AS is_active,
              EXISTS (
                SELECT 1
                  FROM catalogos.usuarios_roles ur
                  JOIN catalogos.roles r ON r.id = ur.rol_id
                 WHERE ur.usuario_id = u.id
                   AND r.codigo = $2
                   AND r.activo = true
                   AND r.eliminado_en IS NULL
                   AND (ur.fecha_fin IS NULL OR ur.fecha_fin > NOW())
              ) AS has_evaluator_role,
              pe.id     AS profile_id,
              pe.nombre AS profile_name
         FROM catalogos.usuarios u
         LEFT JOIN catalogos.evaluadores_perfil ep
                ON ep.usuario_id = u.id AND ep.activo = true
         LEFT JOIN catalogos.perfiles_evaluador pe
                ON pe.id = ep.perfil_id AND pe.activo = true
        WHERE u.id = ANY($1::int[])
        ORDER BY u.id, pe.id`,
      [userIds, RoleCode.EVALUADOR],
    );

    const byUser = new Map<number, EvaluatorCandidateRow>();
    for (const row of rows) {
      const userId = Number(row.user_id);
      let candidate = byUser.get(userId);
      if (!candidate) {
        candidate = {
          userId,
          isActive: row.is_active === true,
          hasEvaluatorRole: row.has_evaluator_role === true,
          profiles: [],
        };
        byUser.set(userId, candidate);
      }
      if (row.profile_id !== null && row.profile_name !== null) {
        candidate.profiles.push({
          profileId: Number(row.profile_id),
          profileName: row.profile_name,
        });
      }
    }
    return Array.from(byUser.values());
  }

  /**
   * TSK-002-N52 (RF-12.1 d/e, RF-12.7 c.1): en una sola transacción bloquea la fila del
   * protocolo (FOR UPDATE), comprueba la recepción COMPLETO de la versión activa, los
   * tiempos aceptados y que no haya asignaciones activas; guarda las asignaciones sobre
   * la versión activa con asignado_por y fecha_limite_revision, y el tipo de revisión en
   * el protocolo. El estado del protocolo no cambia.
   */
  async createAssignmentsForActiveVersion(
    params: CreateAssignmentsForActiveVersionParams,
  ): Promise<CreateAssignmentsResult> {
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();
    const fail = async (
      reason: Extract<CreateAssignmentsResult, { ok: false }>['reason'],
    ): Promise<CreateAssignmentsResult> => {
      await queryRunner.rollbackTransaction();
      return { ok: false, reason };
    };
    try {
      const locked = (await queryRunner.query(
        `SELECT p.id, p.version_actual_id, p.sometimiento_tiempos_aceptado, NOW() AS now
           FROM public.protocolos p
          WHERE p.id = $1 AND p.eliminado_en IS NULL
          FOR UPDATE`,
        [params.protocolId],
      )) as Array<{
        id: number;
        version_actual_id: number | null;
        sometimiento_tiempos_aceptado: boolean | null;
        now: Date;
      }>;
      if (locked.length === 0) return await fail('PROTOCOL_NOT_FOUND');
      const protocol = locked[0];
      if (protocol.version_actual_id === null) {
        return await fail('NO_ACTIVE_VERSION');
      }
      const versionId = Number(protocol.version_actual_id);
      if (
        params.expectedVersionId !== undefined &&
        Number(params.expectedVersionId) !== versionId
      ) {
        return await fail('VERSION_MISMATCH');
      }

      // TSK-015-N28-6c-3 (spec-003 RF-14.15, P9): en una versión mayor que 1 los evaluadores no se
      // asignan por esta ruta, se reponen; va antes de leer la recepción y las asignaciones.
      const versionRows = (await queryRunner.query(
        `SELECT v.numero_version FROM public.versiones_protocolo v WHERE v.id = $1`,
        [versionId],
      )) as Array<{ numero_version: number | string | null }>;
      if (Number(versionRows[0]?.numero_version ?? 1) > 1) {
        return await fail('REPLENISHMENT_REQUIRED');
      }

      const reception = (await queryRunner.query(
        `SELECT 1 FROM recepcion.recepciones r
          WHERE r.version_id = $1 AND r.estado_id = $2
          LIMIT 1`,
        [versionId, ProtocolStatus.COMPLETO],
      )) as unknown[];
      if (reception.length === 0) return await fail('RECEPTION_NOT_COMPLETE');

      if (protocol.sometimiento_tiempos_aceptado !== true) {
        return await fail('TERMS_NOT_ACCEPTED');
      }

      const active = (await queryRunner.query(
        `SELECT 1 FROM evaluacion.asignaciones_evaluacion a
          WHERE a.version_id = $1 AND a.estado_id = ANY($2::int[])
          LIMIT 1`,
        [versionId, [AssignmentStatus.SUGGESTED, AssignmentStatus.ASSIGNED]],
      )) as unknown[];
      if (active.length > 0) return await fail('ALREADY_ASSIGNED');

      // NOW() es fijo dentro de la transacción: coincide con el DEFAULT now() de fecha_asignacion.
      const assignedAt = new Date(protocol.now);
      const reviewDeadline = params.computeReviewDeadline(assignedAt);

      // N41: si la versión ya está en una convocatoria vigente, hereda su fecha de entrega.
      const conv = (await queryRunner.query(
        `SELECT c.fecha_entrega_evaluacion
           FROM evaluacion.convocatorias c
           JOIN evaluacion.convocatoria_protocolos cp ON cp.convocatoria_id = c.id
          WHERE cp.version_id = $1
            AND c.fecha_entrega_evaluacion IS NOT NULL
            AND c.estado IN ($2, $3)
          ORDER BY c.fecha_reunion DESC
          LIMIT 1`,
        [versionId, ConvocatoriaStatus.PROGRAMADA, ConvocatoriaStatus.EN_CURSO],
      )) as Array<{ fecha_entrega_evaluacion: Date }>;
      const convocatoriaDeadline = conv.length
        ? new Date(conv[0].fecha_entrega_evaluacion)
        : null;

      const entities = params.evaluators.map((e) =>
        queryRunner.manager.create(EvaluationAssignmentOrmEntity, {
          versionId,
          evaluatorId: e.evaluatorId,
          profileId: e.profileId,
          statusId: AssignmentStatus.ASSIGNED,
          isAssignedForAnnex10: e.isAssignedForAnnex10,
          assignedByUserId: params.assignedByUserId,
          reviewDeadline,
          deadline: convocatoriaDeadline
            ? toCalendarDateString(convocatoriaDeadline)
            : null,
          deadlineTimestamp: convocatoriaDeadline,
        }),
      );
      const saved = await queryRunner.manager.save(
        EvaluationAssignmentOrmEntity,
        entities,
      );

      await queryRunner.query(
        `UPDATE public.protocolos SET tipo_revision = $2 WHERE id = $1`,
        [params.protocolId, params.reviewType],
      );

      await queryRunner.commitTransaction();
      return {
        ok: true,
        versionId,
        assignedAt,
        reviewDeadline,
        convocatoriaDeadline,
        assignments: saved,
      };
    } catch (error) {
      if (queryRunner.isTransactionActive) {
        await queryRunner.rollbackTransaction();
      }
      throw error;
    } finally {
      await queryRunner.release();
    }
  }

  async runInTransaction<T>(
    work: (transaction: unknown) => Promise<T>,
  ): Promise<T> {
    return this.dataSource.transaction((manager) => work(manager));
  }

  /**
   * TSK-015-N28-6c-2 (RF-14.15): con transacción bloquea primero el protocolo y después la
   * recepción de la versión vigente, sin filtrar por su estado.
   */
  async findReplenishmentContext(
    protocolId: number,
    transaction?: unknown,
  ): Promise<ReplenishmentContext | null> {
    const db = this.sql(transaction);
    const lock = transaction ? ' FOR UPDATE' : '';
    const protocols = await db.query<
      Array<{
        codigo_ceish: string | null;
        investigador_principal_id: number | null;
        version_actual_id: number | null;
      }>
    >(
      `SELECT p.codigo_ceish, p.investigador_principal_id, p.version_actual_id
         FROM public.protocolos p
        WHERE p.id = $1 AND p.eliminado_en IS NULL${lock}`,
      [protocolId],
    );
    if (protocols.length === 0) return null;
    const protocol = protocols[0];
    const context: ReplenishmentContext = {
      protocolCode: protocol.codigo_ceish ?? null,
      principalInvestigatorId:
        protocol.investigador_principal_id === null
          ? null
          : Number(protocol.investigador_principal_id),
      versionId: null,
      versionNumber: null,
      receptionStatusId: null,
    };
    if (protocol.version_actual_id === null) return context;
    context.versionId = Number(protocol.version_actual_id);

    const versions = await db.query<Array<{ numero_version: number | null }>>(
      `SELECT v.numero_version FROM public.versiones_protocolo v WHERE v.id = $1`,
      [context.versionId],
    );
    context.versionNumber = Number(versions[0]?.numero_version ?? 1);
    const receptions = await db.query<Array<{ estado_id: number | null }>>(
      `SELECT r.estado_id FROM recepcion.recepciones r WHERE r.version_id = $1${lock}`,
      [context.versionId],
    );
    const receptionStatusId = receptions[0]?.estado_id ?? null;
    context.receptionStatusId =
      receptionStatusId === null ? null : Number(receptionStatusId);
    return context;
  }

  async countOriginEvaluators(
    protocolId: number,
    transaction?: unknown,
  ): Promise<number> {
    const rows = await this.sql(transaction).query<Array<{ total: number }>>(
      `SELECT count(DISTINCT a.evaluador_id)::int AS total
         FROM evaluacion.asignaciones_evaluacion a
         JOIN public.versiones_protocolo v ON v.id = a.version_id
        WHERE v.protocolo_id = $1 AND v.numero_version = 1
          AND a.estado_id = ANY($2::int[])`,
      [protocolId, [AssignmentStatus.ASSIGNED, AssignmentStatus.COMPLETED]],
    );
    return Number(rows[0]?.total ?? 0);
  }

  async isVersionScheduled(
    versionId: number,
    transaction?: unknown,
  ): Promise<boolean> {
    const rows = await this.sql(transaction).query<unknown[]>(
      `SELECT 1
         FROM evaluacion.convocatoria_protocolos cp
         JOIN evaluacion.convocatorias c ON c.id = cp.convocatoria_id
        WHERE cp.version_id = $1 AND cp.eliminado_en IS NULL AND c.estado <> $2
        LIMIT 1`,
      [versionId, ConvocatoriaStatus.CANCELADA],
    );
    return rows.length > 0;
  }

  async findWaitingProtocolIds(): Promise<number[]> {
    // Mismos criterios que `isVersionScheduled` y que la «versión activada» de replenishment-rules.
    const rows = await this.dataSource.query<Array<{ id: string | number }>>(
      `SELECT p.id
         FROM public.protocolos p
         JOIN public.versiones_protocolo vp ON vp.id = p.version_actual_id
        WHERE p.eliminado_en IS NULL
          AND vp.numero_version > 1
          AND NOT EXISTS (
            SELECT 1 FROM evaluacion.asignaciones_evaluacion a
             WHERE a.version_id = vp.id AND a.estado_id = ANY($1::int[]))
          AND NOT EXISTS (
            SELECT 1
              FROM evaluacion.convocatoria_protocolos cp
              JOIN evaluacion.convocatorias c ON c.id = cp.convocatoria_id
             WHERE cp.version_id = vp.id AND cp.eliminado_en IS NULL AND c.estado <> $2)
        ORDER BY p.id`,
      [
        ACTIVATED_VERSION_STATES.map((state) => +state),
        ConvocatoriaStatus.CANCELADA,
      ],
    );
    return rows.map((row) => Number(row.id));
  }

  async hasAssignmentInProtocol(
    protocolId: number,
    evaluatorId: number,
    statusId: number,
    transaction?: unknown,
  ): Promise<boolean> {
    const rows = await this.sql(transaction).query<unknown[]>(
      `SELECT 1
         FROM evaluacion.asignaciones_evaluacion a
         JOIN public.versiones_protocolo v ON v.id = a.version_id
        WHERE v.protocolo_id = $1 AND a.evaluador_id = $2 AND a.estado_id = $3
        LIMIT 1`,
      [protocolId, evaluatorId, statusId],
    );
    return rows.length > 0;
  }

  async findInheritanceOmissions(
    versionId: number,
  ): Promise<InheritanceOmissionRow[]> {
    const rows = await this.dataSource.query<
      Array<{
        evaluator_id: number;
        evaluator_name: string | null;
        profile_name: string | null;
        reason: string;
        stage: string | null;
      }>
    >(
      `SELECT h.evaluador_id      AS evaluator_id,
              u.nombres_completos AS evaluator_name,
              pe.nombre           AS profile_name,
              h.motivo_omision    AS reason,
              h.momento           AS stage
         FROM evaluacion.herencia_evaluadores h
         LEFT JOIN catalogos.usuarios u ON u.id = h.evaluador_id
         LEFT JOIN catalogos.perfiles_evaluador pe ON pe.id = h.perfil_id
        WHERE h.version_id = $1 AND h.motivo_omision IS NOT NULL
        ORDER BY h.id`,
      [versionId],
    );
    return rows.map((row) => ({
      evaluatorId: Number(row.evaluator_id),
      evaluatorName: row.evaluator_name ?? null,
      profileName: row.profile_name ?? null,
      reason: row.reason,
      stage: row.stage ?? null,
    }));
  }

  async saveAuditEntry(
    entry: TransactionalAuditEntry,
    transaction: unknown,
  ): Promise<void> {
    const audit = (transaction as EntityManager).getRepository(
      AuditLogOrmEntity,
    );
    await audit.save(
      audit.create({
        userId: entry.userId,
        action: entry.action,
        recordId: entry.recordId,
        ipAddress: entry.ipAddress,
        // RF-AUD.1 a: la auditoría nunca guarda contraseñas, tokens ni secretos.
        newData: omitSecrets(entry.newData),
      }),
    );
  }

  /**
   * TSK-016-SG08c: bandeja de informes de seguimiento del evaluador (estado ASIGNADO).
   * TSK-016-SG08d: también las COMPLETADAS, después de las ASIGNADAS, con los datos de la revisión.
   */
  async findFollowUpAssignmentsByEvaluatorId(
    evaluatorId: number,
  ): Promise<FollowUpAssignmentRow[]> {
    const rows = await this.dataSource.query<
      Array<{
        id: number;
        informe_entregado_id: number;
        convocatoria_id: string;
        numero_convocatoria: string;
        codigo_ceish: string | null;
        titulo: string | null;
        tipo_hito: string;
        numero_secuencia: number;
        fecha_limite: string;
        estado_id: number;
        recomendacion: string | null;
        fecha_entrega_revision: Date | null;
        ruta_informe_pdf: string | null;
        ruta_archivo: string;
      }>
    >(
      `SELECT ai.id,
              ai.informe_entregado_id,
              ai.convocatoria_id,
              c.numero_convocatoria,
              p.codigo_ceish,
              p.titulo,
              ae.tipo_hito,
              ae.numero_secuencia,
              to_char(ai.fecha_limite, 'YYYY-MM-DD') AS fecha_limite,
              ai.estado_id,
              ai.recomendacion,
              ai.fecha_entrega_revision,
              ai.ruta_informe_pdf,
              ie.ruta_archivo
         FROM evaluacion.asignaciones_informe ai
         JOIN evaluacion.convocatorias c ON c.id = ai.convocatoria_id
         JOIN seguimiento.informes_entregados ie ON ie.id = ai.informe_entregado_id
         JOIN seguimiento.agenda_entregables ae ON ae.id = ie.agenda_entregable_id
         JOIN public.protocolos p ON p.id = ie.protocolo_id
        WHERE ai.evaluador_id = $1
          AND ai.estado_id IN ($2, $3)
        ORDER BY ai.estado_id = $3, ai.fecha_limite, ai.id`,
      [evaluatorId, AssignmentStatus.ASSIGNED, AssignmentStatus.COMPLETED],
    );
    return rows.map((r) => ({
      id: Number(r.id),
      informeEntregadoId: Number(r.informe_entregado_id),
      convocatoriaId: r.convocatoria_id,
      numeroConvocatoria: r.numero_convocatoria,
      codigoCeish: r.codigo_ceish,
      titulo: r.titulo,
      tipoHito: r.tipo_hito,
      numeroSecuencia: Number(r.numero_secuencia),
      fechaLimite: r.fecha_limite,
      entregado: Number(r.estado_id) === +AssignmentStatus.COMPLETED,
      recomendacion: r.recomendacion,
      fechaEntregaRevision: r.fecha_entrega_revision,
      rutaInformePdf: r.ruta_informe_pdf,
      rutaInformeInvestigador: r.ruta_archivo,
    }));
  }
}
