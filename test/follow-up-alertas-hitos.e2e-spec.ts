/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-explicit-any */

/**
 * TSK-016-SG10 (spec-003 RF-ALR / RF-15.1 v1.7.47, decisiones 86 a 95): avisos previos de los hitos
 * de seguimiento y su registro en seguimiento.alertas_hitos_enviadas (migración 2000000000015).
 *
 * App Nest completa (AppModule) contra ceish_test_db: servicio, parámetros del sistema, PATCH real
 * del pronunciamiento (SG09) y login reales. Solo se sustituyen correo, auditoría, PDF y
 * almacenamiento.
 *
 * Aislamiento: los hitos de prueba vencen en junio de 2094 y el reloj de checkAndNotify se fija en
 * esa fecha, donde no hay datos reales. La prueba de OBSERVADO usa la fecha real que fija el PATCH;
 * los avisos que esa corrida registre para hitos ajenos se borran al terminarla (y sus correos son
 * dobles en memoria).
 * Datos: prefijo ZZ_TEST_SG10_, dominio @e2e-sg10.test y año lectivo 2094. Solo ceish_test_db.
 */

jest.mock('../src/shared/middleware/dos-defense.config', () => ({
  ...jest.requireActual('../src/shared/middleware/dos-defense.config'),
  DOS_DEFENSE_CONFIG: {
    ...jest.requireActual('../src/shared/middleware/dos-defense.config')
      .DOS_DEFENSE_CONFIG,
    MAX_PETICIONES: 10_000,
    MAX_PETICIONES_AUTH: 10_000,
    MAX_PETICIONES_MEDIA: 10_000,
    MAX_INFRACCIONES: 10_000,
    DURACION_BLOQUEO_MS: 0,
  },
}));

process.env.DB_NAME = process.env.TEST_DB_NAME || 'ceish_test_db';
process.env.DB_HOST =
  process.env.TEST_DB_HOST || process.env.DB_HOST || 'localhost';
process.env.DB_PORT = process.env.TEST_DB_PORT || process.env.DB_PORT || '3100';
if (process.env.TEST_DB_USER)
  process.env.DB_USERNAME = process.env.TEST_DB_USER;
if (process.env.TEST_DB_PASSWORD)
  process.env.DB_PASSWORD = process.env.TEST_DB_PASSWORD;

import { randomBytes, randomUUID } from 'crypto';
import * as bcrypt from 'bcrypt';
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource, QueryRunner } from 'typeorm';
import { AppModule } from '../src/app.module';
import { GlobalValidationPipe } from '../src/shared/pipes/validation.pipe';
import { ResponseInterceptor } from '../src/shared/interceptors/response.interceptor';
import { PermissionsGuard } from '../src/shared/guards/permissions.guard';
import { IEmailServicePort } from '../src/modules/notifications/domain/ports/email.service.port';
import { AuditService } from '../src/modules/audit/application/services/audit.service';
import { PdfGeneratorService } from '../src/shared/utils/pdf-generator.service';
import { IStorageService } from '../src/shared/storage/domain/ports/storage.service.port';
import {
  SP_AVISO_HITO_SEGUIMIENTO_OFFSET_1,
  SP_AVISO_HITO_SEGUIMIENTO_OFFSET_2,
  SP_PLAZO_OBSERVACIONES_SEGUIMIENTO,
  SystemParamsService,
} from '../src/modules/sistema/application/services/system-params.service';
import { FollowUpAlertService } from '../src/modules/follow-up/application/services/follow-up-alert.service';
import { CreateAlertasHitosEnviadas2000000000015 } from '../src/migrations/2000000000015-CreateAlertasHitosEnviadas';

const PREFIX = 'ZZ_TEST_SG10_';
const EMAIL_DOMAIN = '@e2e-sg10.test';
const ANIO = 2094;
const TIPO_IO = 5;
const ESTADO_APROBADO = 17;
/** Lunes 01/06/2094, 10:00 en Ecuador. */
const AHORA = new Date('2094-06-01T15:00:00.000Z');

interface Protocolo {
  id: number;
  codigo: string;
}

describe('SG10 — avisos previos de los hitos de seguimiento (ceish_test_db)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let alertas: FollowUpAlertService;
  let params: SystemParamsService;
  let password: string;
  let investigadorId: number;
  const tokens: Record<string, string> = {};
  let fixtures = 0;
  let secuencia = 0;
  const sendHtml = jest.fn().mockResolvedValue(undefined);
  const createLog = jest.fn().mockResolvedValue(undefined);

  const api = () => request(app.getHttpServer());

  /** Correos de las pruebas (los de hitos ajenos, si los hubiera, se ignoran). */
  const correosDe = (codigo: string) =>
    sendHtml.mock.calls.filter(([, asunto]) =>
      String(asunto).endsWith(`Protocolo ${codigo}`),
    );

  async function cleanup(): Promise<void> {
    const protocolIds = `SELECT id FROM public.protocolos WHERE titulo LIKE '${PREFIX}%'`;
    await ds.query(
      `DELETE FROM evaluacion.convocatorias WHERE anio_lectivo = $1`,
      [ANIO],
    );
    await ds.query(
      `DELETE FROM seguimiento.informes_entregados WHERE protocolo_id IN (${protocolIds})`,
    );
    // Las filas de alertas_hitos_enviadas caen en cascada con el hito.
    await ds.query(
      `DELETE FROM seguimiento.agenda_entregables WHERE protocolo_id IN (${protocolIds})`,
    );
    await ds.query(
      `DELETE FROM public.protocolos WHERE titulo LIKE '${PREFIX}%'`,
    );
    await ds.query(
      `DELETE FROM catalogos.usuarios_roles WHERE usuario_id IN
         (SELECT id FROM catalogos.usuarios WHERE email_institucional LIKE $1)`,
      [`%${EMAIL_DOMAIN}`],
    );
    await ds.query(
      `DELETE FROM catalogos.usuarios WHERE email_institucional LIKE $1`,
      [`%${EMAIL_DOMAIN}`],
    );
  }

  async function insertUser(key: string, hash: string, rol: string) {
    const [row] = await ds.query(
      `INSERT INTO catalogos.usuarios
         (cedula, nombres_completos, email_institucional, password_hash, activo, email_verificado)
       VALUES ($1, $2, $3, $4, true, true) RETURNING id`,
      [`ZZ10${key}`, `${PREFIX}${key}`, `${key}${EMAIL_DOMAIN}`, hash],
    );
    await ds.query(
      `INSERT INTO catalogos.usuarios_roles (usuario_id, rol_id)
       SELECT $1, id FROM catalogos.roles WHERE codigo = $2`,
      [row.id, rol],
    );
    return row.id as number;
  }

  async function login(key: string): Promise<string> {
    const res = await api()
      .post('/api/auth/login')
      .send({ email: `${key}${EMAIL_DOMAIN}`, password });
    if (
      res.status !== 201 ||
      typeof res.body?.data?.access_token !== 'string'
    ) {
      throw new Error(`Login de ${key} falló con status ${res.status}`);
    }
    return res.body.data.access_token as string;
  }

  async function crearProtocolo(): Promise<Protocolo> {
    fixtures += 1;
    const codigo = `ZZ10-${fixtures}`;
    const [p] = await ds.query(
      `INSERT INTO public.protocolos
         (titulo, codigo_ceish, investigador_principal_id, tipo_estudio_id, estado_id, version,
          nivel_riesgo_confirmado, fecha_aprobacion)
       VALUES ($1, $2, $3, $4, $5, 1, true, CURRENT_DATE) RETURNING id`,
      [
        `${PREFIX}p${fixtures}`,
        codigo,
        investigadorId,
        TIPO_IO,
        ESTADO_APROBADO,
      ],
    );
    return { id: p.id, codigo };
  }

  async function crearHito(
    p: Protocolo,
    vence: string,
    estado = 'PENDIENTE',
  ): Promise<number> {
    secuencia += 1;
    const [h] = await ds.query(
      `INSERT INTO seguimiento.agenda_entregables
         (protocolo_id, tipo_hito, numero_secuencia, fecha_vencimiento, estado)
       VALUES ($1, 'INFORME_AVANCE', $2, $3::date, $4) RETURNING id`,
      [p.id, secuencia, vence, estado],
    );
    return h.id as number;
  }

  async function avisosDe(hitoId: number): Promise<number[]> {
    const filas = await ds.query(
      `SELECT offset_dias FROM seguimiento.alertas_hitos_enviadas
        WHERE agenda_entregable_id = $1 ORDER BY offset_dias`,
      [hitoId],
    );
    return filas.map((f: any) => Number(f.offset_dias));
  }

  beforeAll(async () => {
    const fix: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(IEmailServicePort)
      .useValue({ sendHtml })
      .overrideProvider(AuditService)
      .useValue({ createLog })
      .overrideProvider(PdfGeneratorService)
      .useValue({})
      .overrideProvider(IStorageService)
      .useValue({})
      .compile();

    app = fix.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalInterceptors(new ResponseInterceptor());
    app.useGlobalPipes(new GlobalValidationPipe());
    await app.init();
    ds = app.get(DataSource);
    alertas = app.get(FollowUpAlertService, { strict: false });
    params = app.get(SystemParamsService, { strict: false });

    const [{ current_database: activa }] = await ds.query(
      'SELECT current_database()',
    );
    if (!String(activa).includes('test')) {
      throw new Error(`ABORT: DataSource conectado a '${activa}'.`);
    }

    await cleanup();
    (PermissionsGuard as any).cache.clear();
    expect(
      await ds.query(
        `SELECT clave, valor FROM sistema.parametros_sistema
          WHERE clave IN ($1, $2, $3) ORDER BY clave`,
        [
          SP_AVISO_HITO_SEGUIMIENTO_OFFSET_1,
          SP_AVISO_HITO_SEGUIMIENTO_OFFSET_2,
          SP_PLAZO_OBSERVACIONES_SEGUIMIENTO,
        ],
      ),
    ).toEqual([
      { clave: SP_AVISO_HITO_SEGUIMIENTO_OFFSET_1, valor: '15' },
      { clave: SP_AVISO_HITO_SEGUIMIENTO_OFFSET_2, valor: '1' },
      { clave: SP_PLAZO_OBSERVACIONES_SEGUIMIENTO, valor: '15' },
    ]);

    // Contraseña generada aquí; nunca se imprime ni se escribe en el código.
    password = `${randomBytes(12).toString('base64url')}Aa1!`;
    const hash = await bcrypt.hash(password, 10);
    await insertUser('SEC', hash, 'SECRETARIA');
    await insertUser('PRE', hash, 'PRESIDENTE');
    investigadorId = await insertUser('INV', hash, 'INVESTIGADOR');
    tokens.SEC = await login('SEC');
  }, 120_000);

  beforeEach(() => {
    sendHtml.mockClear();
    createLog.mockClear();
  });

  afterAll(async () => {
    if (ds) {
      await cleanup();
      const [r] = await ds.query(
        `SELECT
           (SELECT count(*)::int FROM public.protocolos WHERE titulo LIKE $1) AS protocolos,
           (SELECT count(*)::int FROM catalogos.usuarios WHERE email_institucional LIKE $2) AS usuarios,
           (SELECT count(*)::int FROM evaluacion.convocatorias WHERE anio_lectivo = $3) AS convocatorias,
           (SELECT count(*)::int FROM seguimiento.agenda_entregables
             WHERE fecha_vencimiento BETWEEN '2094-01-01' AND '2094-12-31') AS hitos_2094`,
        [`${PREFIX}%`, `%${EMAIL_DOMAIN}`, ANIO],
      );
      expect(r).toEqual({
        protocolos: 0,
        usuarios: 0,
        convocatorias: 0,
        hitos_2094: 0,
      });
    }
    await app?.close();
  });

  it('envía y registra el aviso con la fecha de la base; una segunda corrida el mismo día no envía', async () => {
    const p = await crearProtocolo();
    const hito = await crearHito(p, '2094-06-16');

    const primera = await alertas.checkAndNotify(AHORA);

    expect(primera.fechaReferencia).toBe('2094-06-01');
    expect(correosDe(p.codigo)).toHaveLength(1);
    expect(await avisosDe(hito)).toEqual([15]);
    const [fila] = await ds.query(
      `SELECT enviada_en BETWEEN NOW() - INTERVAL '2 minutes' AND NOW() AS de_la_base
         FROM seguimiento.alertas_hitos_enviadas WHERE agenda_entregable_id = $1`,
      [hito],
    );
    expect(fila.de_la_base).toBe(true);

    sendHtml.mockClear();
    await alertas.checkAndNotify(AHORA);

    expect(correosDe(p.codigo)).toHaveLength(0);
    expect(await avisosDe(hito)).toEqual([15]);
  });

  it('aviso atrasado: faltan 1 sin avisos → un solo correo y quedan registrados 1 y 15; al día siguiente nada más', async () => {
    const p = await crearProtocolo();
    const hito = await crearHito(p, '2094-06-02');

    await alertas.checkAndNotify(AHORA);

    expect(correosDe(p.codigo)).toHaveLength(1);
    expect(correosDe(p.codigo)[0][1]).toContain('vence en 1 día');
    expect(await avisosDe(hito)).toEqual([1, 15]);

    sendHtml.mockClear();
    await alertas.checkAndNotify(new Date('2094-06-02T15:00:00.000Z'));
    expect(correosDe(p.codigo)).toHaveLength(0);
  });

  it('solo PENDIENTE y OBSERVADO dentro del plazo reciben aviso; cerrados y vencidos, no', async () => {
    const p = await crearProtocolo();
    const hitos: Record<string, number> = {};
    for (const estado of [
      'PENDIENTE',
      'OBSERVADO',
      'PRESENTADO',
      'APROBADO',
      'CIERRE_DEFINITIVO',
      'VENCIDO',
    ]) {
      hitos[estado] = await crearHito(p, '2094-06-02', estado);
    }
    const pasado = await crearHito(p, '2094-05-31');

    await alertas.checkAndNotify(AHORA);

    expect(correosDe(p.codigo)).toHaveLength(2);
    for (const [estado, id] of Object.entries(hitos)) {
      expect([estado, await avisosDe(id)]).toEqual([
        estado,
        ['PENDIENTE', 'OBSERVADO'].includes(estado) ? [1, 15] : [],
      ]);
    }
    expect(await avisosDe(pasado)).toEqual([]);
  });

  it('el destinatario es solo el investigador principal (ni Secretaría ni Presidencia)', async () => {
    const p = await crearProtocolo();
    await crearHito(p, '2094-06-16');

    await alertas.checkAndNotify(AHORA);

    const correos = correosDe(p.codigo);
    expect(correos.map(([destino]) => destino)).toEqual([`INV${EMAIL_DOMAIN}`]);
    const destinos = sendHtml.mock.calls.map(([destino]) => destino);
    expect(destinos).not.toContain(`SEC${EMAIL_DOMAIN}`);
    expect(destinos).not.toContain(`PRE${EMAIL_DOMAIN}`);
    expect(correos[0][2]).toContain(
      `/dashboard/protocols/workspace/${p.id}/follow-up`,
    );
    expect(correos[0][2]).toContain('16/06/2094');
  });

  it('usa los parámetros de la base: con 10 y 2, un hito a 15 días no recibe aviso y uno a 10 sí', async () => {
    const p = await crearProtocolo();
    const a15 = await crearHito(p, '2094-06-16');
    const a10 = await crearHito(p, '2094-06-11');
    const cambiar = async (uno: string, dos: string) => {
      await ds.query(
        `UPDATE sistema.parametros_sistema SET valor = $2 WHERE clave = $1`,
        [SP_AVISO_HITO_SEGUIMIENTO_OFFSET_1, uno],
      );
      await ds.query(
        `UPDATE sistema.parametros_sistema SET valor = $2 WHERE clave = $1`,
        [SP_AVISO_HITO_SEGUIMIENTO_OFFSET_2, dos],
      );
      await params.refresh();
    };
    try {
      await cambiar('10', '2');
      await alertas.checkAndNotify(AHORA);
    } finally {
      await cambiar('15', '1');
    }

    expect(await avisosDe(a15)).toEqual([]);
    expect(await avisosDe(a10)).toEqual([10]);
    expect(correosDe(p.codigo)).toHaveLength(1);
  });

  it('dos corridas simultáneas → un solo correo y una fila', async () => {
    const p = await crearProtocolo();
    const hito = await crearHito(p, '2094-06-16');
    // Se bloquean las inserciones hasta que las dos corridas leyeron el hito sin avisos y están
    // esperando para insertar: solo el UNIQUE con ON CONFLICT puede separarlas.
    const retenedor = ds.createQueryRunner();
    await retenedor.connect();
    await retenedor.startTransaction();
    let resultados: Array<{ avisosEnviados: number }> = [];
    let esperando = 0;
    try {
      await retenedor.query(
        `LOCK TABLE seguimiento.alertas_hitos_enviadas IN EXCLUSIVE MODE`,
      );
      const corridas = Promise.all([
        alertas.checkAndNotify(AHORA),
        alertas.checkAndNotify(AHORA),
      ]);
      for (let i = 0; i < 100 && esperando < 2; i += 1) {
        await new Promise((r) => setTimeout(r, 100));
        const [{ n }] = await ds.query(
          `SELECT count(*)::int AS n FROM pg_stat_activity
            WHERE datname = current_database() AND wait_event_type = 'Lock'
              AND query LIKE '%INSERT INTO seguimiento.alertas_hitos_enviadas%'`,
        );
        esperando = n;
      }
      await retenedor.commitTransaction();
      resultados = await corridas;
    } finally {
      if (retenedor.isTransactionActive) await retenedor.rollbackTransaction();
      await retenedor.release();
    }

    expect(esperando).toBe(2);
    expect(resultados).toHaveLength(2);
    expect(correosDe(p.codigo)).toHaveLength(1);
    expect(await avisosDe(hito)).toEqual([15]);
  }, 30_000);

  it('si el correo falla: queda la fila, se audita y no se reintenta al día siguiente', async () => {
    const p = await crearProtocolo();
    const hito = await crearHito(p, '2094-06-16');
    sendHtml.mockRejectedValueOnce(new Error('SMTP caído'));

    const r = await alertas.checkAndNotify(AHORA);

    expect(r.avisosFallidos).toBe(1);
    expect(await avisosDe(hito)).toEqual([15]);
    expect(createLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'FOLLOW_UP_ALERT_EMAIL_FAILED',
        recordId: hito,
        protocolCode: p.codigo,
      }),
    );

    sendHtml.mockClear();
    await alertas.checkAndNotify(new Date('2094-06-02T15:00:00.000Z'));
    expect(correosDe(p.codigo)).toHaveLength(0);
  });

  it('OBSERVADO (PATCH real de SG09): borra los avisos del hito, registra el umbral ya cubierto, no avisa ese día y sí en la víspera', async () => {
    const inicio = (await ds.query('SELECT NOW() AS t'))[0].t as Date;
    const p = await crearProtocolo();
    const hito = await crearHito(p, '2094-06-02', 'PRESENTADO');
    const otro = await crearHito(p, '2094-06-16');
    await ds.query(
      `INSERT INTO seguimiento.alertas_hitos_enviadas (agenda_entregable_id, offset_dias)
       VALUES ($1, 15), ($1, 1), ($2, 15)`,
      [hito, otro],
    );
    const [ie] = await ds.query(
      `INSERT INTO seguimiento.informes_entregados
         (agenda_entregable_id, protocolo_id, subido_por, ruta_archivo)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [
        hito,
        p.id,
        investigadorId,
        `protocols/${p.id}/follow-up/${hito}/${randomUUID()}.pdf`,
      ],
    );
    const [c] = await ds.query(
      `INSERT INTO evaluacion.convocatorias
         (numero_convocatoria, anio_lectivo, fecha_reunion, fecha_entrega_evaluacion, estado)
       VALUES ($1, $2, NOW() - INTERVAL '1 day', NOW(), 'PROGRAMADA') RETURNING id`,
      [`ZZ10-${fixtures}`, ANIO],
    );
    const [cp] = await ds.query(
      `INSERT INTO evaluacion.convocatoria_protocolos
         (convocatoria_id, protocolo_id, orden, fecha_plazo_normativo, item_tipo,
          informe_entregado_id)
       VALUES ($1, $2, 1, NOW(), 'INFORME_SEGUIMIENTO', $3) RETURNING id`,
      [c.id, p.id, ie.id],
    );

    const res = await api()
      .patch(
        `/api/follow-up/meetings/${c.id}/informes/${cp.id}/pronunciamiento`,
      )
      .set('Authorization', `Bearer ${tokens.SEC}`)
      .send({ pronunciamiento: 'OBSERVADO' });

    expect(res.status).toBe(200);
    // SG09d: con plazo 15, el umbral 15 queda cubierto por el correo del pronunciamiento.
    expect(await avisosDe(hito)).toEqual([15]);
    expect(await avisosDe(otro)).toEqual([15]);

    const nueva: string = res.body.data.fechaVencimiento;
    const visperas = new Date(`${nueva}T15:00:00.000Z`);
    visperas.setUTCDate(visperas.getUTCDate() - 1);
    let correosMismoDia: unknown[] = [];
    let avisosMismoDia: number[] = [];
    sendHtml.mockClear();
    try {
      await alertas.checkAndNotify();
      correosMismoDia = correosDe(p.codigo);
      avisosMismoDia = await avisosDe(hito);
      sendHtml.mockClear();
      await alertas.checkAndNotify(visperas);
    } finally {
      // Avisos de hitos ajenos que esta corrida haya registrado en ceish_test_db.
      await ds.query(
        `DELETE FROM seguimiento.alertas_hitos_enviadas
          WHERE enviada_en >= $1
            AND agenda_entregable_id NOT IN (
              SELECT ae.id FROM seguimiento.agenda_entregables ae
                JOIN public.protocolos pr ON pr.id = ae.protocolo_id
               WHERE pr.titulo LIKE $2)`,
        [inicio, `${PREFIX}%`],
      );
    }

    expect(correosMismoDia).toEqual([]);
    expect(avisosMismoDia).toEqual([15]);
    const correos = correosDe(p.codigo);
    expect(correos).toHaveLength(1);
    expect(correos[0][0]).toBe(`INV${EMAIL_DOMAIN}`);
    expect(correos[0][1]).toContain('vence en 1 día');
    expect(await avisosDe(hito)).toEqual([1, 15]);
  });

  describe('migración 2000000000015 (transacción con ROLLBACK)', () => {
    const migracion = new CreateAlertasHitosEnviadas2000000000015();
    const tabla = (qr: QueryRunner) =>
      qr.query(
        `SELECT count(*)::int AS n FROM information_schema.tables
          WHERE table_schema = 'seguimiento' AND table_name = 'alertas_hitos_enviadas'`,
      );
    const parametros = (qr: QueryRunner) =>
      qr.query(
        `SELECT clave, valor, tipo_dato FROM sistema.parametros_sistema
          WHERE clave IN ($1, $2) ORDER BY clave`,
        [
          SP_AVISO_HITO_SEGUIMIENTO_OFFSET_1,
          SP_AVISO_HITO_SEGUIMIENTO_OFFSET_2,
        ],
      );

    async function enTransaccion(
      accion: (qr: QueryRunner) => Promise<void>,
    ): Promise<void> {
      const qr = ds.createQueryRunner();
      await qr.connect();
      await qr.startTransaction();
      try {
        // Los avisos que ya existan se vacían solo en esta transacción.
        await qr.query(`DELETE FROM seguimiento.alertas_hitos_enviadas`);
        await accion(qr);
      } finally {
        await qr.rollbackTransaction();
        await qr.release();
      }
    }

    it('down() aborta si la tabla tiene filas; la tabla y los parámetros siguen', async () => {
      const p = await crearProtocolo();
      const hito = await crearHito(p, '2094-06-16');
      await enTransaccion(async (qr) => {
        await qr.query(
          `INSERT INTO seguimiento.alertas_hitos_enviadas (agenda_entregable_id, offset_dias)
           VALUES ($1, 15)`,
          [hito],
        );
        await expect(migracion.down(qr)).rejects.toThrow(
          /SG10: 1 fila\(s\) en seguimiento.alertas_hitos_enviadas/,
        );
        expect(await tabla(qr)).toEqual([{ n: 1 }]);
        expect(await parametros(qr)).toHaveLength(2);
      });
    });

    it('sin filas: down() quita la tabla y las claves; up() las crea con 15 y 1 y conserva un valor existente', async () => {
      await enTransaccion(async (qr) => {
        await migracion.down(qr);
        expect(await tabla(qr)).toEqual([{ n: 0 }]);
        expect(await parametros(qr)).toEqual([]);

        await qr.query(
          `INSERT INTO sistema.parametros_sistema (clave, valor, tipo_dato)
           VALUES ($1, '20', 'INTEGER')`,
          [SP_AVISO_HITO_SEGUIMIENTO_OFFSET_1],
        );
        await migracion.up(qr);
        expect(await tabla(qr)).toEqual([{ n: 1 }]);
        expect(await parametros(qr)).toEqual([
          {
            clave: SP_AVISO_HITO_SEGUIMIENTO_OFFSET_1,
            valor: '20',
            tipo_dato: 'INTEGER',
          },
          {
            clave: SP_AVISO_HITO_SEGUIMIENTO_OFFSET_2,
            valor: '1',
            tipo_dato: 'INTEGER',
          },
        ]);
      });
    });

    it('UNIQUE (agenda_entregable_id, offset_dias) y FK en cascada con el hito', async () => {
      const p = await crearProtocolo();
      const hito = await crearHito(p, '2094-06-16');
      await enTransaccion(async (qr) => {
        await qr.query(
          `INSERT INTO seguimiento.alertas_hitos_enviadas (agenda_entregable_id, offset_dias)
           VALUES ($1, 15)`,
          [hito],
        );
        await expect(
          qr.query(
            `INSERT INTO seguimiento.alertas_hitos_enviadas (agenda_entregable_id, offset_dias)
             VALUES ($1, 15)`,
            [hito],
          ),
        ).rejects.toThrow(/uq_alertas_hitos_enviadas_offset/);
      });
      await ds.query(
        `INSERT INTO seguimiento.alertas_hitos_enviadas (agenda_entregable_id, offset_dias)
         VALUES ($1, 15)`,
        [hito],
      );
      await ds.query(
        `DELETE FROM seguimiento.agenda_entregables WHERE id = $1`,
        [hito],
      );
      expect(await avisosDe(hito)).toEqual([]);
    });
  });
});
