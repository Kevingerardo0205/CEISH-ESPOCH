/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-explicit-any */

/**
 * TSK-009-N29 — E2E (ceish_test_db): evaluators y riskDiscrepancy en pending-protocols (RF-09.6) y
 * convocados en POST /evaluations/meetings/recipients-preview (RF-09.7), con paridad contra los
 * correos que intenta el POST /evaluations/meetings real.
 *
 * RolesGuard, repositorios y use cases reales; solo se sustituyen JwtAuthGuard (cabeceras x-user-id
 * y x-roles), correo, auditoría, almacenamiento y el generador del PDF.
 * Datos: prefijo ZZ_TEST_N29_, dominio @e2e-n29.test y año lectivo 2098; se borran en beforeAll y
 * afterAll. La base puede tener otros evaluadores reales: se comparan los de prueba o conjuntos
 * completos, nunca totales fijos.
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

import { randomUUID } from 'crypto';
import { Test, TestingModule } from '@nestjs/testing';
import { ExecutionContext, INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { GlobalValidationPipe } from '../src/shared/pipes/validation.pipe';
import { JwtAuthGuard } from '../src/shared/guards/jwt-auth.guard';
import { IEmailServicePort } from '../src/modules/notifications/domain/ports/email.service.port';
import { AuditService } from '../src/modules/audit/application/services/audit.service';
import { IStorageService } from '../src/shared/storage/domain/ports/storage.service.port';

const PREFIX = 'ZZ_TEST_N29_';
const EMAIL_DOMAIN = '@e2e-n29.test';
const ANIO = 2098;
const MEETINGS = '/api/evaluations/meetings';
const COMPLETO = 10;
const DISCREPANCIA_RIESGO = 16;
const APROBADO = 17;
const PERFIL_METODOLOGICO = 6;

type Asignacion = { key: string; estado: number; perfil?: number };

describe('TSK-009-N29 — datos para «Nueva convocatoria» (ceish_test_db)', () => {
  let app: INestApplication;
  let ds: DataSource;
  const u: Record<string, number> = {};
  let seq = 0;
  const emailMock = {
    sendCallNotification: jest.fn().mockResolvedValue(undefined),
    sendHtml: jest.fn().mockResolvedValue(undefined),
  };

  const post = (path: string, body: object, roles = 'SECRETARIA') =>
    request(app.getHttpServer())
      .post(`${MEETINGS}${path}`)
      .set('x-user-id', String(u.SEC))
      .set('x-roles', roles)
      .send(body);

  const preview = async (body: object): Promise<any[]> => {
    const res = await post('/recipients-preview', body);
    expect(res.status).toBe(200);
    expect(res.body.data.total).toBe(res.body.data.recipients.length);
    return res.body.data.recipients;
  };

  const pendiente = async (versionId: number): Promise<any> => {
    const res = await request(app.getHttpServer())
      .get(`${MEETINGS}/pending-protocols`)
      .set('x-user-id', String(u.SEC))
      .set('x-roles', 'SECRETARIA');
    expect(res.status).toBe(200);
    return (res.body.data as any[]).find((p) => p.versionId === versionId);
  };

  const contar = async (): Promise<number> => {
    const [r] = await ds.query(
      `SELECT count(*)::int AS n FROM evaluacion.convocatorias`,
    );
    return r.n;
  };

  async function cleanup(): Promise<void> {
    const protocolIds = `SELECT id FROM public.protocolos WHERE titulo LIKE '${PREFIX}%'`;
    const versionIds = `SELECT id FROM public.versiones_protocolo WHERE protocolo_id IN (${protocolIds})`;
    const asignacionIds = `SELECT id FROM evaluacion.asignaciones_evaluacion WHERE version_id IN (${versionIds})`;
    const userIds = `SELECT id FROM catalogos.usuarios WHERE email_institucional LIKE '%${EMAIL_DOMAIN}'`;
    for (const sql of [
      `DELETE FROM evaluacion.asignaciones_informe WHERE informe_entregado_id IN
         (SELECT id FROM seguimiento.informes_entregados WHERE protocolo_id IN (${protocolIds}))`,
      `DELETE FROM resolucion.cartas_firmadas WHERE protocolo_id IN (${protocolIds})`,
      `DELETE FROM evaluacion.convocatorias WHERE anio_lectivo = ${ANIO} OR id IN
         (SELECT convocatoria_id FROM evaluacion.convocatoria_protocolos WHERE protocolo_id IN (${protocolIds}))`,
      `DELETE FROM evaluacion.secuencias_convocatoria WHERE anio_lectivo = ${ANIO}`,
      `DELETE FROM evaluacion.propuestas_riesgo WHERE asignacion_id IN (${asignacionIds})`,
      `DELETE FROM evaluacion.asignaciones_evaluacion WHERE version_id IN (${versionIds})`,
      `DELETE FROM seguimiento.informes_entregados WHERE protocolo_id IN (${protocolIds})`,
      `DELETE FROM seguimiento.agenda_entregables WHERE protocolo_id IN (${protocolIds})`,
      `DELETE FROM recepcion.recepciones WHERE version_id IN (${versionIds})`,
      `UPDATE public.protocolos SET version_actual_id = NULL WHERE titulo LIKE '${PREFIX}%'`,
      `DELETE FROM public.versiones_protocolo WHERE protocolo_id IN (${protocolIds})`,
      `DELETE FROM public.protocolos WHERE titulo LIKE '${PREFIX}%'`,
      `DELETE FROM catalogos.usuarios_roles WHERE usuario_id IN (${userIds})`,
      `DELETE FROM catalogos.usuarios WHERE email_institucional LIKE '%${EMAIL_DOMAIN}'`,
    ]) {
      await ds.query(sql);
    }
  }

  async function insertUser(
    key: string,
    roles: string[],
    activo = true,
  ): Promise<void> {
    const [row] = await ds.query(
      `INSERT INTO catalogos.usuarios (cedula, nombres_completos, email_institucional, activo, email_verificado)
       VALUES ($1, $2, $3, $4, true) RETURNING id`,
      [
        `ZZ29${key}`,
        `${PREFIX}${key}`,
        `${key.toLowerCase()}${EMAIL_DOMAIN}`,
        activo,
      ],
    );
    u[key] = Number(row.id);
    await ds.query(
      `INSERT INTO catalogos.usuarios_roles (usuario_id, rol_id)
       SELECT $1, id FROM catalogos.roles WHERE codigo = ANY($2)`,
      [u[key], roles],
    );
  }

  /** Protocolo con versión 1 activa, recepción COMPLETO y plazo de evaluación vencido. */
  async function insertVersion(
    asignaciones: Asignacion[],
    estado = COMPLETO,
  ): Promise<{ protocolId: number; versionId: number; ids: number[] }> {
    seq += 1;
    const [p] = await ds.query(
      `INSERT INTO public.protocolos (titulo, investigador_principal_id, estado_id)
       VALUES ($1, $2, $3) RETURNING id`,
      [`${PREFIX}p${seq}`, u.INV, estado],
    );
    const [v] = await ds.query(
      `INSERT INTO public.versiones_protocolo (protocolo_id, numero_version, estado_id)
       VALUES ($1, 1, $2) RETURNING id`,
      [p.id, COMPLETO],
    );
    await ds.query(
      `UPDATE public.protocolos SET version_actual_id = $1 WHERE id = $2`,
      [v.id, p.id],
    );
    await ds.query(
      `INSERT INTO recepcion.recepciones (version_id, estado_id) VALUES ($1, $2)`,
      [v.id, COMPLETO],
    );
    const ids: number[] = [];
    for (const a of asignaciones) {
      const [row] = await ds.query(
        `INSERT INTO evaluacion.asignaciones_evaluacion
           (version_id, evaluador_id, estado_id, perfil_id, es_asignado_anexo_10, fecha_asignacion, fecha_limite_revision)
         VALUES ($1, $2, $3, $4, false, NOW() - INTERVAL '20 days', NOW() - INTERVAL '1 day') RETURNING id`,
        [v.id, u[a.key], a.estado, a.perfil ?? null],
      );
      ids.push(Number(row.id));
    }
    return { protocolId: Number(p.id), versionId: Number(v.id), ids };
  }

  /** Informe PRESENTADO de un protocolo con carta vigente cuyo evaluador es `key`. */
  async function insertInforme(key: string): Promise<number> {
    const { protocolId, versionId } = await insertVersion(
      [{ key, estado: 7 }],
      APROBADO,
    );
    const [c] = await ds.query(
      `INSERT INTO evaluacion.convocatorias
         (numero_convocatoria, anio_lectivo, fecha_reunion, fecha_entrega_evaluacion, estado)
       VALUES ($1, $2, NOW() - INTERVAL '10 days', NOW() - INTERVAL '5 days', 'CONCLUIDA') RETURNING id`,
      [`ZZ29-${seq}`, ANIO],
    );
    const [cp] = await ds.query(
      `INSERT INTO evaluacion.convocatoria_protocolos
         (convocatoria_id, protocolo_id, version_id, orden, fecha_plazo_normativo, item_tipo)
       VALUES ($1, $2, $3, 1, NOW(), 'PROTOCOLO') RETURNING id`,
      [c.id, protocolId, versionId],
    );
    await ds.query(
      `INSERT INTO resolucion.cartas_firmadas
         (convocatoria_protocolo_id, protocolo_id, version_id, numero_version, resultado,
          anexo_codigo, clave_archivo, vigente, subido_por)
       VALUES ($1, $2, $3, 1, 'APROBADO_DEFINITIVO', 'ANEXO_13', $4, true, $5)`,
      [
        cp.id,
        protocolId,
        versionId,
        `protocols/${protocolId}/resolutions/${cp.id}/v1/${randomUUID()}.pdf`,
        u.SEC,
      ],
    );
    const [h] = await ds.query(
      `INSERT INTO seguimiento.agenda_entregables
         (protocolo_id, tipo_hito, numero_secuencia, fecha_vencimiento, estado)
       VALUES ($1, 'INFORME_AVANCE', 1, CURRENT_DATE + 30, 'PRESENTADO') RETURNING id`,
      [protocolId],
    );
    const [ie] = await ds.query(
      `INSERT INTO seguimiento.informes_entregados
         (agenda_entregable_id, protocolo_id, subido_por, ruta_archivo)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [
        h.id,
        protocolId,
        u.INV,
        `protocols/${protocolId}/follow-up/${h.id}/informe.pdf`,
      ],
    );
    return Number(ie.id);
  }

  beforeAll(async () => {
    const fix: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate: (context: ExecutionContext) => {
          const req = context.switchToHttp().getRequest();
          const id = Number(req.headers['x-user-id']);
          req.user = {
            id,
            email: `user${id}${EMAIL_DOMAIN}`,
            roles: String(req.headers['x-roles'] ?? '').split(','),
            permissions: [],
            temporalRoles: [],
          };
          return id > 0;
        },
      })
      .overrideProvider(IEmailServicePort)
      .useValue(emailMock)
      .overrideProvider(AuditService)
      .useValue({ createLog: jest.fn().mockResolvedValue(undefined) })
      .overrideProvider(IStorageService)
      .useValue({})
      .overrideProvider('IMeetingPdfGeneratorPort')
      .useValue({
        generateAgendaPdf: jest
          .fn()
          .mockResolvedValue({ url: '/x.pdf', buffer: Buffer.alloc(1) }),
      })
      .compile();

    app = fix.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(new GlobalValidationPipe());
    await app.init();
    ds = app.get(DataSource);

    const [{ current_database: active }] = await ds.query(
      'SELECT current_database()',
    );
    if (!/(^|_)test(_db)?$/.test(String(active))) {
      throw new Error(`ABORT: DataSource conectado a '${active}'.`);
    }
    await cleanup();

    await insertUser('INV', ['INVESTIGADOR']);
    await insertUser('SEC', ['SECRETARIA']);
    await insertUser('SECEVA', ['SECRETARIA', 'EVALUADOR']);
    await insertUser('PRESEVA', ['PRESIDENTE', 'EVALUADOR']);
    await insertUser('EVA', ['EVALUADOR']);
    await insertUser('EVB', ['EVALUADOR']);
    await insertUser('REV', ['EVALUADOR']);
    await insertUser('INACTIVO', ['EVALUADOR'], false);
    await insertUser('SINROL', []);
  }, 120_000);

  afterAll(async () => {
    if (ds) {
      await cleanup();
      const [r] = await ds.query(
        `SELECT (SELECT count(*)::int FROM public.protocolos WHERE titulo LIKE $1) AS protocolos,
                (SELECT count(*)::int FROM catalogos.usuarios WHERE email_institucional LIKE $2) AS usuarios,
                (SELECT count(*)::int FROM evaluacion.convocatorias WHERE anio_lectivo = $3) AS convocatorias`,
        [`${PREFIX}%`, `%${EMAIL_DOMAIN}`, ANIO],
      );
      expect(r).toEqual({ protocolos: 0, usuarios: 0, convocatorias: 0 });
    }
    await app?.close();
  });

  beforeEach(() => {
    emailMock.sendCallNotification.mockClear();
    emailMock.sendHtml.mockClear();
  });

  describe('GET /pending-protocols (RF-09.6)', () => {
    it('P1: 6 y 7 entran, una vez por persona y sin correos; 5, 8, 26 y 27 no', async () => {
      const { versionId } = await insertVersion([
        { key: 'EVB', estado: 7 },
        { key: 'EVB', estado: 6, perfil: PERFIL_METODOLOGICO },
        { key: 'EVA', estado: 7 },
        { key: 'REV', estado: 5 },
        { key: 'SECEVA', estado: 8 },
        { key: 'PRESEVA', estado: 26 },
        { key: 'INACTIVO', estado: 27 },
      ]);
      const item = await pendiente(versionId);
      expect(item.evaluators).toEqual([
        { evaluatorId: u.EVA, fullName: `${PREFIX}EVA`, profile: null },
        {
          evaluatorId: u.EVB,
          fullName: `${PREFIX}EVB`,
          profile: 'METODOLOGICO',
        },
      ]);
      expect(item.riskDiscrepancy).toBe(false);
      expect(JSON.stringify(item)).not.toContain('@');
    });

    it('P2: sin asignaciones en 6 ni 7 → evaluators []', async () => {
      const { versionId } = await insertVersion([{ key: 'EVA', estado: 5 }]);
      expect((await pendiente(versionId)).evaluators).toEqual([]);
    });

    it('P3: estado 16 con las propuestas ya archivadas → riskDiscrepancy true', async () => {
      const { versionId, ids } = await insertVersion(
        [
          { key: 'EVA', estado: 6 },
          { key: 'EVB', estado: 6 },
        ],
        DISCREPANCIA_RIESGO,
      );
      await ds.query(
        `INSERT INTO evaluacion.propuestas_riesgo (asignacion_id, nivel_riesgo_id, ronda, es_vigente)
         SELECT x.asignacion_id, n.id, 1, false
           FROM unnest($1::int[]) WITH ORDINALITY AS x(asignacion_id, pos)
           JOIN (SELECT id, row_number() OVER (ORDER BY id) AS pos FROM catalogos.niveles_riesgo) n
             ON n.pos = x.pos`,
        [ids],
      );
      expect((await pendiente(versionId)).riskDiscrepancy).toBe(true);
    });
  });

  describe('POST /recipients-preview (RF-09.7)', () => {
    const deEsta = (lista: any[], key: string) =>
      lista.filter((r) => r.userId === u[key]);

    it('C1: selección vacía → 200; Secretaría sola no entra; roles y una entrada por persona', async () => {
      const lista = await preview({});
      expect(deEsta(lista, 'SEC')).toEqual([]);
      expect(deEsta(lista, 'SECEVA')).toEqual([
        {
          userId: u.SECEVA,
          fullName: `${PREFIX}SECEVA`,
          roles: ['EVALUADOR'],
        },
      ]);
      expect(deEsta(lista, 'PRESEVA')).toEqual([
        {
          userId: u.PRESEVA,
          fullName: `${PREFIX}PRESEVA`,
          roles: ['PRESIDENTE', 'EVALUADOR'],
        },
      ]);
      expect(deEsta(lista, 'EVA')).toHaveLength(1);
      expect(deEsta(lista, 'INACTIVO')).toEqual([]);
      expect(deEsta(lista, 'INV')).toEqual([]);
      expect(JSON.stringify(lista)).not.toContain('@');
    });

    it('C2: asignado en 6 inactivo o sin rol → entra; en 7 no', async () => {
      const { versionId } = await insertVersion([
        { key: 'INACTIVO', estado: 6 },
        { key: 'SINROL', estado: 7 },
      ]);
      const lista = await preview({ protocolVersionIds: [versionId] });
      expect(deEsta(lista, 'INACTIVO').map((r) => r.roles)).toEqual([
        ['EVALUADOR'],
      ]);
      expect(deEsta(lista, 'SINROL')).toEqual([]);
    });

    it.each([
      [{ protocolVersionIds: ['abc'] }],
      [{ followUpReportIds: [1.5] }],
      [{ renewalRequestIds: 'x' }],
      [{ otroCampo: 1 }],
    ])('C3: %j → 400', async (body) => {
      expect((await post('/recipients-preview', body)).status).toBe(400);
    });

    it.each([
      ['PRESIDENTE', 200],
      ['EVALUADOR', 403],
      ['INVESTIGADOR', 403],
    ])('C4: rol %s → %i', async (rol, status) => {
      expect((await post('/recipients-preview', {}, rol)).status).toBe(status);
    });

    it('C5: paridad con los correos del POST /meetings; la consulta no guarda ni envía; el revisor sale una vez', async () => {
      const { versionId } = await insertVersion([
        { key: 'EVA', estado: 6 },
        { key: 'EVB', estado: 7 },
        { key: 'INACTIVO', estado: 6 },
      ]);
      const informeId = await insertInforme('REV');
      const seleccion = {
        protocolVersionIds: [versionId],
        followUpReportIds: [informeId],
      };

      const antes = await contar();
      const lista = await preview(seleccion);
      expect(await contar()).toBe(antes);
      expect(emailMock.sendCallNotification).not.toHaveBeenCalled();
      expect(emailMock.sendHtml).not.toHaveBeenCalled();
      expect(deEsta(lista, 'REV').map((r) => r.roles)).toEqual([['EVALUADOR']]);

      const res = await post('', {
        ...seleccion,
        sessionType: 'ORDINARIA',
        meetingDate: `${ANIO}-03-12T14:00:00.000Z`,
      });
      expect(res.status).toBe(201);
      const [{ n: revisores }] = await ds.query(
        `SELECT count(*)::int AS n FROM evaluacion.asignaciones_informe
          WHERE informe_entregado_id = $1 AND evaluador_id = $2`,
        [informeId, u.REV],
      );
      expect(revisores).toBe(1);

      // Los envíos son posteriores al 201: espera a que dejen de llegar (máximo 5 s).
      const total = () =>
        emailMock.sendCallNotification.mock.calls.length +
        emailMock.sendHtml.mock.calls.length;
      let previo = -1;
      for (let i = 0; i < 20; i += 1) {
        if (
          emailMock.sendCallNotification.mock.calls.length > 0 &&
          emailMock.sendHtml.mock.calls.length > 0 &&
          total() === previo
        ) {
          break;
        }
        previo = total();
        await new Promise<void>((resolve) => setTimeout(resolve, 250));
      }

      const correos = [
        ...emailMock.sendCallNotification.mock.calls,
        ...emailMock.sendHtml.mock.calls,
      ].map((c) => String(c[0]));
      const notificados = await ds.query(
        `SELECT id FROM catalogos.usuarios WHERE email_institucional = ANY($1)`,
        [correos],
      );
      const ordenar = (ids: number[]) => [...ids].sort((a, b) => a - b);
      expect(ordenar(lista.map((r) => r.userId))).toEqual(
        ordenar(notificados.map((r: any) => Number(r.id))),
      );
      // El aviso de fecha de entrega sigue saliendo solo a los asignados en 6.
      expect(
        emailMock.sendHtml.mock.calls.map((c) => String(c[0])).sort(),
      ).toEqual([`eva${EMAIL_DOMAIN}`, `inactivo${EMAIL_DOMAIN}`]);
    }, 60_000);
  });
});
