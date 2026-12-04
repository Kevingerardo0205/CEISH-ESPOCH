import type { EntityManager } from 'typeorm';
import { In } from 'typeorm';
import { Logger } from '@nestjs/common';
import { InheritEvaluatorsUseCase } from './inherit-evaluators.use-case';
import type { EvaluatorCandidateRow } from '../../domain/ports/evaluation.repository.port';
import { EvaluationAssignmentOrmEntity } from '../../infrastructure/database/evaluation-assignment.entity.orm';
import { EvaluatorInheritanceOrmEntity } from '../../infrastructure/database/entities/evaluator-inheritance.orm-entity';
import type { UserOrmEntity } from '../../../auth/infrastructure/database/user.entity.orm';
import { AssignmentStatus } from '../../domain/enums/assignment-status.enum';

/**
 * TSK-015-N28-6a (spec-003 RF-14.5 v1.7.7): herencia de evaluadores. La copia real contra la base la
 * prueba `test/resolutions-herencia-evaluadores-v2.e2e-spec.ts`.
 */

const ANTERIOR = 99;
const NUEVA = 100;
const PARAMS = { previousVersionId: ANTERIOR, newVersionId: NUEVA };

type Fila = Partial<EvaluationAssignmentOrmEntity> & {
  id: number;
  versionId: number;
  evaluatorId: number;
  statusId: number;
};

function fila(
  id: number,
  evaluatorId: number,
  extra: Partial<Fila> = {},
): Fila {
  return {
    id,
    versionId: ANTERIOR,
    evaluatorId,
    profileId: 8,
    modalityId: 2,
    statusId: AssignmentStatus.COMPLETED,
    isAssignedForAnnex10: true,
    deadline: '2026-12-01',
    deadlineTimestamp: new Date('2026-12-01T23:00:00Z'),
    reviewDeadline: new Date('2026-12-02T04:59:59Z'),
    confirmedAt: new Date('2026-11-01T10:00:00Z'),
    actualSubmissionDate: new Date('2026-11-20T10:00:00Z'),
    evaluationReport: 'informe',
    recommendation: 1,
    reportPath: 'informes/a.pdf',
    assignedByUserId: 3,
    ...extra,
  };
}

function elegible(
  userId: number,
  extra: Partial<EvaluatorCandidateRow> = {},
): EvaluatorCandidateRow {
  return {
    userId,
    isActive: true,
    hasEvaluatorRole: true,
    profiles: [{ profileId: 8, profileName: 'JURIDICO' }],
    ...extra,
  };
}

/** Manager que aplica el filtro de versión y estados, como haría la base. */
function crearManager(filas: Fila[]) {
  const find = jest.fn(
    (
      _entity: unknown,
      options: {
        where: { versionId: number; statusId: { value: number[] } };
      },
    ) =>
      Promise.resolve(
        filas
          .filter(
            (f) =>
              f.versionId === options.where.versionId &&
              options.where.statusId.value.includes(f.statusId),
          )
          .sort((a, b) => b.id - a.id),
      ),
  );
  const create = jest.fn((_entity: unknown, data: object) => ({ ...data }));
  const save = jest.fn((_entity: unknown, rows: object[]) =>
    Promise.resolve(rows.map((r, i) => ({ id: 500 + i, ...r }))),
  );
  // Escritura fuera de la transacción: operativa para que usarla falle por aserción; nunca debe pasar.
  const fueraDeTransaccion = jest.fn((_entity: unknown, rows: object[]) =>
    Promise.resolve(rows.map((r, i) => ({ id: 900 + i, ...r }))),
  );
  const guardarSinEntidad = (rows: object[]) =>
    fueraDeTransaccion(EvaluationAssignmentOrmEntity, rows);
  const manager = {
    find,
    create,
    save,
    connection: {
      manager: { save: fueraDeTransaccion },
      getRepository: () => ({ save: guardarSinEntidad }),
    },
  } as unknown as EntityManager;
  const filasGuardadas = (entidad: unknown): Array<Record<string, unknown>> =>
    save.mock.calls
      .filter(([guardada]) => guardada === entidad)
      .flatMap(([, rows]) => rows as Array<Record<string, unknown>>);
  /** Copias guardadas en la versión nueva. */
  const guardadas = () => filasGuardadas(EvaluationAssignmentOrmEntity);
  /** Filas del registro de la herencia. */
  const historial = () => filasGuardadas(EvaluatorInheritanceOrmEntity);
  return { manager, find, save, fueraDeTransaccion, guardadas, historial };
}

function crear(candidatos: EvaluatorCandidateRow[] = []) {
  const repo = {
    findEvaluatorCandidates: jest.fn().mockResolvedValue(candidatos),
  };
  const users = {
    find: jest.fn<Promise<UserOrmEntity[]>, [unknown]>(),
  };
  const mailer = {
    sendHtml: jest
      .fn<Promise<void>, [string, string, string]>()
      .mockResolvedValue(undefined),
  };
  const useCase = new InheritEvaluatorsUseCase(repo, users, mailer);
  return { useCase, repo, users, mailer };
}

describe('InheritEvaluatorsUseCase.execute — copia (TSK-015-N28-6a, RF-14.5)', () => {
  const cuatro = [
    fila(1, 201, { statusId: AssignmentStatus.ASSIGNED }),
    fila(2, 202),
    fila(3, 203),
    fila(4, 204),
  ];
  const todos = [201, 202, 203, 204].map((id) => elegible(id));

  it('copia los 4 elegibles a la versión nueva en estado 5, sin plazo y sin Anexo 10', async () => {
    const { manager, guardadas } = crearManager(cuatro);
    const { useCase } = crear(todos);

    const res = await useCase.execute(manager, PARAMS);

    expect(res.omitted).toEqual([]);
    expect(res.inherited).toHaveLength(4);
    expect(guardadas().map((r) => r.evaluatorId)).toEqual([201, 202, 203, 204]);
    for (const copia of guardadas()) {
      expect(copia).toStrictEqual({
        versionId: NUEVA,
        evaluatorId: copia.evaluatorId,
        profileId: 8,
        modalityId: 2,
        statusId: AssignmentStatus.SUGGESTED,
        isAssignedForAnnex10: false,
        deadline: null,
        deadlineTimestamp: null,
        reviewDeadline: null,
      });
    }
  });

  it('sin número mínimo: copia 3 cuando el origen tiene 3', async () => {
    const { manager, guardadas } = crearManager(cuatro.slice(0, 3));
    const { useCase } = crear(todos);

    const res = await useCase.execute(manager, PARAMS);

    expect(res.inherited).toHaveLength(3);
    expect(guardadas()).toHaveLength(3);
  });

  it('con 3 elegibles de 4 copia 3 y devuelve el omitido', async () => {
    const { manager, guardadas } = crearManager(cuatro);
    const { useCase } = crear([
      ...todos.slice(0, 3),
      elegible(204, { isActive: false }),
    ]);

    const res = await useCase.execute(manager, PARAMS);

    expect(guardadas().map((r) => r.evaluatorId)).toEqual([201, 202, 203]);
    expect(res.omitted).toEqual([
      { evaluatorId: 204, reason: 'USUARIO_INACTIVO' },
    ]);
  });

  it('con 0 elegibles no copia a nadie, devuelve los 4 omitidos y los registra', async () => {
    const { manager, guardadas, historial } = crearManager(cuatro);
    const { useCase } = crear(
      todos.map((c) => ({ ...c, hasEvaluatorRole: false })),
    );

    const res = await useCase.execute(manager, PARAMS);

    expect(res.inherited).toEqual([]);
    expect(res.omitted).toHaveLength(4);
    expect(guardadas()).toEqual([]);
    expect(
      historial().map((r) => [
        r.evaluatorId,
        r.omissionReason,
        r.omissionStage,
      ]),
    ).toEqual(
      [201, 202, 203, 204].map((id) => [id, 'SIN_ROL_EVALUADOR', 'COPIA']),
    );
  });

  it('sin asignaciones de origen no consulta candidatos ni guarda, y no es error', async () => {
    const { manager, save } = crearManager([]);
    const { useCase, repo } = crear();

    await expect(useCase.execute(manager, PARAMS)).resolves.toEqual({
      inherited: [],
      omitted: [],
    });
    expect(repo.findEvaluatorCandidates).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });

  it('el origen son los estados 6 y 7 de la versión anterior; excluye 5, 8, 26 y 27', async () => {
    const filas = [
      fila(1, 201, { statusId: AssignmentStatus.SUGGESTED }),
      fila(2, 202, { statusId: AssignmentStatus.ASSIGNED }),
      fila(3, 203, { statusId: AssignmentStatus.COMPLETED }),
      fila(4, 204, { statusId: AssignmentStatus.ARCHIVED }),
      fila(5, 205, { statusId: AssignmentStatus.REASIGNED_VENCIMIENTO }),
      fila(6, 206, { statusId: AssignmentStatus.REASIGNED_COI }),
      fila(7, 207, { versionId: 98 }),
    ];
    const { manager, guardadas } = crearManager(filas);
    const { useCase, repo } = crear(
      [201, 202, 203, 204, 205, 206, 207].map((id) => elegible(id)),
    );

    await useCase.execute(manager, PARAMS);

    expect(guardadas().map((r) => r.evaluatorId)).toEqual([202, 203]);
    expect(repo.findEvaluatorCandidates).toHaveBeenCalledWith([202, 203]);
  });

  it('sin duplicados: de un evaluador con dos asignaciones copia la de id mayor', async () => {
    const filas = [
      fila(10, 201, { statusId: AssignmentStatus.ASSIGNED, profileId: 6 }),
      fila(12, 201, { profileId: 8, modalityId: 3 }),
    ];
    const { manager, guardadas } = crearManager(filas);
    const { useCase } = crear([
      elegible(201, {
        profiles: [
          { profileId: 6, profileName: 'METODOLOGICO' },
          { profileId: 8, profileName: 'JURIDICO' },
        ],
      }),
    ]);

    await useCase.execute(manager, PARAMS);

    expect(guardadas()).toHaveLength(1);
    expect(guardadas()[0]).toMatchObject({ profileId: 8, modalityId: 3 });
  });

  it.each([
    ['usuario inactivo o eliminado', { isActive: false }, 'USUARIO_INACTIVO'],
    ['sin rol de evaluador', { hasEvaluatorRole: false }, 'SIN_ROL_EVALUADOR'],
    ['perfil del origen inactivo', { profiles: [] }, 'PERFIL_INACTIVO'],
    [
      'solo tiene activo otro perfil',
      { profiles: [{ profileId: 9, profileName: 'SALUD' }] },
      'PERFIL_INACTIVO',
    ],
  ])('omite al evaluador: %s', async (_caso, cambios, motivo) => {
    const { manager, guardadas, historial } = crearManager([fila(1, 201)]);
    const { useCase } = crear([elegible(201, cambios)]);

    const res = await useCase.execute(manager, PARAMS);

    expect(res.omitted).toEqual([{ evaluatorId: 201, reason: motivo }]);
    expect(guardadas()).toEqual([]);
    expect(historial()).toStrictEqual([
      {
        versionId: NUEVA,
        evaluatorId: 201,
        sourceAssignmentId: 1,
        profileId: 8,
        omissionReason: motivo,
        omissionStage: 'COPIA',
      },
    ]);
  });

  it('omite al evaluador que la consulta de candidatos no devuelve', async () => {
    const { manager } = crearManager([fila(1, 201)]);
    const { useCase } = crear([]);

    const res = await useCase.execute(manager, PARAMS);

    expect(res.omitted).toEqual([
      { evaluatorId: 201, reason: 'USUARIO_INACTIVO' },
    ]);
  });

  it('un perfil Bioético (id 7) se hereda como cualquier otro (TSK-002-N50)', async () => {
    const { manager, guardadas } = crearManager([
      fila(1, 205, { profileId: 7 }),
    ]);
    const { useCase } = crear([
      elegible(205, {
        profiles: [{ profileId: 7, profileName: 'Bioético' }],
      }),
    ]);

    await useCase.execute(manager, PARAMS);

    expect(guardadas()[0]).toMatchObject({ profileId: 7, evaluatorId: 205 });
  });

  it('origen sin perfil_id y persona elegible: se copia con perfil_id NULL', async () => {
    const { manager, guardadas, historial } = crearManager([
      fila(1, 201, { profileId: null as unknown as undefined }),
    ]);
    // Sin ningún perfil activo: la elegibilidad se decide solo por la persona.
    const { useCase } = crear([elegible(201, { profiles: [] })]);

    const res = await useCase.execute(manager, PARAMS);

    expect(res.omitted).toEqual([]);
    expect(guardadas()).toHaveLength(1);
    expect(guardadas()[0].profileId).toBeNull();
    expect(historial()[0]).toMatchObject({
      profileId: null,
      omissionReason: null,
      omissionStage: null,
    });
  });

  it.each([
    ['inactiva', { isActive: false }, 'USUARIO_INACTIVO'],
    ['sin rol', { hasEvaluatorRole: false }, 'SIN_ROL_EVALUADOR'],
  ])(
    'origen sin perfil_id y persona %s: se omite',
    async (_caso, cambios, motivo) => {
      const { manager, guardadas, historial } = crearManager([
        fila(1, 201, { profileId: null as unknown as undefined }),
      ]);
      const { useCase } = crear([elegible(201, cambios)]);

      const res = await useCase.execute(manager, PARAMS);

      expect(res.omitted).toEqual([{ evaluatorId: 201, reason: motivo }]);
      expect(guardadas()).toEqual([]);
      expect(historial()).toHaveLength(1);
      expect(historial()[0]).toMatchObject({
        profileId: null,
        omissionReason: motivo,
        omissionStage: 'COPIA',
      });
    },
  );

  it('lee y escribe con el manager de la transacción, nunca por fuera', async () => {
    const { manager, find, save, fueraDeTransaccion } = crearManager(cuatro);
    const { useCase } = crear(todos);

    await useCase.execute(manager, PARAMS);

    expect(find).toHaveBeenCalledTimes(1);
    // El registro de la herencia y las copias.
    expect(save.mock.calls.map(([entidad]) => entidad)).toEqual([
      EvaluatorInheritanceOrmEntity,
      EvaluationAssignmentOrmEntity,
    ]);
    expect(fueraDeTransaccion).not.toHaveBeenCalled();
  });

  it('la copia se guarda con el EntityManager recibido y no con un repositorio global', async () => {
    const { manager, save, fueraDeTransaccion } = crearManager(cuatro);
    // Repositorio global completo: la copia anterior a N28-6a escribía por aquí.
    const repositorioGlobal = {
      findEvaluatorCandidates: jest.fn().mockResolvedValue(todos),
      saveAssignmentsTransaction: jest.fn((rows: object[]) =>
        Promise.resolve(rows.map((r, i) => ({ id: 900 + i, ...r }))),
      ),
    };
    const useCase = new InheritEvaluatorsUseCase(
      repositorioGlobal,
      { find: jest.fn() },
      { sendHtml: jest.fn() },
    );

    const res = await useCase.execute(manager, PARAMS);

    expect(repositorioGlobal.saveAssignmentsTransaction).not.toHaveBeenCalled();
    expect(fueraDeTransaccion).not.toHaveBeenCalled();
    expect(save).toHaveBeenCalledWith(
      EvaluationAssignmentOrmEntity,
      expect.arrayContaining([
        expect.objectContaining({ versionId: NUEVA, evaluatorId: 201 }),
      ]),
    );
    expect(res.inherited.map((r) => r.id)).toEqual([500, 501, 502, 503]);
  });

  it('copiar no envía correos ni consulta destinatarios', async () => {
    const { manager } = crearManager(cuatro);
    const { useCase, users, mailer } = crear([
      ...todos.slice(0, 3),
      elegible(204, { isActive: false }),
    ]);

    await useCase.execute(manager, PARAMS);

    expect(users.find).not.toHaveBeenCalled();
    expect(mailer.sendHtml).not.toHaveBeenCalled();
  });
});

describe('InheritEvaluatorsUseCase.execute — registro de la herencia (TSK-015-N28-6c-1, RF-14.15)', () => {
  const cuatro = [201, 202, 203, 204].map((id, i) => fila(i + 1, id));
  const todos = [201, 202, 203, 204].map((id) => elegible(id));
  const registro = (
    sourceAssignmentId: number,
    evaluatorId: number,
    extra: Record<string, unknown> = {},
  ) => ({
    versionId: NUEVA,
    evaluatorId,
    sourceAssignmentId,
    profileId: 8,
    omissionReason: null,
    omissionStage: null,
    ...extra,
  });

  it('guarda una fila por evaluador de origen; el heredado queda sin motivo ni momento', async () => {
    const { manager, historial } = crearManager(cuatro);
    const { useCase } = crear(todos);

    await useCase.execute(manager, PARAMS);

    expect(historial()).toStrictEqual([
      registro(1, 201),
      registro(2, 202),
      registro(3, 203),
      registro(4, 204),
    ]);
  });

  it('con un omitido, solo esa fila lleva motivo y momento COPIA', async () => {
    const { manager, historial } = crearManager(cuatro);
    const { useCase } = crear([
      ...todos.slice(0, 3),
      elegible(204, { isActive: false }),
    ]);

    await useCase.execute(manager, PARAMS);

    expect(historial()).toStrictEqual([
      registro(1, 201),
      registro(2, 202),
      registro(3, 203),
      registro(4, 204, {
        omissionReason: 'USUARIO_INACTIVO',
        omissionStage: 'COPIA',
      }),
    ]);
  });

  it('solo registra los orígenes 6 y 7, con la asignación de id mayor de cada evaluador', async () => {
    const { manager, historial } = crearManager([
      fila(10, 201, { statusId: AssignmentStatus.ASSIGNED, profileId: 6 }),
      fila(12, 201),
      fila(13, 202, { statusId: AssignmentStatus.SUGGESTED }),
      fila(14, 203, { statusId: AssignmentStatus.ARCHIVED }),
      fila(15, 204, { statusId: AssignmentStatus.REASIGNED_VENCIMIENTO }),
      fila(16, 205, { statusId: AssignmentStatus.REASIGNED_COI }),
    ]);
    const { useCase } = crear(todos);

    await useCase.execute(manager, PARAMS);

    expect(historial()).toStrictEqual([registro(12, 201)]);
  });

  it('el registro se escribe con el EntityManager de la transacción', async () => {
    const { manager, save, fueraDeTransaccion } = crearManager(cuatro);
    const { useCase } = crear(todos);

    await useCase.execute(manager, PARAMS);

    expect(save).toHaveBeenCalledWith(
      EvaluatorInheritanceOrmEntity,
      expect.arrayContaining([
        expect.objectContaining({ versionId: NUEVA, evaluatorId: 201 }),
      ]),
    );
    expect(fueraDeTransaccion).not.toHaveBeenCalled();
  });

  it('un fallo al guardar el registro se propaga y no llega a copiar', async () => {
    const { manager, save, guardadas } = crearManager(cuatro);
    const { useCase } = crear(todos);
    save.mockRejectedValueOnce(new Error('sin tabla'));

    await expect(useCase.execute(manager, PARAMS)).rejects.toThrow('sin tabla');
    // La única escritura intentada fue la del registro.
    expect(save).toHaveBeenCalledTimes(1);
    expect(guardadas()).toEqual([]);
  });
});

describe('InheritEvaluatorsUseCase.notifyOmitted — aviso a la Secretaría (TSK-015-N28-6a)', () => {
  const protocolo = { protocolId: 7, protocolCode: 'CEISH-ZZ-001' };
  const omitidos = [
    { evaluatorId: 201, reason: 'USUARIO_INACTIVO' as const },
    { evaluatorId: 202, reason: 'PERFIL_INACTIVO' as const },
  ];
  const secretarias = [
    { id: 1, institutionalEmail: 'sec1@zz.test' },
    { id: 2, institutionalEmail: 'sec2@zz.test' },
  ] as UserOrmEntity[];
  const personas = [
    { id: 201, fullName: 'ZZ <Uno>' },
    { id: 202, fullName: 'ZZ Dos' },
  ] as UserOrmEntity[];
  let warn: jest.SpyInstance;

  beforeEach(() => {
    warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    warn.mockRestore();
  });

  function preparado() {
    const piezas = crear();
    piezas.users.find
      .mockResolvedValueOnce(secretarias)
      .mockResolvedValueOnce(personas);
    return piezas;
  }

  it('envía un correo a cada usuario de Secretaría con los omitidos, el motivo y la consulta a la Presidencia', async () => {
    const { useCase, users, mailer } = preparado();

    await useCase.notifyOmitted(protocolo, omitidos);

    expect(users.find.mock.calls[0][0]).toEqual({
      where: { isActive: true, roles: { code: 'SECRETARIA' } },
      relations: ['roles'],
      select: { id: true, institutionalEmail: true },
    });
    expect(users.find.mock.calls[1][0]).toEqual({
      where: { id: In([201, 202]) },
      select: { id: true, fullName: true },
      withDeleted: true,
    });
    expect(mailer.sendHtml.mock.calls.map(([email]) => email)).toEqual([
      'sec1@zz.test',
      'sec2@zz.test',
    ]);
    const [, asunto, html] = mailer.sendHtml.mock.calls[0];
    expect(asunto).toContain('CEISH-ZZ-001');
    expect(html).toContain('ZZ &lt;Uno&gt; (usuario 201)');
    expect(html).toContain('usuario inactivo o eliminado');
    expect(html).toContain('ZZ Dos (usuario 202)');
    expect(html).toContain('perfil de evaluación inactivo');
    expect(html).toContain(
      'Consulte a la Presidencia el reemplazo: la Presidencia lo designa y lo registra.',
    );
  });

  it('deja constancia en el log con los usuarios omitidos', async () => {
    const { useCase } = preparado();

    await useCase.notifyOmitted(protocolo, omitidos);

    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining(
        'usuario 201 (USUARIO_INACTIVO), usuario 202 (PERFIL_INACTIVO)',
      ),
    );
  });

  it('sin omitidos no consulta ni envía', async () => {
    const { useCase, users, mailer } = crear();

    await useCase.notifyOmitted(protocolo, []);

    expect(users.find).not.toHaveBeenCalled();
    expect(mailer.sendHtml).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it('sin usuarios de Secretaría no envía y no falla', async () => {
    const { useCase, users, mailer } = crear();
    users.find.mockResolvedValue([]);

    await expect(
      useCase.notifyOmitted(protocolo, omitidos),
    ).resolves.toBeUndefined();
    expect(mailer.sendHtml).not.toHaveBeenCalled();
  });

  it('un fallo de correo no se propaga y no impide avisar a los demás', async () => {
    const { useCase, mailer } = preparado();
    mailer.sendHtml.mockRejectedValueOnce(new Error('SMTP caído'));

    await expect(
      useCase.notifyOmitted(protocolo, omitidos),
    ).resolves.toBeUndefined();
    expect(mailer.sendHtml).toHaveBeenCalledTimes(2);
  });

  it('un fallo al consultar destinatarios no se propaga', async () => {
    const { useCase, users, mailer } = crear();
    users.find.mockRejectedValue(new Error('sin conexión'));

    await expect(
      useCase.notifyOmitted(protocolo, omitidos),
    ).resolves.toBeUndefined();
    expect(mailer.sendHtml).not.toHaveBeenCalled();
  });
});

describe('InheritEvaluatorsUseCase.notifyIncompleteGroup — aviso a la Presidencia (TSK-015-N28-6c-2)', () => {
  const protocolo = { protocolId: 7, protocolCode: 'CEISH-<ZZ>' };
  const grupo = {
    count: 1,
    required: 4,
    missingComposition: 'SOCIEDAD_CIVIL' as const,
    complete: false,
  };
  const presidencia = [
    { id: 1, institutionalEmail: 'pre1@zz.test' },
    { id: 2, institutionalEmail: 'pre2@zz.test' },
  ] as UserOrmEntity[];
  let warn: jest.SpyInstance;

  beforeEach(() => {
    warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    warn.mockRestore();
  });

  it('avisa solo a las cuentas activas de Presidencia con lo que falta', async () => {
    const { useCase, users, mailer } = crear();
    users.find.mockResolvedValue(presidencia);

    await useCase.notifyIncompleteGroup(protocolo, grupo);

    expect(users.find.mock.calls).toEqual([
      [
        {
          where: { isActive: true, roles: { code: 'PRESIDENTE' } },
          relations: ['roles'],
          select: { id: true, institutionalEmail: true },
        },
      ],
    ]);
    expect(mailer.sendHtml.mock.calls.map(([email]) => email)).toEqual([
      'pre1@zz.test',
      'pre2@zz.test',
    ]);
    const [, asunto, html] = mailer.sendHtml.mock.calls[0];
    expect(asunto).toBe(
      'CEISH: falta completar evaluadores del protocolo CEISH-<ZZ>',
    );
    expect(html).toContain('CEISH-&lt;ZZ&gt;');
    expect(html).toContain(
      'falta completar evaluadores (1 de 4) · falta Sociedad civil',
    );
  });

  it('sin código de protocolo usa S/C', async () => {
    const { useCase, users, mailer } = crear();
    users.find.mockResolvedValue(presidencia);

    await useCase.notifyIncompleteGroup({ protocolId: 7 }, grupo);

    expect(mailer.sendHtml.mock.calls[0][1]).toContain('protocolo S/C');
  });

  it('sin usuarios de Presidencia no envía y no falla', async () => {
    const { useCase, users, mailer } = crear();
    users.find.mockResolvedValue([]);

    await expect(
      useCase.notifyIncompleteGroup(protocolo, grupo),
    ).resolves.toBeUndefined();
    expect(mailer.sendHtml).not.toHaveBeenCalled();
  });

  it('un fallo de correo no se propaga y no impide avisar a los demás', async () => {
    const { useCase, users, mailer } = crear();
    users.find.mockResolvedValue(presidencia);
    mailer.sendHtml.mockRejectedValueOnce(new Error('SMTP caído'));

    await expect(
      useCase.notifyIncompleteGroup(protocolo, grupo),
    ).resolves.toBeUndefined();
    expect(mailer.sendHtml).toHaveBeenCalledTimes(2);
  });

  it('un fallo al consultar destinatarios no se propaga', async () => {
    const { useCase, users, mailer } = crear();
    users.find.mockRejectedValue(new Error('sin conexión'));

    await expect(
      useCase.notifyIncompleteGroup(protocolo, grupo),
    ).resolves.toBeUndefined();
    expect(mailer.sendHtml).not.toHaveBeenCalled();
  });
});

describe('InheritEvaluatorsUseCase.notifyFloor — aviso del piso a la Presidencia (TSK-015-N28-6c-3b)', () => {
  const protocolo = { protocolId: 7, protocolCode: 'CEISH-<ZZ>' };
  const presidencia = [
    { id: 1, institutionalEmail: 'pre1@zz.test' },
    { id: 2, institutionalEmail: 'pre2@zz.test' },
  ] as UserOrmEntity[];
  let warn: jest.SpyInstance;

  beforeEach(() => {
    warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    warn.mockRestore();
  });

  it.each([0, 1])(
    'con %i heredado(s) avisa solo a las cuentas activas de Presidencia',
    async (inheritedCount) => {
      const { useCase, users, mailer } = crear();
      users.find.mockResolvedValue(presidencia);

      await useCase.notifyFloor(protocolo, 2, inheritedCount);

      expect(users.find.mock.calls).toEqual([
        [
          {
            where: { isActive: true, roles: { code: 'PRESIDENTE' } },
            relations: ['roles'],
            select: { id: true, institutionalEmail: true },
          },
        ],
      ]);
      expect(mailer.sendHtml.mock.calls.map(([email]) => email)).toEqual([
        'pre1@zz.test',
        'pre2@zz.test',
      ]);
    },
  );

  it('el correo dice la versión, el código, la cuenta y el mínimo', async () => {
    const { useCase, users, mailer } = crear();
    users.find.mockResolvedValue(presidencia);

    await useCase.notifyFloor(protocolo, 2, 1);

    const [, asunto, html] = mailer.sendHtml.mock.calls[0];
    expect(asunto).toBe(
      'CEISH: pocos evaluadores heredados en la nueva versión del protocolo CEISH-<ZZ>',
    );
    expect(html).toContain('La versión 2 del protocolo');
    expect(html).toContain('CEISH-&lt;ZZ&gt;');
    expect(html).toContain('quedó con 1 evaluador(es) heredado(s)');
    expect(html).toContain('por debajo del mínimo de 2');
    expect(html).toContain(
      'Revise la asignación antes de activar la convocatoria.',
    );
  });

  it('con 2 o más heredados no consulta ni envía', async () => {
    const { useCase, users, mailer } = crear();

    await useCase.notifyFloor(protocolo, 2, 2);
    await useCase.notifyFloor(protocolo, 2, 4);

    expect(users.find).not.toHaveBeenCalled();
    expect(mailer.sendHtml).not.toHaveBeenCalled();
  });

  it('sin usuarios de Presidencia no envía y no falla', async () => {
    const { useCase, users, mailer } = crear();
    users.find.mockResolvedValue([]);

    await expect(useCase.notifyFloor(protocolo, 2, 0)).resolves.toBeUndefined();
    expect(mailer.sendHtml).not.toHaveBeenCalled();
  });

  it('un fallo de correo no se propaga y no impide avisar a los demás', async () => {
    const { useCase, users, mailer } = crear();
    users.find.mockResolvedValue(presidencia);
    mailer.sendHtml.mockRejectedValueOnce(new Error('SMTP caído'));

    await expect(useCase.notifyFloor(protocolo, 2, 0)).resolves.toBeUndefined();
    expect(mailer.sendHtml).toHaveBeenCalledTimes(2);
  });

  it('un fallo al consultar destinatarios no se propaga', async () => {
    const { useCase, users, mailer } = crear();
    users.find.mockRejectedValue(new Error('sin conexión'));

    await expect(useCase.notifyFloor(protocolo, 2, 0)).resolves.toBeUndefined();
    expect(mailer.sendHtml).not.toHaveBeenCalled();
  });
});
