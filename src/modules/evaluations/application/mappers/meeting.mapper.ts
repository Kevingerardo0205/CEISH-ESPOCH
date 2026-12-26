import { meetingPdfUrl } from '../../../../shared/utils/meeting-pdf-url.helper';
import {
  MeetingDetailModel,
  MeetingSummaryModel,
  PendingProtocolModel,
  PendingFollowUpReportModel,
  PendingRenewalRequestModel,
  AgendaProtocolModel,
  NextMeetingModel,
} from '../../domain/entities/meeting.entity';
import {
  MeetingDetailDto,
  AgendaProtocolDto,
} from '../dtos/response/meeting-detail.dto';
import { MeetingSummaryDto } from '../dtos/response/meeting-summary.dto';
import {
  PendingProtocolDto,
  PendingFollowUpReportDto,
  PendingRenewalRequestDto,
} from '../dtos/response/pending-protocol.dto';
import { NextMeetingDto } from '../dtos/response/next-meeting.dto';

function toAgendaItem(item: AgendaProtocolModel): AgendaProtocolDto {
  return {
    convocatoriaProtocoloId: item.convocatoriaProtocoloId,
    order: item.order,
    protocolId: item.protocolId,
    versionId: item.versionId,
    versionNumber: item.versionNumber,
    ceishCode: item.ceishCode,
    title: item.title,
    studyType: item.studyType,
    investigatorName: item.investigatorName,
    normativeDeadline: item.normativeDeadline?.toISOString() ?? null,
    itemTipo: item.itemTipo ?? null,
    informeEntregadoId: item.informeEntregadoId ?? null,
    solicitudRenovacionId: item.solicitudRenovacionId ?? null,
    tipoHito: item.tipoHito ?? null,
    numeroSecuencia: item.numeroSecuencia ?? null,
    tipoPuntoAgenda: item.tipoPuntoAgenda ?? null,
    pronunciamiento: item.pronunciamiento ?? null,
    fechaPronunciamiento: item.fechaPronunciamiento?.toISOString() ?? null,
    observacionesPleno: item.observacionesPleno ?? null,
    revisionesResumen: item.revisionesResumen ?? null,
  };
}

export function toSummary(model: MeetingSummaryModel): MeetingSummaryDto {
  return {
    id: model.id,
    meetingNumber: model.meetingNumber,
    academicYear: model.academicYear,
    sessionType: model.sessionType,
    meetingDate: model.meetingDate?.toISOString() ?? null,
    evalSubmissionDeadline: model.evalSubmissionDeadline?.toISOString() ?? null,
    status: model.status,
    place: model.place,
    agendaPdfUrl: meetingPdfUrl(model.id),
    protocolCount: model.protocolCount,
    informesCount: model.informesCount,
  };
}

/** TSK-016-SG08b */
export function toPendingFollowUpReport(
  model: PendingFollowUpReportModel,
): PendingFollowUpReportDto {
  return {
    informeEntregadoId: model.informeEntregadoId,
    ceishCode: model.ceishCode,
    title: model.title,
    tipoHito: model.tipoHito,
    numeroSecuencia: model.numeroSecuencia,
    fechaEntrega: model.fechaEntrega?.toISOString() ?? null,
    investigatorName: model.investigatorName,
  };
}

/** TSK-016-SG14b (v1.7.57, decisión 136) */
export function toPendingRenewalRequest(
  model: PendingRenewalRequestModel,
): PendingRenewalRequestDto {
  return {
    solicitudRenovacionId: model.solicitudRenovacionId,
    protocolId: model.protocolId,
    ceishCode: model.ceishCode,
    title: model.title,
    investigatorName: model.investigatorName,
    estado: model.estado,
    fechaSolicitud: model.fechaSolicitud?.toISOString() ?? null,
    fechaVencimientoAprobacion: model.fechaVencimientoAprobacion,
    fechaVencimientoEfectiva: model.fechaVencimientoEfectiva,
  };
}

/** Tarjeta «Próxima reunión» (RF-ALR.f.7). */
export function toNextMeeting(model: NextMeetingModel): NextMeetingDto {
  return {
    id: model.id,
    numeroConvocatoria: model.meetingNumber,
    tipoSesion: model.sessionType,
    fechaReunion: model.meetingDate.toISOString(),
    lugar: model.place
      ? {
          nombre: model.place.name,
          esVirtual: model.place.isVirtual,
          enlaceReunion: model.place.meetingLink,
        }
      : null,
    protocolosATratar: model.protocolCount,
    informesATratar: model.informesCount,
  };
}

export function toDetail(model: MeetingDetailModel): MeetingDetailDto {
  return {
    ...toSummary(model),
    protocols: [...model.protocols]
      .sort((a, b) => a.order - b.order)
      .map(toAgendaItem),
  };
}

export function toPendingProtocol(
  model: PendingProtocolModel,
): PendingProtocolDto {
  return {
    protocolId: model.protocolId,
    versionId: model.versionId,
    versionNumber: model.versionNumber,
    ceishCode: model.ceishCode,
    title: model.title,
    studyType: model.studyType,
    investigatorName: model.investigatorName,
    receptionDate: model.receptionDate?.toISOString() ?? null,
    deadline: model.deadline?.toISOString() ?? null,
    evaluators: model.evaluators,
    riskDiscrepancy: model.riskDiscrepancy,
  };
}
