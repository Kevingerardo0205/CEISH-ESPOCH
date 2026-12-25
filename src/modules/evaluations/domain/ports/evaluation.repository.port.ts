import { EvaluationAssignmentOrmEntity } from '../../infrastructure/database/evaluation-assignment.entity.orm';
import { EvaluatorProfileOrmEntity } from '../../infrastructure/database/evaluator-profile.entity.orm';
import { ProtocolVersionOrmEntity } from '../../infrastructure/database/protocol-version.entity.orm';
import { EvaluationOrmEntity } from '../../infrastructure/database/evaluation.entity.orm';
import { EvaluationResponseDetailOrmEntity } from '../../infrastructure/database/evaluation-response-detail.entity.orm';
import { AssignmentHistoryOrmEntity } from '../../infrastructure/database/entities/assignment-history.orm-entity';
import { ReviewType } from '../../../protocols/domain/enums/review-type.enum';

/**
 * Asignación activa con el dictamen de su último registro en `evaluacion.evaluaciones`
 * (resultadoId 1/2/3, o null si no hay dictamen). TSK-015-N28-6h.
 */
export type ActiveAssignmentWithResult = EvaluationAssignmentOrmEntity & {
  resultadoId: number | null;
};

export interface ReassignmentHistoryRawRow {
  id: number;
  assignmentId: number;
  previousEvaluatorId: number;
  previousEvaluatorName: string;
  newEvaluatorId: number;
  newEvaluatorName: string;
  profileName: string | null;
  reassignmentReason: string;
  reasonDescription: string | null;
  executedByUserId: number;
  executedByUserName: string | null;
  executedAt: Date;
}

export abstract class IEvaluationRepository {
  // Assignments
  abstract findAssignmentById(
    id: number,
  ): Promise<EvaluationAssignmentOrmEntity | null>;
  /** `transaction` es el contexto opaco de {@link IEvaluationRepository.runInTransaction}. */
  abstract saveAssignment(
    entity: Partial<EvaluationAssignmentOrmEntity>,
    transaction?: unknown,
  ): Promise<EvaluationAssignmentOrmEntity>;
  abstract findAssignmentsByVersionId(
    versionId: number,
    transaction?: unknown,
  ): Promise<EvaluationAssignmentOrmEntity[]>;
  abstract findActiveAssignmentsByVersionId(
    versionId: number,
  ): Promise<ActiveAssignmentWithResult[]>;
  abstract findAssignmentsByEvaluatorId(
    evaluatorId: number,
  ): Promise<EvaluationAssignmentOrmEntity[]>;
  abstract findPendingSuggestions(): Promise<EvaluationAssignmentOrmEntity[]>;
  abstract deleteAssignment(id: number): Promise<void>;

  // Transactional Assignments & Reassignments [RF-12.1, RF-12.3]
  abstract saveAssignmentsTransaction(
    assignments: Partial<EvaluationAssignmentOrmEntity>[],
  ): Promise<EvaluationAssignmentOrmEntity[]>;
  abstract executeReassignmentTransaction(params: {
    outgoingAssignmentId: number;
    outgoingStatusId: number;
    newAssignment: Partial<EvaluationAssignmentOrmEntity>;
    auditHistory: Partial<AssignmentHistoryOrmEntity>;
  }): Promise<{
    outgoingAssignment: EvaluationAssignmentOrmEntity;
    newAssignment: EvaluationAssignmentOrmEntity;
    auditHistory: AssignmentHistoryOrmEntity;
  }>;

  // Evaluators & Profiles
  abstract hasActiveProfile(
    userId: number | string,
    profileId: number,
  ): Promise<boolean>;
  abstract findEvaluatorsWithWorkload(
    profileId?: number,
  ): Promise<Record<string, unknown>[]>;
  abstract findProfiles(): Promise<EvaluatorProfileOrmEntity[]>;
  abstract findProfileById(
    id: number,
  ): Promise<EvaluatorProfileOrmEntity | null>;
  abstract saveProfile(
    entity: Partial<EvaluatorProfileOrmEntity>,
  ): Promise<EvaluatorProfileOrmEntity>;
  abstract updateProfile(
    id: number,
    entity: Partial<EvaluatorProfileOrmEntity>,
  ): Promise<void>;
  abstract deleteProfile(id: number): Promise<void>;

  // Versions
  abstract saveVersion(
    entity: Partial<ProtocolVersionOrmEntity>,
    transaction?: unknown,
  ): Promise<ProtocolVersionOrmEntity>;
  abstract findVersionById(
    id: number,
  ): Promise<ProtocolVersionOrmEntity | null>;
  abstract findVersionByProtocolId(
    protocolId: number,
    versionNumber?: number,
  ): Promise<ProtocolVersionOrmEntity | null>;

  /**
   * Bloquea la asignación (FOR UPDATE) hasta el fin de la transacción y la devuelve con su estado
   * actual, sin relaciones (spec-003 RF-14.19).
   */
  abstract lockAssignment(
    id: number,
    transaction: unknown,
  ): Promise<EvaluationAssignmentOrmEntity | null>;

  // Detailed Evaluations. Con `transaction`, dentro de esa transacción.
  abstract saveEvaluation(
    entity: Partial<EvaluationOrmEntity>,
    transaction?: unknown,
  ): Promise<EvaluationOrmEntity>;
  abstract findEvaluationById(id: number): Promise<EvaluationOrmEntity | null>;
  abstract findEvaluationByAssignmentId(
    assignmentId: number,
    transaction?: unknown,
  ): Promise<EvaluationOrmEntity | null>;
  abstract saveEvaluationCriteria(
    evaluationId: number,
    criteriaId: number,
    valor: boolean,
    transaction?: unknown,
  ): Promise<void>;
  abstract saveEvaluationResponseDetails(
    details: EvaluationResponseDetailOrmEntity[],
    transaction?: unknown,
  ): Promise<EvaluationResponseDetailOrmEntity[]>;
  abstract findEvaluationDetailsByEvaluationId(
    evaluationId: number,
  ): Promise<EvaluationResponseDetailOrmEntity[]>;
  abstract deleteEvaluationResponseDetails(
    evaluationId: number,
    transaction?: unknown,
  ): Promise<void>;

  // Reassignment history [RF-12.3]
  abstract findReassignmentHistoryByProtocolId(
    protocolId: number,
  ): Promise<ReassignmentHistoryRawRow[]>;
  abstract protocolExists(protocolId: number): Promise<boolean>;

  // Convocatoria deadline [TSK-002-N41]
  abstract findActiveConvocatoriaDeadline(
    versionId: number,
    transaction?: unknown,
  ): Promise<Date | null>;

  // Convocatoria filter [TSK-002-N42] — reusable by N43 for single-id guard
  abstract filterVersionIdsInActiveConvocatoria(
    versionIds: number[],
  ): Promise<number[]>;

  // Legacy convocatoria filter [TSK-002-N42] — peerRiskRepository lacks version_id; filters by protocolo_id
  abstract filterProtocolIdsInActiveConvocatoria(
    protocolIds: number[],
  ): Promise<number[]>;

  // Active assignments [RF-12.4, TSK-015-N28-6j]
  // La lectura usa la versión activa del protocolo (o la v1 si no hay).
  // Deuda: la escritura (assign-evaluators.use-case.ts:127-143,
  // evaluations.service.ts:856-858, EvaluatorAssignmentAdapterService) sigue fijada
  // a numero_version=1. Si se habilitan evaluaciones de versiones posteriores,
  // escritor y lector deben cambiarse juntos.
  abstract findProtocolWithActiveVersion(
    protocolId: number,
  ): Promise<ActiveVersionRow | null>;
  // TSK-015-N28-6j (parámetro version): números de versión del protocolo, ascendente.
  abstract findVersionNumbersByProtocolId(
    protocolId: number,
  ): Promise<number[]>;

  abstract findEnrichmentInfo(
    evaluatorId: number,
    protocolId: number,
  ): Promise<EvaluatorEnrichmentInfo | null>;

  // Asignación por la PRESIDENTE [RF-12.1 d/e, RF-12.7 c.1, TSK-002-N52]
  abstract findEvaluatorCandidates(
    userIds: number[],
    transaction?: unknown,
  ): Promise<EvaluatorCandidateRow[]>;
  abstract createAssignmentsForActiveVersion(
    params: CreateAssignmentsForActiveVersionParams,
  ): Promise<CreateAssignmentsResult>;

  // Reposición y activación con el grupo completo [spec-003 RF-14.12, RF-14.15, TSK-015-N28-6c-2]
  /** Ejecuta `work` en una transacción; el contexto es opaco para quien llama. */
  abstract runInTransaction<T>(
    work: (transaction: unknown) => Promise<T>,
  ): Promise<T>;
  /**
   * Protocolo, versión vigente y recepción de esa versión; null si el protocolo no existe. Con
   * `transaction` bloquea (FOR UPDATE) el protocolo y la recepción, sin filtrar su estado.
   */
  abstract findReplenishmentContext(
    protocolId: number,
    transaction?: unknown,
  ): Promise<ReplenishmentContext | null>;
  /** Meta: evaluadores distintos de la versión 1 con asignación en 6 o 7. */
  abstract countOriginEvaluators(
    protocolId: number,
    transaction?: unknown,
  ): Promise<number>;
  /** Agendada: en una convocatoria no cancelada, con la fila del orden del día sin eliminar. */
  abstract isVersionScheduled(
    versionId: number,
    transaction?: unknown,
  ): Promise<boolean>;
  /**
   * Protocolos cuya versión vigente es mayor que 1, no está activada (sin filas en 6, 7, 26 ni 27)
   * ni agendada: las versiones en espera (TSK-015-N28-6c-3).
   */
  abstract findWaitingProtocolIds(): Promise<number[]>;
  /** ¿La persona tiene en alguna versión del protocolo una asignación en `statusId`? */
  abstract hasAssignmentInProtocol(
    protocolId: number,
    evaluatorId: number,
    statusId: number,
    transaction?: unknown,
  ): Promise<boolean>;
  /** Omitidos registrados en la herencia de la versión. */
  abstract findInheritanceOmissions(
    versionId: number,
  ): Promise<InheritanceOmissionRow[]>;
  /** Fila de auditoría que se confirma o revierte con la transacción. */
  abstract saveAuditEntry(
    entry: TransactionalAuditEntry,
    transaction: unknown,
  ): Promise<void>;

  /**
   * TSK-016-SG08c: asignaciones del evaluador como revisor de informes de seguimiento
   * (`evaluacion.asignaciones_informe`) en estado ASIGNADO, por fecha límite.
   * TSK-016-SG08d: después, las COMPLETADAS con los datos de la revisión (Anexo 19).
   */
  abstract findFollowUpAssignmentsByEvaluatorId(
    evaluatorId: number,
  ): Promise<FollowUpAssignmentRow[]>;
}

/** TSK-016-SG08c: fila de la bandeja de informes de seguimiento del evaluador. */
export interface FollowUpAssignmentRow {
  id: number;
  informeEntregadoId: number;
  convocatoriaId: string;
  numeroConvocatoria: string;
  codigoCeish: string | null;
  titulo: string | null;
  tipoHito: string;
  numeroSecuencia: number;
  /** Día calendario `YYYY-MM-DD` (columna `date`). */
  fechaLimite: string;
  /** TSK-016-SG08d: true solo si la asignación está COMPLETADA (revisión entregada). */
  entregado: boolean;
  recomendacion: string | null;
  fechaEntregaRevision: Date | null;
  /** Clave de storage del PDF de la revisión (regla REVISION_INFORME). */
  rutaInformePdf: string | null;
  /**
   * TSK-016-SG08f: clave de storage del PDF del informe del investigador
   * (regla INFORME_SEGUIMIENTO, `informes_entregados.ruta_archivo`, NOT NULL).
   */
  rutaInformeInvestigador: string;
}

export interface ReplenishmentContext {
  protocolCode: string | null;
  principalInvestigatorId: number | null;
  versionId: number | null;
  versionNumber: number | null;
  receptionStatusId: number | null;
}

export interface InheritanceOmissionRow {
  evaluatorId: number;
  evaluatorName: string | null;
  profileName: string | null;
  reason: string;
  stage: string | null;
}

export interface TransactionalAuditEntry {
  userId: number;
  action: string;
  recordId: number;
  ipAddress?: string;
  newData: Record<string, unknown>;
}

/** Datos de un usuario para comprobar que puede evaluar (RF-12.1 d). */
export interface EvaluatorCandidateRow {
  userId: number;
  isActive: boolean;
  hasEvaluatorRole: boolean;
  /** Perfiles activos de la persona en catalogos.evaluadores_perfil. */
  profiles: Array<{ profileId: number; profileName: string }>;
}

/** Motivos por los que no se puede asignar (el caso de uso los traduce a 400/404/409). */
export type AssignmentPreconditionFailure =
  | 'PROTOCOL_NOT_FOUND'
  | 'NO_ACTIVE_VERSION'
  | 'VERSION_MISMATCH'
  | 'REPLENISHMENT_REQUIRED'
  | 'RECEPTION_NOT_COMPLETE'
  | 'TERMS_NOT_ACCEPTED'
  | 'ALREADY_ASSIGNED';

export interface CreateAssignmentsForActiveVersionParams {
  protocolId: number;
  /** Si llega, debe ser la versión activa del protocolo. */
  expectedVersionId?: number;
  reviewType: ReviewType.EXPEDITA | ReviewType.PLENO;
  assignedByUserId: number;
  evaluators: Array<{
    evaluatorId: number;
    profileId: number;
    isAssignedForAnnex10: boolean;
  }>;
  /** Calcula la fecha límite del plazo de evaluación desde NOW() de la base. */
  computeReviewDeadline: (assignedAt: Date) => Date;
}

export type CreateAssignmentsResult =
  | {
      ok: true;
      versionId: number;
      assignedAt: Date;
      reviewDeadline: Date;
      /** Fecha de entrega de la convocatoria vigente si ya está agendado (RF-12.7 b). */
      convocatoriaDeadline: Date | null;
      assignments: EvaluationAssignmentOrmEntity[];
    }
  | { ok: false; reason: AssignmentPreconditionFailure };

export interface ActiveVersionRow {
  ceishCode: string | null;
  versionId: number | null;
  versionNumber: number | null;
}

export interface EvaluatorEnrichmentInfo {
  evaluatorEmail: string;
  evaluatorFullName: string;
  ceishCode: string | null;
  /** Título del protocolo para el oficio (RF-12.6, TSK-002-N52). */
  protocolTitle?: string | null;
}
