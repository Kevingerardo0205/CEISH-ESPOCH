import { ConflictException, NotFoundException } from '@nestjs/common';
import { EvaluatorProfile } from '../../../../shared/enums/evaluator-enums';
import type {
  EvaluatorCandidateRow,
  InheritanceOmissionRow,
  ReplenishmentContext,
} from '../../domain/ports/evaluation.repository.port';
import type { EvaluationAssignmentOrmEntity } from '../../infrastructure/database/evaluation-assignment.entity.orm';
import { GetEvaluatorReplenishmentUseCase } from './get-evaluator-replenishment.use-case';
import { InheritEvaluatorsUseCase } from './inherit-evaluators.use-case';

/**
 * TSK-015-N28-6c-2 (spec-003 RF-14.15 v1.7.17): estado derivado de la reposición. Las consultas SQL
 * las prueba `test/evaluations-replenishment.e2e-spec.ts`.
 */

const PROTOCOLO = 7;
const VERSION = 20;
const ETAPA = 'Falta completar evaluadores';

const PERFILES = {
  JUR: { id: 1, nombre: 'Jurídico' },
  SC: { id: 2, nombre: 'Sociedad civil' },
};
type Perfil = keyof typeof PERFILES | null;

interface Fila {
  evaluador: number;
  perfil: Perfil;
  estado?: number;
  elegible?: boolean;
}

function candidato(
  userId: number,
  cambios: Partial<EvaluatorCandidateRow> = {},
): EvaluatorCandidateRow {
  return {
    userId,
    isActive: true,
    hasEvaluatorRole: true,
    profiles: Object.values(PERFILES).map((p) => ({
      profileId: p.id,
      profileName: p.nombre,
    })),
    ...cambios,
  };
}

function asignacion(f: Fila, indice: number): EvaluationAssignmentOrmEntity {
  const perfil = f.perfil ? PERFILES[f.perfil] : null;
  return {
    id: indice + 1,
    versionId: VERSION,
    evaluatorId: f.evaluador,
    profileId: perfil?.id ?? null,
    statusId: f.estado ?? 5,
    evaluator: { fullName: `ZZ ${f.evaluador}` },
    profile: perfil ? { id: perfil.id, name: perfil.nombre } : null,
  } as unknown as EvaluationAssignmentOrmEntity;
}

interface Opciones {
  contexto?: Partial<ReplenishmentContext> | null;
  filas?: Fila[];
  meta?: number;
  agendada?: boolean;
  omitidos?: InheritanceOmissionRow[];
  /** Personas con rol de evaluador que devuelve la carga. */
  personas?: EvaluatorCandidateRow[];
  conCoi?: number[];
  criticos?: number[];
  /** Protocolos que devuelve `findWaitingProtocolIds` (por defecto, el del caso). */
  esperando?: number[];
}

function crear(opciones: Opciones = {}) {
  const filas = opciones.filas ?? [];
  const personas = opciones.personas ?? [];
  const contexto: ReplenishmentContext | null =
    opciones.contexto === null
      ? null
      : {
          protocolCode: 'CEISH-ZZ-1',
          principalInvestigatorId: 900,
          versionId: VERSION,
          versionNumber: 2,
          receptionStatusId: 10,
          ...opciones.contexto,
        };
  const porId = new Map<number, EvaluatorCandidateRow>(
    filas.map((f) => [
      f.evaluador,
      candidato(f.evaluador, { isActive: f.elegible ?? true }),
    ]),
  );
  for (const p of personas) porId.set(p.userId, p);

  const repo = {
    findWaitingProtocolIds: jest
      .fn()
      .mockResolvedValue(opciones.esperando ?? [PROTOCOLO]),
    findReplenishmentContext: jest.fn().mockResolvedValue(contexto),
    findAssignmentsByVersionId: jest
      .fn()
      .mockResolvedValue(filas.map(asignacion)),
    isVersionScheduled: jest.fn().mockResolvedValue(opciones.agendada ?? false),
    countOriginEvaluators: jest.fn().mockResolvedValue(opciones.meta ?? 2),
    findInheritanceOmissions: jest
      .fn()
      .mockResolvedValue(opciones.omitidos ?? []),
    findEvaluatorsWithWorkload: jest.fn().mockResolvedValue(
      personas.map((p) => ({
        id: p.userId,
        fullName: `ZZ ${p.userId}`,
        email: `ev${p.userId}@example.test`,
        currentLoad: 3,
      })),
    ),
    findEvaluatorCandidates: jest.fn((ids: number[]) =>
      Promise.resolve(
        ids.flatMap((id) => {
          const persona = porId.get(id);
          return persona ? [persona] : [];
        }),
      ),
    ),
    hasAssignmentInProtocol: jest.fn((_protocolo: number, id: number) =>
      Promise.resolve((opciones.conCoi ?? []).includes(id)),
    ),
  };
  const conflicts = {
    checkConflict: jest.fn((_protocolo: number, id: number) => {
      const critico = (opciones.criticos ?? []).includes(id);
      return Promise.resolve({ hasConflict: critico, critical: critico });
    }),
  };
  const eligibility = new InheritEvaluatorsUseCase(
    repo,
    { find: jest.fn() },
    { sendHtml: jest.fn() },
  );
  const useCase = new GetEvaluatorReplenishmentUseCase(
    repo,
    eligibility,
    conflicts,
  );
  return {
    consultar: () => useCase.execute(PROTOCOLO),
    listarEnEspera: () => useCase.listWaiting(),
    repo,
  };
}

describe('GetEvaluatorReplenishmentUseCase — errores', () => {
  it('protocolo inexistente → 404 sin más consultas', async () => {
    const t = crear({ contexto: null });

    await expect(t.consultar()).rejects.toThrow(NotFoundException);
    expect(t.repo.findAssignmentsByVersionId).not.toHaveBeenCalled();
  });

  it('sin versión vigente → 409', async () => {
    const t = crear({ contexto: { versionId: null, versionNumber: null } });

    const consulta = t.consultar();

    await expect(consulta).rejects.toThrow(ConflictException);
    await expect(consulta).rejects.toThrow(
      'El protocolo no tiene una versión activa para asignar.',
    );
    expect(t.repo.findAssignmentsByVersionId).not.toHaveBeenCalled();
  });

  it('no bloquea: lee el contexto sin transacción', async () => {
    const t = crear();

    await t.consultar();

    expect(t.repo.findReplenishmentContext.mock.calls).toEqual([[PROTOCOLO]]);
  });
});

describe('GetEvaluatorReplenishmentUseCase — etapa y composición', () => {
  const incompleto: Fila[] = [{ evaluador: 101, perfil: 'JUR' }];
  const completo: Fila[] = [
    { evaluador: 101, perfil: 'JUR' },
    { evaluador: 102, perfil: 'SC' },
  ];

  it('sobre la versión 1 responde con la etapa y missingComposition nulos', async () => {
    const t = crear({ contexto: { versionNumber: 1 }, filas: incompleto });

    await expect(t.consultar()).resolves.toMatchObject({
      versionNumber: 1,
      stage: null,
      missingComposition: null,
    });
  });

  it('v2 con la recepción en 10, sin activar e incompleta: etapa y qué falta', async () => {
    const t = crear({ filas: incompleto });

    await expect(t.consultar()).resolves.toMatchObject({
      stage: ETAPA,
      missingComposition: 'SOCIEDAD_CIVIL',
      activated: false,
    });
  });

  it.each([9, 11, null])(
    'con la recepción en %s no hay etapa, pero sí missingComposition',
    async (estado) => {
      const t = crear({
        filas: incompleto,
        contexto: { receptionStatusId: estado },
      });

      await expect(t.consultar()).resolves.toMatchObject({
        stage: null,
        missingComposition: 'SOCIEDAD_CIVIL',
      });
    },
  );

  it.each([6, 7, 26, 27])(
    'activada (fila en %i): sin etapa ni missingComposition',
    async (estado) => {
      const t = crear({
        filas: [{ evaluador: 101, perfil: 'JUR', estado }],
      });

      await expect(t.consultar()).resolves.toMatchObject({
        activated: true,
        stage: null,
        missingComposition: null,
      });
    },
  );

  it('completo con la recepción en 10: sin etapa', async () => {
    const t = crear({ filas: completo });

    await expect(t.consultar()).resolves.toMatchObject({
      stage: null,
      missingComposition: null,
    });
  });

  it('con todos omitidos (sin filas) está en la etapa y falta Sociedad civil', async () => {
    const t = crear({ filas: [] });

    await expect(t.consultar()).resolves.toMatchObject({
      stage: ETAPA,
      missingComposition: 'SOCIEDAD_CIVIL',
    });
  });

  it('una fila no elegible no cubre su tipo, aunque siga en 5', async () => {
    const t = crear({
      filas: [
        { evaluador: 101, perfil: 'JUR' },
        { evaluador: 102, perfil: 'SC', elegible: false },
      ],
    });

    const estado = await t.consultar();

    expect(estado).toMatchObject({
      stage: ETAPA,
      missingComposition: 'SOCIEDAD_CIVIL',
    });
    // La fila sigue contando en el conteo por estado y en la lista.
    expect(estado.countByStatus[5]).toBe(2);
    expect(estado.assignments.map((a) => a.evaluatorId)).toEqual([101, 102]);
  });

  it('una fila no elegible no completa el número', async () => {
    const t = crear({
      meta: 3,
      filas: [...completo, { evaluador: 103, perfil: 'JUR', elegible: false }],
    });

    await expect(t.consultar()).resolves.toMatchObject({
      stage: ETAPA,
      missingComposition: null,
    });
  });

  it('las filas archivadas no cuentan', async () => {
    const t = crear({
      filas: [
        { evaluador: 101, perfil: 'JUR' },
        { evaluador: 102, perfil: 'SC', estado: 8 },
      ],
    });

    await expect(t.consultar()).resolves.toMatchObject({
      stage: ETAPA,
      missingComposition: 'SOCIEDAD_CIVIL',
    });
  });
});

describe('GetEvaluatorReplenishmentUseCase — datos', () => {
  it('entrega meta, requerido, piso, tope, agenda y conteo por estado', async () => {
    const t = crear({
      meta: 4,
      agendada: true,
      filas: [
        { evaluador: 101, perfil: 'JUR' },
        { evaluador: 102, perfil: 'SC', estado: 8 },
      ],
    });

    await expect(t.consultar()).resolves.toMatchObject({
      protocolId: PROTOCOLO,
      versionId: VERSION,
      goal: 4,
      required: 4,
      floor: 2,
      cap: 4,
      scheduled: true,
      countByStatus: { 5: 1, 6: 0, 7: 0, 8: 1, 26: 0, 27: 0 },
    });
  });

  it('con meta 1 muestra 2 como requerido y tope', async () => {
    const t = crear({ meta: 1 });

    await expect(t.consultar()).resolves.toMatchObject({
      goal: 1,
      required: 2,
      cap: 2,
    });
  });

  it('lista las asignaciones en 5, 6 y 7 con evaluador, perfil y estado', async () => {
    const t = crear({
      filas: [
        { evaluador: 101, perfil: null },
        { evaluador: 102, perfil: 'SC', estado: 8 },
        { evaluador: 103, perfil: 'SC', estado: 26 },
      ],
    });

    const { assignments } = await t.consultar();

    expect(assignments).toEqual([
      {
        assignmentId: 1,
        evaluatorId: 101,
        evaluatorName: 'ZZ 101',
        profile: null,
        profileName: null,
        statusId: 5,
      },
    ]);
  });

  it('lista los omitidos del registro con su perfil, motivo y momento', async () => {
    const t = crear({
      omitidos: [
        {
          evaluatorId: 201,
          evaluatorName: 'ZZ Omitido',
          profileName: 'Sociedad civil',
          reason: 'USUARIO_INACTIVO',
          stage: 'COPIA',
        },
      ],
    });

    const { omitted } = await t.consultar();

    expect(omitted).toEqual([
      {
        evaluatorId: 201,
        evaluatorName: 'ZZ Omitido',
        profile: EvaluatorProfile.SOCIEDAD_CIVIL,
        profileName: 'Sociedad civil',
        reason: 'USUARIO_INACTIVO',
        stage: 'COPIA',
      },
    ]);
    expect(t.repo.findInheritanceOmissions).toHaveBeenCalledWith(VERSION);
  });

  it('da el motivo de exclusión de cada candidato y no expone el correo', async () => {
    const t = crear({
      contexto: { principalInvestigatorId: 307 },
      filas: [{ evaluador: 304, perfil: 'JUR' }],
      personas: [
        candidato(301, { isActive: false }),
        candidato(302, { hasEvaluatorRole: false }),
        candidato(303, { profiles: [] }),
        candidato(304),
        candidato(305),
        candidato(307),
        candidato(308),
        candidato(309),
      ],
      conCoi: [305, 307],
      criticos: [308],
    });

    const { candidates } = await t.consultar();

    expect(candidates.map((c) => [c.evaluatorId, c.exclusionReason])).toEqual([
      [301, 'USUARIO_INACTIVO'],
      [302, 'SIN_ROL_EVALUADOR'],
      [303, 'SIN_PERFIL_ACTIVO'],
      [304, 'YA_ASIGNADO'],
      [305, 'CONFLICTO_INTERES'],
      [307, 'CONFLICTO_INTERES'],
      [308, 'EQUIPO_INVESTIGADOR'],
      [309, null],
    ]);
    expect(candidates[7]).toEqual({
      evaluatorId: 309,
      fullName: 'ZZ 309',
      profiles: [
        {
          profileId: 1,
          name: 'Jurídico',
          profile: EvaluatorProfile.JURIDICO,
        },
        {
          profileId: 2,
          name: 'Sociedad civil',
          profile: EvaluatorProfile.SOCIEDAD_CIVIL,
        },
      ],
      currentLoad: 3,
      exclusionReason: null,
    });
    expect(JSON.stringify(candidates)).not.toContain('@example.test');
  });

  it('el investigador principal queda excluido como equipo investigador', async () => {
    const t = crear({
      contexto: { principalInvestigatorId: 309 },
      personas: [candidato(309)],
    });

    const { candidates } = await t.consultar();

    expect(candidates[0].exclusionReason).toBe('EQUIPO_INVESTIGADOR');
  });
});

describe('GetEvaluatorReplenishmentUseCase — forma de la respuesta (derive + candidates)', () => {
  it('execute conserva todas las claves y los candidatos van al final', async () => {
    const t = crear({ filas: [{ evaluador: 101, perfil: 'JUR' }] });

    const estado = await t.consultar();

    expect(Object.keys(estado)).toEqual([
      'protocolId',
      'versionId',
      'versionNumber',
      'stage',
      'missingComposition',
      'activated',
      'scheduled',
      'goal',
      'required',
      'floor',
      'cap',
      'countByStatus',
      'omitted',
      'assignments',
      'candidates',
    ]);
  });

  it('execute sigue calculando candidatos (carga de evaluadores)', async () => {
    const t = crear({ personas: [candidato(309)] });

    await t.consultar();

    expect(t.repo.findEvaluatorsWithWorkload).toHaveBeenCalledTimes(1);
  });
});

describe('GetEvaluatorReplenishmentUseCase.listWaiting (TSK-015-N28-6c-3)', () => {
  it('devuelve las columnas de la lista con los valores del GET de estado', async () => {
    const t = crear({
      filas: [{ evaluador: 101, perfil: 'JUR' }],
      meta: 4,
    });

    await expect(t.listarEnEspera()).resolves.toEqual([
      {
        protocolId: PROTOCOLO,
        protocolCode: 'CEISH-ZZ-1',
        versionId: VERSION,
        versionNumber: 2,
        stage: ETAPA,
        missingComposition: 'SOCIEDAD_CIVIL',
        activeCount: 1,
        goal: 4,
        required: 4,
      },
    ]);
  });

  it('una v2 sin filas aparece con activeCount 0', async () => {
    const t = crear({ filas: [] });

    const [fila] = await t.listarEnEspera();

    expect(fila).toMatchObject({ activeCount: 0, stage: ETAPA });
  });

  it('con la recepción fuera de 10 aparece con stage nulo', async () => {
    const t = crear({
      filas: [{ evaluador: 101, perfil: 'JUR' }],
      contexto: { receptionStatusId: 9 },
    });

    const [fila] = await t.listarEnEspera();

    expect(fila).toMatchObject({
      stage: null,
      missingComposition: 'SOCIEDAD_CIVIL',
    });
  });

  it('solo cuenta las filas elegibles en 5 en activeCount', async () => {
    const t = crear({
      filas: [
        { evaluador: 101, perfil: 'JUR' },
        { evaluador: 102, perfil: 'SC', elegible: false },
      ],
    });

    const [fila] = await t.listarEnEspera();

    expect(fila.activeCount).toBe(1);
  });

  it('una versión activada (fila en 6) no se lista aunque el repositorio la devuelva', async () => {
    const t = crear({ filas: [{ evaluador: 101, perfil: 'JUR', estado: 6 }] });

    await expect(t.listarEnEspera()).resolves.toEqual([]);
  });

  it('una versión agendada no se lista', async () => {
    const t = crear({
      filas: [{ evaluador: 101, perfil: 'JUR' }],
      agendada: true,
    });

    await expect(t.listarEnEspera()).resolves.toEqual([]);
  });

  it('la v1 no se lista', async () => {
    const t = crear({ contexto: { versionNumber: 1 } });

    await expect(t.listarEnEspera()).resolves.toEqual([]);
  });

  it('no calcula candidatos ni consulta conflictos', async () => {
    const t = crear({ personas: [candidato(309)] });

    await t.listarEnEspera();

    expect(t.repo.findEvaluatorsWithWorkload).not.toHaveBeenCalled();
    expect(t.repo.hasAssignmentInProtocol).not.toHaveBeenCalled();
  });

  it('sin versiones en espera devuelve una lista vacía y no deriva nada', async () => {
    const t = crear({ esperando: [] });

    await expect(t.listarEnEspera()).resolves.toEqual([]);
    expect(t.repo.findReplenishmentContext).not.toHaveBeenCalled();
  });
});
