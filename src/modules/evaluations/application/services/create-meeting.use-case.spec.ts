/* eslint-disable @typescript-eslint/unbound-method, @typescript-eslint/no-unnecessary-type-assertion */
import { BadRequestException, ConflictException } from '@nestjs/common';
import { CreateMeetingUseCase } from './create-meeting.use-case';
import type { IFollowUpReviewerSupport } from './create-meeting.use-case';
import type { IMeetingRepositoryPort } from '../../domain/ports/meeting-repository.port';
import type { IMeetingPdfGeneratorPort } from '../../domain/ports/meeting-pdf-generator.port';
import { MeetingRecipientsService } from './meeting-recipients.service';
import { CalculateMeetingDatesService } from './calculate-meeting-dates.service';
import {
  SystemParamsService,
  SystemParamKey,
  SYSTEM_PARAM_FALLBACKS,
} from '../../../sistema/application/services/system-params.service';
import {
  SessionType,
  ConvocatoriaStatus,
} from '../../infrastructure/database/entities/convocatoria.orm-entity';
import type { MeetingEntity } from '../../domain/entities/meeting.entity';
import type { IEmailServicePort } from '../../../notifications/domain/ports/email.service.port';
import type { IUserRepository } from '../../../auth/domain/ports/user.repository.port';
import { TipoHitoSeguimiento } from '../../../follow-up/domain/agenda-entregable.enums';

const mockSystemParams = {
  get: (clave: SystemParamKey) => SYSTEM_PARAM_FALLBACKS[clave],
} as unknown as SystemParamsService;

const flushAsync = () => new Promise<void>((resolve) => setImmediate(resolve));

describe('CreateMeetingUseCase (T008 / TSK-009-006)', () => {
  let useCase: CreateMeetingUseCase;
  let repositoryMock: jest.Mocked<IMeetingRepositoryPort>;
  let pdfGeneratorMock: jest.Mocked<IMeetingPdfGeneratorPort>;
  let emailServiceMock: jest.Mocked<IEmailServicePort>;
  let userRepoMock: jest.Mocked<IUserRepository>;
  let evaluatorEmitterMock: { emit: jest.Mock };
  let followUpReviewersMock: {
    candidates: { findEvaluatorCandidates: jest.Mock };
    eligibility: { omissionReason: jest.Mock };
    users: { find: jest.Mock };
  };
  let calculateDatesService: CalculateMeetingDatesService;

  beforeEach(() => {
    repositoryMock = {
      saveMeetingWithAtomicNumber: jest.fn(),
      findVersionsWithReviewDeadlinePending: jest.fn().mockResolvedValue([]),
      findNormativeDeadlineInputs: jest.fn().mockResolvedValue([]),
      findAssignedVersionsWithoutScheduledMeeting: jest
        .fn()
        .mockResolvedValue([]),
      findById: jest.fn(),
      findAll: jest.fn(),
      findPendingProtocols: jest.fn(),
      findNextMeeting: jest.fn().mockResolvedValue(null),
      findAllPlaces: jest.fn(),
      findPlaceById: jest.fn().mockResolvedValue(null),
      createPlace: jest.fn(),
      updatePlace: jest.fn(),
      deletePlace: jest.fn(),
      findAssignedEvaluatorsForVersions: jest.fn().mockResolvedValue([]),
      findEvaluatorGroupsForVersions: jest.fn().mockResolvedValue([]),
      findPendingFollowUpReports: jest.fn().mockResolvedValue([]),
      findPendingRenewalRequests: jest.fn().mockResolvedValue([]),
      findFollowUpReportsForScheduling: jest.fn().mockResolvedValue([]),
      findFollowUpReviewerSources: jest.fn().mockResolvedValue([]),
    };
    pdfGeneratorMock = {
      generateAgendaPdf: jest.fn().mockResolvedValue({
        url: '/api/evaluations/meetings/meet-001/pdf',
        buffer: Buffer.from('PDF'),
      }),
    };
    emailServiceMock = {
      sendCallNotification: jest.fn().mockResolvedValue(undefined),
      sendPasswordReset: jest.fn(),
      sendWelcomeEmail: jest.fn(),
      sendEmailConfirmation: jest.fn(),
      sendAccountInvitation: jest.fn(),
      sendReceptionIncomplete: jest.fn(),
      sendReceptionComplete: jest.fn(),
      sendResolutionEmail: jest.fn(),
      notifyPresidentNewProtocol: jest.fn(),
      sendEvaluationAssignment: jest.fn(),
      sendEvaluationSubmitted: jest.fn(),
      sendUnscheduledProtocolsAlert: jest.fn(),
      sendHtml: jest.fn().mockResolvedValue(undefined),
    } as unknown as jest.Mocked<IEmailServicePort>;
    userRepoMock = {
      findByRoleCodes: jest.fn().mockResolvedValue([
        {
          id: 1,
          fullName: 'Evaluador Uno',
          institutionalEmail: 'eval1@espoch.edu.ec',
          roleCodes: ['EVALUADOR'],
        },
        {
          id: 2,
          fullName: 'Presidente CEISH',
          institutionalEmail: 'pres@espoch.edu.ec',
          roleCodes: ['EVALUADOR'],
        },
      ]),
      findByEmail: jest.fn(),
      findById: jest.fn(),
      findAll: jest.fn(),
      save: jest.fn(),
      update: jest.fn(),
      findWithToken: jest.fn(),
    } as unknown as jest.Mocked<IUserRepository>;
    evaluatorEmitterMock = { emit: jest.fn() };
    const secretaria = {
      id: 9,
      institutionalEmail: 'sec@test.local',
      fullName: 'Revisor',
    };
    followUpReviewersMock = {
      candidates: { findEvaluatorCandidates: jest.fn().mockResolvedValue([]) },
      eligibility: { omissionReason: jest.fn().mockReturnValue(null) },
      users: { find: jest.fn().mockResolvedValue([secretaria]) },
    };
    calculateDatesService = new CalculateMeetingDatesService(mockSystemParams);

    useCase = new CreateMeetingUseCase(
      repositoryMock,
      pdfGeneratorMock,
      calculateDatesService,
      emailServiceMock,
      new MeetingRecipientsService(repositoryMock, userRepoMock),
      evaluatorEmitterMock,
      followUpReviewersMock as unknown as IFollowUpReviewerSupport,
    );
  });

  it('should create and schedule a meeting successfully with atomic number and dates', async () => {
    const meetingDate = new Date('2026-10-15T09:00:00.000Z');
    const params = {
      sessionType: SessionType.ORDINARIA,
      meetingDate,
      locationId: 'loc-001',
      protocolVersionIds: [137],
    };

    const savedEntity: MeetingEntity = {
      id: 'meet-001',
      numeroConvocatoria: '001-2026',
      anioLectivo: 2026,
      tipoSession: SessionType.ORDINARIA,
      fechaReunion: meetingDate,
      fechaEntregaEvaluacion: new Date('2026-10-19T17:00:00.000Z'), // +2 días hábiles a las 12:00 ECT
      estado: ConvocatoriaStatus.PROGRAMADA,
    };

    repositoryMock.saveMeetingWithAtomicNumber.mockResolvedValue(savedEntity);
    pdfGeneratorMock.generateAgendaPdf.mockResolvedValue({
      url: '/api/evaluations/meetings/meet-001/pdf',
      buffer: Buffer.from('PDF'),
    });

    const result = await useCase.execute(params);

    expect(result.meetingNumber).toBe('001-2026');
    expect(result.warnings).toEqual([]);
    expect(result.pdfUrl).toBe('/api/evaluations/meetings/meet-001/pdf');
    expect(repositoryMock.saveMeetingWithAtomicNumber).toHaveBeenCalled();
  });

  describe('TSK-009-N10: guard VERSIONES_DUPLICADAS', () => {
    it('(N10-a) protocolVersionIds con IDs repetidos → BadRequestException VERSIONES_DUPLICADAS con los ids duplicados; repo/pdf/email NO se invocan', async () => {
      const params = {
        sessionType: SessionType.ORDINARIA,
        meetingDate: new Date('2026-10-15T09:00:00.000Z'),
        protocolVersionIds: [100, 101, 100],
      };

      await expect(useCase.execute(params)).rejects.toThrow(
        BadRequestException,
      );
      await expect(useCase.execute(params)).rejects.toThrow(
        'VERSIONES_DUPLICADAS',
      );
      await expect(useCase.execute(params)).rejects.toThrow('100');
      expect(repositoryMock.saveMeetingWithAtomicNumber).not.toHaveBeenCalled();
      expect(pdfGeneratorMock.generateAgendaPdf).not.toHaveBeenCalled();
      expect(emailServiceMock.sendCallNotification).not.toHaveBeenCalled();
    });

    it('(N10-b) protocolVersionIds con IDs distintos → no lanza excepción (pasa el guard)', async () => {
      const meetingDate = new Date('2026-10-15T09:00:00.000Z');
      const params = {
        sessionType: SessionType.ORDINARIA,
        meetingDate,
        protocolVersionIds: [137, 138],
      };

      const savedEntity: MeetingEntity = {
        id: 'meet-n10-b',
        numeroConvocatoria: '004-2026',
        anioLectivo: 2026,
        tipoSession: SessionType.ORDINARIA,
        fechaReunion: meetingDate,
        fechaEntregaEvaluacion: new Date('2026-10-19T17:00:00.000Z'),
        estado: ConvocatoriaStatus.PROGRAMADA,
      };
      repositoryMock.saveMeetingWithAtomicNumber.mockResolvedValue(savedEntity);

      const result = await useCase.execute(params);

      expect(result.meetingNumber).toBe('004-2026');
      expect(repositoryMock.saveMeetingWithAtomicNumber).toHaveBeenCalledTimes(
        1,
      );
    });

    it('(N10-c) protocolVersionIds con un solo id → no lanza excepción (pasa el guard)', async () => {
      const meetingDate = new Date('2026-10-15T09:00:00.000Z');
      const params = {
        sessionType: SessionType.ORDINARIA,
        meetingDate,
        protocolVersionIds: [137],
      };

      const savedEntity: MeetingEntity = {
        id: 'meet-n10-c',
        numeroConvocatoria: '005-2026',
        anioLectivo: 2026,
        tipoSession: SessionType.ORDINARIA,
        fechaReunion: meetingDate,
        fechaEntregaEvaluacion: new Date('2026-10-19T17:00:00.000Z'),
        estado: ConvocatoriaStatus.PROGRAMADA,
      };
      repositoryMock.saveMeetingWithAtomicNumber.mockResolvedValue(savedEntity);

      const result = await useCase.execute(params);

      expect(result.meetingNumber).toBe('005-2026');
      expect(repositoryMock.saveMeetingWithAtomicNumber).toHaveBeenCalledTimes(
        1,
      );
    });
  });

  describe('TSK-016-SG08b: informes de seguimiento en la convocatoria', () => {
    it('(SG08b-U-01) followUpReportIds elegibles → crea convocatoria sin error', async () => {
      const meetingDate = new Date('2026-10-15T09:00:00.000Z');
      const savedEntity: MeetingEntity = {
        id: 'meet-sg08b-01',
        numeroConvocatoria: '005-2026',
        anioLectivo: 2026,
        tipoSession: SessionType.ORDINARIA,
        fechaReunion: meetingDate,
        fechaEntregaEvaluacion: new Date('2026-10-19T17:00:00.000Z'),
        estado: ConvocatoriaStatus.PROGRAMADA,
      };
      repositoryMock.findFollowUpReportsForScheduling.mockResolvedValue([
        {
          id: 201,
          protocoloId: 42,
          tipoHito: TipoHitoSeguimiento.INFORME_AVANCE,
          isEligible: true,
        },
        {
          id: 202,
          protocoloId: 43,
          tipoHito: TipoHitoSeguimiento.INFORME_FINAL,
          isEligible: true,
        },
      ]);
      repositoryMock.saveMeetingWithAtomicNumber.mockResolvedValue(savedEntity);
      const params = {
        sessionType: SessionType.ORDINARIA,
        meetingDate,
        followUpReportIds: [201, 202],
      };
      const result = await useCase.execute(params);
      expect(result.meetingNumber).toBe('005-2026');
      expect(repositoryMock.saveMeetingWithAtomicNumber).toHaveBeenCalledTimes(
        1,
      );
    });

    it('(SG08b-U-02) followUpReportIds con duplicados → 400 REPORTES_DUPLICADOS', async () => {
      const params = {
        sessionType: SessionType.ORDINARIA,
        meetingDate: new Date('2026-10-15T09:00:00.000Z'),
        followUpReportIds: [201, 201],
      };
      await expect(useCase.execute(params)).rejects.toThrow(
        BadRequestException,
      );
      await expect(useCase.execute(params)).rejects.toThrow(
        'REPORTES_DUPLICADOS',
      );
      expect(repositoryMock.saveMeetingWithAtomicNumber).not.toHaveBeenCalled();
    });

    it('(SG08b-U-03) informe NOT_FOUND → 404 INFORME_NO_ENCONTRADO', async () => {
      repositoryMock.findFollowUpReportsForScheduling.mockResolvedValue([
        {
          id: 999,
          protocoloId: 0,
          tipoHito: TipoHitoSeguimiento.INFORME_AVANCE,
          isEligible: false,
          reason: 'NOT_FOUND' as const,
        },
      ]);
      const params = {
        sessionType: SessionType.ORDINARIA,
        meetingDate: new Date('2026-10-15T09:00:00.000Z'),
        followUpReportIds: [999],
      };
      await expect(useCase.execute(params)).rejects.toThrow(
        'INFORME_NO_ENCONTRADO',
      );
      expect(repositoryMock.saveMeetingWithAtomicNumber).not.toHaveBeenCalled();
    });

    it('(SG08b-U-04) informe NO_PRESENTADO → 409 INFORME_NO_PRESENTADO', async () => {
      repositoryMock.findFollowUpReportsForScheduling.mockResolvedValue([
        {
          id: 201,
          protocoloId: 42,
          tipoHito: TipoHitoSeguimiento.INFORME_AVANCE,
          isEligible: false,
          reason: 'NO_PRESENTADO' as const,
        },
      ]);
      const params = {
        sessionType: SessionType.ORDINARIA,
        meetingDate: new Date('2026-10-15T09:00:00.000Z'),
        followUpReportIds: [201],
      };
      await expect(useCase.execute(params)).rejects.toThrow(
        'INFORME_NO_PRESENTADO',
      );
      expect(repositoryMock.saveMeetingWithAtomicNumber).not.toHaveBeenCalled();
    });

    it('(SG08b-U-05) informe YA_AGENDADO → 409 INFORME_YA_AGENDADO', async () => {
      repositoryMock.findFollowUpReportsForScheduling.mockResolvedValue([
        {
          id: 201,
          protocoloId: 42,
          tipoHito: TipoHitoSeguimiento.INFORME_AVANCE,
          isEligible: false,
          reason: 'YA_AGENDADO' as const,
        },
      ]);
      const params = {
        sessionType: SessionType.ORDINARIA,
        meetingDate: new Date('2026-10-15T09:00:00.000Z'),
        followUpReportIds: [201],
      };
      await expect(useCase.execute(params)).rejects.toThrow(
        'INFORME_YA_AGENDADO',
      );
      expect(repositoryMock.saveMeetingWithAtomicNumber).not.toHaveBeenCalled();
    });

    it('(SG08b-U-06) solo protocolos + followUpReportIds vacío → pasa validación SG08b, crea convocatoria', async () => {
      const meetingDate = new Date('2026-10-15T09:00:00.000Z');
      const params = {
        sessionType: SessionType.ORDINARIA,
        meetingDate,
        protocolVersionIds: [137],
        followUpReportIds: [],
      };

      const savedEntity: MeetingEntity = {
        id: 'meet-n09-c',
        numeroConvocatoria: '002-2026',
        anioLectivo: 2026,
        tipoSession: SessionType.ORDINARIA,
        fechaReunion: meetingDate,
        fechaEntregaEvaluacion: new Date('2026-10-19T17:00:00.000Z'),
        estado: ConvocatoriaStatus.PROGRAMADA,
      };
      repositoryMock.saveMeetingWithAtomicNumber.mockResolvedValue(savedEntity);

      const result = await useCase.execute(params);

      expect(result.meetingNumber).toBe('002-2026');
      expect(repositoryMock.saveMeetingWithAtomicNumber).toHaveBeenCalledTimes(
        1,
      );
    });

    it('(SG08b-U-07) followUpReportIds = undefined + protocolVersionIds → pasa validación SG08b, crea convocatoria', async () => {
      const meetingDate = new Date('2026-10-15T09:00:00.000Z');
      const params = {
        sessionType: SessionType.ORDINARIA,
        meetingDate,
        protocolVersionIds: [137],
      };

      const savedEntity: MeetingEntity = {
        id: 'meet-sg08b-07',
        numeroConvocatoria: '003-2026',
        anioLectivo: 2026,
        tipoSession: SessionType.ORDINARIA,
        fechaReunion: meetingDate,
        fechaEntregaEvaluacion: new Date('2026-10-19T17:00:00.000Z'),
        estado: ConvocatoriaStatus.PROGRAMADA,
      };
      repositoryMock.saveMeetingWithAtomicNumber.mockResolvedValue(savedEntity);

      const result = await useCase.execute(params);

      expect(result.meetingNumber).toBe('003-2026');
      expect(repositoryMock.saveMeetingWithAtomicNumber).toHaveBeenCalledTimes(
        1,
      );
    });
  });

  describe('TSK-016-SG08c: revisores de los informes de seguimiento', () => {
    const meetingDate = new Date('2026-10-15T09:00:00.000Z');
    const savedEntity: MeetingEntity = {
      id: 'meet-sg08c',
      numeroConvocatoria: '009-2026',
      anioLectivo: 2026,
      tipoSession: SessionType.ORDINARIA,
      fechaReunion: meetingDate,
      fechaEntregaEvaluacion: new Date('2026-10-19T17:00:00.000Z'),
      estado: ConvocatoriaStatus.PROGRAMADA,
    };

    beforeEach(() => {
      repositoryMock.findFollowUpReportsForScheduling.mockResolvedValue([
        {
          id: 301,
          protocoloId: 42,
          tipoHito: TipoHitoSeguimiento.INFORME_AVANCE,
          isEligible: true,
        },
      ]);
      repositoryMock.saveMeetingWithAtomicNumber.mockResolvedValue(savedEntity);
    });

    it('(SG08c-U-01) elegibles al repositorio y omitidos en la respuesta, con aviso a la Secretaría', async () => {
      repositoryMock.findFollowUpReviewerSources.mockResolvedValue([
        { informeEntregadoId: 301, evaluatorId: 11, profileId: 2 },
        { informeEntregadoId: 301, evaluatorId: 12, profileId: null },
      ]);
      followUpReviewersMock.eligibility.omissionReason.mockImplementation(
        (candidate: { userId: number } | undefined) =>
          candidate?.userId === 11 ? null : 'USUARIO_INACTIVO',
      );
      followUpReviewersMock.candidates.findEvaluatorCandidates.mockResolvedValue(
        [{ userId: 11, isActive: true, hasEvaluatorRole: true, profiles: [] }],
      );

      const result = await useCase.execute({
        sessionType: SessionType.ORDINARIA,
        meetingDate,
        followUpReportIds: [301],
      });

      const repoParams =
        repositoryMock.saveMeetingWithAtomicNumber.mock.calls[0][0];
      expect(repoParams.followUpReportInfos).toEqual([
        {
          id: 301,
          protocoloId: 42,
          tipoHito: TipoHitoSeguimiento.INFORME_AVANCE,
          reviewers: [{ evaluatorId: 11, profileId: 2 }],
        },
      ]);
      expect(result.omittedInformeReviewers).toEqual([
        {
          informeEntregadoId: 301,
          evaluatorId: 12,
          reason: 'USUARIO_INACTIVO',
        },
      ]);
      expect(emailServiceMock.sendHtml).toHaveBeenCalledWith(
        'sec@test.local',
        expect.stringContaining('009-2026'),
        expect.stringContaining('informe 301'),
      );
    });

    it('(SG08c-U-02) sin revisores → crea igual, advertencia INFORME_SIN_REVISORES y aviso', async () => {
      const result = await useCase.execute({
        sessionType: SessionType.ORDINARIA,
        meetingDate,
        followUpReportIds: [301],
      });

      expect(result.id).toBe('meet-sg08c');
      expect(result.omittedInformeReviewers).toEqual([]);
      expect(result.warnings).toEqual(
        expect.arrayContaining([
          expect.stringContaining('INFORME_SIN_REVISORES'),
        ]),
      );
      expect(emailServiceMock.sendHtml).toHaveBeenCalledWith(
        'sec@test.local',
        expect.any(String),
        expect.stringContaining(
          'Informes que quedaron sin revisores: informe 301',
        ),
      );
    });

    it('(SG08c-U-03) solo protocolos → no busca revisores ni avisa', async () => {
      const result = await useCase.execute({
        sessionType: SessionType.ORDINARIA,
        meetingDate,
        protocolVersionIds: [137],
      });

      expect(result.omittedInformeReviewers).toEqual([]);
      expect(repositoryMock.findFollowUpReviewerSources).not.toHaveBeenCalled();
      expect(emailServiceMock.sendHtml).not.toHaveBeenCalled();
    });
  });

  it('should throw BadRequestException when both protocolVersionIds and followUpReportIds are empty/missing', async () => {
    const meetingDate = new Date('2026-10-15T09:00:00.000Z');
    const params = {
      sessionType: SessionType.ORDINARIA,
      meetingDate,
      protocolVersionIds: [],
      followUpReportIds: [],
    };

    await expect(useCase.execute(params)).rejects.toThrow(BadRequestException);
    expect(repositoryMock.saveMeetingWithAtomicNumber).not.toHaveBeenCalled();
  });

  describe('TSK-016-SG14b (v1.7.57, decisión 134): renewalRequestIds', () => {
    const meetingDate = new Date('2026-10-15T09:00:00.000Z');
    const savedEntity: MeetingEntity = {
      id: 'meet-sg14b',
      numeroConvocatoria: '003-2026',
      anioLectivo: 2026,
      tipoSession: SessionType.ORDINARIA,
      fechaReunion: meetingDate,
      fechaEntregaEvaluacion: new Date('2026-10-19T17:00:00.000Z'),
      estado: ConvocatoriaStatus.PROGRAMADA,
    };

    it('(SG14b-U-01) ids repetidos → 400 SOLICITUDES_DUPLICADAS sin tocar el repositorio', async () => {
      const error = await useCase
        .execute({
          sessionType: SessionType.ORDINARIA,
          meetingDate,
          renewalRequestIds: [5, 6, 5],
        })
        .catch((e: unknown) => e);

      expect(error).toBeInstanceOf(BadRequestException);
      expect((error as BadRequestException).message).toBe(
        'SOLICITUDES_DUPLICADAS: Los siguientes IDs de solicitud de renovación están repetidos en el Orden del Día: 5.',
      );
      expect(repositoryMock.saveMeetingWithAtomicNumber).not.toHaveBeenCalled();
    });

    it('(SG14b-U-02) solo solicitudes de renovación → no es ORDEN_DEL_DIA_VACIO; el repositorio las recibe y no se validan protocolos', async () => {
      repositoryMock.saveMeetingWithAtomicNumber.mockResolvedValue(savedEntity);

      const result = await useCase.execute({
        sessionType: SessionType.ORDINARIA,
        meetingDate,
        renewalRequestIds: [5, 6],
      });

      expect(result.meetingNumber).toBe('003-2026');
      expect(repositoryMock.saveMeetingWithAtomicNumber).toHaveBeenCalledWith(
        expect.objectContaining({ renewalRequestIds: [5, 6] }),
        '2026',
        expect.any(Date),
      );
      expect(
        repositoryMock.findVersionsWithReviewDeadlinePending,
      ).not.toHaveBeenCalled();
      expect(
        repositoryMock.findFollowUpReportsForScheduling,
      ).not.toHaveBeenCalled();
    });

    it('(SG14b-U-03) las tres listas vacías → 400 ORDEN_DEL_DIA_VACIO que menciona la solicitud de renovación', async () => {
      const error = await useCase
        .execute({
          sessionType: SessionType.ORDINARIA,
          meetingDate,
          protocolVersionIds: [],
          followUpReportIds: [],
          renewalRequestIds: [],
        })
        .catch((e: unknown) => e);

      expect(error).toBeInstanceOf(BadRequestException);
      expect((error as BadRequestException).message).toContain(
        'ORDEN_DEL_DIA_VACIO',
      );
      expect((error as BadRequestException).message).toContain(
        'solicitud de renovación',
      );
      expect(repositoryMock.saveMeetingWithAtomicNumber).not.toHaveBeenCalled();
    });
  });

  it('should throw BadRequestException when hard precedence constraint (evalDate <= meetingDate) is violated', async () => {
    const meetingDate = new Date('2026-10-15T09:00:00.000Z');
    const invalidEvalDate = new Date('2026-10-14T09:00:00.000Z'); // ANTES de la reunión
    const params = {
      sessionType: SessionType.ORDINARIA,
      meetingDate,
      evalSubmissionDeadline: invalidEvalDate,
      protocolVersionIds: [137],
    };

    await expect(useCase.execute(params)).rejects.toThrow(BadRequestException);
  });

  it('(TSK-009-N04) snapshot entregaDiasHabiles coincide con el calculado y hora es "12:00"', async () => {
    // Mock que devuelve 3 para SP_ENTREGA_EVALUACION_DIAS
    const mockWith3 = {
      get: (clave: SystemParamKey) =>
        clave === 'entrega_evaluacion_dias_habiles_tras_reunion'
          ? 3
          : SYSTEM_PARAM_FALLBACKS[clave],
    } as unknown as SystemParamsService;
    const svcWith3 = new CalculateMeetingDatesService(mockWith3);
    const ucWith3 = new CreateMeetingUseCase(
      repositoryMock,
      pdfGeneratorMock,
      svcWith3,
      emailServiceMock,
      new MeetingRecipientsService(repositoryMock, userRepoMock),
      evaluatorEmitterMock,
      followUpReviewersMock as unknown as IFollowUpReviewerSupport,
    );

    const meetingDate = new Date('2026-11-03T14:00:00.000Z'); // Lunes
    const params = {
      sessionType: SessionType.ORDINARIA,
      meetingDate,
      protocolVersionIds: [137],
    };
    // Lunes + 3 días hábiles = Jueves 2026-11-06 17:00 UTC
    const savedEntity: MeetingEntity = {
      id: 'meet-snap',
      numeroConvocatoria: '010-2026',
      anioLectivo: 2026,
      tipoSession: SessionType.ORDINARIA,
      fechaReunion: meetingDate,
      fechaEntregaEvaluacion: new Date('2026-11-06T17:00:00.000Z'),
      estado: ConvocatoriaStatus.PROGRAMADA,
    };
    repositoryMock.saveMeetingWithAtomicNumber.mockResolvedValue(savedEntity);
    pdfGeneratorMock.generateAgendaPdf.mockResolvedValue({
      url: '/api/evaluations/meetings/meet-snap/pdf',
      buffer: Buffer.from('PDF'),
    });

    await ucWith3.execute(params);

    const callArgs =
      repositoryMock.saveMeetingWithAtomicNumber.mock.calls[0][0];
    expect(callArgs.entregaDiasHabiles).toBe(3);
    expect(callArgs.entregaHoraCorte).toBe('12:00');
    // La fecha de entrega calculada también debe corresponder a 3 días hábiles
    const evalDeadline =
      repositoryMock.saveMeetingWithAtomicNumber.mock.calls[0][2];
    expect(evalDeadline.toISOString()).toBe('2026-11-06T17:00:00.000Z');
  });

  it('(TSK-009-N06) advertencia ADVERTENCIA_PLAZO_NORMATIVO cuando receptionDate antigua → evalDeadline supera plazo normativo', async () => {
    // receptionDate = 2025-01-01: normativeDeadline ≈ 45 biz days → ~2025-03-05
    // meetingDate = 2026-10-15, evalDeadline auto ≈ 2026-10-19 >> 2025-03-05 → WARNING
    const meetingDate = new Date('2026-10-15T14:00:00.000Z');
    const params = {
      sessionType: SessionType.ORDINARIA,
      meetingDate,
      protocolVersionIds: [137],
    };

    repositoryMock.findNormativeDeadlineInputs.mockResolvedValueOnce([
      {
        protocolVersionId: 137,
        protocolCode: 'PROT-EXPEDITA',
        reviewType: 'EXPEDITA',
        receptionDate: new Date('2025-01-01T05:00:00.000Z'),
      },
    ]);

    const savedEntity: MeetingEntity = {
      id: 'meet-n06-1',
      numeroConvocatoria: '050-2026',
      anioLectivo: 2026,
      tipoSession: SessionType.ORDINARIA,
      fechaReunion: meetingDate,
      fechaEntregaEvaluacion: new Date('2026-10-19T17:00:00.000Z'),
      estado: ConvocatoriaStatus.PROGRAMADA,
    };

    repositoryMock.saveMeetingWithAtomicNumber.mockResolvedValue(savedEntity);
    pdfGeneratorMock.generateAgendaPdf.mockResolvedValue({
      url: '/api/evaluations/meetings/meet-n06-1/pdf',
      buffer: Buffer.from('PDF'),
    });

    const result = await useCase.execute(params);

    const normativeWarnings = result.warnings.filter((w) =>
      w.includes('ADVERTENCIA_PLAZO_NORMATIVO'),
    );
    expect(normativeWarnings.length).toBe(1);
    expect(normativeWarnings[0]).toContain('PROT-EXPEDITA');
  });

  it('(TSK-009-N06) sin advertencia normativa cuando receptionDate reciente → evalDeadline anterior al plazo', async () => {
    // receptionDate = 2026-10-01: normativeDeadline ≈ 45 biz days → ~2026-12-03
    // evalDeadline ≈ 2026-10-19 < 2026-12-03 → NO warning
    const meetingDate = new Date('2026-10-15T14:00:00.000Z');
    const params = {
      sessionType: SessionType.ORDINARIA,
      meetingDate,
      protocolVersionIds: [137],
    };

    repositoryMock.findNormativeDeadlineInputs.mockResolvedValueOnce([
      {
        protocolVersionId: 137,
        protocolCode: 'PROT-RECIENTE',
        reviewType: 'EXPEDITA',
        receptionDate: new Date('2026-10-01T05:00:00.000Z'),
      },
    ]);

    const savedEntity: MeetingEntity = {
      id: 'meet-n06-2',
      numeroConvocatoria: '051-2026',
      anioLectivo: 2026,
      tipoSession: SessionType.ORDINARIA,
      fechaReunion: meetingDate,
      fechaEntregaEvaluacion: new Date('2026-10-19T17:00:00.000Z'),
      estado: ConvocatoriaStatus.PROGRAMADA,
    };

    repositoryMock.saveMeetingWithAtomicNumber.mockResolvedValue(savedEntity);
    pdfGeneratorMock.generateAgendaPdf.mockResolvedValue({
      url: '/api/evaluations/meetings/meet-n06-2/pdf',
      buffer: Buffer.from('PDF'),
    });

    const result = await useCase.execute(params);

    const normativeWarnings = result.warnings.filter((w) =>
      w.includes('ADVERTENCIA_PLAZO_NORMATIVO'),
    );
    expect(normativeWarnings.length).toBe(0);
  });

  it('(TSK-009-N06) sin advertencia normativa cuando receptionDate es undefined (omite protocolo, emite logger.warn)', async () => {
    const meetingDate = new Date('2026-10-15T14:00:00.000Z');
    const params = {
      sessionType: SessionType.ORDINARIA,
      meetingDate,
      protocolVersionIds: [137],
    };

    repositoryMock.findNormativeDeadlineInputs.mockResolvedValueOnce([
      {
        protocolVersionId: 137,
        protocolCode: 'PROT-SIN-RECEPCION',
        reviewType: 'EXPEDITA',
        receptionDate: undefined,
      },
    ]);

    const savedEntity: MeetingEntity = {
      id: 'meet-n06-3',
      numeroConvocatoria: '052-2026',
      anioLectivo: 2026,
      tipoSession: SessionType.ORDINARIA,
      fechaReunion: meetingDate,
      fechaEntregaEvaluacion: new Date('2026-10-19T17:00:00.000Z'),
      estado: ConvocatoriaStatus.PROGRAMADA,
    };

    repositoryMock.saveMeetingWithAtomicNumber.mockResolvedValue(savedEntity);
    pdfGeneratorMock.generateAgendaPdf.mockResolvedValue({
      url: '/api/evaluations/meetings/meet-n06-3/pdf',
      buffer: Buffer.from('PDF'),
    });

    const result = await useCase.execute(params);

    const normativeWarnings = result.warnings.filter((w) =>
      w.includes('ADVERTENCIA_PLAZO_NORMATIVO'),
    );
    expect(normativeWarnings.length).toBe(0);
    expect(
      result.warnings.filter((w) => w.includes('ADVERTENCIA_PLAZO_REVISION'))
        .length,
    ).toBe(0);
  });

  describe('TSK-002-N57: solo se agendan versiones con el plazo de evaluación vencido (RF-12.7 c.2)', () => {
    const params = {
      sessionType: SessionType.ORDINARIA,
      meetingDate: new Date('2026-12-03T14:00:00.000Z'),
      protocolVersionIds: [137, 138],
    };
    // 30/11/2026 23:59:59.999 en Ecuador
    const reviewDeadline = new Date('2026-12-01T04:59:59.999Z');

    it('N57-U-01: plazo sin vencer → 409 PLAZO_EVALUACION_NO_VENCIDO con la fecha dd/mm/aaaa y no guarda', async () => {
      repositoryMock.findVersionsWithReviewDeadlinePending.mockResolvedValueOnce(
        [
          {
            protocolVersionId: 137,
            protocolCode: 'CEISH-2026-137',
            hasActiveAssignments: true,
            reviewDeadline,
          },
        ],
      );

      const error = await useCase.execute(params).catch((e: unknown) => e);

      expect(error).toBeInstanceOf(ConflictException);
      expect((error as ConflictException).message).toBe(
        'PLAZO_EVALUACION_NO_VENCIDO: El plazo de evaluación de los pares vence el 30/11/2026 (hora de Ecuador); el protocolo CEISH-2026-137 se podrá agendar desde el día siguiente.',
      );
      expect(
        repositoryMock.findVersionsWithReviewDeadlinePending,
      ).toHaveBeenCalledWith([137, 138]);
      expect(repositoryMock.saveMeetingWithAtomicNumber).not.toHaveBeenCalled();
    });

    it('N57-U-02: varias versiones → una línea por protocolo (sin asignaciones activas y sin fecha límite)', async () => {
      repositoryMock.findVersionsWithReviewDeadlinePending.mockResolvedValueOnce(
        [
          {
            protocolVersionId: 137,
            protocolCode: 'CEISH-2026-137',
            hasActiveAssignments: true,
            reviewDeadline,
          },
          {
            protocolVersionId: 138,
            protocolCode: '138',
            hasActiveAssignments: false,
            reviewDeadline: null,
          },
          {
            protocolVersionId: 139,
            protocolCode: 'CEISH-2026-139',
            hasActiveAssignments: true,
            reviewDeadline: null,
          },
        ],
      );

      const error = await useCase.execute(params).catch((e: unknown) => e);

      expect(error).toBeInstanceOf(ConflictException);
      expect((error as ConflictException).message.split('\n')).toEqual([
        'PLAZO_EVALUACION_NO_VENCIDO: El plazo de evaluación de los pares vence el 30/11/2026 (hora de Ecuador); el protocolo CEISH-2026-137 se podrá agendar desde el día siguiente.',
        'El protocolo 138 no tiene evaluadores asignados; no se puede agendar.',
        'El protocolo CEISH-2026-139 no tiene fecha límite del plazo de evaluación; no se puede agendar.',
      ]);
      expect(repositoryMock.saveMeetingWithAtomicNumber).not.toHaveBeenCalled();
    });

    it('N57-U-03: todas vencidas → guarda y no trae ADVERTENCIA_PLAZO_REVISION', async () => {
      repositoryMock.saveMeetingWithAtomicNumber.mockResolvedValue({
        id: 'meet-n57',
        numeroConvocatoria: '090-2026',
        anioLectivo: 2026,
        tipoSession: SessionType.ORDINARIA,
        fechaReunion: params.meetingDate,
        fechaEntregaEvaluacion: new Date('2026-12-07T17:00:00.000Z'),
        estado: ConvocatoriaStatus.PROGRAMADA,
      });

      const result = await useCase.execute(params);

      expect(result.meetingNumber).toBe('090-2026');
      expect(
        result.warnings.filter((w) => w.includes('ADVERTENCIA_PLAZO_REVISION')),
      ).toEqual([]);
      expect(repositoryMock.saveMeetingWithAtomicNumber).toHaveBeenCalled();
    });
  });

  describe('TSK-015-N28-6c-3: piso de 2 y composición en versiones mayores que 1 (spec-003 RF-14.15)', () => {
    const params = {
      sessionType: SessionType.ORDINARIA,
      meetingDate: new Date('2026-12-03T14:00:00.000Z'),
      protocolVersionIds: [201, 202],
    };
    const grupo = (
      protocolVersionId: number,
      profileNames: Array<string | null>,
      versionNumber = 2,
    ) => ({
      protocolVersionId,
      protocolCode: `CEISH-${protocolVersionId}`,
      versionNumber,
      profileNames,
    });
    const piso = (code: string, k: number): string =>
      `El protocolo ${code} (versión 2) tiene ${k} evaluador(es) con asignación vigente; se requieren al menos 2 para agendarlo.`;
    const composicion = (code: string, falta: string): string =>
      `El protocolo ${code} (versión 2) no cumple la composición de evaluadores: ${falta}.`;
    const guarda = (): void => {
      repositoryMock.saveMeetingWithAtomicNumber.mockResolvedValue({
        id: 'meet-6c3',
        numeroConvocatoria: '091-2026',
        anioLectivo: 2026,
        tipoSession: SessionType.ORDINARIA,
        fechaReunion: params.meetingDate,
        fechaEntregaEvaluacion: new Date('2026-12-07T17:00:00.000Z'),
        estado: ConvocatoriaStatus.PROGRAMADA,
      });
    };
    const rechazo = async (): Promise<ConflictException> => {
      const error = await useCase.execute(params).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ConflictException);
      expect(repositoryMock.saveMeetingWithAtomicNumber).not.toHaveBeenCalled();
      return error as ConflictException;
    };

    it('6c3-U-01: pide los grupos de todas las versiones del orden del día', async () => {
      guarda();

      await useCase.execute(params);

      expect(
        repositoryMock.findEvaluatorGroupsForVersions,
      ).toHaveBeenCalledWith([201, 202]);
    });

    it('6c3-U-02: 0 asignaciones en 6/7 → 409 con el piso y la composición, sin guardar', async () => {
      repositoryMock.findEvaluatorGroupsForVersions.mockResolvedValueOnce([
        grupo(201, []),
      ]);

      const error = await rechazo();

      expect(error.message).toBe(
        `GRUPO_EVALUADORES_INCOMPLETO: ${piso('CEISH-201', 0)} ${composicion('CEISH-201', 'falta Sociedad civil')}`,
      );
    });

    it('6c3-U-03: 1 asignación de Sociedad civil → 409 por el piso y porque falta quien no lo sea', async () => {
      repositoryMock.findEvaluatorGroupsForVersions.mockResolvedValueOnce([
        grupo(201, ['Sociedad civil']),
      ]);

      const error = await rechazo();

      expect(error.message).toBe(
        `GRUPO_EVALUADORES_INCOMPLETO: ${piso('CEISH-201', 1)} ${composicion('CEISH-201', 'falta una persona que no sea de Sociedad civil')}`,
      );
    });

    it('6c3-U-04: 1 asignación que no es de Sociedad civil → 409 por el piso y por Sociedad civil', async () => {
      repositoryMock.findEvaluatorGroupsForVersions.mockResolvedValueOnce([
        grupo(201, ['Jurídico']),
      ]);

      const error = await rechazo();

      expect(error.message).toBe(
        `GRUPO_EVALUADORES_INCOMPLETO: ${piso('CEISH-201', 1)} ${composicion('CEISH-201', 'falta Sociedad civil')}`,
      );
    });

    it('6c3-U-05: 2 asignaciones válidas (Sociedad civil y otra) → agenda', async () => {
      guarda();
      repositoryMock.findEvaluatorGroupsForVersions.mockResolvedValueOnce([
        grupo(201, ['Jurídico', 'Sociedad civil']),
      ]);

      const result = await useCase.execute(params);

      expect(result.meetingNumber).toBe('091-2026');
      expect(repositoryMock.saveMeetingWithAtomicNumber).toHaveBeenCalled();
    });

    it('6c3-U-06: 2 asignaciones sin Sociedad civil → 409 solo por la composición', async () => {
      repositoryMock.findEvaluatorGroupsForVersions.mockResolvedValueOnce([
        grupo(201, ['Jurídico', 'Metodológico']),
      ]);

      const error = await rechazo();

      expect(error.message).toBe(
        `GRUPO_EVALUADORES_INCOMPLETO: ${composicion('CEISH-201', 'falta Sociedad civil')}`,
      );
    });

    it('6c3-U-07: una fila sin perfil cuenta como persona y no como Sociedad civil', async () => {
      guarda();
      repositoryMock.findEvaluatorGroupsForVersions.mockResolvedValueOnce([
        grupo(201, [null, 'Sociedad civil']),
      ]);

      await expect(useCase.execute(params)).resolves.toBeDefined();

      repositoryMock.saveMeetingWithAtomicNumber.mockClear();
      repositoryMock.findEvaluatorGroupsForVersions.mockResolvedValueOnce([
        grupo(201, [null, null]),
      ]);

      const error = await rechazo();

      expect(error.message).toBe(
        `GRUPO_EVALUADORES_INCOMPLETO: ${composicion('CEISH-201', 'falta Sociedad civil')}`,
      );
    });

    it('6c3-U-08: una fila sin perfil y una de Sociedad civil: el piso se cumple (2 personas)', async () => {
      guarda();
      repositoryMock.findEvaluatorGroupsForVersions.mockResolvedValueOnce([
        grupo(201, ['Sociedad civil', null]),
      ]);

      await expect(useCase.execute(params)).resolves.toBeDefined();
    });

    it('6c3-U-09: sin versiones mayores que 1 (el repositorio no devuelve la v1) → agenda', async () => {
      guarda();
      repositoryMock.findEvaluatorGroupsForVersions.mockResolvedValueOnce([]);

      await expect(useCase.execute(params)).resolves.toBeDefined();
    });

    it('6c3-U-10: el plazo va primero; con un 409 de plazo no se consultan los grupos', async () => {
      repositoryMock.findVersionsWithReviewDeadlinePending.mockResolvedValueOnce(
        [
          {
            protocolVersionId: 201,
            protocolCode: 'CEISH-201',
            hasActiveAssignments: true,
            reviewDeadline: null,
          },
        ],
      );
      repositoryMock.findEvaluatorGroupsForVersions.mockResolvedValue([
        grupo(201, []),
      ]);

      const error = await rechazo();

      expect(error.message).toBe(
        'PLAZO_EVALUACION_NO_VENCIDO: El protocolo CEISH-201 no tiene fecha límite del plazo de evaluación; no se puede agendar.',
      );
      expect(
        repositoryMock.findEvaluatorGroupsForVersions,
      ).not.toHaveBeenCalled();
    });

    it('6c3-U-11: una línea por versión; la que cumple no aparece', async () => {
      repositoryMock.findEvaluatorGroupsForVersions.mockResolvedValueOnce([
        grupo(201, ['Jurídico']),
        grupo(202, ['Jurídico', 'Sociedad civil']),
        grupo(203, ['Sociedad civil', 'Sociedad civil']),
      ]);

      const error = await rechazo();

      expect(error.message.split('\n')).toEqual([
        `GRUPO_EVALUADORES_INCOMPLETO: ${piso('CEISH-201', 1)} ${composicion('CEISH-201', 'falta Sociedad civil')}`,
        composicion(
          'CEISH-203',
          'falta una persona que no sea de Sociedad civil',
        ),
      ]);
    });

    it('6c3-U-12: el texto no promete reposición', async () => {
      repositoryMock.findEvaluatorGroupsForVersions.mockResolvedValueOnce([
        grupo(201, []),
      ]);

      const error = await rechazo();

      expect(error.message).not.toMatch(/repon|repos/i);
      expect(error.message).not.toContain('La asignación debe incluir');
    });
  });

  describe('TSK-009-N08: notificación por correo con PDF (fire-and-forget)', () => {
    const buildSavedEntity = (id = 'meet-n08'): MeetingEntity => ({
      id,
      numeroConvocatoria: '070-2026',
      anioLectivo: 2026,
      tipoSession: SessionType.ORDINARIA,
      fechaReunion: new Date('2026-11-05T14:00:00.000Z'),
      fechaEntregaEvaluacion: new Date('2026-11-07T17:00:00.000Z'),
      estado: ConvocatoriaStatus.PROGRAMADA,
    });

    const baseParams = {
      sessionType: SessionType.ORDINARIA,
      meetingDate: new Date('2026-11-05T14:00:00.000Z'),
      protocolVersionIds: [99],
    };

    it('(a) éxito: sendCallNotification se invoca una vez por miembro con el buffer correcto', async () => {
      repositoryMock.saveMeetingWithAtomicNumber.mockResolvedValue(
        buildSavedEntity(),
      );
      const pdfBuffer = Buffer.from('MOCK-PDF');
      pdfGeneratorMock.generateAgendaPdf.mockResolvedValue({
        url: '/api/evaluations/meetings/meet-n08/pdf',
        buffer: pdfBuffer,
      });
      userRepoMock.findByRoleCodes.mockResolvedValue([
        {
          id: 10,
          fullName: 'Eva Luador',
          institutionalEmail: 'eva@espoch.edu.ec',
          roleCodes: ['EVALUADOR'],
        },
        {
          id: 20,
          fullName: 'Pres CEISH',
          institutionalEmail: 'pres@espoch.edu.ec',
          roleCodes: ['EVALUADOR'],
        },
      ]);

      await useCase.execute(baseParams);
      await flushAsync();

      expect(emailServiceMock.sendCallNotification).toHaveBeenCalledTimes(2);
      // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
      const firstCall = (emailServiceMock.sendCallNotification as jest.Mock)
        .mock.calls[0];
      // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
      expect(firstCall[6]).toBe(pdfBuffer);
    });

    it('(b) falla de PDF: use case devuelve resultado sin lanzar, correo no enviado', async () => {
      repositoryMock.saveMeetingWithAtomicNumber.mockResolvedValue(
        buildSavedEntity('meet-n08-b'),
      );
      pdfGeneratorMock.generateAgendaPdf.mockRejectedValue(
        new Error('PDF error'),
      );

      const result = await useCase.execute(baseParams);
      await flushAsync();

      expect(result.id).toBe('meet-n08-b');
      expect(emailServiceMock.sendCallNotification).not.toHaveBeenCalled();
    });

    it('(c) falla de correo de un miembro: no revierte, los demás miembros reciben', async () => {
      repositoryMock.saveMeetingWithAtomicNumber.mockResolvedValue(
        buildSavedEntity('meet-n08-c'),
      );
      pdfGeneratorMock.generateAgendaPdf.mockResolvedValue({
        url: '/api/evaluations/meetings/meet-n08-c/pdf',
        buffer: Buffer.from('PDF'),
      });
      userRepoMock.findByRoleCodes.mockResolvedValue([
        {
          id: 10,
          fullName: 'Falla',
          institutionalEmail: 'falla@espoch.edu.ec',
          roleCodes: ['EVALUADOR'],
        },
        {
          id: 20,
          fullName: 'OK',
          institutionalEmail: 'ok@espoch.edu.ec',
          roleCodes: ['EVALUADOR'],
        },
      ]);
      (emailServiceMock.sendCallNotification as jest.Mock)
        .mockRejectedValueOnce(new Error('SMTP error'))
        .mockResolvedValueOnce(undefined);

      await expect(useCase.execute(baseParams)).resolves.not.toThrow();
      await flushAsync();

      expect(emailServiceMock.sendCallNotification).toHaveBeenCalledTimes(2);
    });

    it('(d) sin miembros activos: use case no lanza, correo no enviado', async () => {
      repositoryMock.saveMeetingWithAtomicNumber.mockResolvedValue(
        buildSavedEntity('meet-n08-d'),
      );
      pdfGeneratorMock.generateAgendaPdf.mockResolvedValue({
        url: '/api/evaluations/meetings/meet-n08-d/pdf',
        buffer: Buffer.from('PDF'),
      });
      userRepoMock.findByRoleCodes.mockResolvedValue([]);

      await expect(useCase.execute(baseParams)).resolves.not.toThrow();
      await flushAsync();

      expect(emailServiceMock.sendCallNotification).not.toHaveBeenCalled();
    });

    it('(e) orden: saveMeetingWithAtomicNumber antes que generateAgendaPdf antes que sendCallNotification', async () => {
      const callOrder: string[] = [];
      repositoryMock.saveMeetingWithAtomicNumber.mockImplementation(() => {
        callOrder.push('save');
        return Promise.resolve(buildSavedEntity('meet-n08-e'));
      });
      pdfGeneratorMock.generateAgendaPdf.mockImplementation(() => {
        callOrder.push('pdf');
        return Promise.resolve({ url: '/pdf/e', buffer: Buffer.from('PDF') });
      });
      userRepoMock.findByRoleCodes.mockResolvedValue([
        {
          id: 1,
          fullName: 'Miembro',
          institutionalEmail: 'miembro@espoch.edu.ec',
          roleCodes: ['EVALUADOR'],
        },
      ]);
      (emailServiceMock.sendCallNotification as jest.Mock).mockImplementation(
        () => {
          callOrder.push('email');
          return Promise.resolve();
        },
      );

      await useCase.execute(baseParams);
      await flushAsync();

      expect(callOrder[0]).toBe('save');
      expect(callOrder[1]).toBe('pdf');
      expect(callOrder[2]).toBe('email');
    });
  });

  // ── TSK-002-N41 ────────────────────────────────────────────────────────────
  describe('TSK-002-N41: notifyAssignedEvaluatorsAsync al crear convocatoria', () => {
    const baseParams = {
      sessionType: SessionType.ORDINARIA,
      meetingDate: new Date('2027-01-15T09:00:00.000Z'),
      evalSubmissionDeadline: new Date('2027-01-20T22:00:00.000Z'),
      protocolVersionIds: [137],
    };
    const savedEntity: MeetingEntity = {
      id: 'meet-n41',
      numeroConvocatoria: '001-2027',
      anioLectivo: 2027,
      tipoSession: SessionType.ORDINARIA,
      fechaReunion: baseParams.meetingDate,
      fechaEntregaEvaluacion: baseParams.evalSubmissionDeadline,
      estado: ConvocatoriaStatus.PROGRAMADA,
    };

    beforeEach(() => {
      repositoryMock.saveMeetingWithAtomicNumber.mockResolvedValue(savedEntity);
    });

    it('N41-U-03: findAssignedEvaluatorsForVersions se invoca con los versionIds de la reunión creada', async () => {
      repositoryMock.findAssignedEvaluatorsForVersions.mockResolvedValue([]);

      await useCase.execute(baseParams);
      await flushAsync();

      expect(
        repositoryMock.findAssignedEvaluatorsForVersions,
      ).toHaveBeenCalledWith([137]);
    });

    it('TSK-009-N29: el correo consulta sin estados (solo ASIGNADO por defecto)', async () => {
      await useCase.execute(baseParams);
      await flushAsync();

      expect(
        repositoryMock.findAssignedEvaluatorsForVersions.mock.calls,
      ).toEqual([[[137]]]);
    });

    it('N41-U-05 reescrito: evaluatorEmitter.emit se invoca DESPUÉS de saveMeetingWithAtomicNumber (orden N41 — deferred)', async () => {
      const callOrder: string[] = [];

      let resolveSave!: (val: MeetingEntity) => void;
      const saveDeferred = new Promise<MeetingEntity>((res) => {
        resolveSave = res;
      });

      repositoryMock.saveMeetingWithAtomicNumber.mockImplementation(
        () => saveDeferred,
      );
      repositoryMock.findAssignedEvaluatorsForVersions.mockImplementation(
        () => {
          callOrder.push('query');
          return Promise.resolve([
            {
              assignmentId: 77,
              evaluatorId: 901,
              protocolId: 10,
              evaluatorProfile: 'Salud',
              isAssignedForAnnex10: true,
              evaluatorEmail: 'salud@test.com',
              evaluatorFullName: 'Dr. Salud',
              protocolCode: 'CEISH-001',
            },
          ]);
        },
      );
      evaluatorEmitterMock.emit.mockImplementation(() => {
        callOrder.push('emit');
      });

      const executePromise = useCase.execute(baseParams);
      await flushAsync();
      // Con código correcto: notify aún no fue llamado (save no resolvió)
      expect(
        repositoryMock.findAssignedEvaluatorsForVersions,
      ).not.toHaveBeenCalled();
      expect(evaluatorEmitterMock.emit).not.toHaveBeenCalled();

      callOrder.push('save');
      resolveSave(savedEntity);
      await executePromise;
      await flushAsync();

      expect(
        repositoryMock.findAssignedEvaluatorsForVersions,
      ).toHaveBeenCalled();
      expect(evaluatorEmitterMock.emit).toHaveBeenCalled();
      expect(callOrder).toEqual(['save', 'query', 'emit']);
    });

    it('N41-U-06: error en evaluatorEmitter.emit no revierte el execute (fire-and-forget resiliente)', async () => {
      repositoryMock.saveMeetingWithAtomicNumber.mockResolvedValue(savedEntity);
      repositoryMock.findAssignedEvaluatorsForVersions.mockResolvedValue([
        {
          assignmentId: 88,
          evaluatorId: 901,
          protocolId: 10,
          evaluatorProfile: 'Salud',
          isAssignedForAnnex10: true,
          evaluatorEmail: 'salud@test.com',
          evaluatorFullName: 'Dr. Salud',
          protocolCode: 'CEISH-001',
        },
      ]);
      evaluatorEmitterMock.emit.mockImplementation(() => {
        throw new Error('SMTP fallo');
      });

      const result = await useCase.execute(baseParams);
      await flushAsync();

      expect(result.id).toBe('meet-n41');
      expect(evaluatorEmitterMock.emit).toHaveBeenCalled();
    });

    it('N41-U-07: protocolVersionIds vacío → BadRequestException (ORDEN_DEL_DIA_VACIO); findAssignedEvaluatorsForVersions y emit NO se invocan', async () => {
      const emptyParams = {
        sessionType: SessionType.ORDINARIA,
        meetingDate: new Date('2027-01-15T09:00:00.000Z'),
        evalSubmissionDeadline: new Date('2027-01-20T22:00:00.000Z'),
        protocolVersionIds: [] as number[],
        followUpReportIds: [] as number[],
      };

      await expect(useCase.execute(emptyParams)).rejects.toThrow(
        BadRequestException,
      );
      await expect(useCase.execute(emptyParams)).rejects.toThrow(
        'ORDEN_DEL_DIA_VACIO',
      );
      expect(
        repositoryMock.findAssignedEvaluatorsForVersions,
      ).not.toHaveBeenCalled();
      expect(evaluatorEmitterMock.emit).not.toHaveBeenCalled();
    });

    it('N41-U-04: evaluatorEmitter.emit se invoca para cada evaluador ASSIGNED encontrado', async () => {
      repositoryMock.findAssignedEvaluatorsForVersions.mockResolvedValue([
        {
          assignmentId: 1,
          evaluatorId: 901,
          protocolId: 10,
          evaluatorEmail: 'salud@test.com',
          evaluatorFullName: 'Dr. Salud',
          protocolCode: 'CEISH-001',
          evaluatorProfile: 'Salud',
          isAssignedForAnnex10: true,
        },
        {
          assignmentId: 2,
          evaluatorId: 902,
          protocolId: 10,
          evaluatorEmail: 'metodologo@test.com',
          evaluatorFullName: 'Dra. Metodologa',
          protocolCode: 'CEISH-001',
          evaluatorProfile: 'Metodológico',
          isAssignedForAnnex10: false,
        },
        {
          assignmentId: 3,
          evaluatorId: 903,
          protocolId: 10,
          evaluatorEmail: 'juridico@test.com',
          evaluatorFullName: 'Abg. Juridico',
          protocolCode: 'CEISH-001',
          evaluatorProfile: 'Jurídico',
          isAssignedForAnnex10: false,
        },
        {
          assignmentId: 4,
          evaluatorId: 904,
          protocolId: 10,
          evaluatorEmail: 'lego@test.com',
          evaluatorFullName: 'Lic. Lego',
          protocolCode: 'CEISH-001',
          evaluatorProfile: 'Sociedad Civil',
          isAssignedForAnnex10: false,
        },
      ]);

      const result = await useCase.execute(baseParams);
      await flushAsync();

      // La reunión se crea correctamente
      expect(result.id).toBe('meet-n41');

      // N41: emit se dispara 4 veces (una por evaluador ASSIGNED)
      expect(evaluatorEmitterMock.emit).toHaveBeenCalledTimes(4);
      expect(evaluatorEmitterMock.emit).toHaveBeenCalledWith(
        'evaluator.assigned',
        expect.objectContaining({
          assignmentId: '1',
          evaluatorEmail: 'salud@test.com',
          protocolCode: 'CEISH-001',
          // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
          deadlineDate: expect.any(String),
        }),
      );
    });
  });
});
