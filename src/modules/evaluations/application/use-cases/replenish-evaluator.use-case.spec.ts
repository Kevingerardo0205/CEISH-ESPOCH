import 'reflect-metadata';
import {
  BadRequestException,
  ConflictException,
  HttpException,
  NotFoundException,
  ValidationPipe,
} from '@nestjs/common';
import { EvaluatorProfile } from '../../../../shared/enums/evaluator-enums';
import { ReplenishEvaluatorDto } from '../dtos/evaluator-dtos';
import type {
  EvaluatorCandidateRow,
  ReplenishmentContext,
} from '../../domain/ports/evaluation.repository.port';
import type { EvaluationAssignmentOrmEntity } from '../../infrastructure/database/evaluation-assignment.entity.orm';
import { evaluateGroup } from '../../domain/services/replenishment-rules';
import type {
  ActivationAttempt,
  ActivationAttemptParams,
} from './activate-inherited-evaluators.use-case';
import { InheritEvaluatorsUseCase } from './inherit-evaluators.use-case';
import { ReplenishEvaluatorUseCase } from './replenish-evaluator.use-case';
import type { ReplenishEvaluatorCommand } from './replenish-evaluator.use-case';

/**
 * TSK-015-N28-6c-2 (spec-003 RF-14.15 v1.7.17): reposición y declaración de grupo completo. El
 * repositorio y la activación son dobles; el SQL y las transacciones reales los prueba
 * `test/evaluations-replenishment.e2e-spec.ts`.
 */

const TX = { transaccion: true };
const PROTOCOLO = 7;
const VERSION = 20;
const PRESIDENTA = 99;

const PERFILES: Record<string, { id: number; nombre: string }> = {
  JURIDICO: { id: 1, nombre: 'Jurídico' },
  SOCIEDAD_CIVIL: { id: 2, nombre: 'Sociedad civil' },
  METODOLOGICO: { id: 3, nombre: 'Metodológico' },
};
const JUR = EvaluatorProfile.JURIDICO;
const SC = EvaluatorProfile.SOCIEDAD_CIVIL;
const MET = EvaluatorProfile.METODOLOGICO;

/** Persona que se repone: activa, con rol y con los tres perfiles. */
const NUEVA = 300;

interface Fila {
  evaluador: number;
  perfil: EvaluatorProfile | null;
  estado?: number;
  /** false: la persona dejó de estar activa y su fila no cuenta. */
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
    profile: perfil ? { id: perfil.id, name: perfil.nombre } : null,
  } as unknown as EvaluationAssignmentOrmEntity;
}

interface Opciones {
  contexto?: Partial<ReplenishmentContext> | null;
  filas?: Fila[];
  meta?: number;
  agendada?: boolean;
  persona?: EvaluatorCandidateRow | null;
  conflictoPrevio?: boolean;
  conflicto?: { hasConflict: boolean; critical: boolean };
  /** Resultado del intento de activación; null = versión ya activada. */
  intento?: Partial<ActivationAttempt> | null;
}

function crear(opciones: Opciones = {}) {
  const pasos: string[] = [];
  const filas = opciones.filas ?? [];
  const meta = opciones.meta ?? 2;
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
  const personas = new Map<number, EvaluatorCandidateRow>(
    filas.map((f) => [
      f.evaluador,
      candidato(f.evaluador, { isActive: f.elegible ?? true }),
    ]),
  );
  if (opciones.persona !== null) {
    const persona = opciones.persona ?? candidato(NUEVA);
    personas.set(persona.userId, persona);
  }

  const transaccion = jest.fn(
    async (
      work: (transaction: unknown) => Promise<unknown>,
    ): Promise<unknown> => {
      pasos.push('abrir');
      try {
        const resultado = await work(TX);
        pasos.push('commit');
        return resultado;
      } catch (error) {
        pasos.push('rollback');
        throw error;
      }
    },
  );
  const repo = {
    // El doble es el mismo; el tipo genérico es el que pide el puerto.
    runInTransaction: transaccion as typeof transaccion &
      (<T>(work: (transaction: unknown) => Promise<T>) => Promise<T>),
    findReplenishmentContext: jest.fn().mockResolvedValue(contexto),
    findAssignmentsByVersionId: jest
      .fn()
      .mockResolvedValue(filas.map(asignacion)),
    isVersionScheduled: jest.fn().mockResolvedValue(opciones.agendada ?? false),
    findEvaluatorCandidates: jest.fn((ids: number[]) =>
      Promise.resolve(
        ids.flatMap((id) => {
          const persona = personas.get(id);
          return persona ? [persona] : [];
        }),
      ),
    ),
    hasAssignmentInProtocol: jest
      .fn()
      .mockResolvedValue(opciones.conflictoPrevio ?? false),
    countOriginEvaluators: jest.fn().mockResolvedValue(meta),
    saveAssignment: jest.fn((fila: Partial<EvaluationAssignmentOrmEntity>) => {
      pasos.push('insertar');
      return Promise.resolve({
        ...fila,
        id: 500,
      } as EvaluationAssignmentOrmEntity);
    }),
    saveAuditEntry: jest.fn(() => {
      pasos.push('auditar');
      return Promise.resolve();
    }),
  };
  const send = jest.fn(() => {
    pasos.push('avisos');
    return Promise.resolve();
  });
  const activation = {
    attempt: jest.fn<
      Promise<ActivationAttempt | null>,
      [unknown, ActivationAttemptParams]
    >(() => {
      pasos.push('intentar');
      if (opciones.intento === null) return Promise.resolve(null);
      return Promise.resolve({
        activated: false,
        goal: meta,
        group: evaluateGroup([JUR], meta),
        declarationRejection: null,
        send,
        ...opciones.intento,
      });
    }),
  };
  const conflicts = {
    checkConflict: jest
      .fn()
      .mockResolvedValue(
        opciones.conflicto ?? { hasConflict: false, critical: false },
      ),
  };
  const eligibility = new InheritEvaluatorsUseCase(
    repo,
    { find: jest.fn() },
    { sendHtml: jest.fn() },
  );
  const useCase = new ReplenishEvaluatorUseCase(
    repo,
    activation,
    conflicts,
    eligibility,
  );
  const reponer = (cambios: Partial<ReplenishEvaluatorCommand> = {}) =>
    useCase.execute({
      protocolId: PROTOCOLO,
      evaluatorId: NUEVA,
      profile: SC,
      userId: PRESIDENTA,
      ...cambios,
    });
  const declarar = (cambios: Partial<ReplenishEvaluatorCommand> = {}) =>
    useCase.execute({
      protocolId: PROTOCOLO,
      declareComplete: true,
      reason: '  Sin más personas disponibles  ',
      userId: PRESIDENTA,
      ipAddress: '10.0.0.1',
      ...cambios,
    });
  return { reponer, declarar, repo, activation, conflicts, send, pasos };
}

/** Comprueba la clase y el mensaje de la respuesta de error. */
async function esperarError(
  promesa: Promise<unknown>,
  clase: new (...args: never[]) => HttpException,
  mensaje: string,
): Promise<void> {
  const error = await promesa.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(clase);
  expect((error as HttpException).message).toBe(mensaje);
}

const YA_ACTIVADA =
  'La versión ya está activada y no admite reposición ni declaración.';
const AGENDADA =
  'La versión ya está en una convocatoria y no admite reposición ni declaración.';

describe('ReplenishEvaluatorUseCase — forma de la petición', () => {
  it.each<[string, Partial<ReplenishEvaluatorCommand>]>([
    [
      'declaración con evaluatorId',
      { declareComplete: true, profile: undefined },
    ],
    [
      'declaración con profile',
      { declareComplete: true, evaluatorId: undefined },
    ],
    ['motivo sin declareComplete', { reason: 'motivo' }],
  ])('%s → 400 sin abrir la transacción', async (_caso, cambios) => {
    const t = crear();

    await esperarError(
      t.reponer(cambios),
      BadRequestException,
      'Envíe una persona o la declaración de grupo completo, no ambas.',
    );
    expect(t.repo.runInTransaction).not.toHaveBeenCalled();
  });
});

describe('ReplenishEvaluatorUseCase — orden de los errores', () => {
  const activada: Fila[] = [{ evaluador: 101, perfil: JUR, estado: 6 }];

  // Cada caso arrastra además los fallos posteriores: debe ganar el primero.
  it.each<
    [
      string,
      Opciones,
      Partial<ReplenishEvaluatorCommand>,
      new (...args: never[]) => HttpException,
      string,
    ]
  >([
    [
      'protocolo inexistente',
      { contexto: null },
      { versionId: 1 },
      NotFoundException,
      'El protocolo no existe.',
    ],
    [
      'sin versión vigente',
      { contexto: { versionId: null, versionNumber: null }, agendada: true },
      { versionId: 1 },
      ConflictException,
      'El protocolo no tiene una versión activa para asignar.',
    ],
    [
      'versionId distinto de la vigente',
      { contexto: { versionNumber: 1 }, filas: activada },
      { versionId: 1 },
      BadRequestException,
      'La versión indicada no es la versión activa del protocolo.',
    ],
    [
      'versión 1',
      { contexto: { versionNumber: 1 }, filas: activada, agendada: true },
      {},
      ConflictException,
      'La reposición solo aplica a una versión posterior a la primera.',
    ],
    [
      'versión activada',
      { filas: activada, agendada: true },
      {},
      ConflictException,
      YA_ACTIVADA,
    ],
    [
      'versión agendada',
      { agendada: true, persona: null },
      {},
      ConflictException,
      AGENDADA,
    ],
    [
      'id no entero',
      { persona: null },
      { evaluatorId: '1.5' },
      BadRequestException,
      'El ID del evaluador debe ser un entero positivo; se recibió "1.5".',
    ],
    [
      'persona inexistente',
      { persona: null },
      {},
      BadRequestException,
      `El evaluador con ID ${NUEVA} no existe.`,
    ],
    [
      'persona inactiva con fila activa',
      {
        persona: candidato(NUEVA, { isActive: false }),
        conflictoPrevio: true,
      },
      {},
      BadRequestException,
      `El evaluador con ID ${NUEVA} no está activo.`,
    ],
    [
      'sin rol de evaluador',
      { persona: candidato(NUEVA, { hasEvaluatorRole: false }) },
      {},
      BadRequestException,
      `El usuario con ID ${NUEVA} no tiene el rol EVALUADOR activo.`,
    ],
    [
      'sin el perfil enviado',
      { persona: candidato(NUEVA, { profiles: [] }) },
      {},
      BadRequestException,
      `El evaluador con ID ${NUEVA} no tiene activo el perfil SOCIEDAD_CIVIL.`,
    ],
  ])('%s', async (_caso, opciones, cambios, clase, mensaje) => {
    const t = crear(opciones);

    await esperarError(t.reponer(cambios), clase, mensaje);
    expect(t.repo.saveAssignment).not.toHaveBeenCalled();
    expect(t.activation.attempt).not.toHaveBeenCalled();
    expect(t.pasos).toEqual(['abrir', 'rollback']);
  });

  it.each([6, 7, 26, 27])(
    'una fila en estado %i deja la versión activada, también para declarar',
    async (estado) => {
      const t = crear({ filas: [{ evaluador: 101, perfil: JUR, estado }] });

      await esperarError(t.declarar(), ConflictException, YA_ACTIVADA);
    },
  );

  describe('exclusiones, después de la elegibilidad', () => {
    const YA = 'La persona ya está asignada en esta versión.';
    const COI =
      'La persona tiene una reasignación por conflicto de interés en este protocolo.';
    const EQUIPO =
      'La persona forma parte del equipo investigador del protocolo.';
    const critico = { hasConflict: true, critical: true };

    it.each<[string, Opciones, string]>([
      [
        'fila en 5 de la persona, antes que las demás',
        {
          filas: [{ evaluador: NUEVA, perfil: JUR }],
          conflictoPrevio: true,
          contexto: { principalInvestigatorId: NUEVA },
        },
        YA,
      ],
      [
        'reasignación por conflicto, antes que el equipo',
        {
          conflictoPrevio: true,
          contexto: { principalInvestigatorId: NUEVA },
          conflicto: critico,
        },
        COI,
      ],
      [
        'investigador principal',
        { contexto: { principalInvestigatorId: NUEVA } },
        EQUIPO,
      ],
      ['equipo investigador', { conflicto: critico }, EQUIPO],
    ])('%s → 409', async (_caso, opciones, mensaje) => {
      const t = crear(opciones);

      await esperarError(t.reponer(), ConflictException, mensaje);
      expect(t.repo.saveAssignment).not.toHaveBeenCalled();
    });

    it('la reasignación por conflicto se busca en estado 27 dentro de la transacción', async () => {
      const t = crear();

      await t.reponer();

      expect(t.repo.hasAssignmentInProtocol).toHaveBeenCalledWith(
        PROTOCOLO,
        NUEVA,
        27,
        TX,
      );
      expect(t.conflicts.checkConflict).toHaveBeenCalledWith(
        PROTOCOLO,
        NUEVA,
        undefined,
        TX,
      );
    });

    it('el conflicto institucional (no crítico) no excluye', async () => {
      const t = crear({ conflicto: { hasConflict: true, critical: false } });

      await t.reponer();

      expect(t.repo.saveAssignment).toHaveBeenCalledTimes(1);
    });

    it('una fila archivada de la persona no la excluye', async () => {
      const t = crear({
        filas: [{ evaluador: NUEVA, perfil: JUR, estado: 8 }],
      });

      await t.reponer();

      expect(t.repo.saveAssignment).toHaveBeenCalledTimes(1);
    });
  });

  it.each<[string, Fila[], EvaluatorProfile, string]>([
    [
      'tope alcanzado',
      [
        { evaluador: 101, perfil: JUR },
        { evaluador: 102, perfil: SC },
      ],
      MET,
      'El grupo ya alcanzó el máximo de 2 evaluadores.',
    ],
    [
      'cupo extra para quien no falta (falta Sociedad civil)',
      [
        { evaluador: 101, perfil: JUR },
        { evaluador: 102, perfil: null },
      ],
      MET,
      'Con el máximo alcanzado solo se admite una persona de Sociedad civil.',
    ],
    [
      'cupo extra para quien no falta (todas de Sociedad civil)',
      [
        { evaluador: 101, perfil: SC },
        { evaluador: 102, perfil: SC },
      ],
      SC,
      'Con el máximo alcanzado solo se admite una persona que no sea de Sociedad civil.',
    ],
    [
      'último cupo sin Sociedad civil',
      [{ evaluador: 101, perfil: JUR }],
      MET,
      'La asignación debe incluir al menos un evaluador de Sociedad civil.',
    ],
  ])('%s → 409', async (_caso, filas, perfil, mensaje) => {
    const t = crear({ filas });

    const error = await t.reponer({ profile: perfil }).then(
      () => null,
      (e: unknown) => e,
    );

    expect(error).toBeInstanceOf(ConflictException);
    expect((error as ConflictException).message).toContain(mensaje);
    expect(t.repo.saveAssignment).not.toHaveBeenCalled();
    expect(t.pasos).toEqual(['abrir', 'rollback']);
  });
});

describe('ReplenishEvaluatorUseCase — reposición', () => {
  it('bloquea y lee todo dentro de la misma transacción', async () => {
    const t = crear({ filas: [{ evaluador: 101, perfil: JUR }] });

    await t.reponer();

    expect(t.repo.findReplenishmentContext).toHaveBeenCalledWith(PROTOCOLO, TX);
    expect(t.repo.findAssignmentsByVersionId).toHaveBeenCalledWith(VERSION, TX);
    expect(t.repo.isVersionScheduled).toHaveBeenCalledWith(VERSION, TX);
    expect(t.repo.countOriginEvaluators).toHaveBeenCalledWith(PROTOCOLO, TX);
    expect(t.repo.findEvaluatorCandidates.mock.calls).toEqual([
      [[NUEVA], TX],
      [[101], TX],
    ]);
  });

  it('crea la fila en 5, sin fechas, sin modalidad y con Anexo 10 en false', async () => {
    const t = crear();

    await t.reponer({ evaluatorId: String(NUEVA) });

    expect(t.repo.saveAssignment).toHaveBeenCalledWith(
      {
        versionId: VERSION,
        evaluatorId: NUEVA,
        profileId: 2,
        statusId: 5,
        isAssignedForAnnex10: false,
        assignedByUserId: PRESIDENTA,
        deadline: null,
        deadlineTimestamp: null,
        reviewDeadline: null,
      },
      TX,
    );
    expect(t.repo.saveAuditEntry).not.toHaveBeenCalled();
  });

  it.each([9, 11, null])(
    'con la recepción en %s no intenta activar y responde en espera',
    async (estado) => {
      const t = crear({ contexto: { receptionStatusId: estado } });

      const resultado = await t.reponer();

      expect(t.activation.attempt).not.toHaveBeenCalled();
      expect(resultado).toEqual({
        assignmentId: 500,
        protocolId: PROTOCOLO,
        versionId: VERSION,
        versionNumber: 2,
        evaluatorId: NUEVA,
        profile: SC,
        statusId: 5,
        activated: false,
        activeCount: 1,
        goal: 2,
        required: 2,
        warnings: [
          'falta completar evaluadores (1 de 2) · falta una persona que no sea de Sociedad civil',
        ],
      });
      expect(t.pasos).toEqual(['abrir', 'insertar', 'commit']);
    },
  );

  it('grupo completo con la recepción distinta de 10: avisa que espera la recepción', async () => {
    const t = crear({
      contexto: { receptionStatusId: 9 },
      filas: [{ evaluador: 101, perfil: JUR }],
    });

    const resultado = await t.reponer();

    expect(resultado).toMatchObject({
      activated: false,
      statusId: 5,
      activeCount: 2,
      warnings: [
        'Grupo completo; se activará cuando la recepción esté completa.',
      ],
    });
  });

  it('con la recepción en 10 intenta activar en la transacción, sin pedir el aviso a la Presidencia', async () => {
    const t = crear();

    await t.reponer();

    expect(t.activation.attempt).toHaveBeenCalledWith(TX, {
      protocolId: PROTOCOLO,
      versionId: VERSION,
      protocolCode: 'CEISH-ZZ-1',
      becameComplete: false,
      declaration: false,
    });
    expect(t.pasos).toEqual([
      'abrir',
      'insertar',
      'intentar',
      'commit',
      'avisos',
    ]);
  });

  it('si el intento activa, responde en 6, sin avisos de espera', async () => {
    const t = crear({
      filas: [{ evaluador: 101, perfil: JUR }],
      intento: { activated: true, group: evaluateGroup([JUR, SC], 2) },
    });

    const resultado = await t.reponer();

    expect(resultado).toMatchObject({
      statusId: 6,
      activated: true,
      activeCount: 2,
      warnings: [],
    });
  });

  it('si el intento no completa el grupo, el conteo y el aviso salen del intento', async () => {
    const t = crear({
      meta: 4,
      intento: { group: evaluateGroup([JUR, SC], 4) },
    });

    const resultado = await t.reponer();

    expect(resultado).toMatchObject({
      activated: false,
      activeCount: 2,
      goal: 4,
      required: 4,
      warnings: ['falta completar evaluadores (2 de 4)'],
    });
  });

  it('si el intento encuentra la versión ya activada responde 409 y revierte', async () => {
    const t = crear({ intento: null });

    await esperarError(t.reponer(), ConflictException, YA_ACTIVADA);
    expect(t.pasos).toEqual(['abrir', 'insertar', 'intentar', 'rollback']);
  });

  it('si la activación falla, revierte y no envía nada', async () => {
    const t = crear();
    t.activation.attempt.mockRejectedValueOnce(new Error('sin plazo'));

    await expect(t.reponer()).rejects.toThrow('sin plazo');

    expect(t.pasos).toEqual(['abrir', 'insertar', 'rollback']);
    expect(t.send).not.toHaveBeenCalled();
  });

  describe('solo las filas elegibles cuentan (v1.7.17)', () => {
    it('una fila no elegible no ocupa cupo', async () => {
      const t = crear({
        contexto: { receptionStatusId: 9 },
        filas: [
          { evaluador: 101, perfil: JUR },
          { evaluador: 102, perfil: SC, elegible: false },
        ],
      });

      const resultado = await t.reponer();

      expect(resultado).toMatchObject({ activeCount: 2, activated: false });
    });

    it('una fila no elegible no cubre su tipo: queda el cupo extra', async () => {
      const filas: Fila[] = [
        { evaluador: 101, perfil: JUR },
        { evaluador: 102, perfil: MET },
        { evaluador: 103, perfil: SC, elegible: false },
      ];

      await expect(crear({ filas }).reponer()).resolves.toBeDefined();
      await expect(crear({ filas }).reponer({ profile: JUR })).rejects.toThrow(
        'Con el máximo alcanzado solo se admite una persona de Sociedad civil.',
      );
    });

    it('el último cupo se mide con las elegibles', async () => {
      // Meta 3: con la fila no elegible habría 2 y este sería el último cupo.
      const t = crear({
        meta: 3,
        filas: [
          { evaluador: 101, perfil: JUR },
          { evaluador: 102, perfil: MET, elegible: false },
        ],
      });

      await t.reponer({ profile: JUR });

      expect(t.repo.saveAssignment).toHaveBeenCalledTimes(1);
    });

    it('una fila sin perfil de una persona elegible sí ocupa cupo', async () => {
      const t = crear({
        filas: [
          { evaluador: 101, perfil: null },
          { evaluador: 102, perfil: SC },
        ],
      });

      await expect(t.reponer({ profile: MET })).rejects.toThrow(
        'El grupo ya alcanzó el máximo de 2 evaluadores.',
      );
    });
  });
});

describe('ReplenishEvaluatorUseCase — declaración de grupo completo', () => {
  const dos: Fila[] = [
    { evaluador: 101, perfil: JUR },
    { evaluador: 102, perfil: SC },
  ];
  const activa: Partial<ActivationAttempt> = {
    activated: true,
    group: evaluateGroup([JUR, SC], 4),
  };

  it.each([9, 11, null])(
    'con la recepción en %s responde 409 sin intentar activar',
    async (estado) => {
      const t = crear({
        filas: dos,
        contexto: { receptionStatusId: estado },
      });

      await esperarError(
        t.declarar(),
        ConflictException,
        'La recepción de la versión activa del protocolo no está completa.',
      );
      expect(t.activation.attempt).not.toHaveBeenCalled();
    },
  );

  it('una versión agendada se rechaza antes que la recepción incompleta', async () => {
    const t = crear({ agendada: true, contexto: { receptionStatusId: 9 } });

    await esperarError(t.declarar(), ConflictException, AGENDADA);
  });

  it.each<[string, ActivationAttempt['declarationRejection'], string]>([
    [
      'menos de 2',
      { reason: 'TOO_FEW' },
      'Se necesitan al menos 2 evaluadores elegibles.',
    ],
    [
      'sin Sociedad civil',
      { reason: 'COMPOSITION', missing: 'SOCIEDAD_CIVIL' },
      'La asignación debe incluir al menos un evaluador de Sociedad civil.',
    ],
    [
      'lo requerido alcanzado',
      { reason: 'REQUIRED_REACHED', required: 4 },
      'El grupo ya alcanza lo requerido (4); no corresponde la declaración.',
    ],
  ])('%s → 409, revierte y no audita', async (_caso, rechazo, mensaje) => {
    const t = crear({
      filas: dos,
      meta: 4,
      intento: { declarationRejection: rechazo },
    });

    const error = await t.declarar().then(
      () => null,
      (e: unknown) => e,
    );

    expect(error).toBeInstanceOf(ConflictException);
    expect((error as ConflictException).message).toContain(mensaje);
    expect(t.repo.saveAuditEntry).not.toHaveBeenCalled();
    expect(t.pasos).toEqual(['abrir', 'intentar', 'rollback']);
    expect(t.send).not.toHaveBeenCalled();
  });

  it('activa, audita con el motivo dentro de la transacción y avisa después del commit', async () => {
    const t = crear({ filas: dos, meta: 4, intento: activa });

    const resultado = await t.declarar();

    expect(t.activation.attempt).toHaveBeenCalledWith(TX, {
      protocolId: PROTOCOLO,
      versionId: VERSION,
      protocolCode: 'CEISH-ZZ-1',
      becameComplete: false,
      declaration: true,
    });
    expect(resultado).toEqual({
      protocolId: PROTOCOLO,
      versionId: VERSION,
      versionNumber: 2,
      declaredComplete: true,
      activated: true,
      activeCount: 2,
      goal: 4,
      required: 4,
      warnings: [],
    });
    expect(t.repo.saveAuditEntry).toHaveBeenCalledWith(
      {
        userId: PRESIDENTA,
        action: 'EVALUATOR_GROUP_DECLARED',
        recordId: PROTOCOLO,
        ipAddress: '10.0.0.1',
        newData: {
          protocolId: PROTOCOLO,
          versionId: VERSION,
          versionNumber: 2,
          reason: 'Sin más personas disponibles',
          activeCount: 2,
          goal: 4,
          required: 4,
        },
      },
      TX,
    );
    expect(t.repo.saveAssignment).not.toHaveBeenCalled();
    expect(t.pasos).toEqual([
      'abrir',
      'intentar',
      'auditar',
      'commit',
      'avisos',
    ]);
  });

  it('si la auditoría falla, la declaración se revierte y no avisa', async () => {
    const t = crear({ filas: dos, meta: 4, intento: activa });
    t.repo.saveAuditEntry.mockRejectedValueOnce(new Error('sin auditoría'));

    await expect(t.declarar()).rejects.toThrow('sin auditoría');

    expect(t.pasos).toEqual(['abrir', 'intentar', 'rollback']);
    expect(t.send).not.toHaveBeenCalled();
  });
});

describe('ReplenishEvaluatorDto', () => {
  const pipe = new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  });
  const validar = (cuerpo: object) =>
    pipe.transform(cuerpo, { type: 'body', metatype: ReplenishEvaluatorDto });

  it.each<[string, object]>([
    ['reposición', { evaluatorId: 3, profile: 'SOCIEDAD_CIVIL' }],
    [
      'reposición con versión',
      { evaluatorId: '3', profile: 'JURIDICO', versionId: 2 },
    ],
    ['declaración', { declareComplete: true, reason: 'motivo' }],
  ])('admite la %s', async (_caso, cuerpo) => {
    await expect(validar(cuerpo)).resolves.toEqual(
      expect.objectContaining(cuerpo),
    );
  });

  it.each<[string, object]>([
    ['cuerpo vacío', {}],
    ['reposición sin perfil', { evaluatorId: 3 }],
    ['reposición sin evaluador', { profile: 'JURIDICO' }],
    ['perfil desconocido', { evaluatorId: 3, profile: 'OTRO' }],
    [
      'versión como texto',
      { evaluatorId: 3, profile: 'JURIDICO', versionId: '2' },
    ],
    ['declareComplete false', { declareComplete: false, reason: 'motivo' }],
    ['declaración sin motivo', { declareComplete: true }],
    ['motivo en blanco', { declareComplete: true, reason: '   ' }],
    ['campo desconocido', { declareComplete: true, reason: 'm', otro: 1 }],
  ])('rechaza %s', async (_caso, cuerpo) => {
    await expect(validar(cuerpo)).rejects.toThrow(BadRequestException);
  });
});
