/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument */
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
/**
 * Pruebas unitarias TSK-002-N06: isUrgent solo cuando existe fecha_limite (RF-09.1).
 */
import { Test, TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { getRepositoryToken } from '@nestjs/typeorm';
import { EvaluationsService } from './evaluations.service';
import { IEvaluationRepository } from '../../domain/ports/evaluation.repository.port';
import { IProtocolRepository } from '../../../protocols/domain/ports/protocol.repository.port';
import { ProtocolDeadlineService } from '../../../protocols/application/services/protocol-deadline.service';
import { IEmailServicePort } from '../../../notifications/domain/ports/email.service.port';
import { ConflictOfInterestService } from './conflict-of-interest.service';
import { PdfGeneratorService } from '../../../../shared/utils/pdf-generator.service';
import { DocxGeneratorService } from '../../../../shared/utils/docx-generator.service';
import { IStorageService } from '../../../../shared/storage/domain/ports/storage.service.port';
import { EvaluationAssignmentOrmEntity } from '../../infrastructure/database/evaluation-assignment.entity.orm';
import { RiskProposalOrmEntity } from '../../infrastructure/database/entities/risk-proposal.orm-entity';
import { PeerRiskAssignmentOrmEntity } from '../../infrastructure/database/peer-assignment.entity.orm';
import { RiskLevelOrmEntity } from '../../../protocols/infrastructure/database/risk-level.entity.orm';
import { ProtocolOrmEntity } from '../../../protocols/infrastructure/database/protocol.entity.orm';
import { UserOrmEntity } from '../../../auth/infrastructure/database/user.entity.orm';
import { InvestigatorProfileOrmEntity } from '../../../auth/infrastructure/database/investigator-profile.entity.orm';
import { EvaluatorProfileUserOrmEntity } from '../../infrastructure/database/evaluator-profile-user.entity.orm';
import { ConvocatoriaProtocoloOrmEntity } from '../../infrastructure/database/entities/convocatoria-protocolo.orm-entity';
import { AssignmentStatus } from '../../domain/enums/assignment-status.enum';
import {
  SystemParamsService,
  SystemParamKey,
  SYSTEM_PARAM_FALLBACKS,
} from '../../../sistema/application/services/system-params.service';

/** Transacción opaca de runInTransaction. */
const TX = { tx: true };

describe('EvaluationsService.getMyAssignments — isUrgent (TSK-002-N06, RF-09.1)', () => {
  let service: EvaluationsService;
  let mockFindAssignments: jest.Mock;

  // NOW: 2026-10-15 12:00 ECT (17:00 UTC)
  const NOW = new Date('2026-10-15T17:00:00.000Z');

  beforeAll(async () => {
    mockFindAssignments = jest.fn();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        EvaluationsService,
        {
          provide: IEvaluationRepository,
          useValue: {
            findAssignmentsByEvaluatorId: mockFindAssignments,
            // N42: todas las versiones son activas por defecto en estos tests de urgencia
            filterVersionIdsInActiveConvocatoria: jest
              .fn()
              .mockResolvedValue([1]),
          },
        },
        { provide: IProtocolRepository, useValue: {} },
        { provide: ProtocolDeadlineService, useValue: {} },
        { provide: IEmailServicePort, useValue: {} },
        { provide: ConflictOfInterestService, useValue: {} },
        {
          provide: getRepositoryToken(EvaluationAssignmentOrmEntity),
          useValue: {},
        },
        { provide: getRepositoryToken(RiskProposalOrmEntity), useValue: {} },
        {
          provide: getRepositoryToken(PeerRiskAssignmentOrmEntity),
          useValue: {},
        },
        { provide: getRepositoryToken(RiskLevelOrmEntity), useValue: {} },
        { provide: getRepositoryToken(ProtocolOrmEntity), useValue: {} },
        { provide: getRepositoryToken(UserOrmEntity), useValue: {} },
        {
          provide: getRepositoryToken(InvestigatorProfileOrmEntity),
          useValue: {},
        },
        {
          provide: getRepositoryToken(EvaluatorProfileUserOrmEntity),
          useValue: {},
        },
        {
          provide: getRepositoryToken(ConvocatoriaProtocoloOrmEntity),
          useValue: { findOne: jest.fn() },
        },
        { provide: PdfGeneratorService, useValue: {} },
        { provide: DocxGeneratorService, useValue: {} },
        { provide: IStorageService, useValue: {} },
        { provide: DataSource, useValue: {} },
        {
          provide: SystemParamsService,
          useValue: {
            get: (clave: SystemParamKey) => SYSTEM_PARAM_FALLBACKS[clave],
          },
        },
      ],
    }).compile();
    service = module.get<EvaluationsService>(EvaluationsService);
  });

  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    jest.setSystemTime(NOW);
  });

  afterEach(() => {
    jest.useRealTimers();
    mockFindAssignments.mockReset();
  });

  const baseAssignment = {
    statusId: AssignmentStatus.ASSIGNED,
    versionId: 1,
    version: null,
    deadline: null,
  };

  it('(a) deadline null → isUrgent false (RF-09.1)', async () => {
    mockFindAssignments.mockResolvedValue([{ ...baseAssignment }]);
    const result = await service.getMyAssignments(1);
    expect(result).toHaveLength(1);
    expect(result[0].isUrgent).toBe(false);
    expect(result[0].isExpired).toBe(false);
    expect(result[0].daysRemaining).toBeNull();
  });

  it('(b) vence mañana (2026-10-16) → isUrgent true (diffDays=1 ≤ umbral=2)', async () => {
    // endOfDayGuayaquil('2026-10-16') = 2026-10-17T04:59:59.999Z
    // diffTime ≈ 1.5 days → diffDays = 1 → isUrgent = true
    mockFindAssignments.mockResolvedValue([
      { ...baseAssignment, deadline: '2026-10-16' },
    ]);
    const result = await service.getMyAssignments(1);
    expect(result).toHaveLength(1);
    expect(result[0].isUrgent).toBe(true);
    expect(result[0].isExpired).toBe(false);
  });

  it('(c) vence en 5 días (2026-10-20) → isUrgent false (diffDays=5 > umbral=2)', async () => {
    // endOfDayGuayaquil('2026-10-20') = 2026-10-21T04:59:59.999Z
    // diffTime ≈ 5.5 days → diffDays = 5 → isUrgent = false
    mockFindAssignments.mockResolvedValue([
      { ...baseAssignment, deadline: '2026-10-20' },
    ]);
    const result = await service.getMyAssignments(1);
    expect(result).toHaveLength(1);
    expect(result[0].isUrgent).toBe(false);
    expect(result[0].isExpired).toBe(false);
  });

  it('filtra asignaciones con estado distinto de ASSIGNED', async () => {
    mockFindAssignments.mockResolvedValue([
      {
        ...baseAssignment,
        statusId: AssignmentStatus.COMPLETED,
        deadline: '2026-10-16',
      },
    ]);
    const result = await service.getMyAssignments(1);
    expect(result).toHaveLength(0);
  });
});

describe('EvaluationsService.getMyAssignments — isUrgent con umbral=5 (TSK-015-N05)', () => {
  let serviceWith5: EvaluationsService;
  let mockFindAssignments5: jest.Mock;

  // NOW: 2026-10-15 12:00 ECT (17:00 UTC)
  const NOW = new Date('2026-10-15T17:00:00.000Z');

  beforeAll(async () => {
    mockFindAssignments5 = jest.fn();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        EvaluationsService,
        {
          provide: IEvaluationRepository,
          useValue: {
            findAssignmentsByEvaluatorId: mockFindAssignments5,
            // N42: todas las versiones son activas por defecto en este test de umbral
            filterVersionIdsInActiveConvocatoria: jest
              .fn()
              .mockResolvedValue([1]),
          },
        },
        { provide: IProtocolRepository, useValue: {} },
        { provide: ProtocolDeadlineService, useValue: {} },
        { provide: IEmailServicePort, useValue: {} },
        { provide: ConflictOfInterestService, useValue: {} },
        {
          provide: getRepositoryToken(EvaluationAssignmentOrmEntity),
          useValue: {},
        },
        { provide: getRepositoryToken(RiskProposalOrmEntity), useValue: {} },
        {
          provide: getRepositoryToken(PeerRiskAssignmentOrmEntity),
          useValue: {},
        },
        { provide: getRepositoryToken(RiskLevelOrmEntity), useValue: {} },
        { provide: getRepositoryToken(ProtocolOrmEntity), useValue: {} },
        { provide: getRepositoryToken(UserOrmEntity), useValue: {} },
        {
          provide: getRepositoryToken(InvestigatorProfileOrmEntity),
          useValue: {},
        },
        {
          provide: getRepositoryToken(EvaluatorProfileUserOrmEntity),
          useValue: {},
        },
        {
          provide: getRepositoryToken(ConvocatoriaProtocoloOrmEntity),
          useValue: { findOne: jest.fn() },
        },
        { provide: PdfGeneratorService, useValue: {} },
        { provide: DocxGeneratorService, useValue: {} },
        { provide: IStorageService, useValue: {} },
        { provide: DataSource, useValue: {} },
        {
          provide: SystemParamsService,
          useValue: {
            get: (clave: SystemParamKey) =>
              clave === 'evaluador_urgente_umbral_dias'
                ? 5
                : SYSTEM_PARAM_FALLBACKS[clave],
          },
        },
      ],
    }).compile();
    serviceWith5 = module.get<EvaluationsService>(EvaluationsService);
  });

  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    jest.setSystemTime(NOW);
  });

  afterEach(() => {
    jest.useRealTimers();
    mockFindAssignments5.mockReset();
  });

  it('vence en 5 días (2026-10-20) → isUrgent TRUE con umbral=5 (diffDays=5 ≤ 5)', async () => {
    // Con umbral=2 (test c del bloque anterior) este mismo deadline da isUrgent=false
    mockFindAssignments5.mockResolvedValue([
      {
        statusId: AssignmentStatus.ASSIGNED,
        versionId: 1,
        version: null,
        deadline: '2026-10-20',
      },
    ]);
    const result = await serviceWith5.getMyAssignments(1);
    expect(result).toHaveLength(1);
    expect(result[0].isUrgent).toBe(true);
    expect(result[0].isExpired).toBe(false);
  });
});

// ── TSK-002-N42 ────────────────────────────────────────────────────────────
describe('EvaluationsService — N52: el evaluador ve sus asignaciones sin convocatoria (deroga N42)', () => {
  let service: EvaluationsService;
  let mockFindAsg: jest.Mock;
  let mockFilterVersionIds: jest.Mock;
  let mockFilterProtocolIds: jest.Mock;
  let mockEvalAssignmentRepo: { find: jest.Mock };
  let mockRiskProposalRepo: { findOne: jest.Mock };
  let mockPeerRiskRepo: { find: jest.Mock };
  let mockProtocolOrmRepo: { find: jest.Mock };

  const NOW = new Date('2026-10-15T17:00:00.000Z');

  beforeAll(async () => {
    mockFindAsg = jest.fn();
    mockFilterVersionIds = jest.fn();
    mockFilterProtocolIds = jest.fn();
    mockEvalAssignmentRepo = { find: jest.fn() };
    mockRiskProposalRepo = { findOne: jest.fn() };
    mockPeerRiskRepo = { find: jest.fn() };
    mockProtocolOrmRepo = { find: jest.fn() };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        EvaluationsService,
        {
          provide: IEvaluationRepository,
          useValue: {
            findAssignmentsByEvaluatorId: mockFindAsg,
            filterVersionIdsInActiveConvocatoria: mockFilterVersionIds,
            filterProtocolIdsInActiveConvocatoria: mockFilterProtocolIds,
          },
        },
        { provide: IProtocolRepository, useValue: {} },
        { provide: ProtocolDeadlineService, useValue: {} },
        { provide: IEmailServicePort, useValue: {} },
        { provide: ConflictOfInterestService, useValue: {} },
        {
          provide: getRepositoryToken(EvaluationAssignmentOrmEntity),
          useValue: mockEvalAssignmentRepo,
        },
        {
          provide: getRepositoryToken(RiskProposalOrmEntity),
          useValue: mockRiskProposalRepo,
        },
        {
          provide: getRepositoryToken(PeerRiskAssignmentOrmEntity),
          useValue: mockPeerRiskRepo,
        },
        { provide: getRepositoryToken(RiskLevelOrmEntity), useValue: {} },
        {
          provide: getRepositoryToken(ProtocolOrmEntity),
          useValue: mockProtocolOrmRepo,
        },
        { provide: getRepositoryToken(UserOrmEntity), useValue: {} },
        {
          provide: getRepositoryToken(InvestigatorProfileOrmEntity),
          useValue: {},
        },
        {
          provide: getRepositoryToken(EvaluatorProfileUserOrmEntity),
          useValue: {},
        },
        {
          provide: getRepositoryToken(ConvocatoriaProtocoloOrmEntity),
          useValue: { findOne: jest.fn() },
        },
        { provide: PdfGeneratorService, useValue: {} },
        { provide: DocxGeneratorService, useValue: {} },
        { provide: IStorageService, useValue: {} },
        { provide: DataSource, useValue: {} },
        {
          provide: SystemParamsService,
          useValue: {
            get: (clave: SystemParamKey) => SYSTEM_PARAM_FALLBACKS[clave],
          },
        },
      ],
    }).compile();
    service = module.get<EvaluationsService>(EvaluationsService);
  });

  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    jest.setSystemTime(NOW);
    mockFindAsg.mockReset();
    mockFilterVersionIds.mockReset();
    mockFilterProtocolIds.mockReset().mockResolvedValue([]);
    mockEvalAssignmentRepo.find.mockReset();
    mockRiskProposalRepo.findOne.mockReset();
    mockPeerRiskRepo.find.mockReset().mockResolvedValue([]);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('N52-U-14 (antes N42-U-01): my-assignments incluye la asignación aunque la versión NO esté en convocatoria', async () => {
    mockFindAsg.mockResolvedValue([
      {
        statusId: AssignmentStatus.ASSIGNED,
        versionId: 10,
        version: null,
        deadline: null,
      },
    ]);

    const result = await service.getMyAssignments(1);
    expect(result).toHaveLength(1);
    expect(mockFilterVersionIds).not.toHaveBeenCalled();
  });

  it('N52-U-15 (antes N42-U-03): peer-pending incluye la asignación aunque la versión NO esté en convocatoria', async () => {
    mockEvalAssignmentRepo.find.mockResolvedValue([
      {
        id: 55,
        versionId: 20,
        evaluatorId: 1,
        isAssignedForAnnex10: true,
        statusId: AssignmentStatus.ASSIGNED,
        assignedAt: new Date(),
        version: { protocolId: 5, protocol: { id: 5 } },
      },
    ]);
    mockRiskProposalRepo.findOne.mockResolvedValue(null);

    const result = await service.getMyPendingPeerAssignments(1);
    expect(result).toHaveLength(1);
    expect(mockFilterVersionIds).not.toHaveBeenCalled();
  });

  it('N52-U-16 (antes N42-U-05): peer-pending incluye la asignación legacy aunque el protocolo NO esté en convocatoria', async () => {
    mockEvalAssignmentRepo.find.mockResolvedValue([]); // sin canónicas
    mockPeerRiskRepo.find.mockResolvedValue([
      { id: 77, protocolId: 9, evaluatorId: 1, assignedAt: new Date() },
    ]);

    const result = await service.getMyPendingPeerAssignments(1);
    expect(result).toHaveLength(1);
    expect(mockFilterProtocolIds).not.toHaveBeenCalled();
  });

  describe('TSK-SEC-05: del investigador principal solo salen id y fullName', () => {
    const protocol = (id: number) => ({
      id,
      title: `Protocolo ${id}`,
      principalInvestigator: {
        id: 90,
        fullName: 'Investigador de Prueba',
        nationalId: 'ZZ_TEST_CEDULA',
        institutionalEmail: 'ip@prueba.test',
        resetPasswordTokenHash: 'hash-de-prueba',
      },
    });
    const limited = (id: number) => ({
      ...protocol(id),
      principalInvestigator: { id: 90, fullName: 'Investigador de Prueba' },
    });

    it('my-pending, asignación canónica', async () => {
      mockEvalAssignmentRepo.find.mockResolvedValue([
        {
          id: 55,
          evaluatorId: 1,
          assignedAt: new Date(),
          version: { protocolId: 5, protocol: protocol(5) },
        },
      ]);
      mockRiskProposalRepo.findOne.mockResolvedValue(null);
      const [item] = await service.getMyPendingPeerAssignments(1);
      expect(item.protocol).toEqual(limited(5));
    });

    it('my-pending, asignación legacy', async () => {
      mockEvalAssignmentRepo.find.mockResolvedValue([]);
      mockPeerRiskRepo.find.mockResolvedValue([
        { id: 77, protocolId: 9, evaluatorId: 1, protocol: protocol(9) },
      ]);
      const [item] = await service.getMyPendingPeerAssignments(1);
      expect(item).toMatchObject({ id: 77, protocolId: 9 });
      expect(item.protocol).toEqual(limited(9));
    });

    it('pending-peer-assignment', async () => {
      mockProtocolOrmRepo.find.mockResolvedValue([
        protocol(5),
        { ...protocol(6), principalInvestigator: null },
      ]);
      expect(await service.getProtocolsPendingPeerAssignment()).toEqual([
        limited(5),
        { ...protocol(6), principalInvestigator: null },
      ]);
    });
  });
});

describe('TSK-002-N52: sin guard de convocatoria en acciones de evaluador (deroga N43)', () => {
  let service: EvaluationsService;
  let mockEvalRepo: any;
  let mockStorageService: any;
  let mockProtocolRepo: any;

  beforeEach(async () => {
    mockProtocolRepo = { findById: jest.fn(), update: jest.fn() };
    mockEvalRepo = {
      findAssignmentById: jest.fn(),
      findEvaluationById: jest.fn(),
      findEvaluationByAssignmentId: jest.fn(),
      findEvaluationDetailsByEvaluationId: jest.fn(),
      filterVersionIdsInActiveConvocatoria: jest.fn(),
      // RF-14.19: la fila bloqueada trae el mismo estado que la lectura previa, salvo que la prueba diga otra cosa.
      lockAssignment: jest
        .fn()
        .mockImplementation(
          (id: number) => mockEvalRepo.findAssignmentById(id) as unknown,
        ),
      runInTransaction: jest
        .fn()
        .mockImplementation((work: (tx: unknown) => unknown) => work(TX)),
    };
    mockStorageService = {
      getDownloadUrl: jest
        .fn()
        .mockResolvedValue('https://storage.example.com/signed-url'),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        EvaluationsService,
        { provide: IEvaluationRepository, useValue: mockEvalRepo },
        { provide: IProtocolRepository, useValue: mockProtocolRepo },
        { provide: ProtocolDeadlineService, useValue: {} },
        { provide: IEmailServicePort, useValue: {} },
        { provide: ConflictOfInterestService, useValue: {} },
        {
          provide: getRepositoryToken(EvaluationAssignmentOrmEntity),
          useValue: {},
        },
        { provide: getRepositoryToken(RiskProposalOrmEntity), useValue: {} },
        {
          provide: getRepositoryToken(PeerRiskAssignmentOrmEntity),
          useValue: {},
        },
        { provide: getRepositoryToken(RiskLevelOrmEntity), useValue: {} },
        { provide: getRepositoryToken(ProtocolOrmEntity), useValue: {} },
        { provide: getRepositoryToken(UserOrmEntity), useValue: {} },
        {
          provide: getRepositoryToken(InvestigatorProfileOrmEntity),
          useValue: {},
        },
        {
          provide: getRepositoryToken(EvaluatorProfileUserOrmEntity),
          useValue: {},
        },
        {
          provide: getRepositoryToken(ConvocatoriaProtocoloOrmEntity),
          useValue: { findOne: jest.fn() },
        },
        { provide: PdfGeneratorService, useValue: {} },
        { provide: DocxGeneratorService, useValue: {} },
        { provide: IStorageService, useValue: mockStorageService },
        { provide: DataSource, useValue: {} },
        {
          provide: SystemParamsService,
          useValue: {
            get: (clave: SystemParamKey) => SYSTEM_PARAM_FALLBACKS[clave],
          },
        },
      ],
    }).compile();

    service = module.get<EvaluationsService>(EvaluationsService);
  });

  const sampleAssignment = {
    id: 1001,
    versionId: 50,
    evaluatorId: 901,
    statusId: AssignmentStatus.ASSIGNED,
    version: { protocolId: 10, protocol: { reviewType: 'PLENO' } },
  };

  describe('submitEvaluation (POST /evaluations/submit)', () => {
    const validDto: any = {
      assignmentId: 1001,
      result: 1,
      observations: 'Dictamen de prueba',
    };

    it('N52-U-17 (antes N43-U-01): sin convocatoria -> no hay 403; sigue a las validaciones de estado', async () => {
      mockEvalRepo.findAssignmentById.mockResolvedValue({
        ...sampleAssignment,
        statusId: AssignmentStatus.COMPLETED, // detiene el flujo justo después del antiguo guard
      });

      await expect(service.submitEvaluation(validDto, 901)).rejects.toThrow(
        new BadRequestException(
          'Esta evaluación ya ha sido enviada anteriormente.',
        ),
      );
      expect(
        mockEvalRepo.filterVersionIdsInActiveConvocatoria,
      ).not.toHaveBeenCalled();
    });

    it.each([
      [
        AssignmentStatus.SUGGESTED,
        'La asignación todavía no está activa: la versión del protocolo no ha ingresado a evaluación.',
      ],
      [AssignmentStatus.ARCHIVED, 'La asignación no está vigente.'],
      [
        AssignmentStatus.REASIGNED_VENCIMIENTO,
        'La asignación no está vigente.',
      ],
      [AssignmentStatus.REASIGNED_COI, 'La asignación no está vigente.'],
    ])(
      'TSK-015-N28-6a: el estado %s responde 409 en borrador y en envío',
      async (statusId, mensaje) => {
        mockEvalRepo.findAssignmentById.mockResolvedValue({
          ...sampleAssignment,
          statusId,
        });

        for (const isDraft of [true, false]) {
          await expect(
            service.submitEvaluation({ ...validDto, isDraft }, 901),
          ).rejects.toThrow(new ConflictException(mensaje));
        }
      },
    );

    it('TSK-015-N28-6a: el estado 6 pasa la guarda y falla después, en la validación del anexo', async () => {
      mockEvalRepo.findAssignmentById.mockResolvedValue({
        ...sampleAssignment,
      });

      const error: unknown = await service
        .submitEvaluation(validDto, 901)
        .catch((e: unknown) => e);

      expect(error).toBeInstanceOf(BadRequestException);
      expect((error as BadRequestException).message).toMatch(/Anexo/);
    });

    it('TSK-015-N28-6a: la comprobación de propiedad precede a la de estado', async () => {
      mockEvalRepo.findAssignmentById.mockResolvedValue({
        ...sampleAssignment,
        statusId: AssignmentStatus.SUGGESTED,
      });

      await expect(service.submitEvaluation(validDto, 999)).rejects.toThrow(
        'No tiene permisos para evaluar esta asignación.',
      );
    });

    it('N43-U-03: no-dueño -> lanza BadRequestException de propiedad', async () => {
      mockEvalRepo.findAssignmentById.mockResolvedValue({
        ...sampleAssignment,
      }); // dueño = 901
      mockEvalRepo.filterVersionIdsInActiveConvocatoria.mockResolvedValue([]); // sin convocatoria

      // Evaluador 999 intenta evaluar -> falla en propiedad (400), no en convocatoria (403)
      await expect(service.submitEvaluation(validDto, 999)).rejects.toThrow(
        new BadRequestException(
          'No tiene permisos para evaluar esta asignación.',
        ),
      );
      expect(
        mockEvalRepo.filterVersionIdsInActiveConvocatoria,
      ).not.toHaveBeenCalled();
    });

    describe('TSK-015-DT09: reportPath del informe (RF-17.6 v1.7.21)', () => {
      const INFORME_AJENO =
        'La clave del informe no corresponde a este protocolo.';
      const dictamen = (extra: Record<string, unknown>): any => ({
        ...validDto,
        annex10: { resultado: 'APROBADO' },
        ...extra,
      });

      beforeEach(() => {
        mockEvalRepo.findAssignmentById.mockResolvedValue({
          ...sampleAssignment,
        });
        mockEvalRepo.findEvaluationByAssignmentId.mockResolvedValue(null);
        mockEvalRepo.saveEvaluation = jest
          .fn()
          .mockImplementation((e: object) => Promise.resolve({ id: 77, ...e }));
        mockEvalRepo.saveEvaluationCriteria = jest
          .fn()
          .mockResolvedValue(undefined);
        mockEvalRepo.saveAssignment = jest.fn().mockResolvedValue(undefined);
      });

      const sinEscrituras = (): void => {
        expect(
          mockEvalRepo.findEvaluationByAssignmentId,
        ).not.toHaveBeenCalled();
        expect(mockEvalRepo.saveEvaluation).not.toHaveBeenCalled();
        expect(mockEvalRepo.saveEvaluationCriteria).not.toHaveBeenCalled();
        expect(mockEvalRepo.saveAssignment).not.toHaveBeenCalled();
      };

      it.each([
        ['docEvaluacion de otro protocolo', 'protocols/11/docEvaluacion/x.pdf'],
        ['requisito del mismo protocolo', 'protocols/10/requirements/3/x.pdf'],
        [
          'requisito versionado del mismo protocolo',
          'protocols/10/v2/requirements/3/x.pdf',
        ],
        ['prefijo desconocido', 'zz/x.pdf'],
        ['clave mal formada', '/uploads/protocols/10/docEvaluacion/x.pdf'],
      ])(
        'envío con clave de %s → 400 sin guardar nada',
        async (_caso, reportPath) => {
          await expect(
            service.submitEvaluation(dictamen({ reportPath }), 901),
          ).rejects.toThrow(new BadRequestException(INFORME_AJENO));
          sinEscrituras();
        },
      );

      // TSK-015-DT09b (v1.7.41): el borrador no valida la clave ni escribe ruta_informe_pdf.
      it.each([
        ['el marcador "draft" del frontend', 'draft'],
        ['clave de otro protocolo', 'protocols/11/docEvaluacion/x.pdf'],
      ])(
        'TSK-015-DT09b: borrador con %s → se acepta sin escribir la ruta',
        async (_caso, reportPath) => {
          const res = await service.submitEvaluation(
            dictamen({ isDraft: true, reportPath }),
            901,
          );

          expect(res).toEqual(expect.objectContaining({ id: 77 }));
          expect(mockEvalRepo.saveEvaluation.mock.calls[0][0].reportPath).toBe(
            undefined,
          );
          const asignacion = mockEvalRepo.saveAssignment.mock.calls[0][0];
          expect(asignacion).toEqual(
            expect.objectContaining({
              id: 1001,
              statusId: AssignmentStatus.ASSIGNED,
            }),
          );
          expect(asignacion.reportPath).toBe(undefined);
        },
      );

      it('TSK-015-DT09b: borrador sobre una evaluación con ruta → conserva la ruta anterior', async () => {
        const anterior = 'protocols/10/docEvaluacion/anterior.pdf';
        mockEvalRepo.findAssignmentById.mockResolvedValue({
          ...sampleAssignment,
          reportPath: anterior,
        });
        mockEvalRepo.findEvaluationByAssignmentId.mockResolvedValue({
          id: 77,
          assignmentId: 1001,
          reportPath: anterior,
        });

        await service.submitEvaluation(
          dictamen({ isDraft: true, reportPath: 'draft' }),
          901,
        );

        expect(mockEvalRepo.saveEvaluation.mock.calls[0][0].reportPath).toBe(
          anterior,
        );
        expect(mockEvalRepo.saveAssignment.mock.calls[0][0].reportPath).toBe(
          anterior,
        );
      });

      it('su propia clave docEvaluacion → se acepta y se guarda en la evaluación y la asignación', async () => {
        const reportPath = 'protocols/10/docEvaluacion/informe.pdf';
        // TSK-015-DT09b: envío definitivo (el borrador ya no escribe la ruta).
        mockEvalRepo.findActiveAssignmentsByVersionId = jest
          .fn()
          .mockResolvedValue([]);

        const res = await service.submitEvaluation(
          dictamen({ reportPath }),
          901,
        );

        expect(res).toEqual(expect.objectContaining({ id: 77, reportPath }));
        expect(mockEvalRepo.saveAssignment).toHaveBeenCalledWith(
          expect.objectContaining({ id: 1001, reportPath }),
          TX,
        );
      });

      it('borrador sin reportPath → sigue funcionando', async () => {
        const res = await service.submitEvaluation(
          dictamen({ isDraft: true }),
          901,
        );

        expect(res).toEqual(expect.objectContaining({ id: 77 }));
        expect(mockEvalRepo.saveAssignment).toHaveBeenCalledWith(
          expect.objectContaining({
            id: 1001,
            statusId: AssignmentStatus.ASSIGNED,
          }),
          TX,
        );
      });

      it('envío definitivo sin reportPath conserva su 400 propio', async () => {
        await expect(
          service.submitEvaluation(dictamen({}), 901),
        ).rejects.toThrow(/Documento Consolidado/);
        sinEscrituras();
      });
    });

    describe('TSK-015-DT36: nueva comprobación con la asignación bloqueada (RF-14.19)', () => {
      const cuerpo: any = {
        ...validDto,
        annex10: { resultado: 'APROBADO' },
        reportPath: 'protocols/10/docEvaluacion/informe.pdf',
      };

      beforeEach(() => {
        mockEvalRepo.findAssignmentById.mockResolvedValue({
          ...sampleAssignment,
        });
        mockEvalRepo.findEvaluationByAssignmentId.mockResolvedValue(null);
        mockEvalRepo.saveEvaluation = jest
          .fn()
          .mockImplementation((e: object) => Promise.resolve({ id: 77, ...e }));
        mockEvalRepo.saveEvaluationCriteria = jest
          .fn()
          .mockResolvedValue(undefined);
        mockEvalRepo.saveAssignment = jest.fn().mockResolvedValue(undefined);
        mockEvalRepo.findActiveAssignmentsByVersionId = jest
          .fn()
          .mockResolvedValue([]);
      });

      it.each([
        [
          'enviada',
          AssignmentStatus.COMPLETED,
          new BadRequestException(
            'Esta evaluación ya ha sido enviada anteriormente.',
          ),
        ],
        [
          'reasignada',
          AssignmentStatus.REASIGNED_COI,
          new ConflictException('La asignación no está vigente.'),
        ],
      ])(
        'si otra petición la dejó %s antes del bloqueo, el envío y el borrador se rechazan sin escribir',
        async (_caso, statusId, error) => {
          mockEvalRepo.lockAssignment.mockResolvedValue({
            ...sampleAssignment,
            statusId,
          });
          for (const isDraft of [true, false]) {
            await expect(
              service.submitEvaluation({ ...cuerpo, isDraft }, 901),
            ).rejects.toThrow(error);
          }
          expect(mockEvalRepo.saveEvaluation).not.toHaveBeenCalled();
          expect(mockEvalRepo.saveEvaluationCriteria).not.toHaveBeenCalled();
          expect(mockEvalRepo.saveAssignment).not.toHaveBeenCalled();
          expect(
            mockEvalRepo.findActiveAssignmentsByVersionId,
          ).not.toHaveBeenCalled();
        },
      );

      it('todas las escrituras del envío usan la transacción del bloqueo', async () => {
        await service.submitEvaluation(cuerpo, 901);

        expect(mockEvalRepo.lockAssignment).toHaveBeenCalledWith(1001, TX);
        expect(mockEvalRepo.findEvaluationByAssignmentId).toHaveBeenCalledWith(
          1001,
          TX,
        );
        for (const [metodo, veces] of [
          ['saveEvaluation', 1],
          ['saveEvaluationCriteria', 3],
          ['saveAssignment', 1],
        ] as const) {
          const llamadas = mockEvalRepo[metodo].mock.calls as unknown[][];
          expect(llamadas.map((args) => args[args.length - 1])).toEqual(
            Array(veces).fill(TX),
          );
        }
      });
    });

    describe('TSK-015-DT15: riesgo designado antes de EVALUADO (RF-12.4 a, RF-14.17)', () => {
      const EVALUADO = 14;
      const definitivo: any = {
        ...validDto,
        annex10: { resultado: 'APROBADO' },
        reportPath: 'protocols/10/docEvaluacion/informe.pdf',
      };

      beforeEach(() => {
        mockEvalRepo.findAssignmentById.mockResolvedValue({
          ...sampleAssignment,
        });
        mockEvalRepo.findEvaluationByAssignmentId.mockResolvedValue(null);
        mockEvalRepo.saveEvaluation = jest
          .fn()
          .mockImplementation((e: object) => Promise.resolve({ id: 77, ...e }));
        mockEvalRepo.saveEvaluationCriteria = jest
          .fn()
          .mockResolvedValue(undefined);
        mockEvalRepo.saveAssignment = jest.fn().mockResolvedValue(undefined);
        // El último dictamen: todas las activas en 7 con dictamen válido → pleno CALCULADO.
        mockEvalRepo.findActiveAssignmentsByVersionId = jest
          .fn()
          .mockResolvedValue([
            { statusId: AssignmentStatus.COMPLETED, resultadoId: 1 },
            { statusId: AssignmentStatus.COMPLETED, resultadoId: 1 },
          ]);
      });

      it('DT15-U-01: último dictamen con el pleno calculado y sin riesgo → el dictamen se guarda, pero el protocolo no pasa a 14', async () => {
        mockProtocolRepo.findById.mockResolvedValue({
          id: 10,
          isRiskLevelDesignated: false,
        });

        const res = await service.submitEvaluation(definitivo, 901);

        expect(res).toEqual(expect.objectContaining({ id: 77 }));
        expect(mockEvalRepo.saveAssignment).toHaveBeenCalledWith(
          expect.objectContaining({
            id: 1001,
            statusId: AssignmentStatus.COMPLETED,
          }),
          TX,
        );
        expect(
          mockEvalRepo.findActiveAssignmentsByVersionId,
        ).toHaveBeenCalledWith(50);
        expect(mockProtocolRepo.update).not.toHaveBeenCalled();
      });

      it('DT15-U-02: último dictamen con el pleno calculado y con riesgo → pasa a 14 (no regresión)', async () => {
        mockProtocolRepo.findById.mockResolvedValue({
          id: 10,
          isRiskLevelDesignated: true,
        });

        await service.submitEvaluation(definitivo, 901);

        expect(mockProtocolRepo.update).toHaveBeenCalledTimes(1);
        expect(mockProtocolRepo.update).toHaveBeenCalledWith(10, {
          statusId: EVALUADO,
        });
        expect(mockProtocolRepo.findById).toHaveBeenCalledTimes(1);
      });

      it('DT15-U-03: con riesgo y una asignación aún sin dictamen → no pasa a 14', async () => {
        mockProtocolRepo.findById.mockResolvedValue({
          id: 10,
          isRiskLevelDesignated: true,
        });
        mockEvalRepo.findActiveAssignmentsByVersionId.mockResolvedValue([
          { statusId: AssignmentStatus.COMPLETED, resultadoId: 1 },
          { statusId: AssignmentStatus.ASSIGNED, resultadoId: null },
        ]);

        await service.submitEvaluation(definitivo, 901);

        expect(mockProtocolRepo.update).not.toHaveBeenCalled();
      });
    });
  });

  describe('getEvaluationChecklistDetails (GET /evaluations/:id/checklist-details)', () => {
    it('N52-U-18 (antes N43-U-04): sin convocatoria -> retorna la estructura con hasDraft: false (sin 403)', async () => {
      mockEvalRepo.findEvaluationById.mockResolvedValue(null);
      mockEvalRepo.findEvaluationByAssignmentId.mockResolvedValue(null);
      mockEvalRepo.findAssignmentById.mockResolvedValue({
        ...sampleAssignment,
      });

      const result = await service.getEvaluationChecklistDetails(1001);
      expect(result).toEqual({
        hasDraft: false,
        evaluacionId: null,
        items: [],
        stats: {},
      });
      expect(
        mockEvalRepo.filterVersionIdsInActiveConvocatoria,
      ).not.toHaveBeenCalled();
    });
  });

  describe('getEvaluationDocumentUrl (GET /evaluations/:id/document)', () => {
    it('N52-U-19 (antes N43-U-06): sin convocatoria -> no hay 403 (NotFoundException si no existe evaluación o pdf)', async () => {
      mockEvalRepo.findEvaluationById.mockResolvedValue(null);
      mockEvalRepo.findEvaluationByAssignmentId.mockResolvedValue(null);
      mockEvalRepo.findAssignmentById.mockResolvedValue({
        ...sampleAssignment,
      });

      await expect(
        service.getEvaluationDocumentUrl(1001, {
          id: 1,
          permissions: ['EVALUACION_INFORMES'],
        }),
      ).rejects.toThrow(NotFoundException);
      expect(
        mockEvalRepo.filterVersionIdsInActiveConvocatoria,
      ).not.toHaveBeenCalled();
    });
  });

  describe('getEvaluationDocxUrl (GET /evaluations/:id/document/docx)', () => {
    it('N52-U-20 (antes N43-U-08): sin convocatoria -> no hay 403 (NotFoundException si no existe evaluación o docx)', async () => {
      mockEvalRepo.findEvaluationById.mockResolvedValue(null);
      mockEvalRepo.findEvaluationByAssignmentId.mockResolvedValue(null);
      mockEvalRepo.findAssignmentById.mockResolvedValue({
        ...sampleAssignment,
      });

      await expect(
        service.getEvaluationDocxUrl(1001, {
          id: 1,
          permissions: ['EVALUACION_INFORMES'],
        }),
      ).rejects.toThrow(NotFoundException);
      expect(
        mockEvalRepo.filterVersionIdsInActiveConvocatoria,
      ).not.toHaveBeenCalled();
    });
  });
});
