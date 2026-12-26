import type { EvaluatorProfile } from '../../../../shared/enums/evaluator-enums';
import { ConvocatoriaItemTipo } from '../../../../shared/enums/agenda-section.enum';

/** Entidad ligera devuelta por saveMeetingWithAtomicNumber. */
export interface MeetingEntity {
  id: string;
  numeroConvocatoria: string;
  anioLectivo?: number | null;
  tipoSession: string;
  fechaReunion: Date;
  fechaEntregaEvaluacion: Date;
  lugarId?: string | null;
  estado: string;
  ordenDiaPdfPath?: string | null;
  createdAt?: Date;
  updatedAt?: Date;
}

/** Detalle del lugar de una convocatoria (modelo de dominio, sin PII). */
export interface MeetingPlaceModel {
  id: string;
  name: string;
  address: string | null;
  isVirtual: boolean;
  meetingLink: string | null;
}

/** Modelo completo del lugar para endpoints /meetings/places (incluye isActive). */
export interface MeetingPlaceFullModel {
  id: string;
  name: string;
  address: string | null;
  isVirtual: boolean;
  meetingLink: string | null;
  isActive: boolean;
}

/**
 * Ítem del Orden del Día en el detalle de convocatoria (GET /meetings/:id).
 * TSK-016-SG08b añade itemTipo, informeEntregadoId, tipoHito, numeroSecuencia y tipoPuntoAgenda
 * para los ítems INFORME_SEGUIMIENTO; los ítems PROTOCOLO los devuelven en null.
 */
export interface AgendaProtocolModel {
  /** TSK-016-SG09b: id de evaluacion.convocatoria_protocolos (RF-09.2 v1.7.45). */
  convocatoriaProtocoloId: string;
  order: number;
  protocolId: number | null;
  versionId: number | null;
  versionNumber: number | null;
  ceishCode: string | null;
  title: string | null;
  studyType: string | null;
  investigatorName: string | null;
  normativeDeadline: Date | null;
  /** TSK-016-SG08b: clase de ítem (PROTOCOLO | INFORME_SEGUIMIENTO | SOLICITUD_RENOVACION). */
  itemTipo: ConvocatoriaItemTipo;
  /** TSK-016-SG08b: id de informes_entregados; null para ítems PROTOCOLO. */
  informeEntregadoId: number | null;
  /**
   * TSK-016-SG14 (v1.7.56, decisión 133): id de seguimiento.solicitudes_renovacion vinculada al
   * ítem por convocatoria_protocolo_id; null para PROTOCOLO e INFORME_SEGUIMIENTO.
   */
  solicitudRenovacionId: number | null;
  /** TSK-016-SG08b: INFORME_INICIO | INFORME_AVANCE | INFORME_FINAL; null para PROTOCOLO. */
  tipoHito: string | null;
  /** TSK-016-SG08b: número de secuencia del hito; null para PROTOCOLO. */
  numeroSecuencia: number | null;
  /** TSK-016-SG08b: tipo de punto del orden del día derivado de tipoHito; null para PROTOCOLO. */
  tipoPuntoAgenda: string | null;
  /** TSK-016-SG09c (decisión 85): pronunciamiento registrado; null para PROTOCOLO o sin pronunciamiento. */
  pronunciamiento: string | null;
  /** TSK-016-SG09c (decisión 85): fecha del pronunciamiento; null para PROTOCOLO o sin pronunciamiento. */
  fechaPronunciamiento: Date | null;
  /** TSK-016-SG09c (decisión 85): observaciones del pleno; null para PROTOCOLO o sin observaciones. */
  observacionesPleno: string | null;
  /**
   * TSK-016-SG08e (decisión 63): resumen de las revisiones del informe en esta convocatoria;
   * solo para ítems INFORME_SEGUIMIENTO y lectores con EVALUACION_INFORMES; si no, null.
   */
  revisionesResumen: RevisionesResumenModel | null;
}

/** TSK-016-SG08e: revisiones de un informe en una convocatoria (evaluacion.asignaciones_informe). */
export interface RevisionesResumenModel {
  total: number;
  /** Asignaciones en 7 (COMPLETADO). */
  entregadas: number;
  recomendaciones: {
    APROBADO: number;
    OBSERVADO: number;
    CIERRE_DEFINITIVO: number;
  };
}

/**
 * Modelo de lectura completo para GET /meetings/:id.
 * El repositorio devuelve Date; el mapper genera ISO strings y agendaPdfUrl.
 */
export interface MeetingDetailModel {
  id: string;
  meetingNumber: string;
  academicYear: number | null;
  sessionType: string;
  meetingDate: Date | null;
  evalSubmissionDeadline: Date | null;
  status: string;
  place: MeetingPlaceModel | null;
  /** TSK-016-SG08e (decisión 64): solo ítems PROTOCOLO. */
  protocolCount: number;
  /** TSK-016-SG08e (decisión 64): ítems INFORME_SEGUIMIENTO. */
  informesCount: number;
  protocols: AgendaProtocolModel[];
}

/**
 * Modelo de lectura para GET /meetings (lista).
 * El repositorio devuelve Date; el mapper genera ISO strings y agendaPdfUrl.
 */
export interface MeetingSummaryModel {
  id: string;
  meetingNumber: string;
  academicYear: number | null;
  sessionType: string;
  meetingDate: Date | null;
  evalSubmissionDeadline: Date | null;
  status: string;
  place: MeetingPlaceModel | null;
  /** TSK-016-SG08e (decisión 64): solo ítems PROTOCOLO. */
  protocolCount: number;
  /** TSK-016-SG08e (decisión 64): ítems INFORME_SEGUIMIENTO. */
  informesCount: number;
}

/** TSK-009-N29 (RF-09.6): evaluador de un protocolo por agendar, sin correo. */
export interface PendingProtocolEvaluatorModel {
  evaluatorId: number;
  fullName: string;
  profile: EvaluatorProfile | null;
}

/**
 * Modelo de lectura para GET /meetings/pending-protocols.
 * El repositorio devuelve Date; el mapper genera ISO strings.
 */
export interface PendingProtocolModel {
  protocolId: number;
  versionId: number;
  versionNumber: number | null;
  ceishCode: string | null;
  title: string | null;
  studyType: string | null;
  investigatorName: string | null;
  receptionDate: Date | null;
  deadline: Date | null;
  /** TSK-009-N29 (RF-09.6): evaluadores en ASIGNADO o COMPLETADO, uno por persona. */
  evaluators: PendingProtocolEvaluatorModel[];
  /** TSK-009-N29 (RF-09.6): el protocolo está en DISCREPANCIA_RIESGO. */
  riskDiscrepancy: boolean;
}

/**
 * TSK-016-SG08b: modelo de lectura para GET /meetings/pending-follow-up-reports.
 * Informes con hito PRESENTADO y pronunciamiento IS NULL no incluidos en convocatoria activa.
 */
export interface PendingFollowUpReportModel {
  informeEntregadoId: number;
  ceishCode: string | null;
  title: string | null;
  tipoHito: string;
  numeroSecuencia: number;
  fechaEntrega: Date | null;
  investigatorName: string | null;
}

/**
 * TSK-016-SG14b (v1.7.57, decisión 136): modelo de lectura para
 * GET /meetings/pending-renewal-requests. Fechas de calendario en YYYY-MM-DD.
 */
export interface PendingRenewalRequestModel {
  solicitudRenovacionId: number;
  protocolId: number;
  ceishCode: string | null;
  title: string | null;
  investigatorName: string | null;
  estado: string;
  fechaSolicitud: Date | null;
  fechaVencimientoAprobacion: string;
  fechaVencimientoEfectiva: string;
}

/**
 * Modelo de lectura para GET /meetings/next (RF-ALR.f.7, TSK-015-N07).
 * protocolCount = protocolos distintos de los ítems PROTOCOLO sin eliminado_en; informesCount =
 * informes distintos de los ítems INFORME_SEGUIMIENTO sin eliminado_en (TSK-016-SG08e, decisión 64).
 * El repositorio devuelve Date; el mapper genera el ISO.
 */
export interface NextMeetingModel {
  id: string;
  meetingNumber: string;
  sessionType: string;
  meetingDate: Date;
  place: MeetingPlaceModel | null;
  protocolCount: number;
  informesCount: number;
}

/** Aliases para compatibilidad con la convención "Entity" del port. */
export type MeetingDetailEntity = MeetingDetailModel;
export type MeetingSummaryEntity = MeetingSummaryModel;
export type PendingProtocolEntity = PendingProtocolModel;
export type PendingFollowUpReportEntity = PendingFollowUpReportModel;
export type PendingRenewalRequestEntity = PendingRenewalRequestModel;
export type NextMeetingEntity = NextMeetingModel;
