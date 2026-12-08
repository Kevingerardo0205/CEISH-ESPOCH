import { DataSource, In } from 'typeorm';
import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import { getRepositoryToken } from '@nestjs/typeorm';
import { EvaluationsService } from './evaluations.service';
import { EvaluationAssignmentOrmEntity } from '../../infrastructure/database/evaluation-assignment.entity.orm';
import { PeerRiskAssignmentOrmEntity } from '../../infrastructure/database/peer-assignment.entity.orm';
import { RiskLevelOrmEntity } from '../../../protocols/infrastructure/database/risk-level.entity.orm';
import { ProtocolOrmEntity } from '../../../protocols/infrastructure/database/protocol.entity.orm';
import { ProtocolVersionOrmEntity } from '../../infrastructure/database/protocol-version.entity.orm';
import { UserOrmEntity } from '../../../auth/infrastructure/database/user.entity.orm';
import { InvestigatorProfileOrmEntity } from '../../../auth/infrastructure/database/investigator-profile.entity.orm';
import { EvaluatorProfileUserOrmEntity } from '../../infrastructure/database/evaluator-profile-user.entity.orm';
import { RiskProposalOrmEntity } from '../../infrastructure/database/entities/risk-proposal.orm-entity';
import { ConvocatoriaProtocoloOrmEntity } from '../../infrastructure/database/entities/convocatoria-protocolo.orm-entity';
import { AuditLogOrmEntity } from '../../../audit/infrastructure/database/audit-log.entity.orm';
import { EvaluationOrmEntity } from '../../infrastructure/database/evaluation.entity.orm';
import { IEvaluationRepository } from '../../domain/ports/evaluation.repository.port';
import { IProtocolRepository } from '../../../protocols/domain/ports/protocol.repository.port';
import { ProtocolDeadlineService } from '../../../protocols/application/services/protocol-deadline.service';
import { IEmailServicePort } from '../../../notifications/domain/ports/email.service.port';
import { ConflictOfInterestService } from './conflict-of-interest.service';
import { PdfGeneratorService } from '../../../../shared/utils/pdf-generator.service';
import { DocxGeneratorService } from '../../../../shared/utils/docx-generator.service';
import { IStorageService } from '../../../../shared/storage/domain/ports/storage.service.port';
import { ReviewType } from '../../../protocols/domain/enums/review-type.enum';
import { ProtocolStatus } from '../../../protocols/domain/enums/protocol-status.enum';
import { AssignmentStatus } from '../../domain/enums/assignment-status.enum';
import {
  SystemParamsService,
  SystemParamKey,
  SYSTEM_PARAM_FALLBACKS,
} from '../../../sistema/application/services/system-params.service';

describe('EvaluationsService - submitPeerRiskLevel', () => {
  let service: EvaluationsService;
  let mockEvalAssignmentRepo: {
    find: jest.Mock;
    findOne: jest.Mock;
    save: jest.Mock;
    createQueryBuilder: jest.Mock;
  };
  let mockRiskProposalRepo: {
    find: jest.Mock;
    findOne: jest.Mock;
    create: jest.Mock;
    save: jest.Mock;
    count: jest.Mock;
  };
  let mockPeerRiskRepo: {
    find: jest.Mock;
    findOne: jest.Mock;
    save: jest.Mock;
  };
  let mockRiskLevelRepo: { findOne: jest.Mock };
  let mockProtocolOrmRepo: { findOne: jest.Mock; save: jest.Mock };
  let mockAuditLogRepo: { create: jest.Mock; save: jest.Mock };
  let mockQueryBuilder: {
    setLock: jest.Mock;
    where: jest.Mock;
    andWhere: jest.Mock;
    orderBy: jest.Mock;
    getMany: jest.Mock;
  };
  let mockDataSource: {
    transaction: jest.Mock;
  };
  let mockFilterVersionIds: jest.Mock;
  let mockFilterProtocolIds: jest.Mock;
  let mockMgrEvalRepo: { find: jest.Mock };

  beforeEach(async () => {
    mockFilterVersionIds = jest.fn().mockResolvedValue([100]); // versión 100 en convocatoria activa (N48)
    mockMgrEvalRepo = { find: jest.fn().mockResolvedValue([]) };
    mockFilterProtocolIds = jest.fn().mockResolvedValue([50]); // protocolo 50 en convocatoria activa (N48)
    mockQueryBuilder = {
      setLock: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockResolvedValue([
        { id: 1, versionId: 100, isAssignedForAnnex10: true },
        { id: 2, versionId: 100, isAssignedForAnnex10: true },
      ]),
    };
    mockEvalAssignmentRepo = {
      find: jest.fn(),
      findOne: jest.fn(),
      save: jest.fn().mockImplementation((entity) => Promise.resolve(entity)),
      createQueryBuilder: jest.fn().mockReturnValue(mockQueryBuilder),
    };
    mockRiskProposalRepo = {
      find: jest.fn(),
      findOne: jest.fn(),
      create: jest
        .fn()
        .mockImplementation((dto: Partial<RiskProposalOrmEntity>) => ({
          id: 101,
          ...dto,
        })),
      save: jest.fn().mockImplementation((entity) => Promise.resolve(entity)),
      count: jest.fn().mockResolvedValue(0),
    };
    mockPeerRiskRepo = {
      find: jest.fn(),
      findOne: jest.fn(),
      save: jest.fn().mockImplementation((entity) => Promise.resolve(entity)),
    };
    mockRiskLevelRepo = {
      findOne: jest.fn(),
    };
    mockProtocolOrmRepo = {
      findOne: jest.fn(),
      save: jest.fn().mockImplementation((entity) => Promise.resolve(entity)),
    };
    mockAuditLogRepo = {
      create: jest
        .fn()
        .mockImplementation((dto: Partial<AuditLogOrmEntity>) => dto),
      save: jest.fn().mockResolvedValue({}),
    };
    const mockManager = {
      getRepository: jest.fn().mockImplementation((entity) => {
        if (entity === EvaluationAssignmentOrmEntity)
          return mockEvalAssignmentRepo;
        if (entity === RiskProposalOrmEntity) return mockRiskProposalRepo;
        if (entity === PeerRiskAssignmentOrmEntity) return mockPeerRiskRepo;
        if (entity === RiskLevelOrmEntity) return mockRiskLevelRepo;
        if (entity === ProtocolOrmEntity) return mockProtocolOrmRepo;
        if (entity === AuditLogOrmEntity) return mockAuditLogRepo;
        if (entity === EvaluationOrmEntity) return mockMgrEvalRepo;
        return {};
      }),
    };
    mockDataSource = {
      transaction: jest
        .fn()
        .mockImplementation((cb: (manager: unknown) => Promise<unknown>) =>
          cb(mockManager),
        ),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        EvaluationsService,
        {
          provide: IEvaluationRepository,
          useValue: {
            findVersionByProtocolId: jest.fn(),
            findAssignmentsByVersionId: jest.fn(),
            saveAssignment: jest.fn(),
            filterVersionIdsInActiveConvocatoria: mockFilterVersionIds,
            filterProtocolIdsInActiveConvocatoria: mockFilterProtocolIds,
          },
        },
        { provide: IProtocolRepository, useValue: {} },
        { provide: ProtocolDeadlineService, useValue: {} },
        {
          provide: IEmailServicePort,
          useValue: {
            sendRiskLevelDesignated: jest.fn().mockResolvedValue(undefined),
            sendRiskDiscrepancyAlert: jest.fn().mockResolvedValue(undefined),
          },
        },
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
        {
          provide: getRepositoryToken(RiskLevelOrmEntity),
          useValue: mockRiskLevelRepo,
        },
        {
          provide: getRepositoryToken(ProtocolOrmEntity),
          useValue: mockProtocolOrmRepo,
        },
        {
          provide: getRepositoryToken(UserOrmEntity),
          useValue: { find: jest.fn().mockResolvedValue([]) },
        },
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
        { provide: DataSource, useValue: mockDataSource },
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

  it('debe registrar la primera propuesta en RiskProposalOrmEntity sin alterar campos de entrega de EvaluationAssignmentOrmEntity', async () => {
    const canonicalAssignment: Partial<EvaluationAssignmentOrmEntity> = {
      id: 1,
      evaluatorId: 10,
      versionId: 100,
      isAssignedForAnnex10: true,
      statusId: AssignmentStatus.ASSIGNED,
      actualSubmissionDate: undefined,
      recommendation: undefined,
      evaluationReport: undefined,
      reportPath: undefined,
      version: {
        id: 100,
        protocolId: 50,
      } as unknown as ProtocolVersionOrmEntity,
    };

    mockEvalAssignmentRepo.findOne.mockResolvedValue(canonicalAssignment);
    mockRiskProposalRepo.findOne.mockResolvedValue(null); // No previous proposal
    mockRiskLevelRepo.findOne.mockResolvedValue({
      id: 2,
      name: 'Riesgo Mínimo',
      isActive: true,
    });
    mockEvalAssignmentRepo.find.mockResolvedValue([
      { id: 1, versionId: 100, isAssignedForAnnex10: true },
      { id: 2, versionId: 100, isAssignedForAnnex10: true },
    ]);

    const res = await service.submitPeerRiskLevel(1, 10, {
      riskLevelId: 2,
      observations: 'Observaciones técnicas preliminares',
      // TSK-015-DT09: clave docEvaluacion del protocolo de la asignación (50).
      reportPath: 'protocols/50/docEvaluacion/report.pdf',
    });

    expect(res).toEqual({
      message: 'Propuesta de nivel de riesgo enviada exitosamente.',
    });
    expect(mockRiskProposalRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({
        assignmentId: 1,
        riskLevelId: 2,
        observations: 'Observaciones técnicas preliminares',
        round: 1,
        isCurrent: true,
      }),
    );
    expect(mockRiskProposalRepo.save).toHaveBeenCalled();
    // Verifica que EvaluationAssignmentOrmEntity no fue alterado destructivamente
    expect(canonicalAssignment.actualSubmissionDate).toBeUndefined();
    expect(canonicalAssignment.recommendation).toBeUndefined();
  });

  it('debe consolidar el riesgo y actualizar el protocolo cuando ambos evaluadores COINCIDEN', async () => {
    const canonicalAssignment: Partial<EvaluationAssignmentOrmEntity> = {
      id: 2,
      evaluatorId: 20,
      versionId: 100,
      isAssignedForAnnex10: true,
      statusId: AssignmentStatus.ASSIGNED,
      version: {
        id: 100,
        protocolId: 50,
      } as unknown as ProtocolVersionOrmEntity,
    };

    mockEvalAssignmentRepo.findOne.mockResolvedValue(canonicalAssignment);
    mockRiskLevelRepo.findOne.mockResolvedValue({
      id: 2,
      name: 'Riesgo Mínimo',
      reviewType: 'EXPEDITA',
      isActive: true,
    });

    mockEvalAssignmentRepo.find
      .mockResolvedValueOnce([
        { id: 1, versionId: 100, isAssignedForAnnex10: true },
        { id: 2, versionId: 100, isAssignedForAnnex10: true },
      ])
      .mockResolvedValueOnce([
        { id: 1, statusId: AssignmentStatus.ASSIGNED, deadline: null },
        { id: 2, statusId: AssignmentStatus.ASSIGNED, deadline: null },
      ]);

    // Ambos evaluadores tienen propuestas vigentes con riskLevelId = 2
    mockRiskProposalRepo.findOne
      .mockResolvedValueOnce(null) // existingCurrent check for assignment 2
      .mockResolvedValueOnce({
        assignmentId: 1,
        riskLevelId: 2,
        isCurrent: true,
      })
      .mockResolvedValueOnce({
        assignmentId: 2,
        riskLevelId: 2,
        isCurrent: true,
      })
      .mockResolvedValueOnce({ id: 2, reviewType: 'EXPEDITA' });

    const mockProtocol: Partial<ProtocolOrmEntity> = {
      id: 50,
      riskLevelId: undefined,
      reviewType: ReviewType.EXPEDITA,
      isRiskLevelDesignated: false,
      statusId: 12,
    };
    mockProtocolOrmRepo.findOne.mockResolvedValue(mockProtocol);

    const res = await service.submitPeerRiskLevel(2, 20, {
      riskLevelId: 2,
    });

    expect(res).toEqual({
      message: 'Propuesta de nivel de riesgo enviada exitosamente.',
    });
    expect(mockProtocol.riskLevelId).toBe(2);
    expect(mockProtocol.reviewType).toBe(ReviewType.EXPEDITA);
    expect(mockProtocol.isRiskLevelDesignated).toBe(true);
    expect(mockProtocol.statusId).toBe(13); // EN EVALUACIÓN
    expect(mockProtocolOrmRepo.save).toHaveBeenCalled();
  });

  it('con el riesgo ya designado (versión 1) retorna 409 sin modificar nada', async () => {
    const canonicalAssignment: Partial<EvaluationAssignmentOrmEntity> = {
      id: 2,
      evaluatorId: 20,
      versionId: 100,
      isAssignedForAnnex10: true,
      statusId: AssignmentStatus.ASSIGNED,
      version: {
        id: 100,
        protocolId: 50,
        protocol: { id: 50, isRiskLevelDesignated: true },
      } as unknown as ProtocolVersionOrmEntity,
    };
    mockEvalAssignmentRepo.findOne.mockResolvedValue(canonicalAssignment);

    await expect(
      service.submitPeerRiskLevel(2, 20, { riskLevelId: 3 }),
    ).rejects.toThrow(ConflictException);

    expect(mockEvalAssignmentRepo.createQueryBuilder).not.toHaveBeenCalled();
    expect(mockRiskProposalRepo.save).not.toHaveBeenCalled();
    expect(mockRiskLevelRepo.findOne).not.toHaveBeenCalled();
    expect(mockProtocolOrmRepo.save).not.toHaveBeenCalled();
  });

  it('con el riesgo ya designado en una versión mayor que 1 (canónico) retorna 409 y no guarda propuesta', async () => {
    const canonicalAssignment: Partial<EvaluationAssignmentOrmEntity> = {
      id: 7,
      evaluatorId: 20,
      versionId: 200,
      isAssignedForAnnex10: true,
      statusId: AssignmentStatus.ASSIGNED,
      version: {
        id: 200,
        protocolId: 50,
        protocol: { id: 50, isRiskLevelDesignated: true },
      } as unknown as ProtocolVersionOrmEntity,
    };
    mockEvalAssignmentRepo.findOne.mockResolvedValue(canonicalAssignment);

    await expect(
      service.submitPeerRiskLevel(7, 20, { riskLevelId: 3 }),
    ).rejects.toThrow(ConflictException);

    expect(mockRiskProposalRepo.save).not.toHaveBeenCalled();
    expect(mockProtocolOrmRepo.save).not.toHaveBeenCalled();
  });

  it('con el riesgo ya designado en el camino legacy retorna 409 sin guardar propuesta', async () => {
    mockEvalAssignmentRepo.findOne.mockResolvedValue(null);
    mockPeerRiskRepo.findOne.mockResolvedValue({
      id: 99,
      evaluatorId: 10,
      protocolId: 50,
      submittedAt: null,
      protocol: { id: 50, isRiskLevelDesignated: true },
    });

    await expect(
      service.submitPeerRiskLevel(99, 10, { riskLevelId: 2 }),
    ).rejects.toThrow(ConflictException);

    expect(mockPeerRiskRepo.save).not.toHaveBeenCalled();
    expect(mockRiskLevelRepo.findOne).not.toHaveBeenCalled();
  });

  it('con el riesgo sin designar (canónico) continúa el flujo normal', async () => {
    const canonicalAssignment: Partial<EvaluationAssignmentOrmEntity> = {
      id: 2,
      evaluatorId: 20,
      versionId: 100,
      isAssignedForAnnex10: true,
      statusId: AssignmentStatus.ASSIGNED,
      version: {
        id: 100,
        protocolId: 50,
        protocol: { id: 50, isRiskLevelDesignated: false },
      } as unknown as ProtocolVersionOrmEntity,
    };
    mockEvalAssignmentRepo.findOne.mockResolvedValue(canonicalAssignment);
    mockRiskProposalRepo.findOne.mockResolvedValueOnce(null);
    mockRiskLevelRepo.findOne.mockResolvedValue({ id: 3, isActive: true });

    const res = await service.submitPeerRiskLevel(2, 20, { riskLevelId: 3 });

    expect(res.message).toBeDefined();
    expect(mockRiskProposalRepo.save).toHaveBeenCalled();
  });

  it('debe soportar fallback legacy cuando el ID pertenece a asignaciones_pares_riesgo', async () => {
    mockEvalAssignmentRepo.findOne.mockResolvedValue(null);

    const legacyAssignment = {
      id: 99,
      evaluatorId: 10,
      protocolId: 50,
      submittedAt: null,
      protocol: { id: 50 },
    };
    mockPeerRiskRepo.findOne.mockResolvedValue(legacyAssignment);
    mockRiskLevelRepo.findOne.mockResolvedValue({ id: 2, isActive: true });
    mockPeerRiskRepo.find.mockResolvedValue([
      { id: 99, submittedAt: new Date() },
      { id: 100, submittedAt: null },
    ]);

    const res = await service.submitPeerRiskLevel(99, 10, {
      riskLevelId: 2,
    });

    expect(res).toEqual({
      message: 'Propuesta de nivel de riesgo enviada exitosamente.',
    });
    expect(mockPeerRiskRepo.save).toHaveBeenCalled();
  });

  it('debe procesar dos envíos simultáneos en paralelo (Promise.all) y consolidar el acuerdo exactamente una vez', async () => {
    const asg1: Partial<EvaluationAssignmentOrmEntity> = {
      id: 1,
      evaluatorId: 10,
      versionId: 100,
      isAssignedForAnnex10: true,
      statusId: AssignmentStatus.ASSIGNED,
      version: {
        id: 100,
        protocolId: 50,
      } as unknown as ProtocolVersionOrmEntity,
    };
    const asg2: Partial<EvaluationAssignmentOrmEntity> = {
      id: 2,
      evaluatorId: 20,
      versionId: 100,
      isAssignedForAnnex10: true,
      statusId: AssignmentStatus.ASSIGNED,
      version: {
        id: 100,
        protocolId: 50,
      } as unknown as ProtocolVersionOrmEntity,
    };

    mockEvalAssignmentRepo.findOne.mockImplementation(
      ({ where: { id } }: { where: { id: number } }) => {
        if (id === 1) return Promise.resolve(asg1);
        if (id === 2) return Promise.resolve(asg2);
        return Promise.resolve(null);
      },
    );

    mockRiskLevelRepo.findOne.mockResolvedValue({
      id: 2,
      name: 'Riesgo Mínimo',
      reviewType: 'EXPEDITA',
      isActive: true,
    });

    const mockProtocol: Partial<ProtocolOrmEntity> = {
      id: 50,
      statusId: 12,
      isRiskLevelDesignated: false,
    };
    mockProtocolOrmRepo.findOne.mockResolvedValue(mockProtocol);

    const savedProposals: Record<number, Partial<RiskProposalOrmEntity>> = {};
    mockRiskProposalRepo.findOne.mockImplementation(
      ({
        where: { assignmentId, isCurrent },
      }: {
        where: { assignmentId: number; isCurrent?: boolean };
      }) => {
        if (isCurrent && savedProposals[assignmentId]) {
          return Promise.resolve(savedProposals[assignmentId]);
        }
        return Promise.resolve(null);
      },
    );

    mockRiskProposalRepo.save.mockImplementation(
      (entity: Partial<RiskProposalOrmEntity>) => {
        if (entity.assignmentId) {
          savedProposals[entity.assignmentId] = entity;
        }
        return Promise.resolve(entity);
      },
    );

    mockEvalAssignmentRepo.find.mockResolvedValue([
      {
        id: 1,
        versionId: 100,
        isAssignedForAnnex10: true,
        statusId: AssignmentStatus.ASSIGNED,
      },
      {
        id: 2,
        versionId: 100,
        isAssignedForAnnex10: true,
        statusId: AssignmentStatus.ASSIGNED,
      },
    ]);

    // Ejecutar ambos envíos en paralelo
    const [res1, res2] = await Promise.all([
      service.submitPeerRiskLevel(1, 10, { riskLevelId: 2 }),
      service.submitPeerRiskLevel(2, 20, { riskLevelId: 2 }),
    ]);

    expect(res1.message).toBe(
      'Propuesta de nivel de riesgo enviada exitosamente.',
    );
    expect(res2.message).toBe(
      'Propuesta de nivel de riesgo enviada exitosamente.',
    );
    expect(mockQueryBuilder.setLock).toHaveBeenCalledWith('pessimistic_write');
    expect(mockQueryBuilder.andWhere).toHaveBeenCalledWith(
      'asg.statusId IN (:...activeStatuses)',
      {
        activeStatuses: [
          AssignmentStatus.SUGGESTED,
          AssignmentStatus.ASSIGNED,
          AssignmentStatus.COMPLETED,
        ],
      },
    );
    expect(mockProtocol.isRiskLevelDesignated).toBe(true);
    expect(mockProtocol.statusId).toBe(13);
  });

  // ─── RD-01: designación — auditoría RISK_PROPOSAL_SUBMITTED + RISK_LEVEL_AUTO_DESIGNATED ──────

  it('RD-01: designación automática — riskLevelId fijado, isRiskLevelDesignated=true, estado EN_EVALUACION, auditoría completa', async () => {
    const canonicalAssignment: Partial<EvaluationAssignmentOrmEntity> = {
      id: 2,
      evaluatorId: 20,
      versionId: 100,
      isAssignedForAnnex10: true,
      statusId: AssignmentStatus.ASSIGNED,
      version: {
        id: 100,
        protocolId: 50,
      } as unknown as ProtocolVersionOrmEntity,
    };

    mockEvalAssignmentRepo.findOne.mockResolvedValue(canonicalAssignment);
    mockRiskLevelRepo.findOne.mockResolvedValue({
      id: 2,
      name: 'Riesgo Mínimo',
      reviewType: 'EXPEDITA',
      isActive: true,
    });

    mockEvalAssignmentRepo.find
      .mockResolvedValueOnce([
        { id: 1, versionId: 100, isAssignedForAnnex10: true },
        { id: 2, versionId: 100, isAssignedForAnnex10: true },
      ])
      .mockResolvedValueOnce([
        { id: 1, statusId: AssignmentStatus.ASSIGNED, deadline: null },
        { id: 2, statusId: AssignmentStatus.ASSIGNED, deadline: null },
      ]);

    mockRiskProposalRepo.findOne
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        assignmentId: 1,
        riskLevelId: 2,
        isCurrent: true,
      })
      .mockResolvedValueOnce({
        assignmentId: 2,
        riskLevelId: 2,
        isCurrent: true,
      })
      .mockResolvedValueOnce({ id: 2, reviewType: 'EXPEDITA' });

    const mockProtocol: Partial<ProtocolOrmEntity> = {
      id: 50,
      riskLevelId: undefined,
      reviewType: undefined,
      isRiskLevelDesignated: false,
      statusId: 12,
      ceishCode: 'CEISH-2025-010',
    };
    mockProtocolOrmRepo.findOne.mockResolvedValue(mockProtocol);

    const res = await service.submitPeerRiskLevel(2, 20, { riskLevelId: 2 });

    expect(mockProtocol.riskLevelId).toBe(2);
    expect(mockProtocol.isRiskLevelDesignated).toBe(true);
    expect(mockProtocol.statusId).toBe(13); // EN_EVALUACION
    expect(res.message).toBe(
      'Propuesta de nivel de riesgo enviada exitosamente.',
    );

    const auditCalls = mockAuditLogRepo.create.mock.calls.map(
      (c: [Partial<AuditLogOrmEntity>]) => c[0].action,
    );
    expect(auditCalls).toContain('RISK_PROPOSAL_SUBMITTED');
    expect(auditCalls).toContain('RISK_LEVEL_AUTO_DESIGNATED');
  });

  // ─── RD-02: discrepancia — auditoría RISK_LEVEL_DISCREPANCY + mensaje correcto ──────────────

  it('RD-02: discrepancia — estado DISCREPANCIA_RIESGO, propuestas archivadas, auditoría y mensaje correctos', async () => {
    const canonicalAssignment: Partial<EvaluationAssignmentOrmEntity> = {
      id: 2,
      evaluatorId: 20,
      versionId: 100,
      isAssignedForAnnex10: true,
      statusId: AssignmentStatus.ASSIGNED,
      version: {
        id: 100,
        protocolId: 50,
      } as unknown as ProtocolVersionOrmEntity,
    };

    mockEvalAssignmentRepo.findOne.mockResolvedValue(canonicalAssignment);
    mockRiskLevelRepo.findOne.mockResolvedValue({
      id: 7,
      code: 'RIESGO_MAYOR',
      name: 'Riesgo Mayor',
      isActive: true,
    });

    mockEvalAssignmentRepo.find.mockResolvedValueOnce([
      { id: 1, versionId: 100, isAssignedForAnnex10: true },
      { id: 2, versionId: 100, isAssignedForAnnex10: true },
    ]);

    const p1Prop = { assignmentId: 1, riskLevelId: 5, isCurrent: true };
    const p2Prop = { assignmentId: 2, riskLevelId: 7, isCurrent: true };

    mockRiskProposalRepo.findOne
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(p1Prop)
      .mockResolvedValueOnce(p2Prop);

    const mockProtocol: Partial<ProtocolOrmEntity> = {
      id: 50,
      statusId: 13,
      isRiskLevelDesignated: false,
      ceishCode: 'CEISH-2025-011',
    };
    mockProtocolOrmRepo.findOne.mockResolvedValue(mockProtocol);

    const res = await service.submitPeerRiskLevel(2, 20, { riskLevelId: 7 });

    expect(mockProtocol.statusId).toBe(16); // DISCREPANCIA_RIESGO
    expect(mockProtocol.isRiskLevelDesignated).toBe(false);
    expect(p1Prop.isCurrent).toBe(false);
    expect(p2Prop.isCurrent).toBe(false);
    expect(res.message).toContain(
      'El nivel de riesgo será decidido en la sesión del pleno',
    );

    const auditActions = mockAuditLogRepo.create.mock.calls.map(
      (c: [Partial<AuditLogOrmEntity>]) => c[0].action,
    );
    expect(auditActions).toContain('RISK_PROPOSAL_SUBMITTED');
    expect(auditActions).toContain('RISK_LEVEL_DISCREPANCY');
  });

  // ─── RD-04: primera propuesta sola → sin cambios en protocolo ─────────────────────────────

  it('RD-04: primera propuesta (única) → protocolo sin modificar', async () => {
    const canonicalAssignment: Partial<EvaluationAssignmentOrmEntity> = {
      id: 1,
      evaluatorId: 10,
      versionId: 100,
      isAssignedForAnnex10: true,
      statusId: AssignmentStatus.ASSIGNED,
      version: {
        id: 100,
        protocolId: 50,
      } as unknown as ProtocolVersionOrmEntity,
    };

    mockEvalAssignmentRepo.findOne.mockResolvedValue(canonicalAssignment);
    mockRiskProposalRepo.findOne.mockResolvedValue(null); // sin propuesta previa
    mockRiskLevelRepo.findOne.mockResolvedValue({
      id: 5,
      name: 'Riesgo Mínimo',
      isActive: true,
    });
    // Solo 1 asignación ha enviado propuesta; la otra aún no
    mockEvalAssignmentRepo.find.mockResolvedValueOnce([
      { id: 1, versionId: 100, isAssignedForAnnex10: true },
      { id: 2, versionId: 100, isAssignedForAnnex10: true },
    ]);
    // Propuesta del evaluador 1 recién guardada; evaluador 2 sin propuesta
    mockRiskProposalRepo.findOne
      .mockResolvedValueOnce(null) // existingCurrent check
      .mockResolvedValueOnce({
        assignmentId: 1,
        riskLevelId: 5,
        isCurrent: true,
      })
      .mockResolvedValueOnce(null); // p2 aún no ha enviado

    const res = await service.submitPeerRiskLevel(1, 10, { riskLevelId: 5 });

    expect(res.message).toBe(
      'Propuesta de nivel de riesgo enviada exitosamente.',
    );
    expect(mockProtocolOrmRepo.save).not.toHaveBeenCalled();

    const auditActions = mockAuditLogRepo.create.mock.calls.map(
      (c: [Partial<AuditLogOrmEntity>]) => c[0].action,
    );
    expect(auditActions).toContain('RISK_PROPOSAL_SUBMITTED');
    expect(auditActions).not.toContain('RISK_LEVEL_AUTO_DESIGNATED');
    expect(auditActions).not.toContain('RISK_LEVEL_DISCREPANCY');
  });

  // ─── RD-notify: verifica filtro por IDs de evaluadores en notificación post-designación ────

  it('RD-notify: notificación post-designación usa userRepository.find con los IDs de evaluadores de la versión', async () => {
    const flushPromises = (): Promise<void> =>
      new Promise((resolve) => setImmediate(resolve));

    const canonicalAssignment: Partial<EvaluationAssignmentOrmEntity> = {
      id: 2,
      evaluatorId: 20,
      versionId: 100,
      isAssignedForAnnex10: true,
      statusId: AssignmentStatus.ASSIGNED,
      version: {
        id: 100,
        protocolId: 50,
      } as unknown as ProtocolVersionOrmEntity,
    };

    mockEvalAssignmentRepo.findOne.mockResolvedValue(canonicalAssignment);
    mockRiskLevelRepo.findOne.mockResolvedValue({
      id: 2,
      name: 'Riesgo Mínimo',
      reviewType: 'EXPEDITA',
      isActive: true,
    });

    // La única llamada a evalAssignmentRepo.find en submitPeerRiskLevel es la post-commit
    // (para obtener los evaluatorIds y enviar correos de designación).
    // createQueryBuilder().getMany() maneja el lock dentro de la transacción.
    mockEvalAssignmentRepo.find.mockResolvedValueOnce([
      { evaluatorId: 10 },
      { evaluatorId: 20 },
      { evaluatorId: 30 },
      { evaluatorId: 40 },
    ]);

    mockRiskProposalRepo.findOne
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        assignmentId: 1,
        riskLevelId: 2,
        isCurrent: true,
      })
      .mockResolvedValueOnce({
        assignmentId: 2,
        riskLevelId: 2,
        isCurrent: true,
      })
      .mockResolvedValueOnce({ id: 2, reviewType: 'EXPEDITA' });

    const mockProtocol: Partial<ProtocolOrmEntity> = {
      id: 50,
      riskLevelId: undefined,
      reviewType: undefined,
      isRiskLevelDesignated: false,
      statusId: 12,
      ceishCode: 'CEISH-2025-012',
    };
    mockProtocolOrmRepo.findOne.mockResolvedValue(mockProtocol);

    // Obtener referencia al userRepository mockeado a través del spy
    const userRepo = service[
      'userRepository' as keyof typeof service
    ] as unknown as { find: jest.Mock };
    const userRepoFindSpy = jest.spyOn(userRepo, 'find').mockResolvedValue([
      { id: 10, fullName: 'Eval Uno', institutionalEmail: 'e1@test.ec' },
      { id: 20, fullName: 'Eval Dos', institutionalEmail: 'e2@test.ec' },
      { id: 30, fullName: 'Eval Tres', institutionalEmail: 'e3@test.ec' },
      { id: 40, fullName: 'Eval Cuatro', institutionalEmail: 'e4@test.ec' },
    ] as UserOrmEntity[]);

    await service.submitPeerRiskLevel(2, 20, { riskLevelId: 2 });
    await flushPromises();

    expect(mockEvalAssignmentRepo.find).toHaveBeenCalledWith(
      expect.objectContaining({ where: { versionId: 100 } }),
    );
    expect(userRepoFindSpy).toHaveBeenCalledTimes(1);
    const arg = userRepoFindSpy.mock.calls[0][0] as {
      where: { id: ReturnType<typeof In> };
    };
    expect(arg.where.id).toEqual(In([10, 20, 30, 40]));

    userRepoFindSpy.mockRestore();
  });

  describe('TSK-015-N28-6a: estados de la asignación (RF-14.13)', () => {
    const conEstado = (
      statusId: AssignmentStatus,
      isAssignedForAnnex10 = true,
    ): Partial<EvaluationAssignmentOrmEntity> => ({
      id: 401,
      evaluatorId: 41,
      versionId: 100,
      statusId,
      isAssignedForAnnex10,
      version: {
        id: 100,
        protocolId: 50,
      } as unknown as ProtocolVersionOrmEntity,
    });
    const NO_ACTIVA =
      'La asignación todavía no está activa: la versión del protocolo no ha ingresado a evaluación.';
    const REASIGNADA =
      'Esta asignación ha sido reasignada y ya no está vigente.';

    it.each([
      [AssignmentStatus.SUGGESTED, new ConflictException(NO_ACTIVA)],
      [
        AssignmentStatus.ARCHIVED,
        new ConflictException('La asignación no está vigente.'),
      ],
      [
        AssignmentStatus.REASIGNED_VENCIMIENTO,
        new BadRequestException(REASIGNADA),
      ],
      [AssignmentStatus.REASIGNED_COI, new BadRequestException(REASIGNADA)],
    ])(
      'rechaza el estado %s sin registrar la propuesta',
      async (statusId, esperado) => {
        mockEvalAssignmentRepo.findOne.mockResolvedValue(conEstado(statusId));

        await expect(
          service.submitPeerRiskLevel(401, 41, { riskLevelId: 2 }),
        ).rejects.toThrow(esperado);
        expect(mockRiskProposalRepo.create).not.toHaveBeenCalled();
        expect(mockRiskProposalRepo.save).not.toHaveBeenCalled();
        expect(mockEvalAssignmentRepo.save).not.toHaveBeenCalled();
      },
    );

    it('la comprobación de estado precede a la del Anexo 10', async () => {
      mockEvalAssignmentRepo.findOne.mockResolvedValue(
        conEstado(AssignmentStatus.SUGGESTED, false),
      );

      await expect(
        service.submitPeerRiskLevel(401, 41, { riskLevelId: 2 }),
      ).rejects.toThrow(new ConflictException(NO_ACTIVA));
    });

    it('la comprobación de propiedad sigue primero', async () => {
      mockEvalAssignmentRepo.findOne.mockResolvedValue(
        conEstado(AssignmentStatus.SUGGESTED),
      );

      await expect(
        service.submitPeerRiskLevel(401, 999, { riskLevelId: 2 }),
      ).rejects.toThrow(
        new BadRequestException(
          'No tiene permisos para responder esta asignación.',
        ),
      );
    });

    it.each([AssignmentStatus.ASSIGNED, AssignmentStatus.COMPLETED])(
      'acepta el estado %s y registra la propuesta',
      async (statusId) => {
        mockEvalAssignmentRepo.findOne.mockResolvedValue(conEstado(statusId));
        mockRiskProposalRepo.findOne.mockResolvedValue(null);
        mockRiskLevelRepo.findOne.mockResolvedValue({ id: 2, isActive: true });
        mockQueryBuilder.getMany.mockResolvedValue([
          { id: 401, versionId: 100, isAssignedForAnnex10: true },
          { id: 402, versionId: 100, isAssignedForAnnex10: true },
        ]);
        mockEvalAssignmentRepo.find.mockResolvedValue([]);

        await expect(
          service.submitPeerRiskLevel(401, 41, { riskLevelId: 2 }),
        ).resolves.toEqual({
          message: 'Propuesta de nivel de riesgo enviada exitosamente.',
        });
        expect(mockRiskProposalRepo.save).toHaveBeenCalled();
      },
    );

    it('my-pending no incluye las asignaciones en estado 5', async () => {
      const filas = [
        { id: 501, evaluatorId: 41, statusId: AssignmentStatus.SUGGESTED },
        { id: 502, evaluatorId: 41, statusId: AssignmentStatus.ASSIGNED },
      ];
      // El mock aplica el filtro de estados, como lo haría la base.
      mockEvalAssignmentRepo.find.mockImplementation(
        (options: { where: { statusId: { value: unknown } } }) => {
          const admitidos = [options.where.statusId.value].flat();
          return Promise.resolve(
            filas.filter((x) => admitidos.includes(x.statusId)),
          );
        },
      );
      mockRiskProposalRepo.findOne.mockResolvedValue(null);
      mockPeerRiskRepo.find.mockResolvedValue([]);

      const res = await service.getMyPendingPeerAssignments(41);

      expect(res.map((x) => x.id)).toEqual([502]);
    });
  });

  describe('TSK-002-N52: submit-risk sin convocatoria (deroga el guard de N48, RF-12.7 (4b))', () => {
    const canonicalAssignment48: Partial<EvaluationAssignmentOrmEntity> = {
      id: 301,
      evaluatorId: 901,
      versionId: 100,
      isAssignedForAnnex10: true,
      statusId: AssignmentStatus.ASSIGNED,
      version: {
        id: 100,
        protocolId: 50,
      } as unknown as ProtocolVersionOrmEntity,
    };
    const legacyAssignment48 = {
      id: 302,
      evaluatorId: 901,
      protocolId: 50,
      submittedAt: null,
      protocol: { id: 50 },
    };

    it('N52-U-21 (antes N48-U-01/02): camino canónico sin convocatoria -> no hay 403 (falla luego en propuesta ya enviada)', async () => {
      mockEvalAssignmentRepo.findOne.mockResolvedValue(canonicalAssignment48);
      mockFilterVersionIds.mockResolvedValue([]); // sin convocatoria
      mockRiskProposalRepo.findOne.mockResolvedValue({
        id: 900,
        assignmentId: 301,
        isCurrent: true,
      });

      await expect(
        service.submitPeerRiskLevel(301, 901, { riskLevelId: 2 }),
      ).rejects.toThrow(
        new BadRequestException(
          'Esta asignación ya ha sido evaluada y enviada para la ronda actual.',
        ),
      );
      expect(mockFilterVersionIds).not.toHaveBeenCalled();
    });

    it('N48-U-03: no-dueño camino canónico -> BadRequestException de propiedad', async () => {
      mockEvalAssignmentRepo.findOne.mockResolvedValue(canonicalAssignment48);
      mockFilterVersionIds.mockResolvedValue([]); // sin convocatoria

      await expect(
        service.submitPeerRiskLevel(301, 999, { riskLevelId: 2 }),
      ).rejects.toThrow(
        new BadRequestException(
          'No tiene permisos para responder esta asignación.',
        ),
      );
      expect(mockFilterVersionIds).not.toHaveBeenCalled();
    });

    it('N52-U-22 (antes N48-U-04/05): camino legacy sin convocatoria -> no hay 403 (falla luego en nivel de riesgo)', async () => {
      mockEvalAssignmentRepo.findOne.mockResolvedValue(null);
      mockPeerRiskRepo.findOne.mockResolvedValue(legacyAssignment48);
      mockFilterProtocolIds.mockResolvedValue([]); // sin convocatoria
      mockRiskLevelRepo.findOne.mockResolvedValue(null);

      await expect(
        service.submitPeerRiskLevel(302, 901, { riskLevelId: 2 }),
      ).rejects.toThrow(
        new NotFoundException(
          'Nivel de riesgo con ID 2 no encontrado o inactivo.',
        ),
      );
      expect(mockFilterProtocolIds).not.toHaveBeenCalled();
    });

    it('N48-U-06: no-dueño camino legacy -> BadRequestException de propiedad', async () => {
      mockEvalAssignmentRepo.findOne.mockResolvedValue(null);
      mockPeerRiskRepo.findOne.mockResolvedValue(legacyAssignment48);
      mockFilterProtocolIds.mockResolvedValue([]); // sin convocatoria

      await expect(
        service.submitPeerRiskLevel(302, 999, { riskLevelId: 2 }),
      ).rejects.toThrow(
        new BadRequestException(
          'No tiene permisos para responder esta asignación.',
        ),
      );
      expect(mockFilterProtocolIds).not.toHaveBeenCalled();
    });
  });

  describe('TSK-015-DT09: reportPath del camino canónico (RF-17.6 v1.7.21)', () => {
    const INFORME_AJENO =
      'La clave del informe no corresponde a este protocolo.';
    const asignacion = (): Partial<EvaluationAssignmentOrmEntity> => ({
      id: 601,
      evaluatorId: 61,
      versionId: 100,
      isAssignedForAnnex10: true,
      statusId: AssignmentStatus.ASSIGNED,
      version: {
        id: 100,
        protocolId: 50,
        protocol: { id: 50, isRiskLevelDesignated: false },
      } as unknown as ProtocolVersionOrmEntity,
    });

    beforeEach(() => {
      mockEvalAssignmentRepo.findOne.mockResolvedValue(asignacion());
      mockRiskProposalRepo.findOne.mockResolvedValue(null);
      mockRiskLevelRepo.findOne.mockResolvedValue({ id: 2, isActive: true });
      mockEvalAssignmentRepo.find.mockResolvedValue([]);
    });

    it.each([
      ['docEvaluacion de otro protocolo', 'protocols/51/docEvaluacion/x.pdf'],
      ['requisito del mismo protocolo', 'protocols/50/requirements/7/x.pdf'],
      ['resolución del mismo protocolo', 'protocols/50/resolutions/x.pdf'],
      ['prefijo desconocido', 'zz/x.pdf'],
      ['clave mal formada', '/uploads/protocols/50/docEvaluacion/x.pdf'],
    ])(
      'clave de %s → 400 sin registrar la propuesta',
      async (_caso, reportPath) => {
        await expect(
          service.submitPeerRiskLevel(601, 61, { riskLevelId: 2, reportPath }),
        ).rejects.toThrow(new BadRequestException(INFORME_AJENO));
        expect(mockRiskProposalRepo.create).not.toHaveBeenCalled();
        expect(mockRiskProposalRepo.save).not.toHaveBeenCalled();
        expect(mockAuditLogRepo.save).not.toHaveBeenCalled();
        expect(mockProtocolOrmRepo.save).not.toHaveBeenCalled();
      },
    );

    it('su propia clave docEvaluacion → registra la propuesta con esa clave', async () => {
      const reportPath = 'protocols/50/docEvaluacion/informe.pdf';

      await expect(
        service.submitPeerRiskLevel(601, 61, { riskLevelId: 2, reportPath }),
      ).resolves.toEqual({
        message: 'Propuesta de nivel de riesgo enviada exitosamente.',
      });
      expect(mockRiskProposalRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({ assignmentId: 601, reportPath }),
      );
      expect(mockRiskProposalRepo.save).toHaveBeenCalled();
    });

    it('sin reportPath → registra la propuesta como antes', async () => {
      await expect(
        service.submitPeerRiskLevel(601, 61, { riskLevelId: 2 }),
      ).resolves.toEqual({
        message: 'Propuesta de nivel de riesgo enviada exitosamente.',
      });
      expect(mockRiskProposalRepo.save).toHaveBeenCalled();
    });

    it('el camino legacy (asignaciones_pares_riesgo) no recibe la guarda (DT-13)', async () => {
      mockEvalAssignmentRepo.findOne.mockResolvedValue(null);
      mockPeerRiskRepo.findOne.mockResolvedValue({
        id: 99,
        evaluatorId: 10,
        protocolId: 50,
        submittedAt: null,
        protocol: { id: 50 },
      });
      mockPeerRiskRepo.find.mockResolvedValue([
        { id: 99, submittedAt: new Date() },
        { id: 100, submittedAt: null },
      ]);

      await expect(
        service.submitPeerRiskLevel(99, 10, {
          riskLevelId: 2,
          reportPath: 'protocols/51/docEvaluacion/x.pdf',
        }),
      ).resolves.toEqual({
        message: 'Propuesta de nivel de riesgo enviada exitosamente.',
      });
      expect(mockPeerRiskRepo.save).toHaveBeenCalled();
    });
  });

  // TSK-015-N28-6j: getSubmitProtocolInfo lee las asignaciones de la versión activa
  describe('TSK-015-N28-6j: getSubmitProtocolInfo y versión activa', () => {
    const evalRepoMock = (): {
      findVersionByProtocolId: jest.Mock;
      findAssignmentsByVersionId: jest.Mock;
    } =>
      (
        service as unknown as {
          evaluationRepository: {
            findVersionByProtocolId: jest.Mock;
            findAssignmentsByVersionId: jest.Mock;
          };
        }
      ).evaluationRepository;

    it('con versión 2 activa consulta la v2 y devuelve sus asignaciones', async () => {
      mockProtocolOrmRepo.findOne.mockResolvedValueOnce({
        id: 50,
        activeVersion: { id: 300, versionNumber: 2 },
        versions: [],
      });
      evalRepoMock().findVersionByProtocolId.mockResolvedValueOnce({ id: 300 });
      evalRepoMock().findAssignmentsByVersionId.mockResolvedValueOnce([
        {
          id: 21,
          evaluatorId: 10,
          statusId: AssignmentStatus.ASSIGNED,
          isAssignedForAnnex10: false,
          evaluator: { fullName: 'Evaluadora V2' },
          assignedAt: null,
        },
      ]);

      const res = await service.getSubmitProtocolInfo(50, 1);

      expect(evalRepoMock().findVersionByProtocolId).toHaveBeenCalledWith(
        50,
        2,
      );
      expect(evalRepoMock().findAssignmentsByVersionId).toHaveBeenCalledWith(
        300,
      );
      expect(res.map((r) => r.id)).toEqual(['21']);
    });

    it('sin versión activa consulta la v1', async () => {
      mockProtocolOrmRepo.findOne.mockResolvedValueOnce({
        id: 50,
        activeVersion: undefined,
        versions: [],
      });
      evalRepoMock().findVersionByProtocolId.mockResolvedValueOnce(null);

      const res = await service.getSubmitProtocolInfo(50, 1);

      expect(evalRepoMock().findVersionByProtocolId).toHaveBeenCalledWith(
        50,
        1,
      );
      expect(evalRepoMock().findAssignmentsByVersionId).not.toHaveBeenCalled();
      expect(res).toEqual([]);
    });
  });

  // ─── TSK-015-DT23: RF-14.17 v1.7.25 — resolverEstadoTrasDesignacion (consenso) ───

  it('DT23-U-01: consenso con dictamenes completos → protocolo pasa a EVALUADO (14)', async () => {
    const canonicalAssignment: Partial<EvaluationAssignmentOrmEntity> = {
      id: 2,
      evaluatorId: 20,
      versionId: 100,
      isAssignedForAnnex10: true,
      statusId: AssignmentStatus.ASSIGNED,
      version: {
        id: 100,
        protocolId: 50,
      } as unknown as ProtocolVersionOrmEntity,
    };
    mockEvalAssignmentRepo.findOne.mockResolvedValue(canonicalAssignment);
    mockRiskLevelRepo.findOne.mockResolvedValue({
      id: 2,
      name: 'Riesgo Minimo',
      reviewType: 'EXPEDITA',
      isActive: true,
    });
    // La primera llamada a evalAssignmentRepo.find() la hace resolverEstadoTrasDesignacion
    mockEvalAssignmentRepo.find.mockResolvedValueOnce([
      { id: 1, statusId: AssignmentStatus.COMPLETED },
      { id: 2, statusId: AssignmentStatus.COMPLETED },
    ]);
    mockRiskProposalRepo.findOne
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        assignmentId: 1,
        riskLevelId: 2,
        isCurrent: true,
      })
      .mockResolvedValueOnce({
        assignmentId: 2,
        riskLevelId: 2,
        isCurrent: true,
      })
      .mockResolvedValueOnce({ id: 2, reviewType: 'EXPEDITA' });
    mockMgrEvalRepo.find.mockResolvedValueOnce([
      { assignmentId: 1, result: 1 },
      { assignmentId: 2, result: 2 },
    ]);
    const mockProtocol: Partial<ProtocolOrmEntity> = {
      id: 50,
      versionActualId: 100,
      riskLevelId: undefined,
      reviewType: undefined,
      isRiskLevelDesignated: false,
      statusId: 12,
      ceishCode: 'CEISH-2025-010',
    };
    mockProtocolOrmRepo.findOne.mockResolvedValue(mockProtocol);

    await service.submitPeerRiskLevel(2, 20, { riskLevelId: 2 });

    expect(mockProtocol.statusId).toBe(ProtocolStatus.EVALUADO);
  });

  it('DT23-U-02: consenso con dictamenes incompletos → protocolo queda en EN_EVALUACION (13)', async () => {
    const canonicalAssignment: Partial<EvaluationAssignmentOrmEntity> = {
      id: 2,
      evaluatorId: 20,
      versionId: 100,
      isAssignedForAnnex10: true,
      statusId: AssignmentStatus.ASSIGNED,
      version: {
        id: 100,
        protocolId: 50,
      } as unknown as ProtocolVersionOrmEntity,
    };
    mockEvalAssignmentRepo.findOne.mockResolvedValue(canonicalAssignment);
    mockRiskLevelRepo.findOne.mockResolvedValue({
      id: 2,
      name: 'Riesgo Minimo',
      reviewType: 'EXPEDITA',
      isActive: true,
    });
    // Note: consensus logic uses createQueryBuilder().getMany(), not evalAssignmentRepo.find()
    mockEvalAssignmentRepo.find.mockResolvedValueOnce([
      { id: 1, statusId: AssignmentStatus.COMPLETED },
      { id: 2, statusId: AssignmentStatus.ASSIGNED },
    ]);
    mockRiskProposalRepo.findOne
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        assignmentId: 1,
        riskLevelId: 2,
        isCurrent: true,
      })
      .mockResolvedValueOnce({
        assignmentId: 2,
        riskLevelId: 2,
        isCurrent: true,
      })
      .mockResolvedValueOnce({ id: 2, reviewType: 'EXPEDITA' });
    mockMgrEvalRepo.find.mockResolvedValueOnce([]);
    const mockProtocol: Partial<ProtocolOrmEntity> = {
      id: 50,
      versionActualId: 100,
      riskLevelId: undefined,
      reviewType: undefined,
      isRiskLevelDesignated: false,
      statusId: 12,
      ceishCode: 'CEISH-2025-010',
    };
    mockProtocolOrmRepo.findOne.mockResolvedValue(mockProtocol);

    await service.submitPeerRiskLevel(2, 20, { riskLevelId: 2 });

    expect(mockProtocol.statusId).toBe(ProtocolStatus.EN_EVALUACION);
  });
});

// ─── TSK-002-N25: RF-12.2f — designatePlenumRiskLevel (servicio) ─────────────

describe('EvaluationsService - designatePlenumRiskLevel', () => {
  let service: EvaluationsService;
  let mockProtocolOrmRepo: { findOne: jest.Mock; save: jest.Mock };
  let mockRiskLevelRepo: { findOne: jest.Mock };
  let mockConvocatoriaProtoRepo: { findOne: jest.Mock };
  let mockAuditLogRepo: { create: jest.Mock; save: jest.Mock };
  let mockEvalAssignmentRepo: { find: jest.Mock };
  let mockUserRepo: { find: jest.Mock };
  let mockEmailService: { sendRiskLevelDesignated: jest.Mock };
  let mockDataSource: { transaction: jest.Mock };
  let mockMgrAssignmentRepo: { find: jest.Mock };
  let mockMgrEvalRepo: { find: jest.Mock };

  const PROTOCOL_ID = 169;
  const MEETING_ID = '123e4567-e89b-42d3-a456-426614174000';
  const USER_ID = 99;

  const flushPromises = (): Promise<void> =>
    new Promise((resolve) => setImmediate(resolve));

  beforeEach(async () => {
    mockProtocolOrmRepo = {
      findOne: jest.fn(),
      save: jest.fn().mockImplementation((e) => Promise.resolve(e)),
    };
    mockRiskLevelRepo = { findOne: jest.fn() };
    mockConvocatoriaProtoRepo = { findOne: jest.fn() };
    mockAuditLogRepo = {
      create: jest
        .fn()
        .mockImplementation((dto: Partial<AuditLogOrmEntity>) => dto),
      save: jest.fn().mockResolvedValue({}),
    };
    mockEvalAssignmentRepo = { find: jest.fn().mockResolvedValue([]) };
    mockUserRepo = { find: jest.fn().mockResolvedValue([]) };
    mockEmailService = {
      sendRiskLevelDesignated: jest.fn().mockResolvedValue(undefined),
    };
    mockMgrAssignmentRepo = { find: jest.fn().mockResolvedValue([]) };
    mockMgrEvalRepo = { find: jest.fn().mockResolvedValue([]) };

    const mockManager = {
      getRepository: jest.fn().mockImplementation((entity) => {
        if (entity === ProtocolOrmEntity) return mockProtocolOrmRepo;
        if (entity === AuditLogOrmEntity) return mockAuditLogRepo;
        if (entity === EvaluationAssignmentOrmEntity)
          return mockMgrAssignmentRepo;
        if (entity === EvaluationOrmEntity) return mockMgrEvalRepo;
        return {};
      }),
    };
    mockDataSource = {
      transaction: jest
        .fn()
        .mockImplementation((cb: (manager: unknown) => Promise<unknown>) =>
          cb(mockManager),
        ),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        EvaluationsService,
        {
          provide: IEvaluationRepository,
          useValue: {
            findVersionByProtocolId: jest.fn(),
            findAssignmentsByVersionId: jest.fn(),
            saveAssignment: jest.fn(),
          },
        },
        { provide: IProtocolRepository, useValue: {} },
        { provide: ProtocolDeadlineService, useValue: {} },
        { provide: IEmailServicePort, useValue: mockEmailService },
        { provide: ConflictOfInterestService, useValue: {} },
        {
          provide: getRepositoryToken(EvaluationAssignmentOrmEntity),
          useValue: mockEvalAssignmentRepo,
        },
        { provide: getRepositoryToken(RiskProposalOrmEntity), useValue: {} },
        {
          provide: getRepositoryToken(PeerRiskAssignmentOrmEntity),
          useValue: {},
        },
        {
          provide: getRepositoryToken(RiskLevelOrmEntity),
          useValue: mockRiskLevelRepo,
        },
        {
          provide: getRepositoryToken(ProtocolOrmEntity),
          useValue: mockProtocolOrmRepo,
        },
        { provide: getRepositoryToken(UserOrmEntity), useValue: mockUserRepo },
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
          useValue: mockConvocatoriaProtoRepo,
        },
        { provide: PdfGeneratorService, useValue: {} },
        { provide: DocxGeneratorService, useValue: {} },
        { provide: IStorageService, useValue: {} },
        { provide: DataSource, useValue: mockDataSource },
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

  const baseProtocol = (): Partial<ProtocolOrmEntity> => ({
    id: PROTOCOL_ID,
    versionActualId: 141,
    statusId: ProtocolStatus.DISCREPANCIA_RIESGO,
    ceishCode: 'CEISH-2025-169',
    riskLevelId: undefined,
    isRiskLevelDesignated: false,
    reviewType: ReviewType.EXPEDITA,
  });

  const baseRiskLevel = () => ({
    id: 5,
    isActive: true,
    reviewType: 'EXPEDITA',
  });

  it('PL-U-01: riskLevelId fijado, isRiskLevelDesignated=true, EN_EVALUACION, auditoría con userId y meetingId', async () => {
    mockProtocolOrmRepo.findOne.mockResolvedValue(baseProtocol());
    mockRiskLevelRepo.findOne.mockResolvedValue(baseRiskLevel());
    mockConvocatoriaProtoRepo.findOne.mockResolvedValue({ id: 'conv-item' });

    const result = await service.designatePlenumRiskLevel(
      PROTOCOL_ID,
      { riskLevelId: 5, meetingId: MEETING_ID },
      USER_ID,
    );

    expect(result).toMatchObject({
      message: 'Nivel de riesgo designado en pleno exitosamente.',
      riskLevelId: 5,
      reviewType: ReviewType.EXPEDITA,
      statusId: ProtocolStatus.EN_EVALUACION,
    });
    expect(mockConvocatoriaProtoRepo.findOne).toHaveBeenCalledWith({
      where: { convocatoriaId: MEETING_ID, versionId: 141 },
    });
    expect(mockAuditLogRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: USER_ID,
        action: 'RISK_LEVEL_PLENO_DESIGNATED',
      }),
    );
    const createArg = (
      mockAuditLogRepo.create.mock.calls as [
        [{ newData: { riskLevelId: number; meetingId: string } }],
      ]
    )[0][0];
    expect(createArg.newData).toMatchObject({
      riskLevelId: 5,
      meetingId: MEETING_ID,
    });
    expect(mockAuditLogRepo.save).toHaveBeenCalledTimes(1);
  });

  it('PL-U-02: notificación usa versionActualId (141), no protocol.id (169)', async () => {
    mockProtocolOrmRepo.findOne.mockResolvedValue(baseProtocol());
    mockRiskLevelRepo.findOne.mockResolvedValue(baseRiskLevel());
    mockConvocatoriaProtoRepo.findOne.mockResolvedValue({ id: 'conv-item' });
    mockEvalAssignmentRepo.find.mockResolvedValue([]);

    await service.designatePlenumRiskLevel(
      PROTOCOL_ID,
      { riskLevelId: 5, meetingId: MEETING_ID },
      USER_ID,
    );
    await flushPromises();

    expect(mockEvalAssignmentRepo.find).toHaveBeenCalledTimes(1);
    const findCalls = mockEvalAssignmentRepo.find.mock.calls as [
      [{ where: { versionId: number } }],
    ];
    expect(findCalls[0][0]).toEqual(
      expect.objectContaining({ where: { versionId: 141 } }),
    );
  });

  it('PL-U-03: estado distinto de DISCREPANCIA_RIESGO → 409 ConflictException', async () => {
    mockProtocolOrmRepo.findOne.mockResolvedValue({
      ...baseProtocol(),
      statusId: ProtocolStatus.EN_EVALUACION,
    });

    await expect(
      service.designatePlenumRiskLevel(
        PROTOCOL_ID,
        { riskLevelId: 5, meetingId: MEETING_ID },
        USER_ID,
      ),
    ).rejects.toThrow('discrepancia de riesgo');
  });

  it('PL-U-04: convocatoria sin esta versión → 409 ConflictException', async () => {
    mockProtocolOrmRepo.findOne.mockResolvedValue(baseProtocol());
    mockRiskLevelRepo.findOne.mockResolvedValue(baseRiskLevel());
    mockConvocatoriaProtoRepo.findOne.mockResolvedValue(null);

    await expect(
      service.designatePlenumRiskLevel(
        PROTOCOL_ID,
        { riskLevelId: 5, meetingId: MEETING_ID },
        USER_ID,
      ),
    ).rejects.toThrow('convocatoria');
  });

  it('PL-U-05: nivel inactivo → 404 NotFoundException', async () => {
    mockProtocolOrmRepo.findOne.mockResolvedValue(baseProtocol());
    mockRiskLevelRepo.findOne.mockResolvedValue(null);

    await expect(
      service.designatePlenumRiskLevel(
        PROTOCOL_ID,
        { riskLevelId: 5, meetingId: MEETING_ID },
        USER_ID,
      ),
    ).rejects.toThrow('no encontrado o inactivo');
  });

  // ─── TSK-015-DT23: RF-14.17 v1.7.25 — resolverEstadoTrasDesignacion (pleno) ────

  it('DT23-U-03: pleno con dictamenes completos → protocolo pasa a EVALUADO (14)', async () => {
    mockProtocolOrmRepo.findOne.mockResolvedValue(baseProtocol());
    mockRiskLevelRepo.findOne.mockResolvedValue(baseRiskLevel());
    mockConvocatoriaProtoRepo.findOne.mockResolvedValue({ id: 'conv-item' });
    mockMgrAssignmentRepo.find.mockResolvedValueOnce([
      { id: 10, statusId: AssignmentStatus.COMPLETED },
      { id: 11, statusId: AssignmentStatus.COMPLETED },
    ]);
    mockMgrEvalRepo.find.mockResolvedValueOnce([
      { assignmentId: 10, result: 1 },
      { assignmentId: 11, result: 1 },
    ]);

    const result = await service.designatePlenumRiskLevel(
      PROTOCOL_ID,
      { riskLevelId: 5, meetingId: MEETING_ID },
      USER_ID,
    );

    expect(result).toMatchObject({ statusId: ProtocolStatus.EVALUADO });
  });

  it('DT23-U-04: pleno con dictamenes incompletos → protocolo queda en EN_EVALUACION (13)', async () => {
    mockProtocolOrmRepo.findOne.mockResolvedValue(baseProtocol());
    mockRiskLevelRepo.findOne.mockResolvedValue(baseRiskLevel());
    mockConvocatoriaProtoRepo.findOne.mockResolvedValue({ id: 'conv-item' });
    mockMgrAssignmentRepo.find.mockResolvedValueOnce([
      { id: 10, statusId: AssignmentStatus.COMPLETED },
      { id: 11, statusId: AssignmentStatus.ASSIGNED },
    ]);
    mockMgrEvalRepo.find.mockResolvedValueOnce([
      { assignmentId: 10, result: 1 },
    ]);

    const result = await service.designatePlenumRiskLevel(
      PROTOCOL_ID,
      { riskLevelId: 5, meetingId: MEETING_ID },
      USER_ID,
    );

    expect(result).toMatchObject({ statusId: ProtocolStatus.EN_EVALUACION });
  });

  it('DT23-U-05: sin versionActualId en el protocolo → queda en EN_EVALUACION (13)', async () => {
    mockProtocolOrmRepo.findOne.mockResolvedValue({
      ...baseProtocol(),
      versionActualId: null,
    });
    mockRiskLevelRepo.findOne.mockResolvedValue(baseRiskLevel());
    mockConvocatoriaProtoRepo.findOne.mockResolvedValue({ id: 'conv-item' });

    const result = await service.designatePlenumRiskLevel(
      PROTOCOL_ID,
      { riskLevelId: 5, meetingId: MEETING_ID },
      USER_ID,
    );

    expect(result).toMatchObject({ statusId: ProtocolStatus.EN_EVALUACION });
    // manager assignment repo never called when versionActualId is null
    expect(mockMgrAssignmentRepo.find).not.toHaveBeenCalled();
  });
});
