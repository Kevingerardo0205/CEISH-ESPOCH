/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/require-await, @typescript-eslint/no-unsafe-call */
import 'reflect-metadata';
import { NotFoundException, ConflictException } from '@nestjs/common';
import { ReassignEvaluatorUseCase } from './reassign-evaluator.use-case';
import { EvaluationAssignmentEntity } from '../../domain/entities/evaluation-assignment.entity';
import {
  EvaluatorProfile,
  ReassignmentReason,
} from '../../../../shared/enums/evaluator-enums';
import { AssignmentStatus } from '../../domain/enums/assignment-status.enum';
import { ReassignEvaluatorDto } from '../dtos/evaluator-dtos';

describe('ReassignEvaluatorUseCase (TSK-002-10)', () => {
  let repositoryMock: any;
  let eventEmitterMock: any;
  let conflictsMock: any;
  let useCase: ReassignEvaluatorUseCase;

  // ORM-like plain object (not instanceof EvaluationAssignmentEntity).
  // Uses non-dev ids: versionId=99, profileId=8 (JURIDICO in production catalog).
  const ormEntityMock = {
    id: 101,
    versionId: 99,
    evaluatorId: 15,
    profileId: 8,
    profile: { id: 8, name: 'JURIDICO' },
    version: { protocolId: 10 },
    statusId: AssignmentStatus.ASSIGNED,
    isAssignedForAnnex10: true,
    deadline: '2026-12-01',
  };

  beforeEach(() => {
    repositoryMock = {
      findAssignmentById: jest.fn().mockResolvedValue(ormEntityMock),
      findActiveAssignmentsByVersionId: jest.fn().mockResolvedValue([]),
      hasActiveProfile: jest.fn().mockResolvedValue(true),
      findReplenishmentContext: jest.fn().mockResolvedValue({
        protocolCode: 'CEISH-ESPOCH-EI-001-2026',
        principalInvestigatorId: 40,
        versionId: 99,
        versionNumber: 1,
        receptionStatusId: null,
      }),
      findEnrichmentInfo: jest.fn().mockResolvedValue({
        evaluatorEmail: 'nuevo.eval@espoch.edu.ec',
        evaluatorFullName: 'Dr. Nuevo Evaluador',
        ceishCode: 'CEISH-ESPOCH-EI-001-2026',
      }),
      executeReassignmentTransaction: jest
        .fn()
        .mockImplementation(async (params) => {
          return {
            outgoingAssignment: {
              id: params.outgoingAssignmentId,
              statusId: params.outgoingStatusId,
              evaluatorId: 15,
            },
            newAssignment: {
              id: 202,
              evaluatorId: params.newAssignment.evaluatorId,
              statusId: params.newAssignment.statusId,
              isAssignedForAnnex10: params.newAssignment.isAssignedForAnnex10,
              deadline: params.newAssignment.deadline,
              deadlineTimestamp: params.newAssignment.deadlineTimestamp,
            },
            auditHistory: {
              id: 1,
              previousAssignmentId: params.auditHistory.previousAssignmentId,
              previousEvaluatorId: params.auditHistory.previousEvaluatorId,
              newEvaluatorId: params.auditHistory.newEvaluatorId,
              newAssignmentId: 202,
              executedBy: params.auditHistory.executedBy,
              reassignmentReason: params.auditHistory.reason,
            },
          };
        }),
    };
    eventEmitterMock = {
      emit: jest.fn(),
    };
    conflictsMock = {
      checkConflict: jest
        .fn()
        .mockResolvedValue({ hasConflict: false, critical: false }),
    };
    useCase = new ReassignEvaluatorUseCase(
      repositoryMock,
      eventEmitterMock,
      conflictsMock,
    );
  });

  it('should successfully execute reassignment transaction with ORM entity (non-dev profileId=8) and emit notification event', async () => {
    const dto: ReassignEvaluatorDto = {
      currentAssignmentId: 101,
      replacementEvaluatorId: 25,
      replacementEvaluatorProfile: EvaluatorProfile.JURIDICO,
      reason: ReassignmentReason.CONFLICTO_INTERES,
      reasonDescription: 'El evaluador es familiar del investigador principal.',
    };

    const result = await useCase.execute(dto, 1);

    // 1. Busca la asignación saliente
    expect(repositoryMock.findAssignmentById).toHaveBeenCalledWith(101);

    // 2. Ejecuta la transacción atómica con profileId derivado de la entidad ORM
    expect(repositoryMock.executeReassignmentTransaction).toHaveBeenCalledTimes(
      1,
    );
    expect(repositoryMock.executeReassignmentTransaction).toHaveBeenCalledWith(
      expect.objectContaining({
        newAssignment: expect.objectContaining({ profileId: 8 }),
        auditHistory: expect.objectContaining({ profileId: 8 }),
      }),
    );
    expect(result.outgoingAssignment.status).toBe(
      AssignmentStatus.REASIGNED_COI,
    );
    expect(result.newAssignment.evaluatorId).toBe(25);
    expect(result.newAssignment.isAssignedForAnnex10).toBe(true);
    expect(result.newAssignment.deadlineDate).toBeNull();

    // 3. Dispara el evento de notificación para el evaluador entrante con campos enriquecidos (TSK-002-N17)
    expect(eventEmitterMock.emit).toHaveBeenCalledWith(
      'evaluator.assigned',
      expect.objectContaining({
        evaluatorId: 25,
        evaluatorProfile: EvaluatorProfile.JURIDICO,
        isAssignedForAnnex10: true,
        isReassignment: true,
        evaluatorEmail: 'nuevo.eval@espoch.edu.ec',
        evaluatorFullName: 'Dr. Nuevo Evaluador',
        protocolCode: 'CEISH-ESPOCH-EI-001-2026',
      }),
    );
  });

  it('should inherit fechaEntregaEvaluacion from active convocatoria when available (RF-12.7(e), TSK-002-N02)', async () => {
    // Mock devuelve Date (nueva firma); toCalendarDateString(2026-10-14T17:00Z) = '2026-10-14' en ECT
    repositoryMock.findActiveConvocatoriaDeadline = jest
      .fn()
      .mockResolvedValue(new Date('2026-10-14T17:00:00.000Z'));

    const dto: ReassignEvaluatorDto = {
      currentAssignmentId: 101,
      replacementEvaluatorId: 25,
      replacementEvaluatorProfile: EvaluatorProfile.JURIDICO,
      reason: ReassignmentReason.CONFLICTO_INTERES,
    };

    const result = await useCase.execute(dto, 1);

    expect(repositoryMock.findActiveConvocatoriaDeadline).toHaveBeenCalledWith(
      99,
    );
    expect(result.newAssignment.deadlineDate).toBe('2026-10-14');
  });

  it('VENCIMIENTO sin convocatoria → deadlineDate = fecha calendario now+24h (RF-12.7(e), TSK-002-N37)', async () => {
    // VENCIMIENTO ignora la convocatoria; findActiveConvocatoriaDeadline no debe llamarse
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-10-24T12:00:00.000Z'));
    try {
      const dto: ReassignEvaluatorDto = {
        currentAssignmentId: 101,
        replacementEvaluatorId: 25,
        replacementEvaluatorProfile: EvaluatorProfile.JURIDICO,
        reason: ReassignmentReason.VENCIMIENTO,
      };

      const result = await useCase.execute(dto, 1);

      // now = 2026-10-24T12:00:00Z; +24h = 2026-10-25T12:00:00Z; en ECT = 2026-10-25 07:00 → '2026-10-25'
      expect(result.newAssignment.deadlineDate).toBe('2026-10-25');
      expect(result.newAssignment.deadlineTimestamp).toEqual(
        new Date('2026-10-25T12:00:00.000Z'),
      );
      expect(repositoryMock.findActiveConvocatoriaDeadline).toBeUndefined();
    } finally {
      jest.useRealTimers();
    }
  });

  it('should throw error when trying to replace with a heterogeneous profile', async () => {
    // Domain entity path: profile mismatch validated by domain service
    repositoryMock.findAssignmentById.mockResolvedValue(
      new EvaluationAssignmentEntity({
        id: 101,
        protocolId: 10,
        evaluatorId: 15,
        evaluatorProfile: EvaluatorProfile.JURIDICO,
        isAssignedForAnnex10: true,
        deadlineDate: new Date(),
      }),
    );
    // Remove executeReassignmentTransaction so domain entities don't hit the ORM path
    delete repositoryMock.executeReassignmentTransaction;

    const dto: ReassignEvaluatorDto = {
      currentAssignmentId: 101,
      replacementEvaluatorId: 25,
      replacementEvaluatorProfile: EvaluatorProfile.SOCIEDAD_CIVIL,
      reason: ReassignmentReason.VENCIMIENTO,
    };

    await expect(useCase.execute(dto, 1)).rejects.toThrow(
      'El evaluador de reemplazo debe pertenecer exactamente al mismo perfil que el saliente',
    );
  });

  it('should throw BadRequestException if replacement evaluator is already assigned to the protocol', async () => {
    repositoryMock.findActiveAssignmentsByVersionId.mockResolvedValue([
      { id: 102, evaluatorId: 25, statusId: AssignmentStatus.ASSIGNED },
    ]);

    const dto: ReassignEvaluatorDto = {
      currentAssignmentId: 101,
      replacementEvaluatorId: 25,
      replacementEvaluatorProfile: EvaluatorProfile.JURIDICO,
      reason: ReassignmentReason.CONFLICTO_INTERES,
    };

    await expect(useCase.execute(dto, 1)).rejects.toThrow(
      'El evaluador de reemplazo ya se encuentra asignado a este protocolo.',
    );
  });

  it('should throw BadRequestException if replacement evaluator does not have the required active profile', async () => {
    repositoryMock.hasActiveProfile.mockResolvedValue(false);

    const dto: ReassignEvaluatorDto = {
      currentAssignmentId: 101,
      replacementEvaluatorId: 25,
      replacementEvaluatorProfile: EvaluatorProfile.JURIDICO,
      reason: ReassignmentReason.CONFLICTO_INTERES,
    };

    await expect(useCase.execute(dto, 1)).rejects.toThrow(
      'El evaluador de reemplazo no posee el perfil requerido activo.',
    );
  });

  it('should throw BadRequestException when outgoing evaluator has Ético profile (id=7)', async () => {
    repositoryMock.findAssignmentById.mockResolvedValue({
      id: 101,
      versionId: 99,
      evaluatorId: 15,
      profileId: 7,
      profile: { id: 7, name: 'ÉTICO' },
      version: { protocolId: 10 },
      statusId: AssignmentStatus.ASSIGNED,
      isAssignedForAnnex10: false,
      deadline: '2026-12-01',
    });

    const dto: ReassignEvaluatorDto = {
      currentAssignmentId: 101,
      replacementEvaluatorId: 25,
      replacementEvaluatorProfile: EvaluatorProfile.JURIDICO,
      reason: ReassignmentReason.CONFLICTO_INTERES,
    };

    await expect(useCase.execute(dto, 1)).rejects.toThrow(
      'El evaluador tiene perfil Ético (id=7), que no está soportado en el flujo de reasignación. Gestione la sustitución manualmente.',
    );
  });

  it('should throw BadRequestException when ORM entity is missing profileId and profile relation', async () => {
    repositoryMock.findAssignmentById.mockResolvedValue({
      id: 101,
      versionId: 99,
      evaluatorId: 15,
      profileId: undefined,
      profile: undefined,
      version: { protocolId: 10 },
      statusId: AssignmentStatus.ASSIGNED,
      isAssignedForAnnex10: false,
      deadline: '2026-12-01',
    });

    const dto: ReassignEvaluatorDto = {
      currentAssignmentId: 101,
      replacementEvaluatorId: 25,
      replacementEvaluatorProfile: EvaluatorProfile.JURIDICO,
      reason: ReassignmentReason.CONFLICTO_INTERES,
    };

    await expect(useCase.execute(dto, 1)).rejects.toThrow(
      'No se pudo determinar el perfil del evaluador saliente',
    );
  });

  it('should emit event WITHOUT enriched fields and log warning when findEnrichmentInfo throws (TSK-002-N17)', async () => {
    repositoryMock.findEnrichmentInfo = jest
      .fn()
      .mockRejectedValue(new Error('timeout'));

    const warnSpy = jest
      .spyOn(useCase['logger'], 'warn')
      .mockReturnValue(undefined);

    const dto: ReassignEvaluatorDto = {
      currentAssignmentId: 101,
      replacementEvaluatorId: 25,
      replacementEvaluatorProfile: EvaluatorProfile.JURIDICO,
      reason: ReassignmentReason.CONFLICTO_INTERES,
    };

    const result = await useCase.execute(dto, 1);

    // no lanza al caller; resultado correcto
    expect(result.newAssignment.evaluatorId).toBe(25);

    const [, eventPayload] = eventEmitterMock.emit.mock.calls[0] as [
      string,
      any,
    ];
    expect(eventPayload).not.toHaveProperty('evaluatorEmail');
    expect(eventPayload).not.toHaveProperty('evaluatorFullName');
    expect(eventPayload).not.toHaveProperty('protocolCode');

    // warning registrado en la misma ejecución
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('timeout'));
    warnSpy.mockRestore();
  });

  it('should emit event WITHOUT enriched fields and NOT throw when findEnrichmentInfo returns null (TSK-002-N17)', async () => {
    repositoryMock.findEnrichmentInfo = jest.fn().mockResolvedValue(null);

    const dto: ReassignEvaluatorDto = {
      currentAssignmentId: 101,
      replacementEvaluatorId: 25,
      replacementEvaluatorProfile: EvaluatorProfile.JURIDICO,
      reason: ReassignmentReason.CONFLICTO_INTERES,
    };

    const result = await useCase.execute(dto, 1);
    expect(result.newAssignment.evaluatorId).toBe(25);

    const [, eventPayload] = eventEmitterMock.emit.mock.calls[0] as [
      string,
      any,
    ];
    expect(eventPayload).not.toHaveProperty('evaluatorEmail');
    expect(eventPayload).not.toHaveProperty('evaluatorFullName');
    expect(eventPayload).not.toHaveProperty('protocolCode');
  });

  it('N37-U-01: VENCIMIENTO → deadlineTs = now+24h exactas, deadlineDate = fecha ECT (RF-12.7(e), TSK-002-N37)', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-11-01T00:00:00.000Z'));
    try {
      const dto: ReassignEvaluatorDto = {
        currentAssignmentId: 101,
        replacementEvaluatorId: 25,
        replacementEvaluatorProfile: EvaluatorProfile.JURIDICO,
        reason: ReassignmentReason.VENCIMIENTO,
      };

      const result = await useCase.execute(dto, 1);

      const expectedTs = new Date('2026-11-02T00:00:00.000Z');
      // 2026-11-02T00:00:00Z en ECT (UTC-5) = 2026-11-01 19:00 → fecha '2026-11-01'
      expect(result.newAssignment.deadlineTimestamp).toEqual(expectedTs);
      expect(result.newAssignment.deadlineDate).toBe('2026-11-01');
      expect(result.newAssignment.evaluatorId).toBe(25);
    } finally {
      jest.useRealTimers();
    }
  });

  it('N37-U-02: VENCIMIENTO con convocatoria activa → ignora convocatoria, usa now+24h (RF-12.7(e), TSK-002-N37)', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-11-01T00:00:00.000Z'));
    try {
      repositoryMock.findActiveConvocatoriaDeadline = jest
        .fn()
        .mockResolvedValue(new Date('2026-11-10T17:00:00.000Z'));

      const dto: ReassignEvaluatorDto = {
        currentAssignmentId: 101,
        replacementEvaluatorId: 25,
        replacementEvaluatorProfile: EvaluatorProfile.JURIDICO,
        reason: ReassignmentReason.VENCIMIENTO,
      };

      const result = await useCase.execute(dto, 1);

      // Debe ignorar la convocatoria y usar now+24h
      expect(
        repositoryMock.findActiveConvocatoriaDeadline,
      ).not.toHaveBeenCalled();
      expect(result.newAssignment.deadlineTimestamp).toEqual(
        new Date('2026-11-02T00:00:00.000Z'),
      );
      expect(result.newAssignment.deadlineDate).toBe('2026-11-01');
    } finally {
      jest.useRealTimers();
    }
  });

  it('N37-U-03: CONFLICTO_INTERES con convocatoria → hereda timestamp y fecha ECT (RF-12.7(e), TSK-002-N37)', async () => {
    // fecha_entrega_evaluacion: 2026-11-10T17:00:00Z = 2026-11-10 12:00 ECT → '2026-11-10'
    repositoryMock.findActiveConvocatoriaDeadline = jest
      .fn()
      .mockResolvedValue(new Date('2026-11-10T17:00:00.000Z'));

    const dto: ReassignEvaluatorDto = {
      currentAssignmentId: 101,
      replacementEvaluatorId: 25,
      replacementEvaluatorProfile: EvaluatorProfile.JURIDICO,
      reason: ReassignmentReason.CONFLICTO_INTERES,
    };

    const result = await useCase.execute(dto, 1);

    expect(repositoryMock.findActiveConvocatoriaDeadline).toHaveBeenCalledWith(
      99,
    );
    expect(result.newAssignment.deadlineTimestamp).toEqual(
      new Date('2026-11-10T17:00:00.000Z'),
    );
    expect(result.newAssignment.deadlineDate).toBe('2026-11-10');
  });

  it('N37-U-04: CONFLICTO_INTERES sin convocatoria → deadlineTs y deadlineDate null (RF-12.7(e), TSK-002-N37)', async () => {
    repositoryMock.findActiveConvocatoriaDeadline = jest
      .fn()
      .mockResolvedValue(null);

    const dto: ReassignEvaluatorDto = {
      currentAssignmentId: 101,
      replacementEvaluatorId: 25,
      replacementEvaluatorProfile: EvaluatorProfile.JURIDICO,
      reason: ReassignmentReason.CONFLICTO_INTERES,
    };

    const result = await useCase.execute(dto, 1);

    expect(result.newAssignment.deadlineTimestamp).toBeNull();
    expect(result.newAssignment.deadlineDate).toBeNull();
  });

  it('N36-U-01: VENCIMIENTO con mismo evaluador saliente → resultado exitoso, sin excepción (RF-12.3)', async () => {
    const dto: ReassignEvaluatorDto = {
      currentAssignmentId: 101,
      replacementEvaluatorId: 15, // mismo que ormEntityMock.evaluatorId
      replacementEvaluatorProfile: EvaluatorProfile.JURIDICO,
      reason: ReassignmentReason.VENCIMIENTO,
      reasonDescription: 'Plazo vencido; se reasigna al mismo evaluador.',
    };

    const result = await useCase.execute(dto, 1);

    expect(repositoryMock.executeReassignmentTransaction).toHaveBeenCalledTimes(
      1,
    );
    expect(result.newAssignment.evaluatorId).toBe(15);
    expect(result.outgoingAssignment.status).toBe(
      AssignmentStatus.REASIGNED_VENCIMIENTO,
    );
  });

  it('N36-U-02: CONFLICTO_INTERES con mismo evaluador saliente → ConflictException, sin persistencia (RF-12.3b)', async () => {
    const dto: ReassignEvaluatorDto = {
      currentAssignmentId: 101,
      replacementEvaluatorId: 15, // mismo que ormEntityMock.evaluatorId
      replacementEvaluatorProfile: EvaluatorProfile.JURIDICO,
      reason: ReassignmentReason.CONFLICTO_INTERES,
      reasonDescription:
        'El evaluador tiene conflicto de interés consigo mismo.',
    };

    await expect(useCase.execute(dto, 1)).rejects.toThrow(ConflictException);
    expect(
      repositoryMock.executeReassignmentTransaction,
    ).not.toHaveBeenCalled();
  });

  it('N36-U-03: CONFLICTO_INTERES con evaluador distinto → resultado exitoso (regresión RF-12.3b)', async () => {
    const dto: ReassignEvaluatorDto = {
      currentAssignmentId: 101,
      replacementEvaluatorId: 25, // distinto al saliente (id=15)
      replacementEvaluatorProfile: EvaluatorProfile.JURIDICO,
      reason: ReassignmentReason.CONFLICTO_INTERES,
      reasonDescription: 'El evaluador es coinvestigador.',
    };

    const result = await useCase.execute(dto, 1);

    expect(repositoryMock.executeReassignmentTransaction).toHaveBeenCalledTimes(
      1,
    );
    expect(result.newAssignment.evaluatorId).toBe(25);
    expect(result.outgoingAssignment.status).toBe(
      AssignmentStatus.REASIGNED_COI,
    );
  });

  it('N27-0-U-01: asignación en estado 7 (COMPLETED) → ConflictException, sin persistencia (RF-17.1 v1.6.8)', async () => {
    repositoryMock.findAssignmentById.mockResolvedValue({
      ...ormEntityMock,
      statusId: AssignmentStatus.COMPLETED,
    });

    const dto: ReassignEvaluatorDto = {
      currentAssignmentId: 101,
      replacementEvaluatorId: 25,
      replacementEvaluatorProfile: EvaluatorProfile.JURIDICO,
      reason: ReassignmentReason.VENCIMIENTO,
    };

    await expect(useCase.execute(dto, 1)).rejects.toThrow(ConflictException);
    await expect(useCase.execute(dto, 1)).rejects.toThrow(
      'No se puede reasignar una evaluación que ya fue enviada.',
    );
    expect(
      repositoryMock.executeReassignmentTransaction,
    ).not.toHaveBeenCalled();
  });

  describe('TSK-015-N28-6a: solo se reasigna una asignación en estado 6 (RF-14.13)', () => {
    const dto: ReassignEvaluatorDto = {
      currentAssignmentId: 101,
      replacementEvaluatorId: 25,
      replacementEvaluatorProfile: EvaluatorProfile.JURIDICO,
      reason: ReassignmentReason.VENCIMIENTO,
      reasonDescription: 'Motivo de prueba.',
    };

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
      'el estado %s responde 409 sin persistir ni avisar',
      async (statusId, mensaje) => {
        repositoryMock.findAssignmentById.mockResolvedValue({
          ...ormEntityMock,
          statusId,
        });

        await expect(useCase.execute(dto, 1)).rejects.toThrow(
          new ConflictException(mensaje),
        );
        expect(
          repositoryMock.executeReassignmentTransaction,
        ).not.toHaveBeenCalled();
        expect(eventEmitterMock.emit).not.toHaveBeenCalled();
      },
    );

    it('también con la entidad de dominio en estado 5', async () => {
      repositoryMock.findAssignmentById.mockResolvedValue(
        new EvaluationAssignmentEntity({
          id: 101,
          protocolId: 10,
          evaluatorId: 15,
          evaluatorProfile: EvaluatorProfile.JURIDICO,
          isAssignedForAnnex10: false,
          deadlineDate: null,
          status: AssignmentStatus.SUGGESTED,
        }),
      );

      await expect(useCase.execute(dto, 1)).rejects.toThrow(ConflictException);
      expect(
        repositoryMock.executeReassignmentTransaction,
      ).not.toHaveBeenCalled();
    });
  });

  describe('TSK-015-DT20: el reemplazante no puede ser del equipo investigador (RF-14.16)', () => {
    const reassignTo = (
      replacementEvaluatorId: number,
    ): ReassignEvaluatorDto => ({
      currentAssignmentId: 101,
      replacementEvaluatorId,
      replacementEvaluatorProfile: EvaluatorProfile.JURIDICO,
      reason: ReassignmentReason.CONFLICTO_INTERES,
      reasonDescription: 'Prueba DT-20',
    });
    const rejection = (promise: Promise<unknown>): Promise<Error> =>
      promise.then(
        () => {
          throw new Error('Se esperaba un rechazo');
        },
        (e: Error) => e,
      );

    it('DT20-U-01: reemplazante del equipo investigador → 409 con su ID, sin reasignar ni escribir historial ni avisar', async () => {
      conflictsMock.checkConflict.mockResolvedValue({
        hasConflict: true,
        critical: true,
      });

      const error = await rejection(useCase.execute(reassignTo(25), 1));

      expect(error).toBeInstanceOf(ConflictException);
      expect(error.message).toBe(
        'El evaluador con ID 25 forma parte del equipo investigador del protocolo.',
      );
      expect(conflictsMock.checkConflict).toHaveBeenCalledWith(10, 25);
      expect(
        repositoryMock.executeReassignmentTransaction,
      ).not.toHaveBeenCalled();
      expect(eventEmitterMock.emit).not.toHaveBeenCalled();
    });

    it('DT20-U-02: el investigador principal sin fila en el equipo → 409', async () => {
      const error = await rejection(useCase.execute(reassignTo(40), 1));

      expect(repositoryMock.findReplenishmentContext).toHaveBeenCalledWith(10);
      expect(error).toBeInstanceOf(ConflictException);
      expect(error.message).toBe(
        'El evaluador con ID 40 forma parte del equipo investigador del protocolo.',
      );
      expect(
        repositoryMock.executeReassignmentTransaction,
      ).not.toHaveBeenCalled();
    });

    it('DT20-U-03: un conflicto institucional no bloquea: la reasignación sigue', async () => {
      conflictsMock.checkConflict.mockResolvedValue({
        hasConflict: true,
        critical: false,
      });

      const result = await useCase.execute(reassignTo(25), 1);

      expect(
        repositoryMock.executeReassignmentTransaction,
      ).toHaveBeenCalledTimes(1);
      expect(result.newAssignment.evaluatorId).toBe(25);
    });

    it('DT20-U-04: la guarda N36 responde antes que la revisión del equipo', async () => {
      const error = await rejection(useCase.execute(reassignTo(15), 1));

      expect(error.message).toBe(
        'El evaluador reemplazante no puede ser el mismo que el evaluador saliente cuando el motivo es conflicto de interés.',
      );
      expect(conflictsMock.checkConflict).not.toHaveBeenCalled();
    });

    it('DT20-U-05: sin conflicto, la Validación 1 (ya asignado en la versión) responde como antes', async () => {
      repositoryMock.findActiveAssignmentsByVersionId.mockResolvedValue([
        { id: 102, evaluatorId: 25, statusId: AssignmentStatus.ASSIGNED },
      ]);

      await expect(useCase.execute(reassignTo(25), 1)).rejects.toThrow(
        'El evaluador de reemplazo ya se encuentra asignado a este protocolo.',
      );
      expect(conflictsMock.checkConflict).toHaveBeenCalledWith(10, 25);
    });
  });

  it('should throw NotFoundException if assignment not found', async () => {
    repositoryMock.findAssignmentById.mockResolvedValue(null);

    const dto: ReassignEvaluatorDto = {
      currentAssignmentId: 999,
      replacementEvaluatorId: 25,
      replacementEvaluatorProfile: EvaluatorProfile.JURIDICO,
      reason: ReassignmentReason.VENCIMIENTO,
    };

    await expect(useCase.execute(dto, 1)).rejects.toThrow(NotFoundException);
  });
});
