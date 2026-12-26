import {
  toSummary,
  toDetail,
  toPendingProtocol,
  toNextMeeting,
} from './meeting.mapper';
import { EvaluatorProfile } from '../../../../shared/enums/evaluator-enums';
import type {
  MeetingSummaryModel,
  MeetingDetailModel,
  PendingProtocolModel,
  NextMeetingModel,
} from '../../domain/entities/meeting.entity';
import { ConvocatoriaItemTipo } from '../../../../shared/enums/agenda-section.enum';

const MEETING_DATE = new Date('2026-10-15T09:00:00.000Z');
const EVAL_DEADLINE = new Date('2026-10-08T23:59:59.000Z');
const NORMATIVE_DATE = new Date('2026-11-01T00:00:00.000Z');
const RECEPTION_DATE = new Date('2026-09-15T00:00:00.000Z');

const baseSummary: MeetingSummaryModel = {
  id: 'f47ac10b-0000-0000-0000-000000000010',
  meetingNumber: '010-2026',
  academicYear: 2026,
  sessionType: 'ORDINARIA',
  meetingDate: MEETING_DATE,
  evalSubmissionDeadline: EVAL_DEADLINE,
  status: 'PROGRAMADA',
  place: {
    id: 'place-001',
    name: 'Sala de Sesiones CEISH',
    address: 'Edificio Central, piso 3',
    isVirtual: false,
    meetingLink: null,
  },
  protocolCount: 2,
  informesCount: 1,
};

describe('meeting.mapper', () => {
  describe('toSummary', () => {
    it('convierte Date a ISO string en meetingDate y evalSubmissionDeadline', () => {
      const dto = toSummary(baseSummary);
      expect(dto.meetingDate).toBe(MEETING_DATE.toISOString());
      expect(dto.evalSubmissionDeadline).toBe(EVAL_DEADLINE.toISOString());
    });

    it('añade agendaPdfUrl derivada del id', () => {
      const dto = toSummary(baseSummary);
      expect(dto.agendaPdfUrl).toBe(
        `/api/evaluations/meetings/${baseSummary.id}/pdf`,
      );
    });

    it('produce null cuando meetingDate es null', () => {
      const dto = toSummary({ ...baseSummary, meetingDate: null });
      expect(dto.meetingDate).toBeNull();
    });

    it('produce null cuando evalSubmissionDeadline es null', () => {
      const dto = toSummary({ ...baseSummary, evalSubmissionDeadline: null });
      expect(dto.evalSubmissionDeadline).toBeNull();
    });

    it('pasa place, protocolCount e informesCount sin modificarlos', () => {
      const dto = toSummary(baseSummary);
      expect(dto.place?.name).toBe('Sala de Sesiones CEISH');
      expect(dto.protocolCount).toBe(2);
      expect(dto.informesCount).toBe(1);
    });

    it('pasa place null cuando no hay lugar', () => {
      const dto = toSummary({ ...baseSummary, place: null });
      expect(dto.place).toBeNull();
    });

    it('tiene exactamente las claves de contrato en summary', () => {
      const dto = toSummary(baseSummary);
      const actual = Object.keys(dto).sort();
      const expected = [
        'academicYear',
        'agendaPdfUrl',
        'evalSubmissionDeadline',
        'id',
        'informesCount',
        'meetingDate',
        'meetingNumber',
        'place',
        'protocolCount',
        'sessionType',
        'status',
      ];
      expect(actual).toEqual(expected);
    });

    it('tiene exactamente las claves de contrato en place', () => {
      const dto = toSummary(baseSummary);
      const actual = Object.keys(dto.place!).sort();
      expect(actual).toEqual([
        'address',
        'id',
        'isVirtual',
        'meetingLink',
        'name',
      ]);
    });
  });

  describe('toDetail', () => {
    const model: MeetingDetailModel = {
      ...baseSummary,
      protocols: [
        {
          convocatoriaProtocoloId: 'item-1',
          order: 1,
          protocolId: 42,
          versionId: 137,
          versionNumber: 2,
          ceishCode: 'CEISH-042-2026',
          title: 'Estudio clínico fase II',
          studyType: 'Ensayo clínico',
          investigatorName: 'Juan Pérez',
          normativeDeadline: NORMATIVE_DATE,
          itemTipo: ConvocatoriaItemTipo.PROTOCOLO,
          informeEntregadoId: null,
          solicitudRenovacionId: null,
          tipoHito: null,
          numeroSecuencia: null,
          tipoPuntoAgenda: null,
          pronunciamiento: null,
          fechaPronunciamiento: null,
          observacionesPleno: null,
          revisionesResumen: null,
        },
        {
          convocatoriaProtocoloId: 'item-2',
          order: 2,
          protocolId: null,
          versionId: null,
          versionNumber: null,
          ceishCode: null,
          title: null,
          studyType: null,
          investigatorName: null,
          normativeDeadline: null,
          itemTipo: ConvocatoriaItemTipo.PROTOCOLO,
          informeEntregadoId: null,
          solicitudRenovacionId: null,
          tipoHito: null,
          numeroSecuencia: null,
          tipoPuntoAgenda: null,
          pronunciamiento: null,
          fechaPronunciamiento: null,
          observacionesPleno: null,
          revisionesResumen: null,
        },
      ],
    };

    it('incluye los campos de summary', () => {
      const dto = toDetail(model);
      expect(dto.meetingNumber).toBe('010-2026');
      expect(dto.agendaPdfUrl).toContain('/pdf');
    });

    it('mapea normativeDeadline a ISO string', () => {
      const dto = toDetail(model);
      expect(dto.protocols[0].normativeDeadline).toBe(
        NORMATIVE_DATE.toISOString(),
      );
    });

    it('produce null en normativeDeadline cuando es null', () => {
      const dto = toDetail(model);
      expect(dto.protocols[1].normativeDeadline).toBeNull();
    });

    it('preserva protocolId/versionId null en ítems de seguimiento', () => {
      const dto = toDetail(model);
      expect(dto.protocols[1].protocolId).toBeNull();
      expect(dto.protocols[1].versionId).toBeNull();
    });

    it('count de protocols correcto', () => {
      const dto = toDetail(model);
      expect(dto.protocols).toHaveLength(2);
    });

    it('tiene exactamente las claves de contrato en detail', () => {
      const dto = toDetail(model);
      const actual = Object.keys(dto).sort();
      const expected = [
        'academicYear',
        'agendaPdfUrl',
        'evalSubmissionDeadline',
        'id',
        'informesCount',
        'meetingDate',
        'meetingNumber',
        'place',
        'protocolCount',
        'protocols',
        'sessionType',
        'status',
      ];
      expect(actual).toEqual(expected);
    });

    it('tiene exactamente las claves de contrato en cada ítem de protocols', () => {
      const dto = toDetail(model);
      const actual = Object.keys(dto.protocols[0]).sort();
      // TSK-016-SG09c (decisión 85): pronunciamiento, fechaPronunciamiento, observacionesPleno.
      const expected = [
        'ceishCode',
        'convocatoriaProtocoloId',
        'fechaPronunciamiento',
        'informeEntregadoId',
        'investigatorName',
        'itemTipo',
        'normativeDeadline',
        'numeroSecuencia',
        'observacionesPleno',
        'order',
        'pronunciamiento',
        'protocolId',
        'revisionesResumen',
        // TSK-016-SG14 (v1.7.56, decisión 133): campo aditivo.
        'solicitudRenovacionId',
        'studyType',
        'tipoHito',
        'tipoPuntoAgenda',
        'title',
        'versionId',
        'versionNumber',
      ];
      expect(actual).toEqual(expected);
    });

    it('protocols desordenados en el modelo salen por order ASC', () => {
      const unordered: MeetingDetailModel = {
        ...baseSummary,
        protocols: [
          {
            convocatoriaProtocoloId: 'item-3',
            order: 3,
            protocolId: 30,
            versionId: 30,
            versionNumber: null,
            ceishCode: null,
            title: 'C',
            studyType: null,
            investigatorName: null,
            normativeDeadline: null,
            itemTipo: ConvocatoriaItemTipo.PROTOCOLO,
            informeEntregadoId: null,
            solicitudRenovacionId: null,
            tipoHito: null,
            numeroSecuencia: null,
            tipoPuntoAgenda: null,
            pronunciamiento: null,
            fechaPronunciamiento: null,
            observacionesPleno: null,
            revisionesResumen: null,
          },
          {
            convocatoriaProtocoloId: 'item-1',
            order: 1,
            protocolId: 10,
            versionId: 10,
            versionNumber: null,
            ceishCode: null,
            title: 'A',
            studyType: null,
            investigatorName: null,
            normativeDeadline: null,
            itemTipo: ConvocatoriaItemTipo.PROTOCOLO,
            informeEntregadoId: null,
            solicitudRenovacionId: null,
            tipoHito: null,
            numeroSecuencia: null,
            tipoPuntoAgenda: null,
            pronunciamiento: null,
            fechaPronunciamiento: null,
            observacionesPleno: null,
            revisionesResumen: null,
          },
          {
            convocatoriaProtocoloId: 'item-2',
            order: 2,
            protocolId: 20,
            versionId: 20,
            versionNumber: null,
            ceishCode: null,
            title: 'B',
            studyType: null,
            investigatorName: null,
            normativeDeadline: null,
            itemTipo: ConvocatoriaItemTipo.PROTOCOLO,
            informeEntregadoId: null,
            solicitudRenovacionId: null,
            tipoHito: null,
            numeroSecuencia: null,
            tipoPuntoAgenda: null,
            pronunciamiento: null,
            fechaPronunciamiento: null,
            observacionesPleno: null,
            revisionesResumen: null,
          },
        ],
      };
      const dto = toDetail(unordered);
      expect(dto.protocols.map((p) => p.order)).toEqual([1, 2, 3]);
      // TSK-016-SG09b: cada id sigue a su ítem al ordenar.
      expect(dto.protocols.map((p) => p.convocatoriaProtocoloId)).toEqual([
        'item-1',
        'item-2',
        'item-3',
      ]);
    });

    it('TSK-016-SG14: ítem SOLICITUD_RENOVACION conserva itemTipo y solicitudRenovacionId; PROTOCOLO sigue en null', () => {
      const dto = toDetail({
        ...model,
        protocols: [
          model.protocols[0],
          {
            ...model.protocols[1],
            itemTipo: ConvocatoriaItemTipo.SOLICITUD_RENOVACION,
            protocolId: 42,
            solicitudRenovacionId: 9,
          },
        ],
      });
      expect(dto.protocols[0].itemTipo).toBe(ConvocatoriaItemTipo.PROTOCOLO);
      expect(dto.protocols[0].solicitudRenovacionId).toBeNull();
      expect(dto.protocols[1].itemTipo).toBe(
        ConvocatoriaItemTipo.SOLICITUD_RENOVACION,
      );
      expect(dto.protocols[1].solicitudRenovacionId).toBe(9);
      expect(dto.protocols[1].informeEntregadoId).toBeNull();
    });

    it('pasa revisionesResumen del ítem sin modificarlo (TSK-016-SG08e)', () => {
      const resumen = {
        total: 2,
        entregadas: 1,
        recomendaciones: { APROBADO: 1, OBSERVADO: 0, CIERRE_DEFINITIVO: 0 },
      };
      const dto = toDetail({
        ...model,
        protocols: [{ ...model.protocols[0], revisionesResumen: resumen }],
      });
      expect(dto.protocols[0].revisionesResumen).toEqual(resumen);
    });

    it('el JSON serializado no contiene la cadena "email"', () => {
      const json = JSON.stringify(toDetail(model));
      expect(json).not.toContain('email');
    });
  });

  describe('toPendingProtocol', () => {
    const model: PendingProtocolModel = {
      protocolId: 42,
      versionId: 137,
      versionNumber: 2,
      ceishCode: 'CEISH-042-2026',
      title: 'Estudio clínico fase II',
      studyType: 'Ensayo clínico',
      investigatorName: 'Juan Pérez',
      receptionDate: RECEPTION_DATE,
      deadline: EVAL_DEADLINE,
      evaluators: [
        {
          evaluatorId: 7,
          fullName: 'Evaluador Siete',
          profile: EvaluatorProfile.SALUD,
        },
      ],
      riskDiscrepancy: true,
    };

    it('TSK-009-N29: conserva evaluators y riskDiscrepancy', () => {
      const dto = toPendingProtocol(model);
      expect(dto.evaluators).toEqual([
        { evaluatorId: 7, fullName: 'Evaluador Siete', profile: 'SALUD' },
      ]);
      expect(dto.riskDiscrepancy).toBe(true);
    });

    it('convierte receptionDate a ISO string', () => {
      const dto = toPendingProtocol(model);
      expect(dto.receptionDate).toBe(RECEPTION_DATE.toISOString());
    });

    it('convierte deadline a ISO string', () => {
      const dto = toPendingProtocol(model);
      expect(dto.deadline).toBe(EVAL_DEADLINE.toISOString());
    });

    it('produce null cuando receptionDate es null', () => {
      const dto = toPendingProtocol({ ...model, receptionDate: null });
      expect(dto.receptionDate).toBeNull();
    });

    it('produce null cuando deadline es null', () => {
      const dto = toPendingProtocol({ ...model, deadline: null });
      expect(dto.deadline).toBeNull();
    });

    it('preserva protocolId y versionId como number', () => {
      const dto = toPendingProtocol(model);
      expect(dto.protocolId).toBe(42);
      expect(dto.versionId).toBe(137);
    });

    it('protocolId ≠ versionId cuando son distintos (5 vs 991)', () => {
      const dto = toPendingProtocol({
        ...model,
        protocolId: 5,
        versionId: 991,
      });
      expect(dto.protocolId).toBe(5);
      expect(dto.versionId).toBe(991);
      expect(dto.protocolId).not.toBe(dto.versionId);
    });

    it('tiene exactamente las claves de contrato en pending', () => {
      const dto = toPendingProtocol(model);
      const actual = Object.keys(dto).sort();
      const expected = [
        'ceishCode',
        'deadline',
        'evaluators',
        'investigatorName',
        'protocolId',
        'receptionDate',
        'riskDiscrepancy',
        'studyType',
        'title',
        'versionId',
        'versionNumber',
      ];
      expect(actual).toEqual(expected);
    });

    it('el JSON serializado no contiene la cadena "email"', () => {
      const json = JSON.stringify(toPendingProtocol(model));
      expect(json).not.toContain('email');
    });
  });

  describe('toNextMeeting (RF-ALR.f.7, TSK-015-N07)', () => {
    const baseNext: NextMeetingModel = {
      id: 'f47ac10b-0000-0000-0000-000000000099',
      meetingNumber: '099-2090',
      sessionType: 'ORDINARIA',
      meetingDate: new Date('2090-03-05T14:00:00.000Z'),
      place: {
        id: 'place-001',
        name: 'Sala de Sesiones CEISH',
        address: 'Edificio Central, piso 3',
        isVirtual: false,
        meetingLink: null,
      },
      protocolCount: 2,
      informesCount: 3,
    };

    it('devuelve exactamente los campos del contrato, con la fecha en ISO 8601', () => {
      const dto = toNextMeeting(baseNext);
      expect(dto).toEqual({
        id: baseNext.id,
        numeroConvocatoria: '099-2090',
        tipoSesion: 'ORDINARIA',
        fechaReunion: '2090-03-05T14:00:00.000Z',
        lugar: {
          nombre: 'Sala de Sesiones CEISH',
          esVirtual: false,
          enlaceReunion: null,
        },
        protocolosATratar: 2,
        informesATratar: 3,
      });
    });

    it('informesATratar 0 se mantiene en 0 (TSK-016-SG08e: ya no es null)', () => {
      expect(
        toNextMeeting({ ...baseNext, informesCount: 0 }).informesATratar,
      ).toBe(0);
    });

    it('lugar null cuando la convocatoria no tiene lugar', () => {
      expect(toNextMeeting({ ...baseNext, place: null }).lugar).toBeNull();
    });

    it('lugar virtual con enlace', () => {
      const dto = toNextMeeting({
        ...baseNext,
        place: {
          id: 'place-002',
          name: 'Sala virtual',
          address: null,
          isVirtual: true,
          meetingLink: 'https://meet.example.test/ceish',
        },
      });
      expect(dto.lugar).toEqual({
        nombre: 'Sala virtual',
        esVirtual: true,
        enlaceReunion: 'https://meet.example.test/ceish',
      });
    });

    it('protocolosATratar 0 se mantiene en 0', () => {
      expect(
        toNextMeeting({ ...baseNext, protocolCount: 0 }).protocolosATratar,
      ).toBe(0);
    });
  });
});
