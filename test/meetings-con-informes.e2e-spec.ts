/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-explicit-any */

/**
 * TSK-016-SG08b — E2E: incorporar informes de seguimiento a la convocatoria (ceish_test_db).
 *
 * App Nest completa (AppModule) contra ceish_test_db: repositorios, use cases, guards y login
 * reales. Solo se sustituyen efectos externos: correo, auditoría, almacenamiento y el generador
 * del PDF de la agenda (corre en segundo plano después del 201 y no forma parte de SG08b).
 *
 * Datos: prefijo ZZ_TEST_SG08B_, dominio @e2e-sg08b.test y año lectivo dedicado 2093 (las
 * convocatorias creadas por POST tienen número NNN-2093). Todo se borra en beforeAll y afterAll.
 * Solo ceish_test_db.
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

import { randomBytes } from 'crypto';
import * as bcrypt from 'bcrypt';
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { GlobalValidationPipe } from '../src/shared/pipes/validation.pipe';
import { ResponseInterceptor } from '../src/shared/interceptors/response.interceptor';
import { PermissionsGuard } from '../src/shared/guards/permissions.guard';
import { IEmailServicePort } from '../src/modules/notifications/domain/ports/email.service.port';
import { AuditService } from '../src/modules/audit/application/services/audit.service';
import { IStorageService } from '../src/shared/storage/domain/ports/storage.service.port';

const PREFIX = 'ZZ_TEST_SG08B_';
const EMAIL_DOMAIN = '@e2e-sg08b.test';
const ANIO = 2093;
const FECHA_REUNION = '2093-03-10T14:00:00.000Z';
const TIPO_IO = 5;
const ESTADO_APROBADO = 17;
const ASIGNACION_ASIGNADA = 6;
const MEETINGS = '/api/evaluations/meetings';

type Hito = 'INFORME_INICIO' | 'INFORME_AVANCE' | 'INFORME_FINAL';

describe('SG08b — POST /evaluations/meetings con informes de seguimiento (ceish_test_db)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let token: string;
  let investigadorId: number;
  let evaluadorId: number;
  let protocolos = 0;

  const api = () => request(app.getHttpServer());
  const crear = (body: object) =>
    api()
      .post(MEETINGS)
      .set('Authorization', `Bearer ${token}`)
      .send({ sessionType: 'ORDINARIA', meetingDate: FECHA_REUNION, ...body });
  const detalle = (id: string) =>
    api().get(`${MEETINGS}/${id}`).set('Authorization', `Bearer ${token}`);

  async function cleanup(): Promise<void> {
    const protocolIds = `SELECT id FROM public.protocolos WHERE titulo LIKE '${PREFIX}%'`;
    // Las filas de convocatoria_protocolos caen en cascada con la convocatoria.
    await ds.query(
      `DELETE FROM evaluacion.convocatorias
        WHERE anio_lectivo = $1
           OR id IN (SELECT convocatoria_id FROM evaluacion.convocatoria_protocolos
                      WHERE protocolo_id IN (${protocolIds}))`,
      [ANIO],
    );
    await ds.query(
      `DELETE FROM evaluacion.secuencias_convocatoria WHERE anio_lectivo = $1`,
      [ANIO],
    );
    await ds.query(
      `DELETE FROM evaluacion.asignaciones_evaluacion WHERE version_id IN
         (SELECT id FROM public.versiones_protocolo WHERE protocolo_id IN (${protocolIds}))`,
    );
    await ds.query(
      `DELETE FROM seguimiento.informes_entregados WHERE protocolo_id IN (${protocolIds})`,
    );
    await ds.query(
      `DELETE FROM seguimiento.agenda_entregables WHERE protocolo_id IN (${protocolIds})`,
    );
    await ds.query(
      `UPDATE public.protocolos SET version_actual_id = NULL WHERE titulo LIKE '${PREFIX}%'`,
    );
    await ds.query(
      `DELETE FROM public.versiones_protocolo WHERE protocolo_id IN (${protocolIds})`,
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

  async function insertUser(
    key: string,
    passwordHash: string,
    rol?: string,
  ): Promise<number> {
    const [row] = await ds.query(
      `INSERT INTO catalogos.usuarios
         (cedula, nombres_completos, email_institucional, password_hash, activo, email_verificado)
       VALUES ($1, $2, $3, $4, true, true) RETURNING id`,
      [`ZZ8B${key}`, `${PREFIX}${key}`, `${key}${EMAIL_DOMAIN}`, passwordHash],
    );
    if (rol) {
      await ds.query(
        `INSERT INTO catalogos.usuarios_roles (usuario_id, rol_id)
         SELECT $1, id FROM catalogos.roles WHERE codigo = $2`,
        [row.id, rol],
      );
    }
    return row.id as number;
  }

  async function crearProtocolo(): Promise<number> {
    protocolos += 1;
    const [p] = await ds.query(
      `INSERT INTO public.protocolos
         (titulo, investigador_principal_id, tipo_estudio_id, estado_id, version,
          nivel_riesgo_confirmado, fecha_aprobacion)
       VALUES ($1, $2, $3, $4, 1, true, CURRENT_DATE) RETURNING id`,
      [`${PREFIX}p${protocolos}`, investigadorId, TIPO_IO, ESTADO_APROBADO],
    );
    return p.id as number;
  }

  /** Hito de seguimiento con un informe entregado; devuelve el id del informe. */
  async function crearInforme(
    protocoloId: number,
    tipoHito: Hito,
    numeroSecuencia = 1,
    estadoHito = 'PRESENTADO',
    pronunciamiento: string | null = null,
  ): Promise<number> {
    const [h] = await ds.query(
      `INSERT INTO seguimiento.agenda_entregables
         (protocolo_id, tipo_hito, numero_secuencia, fecha_vencimiento, estado)
       VALUES ($1, $2, $3, CURRENT_DATE + 30, $4) RETURNING id`,
      [protocoloId, tipoHito, numeroSecuencia, estadoHito],
    );
    const [ie] = await ds.query(
      `INSERT INTO seguimiento.informes_entregados
         (agenda_entregable_id, protocolo_id, subido_por, ruta_archivo, pronunciamiento)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [
        h.id,
        protocoloId,
        investigadorId,
        `protocols/${protocoloId}/follow-up/${h.id}/informe.pdf`,
        pronunciamiento,
      ],
    );
    return ie.id as number;
  }

  /** Versión 1 con una asignación vigente cuyo plazo de evaluación ya venció (agendable). */
  async function crearVersionAgendable(protocoloId: number): Promise<number> {
    const [v] = await ds.query(
      `INSERT INTO public.versiones_protocolo (protocolo_id, numero_version, estado_id)
       VALUES ($1, 1, $2) RETURNING id`,
      [protocoloId, ESTADO_APROBADO],
    );
    await ds.query(
      `INSERT INTO evaluacion.asignaciones_evaluacion
         (version_id, evaluador_id, estado_id, es_asignado_anexo_10, fecha_asignacion,
          fecha_limite_revision)
       VALUES ($1, $2, $3, false, NOW() - INTERVAL '20 days', NOW() - INTERVAL '1 day')`,
      [v.id, evaluadorId, ASIGNACION_ASIGNADA],
    );
    return v.id as number;
  }

  async function filasDe(convocatoriaId: string): Promise<any[]> {
    return ds.query(
      `SELECT orden, item_tipo, protocolo_id, version_id, informe_entregado_id
         FROM evaluacion.convocatoria_protocolos
        WHERE convocatoria_id = $1 ORDER BY orden`,
      [convocatoriaId],
    );
  }

  beforeAll(async () => {
    const fix: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(IEmailServicePort)
      .useValue({
        sendPasswordReset: jest.fn().mockResolvedValue(undefined),
        sendWelcomeEmail: jest.fn().mockResolvedValue(undefined),
        sendEmailConfirmation: jest.fn().mockResolvedValue(undefined),
        sendAccountInvitation: jest.fn().mockResolvedValue(undefined),
        sendReceptionIncomplete: jest.fn().mockResolvedValue(undefined),
        sendReceptionComplete: jest.fn().mockResolvedValue(undefined),
        sendResolutionEmail: jest.fn().mockResolvedValue(undefined),
        notifyPresidentNewProtocol: jest.fn().mockResolvedValue(undefined),
        sendEvaluationAssignment: jest.fn().mockResolvedValue(undefined),
        sendEvaluationSubmitted: jest.fn().mockResolvedValue(undefined),
        sendCallNotification: jest.fn().mockResolvedValue(undefined),
        sendUnscheduledProtocolsAlert: jest.fn().mockResolvedValue(undefined),
        sendRiskLevelDesignated: jest.fn().mockResolvedValue(undefined),
        sendRiskDiscrepancyAlert: jest.fn().mockResolvedValue(undefined),
        sendHtml: jest.fn().mockResolvedValue(undefined),
      })
      .overrideProvider(AuditService)
      .useValue({ createLog: jest.fn().mockResolvedValue(undefined) })
      .overrideProvider(IStorageService)
      .useValue({
        uploadFile: jest.fn().mockResolvedValue('https://test.local/f.pdf'),
        getFileUrl: jest.fn().mockResolvedValue('https://test.local/f.pdf'),
        getDownloadUrl: jest.fn().mockResolvedValue('https://test.local/f.pdf'),
        deleteFile: jest.fn().mockResolvedValue(undefined),
      })
      .overrideProvider('IMeetingPdfGeneratorPort')
      .useValue({
        generateAgendaPdf: jest.fn().mockResolvedValue({
          url: 'https://test.local/agenda.pdf',
          buffer: Buffer.alloc(1),
        }),
      })
      .compile();

    app = fix.createNestApplication();
    app.setGlobalPrefix('api');
    // Igual que main.ts: envoltura { data, statusCode, message } y validación global.
    app.useGlobalInterceptors(new ResponseInterceptor());
    app.useGlobalPipes(new GlobalValidationPipe());
    await app.init();
    ds = app.get(DataSource);

    const [{ current_database: active }] = await ds.query(
      'SELECT current_database()',
    );
    if (!String(active).includes('test')) {
      throw new Error(`ABORT: DataSource conectado a '${active}'.`);
    }

    await cleanup();
    (PermissionsGuard as any).cache.clear();

    // Contraseña generada aquí; nunca se imprime ni se escribe en el código.
    const generada = `${randomBytes(12).toString('base64url')}Aa1!`;
    const hash = await bcrypt.hash(generada, 10);
    await insertUser('SEC', hash, 'SECRETARIA');
    evaluadorId = await insertUser('EVA', 'sin-login', 'EVALUADOR');
    investigadorId = await insertUser('INV', 'sin-login');

    const res = await api()
      .post('/api/auth/login')
      .send({ email: `SEC${EMAIL_DOMAIN}`, password: generada });
    if (
      res.status !== 201 ||
      typeof res.body?.data?.access_token !== 'string'
    ) {
      throw new Error(`Login de la secretaria falló con status ${res.status}`);
    }
    token = res.body.data.access_token;
  }, 120_000);

  afterAll(async () => {
    if (ds) {
      await cleanup();
      const [r] = await ds.query(
        `SELECT
           (SELECT count(*)::int FROM public.protocolos WHERE titulo LIKE $1) AS protocolos,
           (SELECT count(*)::int FROM catalogos.usuarios WHERE email_institucional LIKE $2) AS usuarios,
           (SELECT count(*)::int FROM evaluacion.convocatorias WHERE anio_lectivo = $3) AS convocatorias,
           (SELECT count(*)::int FROM evaluacion.secuencias_convocatoria WHERE anio_lectivo = $3) AS secuencias`,
        [`${PREFIX}%`, `%${EMAIL_DOMAIN}`, ANIO],
      );
      expect(r).toEqual({
        protocolos: 0,
        usuarios: 0,
        convocatorias: 0,
        secuencias: 0,
      });
    }
    await app?.close();
  });

  it('E1: solo un informe elegible → 201 y fila INFORME_SEGUIMIENTO en la base', async () => {
    const protocoloId = await crearProtocolo();
    const informeId = await crearInforme(protocoloId, 'INFORME_AVANCE');

    const res = await crear({ followUpReportIds: [informeId] });

    expect(res.status).toBe(201);
    expect(res.body.data.data.meetingNumber).toMatch(
      new RegExp(`^\\d{3}-${ANIO}$`),
    );
    expect(await filasDe(res.body.data.data.id)).toEqual([
      {
        orden: 1,
        item_tipo: 'INFORME_SEGUIMIENTO',
        protocolo_id: protocoloId,
        version_id: null,
        informe_entregado_id: informeId,
      },
    ]);
  });

  it('E2: un protocolo y un informe → 201; el protocolo va primero y el informe después', async () => {
    const protocoloEval = await crearProtocolo();
    const versionId = await crearVersionAgendable(protocoloEval);
    const protocoloSeg = await crearProtocolo();
    const informeId = await crearInforme(protocoloSeg, 'INFORME_INICIO');

    const res = await crear({
      protocolVersionIds: [versionId],
      followUpReportIds: [informeId],
    });

    expect(res.status).toBe(201);
    expect(await filasDe(res.body.data.data.id)).toEqual([
      {
        orden: 1,
        item_tipo: 'PROTOCOLO',
        protocolo_id: protocoloEval,
        version_id: versionId,
        informe_entregado_id: null,
      },
      {
        orden: 2,
        item_tipo: 'INFORME_SEGUIMIENTO',
        protocolo_id: protocoloSeg,
        version_id: null,
        informe_entregado_id: informeId,
      },
    ]);
  });

  it('E8: GET /meetings/:id con protocolo e informe → el ítem PROTOCOLO trae en null los campos de seguimiento', async () => {
    const protocoloEval = await crearProtocolo();
    const versionId = await crearVersionAgendable(protocoloEval);
    const protocoloSeg = await crearProtocolo();
    const informeId = await crearInforme(protocoloSeg, 'INFORME_AVANCE');
    const post = await crear({
      protocolVersionIds: [versionId],
      followUpReportIds: [informeId],
    });
    expect(post.status).toBe(201);

    const get = await detalle(post.body.data.data.id);
    expect(get.status).toBe(200);
    expect(get.body.data.data.protocols[0]).toMatchObject({
      order: 1,
      protocolId: protocoloEval,
      versionId,
      itemTipo: 'PROTOCOLO',
      informeEntregadoId: null,
      tipoHito: null,
      numeroSecuencia: null,
      tipoPuntoAgenda: null,
    });
    expect(get.body.data.data.protocols[1]).toMatchObject({
      order: 2,
      itemTipo: 'INFORME_SEGUIMIENTO',
      informeEntregadoId: informeId,
      tipoHito: 'INFORME_AVANCE',
      tipoPuntoAgenda: 'INFORME_AVANCE',
    });
  });

  it('E3: sin protocolos ni informes → 400 ORDEN_DEL_DIA_VACIO', async () => {
    const res = await crear({ protocolVersionIds: [], followUpReportIds: [] });
    expect(res.status).toBe(400);
    expect(res.body.message).toContain('ORDEN_DEL_DIA_VACIO');
  });

  it('E4: el mismo informe dos veces → 400 REPORTES_DUPLICADOS', async () => {
    const protocoloId = await crearProtocolo();
    const informeId = await crearInforme(protocoloId, 'INFORME_AVANCE');
    const res = await crear({ followUpReportIds: [informeId, informeId] });
    expect(res.status).toBe(400);
    expect(res.body.message).toContain('REPORTES_DUPLICADOS');
  });

  it('E5: informe inexistente → 404 INFORME_NO_ENCONTRADO', async () => {
    const [{ max }] = await ds.query(
      `SELECT COALESCE(MAX(id), 0)::int + 100000 AS max FROM seguimiento.informes_entregados`,
    );
    const res = await crear({ followUpReportIds: [max] });
    expect(res.status).toBe(404);
    expect(res.body.message).toContain('INFORME_NO_ENCONTRADO');
  });

  it('E6: informe con pronunciamiento (hito OBSERVADO) → 409 INFORME_NO_PRESENTADO', async () => {
    const protocoloId = await crearProtocolo();
    const informeId = await crearInforme(
      protocoloId,
      'INFORME_AVANCE',
      1,
      'OBSERVADO',
      'OBSERVADO',
    );
    const res = await crear({ followUpReportIds: [informeId] });
    expect(res.status).toBe(409);
    expect(res.body.message).toContain('INFORME_NO_PRESENTADO');
  });

  it('E7: GET /meetings/:id con hitos INICIO, AVANCE y FINAL → tipoHito, numeroSecuencia y tipoPuntoAgenda por ítem', async () => {
    const protocoloId = await crearProtocolo();
    const inicio = await crearInforme(protocoloId, 'INFORME_INICIO', 1);
    const avance = await crearInforme(protocoloId, 'INFORME_AVANCE', 2);
    const final = await crearInforme(protocoloId, 'INFORME_FINAL', 1);

    const post = await crear({ followUpReportIds: [inicio, avance, final] });
    expect(post.status).toBe(201);

    const get = await detalle(post.body.data.data.id);
    expect(get.status).toBe(200);
    const items = get.body.data.data.protocols.map((p: any) => ({
      order: p.order,
      protocolId: p.protocolId,
      itemTipo: p.itemTipo,
      informeEntregadoId: p.informeEntregadoId,
      tipoHito: p.tipoHito,
      numeroSecuencia: p.numeroSecuencia,
      tipoPuntoAgenda: p.tipoPuntoAgenda,
    }));
    expect(items).toEqual([
      {
        order: 1,
        protocolId: protocoloId,
        itemTipo: 'INFORME_SEGUIMIENTO',
        informeEntregadoId: inicio,
        tipoHito: 'INFORME_INICIO',
        numeroSecuencia: 1,
        tipoPuntoAgenda: 'INFORME_INICIO',
      },
      {
        order: 2,
        protocolId: protocoloId,
        itemTipo: 'INFORME_SEGUIMIENTO',
        informeEntregadoId: avance,
        tipoHito: 'INFORME_AVANCE',
        numeroSecuencia: 2,
        tipoPuntoAgenda: 'INFORME_AVANCE',
      },
      {
        order: 3,
        protocolId: protocoloId,
        itemTipo: 'INFORME_SEGUIMIENTO',
        informeEntregadoId: final,
        tipoHito: 'INFORME_FINAL',
        numeroSecuencia: 1,
        tipoPuntoAgenda: 'INFORME_FIN',
      },
    ]);
  });

  it('E9: GET /meetings/pending-follow-up-reports lista el informe libre y no el ya agendado', async () => {
    const protocoloId = await crearProtocolo();
    const libre = await crearInforme(protocoloId, 'INFORME_INICIO');
    const agendado = await crearInforme(protocoloId, 'INFORME_AVANCE');
    expect((await crear({ followUpReportIds: [agendado] })).status).toBe(201);

    const res = await api()
      .get(`${MEETINGS}/pending-follow-up-reports`)
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    const ids = res.body.data.data.map((r: any) => r.informeEntregadoId);
    expect(ids).toContain(libre);
    expect(ids).not.toContain(agendado);
    expect(
      res.body.data.data.find((r: any) => r.informeEntregadoId === libre),
    ).toMatchObject({
      title: `${PREFIX}p${protocolos}`,
      tipoHito: 'INFORME_INICIO',
      numeroSecuencia: 1,
    });
  });

  it('E10: informe ya agendado en otra convocatoria activa → 409 INFORME_YA_AGENDADO', async () => {
    const protocoloId = await crearProtocolo();
    const informeId = await crearInforme(protocoloId, 'INFORME_AVANCE');
    expect((await crear({ followUpReportIds: [informeId] })).status).toBe(201);

    const res = await crear({ followUpReportIds: [informeId] });
    expect(res.status).toBe(409);
    expect(res.body.message).toContain('INFORME_YA_AGENDADO');
  });

  it('E11: dos POST simultáneos con el mismo informe → uno 201 y otro 409 INFORME_YA_AGENDADO', async () => {
    const protocoloId = await crearProtocolo();
    const informeId = await crearInforme(protocoloId, 'INFORME_FINAL');

    // Se retiene la fila de secuencias del año para que las dos peticiones pasen la
    // validación previa (fuera de la transacción) y esperen dentro de su transacción;
    // así las dos llegan a la revalidación con el informe aún libre, sin depender del azar.
    await ds.query(
      `INSERT INTO evaluacion.secuencias_convocatoria (anio_lectivo, ultimo_secuencial)
       VALUES ($1, 0) ON CONFLICT (anio_lectivo) DO NOTHING`,
      [ANIO],
    );
    const bloqueo = ds.createQueryRunner();
    await bloqueo.connect();
    await bloqueo.startTransaction();
    let respuestas: request.Response[];
    try {
      await bloqueo.query(
        `SELECT 1 FROM evaluacion.secuencias_convocatoria WHERE anio_lectivo = $1 FOR UPDATE`,
        [ANIO],
      );
      const peticiones = [
        crear({ followUpReportIds: [informeId] }).then((r) => r),
        crear({ followUpReportIds: [informeId] }).then((r) => r),
      ];

      // Espera a que las dos transacciones estén bloqueadas en la secuencia (máx. 10 s).
      let esperando = 0;
      for (let i = 0; i < 100 && esperando < 2; i++) {
        await new Promise((resolve) => setTimeout(resolve, 100));
        const [{ n }] = await ds.query(
          `SELECT count(*)::int AS n FROM pg_stat_activity
            WHERE datname = current_database()
              AND wait_event_type = 'Lock'
              AND query ILIKE '%secuencias_convocatoria%'`,
        );
        esperando = n;
      }
      expect(esperando).toBe(2);
      await bloqueo.commitTransaction();
      respuestas = await Promise.all(peticiones);
    } finally {
      if (bloqueo.isTransactionActive) await bloqueo.rollbackTransaction();
      await bloqueo.release();
    }

    const estados = respuestas.map((r) => r.status).sort();
    expect(estados).toEqual([201, 409]);
    const rechazo = respuestas.find((r) => r.status === 409)!;
    expect(rechazo.body.message).toContain('INFORME_YA_AGENDADO');

    const [{ filas }] = await ds.query(
      `SELECT count(*)::int AS filas FROM evaluacion.convocatoria_protocolos
        WHERE informe_entregado_id = $1`,
      [informeId],
    );
    expect(filas).toBe(1);
  });
});
