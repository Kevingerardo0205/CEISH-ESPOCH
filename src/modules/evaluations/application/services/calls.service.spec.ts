import type { DataSource } from 'typeorm';
import { CallsService } from './calls.service';
import { EvaluationAssignmentOrmEntity } from '../../infrastructure/database/evaluation-assignment.entity.orm';
import { ProtocolOrmEntity } from '../../../protocols/infrastructure/database/protocol.entity.orm';
import { AssignmentStatus } from '../../domain/enums/assignment-status.enum';

/**
 * TSK-015-N28-6a (spec-003 RF-14.13): la convocatoria legacy (`createCall`) solo actualiza la fecha
 * límite de las asignaciones en estado 6.
 */
describe('CallsService.createCall — fecha límite solo en estado 6 (TSK-015-N28-6a)', () => {
  const VERSION_ID = 31;

  const asignacion = (id: number, statusId: AssignmentStatus) => ({
    id,
    versionId: VERSION_ID,
    statusId: Number(statusId),
    deadline: null as string | null,
  });

  type Asignacion = ReturnType<typeof asignacion>;

  function montar(asignaciones: Asignacion[]) {
    // El mock aplica el filtro recibido, como lo haría la base.
    const find = jest.fn(
      (_entity: unknown, options: { where: Partial<Asignacion> }) =>
        Promise.resolve(
          asignaciones.filter((a) =>
            Object.entries(options.where).every(
              ([campo, valor]) => a[campo as keyof Asignacion] === valor,
            ),
          ),
        ),
    );
    const save = jest.fn((_entity: unknown, data: object) =>
      Promise.resolve({
        id: 'conv-1',
        numeroConvocatoria: '001-2026',
        ...data,
      }),
    );
    const manager = {
      create: jest.fn((_entity: unknown, data: object) => ({ ...data })),
      save,
      find,
      findOne: jest.fn((entity: unknown) =>
        Promise.resolve(
          entity === ProtocolOrmEntity
            ? { id: 5, activeVersion: { id: VERSION_ID } }
            : null,
        ),
      ),
    };
    const queryRunner = {
      connect: jest.fn(),
      startTransaction: jest.fn(),
      commitTransaction: jest.fn(),
      rollbackTransaction: jest.fn(),
      release: jest.fn(),
      isTransactionActive: false,
      manager,
    };
    const sinUso = {} as never;
    const service = new CallsService(
      { count: jest.fn().mockResolvedValue(0) } as never,
      sinUso,
      sinUso,
      sinUso,
      sinUso,
      sinUso,
      sinUso,
      sinUso,
      sinUso,
      sinUso, // emailService: sin PDF no se envía ningún correo
      {
        generateCallPdf: jest.fn().mockRejectedValue(new Error('sin PDF')),
      } as never,
      sinUso,
      { createQueryRunner: () => queryRunner } as unknown as DataSource,
    );
    const guardadas = (): number[] =>
      save.mock.calls
        .filter(([entity]) => entity === EvaluationAssignmentOrmEntity)
        .map(([, data]) => (data as Asignacion).id);
    return { service, queryRunner, guardadas };
  }

  it('actualiza la fecha límite de la asignación en 6 y no toca 5, 7, 8, 26 ni 27', async () => {
    const asignaciones = [
      asignacion(1, AssignmentStatus.SUGGESTED),
      asignacion(2, AssignmentStatus.ASSIGNED),
      asignacion(3, AssignmentStatus.COMPLETED),
      asignacion(4, AssignmentStatus.ARCHIVED),
      asignacion(5, AssignmentStatus.REASIGNED_VENCIMIENTO),
      asignacion(6, AssignmentStatus.REASIGNED_COI),
    ];
    const { service, queryRunner, guardadas } = montar(asignaciones);

    await service.createCall({
      date: '2026-12-14',
      sessionType: 'ORDINARIA',
      protocolIds: [5],
    });

    expect(queryRunner.commitTransaction).toHaveBeenCalled();
    expect(guardadas()).toEqual([2]);
    expect(asignaciones[1].deadline).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    for (const otra of asignaciones.filter((a) => a.id !== 2)) {
      expect(otra.deadline).toBeNull();
    }
  });
});

/** TSK-SEC-05 (HU-001 q, decisión 169): del investigador principal solo salen id y fullName. */
describe('CallsService — investigador principal limitado (TSK-SEC-05)', () => {
  const protocolo = (id: number, conInvestigador = true) => ({
    id,
    title: `Protocolo ${id}`,
    createdAt: new Date(2026, 0, id),
    principalInvestigator: conInvestigador
      ? {
          id: 90,
          fullName: 'Investigador de Prueba',
          nationalId: 'ZZ_TEST_CEDULA',
          institutionalEmail: 'ip@prueba.test',
          resetPasswordTokenHash: 'hash-de-prueba',
        }
      : null,
  });

  const montar = (protocolos: unknown[], items: unknown[] = []) => {
    const qb = {
      innerJoinAndSelect: () => qb,
      leftJoinAndSelect: () => qb,
      where: () => qb,
      andWhere: () => qb,
      getMany: () => Promise.resolve(protocolos),
    };
    const sinUso = {} as never;
    return new CallsService(
      sinUso,
      { find: jest.fn().mockResolvedValue(items) } as never,
      sinUso,
      sinUso,
      sinUso,
      sinUso,
      sinUso,
      { createQueryBuilder: () => qb } as never,
      sinUso,
      sinUso,
      sinUso,
      sinUso,
      sinUso,
    );
  };

  const LIMITADO = { id: 90, fullName: 'Investigador de Prueba' };

  it('getPendingProtocolsForCall devuelve { id, fullName } y conserva el resto', async () => {
    const [con, sin] = await montar([
      protocolo(1),
      protocolo(2, false),
    ]).getPendingProtocolsForCall();
    expect(con).toEqual({ ...protocolo(1), principalInvestigator: LIMITADO });
    expect(sin.principalInvestigator).toBeNull();
  });

  it('findProtocolsByCallId devuelve { id, fullName } y admite un ítem sin protocolo', async () => {
    const res = await montar(
      [],
      [
        { id: 'a', orden: 1, protocolo: protocolo(1) },
        { id: 'b', orden: 2, protocolo: null },
      ],
    ).findProtocolsByCallId('conv');
    expect(res[0]).toEqual({
      id: 'a',
      orden: 1,
      protocolo: { ...protocolo(1), principalInvestigator: LIMITADO },
    });
    expect(res[1].protocolo).toBeNull();
  });
});
