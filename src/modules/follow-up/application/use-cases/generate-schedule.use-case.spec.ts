import { QueryRunner } from 'typeorm';
import { GenerateScheduleUseCase } from './generate-schedule.use-case';

/** TSK-016-SG03 — spec-003 RF-15.1 v1.7.30: GenerateScheduleUseCase con un QueryRunner falso. */

type Fila = Record<string, unknown>;

interface Escenario {
  agendaExistente?: boolean;
  /** Fecha del hito simulado cuando `agendaExistente` es true; por defecto, posterior a cualquier vencimiento. */
  agendaFechaMax?: string;
  tipo?: string;
  periodoResolucion?: number | null;
  periodoTipo?: number | null;
  inicio?: boolean;
  final?: boolean;
  /** TSK-016-SG14: id de la resolución a devolver cuando el use case filtra por `resolutionId`. */
  resolucionId?: number;
}

function queryRunner(e: Escenario) {
  const query = jest.fn((sql: string, params?: unknown[]): Promise<Fila[]> => {
    if (sql.includes('FROM seguimiento.agenda_entregables')) {
      if (!e.agendaExistente) return Promise.resolve([]);
      // Para el camino de renovación la consulta compara con un vencimiento dado; el mock
      // responde fila solo cuando la fecha simulada supera el umbral.
      const threshold = params?.[1] as string | undefined;
      const fechaMax = e.agendaFechaMax ?? '2999-12-31';
      if (threshold !== undefined && fechaMax < threshold) {
        return Promise.resolve([]);
      }
      return Promise.resolve([{ '?column?': 1 }]);
    }
    if (sql.includes('FROM public.protocolos p')) {
      return Promise.resolve([
        {
          fecha_aprobacion: '2027-01-15',
          tipo_codigo: e.tipo ?? 'IO',
          periodicidad_informe_dias: e.periodoTipo ?? 180,
          requiere_informe_inicio: e.inicio ?? true,
          requiere_informe_final: e.final ?? true,
          resolucion_id: e.resolucionId ?? 44,
          vigencia_aprobacion_anios: 1,
          periodo_seguimiento_dias:
            e.periodoResolucion === undefined ? 180 : e.periodoResolucion,
        },
      ]);
    }
    return Promise.resolve([]);
  });
  return { qr: { query } as unknown as QueryRunner, query };
}

function escrituras(query: jest.Mock): string[] {
  return query.mock.calls
    .map(([sql]) => String(sql))
    .filter((sql) => /^\s*(INSERT|UPDATE|DELETE)/.test(sql));
}

describe('TSK-016-SG03 — GenerateScheduleUseCase', () => {
  const useCase = new GenerateScheduleUseCase();

  it('SG03-C-01: inserta los hitos esperados y guarda la fecha de vencimiento (180 días)', async () => {
    const { qr, query } = queryRunner({});
    const r = await useCase.execute(qr, { protocolId: 5, versionId: 9 });

    expect(r).toEqual({
      status: 'CREATED',
      approvalExpiryDate: '2028-01-15',
      milestones: 4,
    });
    const update = query.mock.calls.find(([sql]) =>
      String(sql).includes('UPDATE resolucion.resoluciones'),
    ) as unknown as [string, unknown[]];
    expect(update[0]).toContain('fecha_vencimiento_aprobacion = $2::date');
    expect(update[1]).toEqual([44, '2028-01-15']);

    const insert = query.mock.calls.find(([sql]) =>
      String(sql).includes('INSERT INTO seguimiento.agenda_entregables'),
    ) as unknown as [string, unknown[]];
    expect(insert[1]).toEqual([
      5,
      'INFORME_INICIO',
      1,
      '2027-02-14',
      'INFORME_AVANCE',
      1,
      '2027-07-14',
      'INFORME_AVANCE',
      2,
      '2028-01-10',
      'INFORME_FINAL',
      1,
      '2028-03-15',
    ]);
    // La versión aprobada identifica la fila de resoluciones.
    const lectura = query.mock.calls.find(([sql]) =>
      String(sql).includes('FROM public.protocolos p'),
    ) as unknown as [string, unknown[]];
    expect(lectura[1]).toEqual([5, 9]);
  });

  it('SG03-C-02: periodicidad NULL en la resolución → usa la del tipo de estudio (90)', async () => {
    const { qr, query } = queryRunner({
      periodoResolucion: null,
      periodoTipo: 90,
    });
    await useCase.execute(qr, { protocolId: 5, versionId: 9 });
    const insert = query.mock.calls.find(([sql]) =>
      String(sql).includes('INSERT INTO seguimiento.agenda_entregables'),
    ) as unknown as [string, unknown[]];
    const avances = insert[1].filter((v) => v === 'INFORME_AVANCE');
    expect(avances).toHaveLength(4);
  });

  it('SG03-C-03: EX no inserta nada ni toca resoluciones', async () => {
    const { qr, query } = queryRunner({ tipo: 'EX' });
    const r = await useCase.execute(qr, { protocolId: 5, versionId: 9 });
    expect(r).toEqual({ status: 'SKIPPED_EXEMPT' });
    expect(escrituras(query)).toEqual([]);
  });

  it('SG03-C-04: con agenda existente (reemplazo de la carta) no hace nada', async () => {
    const { qr, query } = queryRunner({ agendaExistente: true });
    const r = await useCase.execute(qr, { protocolId: 5, versionId: 9 });
    expect(r).toEqual({ status: 'SKIPPED_EXISTING' });
    expect(escrituras(query)).toEqual([]);
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('SG03-C-05: inicio y final desactivados y periodicidad 365 → solo guarda el vencimiento', async () => {
    const { qr, query } = queryRunner({
      inicio: false,
      final: false,
      periodoResolucion: 365,
    });
    const r = await useCase.execute(qr, { protocolId: 5, versionId: 9 });
    expect(r).toEqual({
      status: 'CREATED',
      approvalExpiryDate: '2028-01-15',
      milestones: 0,
    });
    const sqls = escrituras(query);
    expect(sqls).toHaveLength(1);
    expect(sqls[0]).toContain('UPDATE resolucion.resoluciones');
  });

  it('SG03-C-06: sin fecha de aprobación lanza error (el registro se revierte)', async () => {
    const query = jest.fn((sql: string) =>
      Promise.resolve(
        sql.includes('FROM public.protocolos p')
          ? [{ fecha_aprobacion: null, tipo_codigo: 'IO', resolucion_id: 44 }]
          : [],
      ),
    );
    await expect(
      useCase.execute({ query } as unknown as QueryRunner, {
        protocolId: 5,
        versionId: 9,
      }),
    ).rejects.toThrow('no se puede generar la agenda de seguimiento');
  });

  describe('TSK-016-SG03b — preview() y baseDate', () => {
    it('SG03b-C-01: preview devuelve los hitos desde fecha_aprobacion y no escribe nada', async () => {
      const { qr, query } = queryRunner({});
      const r = await useCase.preview(qr, { protocolId: 5, versionId: 9 });
      expect(r).toEqual({
        status: 'PREVIEW',
        approvalExpiryDate: '2028-01-15',
        milestones: [
          {
            tipoHito: 'INFORME_INICIO',
            numeroSecuencia: 1,
            fechaVencimiento: '2027-02-14',
          },
          {
            tipoHito: 'INFORME_AVANCE',
            numeroSecuencia: 1,
            fechaVencimiento: '2027-07-14',
          },
          {
            tipoHito: 'INFORME_AVANCE',
            numeroSecuencia: 2,
            fechaVencimiento: '2028-01-10',
          },
          {
            tipoHito: 'INFORME_FINAL',
            numeroSecuencia: 1,
            fechaVencimiento: '2028-03-15',
          },
        ],
      });
      expect(escrituras(query)).toEqual([]);
    });

    it('SG03b-C-02: preview omite EX y los que ya tienen agenda', async () => {
      const input = { protocolId: 5, versionId: 9 };
      const ex = queryRunner({ tipo: 'EX' });
      expect(await useCase.preview(ex.qr, input)).toEqual({
        status: 'SKIPPED_EXEMPT',
      });
      const conAgenda = queryRunner({ agendaExistente: true });
      expect(await useCase.preview(conAgenda.qr, input)).toEqual({
        status: 'SKIPPED_EXISTING',
      });
    });

    it('SG03b-C-03: execute con baseDate mueve inicio y avances, no el vencimiento ni el final, y no toca protocolos', async () => {
      const { qr, query } = queryRunner({});
      const r = await useCase.execute(qr, {
        protocolId: 5,
        versionId: 9,
        baseDate: '2027-04-01',
      });
      expect(r).toEqual({
        status: 'CREATED',
        approvalExpiryDate: '2028-01-15',
        milestones: 3,
      });
      const llamadas = query.mock.calls as unknown as [string, unknown[]][];
      const update = llamadas.find(([sql]) => sql.includes('UPDATE'));
      expect(update?.[1]).toEqual([44, '2028-01-15']);
      const insert = llamadas.find(([sql]) => sql.includes('INSERT INTO'));
      expect(insert?.[1]).toEqual([
        5,
        'INFORME_INICIO',
        1,
        '2027-05-01',
        'INFORME_AVANCE',
        1,
        '2027-09-28',
        'INFORME_FINAL',
        1,
        '2028-03-15',
      ]);
      const sqls = escrituras(query);
      expect(sqls).toHaveLength(2);
      expect(sqls.join()).not.toContain('public.protocolos');
    });
  });

  describe('TSK-016-SG14 — renewal: regla D5 y nuevo criterio de SKIPPED_EXISTING', () => {
    it('SG14-C-01: agenda post-renovación arranca en aprobacionEfectiva, omite INFORME_INICIO y pone INFORME_FINAL +60 días', async () => {
      const { qr, query } = queryRunner({
        agendaExistente: true,
        agendaFechaMax: '2028-03-15', // INFORME_FINAL del período original (anterior al nuevo vencimiento)
        resolucionId: 55,
      });

      const r = await useCase.execute(qr, {
        protocolId: 5,
        versionId: 9,
        resolutionId: 55,
        renewal: {
          aprobacionEfectiva: '2028-01-15', // antiguo fecha_vencimiento_aprobacion
          vigenciaAnios: 1,
        },
      });

      expect(r).toEqual({
        status: 'CREATED',
        approvalExpiryDate: '2029-01-15',
        milestones: 2,
      });
      const update = query.mock.calls.find(([sql]) =>
        String(sql).includes('UPDATE resolucion.resoluciones'),
      ) as unknown as [string, unknown[]];
      expect(update[1]).toEqual([55, '2029-01-15']);

      const insert = query.mock.calls.find(([sql]) =>
        String(sql).includes('INSERT INTO seguimiento.agenda_entregables'),
      ) as unknown as [string, unknown[]];
      // INFORME_AVANCE a la mitad del año (2028 bisiesto: 366/2 = 183 días desde 2028-01-15)
      // e INFORME_FINAL 60 días tras el nuevo vencimiento.
      expect(insert[1]).toEqual([
        5,
        'INFORME_AVANCE',
        1,
        '2028-07-16',
        'INFORME_FINAL',
        1,
        '2029-03-16',
      ]);
      // Filtra la resolución por id cuando viene en el input (y no envía el versionId como
      // parámetro, para no dejar un $N sin usar que confunda a PostgreSQL).
      const lectura = query.mock.calls.find(([sql]) =>
        String(sql).includes('FROM public.protocolos p'),
      ) as unknown as [string, unknown[]];
      expect(String(lectura[0])).toContain('r.id = $2');
      expect(lectura[1]).toEqual([5, 55]);
    });

    it('SG14-C-02: en renovación, SKIPPED_EXISTING solo si existe agenda con fecha_vencimiento ≥ nuevo vencimiento', async () => {
      // Una segunda llamada al mismo nuevo período: el INFORME_FINAL del nuevo período ya existe.
      const { qr, query } = queryRunner({
        agendaExistente: true,
        agendaFechaMax: '2029-03-16', // INFORME_FINAL del nuevo período, ≥ 2029-01-15
        resolucionId: 55,
      });

      const r = await useCase.execute(qr, {
        protocolId: 5,
        versionId: 9,
        resolutionId: 55,
        renewal: { aprobacionEfectiva: '2028-01-15', vigenciaAnios: 1 },
      });

      expect(r).toEqual({ status: 'SKIPPED_EXISTING' });
      expect(escrituras(query)).toEqual([]);
    });

    it('SG14-C-03: preview de renovación devuelve los hitos del nuevo período y no escribe nada', async () => {
      const { qr, query } = queryRunner({
        agendaExistente: true,
        agendaFechaMax: '2028-03-15',
        resolucionId: 55,
      });

      const r = await useCase.preview(qr, {
        protocolId: 5,
        versionId: 9,
        resolutionId: 55,
        renewal: { aprobacionEfectiva: '2028-01-15', vigenciaAnios: 1 },
      });

      expect(r).toEqual({
        status: 'PREVIEW',
        approvalExpiryDate: '2029-01-15',
        milestones: [
          {
            tipoHito: 'INFORME_AVANCE',
            numeroSecuencia: 1,
            fechaVencimiento: '2028-07-16',
          },
          {
            tipoHito: 'INFORME_FINAL',
            numeroSecuencia: 1,
            fechaVencimiento: '2029-03-16',
          },
        ],
      });
      expect(escrituras(query)).toEqual([]);
    });
  });
});
