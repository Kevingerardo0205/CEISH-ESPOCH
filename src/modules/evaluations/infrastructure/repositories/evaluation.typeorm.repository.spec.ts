/* eslint-disable @typescript-eslint/unbound-method, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-member-access */
import { DataSource, QueryRunner, Repository } from 'typeorm';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { EvaluationTypeOrmRepository } from './evaluation.typeorm.repository';
import { EvaluationAssignmentOrmEntity } from '../database/evaluation-assignment.entity.orm';
import { EvaluatorProfileOrmEntity } from '../database/evaluator-profile.entity.orm';
import { ProtocolVersionOrmEntity } from '../database/protocol-version.entity.orm';
import { UserOrmEntity } from '../../../auth/infrastructure/database/user.entity.orm';
import { EvaluationOrmEntity } from '../database/evaluation.entity.orm';
import { EvaluationResponseDetailOrmEntity } from '../database/evaluation-response-detail.entity.orm';
import { AssignmentHistoryOrmEntity } from '../database/entities/assignment-history.orm-entity';
import { AssignmentStatus } from '../../domain/enums/assignment-status.enum';

describe('EvaluationTypeOrmRepository (TSK-002-08)', () => {
  let repository: EvaluationTypeOrmRepository;
  let assignmentRepoMock: jest.Mocked<
    Repository<EvaluationAssignmentOrmEntity>
  >;
  let profileRepoMock: jest.Mocked<Repository<EvaluatorProfileOrmEntity>>;
  let versionRepoMock: jest.Mocked<Repository<ProtocolVersionOrmEntity>>;
  let userRepoMock: jest.Mocked<Repository<UserOrmEntity>>;
  let evaluationRepoMock: jest.Mocked<Repository<EvaluationOrmEntity>>;
  let detailRepoMock: jest.Mocked<
    Repository<EvaluationResponseDetailOrmEntity>
  >;
  let dataSourceMock: jest.Mocked<DataSource>;
  let queryRunnerMock: jest.Mocked<QueryRunner>;

  beforeEach(() => {
    queryRunnerMock = {
      connect: jest.fn(),
      startTransaction: jest.fn(),
      commitTransaction: jest.fn(),
      rollbackTransaction: jest.fn(),
      release: jest.fn(),
      query: jest.fn(),
      manager: {
        create: jest
          .fn()
          .mockImplementation((entityClass, data) => ({ ...data })),
        save: jest
          .fn()
          .mockImplementation((entityClass, data) => Promise.resolve(data)),
        findOne: jest.fn(),
      },
    } as any;

    dataSourceMock = {
      createQueryRunner: jest.fn().mockReturnValue(queryRunnerMock),
    } as any;

    assignmentRepoMock = {
      findOne: jest.fn(),
      find: jest.fn(),
      save: jest.fn(),
      delete: jest.fn(),
    } as any;

    profileRepoMock = {
      find: jest.fn(),
      findOne: jest.fn(),
      save: jest.fn(),
      update: jest.fn(),
    } as any;

    versionRepoMock = {
      findOne: jest.fn(),
      save: jest.fn(),
    } as any;

    userRepoMock = {
      createQueryBuilder: jest.fn(),
    } as any;

    evaluationRepoMock = {
      findOne: jest.fn(),
      find: jest.fn(),
      save: jest.fn(),
      query: jest.fn(),
    } as any;

    detailRepoMock = {
      find: jest.fn(),
      save: jest.fn(),
      delete: jest.fn(),
    } as any;

    repository = new EvaluationTypeOrmRepository(
      assignmentRepoMock,
      profileRepoMock,
      versionRepoMock,
      userRepoMock,
      evaluationRepoMock,
      detailRepoMock,
      dataSourceMock,
    );
  });

  describe('saveAssignmentsTransaction', () => {
    it('should save all assignments atomically in a transaction', async () => {
      const assignments = [
        {
          versionId: 10,
          evaluatorId: 1,
          profileId: 1,
          statusId: AssignmentStatus.ASSIGNED,
        },
        {
          versionId: 10,
          evaluatorId: 2,
          profileId: 2,
          statusId: AssignmentStatus.ASSIGNED,
        },
      ];

      (queryRunnerMock.manager.save as jest.Mock).mockResolvedValueOnce(
        assignments,
      );

      const result = await repository.saveAssignmentsTransaction(assignments);

      expect(dataSourceMock.createQueryRunner).toHaveBeenCalled();
      expect(queryRunnerMock.connect).toHaveBeenCalled();
      expect(queryRunnerMock.startTransaction).toHaveBeenCalled();
      expect(queryRunnerMock.manager.save).toHaveBeenCalled();
      expect(queryRunnerMock.commitTransaction).toHaveBeenCalled();
      expect(queryRunnerMock.release).toHaveBeenCalled();
      expect(result).toHaveLength(2);
    });

    it('should rollback transaction and release runner when saving fails', async () => {
      const assignments = [
        {
          versionId: 10,
          evaluatorId: 1,
          profileId: 1,
          statusId: AssignmentStatus.ASSIGNED,
        },
      ];

      (queryRunnerMock.manager.save as jest.Mock).mockRejectedValueOnce(
        new Error('DB Connection error'),
      );

      await expect(
        repository.saveAssignmentsTransaction(assignments),
      ).rejects.toThrow('DB Connection error');

      expect(queryRunnerMock.rollbackTransaction).toHaveBeenCalled();
      expect(queryRunnerMock.release).toHaveBeenCalled();
    });
  });

  describe('executeReassignmentTransaction', () => {
    it('should update outgoing assignment, create replacement, and record audit history atomically', async () => {
      const outgoingAssignment = {
        id: 100,
        versionId: 5,
        evaluatorId: 12,
        profileId: 1,
        statusId: AssignmentStatus.ASSIGNED,
      };

      (queryRunnerMock.manager.findOne as jest.Mock).mockResolvedValueOnce(
        outgoingAssignment,
      );
      (queryRunnerMock.manager.save as jest.Mock).mockImplementation(
        (entityClass, data) => {
          if (entityClass === EvaluationAssignmentOrmEntity) {
            return Promise.resolve({ ...data, id: data.id || 200 });
          }
          if (entityClass === AssignmentHistoryOrmEntity) {
            return Promise.resolve({ ...data, id: 1 });
          }
          return Promise.resolve(data);
        },
      );

      const params = {
        outgoingAssignmentId: 100,
        outgoingStatusId: AssignmentStatus.REASIGNED_VENCIMIENTO,
        newAssignment: {
          versionId: 5,
          evaluatorId: 15,
          profileId: 1,
          statusId: AssignmentStatus.ASSIGNED,
          isAssignedForAnnex10: true,
        },
        auditHistory: {
          previousEvaluatorId: 12,
          profileId: 1,
          reason: 'VENCIMIENTO',
          justification: 'Superó 15 días hábiles sin respuesta',
          newEvaluatorId: 15,
          executedBy: 1,
        },
      };

      const result = await repository.executeReassignmentTransaction(params);

      expect(queryRunnerMock.connect).toHaveBeenCalled();
      expect(queryRunnerMock.startTransaction).toHaveBeenCalled();
      expect(queryRunnerMock.manager.findOne).toHaveBeenCalledWith(
        EvaluationAssignmentOrmEntity,
        { where: { id: 100 }, lock: { mode: 'pessimistic_write' } },
      );
      expect(result.outgoingAssignment.statusId).toBe(
        AssignmentStatus.REASIGNED_VENCIMIENTO,
      );
      expect(result.newAssignment.evaluatorId).toBe(15);
      expect(result.auditHistory.previousAssignmentId).toBe(100);
      expect(result.auditHistory.newAssignmentId).toBe(200);
      expect(queryRunnerMock.commitTransaction).toHaveBeenCalled();
      expect(queryRunnerMock.release).toHaveBeenCalled();
    });

    it.each([
      [
        'enviada',
        AssignmentStatus.COMPLETED,
        'No se puede reasignar una evaluación que ya fue enviada.',
      ],
      [
        'reasignada',
        AssignmentStatus.REASIGNED_COI,
        'La asignación no está vigente.',
      ],
    ])(
      'TSK-015-DT36: si al bloquearla ya está %s → 409 sin escribir y con rollback',
      async (_caso, statusId, mensaje) => {
        (queryRunnerMock.manager.findOne as jest.Mock).mockResolvedValueOnce({
          id: 100,
          statusId,
        });

        await expect(
          repository.executeReassignmentTransaction({
            outgoingAssignmentId: 100,
            outgoingStatusId: AssignmentStatus.REASIGNED_COI,
            newAssignment: { versionId: 5, evaluatorId: 15 },
            auditHistory: {
              previousEvaluatorId: 12,
              newEvaluatorId: 15,
              reason: 'COI',
              executedBy: 1,
            },
          }),
        ).rejects.toThrow(new ConflictException(mensaje));

        expect(queryRunnerMock.manager.save).not.toHaveBeenCalled();
        expect(queryRunnerMock.commitTransaction).not.toHaveBeenCalled();
        expect(queryRunnerMock.rollbackTransaction).toHaveBeenCalled();
      },
    );

    it('should throw NotFoundException and rollback if outgoing assignment does not exist', async () => {
      (queryRunnerMock.manager.findOne as jest.Mock).mockResolvedValueOnce(
        null,
      );

      const params = {
        outgoingAssignmentId: 999,
        outgoingStatusId: AssignmentStatus.REASIGNED_COI,
        newAssignment: { versionId: 5, evaluatorId: 15 },
        auditHistory: {
          previousEvaluatorId: 12,
          newEvaluatorId: 15,
          reason: 'COI',
          executedBy: 1,
        },
      };

      await expect(
        repository.executeReassignmentTransaction(params),
      ).rejects.toThrow(NotFoundException);

      expect(queryRunnerMock.rollbackTransaction).toHaveBeenCalled();
      expect(queryRunnerMock.release).toHaveBeenCalled();
    });

    it('should rollback transaction if error occurs during reassignment steps', async () => {
      (queryRunnerMock.manager.findOne as jest.Mock).mockResolvedValueOnce({
        id: 100,
        statusId: AssignmentStatus.ASSIGNED,
      });
      (queryRunnerMock.manager.save as jest.Mock).mockRejectedValueOnce(
        new Error('FK violation'),
      );

      const params = {
        outgoingAssignmentId: 100,
        outgoingStatusId: AssignmentStatus.REASIGNED_COI,
        newAssignment: { versionId: 5, evaluatorId: 15 },
        auditHistory: {
          previousEvaluatorId: 12,
          newEvaluatorId: 15,
          reason: 'COI',
          executedBy: 1,
        },
      };

      await expect(
        repository.executeReassignmentTransaction(params),
      ).rejects.toThrow('FK violation');

      expect(queryRunnerMock.rollbackTransaction).toHaveBeenCalled();
      expect(queryRunnerMock.release).toHaveBeenCalled();
    });
  });

  describe('findActiveAssignmentsByVersionId', () => {
    it('should query assignments excluding reassigned statuses', async () => {
      const activeAssignments = [
        { id: 1, versionId: 10, statusId: AssignmentStatus.ASSIGNED },
        { id: 2, versionId: 10, statusId: AssignmentStatus.COMPLETED },
      ] as EvaluationAssignmentOrmEntity[];

      assignmentRepoMock.find.mockResolvedValueOnce(activeAssignments);
      // Orden DESC por id: el primer registro de cada asignación es el último dictamen (TSK-015-N28-6h).
      (evaluationRepoMock.find as jest.Mock).mockResolvedValueOnce([
        { id: 9, assignmentId: 2, result: 2 },
        { id: 5, assignmentId: 2, result: 3 },
      ]);

      const result = await repository.findActiveAssignmentsByVersionId(10);

      expect(assignmentRepoMock.find).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            versionId: 10,
          }),
          relations: ['evaluator', 'profile', 'version', 'version.protocol'],
        }),
      );
      expect(result).toEqual([
        expect.objectContaining({ id: 1, resultadoId: null }),
        expect.objectContaining({ id: 2, resultadoId: 2 }),
      ]);
    });

    it('should return no assignments and skip the evaluations query when there are none', async () => {
      assignmentRepoMock.find.mockResolvedValueOnce([]);

      const result = await repository.findActiveAssignmentsByVersionId(10);

      expect(result).toEqual([]);
      expect(evaluationRepoMock.find).not.toHaveBeenCalled();
    });
  });

  describe('basic queries', () => {
    it('should find assignment by id with relations', async () => {
      const assignment = { id: 1 } as EvaluationAssignmentOrmEntity;
      assignmentRepoMock.findOne.mockResolvedValueOnce(assignment);

      const result = await repository.findAssignmentById(1);
      expect(assignmentRepoMock.findOne).toHaveBeenCalledWith({
        where: { id: 1 },
        relations: ['evaluator', 'profile', 'version', 'version.protocol'],
      });
      expect(result).toBe(assignment);
    });

    it('should find pending suggestions', async () => {
      assignmentRepoMock.find.mockResolvedValueOnce([]);
      const result = await repository.findPendingSuggestions();
      expect(assignmentRepoMock.find).toHaveBeenCalledWith({
        where: { statusId: AssignmentStatus.SUGGESTED },
        relations: ['evaluator', 'profile', 'version', 'version.protocol'],
      });
      expect(result).toEqual([]);
    });

    it('should delete assignment by id', async () => {
      assignmentRepoMock.delete.mockResolvedValueOnce({ raw: [], affected: 1 });
      await repository.deleteAssignment(5);
      expect(assignmentRepoMock.delete).toHaveBeenCalledWith(5);
    });
  });

  describe('createAssignmentsForActiveVersion — versión mayor que 1 (TSK-015-N28-6c-3)', () => {
    const params = {
      protocolId: 7,
      reviewType: 'PLENO' as any,
      assignedByUserId: 3,
      evaluators: [
        { evaluatorId: 11, profileId: 1, isAssignedForAnnex10: true },
        { evaluatorId: 12, profileId: 2, isAssignedForAnnex10: false },
      ],
      computeReviewDeadline: (d: Date) => d,
    };
    const lock = [
      {
        id: 7,
        version_actual_id: 20,
        sometimiento_tiempos_aceptado: true,
        now: new Date('2026-12-01T10:00:00Z'),
      },
    ];
    const sqls = (): string[] =>
      queryRunnerMock.query.mock.calls.map((c) => String(c[0]));

    it('v2 → REPLENISHMENT_REQUIRED justo después de leer la versión: no lee recepción ni asignaciones, no escribe y revierte', async () => {
      queryRunnerMock.query
        .mockResolvedValueOnce(lock)
        .mockResolvedValueOnce([{ numero_version: 2 }]);

      const result = await repository.createAssignmentsForActiveVersion(params);

      expect(result).toEqual({ ok: false, reason: 'REPLENISHMENT_REQUIRED' });
      expect(queryRunnerMock.query).toHaveBeenCalledTimes(2);
      expect(sqls()[0]).toContain('FOR UPDATE');
      expect(sqls()[1]).toContain('numero_version');
      expect(sqls().join('\n')).not.toContain('recepcion.recepciones');
      expect(sqls().join('\n')).not.toContain('UPDATE public.protocolos');
      expect(queryRunnerMock.manager.save).not.toHaveBeenCalled();
      expect(queryRunnerMock.rollbackTransaction).toHaveBeenCalledTimes(1);
      expect(queryRunnerMock.commitTransaction).not.toHaveBeenCalled();
    });

    it('el número de versión llega como texto de la base: "3" también es mayor que 1', async () => {
      queryRunnerMock.query
        .mockResolvedValueOnce(lock)
        .mockResolvedValueOnce([{ numero_version: '3' }]);

      await expect(
        repository.createAssignmentsForActiveVersion(params),
      ).resolves.toEqual({ ok: false, reason: 'REPLENISHMENT_REQUIRED' });
    });

    it('un VERSION_MISMATCH se decide antes de leer el número de versión', async () => {
      queryRunnerMock.query.mockResolvedValueOnce(lock);

      const result = await repository.createAssignmentsForActiveVersion({
        ...params,
        expectedVersionId: 99,
      });

      expect(result).toEqual({ ok: false, reason: 'VERSION_MISMATCH' });
      expect(queryRunnerMock.query).toHaveBeenCalledTimes(1);
    });

    it('v1 → sigue: comprueba la recepción, guarda las filas y escribe tipo_revision', async () => {
      queryRunnerMock.query
        .mockResolvedValueOnce(lock)
        .mockResolvedValueOnce([{ numero_version: 1 }])
        .mockResolvedValueOnce([{}]) // recepción COMPLETO
        .mockResolvedValueOnce([]) // sin filas en 5 ni 6
        .mockResolvedValueOnce([]) // sin convocatoria vigente
        .mockResolvedValueOnce(undefined); // UPDATE tipo_revision

      const result = await repository.createAssignmentsForActiveVersion(params);

      expect(result.ok).toBe(true);
      expect(sqls().some((s) => s.includes('recepcion.recepciones'))).toBe(
        true,
      );
      expect(sqls().some((s) => s.includes('UPDATE public.protocolos'))).toBe(
        true,
      );
      expect(queryRunnerMock.manager.save).toHaveBeenCalledTimes(1);
      expect(queryRunnerMock.commitTransaction).toHaveBeenCalledTimes(1);
    });

    it('sin fila de versión se trata como v1 (no bloquea)', async () => {
      queryRunnerMock.query
        .mockResolvedValueOnce(lock)
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([]); // recepción incompleta

      const result = await repository.createAssignmentsForActiveVersion(params);

      expect(result).toEqual({ ok: false, reason: 'RECEPTION_NOT_COMPLETE' });
    });
  });

  describe('findWaitingProtocolIds (TSK-015-N28-6c-3)', () => {
    it('busca versiones vigentes > 1 sin filas en 6, 7, 26 ni 27 y sin convocatoria no cancelada', async () => {
      const query = jest.fn().mockResolvedValue([{ id: '7' }, { id: 9 }]);
      (dataSourceMock as any).query = query;

      const ids = await repository.findWaitingProtocolIds();

      expect(ids).toEqual([7, 9]);
      const [sql, args] = query.mock.calls[0];
      expect(sql).toContain('vp.numero_version > 1');
      expect(sql).toContain('p.version_actual_id');
      expect(sql).toContain('a.estado_id = ANY($1::int[])');
      expect(sql).toContain('cp.eliminado_en IS NULL AND c.estado <> $2');
      expect(args).toEqual([[6, 7, 26, 27], 'CANCELADA']);
    });
  });

  describe('findFollowUpAssignmentsByEvaluatorId (TSK-016-SG08f)', () => {
    it('rutaInformeInvestigador = ie.ruta_archivo (clave INFORME_SEGUIMIENTO), distinta de rutaInformePdf (Anexo 19)', async () => {
      const base = {
        informe_entregado_id: '31',
        convocatoria_id: 'c-1',
        numero_convocatoria: 'CEISH-2099-001',
        codigo_ceish: 'ZZ-1',
        titulo: 'Protocolo de prueba',
        tipo_hito: 'INFORME_AVANCE',
        numero_secuencia: '1',
        fecha_limite: '2099-01-10',
        ruta_archivo: 'protocols/5/follow-up/12/aaaa.pdf',
      };
      const query = jest.fn().mockResolvedValue([
        {
          ...base,
          id: '1',
          estado_id: 6,
          recomendacion: null,
          fecha_entrega_revision: null,
          ruta_informe_pdf: null,
        },
        {
          ...base,
          id: '2',
          estado_id: 7,
          recomendacion: 'APROBADO',
          fecha_entrega_revision: new Date('2099-01-05T15:00:00Z'),
          ruta_informe_pdf: 'protocols/5/follow-up/12/reviews/2.pdf',
        },
      ]);
      (dataSourceMock as any).query = query;

      const rows = await repository.findFollowUpAssignmentsByEvaluatorId(40);

      const [sql, args] = query.mock.calls[0];
      expect(sql).toContain('ie.ruta_archivo');
      expect(args).toEqual([40, 6, 7]);
      expect(rows.map((r) => [r.entregado, r.rutaInformeInvestigador])).toEqual(
        [
          [false, 'protocols/5/follow-up/12/aaaa.pdf'],
          [true, 'protocols/5/follow-up/12/aaaa.pdf'],
        ],
      );
      expect(rows.map((r) => r.rutaInformePdf)).toEqual([
        null,
        'protocols/5/follow-up/12/reviews/2.pdf',
      ]);
    });
  });
});
