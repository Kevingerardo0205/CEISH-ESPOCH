/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-explicit-any */

/**
 * TSK-016-SG08b — E2E: incorporar informes de seguimiento a la convocatoria (ceish_test_db).
 * TSK-016-SG08c — E2E: revisores del informe (asignaciones_informe), aviso, bandeja y acceso al PDF.
 * TSK-016-SG08e — E2E: conteos de listado, detalle y próxima reunión; revisionesResumen por lector.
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

import { randomBytes, randomUUID } from 'crypto';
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
/** SG08e: antes que FECHA_REUNION, para que GET /meetings/next devuelva esta convocatoria. */
const FECHA_NEXT = '2093-01-05T14:00:00.000Z';
const TIPO_IO = 5;
const ESTADO_APROBADO = 17;
const ASIGNACION_SUGERIDA = 5;
const ASIGNACION_ASIGNADA = 6;
const ASIGNACION_COMPLETADA = 7;
const PERFIL_METODOLOGICO = 6;
const RESTRICCION_ROLLBACK = 'zz_test_sg08c_rollback';
const MEETINGS = '/api/evaluations/meetings';

type Hito = 'INFORME_INICIO' | 'INFORME_AVANCE' | 'INFORME_FINAL';

describe('SG08b — POST /evaluations/meetings con informes de seguimiento (ceish_test_db)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let token: string;
  let investigadorId: number;
  let evaluadorId: number;
  let protocolos = 0;
  let hash: string;
  let password: string;
  let secretariaId: number;
  let investigadorToken: string;
  let cartas = 0;
  const emailMock = {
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
  };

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
    // SG08c: la restricción del rollback (R8) no debe sobrevivir a la suite.
    await ds.query(
      `ALTER TABLE evaluacion.asignaciones_informe DROP CONSTRAINT IF EXISTS ${RESTRICCION_ROLLBACK}`,
    );
    // SG08c: revisores (FK RESTRICT a convocatorias e informes) y cartas (RESTRICT a cp).
    await ds.query(
      `DELETE FROM evaluacion.asignaciones_informe
        WHERE convocatoria_id IN (SELECT id FROM evaluacion.convocatorias WHERE anio_lectivo = $1)
           OR informe_entregado_id IN
              (SELECT id FROM seguimiento.informes_entregados WHERE protocolo_id IN (${protocolIds}))`,
      [ANIO],
    );
    await ds.query(
      `DELETE FROM resolucion.cartas_firmadas WHERE protocolo_id IN (${protocolIds})`,
    );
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
      `DELETE FROM catalogos.evaluadores_perfil WHERE usuario_id IN
         (SELECT id FROM catalogos.usuarios WHERE email_institucional LIKE $1)`,
      [`%${EMAIL_DOMAIN}`],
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
      .useValue(emailMock)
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
    password = `${randomBytes(12).toString('base64url')}Aa1!`;
    hash = await bcrypt.hash(password, 10);
    secretariaId = await insertUser('SEC', hash, 'SECRETARIA');
    evaluadorId = await insertUser('EVA', 'sin-login', 'EVALUADOR');
    // SG08c: el investigador inicia sesión para leer su informe (R6).
    investigadorId = await insertUser('INV', hash, 'INVESTIGADOR');

    token = await login('SEC');
    investigadorToken = await login('INV');
  }, 120_000);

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
      // TSK-016-SG09c (decisión 85): PROTOCOLO → tres campos null
      pronunciamiento: null,
      fechaPronunciamiento: null,
      observacionesPleno: null,
    });
    expect(get.body.data.data.protocols[1]).toMatchObject({
      order: 2,
      itemTipo: 'INFORME_SEGUIMIENTO',
      informeEntregadoId: informeId,
      tipoHito: 'INFORME_AVANCE',
      tipoPuntoAgenda: 'INFORME_AVANCE',
      // TSK-016-SG09c (decisión 85): sin pronunciamiento → null
      pronunciamiento: null,
      fechaPronunciamiento: null,
      observacionesPleno: null,
    });
    // TSK-016-SG09b (decisión 84): id real de cada fila, protocolo e informe.
    const filas = await ds.query(
      `SELECT id, item_tipo FROM evaluacion.convocatoria_protocolos
        WHERE convocatoria_id = $1 ORDER BY orden`,
      [post.body.data.data.id],
    );
    expect(
      get.body.data.data.protocols.map((p: any) => ({
        id: p.convocatoriaProtocoloId,
        item_tipo: p.itemTipo,
      })),
    ).toEqual(filas);
    expect(filas).toHaveLength(2);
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

  // ───────────────────────── TSK-016-SG08c: revisores del informe ─────────────────────────

  interface Fuente {
    id: number;
    estado: number;
    perfil?: number | null;
  }

  /** Evaluador con login, rol EVALUADOR y, si se indica, un perfil activo. */
  async function crearEvaluador(key: string, perfil?: number): Promise<number> {
    const id = await insertUser(key, hash, 'EVALUADOR');
    if (perfil) {
      await ds.query(
        `INSERT INTO catalogos.evaluadores_perfil (usuario_id, perfil_id, activo)
         VALUES ($1, $2, true)`,
        [id, perfil],
      );
    }
    return id;
  }

  /**
   * Protocolo aprobado: versión 1 con las asignaciones dadas (en orden de id) y carta vigente
   * APROBADO_DEFINITIVO sobre una convocatoria del año 2093 creada por SQL.
   */
  async function aprobarConCarta(
    protocoloId: number,
    fuentes: Fuente[],
  ): Promise<number> {
    const [v] = await ds.query(
      `INSERT INTO public.versiones_protocolo (protocolo_id, numero_version, estado_id)
       VALUES ($1, 1, $2) RETURNING id`,
      [protocoloId, ESTADO_APROBADO],
    );
    for (const f of fuentes) {
      await ds.query(
        `INSERT INTO evaluacion.asignaciones_evaluacion
           (version_id, evaluador_id, perfil_id, estado_id, es_asignado_anexo_10)
         VALUES ($1, $2, $3, $4, false)`,
        [v.id, f.id, f.perfil ?? null, f.estado],
      );
    }
    cartas += 1;
    const [c] = await ds.query(
      `INSERT INTO evaluacion.convocatorias
         (numero_convocatoria, anio_lectivo, fecha_reunion, fecha_entrega_evaluacion, estado)
       VALUES ($1, $2, NOW() - INTERVAL '10 days', NOW() - INTERVAL '5 days', 'CONCLUIDA')
       RETURNING id`,
      [`ZZ8C-${cartas}`, ANIO],
    );
    const [cp] = await ds.query(
      `INSERT INTO evaluacion.convocatoria_protocolos
         (convocatoria_id, protocolo_id, version_id, orden, fecha_plazo_normativo, item_tipo)
       VALUES ($1, $2, $3, 1, NOW(), 'PROTOCOLO') RETURNING id`,
      [c.id, protocoloId, v.id],
    );
    await ds.query(
      `INSERT INTO resolucion.cartas_firmadas
         (convocatoria_protocolo_id, protocolo_id, version_id, numero_version, resultado,
          anexo_codigo, clave_archivo, vigente, subido_por)
       VALUES ($1, $2, $3, 1, 'APROBADO_DEFINITIVO', 'ANEXO_13', $4, true, $5)`,
      [
        cp.id,
        protocoloId,
        v.id,
        `protocols/${protocoloId}/resolutions/${cp.id}/v1/${randomUUID()}.pdf`,
        secretariaId,
      ],
    );
    return v.id as number;
  }

  async function revisoresDe(informeId: number): Promise<any[]> {
    return ds.query(
      `SELECT ai.evaluador_id, ai.estado_id, ai.perfil_id,
              ai.convocatoria_id::text AS convocatoria_id,
              ai.fecha_limite_ts = c.fecha_entrega_evaluacion AS plazo_ts_ok,
              ai.fecha_limite =
                (c.fecha_entrega_evaluacion AT TIME ZONE 'America/Guayaquil')::date AS plazo_ok
         FROM evaluacion.asignaciones_informe ai
         JOIN evaluacion.convocatorias c ON c.id = ai.convocatoria_id
        WHERE ai.informe_entregado_id = $1
        ORDER BY ai.evaluador_id`,
      [informeId],
    );
  }

  const urlDescarga = (clave: string) =>
    `/api/storage/download-url?key=${encodeURIComponent(clave)}`;

  describe('SG08c — revisores del informe de seguimiento', () => {
    beforeEach(() => {
      emailMock.sendHtml.mockClear();
    });

    it('R1/R9: revisores de la carta vigente (6 y 7, sin el 5), uno por evaluador, con el plazo de la convocatoria', async () => {
      const a = await crearEvaluador('R1A', PERFIL_METODOLOGICO);
      const b = await crearEvaluador('R1B');
      const sugerido = await crearEvaluador('R1C');
      const protocoloId = await crearProtocolo();
      await aprobarConCarta(protocoloId, [
        { id: a, estado: ASIGNACION_COMPLETADA, perfil: null },
        { id: a, estado: ASIGNACION_ASIGNADA, perfil: PERFIL_METODOLOGICO },
        { id: b, estado: ASIGNACION_COMPLETADA },
        { id: sugerido, estado: ASIGNACION_SUGERIDA },
      ]);
      const informeId = await crearInforme(protocoloId, 'INFORME_AVANCE');

      const res = await crear({ followUpReportIds: [informeId] });

      expect(res.status).toBe(201);
      expect(res.body.data.data.omittedInformeReviewers).toEqual([]);
      const convocatoriaId = res.body.data.data.id;
      expect(await revisoresDe(informeId)).toEqual([
        {
          evaluador_id: a,
          estado_id: ASIGNACION_ASIGNADA,
          perfil_id: PERFIL_METODOLOGICO,
          convocatoria_id: convocatoriaId,
          plazo_ts_ok: true,
          plazo_ok: true,
        },
        {
          evaluador_id: b,
          estado_id: ASIGNACION_ASIGNADA,
          perfil_id: null,
          convocatoria_id: convocatoriaId,
          plazo_ts_ok: true,
          plazo_ok: true,
        },
      ]);
      expect(emailMock.sendHtml).not.toHaveBeenCalled();
    });

    it('R2: evaluador inactivo omitido, en omittedInformeReviewers y en el aviso a la Secretaría', async () => {
      const activo = await crearEvaluador('R2A');
      const inactivo = await crearEvaluador('R2I');
      await ds.query(
        `UPDATE catalogos.usuarios SET activo = false WHERE id = $1`,
        [inactivo],
      );
      const protocoloId = await crearProtocolo();
      await aprobarConCarta(protocoloId, [
        { id: activo, estado: ASIGNACION_ASIGNADA },
        { id: inactivo, estado: ASIGNACION_COMPLETADA },
      ]);
      const informeId = await crearInforme(protocoloId, 'INFORME_INICIO');

      const res = await crear({ followUpReportIds: [informeId] });

      expect(res.status).toBe(201);
      expect(res.body.data.data.omittedInformeReviewers).toEqual([
        {
          informeEntregadoId: informeId,
          evaluatorId: inactivo,
          reason: 'USUARIO_INACTIVO',
        },
      ]);
      expect((await revisoresDe(informeId)).map((r) => r.evaluador_id)).toEqual(
        [activo],
      );
      expect(emailMock.sendHtml).toHaveBeenCalledWith(
        `SEC${EMAIL_DOMAIN}`,
        expect.stringContaining(res.body.data.data.meetingNumber),
        expect.stringContaining(`(usuario ${inactivo}): usuario inactivo`),
      );
    });

    it('R3: 0 revisores activos → 201, advertencia INFORME_SIN_REVISORES y aviso a la Secretaría', async () => {
      const inactivo = await crearEvaluador('R3I');
      await ds.query(
        `UPDATE catalogos.usuarios SET activo = false WHERE id = $1`,
        [inactivo],
      );
      const protocoloId = await crearProtocolo();
      await aprobarConCarta(protocoloId, [
        { id: inactivo, estado: ASIGNACION_ASIGNADA },
      ]);
      const informeId = await crearInforme(protocoloId, 'INFORME_FINAL');

      const res = await crear({ followUpReportIds: [informeId] });

      expect(res.status).toBe(201);
      expect(await revisoresDe(informeId)).toEqual([]);
      expect(res.body.data.advertencias).toEqual(
        expect.arrayContaining([
          expect.stringContaining(`INFORME_SIN_REVISORES`),
        ]),
      );
      expect(emailMock.sendHtml).toHaveBeenCalledWith(
        `SEC${EMAIL_DOMAIN}`,
        expect.any(String),
        expect.stringContaining(
          `Informes que quedaron sin revisores: informe ${informeId}`,
        ),
      );
    });

    describe('R4-R7: acceso al PDF y bandeja', () => {
      let revisor: number;
      let revisorToken: string;
      let otroToken: string;
      let informeId: number;
      let claveActual: string;
      let claveObservada: string;
      let numeroConvocatoria: string;
      let convocatoriaId: string;
      let misAsignacionesAntes: any;

      beforeAll(async () => {
        revisor = await crearEvaluador('R4R');
        const otro = await crearEvaluador('R4O');
        revisorToken = await login('R4R');
        otroToken = await login('R4O');
        const protocoloId = await crearProtocolo();
        await aprobarConCarta(protocoloId, [
          { id: revisor, estado: ASIGNACION_ASIGNADA },
        ]);
        // Otra versión cualquiera para el evaluador ajeno: no le da acceso al informe.
        const ajeno = await crearProtocolo();
        await aprobarConCarta(ajeno, [
          { id: otro, estado: ASIGNACION_ASIGNADA },
        ]);

        // Hito con historial: una entrega OBSERVADO y la actual en revisión.
        const [h] = await ds.query(
          `INSERT INTO seguimiento.agenda_entregables
             (protocolo_id, tipo_hito, numero_secuencia, fecha_vencimiento, estado)
           VALUES ($1, 'INFORME_AVANCE', 3, CURRENT_DATE + 30, 'PRESENTADO') RETURNING id`,
          [protocoloId],
        );
        claveObservada = `protocols/${protocoloId}/follow-up/${h.id}/${randomUUID()}.pdf`;
        claveActual = `protocols/${protocoloId}/follow-up/${h.id}/${randomUUID()}.pdf`;
        await ds.query(
          `INSERT INTO seguimiento.informes_entregados
             (agenda_entregable_id, protocolo_id, subido_por, ruta_archivo, pronunciamiento,
              fecha_entrega)
           VALUES ($1, $2, $3, $4, 'OBSERVADO', NOW() - INTERVAL '40 days')`,
          [h.id, protocoloId, investigadorId, claveObservada],
        );
        const [ie] = await ds.query(
          `INSERT INTO seguimiento.informes_entregados
             (agenda_entregable_id, protocolo_id, subido_por, ruta_archivo)
           VALUES ($1, $2, $3, $4) RETURNING id`,
          [h.id, protocoloId, investigadorId, claveActual],
        );
        informeId = ie.id;

        misAsignacionesAntes = (
          await api()
            .get('/api/evaluations/my-assignments')
            .set('Authorization', `Bearer ${revisorToken}`)
        ).body;

        const res = await crear({ followUpReportIds: [informeId] });
        expect(res.status).toBe(201);
        numeroConvocatoria = res.body.data.data.meetingNumber;
        convocatoriaId = res.body.data.data.id;
      });

      it('R4: el revisor lee el PDF del informe y el de la entrega OBSERVADO', async () => {
        for (const clave of [claveActual, claveObservada]) {
          const res = await api()
            .get(urlDescarga(clave))
            .set('Authorization', `Bearer ${revisorToken}`);
          expect(res.status).toBe(200);
        }
      });

      it('R5: otro evaluador sin asignación → 404 «Archivo no encontrado.»', async () => {
        const res = await api()
          .get(urlDescarga(claveActual))
          .set('Authorization', `Bearer ${otroToken}`);
        expect(res.status).toBe(404);
        expect(res.body.message).toBe('Archivo no encontrado.');
      });

      it('R6: el investigador principal y la Secretaría siguen leyendo', async () => {
        for (const t of [investigadorToken, token]) {
          const res = await api()
            .get(urlDescarga(claveObservada))
            .set('Authorization', `Bearer ${t}`);
          expect(res.status).toBe(200);
        }
      });

      it('R7: la bandeja nueva devuelve el informe; my-assignments no cambia', async () => {
        const res = await api()
          .get('/api/evaluations/my-follow-up-assignments')
          .set('Authorization', `Bearer ${revisorToken}`);
        expect(res.status).toBe(200);
        const [fila] = await ds.query(
          `SELECT to_char((fecha_entrega_evaluacion AT TIME ZONE 'America/Guayaquil')::date,
                          'YYYY-MM-DD') AS f
             FROM evaluacion.convocatorias WHERE id = $1`,
          [convocatoriaId],
        );
        const items = res.body.data;
        expect(items).toHaveLength(1);
        expect(items[0]).toEqual({
          id: expect.any(Number),
          informeEntregadoId: informeId,
          convocatoriaId,
          numeroConvocatoria,
          codigoCeish: null,
          titulo: expect.stringContaining(PREFIX),
          tipoHito: 'INFORME_AVANCE',
          numeroSecuencia: 3,
          fechaLimite: fila.f,
          // TSK-016-SG08d (v1.7.38): campos aditivos de la revisión; null mientras no se entrega.
          entregado: false,
          recomendacion: null,
          fechaEntregaRevision: null,
          rutaInformePdf: null,
          // TSK-016-SG08f (v1.7.40): clave del PDF del investigador del informe asignado (no la observada).
          rutaInformeInvestigador: claveActual,
          daysRemaining: expect.any(Number),
          isUrgent: false,
          isExpired: false,
        });

        const despues = await api()
          .get('/api/evaluations/my-assignments')
          .set('Authorization', `Bearer ${revisorToken}`);
        expect(despues.status).toBe(200);
        expect(despues.body).toEqual(misAsignacionesAntes);
      });
    });

    it('R8: si falla la asignación de revisores, no queda convocatoria ni fila del informe', async () => {
      const revisor = await crearEvaluador('R8R');
      const protocoloId = await crearProtocolo();
      await aprobarConCarta(protocoloId, [
        { id: revisor, estado: ASIGNACION_ASIGNADA },
      ]);
      const informeId = await crearInforme(protocoloId, 'INFORME_AVANCE');
      const [{ n: antes }] = await ds.query(
        `SELECT count(*)::int AS n FROM evaluacion.convocatorias WHERE anio_lectivo = $1`,
        [ANIO],
      );

      await ds.query(
        `ALTER TABLE evaluacion.asignaciones_informe
           ADD CONSTRAINT ${RESTRICCION_ROLLBACK} CHECK (evaluador_id <> ${Number(revisor)}) NOT VALID`,
      );
      let res: request.Response;
      try {
        res = await crear({ followUpReportIds: [informeId] });
      } finally {
        await ds.query(
          `ALTER TABLE evaluacion.asignaciones_informe DROP CONSTRAINT IF EXISTS ${RESTRICCION_ROLLBACK}`,
        );
      }

      expect(res.status).toBe(500);
      const [{ n: despues }] = await ds.query(
        `SELECT count(*)::int AS n FROM evaluacion.convocatorias WHERE anio_lectivo = $1`,
        [ANIO],
      );
      expect(despues).toBe(antes);
      const [{ filas }] = await ds.query(
        `SELECT count(*)::int AS filas FROM evaluacion.convocatoria_protocolos
          WHERE informe_entregado_id = $1`,
        [informeId],
      );
      expect(filas).toBe(0);
      expect(await revisoresDe(informeId)).toEqual([]);
    });
  });

  // ──────────── TSK-016-SG08e: conteos, próxima reunión y resumen de revisiones ────────────

  describe('SG08e — conteos y revisionesResumen (decisiones 63 a 65)', () => {
    it('C1: GET /meetings/next con protocolos e informes → protocolosATratar 2 e informesATratar 2', async () => {
      // Convocatorias ajenas PROGRAMADA o EN_CURSO desde hoy y antes de la de la prueba la taparían.
      const [{ n: ajenas }] = await ds.query(
        `SELECT count(*)::int AS n FROM evaluacion.convocatorias
          WHERE estado IN ('PROGRAMADA', 'EN_CURSO')
            AND fecha_reunion IS NOT NULL
            AND fecha_reunion >= NOW() - interval '1 day'
            AND fecha_reunion < $1::timestamptz
            AND anio_lectivo IS DISTINCT FROM $2`,
        [FECHA_NEXT, ANIO],
      );
      expect(ajenas).toBe(0);

      const p1 = await crearProtocolo();
      const v1 = await crearVersionAgendable(p1);
      const p2 = await crearProtocolo();
      const v2 = await crearVersionAgendable(p2);
      // Dos informes del mismo protocolo: cuentan como 2 informes y el protocolo no cuenta.
      const p3 = await crearProtocolo();
      const inicio = await crearInforme(p3, 'INFORME_INICIO');
      const avance = await crearInforme(p3, 'INFORME_AVANCE', 2);

      const post = await crear({
        meetingDate: FECHA_NEXT,
        protocolVersionIds: [v1, v2],
        followUpReportIds: [inicio, avance],
      });
      expect(post.status).toBe(201);

      const res = await api()
        .get(`${MEETINGS}/next`)
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(200);
      expect(res.body.data.data).toMatchObject({
        id: post.body.data.data.id,
        protocolosATratar: 2,
        informesATratar: 2,
      });
    });

    it('C2: GET /meetings/:id y GET /meetings → protocolCount solo PROTOCOLO e informesCount los informes', async () => {
      const p1 = await crearProtocolo();
      const v1 = await crearVersionAgendable(p1);
      const p2 = await crearProtocolo();
      const i1 = await crearInforme(p2, 'INFORME_AVANCE');
      const i2 = await crearInforme(p2, 'INFORME_FINAL');
      const post = await crear({
        protocolVersionIds: [v1],
        followUpReportIds: [i1, i2],
      });
      expect(post.status).toBe(201);
      const id = post.body.data.data.id;

      const get = await detalle(id);
      expect(get.status).toBe(200);
      expect(get.body.data.data).toMatchObject({
        protocolCount: 1,
        informesCount: 2,
      });

      const lista = await api()
        .get(`${MEETINGS}?limit=100`)
        .set('Authorization', `Bearer ${token}`);
      expect(lista.status).toBe(200);
      expect(lista.body.data.data.find((m: any) => m.id === id)).toMatchObject({
        protocolCount: 1,
        informesCount: 2,
      });
    });

    describe('C3-C4: revisionesResumen en GET /meetings/:id', () => {
      let convocatoriaId: string;
      let informeId: number;
      let otroInformeId: number;
      let revisorToken: string;

      beforeAll(async () => {
        const a = await crearEvaluador('C3A');
        const b = await crearEvaluador('C3B');
        revisorToken = await login('C3A');
        const protocoloId = await crearProtocolo();
        await aprobarConCarta(protocoloId, [
          { id: a, estado: ASIGNACION_ASIGNADA },
          { id: b, estado: ASIGNACION_ASIGNADA },
        ]);
        informeId = await crearInforme(protocoloId, 'INFORME_AVANCE');
        // Informe sin revisores (protocolo sin carta): resumen en ceros.
        otroInformeId = await crearInforme(
          await crearProtocolo(),
          'INFORME_INICIO',
        );
        const protocoloEval = await crearProtocolo();
        const versionId = await crearVersionAgendable(protocoloEval);

        const res = await crear({
          protocolVersionIds: [versionId],
          followUpReportIds: [informeId, otroInformeId],
        });
        expect(res.status).toBe(201);
        convocatoriaId = res.body.data.data.id;

        // Entrega del revisor A (lo que deja SG08d al enviar el Anexo 19).
        await ds.query(
          `UPDATE evaluacion.asignaciones_informe
              SET estado_id = $1, recomendacion = 'OBSERVADO',
                  observaciones_evaluador = 'Observación de prueba',
                  ruta_informe_pdf = 'zz-test-sg08e.pdf',
                  fecha_entrega_revision = NOW()
            WHERE informe_entregado_id = $2 AND evaluador_id = $3`,
          [ASIGNACION_COMPLETADA, informeId, a],
        );
      });

      const item = (body: any, informe: number) =>
        body.data.data.protocols.find(
          (p: any) => p.informeEntregadoId === informe,
        );

      it('C3: con EVALUACION_INFORMES (SECRETARIA) → total, entregadas y recomendaciones; ceros sin revisores; null en PROTOCOLO', async () => {
        const res = await detalle(convocatoriaId);
        expect(res.status).toBe(200);
        expect(item(res.body, informeId).revisionesResumen).toEqual({
          total: 2,
          entregadas: 1,
          recomendaciones: { APROBADO: 0, OBSERVADO: 1, CIERRE_DEFINITIVO: 0 },
        });
        expect(item(res.body, otroInformeId).revisionesResumen).toEqual({
          total: 0,
          entregadas: 0,
          recomendaciones: { APROBADO: 0, OBSERVADO: 0, CIERRE_DEFINITIVO: 0 },
        });
        const protocolo = res.body.data.data.protocols.find(
          (p: any) => p.itemTipo === 'PROTOCOLO',
        );
        expect(protocolo.revisionesResumen).toBeNull();
      });

      it('C4: sin EVALUACION_INFORMES (EVALUADOR revisor del informe) → revisionesResumen null en todos los ítems', async () => {
        const res = await api()
          .get(`${MEETINGS}/${convocatoriaId}`)
          .set('Authorization', `Bearer ${revisorToken}`);
        expect(res.status).toBe(200);
        expect(
          res.body.data.data.protocols.map((p: any) => p.revisionesResumen),
        ).toEqual([null, null, null]);
      });
    });
  });
});
