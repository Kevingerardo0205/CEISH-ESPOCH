/**
 * TSK-016-SG03b (spec-003 RF-15.1 v1.7.43): backfill de la agenda de seguimiento con AppModule real.
 * Solo ceish_test_db. El repositorio del comando se acota a los protocolos ZZ_TEST_BKF_: la base
 * tiene otros protocolos aprobados sin agenda que esta suite no debe tocar.
 */

process.env.DB_NAME = process.env.TEST_DB_NAME || 'ceish_test_db';
process.env.DB_HOST =
  process.env.TEST_DB_HOST || process.env.DB_HOST || 'localhost';
process.env.DB_PORT = process.env.TEST_DB_PORT || process.env.DB_PORT || '3100';
if (process.env.TEST_DB_USER)
  process.env.DB_USERNAME = process.env.TEST_DB_USER;
if (process.env.TEST_DB_PASSWORD)
  process.env.DB_PASSWORD = process.env.TEST_DB_PASSWORD;

import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import {
  BackfillFollowUpScheduleCli,
  BackfillScheduleSqlRepository,
  BackfillSummary,
  parseBackfillArgs,
} from '../src/cli/backfill-follow-up-schedule.cli';
import { GenerateScheduleUseCase } from '../src/modules/follow-up/application/use-cases/generate-schedule.use-case';
import { computeFollowUpSchedule } from '../src/modules/follow-up/domain/compute-follow-up-schedule';
import { IEmailServicePort } from '../src/modules/notifications/domain/ports/email.service.port';
import { ProtocolStatus } from '../src/modules/protocols/domain/enums/protocol-status.enum';

const PREFIX = 'ZZ_TEST_BKF_';
const EMAIL = 'inv@e2e-bkf.test';
const APROBACION = '2026-03-10';
const VENCIMIENTO = '2027-03-10';

interface Hito {
  tipoHito: string;
  numeroSecuencia: number;
  fechaVencimiento: string;
}

interface TipoEstudio {
  id: number;
  periodicidad: number;
  inicio: boolean;
  final: boolean;
}

describe('TSK-016-SG03b — backfill de la agenda (ceish_test_db)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let investigadorId: number;
  let io: TipoEstudio;
  let ajenasAntes: number;
  const ids: Record<string, number> = {};

  const sql = <T>(text: string, params: unknown[] = []): Promise<T[]> =>
    ds.query(text, params);

  async function cleanup(): Promise<void> {
    const propios = `(SELECT id FROM public.protocolos WHERE titulo LIKE $1)`;
    for (const statement of [
      `DELETE FROM seguimiento.agenda_entregables WHERE protocolo_id IN ${propios}`,
      `DELETE FROM resolucion.resoluciones WHERE protocolo_id IN ${propios}`,
      `UPDATE public.protocolos SET version_actual_id = NULL WHERE titulo LIKE $1`,
      `DELETE FROM public.versiones_protocolo WHERE protocolo_id IN ${propios}`,
      `DELETE FROM public.protocolos WHERE titulo LIKE $1`,
    ]) {
      await sql(statement, [`${PREFIX}%`]);
    }
    await sql(`DELETE FROM catalogos.usuarios WHERE email_institucional = $1`, [
      EMAIL,
    ]);
  }

  /** Filas de agenda de protocolos que no son de esta suite. */
  async function contarAjenas(): Promise<number> {
    const [r] = await sql<{ n: number }>(
      `SELECT count(*)::int AS n
         FROM seguimiento.agenda_entregables a
         JOIN public.protocolos p ON p.id = a.protocolo_id
        WHERE p.titulo NOT LIKE $1`,
      [`${PREFIX}%`],
    );
    return r.n;
  }

  async function crearProtocolo(
    key: string,
    over: {
      estado?: ProtocolStatus;
      tipoId?: number;
      periodo?: number | null;
      sinResolucion?: boolean;
    } = {},
  ): Promise<void> {
    const estado = over.estado ?? ProtocolStatus.APROBADO;
    const [p] = await sql<{ id: number }>(
      `INSERT INTO public.protocolos
         (titulo, codigo_ceish, investigador_principal_id, tipo_estudio_id, estado_id, version,
          nivel_riesgo_confirmado, fecha_aprobacion)
       VALUES ($1, $1, $2, $3, $4, 1, true, $5::date) RETURNING id`,
      [
        `${PREFIX}${key}`,
        investigadorId,
        over.tipoId ?? io.id,
        estado,
        APROBACION,
      ],
    );
    const [v] = await sql<{ id: number }>(
      `INSERT INTO public.versiones_protocolo (protocolo_id, numero_version, estado_id)
       VALUES ($1, 1, $2) RETURNING id`,
      [p.id, estado],
    );
    await sql(
      `UPDATE public.protocolos SET version_actual_id = $1 WHERE id = $2`,
      [v.id, p.id],
    );
    if (!over.sinResolucion) {
      await sql(
        `INSERT INTO resolucion.resoluciones
           (protocolo_id, version_id, vigencia_aprobacion_anios, periodo_seguimiento_dias)
         VALUES ($1, $2, 1, $3)`,
        [p.id, v.id, over.periodo === undefined ? 180 : over.periodo],
      );
    }
    ids[key] = p.id;
  }

  /** Ejecuta el comando con las opciones dadas, solo sobre los protocolos de `keys`. */
  async function ejecutar(
    keys: string[],
    ...args: string[]
  ): Promise<{ resumen: BackfillSummary; lines: string[] }> {
    const real = new BackfillScheduleSqlRepository(ds);
    const permitidos = new Set(keys.map((k) => ids[k]));
    const lines: string[] = [];
    const cli = new BackfillFollowUpScheduleCli(
      ds,
      app.get(GenerateScheduleUseCase, { strict: false }),
      {
        getCurrentDate: () => real.getCurrentDate(),
        findApprovedProtocols: async () =>
          (await real.findApprovedProtocols()).filter((p) =>
            permitidos.has(p.id),
          ),
      },
      (line) => lines.push(line),
    );
    return { resumen: await cli.execute(parseBackfillArgs(args)), lines };
  }

  const agenda = (key: string): Promise<Hito[]> =>
    sql<Hito>(
      `SELECT tipo_hito AS "tipoHito", numero_secuencia AS "numeroSecuencia",
              to_char(fecha_vencimiento, 'YYYY-MM-DD') AS "fechaVencimiento"
         FROM seguimiento.agenda_entregables WHERE protocolo_id = $1 ORDER BY id`,
      [ids[key]],
    );

  async function fechas(
    key: string,
  ): Promise<{ aprobacion: string; vencimiento: string | null }> {
    const [r] = await sql<{ aprobacion: string; vencimiento: string | null }>(
      `SELECT to_char(p.fecha_aprobacion, 'YYYY-MM-DD') AS aprobacion,
              to_char(r.fecha_vencimiento_aprobacion, 'YYYY-MM-DD') AS vencimiento
         FROM public.protocolos p
         LEFT JOIN resolucion.resoluciones r ON r.version_id = p.version_actual_id
        WHERE p.id = $1`,
      [ids[key]],
    );
    return r;
  }

  const esperado = (periodo: number | null, reportBaseDate?: string) =>
    computeFollowUpSchedule({
      approvalDate: APROBACION,
      reportBaseDate,
      validityYears: 1,
      resolutionPeriodDays: periodo,
      studyTypePeriodDays: io.periodicidad,
      requiresStartReport: io.inicio,
      requiresFinalReport: io.final,
    });

  const GENERAL = ['IO_180', 'IO_NULL', 'EX', 'NO_APROBADO', 'CON_AGENDA'];

  beforeAll(async () => {
    const fix = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(IEmailServicePort)
      .useValue({ sendHtml: jest.fn().mockResolvedValue(undefined) })
      .compile();
    app = fix.createNestApplication();
    await app.init();
    ds = app.get(DataSource);

    const [{ db }] = await sql<{ db: string }>(
      'SELECT current_database() AS db',
    );
    if (!db.endsWith('test_db')) {
      throw new Error(`ABORT: conectado a '${db}'. Solo ceish_test_db.`);
    }
    await cleanup();
    ajenasAntes = await contarAjenas();

    const tipo = async (codigo: string): Promise<TipoEstudio> => {
      const [t] = await sql<TipoEstudio>(
        `SELECT id, periodicidad_informe_dias AS periodicidad,
                requiere_informe_inicio AS inicio, requiere_informe_final AS final
           FROM catalogos.tipos_estudio WHERE codigo = $1`,
        [codigo],
      );
      return t;
    };
    io = await tipo('IO');
    const ex = await tipo('EX');

    // password_hash no es un hash válido: este usuario no puede iniciar sesión.
    const [u] = await sql<{ id: number }>(
      `INSERT INTO catalogos.usuarios
         (cedula, nombres_completos, email_institucional, password_hash, activo, email_verificado)
       VALUES ('ZZBKFINV1', $1, $2, '!', true, true) RETURNING id`,
      [`${PREFIX}INV`, EMAIL],
    );
    investigadorId = u.id;

    await crearProtocolo('IO_180');
    await crearProtocolo('IO_NULL', { periodo: null });
    await crearProtocolo('EX', { tipoId: ex.id });
    await crearProtocolo('NO_APROBADO', { estado: ProtocolStatus.EVALUADO });
    await crearProtocolo('CON_AGENDA');
    await crearProtocolo('BASE_HOY');
    await crearProtocolo('SIN_RESOLUCION', { sinResolucion: true });
    await crearProtocolo('TRAS_ERROR');
    await sql(
      `INSERT INTO seguimiento.agenda_entregables
         (protocolo_id, tipo_hito, numero_secuencia, fecha_vencimiento)
       VALUES ($1, 'INFORME_INICIO', 1, '2026-12-31')`,
      [ids.CON_AGENDA],
    );
  });

  afterAll(async () => {
    if (ds?.isInitialized) {
      await cleanup();
      const [r] = await sql<{ n: number }>(
        `SELECT (SELECT count(*) FROM public.protocolos WHERE titulo LIKE $1)::int
              + (SELECT count(*) FROM catalogos.usuarios WHERE email_institucional = $2)::int AS n`,
        [`${PREFIX}%`, EMAIL],
      );
      expect(r.n).toBe(0);
      expect(await contarAjenas()).toBe(ajenasAntes);
    }
    await app?.close();
  });

  const intactos = async (): Promise<void> => {
    expect(await agenda('EX')).toEqual([]);
    expect(await agenda('NO_APROBADO')).toEqual([]);
    expect(await agenda('CON_AGENDA')).toEqual([
      {
        tipoHito: 'INFORME_INICIO',
        numeroSecuencia: 1,
        fechaVencimiento: '2026-12-31',
      },
    ]);
    for (const key of ['EX', 'NO_APROBADO', 'CON_AGENDA']) {
      expect(await fechas(key)).toEqual({
        aprobacion: APROBACION,
        vencimiento: null,
      });
    }
  };

  it('sin opciones (simulación): lista los hitos y no escribe ninguna fila', async () => {
    const { resumen, lines } = await ejecutar(GENERAL);
    expect(resumen).toEqual({ created: 2, skipped: 2, errors: 0, exitCode: 0 });
    for (const m of esperado(180).milestones) {
      expect(
        lines.some((l) =>
          l.startsWith(
            `  ${m.tipoHito} #${m.numeroSecuencia}: ${m.fechaVencimiento}`,
          ),
        ),
      ).toBe(true);
    }
    // Aprobación fija en 2026-03-10: el informe de inicio (2026-04-09) ya está vencido.
    expect(lines).toContain('  INFORME_INICIO #1: 2026-04-09 VENCIDO');

    for (const key of ['IO_180', 'IO_NULL']) {
      expect(await agenda(key)).toEqual([]);
      expect((await fechas(key)).vencimiento).toBeNull();
    }
    await intactos();
  });

  it('--apply crea las filas de computeFollowUpSchedule y guarda el vencimiento', async () => {
    const { resumen } = await ejecutar(GENERAL, '--apply');
    expect(resumen).toEqual({ created: 2, skipped: 2, errors: 0, exitCode: 0 });
    expect(await agenda('IO_180')).toEqual(esperado(180).milestones);
    expect(await agenda('IO_NULL')).toEqual(esperado(null).milestones);
    for (const key of ['IO_180', 'IO_NULL']) {
      expect(await fechas(key)).toEqual({
        aprobacion: APROBACION,
        vencimiento: VENCIMIENTO,
      });
    }
  });

  it('EX, no aprobados y los que ya tenían agenda quedan intactos', async () => {
    await intactos();
  });

  it('un segundo --apply no crea nada', async () => {
    const { resumen } = await ejecutar(GENERAL, '--apply');
    expect(resumen).toEqual({ created: 0, skipped: 4, errors: 0, exitCode: 0 });
    expect(await agenda('IO_180')).toEqual(esperado(180).milestones);
    await intactos();
  });

  it('--base=hoy cuenta los informes desde CURRENT_DATE sin cambiar fecha_aprobacion, el vencimiento ni el informe final', async () => {
    const [{ hoy }] = await sql<{ hoy: string }>(
      `SELECT to_char(CURRENT_DATE, 'YYYY-MM-DD') AS hoy`,
    );
    const { resumen } = await ejecutar(['BASE_HOY'], '--apply', '--base=hoy');
    expect(resumen).toEqual({ created: 1, skipped: 0, errors: 0, exitCode: 0 });

    const filas = await agenda('BASE_HOY');
    expect(filas).toEqual(esperado(180, hoy).milestones);
    expect(filas.find((h) => h.tipoHito === 'INFORME_INICIO')).not.toEqual(
      esperado(180).milestones[0],
    );
    expect(filas.at(-1)).toEqual({
      tipoHito: 'INFORME_FINAL',
      numeroSecuencia: 1,
      fechaVencimiento: '2027-05-09',
    });
    expect(await fechas('BASE_HOY')).toEqual({
      aprobacion: APROBACION,
      vencimiento: VENCIMIENTO,
    });
  });

  it('un protocolo sin resolución da error y código 1, y los demás se crean', async () => {
    const { resumen, lines } = await ejecutar(
      ['SIN_RESOLUCION', 'TRAS_ERROR'],
      '--apply',
    );
    expect(resumen).toEqual({ created: 1, skipped: 0, errors: 1, exitCode: 1 });
    expect(lines.join('\n')).toContain(`${PREFIX}SIN_RESOLUCION: ERROR:`);
    expect(await agenda('SIN_RESOLUCION')).toEqual([]);
    expect(await agenda('TRAS_ERROR')).toEqual(esperado(180).milestones);
  });
});
