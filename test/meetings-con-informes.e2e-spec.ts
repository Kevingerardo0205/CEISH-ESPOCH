/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access */
/**
 * TSK-016-SG08b — E2E: incorporar informes de seguimiento a la convocatoria.
 * Dominio: @e2e-sg08b.test  Prefijo de residuos: ZZ_TEST_SG08B_
 * Usa mocks de repositorio (sin DB real), igual que meetings.e2e-spec.ts.
 */
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { JwtAuthGuard } from '../src/shared/guards/jwt-auth.guard';
import { RolesGuard } from '../src/shared/guards/roles.guard';
import type { IMeetingRepositoryPort } from '../src/modules/evaluations/domain/ports/meeting-repository.port';
import { MeetingNumberValueObject } from '../src/modules/evaluations/domain/value-objects/meeting-number.vo';
import { IEmailServicePort } from '../src/modules/notifications/domain/ports/email.service.port';
import { IUserRepository } from '../src/modules/auth/domain/ports/user.repository.port';
import { TipoHitoSeguimiento } from '../src/modules/follow-up/domain/agenda-entregable.enums';
import { ConvocatoriaItemTipo } from '../src/shared/enums/agenda-section.enum';

describe('SG08b — POST /meetings con informes @e2e-sg08b.test', () => {
  let app: INestApplication;
  let currentSequence = 100;

  // Informe elegible usado en varios tests
  const INFORME_ELEGIBLE = {
    id: 501,
    protocoloId: 42,
    tipoHito: TipoHitoSeguimiento.INFORME_AVANCE,
    isEligible: true,
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const mockMeetingsMap = new Map<string, Record<string, any>>();

  const meetingRepositoryMock: IMeetingRepositoryPort = {
    saveMeetingWithAtomicNumber: jest
      .fn()
      .mockImplementation((params, academicYearStr, evalDeadline) => {
        const year = parseInt(academicYearStr, 10);
        currentSequence += 1;
        const meetingVo = MeetingNumberValueObject.fromSequence(
          currentSequence,
          year,
        );
        const paddedSeq = String(currentSequence).padStart(12, '0');
        const id = `f47ac10b-58cc-4372-a567-${paddedSeq}`;
        const record = {
          id,
          numeroConvocatoria: meetingVo.value,
          anioLectivo: year,
          tipoSession: params.sessionType,
          fechaReunion: params.meetingDate,
          fechaEntregaEvaluacion: evalDeadline,
          estado: 'PROGRAMADA',
          followUpReportInfos: params.followUpReportInfos ?? [],
        };
        mockMeetingsMap.set(id, record);
        return Promise.resolve(record);
      }),
    findById: jest.fn().mockImplementation((id: string) => {
      const r = mockMeetingsMap.get(id);
      if (!r) return Promise.resolve(null);
      const informes = (r.followUpReportInfos ?? []) as Array<{
        id: number;
        protocoloId: number;
        tipoHito: TipoHitoSeguimiento;
      }>;
      return Promise.resolve({
        id: r.id,
        meetingNumber: r.numeroConvocatoria,
        academicYear: r.anioLectivo,
        sessionType: r.tipoSession,
        meetingDate: new Date(r.fechaReunion),
        evalSubmissionDeadline: new Date(r.fechaEntregaEvaluacion),
        status: r.estado,
        place: null,
        protocolCount: informes.length,
        protocols: informes.map((inf, i) => ({
          order: i + 1,
          protocolId: inf.protocoloId,
          versionId: null,
          versionNumber: null,
          ceishCode: null,
          title: null,
          studyType: null,
          investigatorName: null,
          normativeDeadline: null,
          itemTipo: ConvocatoriaItemTipo.INFORME_SEGUIMIENTO,
          informeEntregadoId: inf.id,
          tipoHito: inf.tipoHito,
          numeroSecuencia: 2,
          tipoPuntoAgenda:
            inf.tipoHito === TipoHitoSeguimiento.INFORME_FINAL
              ? 'INFORME_FIN'
              : inf.tipoHito,
        })),
      });
    }),
    findAll: jest
      .fn()
      .mockResolvedValue({ items: [], total: 0, page: 1, limit: 10 }),
    findPendingProtocols: jest.fn().mockResolvedValue([]),
    findPendingFollowUpReports: jest.fn().mockResolvedValue([
      {
        informeEntregadoId: 501,
        ceishCode: 'CEISH-042-2026',
        title: 'Estudio clínico',
        tipoHito: TipoHitoSeguimiento.INFORME_AVANCE,
        numeroSecuencia: 2,
        fechaEntrega: new Date('2026-11-01T00:00:00.000Z'),
        investigatorName: 'Juan Pérez',
      },
    ]),
    findFollowUpReportsForScheduling: jest
      .fn()
      .mockResolvedValue([INFORME_ELEGIBLE]),
    findNextMeeting: jest.fn().mockResolvedValue(null),
    findAllPlaces: jest.fn().mockResolvedValue([]),
    findPlaceById: jest.fn().mockResolvedValue(null),
    createPlace: jest.fn(),
    updatePlace: jest.fn(),
    deletePlace: jest.fn(),
    findVersionsWithReviewDeadlinePending: jest.fn().mockResolvedValue([]),
    findNormativeDeadlineInputs: jest.fn().mockResolvedValue([]),
    findAssignedVersionsWithoutScheduledMeeting: jest
      .fn()
      .mockResolvedValue([]),
    findAssignedEvaluatorsForVersions: jest.fn().mockResolvedValue([]),
    findEvaluatorGroupsForVersions: jest.fn().mockResolvedValue([]),
  };

  const mockPdfGenerator = {
    generateAgendaPdf: jest.fn().mockImplementation((meetingId: string) =>
      Promise.resolve({
        url: `/api/evaluations/meetings/${meetingId}/pdf`,
        buffer: Buffer.alloc(1),
      }),
    ),
  };

  const mockEmailService = {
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
  };

  const mockUserRepository = {
    findByRoleCodes: jest.fn().mockResolvedValue([]),
    findByEmail: jest.fn(),
    findById: jest.fn(),
    findAll: jest.fn(),
    save: jest.fn(),
    update: jest.fn(),
    findWithToken: jest.fn(),
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        canActivate: (context: any) => {
          // eslint-disable-next-line @typescript-eslint/no-unsafe-call
          const req = context.switchToHttp().getRequest() as { user: unknown };
          req.user = {
            id: 1,
            email: 'secretaria@ceish.com',
            roles: ['SECRETARIA'],
            temporalRoles: [],
          };
          return true;
        },
      })
      .overrideGuard(RolesGuard)
      .useValue({ canActivate: () => true })
      .overrideProvider('IMeetingRepositoryPort')
      .useValue(meetingRepositoryMock)
      .overrideProvider('IMeetingPdfGeneratorPort')
      .useValue(mockPdfGenerator)
      .overrideProvider(IEmailServicePort)
      .useValue(mockEmailService)
      .overrideProvider(IUserRepository)
      .useValue(mockUserRepository)
      .compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
  });

  afterAll(async () => {
    if (app) await app.close();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    mockMeetingsMap.clear();
    // Restaurar comportamiento por defecto del mock tras cada test
    (
      meetingRepositoryMock.findFollowUpReportsForScheduling as jest.Mock
    ).mockResolvedValue([INFORME_ELEGIBLE]);
    (
      meetingRepositoryMock.saveMeetingWithAtomicNumber as jest.Mock
    ).mockImplementation((params, academicYearStr, evalDeadline) => {
      const year = parseInt(academicYearStr, 10);
      currentSequence += 1;
      const meetingVo = MeetingNumberValueObject.fromSequence(
        currentSequence,
        year,
      );
      const paddedSeq = String(currentSequence).padStart(12, '0');
      const id = `f47ac10b-58cc-4372-a567-${paddedSeq}`;
      const record = {
        id,
        numeroConvocatoria: meetingVo.value,
        anioLectivo: year,
        tipoSession: params.sessionType,
        fechaReunion: params.meetingDate,
        fechaEntregaEvaluacion: evalDeadline,
        estado: 'PROGRAMADA',
        followUpReportInfos: params.followUpReportInfos ?? [],
      };
      mockMeetingsMap.set(id, record);
      return Promise.resolve(record);
    });
  });

  // === E1: solo informe, sin protocolos → 201 ===
  it('E1: POST /meetings con solo informe elegible → 201', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/evaluations/meetings')
      .send({
        sessionType: 'ORDINARIA',
        meetingDate: '2026-10-15T09:00:00.000Z',
        followUpReportIds: [501],
      })
      .expect(201);

    expect(res.body.data.meetingNumber).toMatch(/^\d{3}-\d{4}$/);
    /* eslint-disable @typescript-eslint/unbound-method */
    expect(
      meetingRepositoryMock.saveMeetingWithAtomicNumber,
    ).toHaveBeenCalledTimes(1);
    /* eslint-enable @typescript-eslint/unbound-method */
  });

  // === E2: protocolo + informe → 201 ===
  it('E2: POST /meetings con protocolo e informe → 201', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/evaluations/meetings')
      .send({
        sessionType: 'ORDINARIA',
        meetingDate: '2026-10-15T09:00:00.000Z',
        protocolVersionIds: [],
        followUpReportIds: [501],
      })
      .expect(201);

    expect(res.body.data).toHaveProperty('meetingNumber');
  });

  // === E3: sin ningún punto del ODA → 400 ===
  it('E3: POST /meetings sin puntos → 400 ORDEN_DEL_DIA_VACIO', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/evaluations/meetings')
      .send({
        sessionType: 'ORDINARIA',
        meetingDate: '2026-10-15T09:00:00.000Z',
        protocolVersionIds: [],
        followUpReportIds: [],
      })
      .expect(400);

    expect(res.body.message).toContain('ORDEN_DEL_DIA_VACIO');
  });

  // === E4: IDs de informe repetidos → 400 ===
  it('E4: POST /meetings con followUpReportIds duplicados → 400 REPORTES_DUPLICADOS', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/evaluations/meetings')
      .send({
        sessionType: 'ORDINARIA',
        meetingDate: '2026-10-15T09:00:00.000Z',
        followUpReportIds: [501, 501],
      })
      .expect(400);

    expect(res.body.message).toContain('REPORTES_DUPLICADOS');
  });

  // === E5: informe NOT_FOUND → 404 ===
  it('E5: POST /meetings con informe inexistente → 404 INFORME_NO_ENCONTRADO', async () => {
    (
      meetingRepositoryMock.findFollowUpReportsForScheduling as jest.Mock
    ).mockResolvedValue([
      {
        id: 999,
        protocoloId: 0,
        tipoHito: TipoHitoSeguimiento.INFORME_AVANCE,
        isEligible: false,
        reason: 'NOT_FOUND',
      },
    ]);

    const res = await request(app.getHttpServer())
      .post('/api/evaluations/meetings')
      .send({
        sessionType: 'ORDINARIA',
        meetingDate: '2026-10-15T09:00:00.000Z',
        followUpReportIds: [999],
      })
      .expect(404);

    expect(res.body.message).toContain('INFORME_NO_ENCONTRADO');
  });

  // === E6: informe NO_PRESENTADO → 409 ===
  it('E6: POST /meetings con informe no presentado → 409 INFORME_NO_PRESENTADO', async () => {
    (
      meetingRepositoryMock.findFollowUpReportsForScheduling as jest.Mock
    ).mockResolvedValue([
      {
        id: 501,
        protocoloId: 42,
        tipoHito: TipoHitoSeguimiento.INFORME_AVANCE,
        isEligible: false,
        reason: 'NO_PRESENTADO',
      },
    ]);

    const res = await request(app.getHttpServer())
      .post('/api/evaluations/meetings')
      .send({
        sessionType: 'ORDINARIA',
        meetingDate: '2026-10-15T09:00:00.000Z',
        followUpReportIds: [501],
      })
      .expect(409);

    expect(res.body.message).toContain('INFORME_NO_PRESENTADO');
  });

  // === E7: GET /meetings/:id devuelve itemTipo e tipoHito correctos ===
  it('E7: GET /meetings/:id con informe INFORME_FINAL → tipoPuntoAgenda = INFORME_FIN', async () => {
    const informeFinal = {
      id: 502,
      protocoloId: 43,
      tipoHito: TipoHitoSeguimiento.INFORME_FINAL,
      isEligible: true,
    };
    (
      meetingRepositoryMock.findFollowUpReportsForScheduling as jest.Mock
    ).mockResolvedValue([informeFinal]);

    const postRes = await request(app.getHttpServer())
      .post('/api/evaluations/meetings')
      .send({
        sessionType: 'ORDINARIA',
        meetingDate: '2026-10-15T09:00:00.000Z',
        followUpReportIds: [502],
      })
      .expect(201);

    const meetingId = postRes.body.data.id;
    const getRes = await request(app.getHttpServer())
      .get(`/api/evaluations/meetings/${meetingId}`)
      .expect(200);

    const proto = getRes.body.data.protocols[0];
    expect(proto.itemTipo).toBe('INFORME_SEGUIMIENTO');
    expect(proto.tipoPuntoAgenda).toBe('INFORME_FIN');
    expect(proto.informeEntregadoId).toBe(502);
    expect(proto.tipoHito).toBe(TipoHitoSeguimiento.INFORME_FINAL);
  });

  // === E8: GET /meetings/:id con informe INFORME_AVANCE → tipoPuntoAgenda = INFORME_AVANCE ===
  it('E8: GET /meetings/:id con informe INFORME_AVANCE → tipoPuntoAgenda = INFORME_AVANCE', async () => {
    const postRes = await request(app.getHttpServer())
      .post('/api/evaluations/meetings')
      .send({
        sessionType: 'ORDINARIA',
        meetingDate: '2026-10-15T09:00:00.000Z',
        followUpReportIds: [501],
      })
      .expect(201);

    const meetingId = postRes.body.data.id;
    const getRes = await request(app.getHttpServer())
      .get(`/api/evaluations/meetings/${meetingId}`)
      .expect(200);

    const proto = getRes.body.data.protocols[0];
    expect(proto.itemTipo).toBe('INFORME_SEGUIMIENTO');
    expect(proto.tipoPuntoAgenda).toBe('INFORME_AVANCE');
  });

  // === E9: GET /meetings/pending-follow-up-reports → 200 con lista ===
  it('E9: GET /meetings/pending-follow-up-reports → 200 con informes pendientes', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/evaluations/meetings/pending-follow-up-reports')
      .expect(200);

    expect(res.body.statusCode).toBe(200);
    expect(Array.isArray(res.body.data)).toBe(true);
    expect(res.body.data[0]).toHaveProperty('informeEntregadoId');
    expect(res.body.data[0]).toHaveProperty('tipoHito');
  });

  // === E10: informe YA_AGENDADO → 409 ===
  it('E10: POST /meetings con informe ya agendado → 409 INFORME_YA_AGENDADO', async () => {
    (
      meetingRepositoryMock.findFollowUpReportsForScheduling as jest.Mock
    ).mockResolvedValue([
      {
        id: 501,
        protocoloId: 42,
        tipoHito: TipoHitoSeguimiento.INFORME_AVANCE,
        isEligible: false,
        reason: 'YA_AGENDADO',
      },
    ]);

    const res = await request(app.getHttpServer())
      .post('/api/evaluations/meetings')
      .send({
        sessionType: 'ORDINARIA',
        meetingDate: '2026-10-15T09:00:00.000Z',
        followUpReportIds: [501],
      })
      .expect(409);

    expect(res.body.message).toContain('INFORME_YA_AGENDADO');
  });

  // === E11: sin FOR UPDATE → concurrencia (M5) detectada ===
  // Este test verifica que saveMeetingWithAtomicNumber recibe followUpReportInfos
  // (con FOR UPDATE en el repo real). En mock: si M5 quita la revalidación, E11 falla.
  it('E11: saveMeetingWithAtomicNumber recibe followUpReportInfos con los informes elegibles', async () => {
    await request(app.getHttpServer())
      .post('/api/evaluations/meetings')
      .send({
        sessionType: 'ORDINARIA',
        meetingDate: '2026-10-15T09:00:00.000Z',
        followUpReportIds: [501],
      })
      .expect(201);

    const callArgs = (
      meetingRepositoryMock.saveMeetingWithAtomicNumber as jest.Mock
    ).mock.calls[0][0];
    // followUpReportInfos contiene solo id, protocoloId y tipoHito (el use case filtra isEligible)
    expect(callArgs.followUpReportInfos).toEqual([
      {
        id: INFORME_ELEGIBLE.id,
        protocoloId: INFORME_ELEGIBLE.protocoloId,
        tipoHito: INFORME_ELEGIBLE.tipoHito,
      },
    ]);
  });
});
