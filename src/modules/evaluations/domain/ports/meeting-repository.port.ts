import {
  MeetingEntity,
  MeetingDetailEntity,
  MeetingSummaryEntity,
  PendingProtocolEntity,
  PendingFollowUpReportEntity,
  PendingRenewalRequestEntity,
  MeetingPlaceFullModel,
  NextMeetingEntity,
} from '../entities/meeting.entity';
import type { AssignmentStatus } from '../enums/assignment-status.enum';
import { TipoHitoSeguimiento } from '../../../follow-up/domain/agenda-entregable.enums';

/**
 * Versión enviada a una convocatoria cuyo plazo de evaluación aún no vence (RF-12.7 c.2, TSK-002-N57).
 * `reviewDeadline` = MAX(fecha_limite_revision) de sus asignaciones en estados 5, 6, 7, 26 y 27;
 * `hasActiveAssignments` = tiene al menos una asignación en 5, 6 o 7.
 */
export interface ReviewDeadlinePendingVersion {
  protocolVersionId: number;
  protocolCode: string;
  hasActiveAssignments: boolean;
  reviewDeadline: Date | null;
}

/**
 * Grupo de evaluadores vigente de una versión mayor que 1 del orden del día (TSK-015-N28-6c-3,
 * spec-003 RF-14.15): `profileNames` trae una entrada por asignación en estado 6 o 7, con `null`
 * cuando la fila no tiene perfil.
 */
export interface VersionEvaluatorGroup {
  protocolVersionId: number;
  protocolCode: string;
  versionNumber: number;
  profileNames: Array<string | null>;
}

/** Datos crudos por versión para calcular el plazo normativo de respuesta (TSK-009-N06). */
export interface NormativeDeadlineInput {
  protocolVersionId: number;
  protocolCode: string;
  reviewType: string | undefined;
  receptionDate: Date | undefined;
}

/** Datos de evaluador ASSIGNED enriquecidos para emitir notificación al agendar (TSK-002-N41). */
export interface AssignedEvaluatorInfo {
  assignmentId: number;
  evaluatorId: number;
  protocolId: number;
  evaluatorEmail: string | null;
  evaluatorFullName: string | null;
  protocolCode: string | null;
  evaluatorProfile: string;
  isAssignedForAnnex10: boolean;
}

/**
 * Versión con al menos una asignación activa (SUGERIDO, ASIGNADO o COMPLETADO) y sin convocatoria
 * "agendada" (cualquier estado salvo CANCELADA). Usada por UnscheduledProtocolsAlertService
 * (TSK-002-N03; antigüedad desde el vencimiento del plazo de evaluación, RF-12.7 d, TSK-002-N58).
 */
export interface UnscheduledVersionInfo {
  versionId: number;
  protocolCode: string;
  /** Fecha límite del plazo de evaluación de la versión (RF-12.7 c.2, mismo criterio que N57). */
  reviewDeadline: Date | null;
  /** Plazo de evaluación vencido según `NOW()` de la base (mismo predicado que N57). */
  reviewDeadlineExpired: boolean;
  reviewType: string | undefined;
  receptionDate: Date | undefined;
  /**
   * TSK-015-N28-6c-3: motivo «falta completar evaluadores (n de m)» de una versión en espera.
   * Lo agrega el servicio de la alerta; el repositorio no lo llena.
   */
  waitingGroupReason?: string;
}

/**
 * TSK-016-SG08b: datos de un informe de seguimiento resueltos en la capa de aplicación para
 * pasar a saveMeetingWithAtomicNumber y grabar la fila INFORME_SEGUIMIENTO.
 */
export interface FollowUpReportInfo {
  id: number;
  protocoloId: number;
  tipoHito: TipoHitoSeguimiento;
  /**
   * TSK-016-SG08c: revisores elegibles del informe; el repositorio inserta una fila de
   * `evaluacion.asignaciones_informe` por cada uno, en la misma transacción.
   */
  reviewers?: FollowUpReviewer[];
}

/** TSK-016-SG08c: revisor de un informe de seguimiento (evaluador y su perfil de origen). */
export interface FollowUpReviewer {
  evaluatorId: number;
  profileId: number | null;
}

/**
 * TSK-016-SG08c: evaluador de la versión de la carta vigente APROBADO_DEFINITIVO del protocolo
 * del informe, con asignación en 6 o 7; una fila por (informe, evaluador).
 */
export interface FollowUpReviewerSource extends FollowUpReviewer {
  informeEntregadoId: number;
}

/**
 * TSK-016-SG08b: resultado de la pre-validación por informe.
 * isEligible=true → el informe se puede agendar; reason → causa si no es elegible.
 */
export interface FollowUpReportSchedulingInfo extends FollowUpReportInfo {
  isEligible: boolean;
  reason?: 'NOT_FOUND' | 'NO_PRESENTADO' | 'YA_AGENDADO';
}

export interface CreateMeetingParams {
  sessionType: string;
  meetingDate: Date;
  evalSubmissionDeadline?: Date;
  locationId?: string;
  protocolVersionIds?: number[];
  followUpReportIds?: number[];
  /** TSK-016-SG08b: datos resueltos de los informes a agendar, pasados por el use case. */
  followUpReportInfos?: FollowUpReportInfo[];
  /**
   * TSK-016-SG14b (v1.7.57, decisión 134): solicitudes de renovación a agendar (SOLICITADA o
   * APLAZADA). El repositorio las valida y las pasa a EN_PLENO en la misma transacción.
   */
  renewalRequestIds?: number[];
  /** Snapshot del parámetro entrega_evaluacion_dias_habiles_tras_reunion usado al crear (TSK-009-N04). */
  entregaDiasHabiles?: number;
  /** Snapshot de ENTREGA_EVALUACION_HORA_CORTE usado al crear (TSK-009-N04). */
  entregaHoraCorte?: string;
}

export interface FindMeetingsOptions {
  page?: number;
  limit?: number;
  status?: string;
}

export interface FindPlacesOptions {
  includeInactive?: boolean;
}

export interface IMeetingRepositoryPort {
  saveMeetingWithAtomicNumber(
    params: CreateMeetingParams,
    meetingNumber: string,
    evalSubmissionDeadline: Date,
  ): Promise<MeetingEntity>;

  /**
   * De las versiones dadas, devuelve las que NO son candidatas para una convocatoria porque su
   * plazo de evaluación no venció o no tienen asignaciones activas (RF-12.7 c.2, TSK-002-N57).
   * Mismo predicado que `findPendingProtocols`. Las versiones inexistentes no se devuelven.
   */
  findVersionsWithReviewDeadlinePending(
    protocolVersionIds: number[],
  ): Promise<ReviewDeadlinePendingVersion[]>;

  /**
   * De las versiones dadas, devuelve las mayores que 1 con sus asignaciones en estado 6 y 7
   * (TSK-015-N28-6c-3): la v1 no se devuelve. Una versión sin esas asignaciones se devuelve con
   * `profileNames` vacío. Las versiones inexistentes no se devuelven.
   */
  findEvaluatorGroupsForVersions(
    protocolVersionIds: number[],
  ): Promise<VersionEvaluatorGroup[]>;

  /** Devuelve datos crudos para calcular plazos normativos en application (TSK-009-N06). */
  findNormativeDeadlineInputs(
    protocolVersionIds: number[],
  ): Promise<NormativeDeadlineInput[]>;

  /**
   * Devuelve versiones con al menos una asignación activa (5, 6 o 7) que NO están en ninguna
   * convocatoria "agendada" (agendada = estado <> CANCELADA; cubre PROGRAMADA, EN_CURSO y CONCLUIDA).
   * Incluye la fecha límite del plazo de evaluación y si venció, reviewType y receptionDate para
   * evaluar las dos condiciones de alerta (TSK-002-N03, TSK-002-N58).
   */
  findAssignedVersionsWithoutScheduledMeeting(): Promise<
    UnscheduledVersionInfo[]
  >;

  /**
   * TSK-016-SG08e (decisión 63): con `withReviewSummary` los ítems INFORME_SEGUIMIENTO traen
   * `revisionesResumen`; sin la opción (o en false), null. Lo decide el lector (EVALUACION_INFORMES).
   */
  findById(
    id: string,
    options?: { withReviewSummary?: boolean },
  ): Promise<MeetingDetailEntity | null>;

  findAll(options?: FindMeetingsOptions): Promise<{
    items: MeetingSummaryEntity[];
    total: number;
    page: number;
    limit: number;
  }>;

  /** Protocolos listos para tratar: solo versiones con el plazo de evaluación vencido (RF-12.7 c.2). */
  findPendingProtocols(): Promise<PendingProtocolEntity[]>;

  /**
   * TSK-016-SG08b: informes de seguimiento disponibles para agendar. Hito en PRESENTADO,
   * pronunciamiento IS NULL, y no están en ninguna convocatoria con estado <> CANCELADA.
   */
  findPendingFollowUpReports(): Promise<PendingFollowUpReportEntity[]>;

  /**
   * TSK-016-SG14b (v1.7.57, decisión 136): solicitudes de renovación SOLICITADA o APLAZADA de
   * protocolos no eliminados, con su fecha efectiva de vencimiento, por fecha efectiva ascendente.
   */
  findPendingRenewalRequests(): Promise<PendingRenewalRequestEntity[]>;

  /**
   * TSK-016-SG08b: pre-valida los informes indicados para incluirlos en la convocatoria.
   * Devuelve un resultado por cada id: isEligible y protocoloId/tipoHito si lo es,
   * o reason si no (NOT_FOUND, NO_PRESENTADO, YA_AGENDADO).
   */
  findFollowUpReportsForScheduling(
    reportIds: number[],
  ): Promise<FollowUpReportSchedulingInfo[]>;

  /**
   * TSK-016-SG08c: revisores candidatos de los informes: evaluadores de la versión de la carta
   * vigente APROBADO_DEFINITIVO (la más reciente) del protocolo de cada informe, con asignación
   * en 6 o 7; DISTINCT por (informe, evaluador), con el perfil de la asignación de id mayor.
   * Sin carta o sin asignaciones, el informe no aparece.
   */
  findFollowUpReviewerSources(
    reportIds: number[],
  ): Promise<FollowUpReviewerSource[]>;

  /**
   * Próxima reunión (RF-ALR.f.7, TSK-015-N07): convocatoria PROGRAMADA o EN_CURSO con
   * fecha_reunion desde el inicio de hoy en America/Guayaquil (NOW() de la base), la más
   * cercana y luego por numero_convocatoria. null si no hay ninguna.
   */
  findNextMeeting(): Promise<NextMeetingEntity | null>;

  findAllPlaces(options?: FindPlacesOptions): Promise<MeetingPlaceFullModel[]>;

  findPlaceById(id: string): Promise<MeetingPlaceFullModel | null>;

  createPlace(data: {
    nombre: string;
    direccion?: string;
    esVirtual?: boolean;
    enlaceReunion?: string;
    activo?: boolean;
  }): Promise<MeetingPlaceFullModel>;

  updatePlace(
    id: string,
    data: {
      nombre?: string;
      direccion?: string;
      esVirtual?: boolean;
      enlaceReunion?: string;
      activo?: boolean;
    },
  ): Promise<MeetingPlaceFullModel>;

  deletePlace(id: string): Promise<void>;

  /**
   * Asignaciones de las versiones con datos de contacto. Por defecto solo ASSIGNED, para emitir la
   * notificación al agendar (TSK-002-N41); `statuses` permite otros estados (TSK-009-N29).
   */
  findAssignedEvaluatorsForVersions(
    versionIds: number[],
    statuses?: readonly AssignmentStatus[],
  ): Promise<AssignedEvaluatorInfo[]>;
}
