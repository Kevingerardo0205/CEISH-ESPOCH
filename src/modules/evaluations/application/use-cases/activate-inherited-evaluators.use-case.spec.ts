import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { ActivateInheritedEvaluatorsUseCase } from './activate-inherited-evaluators.use-case';
import { InheritEvaluatorsUseCase } from './inherit-evaluators.use-case';
import { InheritedEvaluatorsActivationModule } from '../../inherited-evaluators-activation.module';
import type { EvaluatorCandidateRow } from '../../domain/ports/evaluation.repository.port';
import { EvaluatorProfile } from '../../../../shared/enums/evaluator-enums';

/**
 * TSK-015-N28-6b y N28-6c-2 (spec-003 RF-14.12 v1.7.17): activación de los evaluadores heredados,
 * solo con el grupo completo.
 * El `manager` es un doble que responde cada sentencia SQL; el SQL real se prueba en el E2E.
 */

const PROTOCOLO_ID = 7;
const VERSION_ID = 20;
const PLAZO = 8;
/** Viernes 04/12/2026 10:00 de Guayaquil: el plazo vence el 16/12 a las 23:59:59.999 locales. */
const AHORA = new Date('2026-12-04T10:00:00-05:00');
const VENCE = new Date('2026-12-17T04:59:59.999Z');
const JURIDICO = 1;
const SOCIEDAD_CIVIL = 2;

interface Fila {
  id: number;
  evaluador_id: number;
  perfil_id: number | null;
  es_asignado_anexo_10: boolean;
}

function fila(id: number, perfil: number | null = 1): Fila {
  return {
    id,
    evaluador_id: id + 100,
    perfil_id: perfil,
    es_asignado_anexo_10: false,
  };
}

function candidato(
  userId: number,
  cambios: Partial<EvaluatorCandidateRow> = {},
): EvaluatorCandidateRow {
  return {
    userId,
    isActive: true,
    hasEvaluatorRole: true,
    profiles: [
      { profileId: JURIDICO, profileName: 'Jurídico' },
      { profileId: SOCIEDAD_CIVIL, profileName: 'Sociedad civil' },
    ],
    ...cambios,
  };
}

/** Grupo completo con meta 2: una fila que no es de Sociedad civil y otra que sí. */
function grupo(): Fila[] {
  return [fila(1), fila(2, SOCIEDAD_CIVIL)];
}

function crear(
  filas: Fila[],
  opciones: {
    candidatos?: EvaluatorCandidateRow[];
    convocatoria?: Date | null;
    falloRegistro?: Error;
    /** Evaluadores de la versión 1. */
    meta?: number;
    /** Estados de las asignaciones de la versión; por defecto, las filas en 5. */
    estados?: number[];
  } = {},
) {
  const heredadas = [...filas];
  const archivadas: number[] = [];
  const sentencias: Array<{ sql: string; params: unknown[] }> = [];
  const manager = {
    query: jest.fn((sql: string, params: unknown[] = []) => {
      sentencias.push({ sql: sql.replace(/\s+/g, ' ').trim(), params });
      if (sql.includes('FOR UPDATE')) return Promise.resolve(heredadas);
      if (sql.includes('herencia_evaluadores')) {
        return opciones.falloRegistro
          ? Promise.reject(opciones.falloRegistro)
          : Promise.resolve([[], 1]);
      }
      if (sql.includes('SELECT NOW()')) {
        return Promise.resolve([{ now: AHORA }]);
      }
      if (sql.includes('ANY($1')) {
        archivadas.push(...(params[0] as number[]));
        return Promise.resolve([[], archivadas.length]);
      }
      const activadas = heredadas.filter((f) => !archivadas.includes(f.id));
      return Promise.resolve([activadas, activadas.length]);
    }),
  };
  const repo = {
    findEvaluatorCandidates: jest
      .fn()
      .mockResolvedValue(
        opciones.candidatos ?? filas.map((f) => candidato(f.evaluador_id)),
      ),
    findActiveConvocatoriaDeadline: jest
      .fn()
      .mockResolvedValue(opciones.convocatoria ?? null),
    findEnrichmentInfo: jest.fn((evaluatorId: number) =>
      Promise.resolve({
        evaluatorEmail: `ev${evaluatorId}@example.test`,
        evaluatorFullName: `Evaluador ${evaluatorId}`,
        ceishCode: 'CEISH-ZZ-1',
        protocolTitle: 'Protocolo de prueba',
      }),
    ),
    findAssignmentsByVersionId: jest.fn().mockResolvedValue(
      (opciones.estados ?? filas.map(() => 5)).map((statusId) => ({
        statusId,
      })),
    ),
    countOriginEvaluators: jest.fn().mockResolvedValue(opciones.meta ?? 2),
  };
  const herencia = new InheritEvaluatorsUseCase(
    repo,
    { find: jest.fn().mockResolvedValue([]) },
    { sendHtml: jest.fn() },
  );
  const notifyOmitted = jest
    .spyOn(herencia, 'notifyOmitted')
    .mockResolvedValue(undefined);
  const notifyIncompleteGroup = jest
    .spyOn(herencia, 'notifyIncompleteGroup')
    .mockResolvedValue(undefined);
  const notifyFloor = jest
    .spyOn(herencia, 'notifyFloor')
    .mockResolvedValue(undefined);
  const eventEmitter = { emit: jest.fn() };
  const systemParams = { get: jest.fn().mockReturnValue(PLAZO) };
  const useCase = new ActivateInheritedEvaluatorsUseCase(
    repo,
    herencia,
    eventEmitter,
    systemParams,
  );
  const activar = (becameComplete = true) =>
    useCase.activate(manager, {
      protocolId: PROTOCOLO_ID,
      versionId: VERSION_ID,
      protocolCode: 'CEISH-ZZ-1',
      becameComplete,
    });
  const actualizacion = () =>
    sentencias.find((s) => s.sql.includes('fecha_asignacion = NOW()'));
  const eventos = () =>
    eventEmitter.emit.mock.calls as Array<[string, Record<string, unknown>]>;
  /** Sentencias sobre el registro de la herencia. */
  const historial = () =>
    sentencias.filter((s) => s.sql.includes('herencia_evaluadores'));
  return {
    activar,
    useCase,
    manager,
    repo,
    eventEmitter,
    notifyOmitted,
    notifyIncompleteGroup,
    notifyFloor,
    systemParams,
    sentencias,
    archivadas,
    actualizacion,
    eventos,
    historial,
  };
}

describe('ActivateInheritedEvaluatorsUseCase (TSK-015-N28-6b)', () => {
  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('una versión ya activada no cambia nada, no avisa y no consulta nada más', async () => {
    const t = crear([], { estados: [6] });

    const aviso = await t.activar();
    await aviso.send();

    expect(t.sentencias).toHaveLength(1);
    expect(t.repo.findEvaluatorCandidates).not.toHaveBeenCalled();
    expect(t.eventEmitter.emit).not.toHaveBeenCalled();
    expect(t.notifyOmitted).not.toHaveBeenCalled();
    expect(t.notifyIncompleteGroup).not.toHaveBeenCalled();
  });

  it('la activación nunca avisa del piso: el piso solo se avisa tras la copia (TSK-015-N28-6c-3b)', async () => {
    const t = crear([]);

    const aviso = await t.activar();
    await aviso.send();

    expect(t.notifyFloor).not.toHaveBeenCalled();
  });

  it('una versión sin activar y sin filas en 5 queda en «0 de 2» y avisa a la Presidencia', async () => {
    const t = crear([]);

    const aviso = await t.activar();
    await aviso.send();

    expect(t.actualizacion()).toBeUndefined();
    expect(t.eventEmitter.emit).not.toHaveBeenCalled();
    expect(t.notifyIncompleteGroup).toHaveBeenCalledWith(
      { protocolId: PROTOCOLO_ID, protocolCode: 'CEISH-ZZ-1' },
      {
        count: 0,
        required: 2,
        missingComposition: 'SOCIEDAD_CIVIL',
        complete: false,
      },
    );
  });

  it('bloquea las filas en estado 5 de la versión antes de cambiar nada', async () => {
    const t = crear(grupo());

    await t.activar();

    expect(t.sentencias[0].sql).toMatch(
      /WHERE version_id = \$1 AND estado_id = \$2 ORDER BY id FOR UPDATE$/,
    );
    expect(t.sentencias[0].params).toEqual([VERSION_ID, 5]);
  });

  it('pasa a 6 solo las filas en 5, con fecha de asignación y plazo; sin convocatoria las fechas de entrega quedan en NULL', async () => {
    const t = crear(grupo());

    await t.activar();

    const update = t.actualizacion()!;
    expect(update.sql).toContain('WHERE version_id = $1 AND estado_id = $2');
    expect(update.params).toEqual([VERSION_ID, 5, 6, VENCE, null, null]);
    expect(t.systemParams.get).toHaveBeenCalledWith(
      'plazo_revision_oficio_dias',
    );
  });

  it('con una convocatoria vigente guarda además la fecha de entrega', async () => {
    const entrega = new Date('2026-12-20T04:59:59.999Z');
    const t = crear(grupo(), { convocatoria: entrega });

    const aviso = await t.activar();
    await aviso.send();

    expect(t.repo.findActiveConvocatoriaDeadline).toHaveBeenCalledWith(
      VERSION_ID,
      t.manager,
    );
    expect(t.actualizacion()!.params.slice(4)).toEqual(['2026-12-19', entrega]);
    expect(t.eventos()[0][1].deadlineDate).toBe('2026-12-19');
  });

  it('no emite nada antes de send (los avisos van después del commit)', async () => {
    const t = crear(grupo(), {
      candidatos: [candidato(101), candidato(102, { isActive: false })],
    });

    const aviso = await t.activar();

    expect(t.eventEmitter.emit).not.toHaveBeenCalled();
    expect(t.notifyOmitted).not.toHaveBeenCalled();
    expect(t.notifyIncompleteGroup).not.toHaveBeenCalled();
    await aviso.send();
    expect(t.notifyIncompleteGroup).toHaveBeenCalledTimes(1);
  });

  it('emite un evaluator.assigned por fila activada con los mismos datos que la v1', async () => {
    const t = crear([fila(2, SOCIEDAD_CIVIL), fila(1)]);

    const aviso = await t.activar();
    await aviso.send();

    expect(t.eventos().map(([nombre]) => nombre)).toEqual([
      'evaluator.assigned',
      'evaluator.assigned',
    ]);
    expect(t.eventos()[0][1]).toEqual({
      assignmentId: 1,
      protocolId: PROTOCOLO_ID,
      evaluatorId: 101,
      evaluatorProfile: EvaluatorProfile.JURIDICO,
      isAssignedForAnnex10: false,
      deadlineDate: null,
      reviewBusinessDays: PLAZO,
      reviewDeadlineDate: '2026-12-16',
      evaluatorEmail: 'ev101@example.test',
      evaluatorFullName: 'Evaluador 101',
      protocolCode: 'CEISH-ZZ-1',
      protocolTitle: 'Protocolo de prueba',
    });
    expect(t.eventos()[1][1].assignmentId).toBe(2);
  });

  it.each([
    ['usuario inactivo', { isActive: false }, 'USUARIO_INACTIVO'],
    ['sin rol vigente', { hasEvaluatorRole: false }, 'SIN_ROL_EVALUADOR'],
    ['perfil de la asignación inactivo', { profiles: [] }, 'PERFIL_INACTIVO'],
  ])(
    '%s al activar: la fila pasa a 8, nadie se activa y se informa a la Secretaría y a la Presidencia',
    async (_caso, cambios, motivo) => {
      const t = crear(grupo(), {
        candidatos: [candidato(101), candidato(102, cambios)],
      });

      const aviso = await t.activar();
      await aviso.send();

      const archivo = t.sentencias.find((s) => s.sql.includes('ANY($1'))!;
      expect(archivo.params).toEqual([[2], 8]);
      expect(t.actualizacion()).toBeUndefined();
      expect(t.eventEmitter.emit).not.toHaveBeenCalled();
      expect(t.systemParams.get).not.toHaveBeenCalled();
      expect(t.notifyOmitted).toHaveBeenCalledWith(
        { protocolId: PROTOCOLO_ID, protocolCode: 'CEISH-ZZ-1' },
        [{ evaluatorId: 102, reason: motivo }],
      );
      expect(t.notifyIncompleteGroup).toHaveBeenCalledWith(
        { protocolId: PROTOCOLO_ID, protocolCode: 'CEISH-ZZ-1' },
        {
          count: 1,
          required: 2,
          missingComposition: 'SOCIEDAD_CIVIL',
          complete: false,
        },
      );
    },
  );

  it('con el grupo completo archiva al no elegible antes de pasar a 6 al resto', async () => {
    const t = crear([...grupo(), fila(3)], {
      candidatos: [
        candidato(101),
        candidato(102),
        candidato(103, { isActive: false }),
      ],
    });

    const aviso = await t.activar();
    await aviso.send();

    const archivo = t.sentencias.find((s) => s.sql.includes('ANY($1'))!;
    expect(archivo.params).toEqual([[3], 8]);
    // El archivado va antes del UPDATE a 6, que ya no encuentra esa fila en 5.
    expect(t.sentencias.indexOf(archivo)).toBeLessThan(
      t.sentencias.indexOf(t.actualizacion()!),
    );
    expect(t.eventos().map(([, p]) => p.evaluatorId)).toEqual([101, 102]);
    expect(t.notifyOmitted).toHaveBeenCalledWith(
      { protocolId: PROTOCOLO_ID, protocolCode: 'CEISH-ZZ-1' },
      [{ evaluatorId: 103, reason: 'USUARIO_INACTIVO' }],
    );
    expect(t.notifyIncompleteGroup).not.toHaveBeenCalled();
  });

  it('una asignación sin perfil_id se activa y su evento va sin evaluatorProfile', async () => {
    const t = crear([fila(1, SOCIEDAD_CIVIL), fila(2, null)]);

    const aviso = await t.activar();
    await aviso.send();

    expect(t.eventos()).toHaveLength(2);
    expect(t.eventos()[1][1]).not.toHaveProperty('evaluatorProfile');
    expect(t.eventos()[1][1].evaluatorEmail).toBe('ev102@example.test');
  });

  it('un fallo al emitir un aviso no lanza y no impide los demás', async () => {
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const t = crear(grupo());
    t.eventEmitter.emit.mockImplementationOnce(() => {
      throw new Error('correo caído');
    });

    const aviso = await t.activar();

    await expect(aviso.send()).resolves.toBeUndefined();
    expect(t.eventEmitter.emit).toHaveBeenCalledTimes(2);
  });

  describe('registro de la herencia (TSK-015-N28-6c-1, RF-14.15)', () => {
    const dosOmitidos = (falloRegistro?: Error) =>
      crear([fila(1), fila(2), fila(3)], {
        falloRegistro,
        candidatos: [
          candidato(101),
          candidato(102, { isActive: false }),
          candidato(103, { hasEvaluatorRole: false }),
        ],
      });

    it('al archivar marca motivo y momento ACTIVACION con un solo UPDATE de la versión', async () => {
      const t = dosOmitidos();

      await t.activar();

      expect(t.historial()).toHaveLength(1);
      const [{ sql, params }] = t.historial();
      expect(sql).toMatch(/^UPDATE evaluacion\.herencia_evaluadores AS h /);
      expect(sql).toContain('SET motivo_omision = o.motivo, momento = $4');
      expect(sql).toContain(
        'unnest($2::int[], $3::text[]) AS o(evaluador_id, motivo)',
      );
      expect(sql).toContain(
        'WHERE h.version_id = $1 AND h.evaluador_id = o.evaluador_id',
      );
      expect(params).toEqual([
        VERSION_ID,
        [102, 103],
        ['USUARIO_INACTIVO', 'SIN_ROL_EVALUADOR'],
        'ACTIVACION',
      ]);
    });

    it('no pisa un motivo ya registrado: solo actualiza filas sin motivo', async () => {
      const t = dosOmitidos();

      await t.activar();

      expect(t.historial()[0].sql).toMatch(/AND h\.motivo_omision IS NULL$/);
    });

    it('nunca inserta: una versión sin historial sigue sin él', async () => {
      const t = dosOmitidos();

      const aviso = await t.activar();
      await aviso.send();

      expect(t.sentencias.filter((s) => /\bINSERT\b/i.test(s.sql))).toEqual([]);
    });

    it('sin archivados no toca el registro', async () => {
      const t = crear(grupo());

      await t.activar();

      expect(t.historial()).toEqual([]);
    });

    it('sobre una versión activada, como en una segunda activación, no escribe en el registro', async () => {
      const t = crear([], { estados: [6] });

      await t.activar();

      expect(t.historial()).toEqual([]);
    });

    it('un fallo al registrar se propaga y no se activa a nadie', async () => {
      // Sin el fallo, este grupo quedaría completo y se activaría.
      const t = crear([...grupo(), fila(3)], {
        falloRegistro: new Error('sin tabla'),
        candidatos: [
          candidato(101),
          candidato(102),
          candidato(103, { isActive: false }),
        ],
      });

      await expect(t.activar()).rejects.toThrow('sin tabla');
      expect(t.actualizacion()).toBeUndefined();
      expect(t.eventEmitter.emit).not.toHaveBeenCalled();
    });
  });

  describe('grupo completo (TSK-015-N28-6c-2, RF-14.12)', () => {
    const intentar = (
      t: ReturnType<typeof crear>,
      cambios: { becameComplete?: boolean; declaration?: boolean } = {},
    ) =>
      t.useCase.attempt(t.manager, {
        protocolId: PROTOCOLO_ID,
        versionId: VERSION_ID,
        protocolCode: 'CEISH-ZZ-1',
        becameComplete: false,
        ...cambios,
      });

    it.each<[string, Fila[], number, number, string | null]>([
      ['faltan personas', grupo(), 3, 3, null],
      ['número sin Sociedad civil', [fila(1), fila(2)], 2, 2, 'SOCIEDAD_CIVIL'],
      [
        'solo Sociedad civil',
        [fila(1, SOCIEDAD_CIVIL), fila(2, SOCIEDAD_CIVIL)],
        2,
        2,
        'NO_SOCIEDAD_CIVIL',
      ],
      [
        'la fila sin perfil no vale como Sociedad civil',
        [fila(1), fila(2, null)],
        2,
        2,
        'SOCIEDAD_CIVIL',
      ],
      ['meta 1 exige 2', [fila(1, SOCIEDAD_CIVIL)], 1, 2, 'NO_SOCIEDAD_CIVIL'],
      ['meta 0 exige 2', [fila(1, SOCIEDAD_CIVIL)], 0, 2, 'NO_SOCIEDAD_CIVIL'],
    ])(
      '%s: no activa, no fija plazos y devuelve el grupo',
      async (_caso, filas, meta, requerido, falta) => {
        const t = crear(filas, { meta });

        const intento = await intentar(t);
        await intento!.send();

        expect(intento).toMatchObject({
          activated: false,
          goal: meta,
          group: {
            count: filas.length,
            required: requerido,
            missingComposition: falta,
            complete: false,
          },
          declarationRejection: null,
        });
        expect(t.actualizacion()).toBeUndefined();
        expect(t.sentencias.some((s) => s.sql.includes('NOW()'))).toBe(false);
        expect(t.systemParams.get).not.toHaveBeenCalled();
        expect(t.repo.findActiveConvocatoriaDeadline).not.toHaveBeenCalled();
        expect(t.eventEmitter.emit).not.toHaveBeenCalled();
      },
    );

    it('con meta 4 activa solo cuando las cuatro están y son elegibles', async () => {
      const t = crear(
        [fila(1), fila(2, SOCIEDAD_CIVIL), fila(3), fila(4, null)],
        { meta: 4 },
      );

      const intento = await intentar(t);

      expect(intento!.activated).toBe(true);
      expect(t.actualizacion()).toBeDefined();
    });

    it('si la recepción no acaba de pasar a 10, no avisa a la Presidencia y sí a la Secretaría', async () => {
      const t = crear(grupo(), {
        candidatos: [candidato(101), candidato(102, { isActive: false })],
      });

      const aviso = await t.activar(false);
      await aviso.send();

      expect(t.notifyIncompleteGroup).not.toHaveBeenCalled();
      expect(t.notifyOmitted).toHaveBeenCalledWith(expect.anything(), [
        { evaluatorId: 102, reason: 'USUARIO_INACTIVO' },
      ]);
    });

    it('con el grupo completo no avisa a la Presidencia aunque la recepción pase a 10', async () => {
      const t = crear(grupo());

      const aviso = await t.activar(true);
      await aviso.send();

      expect(t.notifyIncompleteGroup).not.toHaveBeenCalled();
    });

    it.each([6, 7, 26, 27])(
      'con una fila en %i la versión está activada: attempt devuelve null y no cambia nada',
      async (estado) => {
        const t = crear(grupo(), { estados: [5, 5, estado] });

        await expect(intentar(t)).resolves.toBeNull();

        expect(t.sentencias).toHaveLength(1);
        expect(t.repo.countOriginEvaluators).not.toHaveBeenCalled();
      },
    );

    it('las filas archivadas no activan la versión', async () => {
      const t = crear(grupo(), { estados: [5, 5, 8] });

      await expect(intentar(t)).resolves.toMatchObject({ activated: true });
    });

    it('lee la activación, la meta y la elegibilidad con la transacción', async () => {
      const t = crear(grupo());

      await intentar(t);

      expect(t.repo.findAssignmentsByVersionId).toHaveBeenCalledWith(
        VERSION_ID,
        t.manager,
      );
      expect(t.repo.countOriginEvaluators).toHaveBeenCalledWith(
        PROTOCOLO_ID,
        t.manager,
      );
      expect(t.repo.findEvaluatorCandidates).toHaveBeenCalledWith(
        [101, 102],
        t.manager,
      );
    });

    describe('declaración «continuar con 2 o más»', () => {
      it('activa por debajo de lo requerido', async () => {
        const t = crear(grupo(), { meta: 4 });

        const intento = await intentar(t, { declaration: true });

        expect(intento).toMatchObject({
          activated: true,
          goal: 4,
          group: { count: 2, required: 4, complete: false },
          declarationRejection: null,
        });
        expect(t.actualizacion()).toBeDefined();
      });

      it.each<[string, Fila[], number, string]>([
        ['menos de 2', [fila(1, SOCIEDAD_CIVIL)], 4, 'TOO_FEW'],
        ['sin Sociedad civil', [fila(1), fila(2)], 4, 'COMPOSITION'],
        ['lo requerido alcanzado', grupo(), 2, 'REQUIRED_REACHED'],
      ])('%s: no activa y dice por qué', async (_c, filas, meta, motivo) => {
        const t = crear(filas, { meta });

        const intento = await intentar(t, { declaration: true });

        expect(intento!.activated).toBe(false);
        expect(intento!.declarationRejection).toMatchObject({ reason: motivo });
        expect(t.actualizacion()).toBeUndefined();
      });

      it('cuenta solo las filas elegibles', async () => {
        const t = crear(grupo(), {
          meta: 4,
          candidatos: [candidato(101), candidato(102, { isActive: false })],
        });

        const intento = await intentar(t, { declaration: true });

        expect(intento!.declarationRejection).toEqual({ reason: 'TOO_FEW' });
        expect(t.actualizacion()).toBeUndefined();
      });
    });
  });

  it('el módulo hoja no importa Protocols ni Reception', () => {
    const imports = Reflect.getMetadata(
      'imports',
      InheritedEvaluatorsActivationModule,
    ) as Array<{ module?: { name: string }; name?: string }>;

    expect(imports.map((i) => i.module?.name ?? i.name)).toEqual([
      'TypeOrmModule',
    ]);
  });
});
