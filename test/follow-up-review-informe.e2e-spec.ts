/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-explicit-any */

/**
 * TSK-016-SG08d (spec-003 RF-15.2 v1.7.38): el revisor de un informe de seguimiento entrega su
 * Anexo 19 en dos pasos (POST /evaluations/follow-up-assignments/:id/upload-url y …/submit),
 * la bandeja muestra la entrega y el PDF de la revisión es confidencial (regla REVISION_INFORME).
 *
 * App Nest completa (AppModule) contra ceish_test_db: repositorios, casos de uso, guards, política
 * de storage y login reales. Solo se sustituyen efectos externos: correo, auditoría y el
 * almacenamiento (doble en memoria, igual que follow-up-submit-deliverable: la «subida» del
 * cliente se simula guardando el objeto en el mapa).
 *
 * Datos: prefijo ZZ_TEST_SG08D_, dominio @e2e-sg08d.test y año lectivo dedicado 2094 para las
 * convocatorias creadas por SQL. Todo se borra en beforeAll y afterAll. Solo ceish_test_db.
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

const PREFIX = 'ZZ_TEST_SG08D_';
const EMAIL_DOMAIN = '@e2e-sg08d.test';
const ANIO = 2094;
const TIPO_IO = 5;
const ESTADO_APROBADO = 17;
const ASIGNADA = 6;
const COMPLETADA = 7;
const ARCHIVADA = 8;
const PDF = Buffer.from('%PDF-1.7\n% anexo 19 de prueba\n');
const BASE = '/api/evaluations/follow-up-assignments';
const ENTREGADA = 'La revisión de este informe ya fue entregada.';
const NO_ENCONTRADA = 'Asignación no encontrada.';
const CLAVE_AJENA = 'La clave del archivo no corresponde a esta asignación.';
const OBSERVACIONES_OBLIGATORIAS =
  'Las observaciones son obligatorias cuando la recomendación es OBSERVADO o CIERRE_DEFINITIVO.';

interface Fixture {
  protocoloId: number;
  hitoId: number;
  informeId: number;
  asignacionId: number;
  clave: string;
}

describe('SG08d — entrega del Anexo 19 por el evaluador (ceish_test_db)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let password: string;
  let investigadorId: number;
  let evaluadorId: number;
  let otroEvaluadorId: number;
  const tokens: Record<string, string> = {};
  let fixtures = 0;
  const objetos = new Map<string, { contentType: string; bytes: Buffer }>();
  const deleteSpy = jest.fn((clave: string) => {
    objetos.delete(clave);
    return Promise.resolve();
  });

  const api = () => request(app.getHttpServer());
  const post = (ruta: string, token: string, body: object = {}) =>
    api().post(ruta).set('Authorization', `Bearer ${token}`).send(body);
  const subirPdf = (clave: string, bytes: Buffer = PDF) =>
    objetos.set(clave, { contentType: 'application/pdf', bytes });
  const urlDescarga = (clave: string) =>
    `/api/storage/download-url?key=${encodeURIComponent(clave)}`;

  async function cleanup(): Promise<void> {
    const protocolIds = `SELECT id FROM public.protocolos WHERE titulo LIKE '${PREFIX}%'`;
    await ds.query(
      `DELETE FROM evaluacion.asignaciones_informe
        WHERE convocatoria_id IN (SELECT id FROM evaluacion.convocatorias WHERE anio_lectivo = $1)
           OR informe_entregado_id IN
              (SELECT id FROM seguimiento.informes_entregados WHERE protocolo_id IN (${protocolIds}))`,
      [ANIO],
    );
    // Las filas de convocatoria_protocolos caen en cascada con la convocatoria.
    await ds.query(
      `DELETE FROM evaluacion.convocatorias WHERE anio_lectivo = $1`,
      [ANIO],
    );
    await ds.query(
      `DELETE FROM seguimiento.informes_entregados WHERE protocolo_id IN (${protocolIds})`,
    );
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
      [`ZZ8D${key}`, `${PREFIX}${key}`, `${key}${EMAIL_DOMAIN}`, hash],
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

  /**
   * Protocolo aprobado con un hito PRESENTADO, su informe agendado en una convocatoria de 2094 y
   * una asignación de revisión por evaluador (la primera es la que se devuelve).
   */
  async function crearAsignacion(
    revisores: number[] = [evaluadorId],
    diasPlazo = 10,
    estado = ASIGNADA,
  ): Promise<Fixture> {
    fixtures += 1;
    const [p] = await ds.query(
      `INSERT INTO public.protocolos
         (titulo, investigador_principal_id, tipo_estudio_id, estado_id, version,
          nivel_riesgo_confirmado, fecha_aprobacion)
       VALUES ($1, $2, $3, $4, 1, true, CURRENT_DATE) RETURNING id`,
      [`${PREFIX}p${fixtures}`, investigadorId, TIPO_IO, ESTADO_APROBADO],
    );
    const [h] = await ds.query(
      `INSERT INTO seguimiento.agenda_entregables
         (protocolo_id, tipo_hito, numero_secuencia, fecha_vencimiento, estado)
       VALUES ($1, 'INFORME_AVANCE', 1, CURRENT_DATE + 30, 'PRESENTADO') RETURNING id`,
      [p.id],
    );
    const [ie] = await ds.query(
      `INSERT INTO seguimiento.informes_entregados
         (agenda_entregable_id, protocolo_id, subido_por, ruta_archivo)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [
        h.id,
        p.id,
        investigadorId,
        `protocols/${p.id}/follow-up/${h.id}/${randomUUID()}.pdf`,
      ],
    );
    const [c] = await ds.query(
      `INSERT INTO evaluacion.convocatorias
         (numero_convocatoria, anio_lectivo, fecha_reunion, fecha_entrega_evaluacion, estado)
       VALUES ($1, $2, NOW() + INTERVAL '20 days', NOW() + ($3 || ' days')::interval,
               'PROGRAMADA')
       RETURNING id, fecha_entrega_evaluacion`,
      [`ZZ8D-${fixtures}`, ANIO, String(diasPlazo)],
    );
    await ds.query(
      `INSERT INTO evaluacion.convocatoria_protocolos
         (convocatoria_id, protocolo_id, orden, fecha_plazo_normativo, item_tipo,
          informe_entregado_id)
       VALUES ($1, $2, 1, NOW(), 'INFORME_SEGUIMIENTO', $3)`,
      [c.id, p.id, ie.id],
    );
    const ids: number[] = [];
    for (const revisor of revisores) {
      const [ai] = await ds.query(
        `INSERT INTO evaluacion.asignaciones_informe
           (informe_entregado_id, convocatoria_id, evaluador_id, estado_id, fecha_limite,
            fecha_limite_ts)
         VALUES ($1, $2, $3, $4,
                 ($5::timestamptz AT TIME ZONE 'America/Guayaquil')::date, $5)
         RETURNING id`,
        [ie.id, c.id, revisor, estado, c.fecha_entrega_evaluacion],
      );
      ids.push(ai.id as number);
    }
    return {
      protocoloId: p.id,
      hitoId: h.id,
      informeId: ie.id,
      asignacionId: ids[0],
      clave: `protocols/${p.id}/follow-up/${h.id}/reviews/${ids[0]}.pdf`,
    };
  }

  async function filaDe(asignacionId: number): Promise<any> {
    const [fila] = await ds.query(
      `SELECT estado_id, ruta_informe_pdf, recomendacion, observaciones_evaluador,
              fecha_entrega_revision IS NOT NULL AS con_fecha,
              fecha_entrega_revision BETWEEN NOW()::timestamp - INTERVAL '2 minutes'
                                         AND NOW()::timestamp AS fecha_de_la_base
         FROM evaluacion.asignaciones_informe WHERE id = $1`,
      [asignacionId],
    );
    return fila;
  }

  /** Paso 1 y subida simulada del PDF al doble de storage. */
  async function prepararPdf(f: Fixture, token = tokens.EVA): Promise<void> {
    const res = await post(`${BASE}/${f.asignacionId}/upload-url`, token);
    expect(res.status).toBe(201);
    subirPdf(res.body.data.claveArchivo);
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
        sendResolutionEmail: jest.fn().mockResolvedValue(undefined),
        sendHtml: jest.fn().mockResolvedValue(undefined),
      })
      .overrideProvider(AuditService)
      .useValue({ createLog: jest.fn().mockResolvedValue(undefined) })
      .overrideProvider(IStorageService)
      .useValue({
        generateUploadUrl: jest.fn((clave: string) =>
          Promise.resolve(`https://upload.test/${clave}`),
        ),
        getDownloadUrl: jest.fn().mockResolvedValue('https://download.test/x'),
        getMetadata: jest.fn((clave: string) => {
          const o = objetos.get(clave);
          if (!o) return Promise.reject(new Error('NoSuchKey'));
          return Promise.resolve({
            contentType: o.contentType,
            contentLength: o.bytes.length,
          });
        }),
        readRange: jest.fn((clave: string, start: number, end: number) => {
          const o = objetos.get(clave);
          if (!o) return Promise.reject(new Error('NoSuchKey'));
          return Promise.resolve(o.bytes.subarray(start, end + 1));
        }),
        deleteFile: deleteSpy,
        uploadFile: jest.fn().mockResolvedValue(undefined),
      })
      .compile();

    app = fix.createNestApplication();
    app.setGlobalPrefix('api');
    // Igual que main.ts: envoltura { data, statusCode, message } y validación global.
    app.useGlobalInterceptors(new ResponseInterceptor());
    app.useGlobalPipes(new GlobalValidationPipe());
    await app.init();
    ds = app.get(DataSource);

    const [{ current_database: activa }] = await ds.query(
      'SELECT current_database()',
    );
    if (!String(activa).includes('test')) {
      throw new Error(`ABORT: DataSource conectado a '${activa}'.`);
    }

    await cleanup();
    (PermissionsGuard as any).cache.clear();

    // Contraseña generada aquí; nunca se imprime ni se escribe en el código.
    password = `${randomBytes(12).toString('base64url')}Aa1!`;
    const hash = await bcrypt.hash(password, 10);
    await insertUser('SEC', hash, 'SECRETARIA');
    await insertUser('PRE', hash, 'PRESIDENTE');
    investigadorId = await insertUser('INV', hash, 'INVESTIGADOR');
    evaluadorId = await insertUser('EVA', hash, 'EVALUADOR');
    otroEvaluadorId = await insertUser('EVB', hash, 'EVALUADOR');
    for (const key of ['SEC', 'PRE', 'INV', 'EVA', 'EVB']) {
      tokens[key] = await login(key);
    }
  }, 120_000);

  beforeEach(() => {
    objetos.clear();
    deleteSpy.mockClear();
  });

  afterAll(async () => {
    if (ds) {
      await cleanup();
      const [r] = await ds.query(
        `SELECT
           (SELECT count(*)::int FROM public.protocolos WHERE titulo LIKE $1) AS protocolos,
           (SELECT count(*)::int FROM catalogos.usuarios WHERE email_institucional LIKE $2) AS usuarios,
           (SELECT count(*)::int FROM evaluacion.convocatorias WHERE anio_lectivo = $3) AS convocatorias`,
        [`${PREFIX}%`, `%${EMAIL_DOMAIN}`, ANIO],
      );
      expect(r).toEqual({ protocolos: 0, usuarios: 0, convocatorias: 0 });
    }
    await app?.close();
  });

  it('flujo completo: upload-url, subida y submit → 201, asignación COMPLETADA con NOW() de la base', async () => {
    const f = await crearAsignacion();

    const paso1 = await post(
      `${BASE}/${f.asignacionId}/upload-url`,
      tokens.EVA,
    );
    expect(paso1.status).toBe(201);
    expect(paso1.body.data).toEqual({
      uploadUrl: `https://upload.test/${f.clave}`,
      claveArchivo: f.clave,
    });
    subirPdf(f.clave);

    const res = await post(`${BASE}/${f.asignacionId}/submit`, tokens.EVA, {
      claveArchivo: f.clave,
      recomendacion: 'OBSERVADO',
      observaciones: '  El cronograma no coincide con el aprobado.  ',
    });

    expect(res.status).toBe(201);
    expect(res.body.data).toEqual({
      id: f.asignacionId,
      informeEntregadoId: f.informeId,
      estado: 'COMPLETED',
      recomendacion: 'OBSERVADO',
      fechaEntregaRevision: expect.any(String),
      rutaInformePdf: f.clave,
    });
    expect(await filaDe(f.asignacionId)).toEqual({
      estado_id: COMPLETADA,
      ruta_informe_pdf: f.clave,
      recomendacion: 'OBSERVADO',
      observaciones_evaluador: 'El cronograma no coincide con el aprobado.',
      con_fecha: true,
      fecha_de_la_base: true,
    });
  });

  it('recomendación no admitida → 400 y la asignación sigue en ASIGNADO', async () => {
    const f = await crearAsignacion();
    await prepararPdf(f);

    const res = await post(`${BASE}/${f.asignacionId}/submit`, tokens.EVA, {
      claveArchivo: f.clave,
      recomendacion: 'RECHAZADO',
      observaciones: 'x',
    });

    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toContain(
      'La recomendación debe ser APROBADO, OBSERVADO o CIERRE_DEFINITIVO.',
    );
    expect((await filaDe(f.asignacionId)).estado_id).toBe(ASIGNADA);
  });

  it.each([
    ['OBSERVADO sin observaciones', 'OBSERVADO', undefined],
    [
      'CIERRE_DEFINITIVO con observaciones en blanco',
      'CIERRE_DEFINITIVO',
      '   ',
    ],
  ])('%s → 400', async (_caso, recomendacion, observaciones) => {
    const f = await crearAsignacion();
    await prepararPdf(f);

    const res = await post(`${BASE}/${f.asignacionId}/submit`, tokens.EVA, {
      claveArchivo: f.clave,
      recomendacion,
      ...(observaciones === undefined ? {} : { observaciones }),
    });

    expect(res.status).toBe(400);
    expect(res.body.message).toBe(OBSERVACIONES_OBLIGATORIAS);
    expect((await filaDe(f.asignacionId)).estado_id).toBe(ASIGNADA);
  });

  it('doble entrega → 409 sin corrección; upload-url también 409', async () => {
    const f = await crearAsignacion();
    await prepararPdf(f);
    const primera = await post(`${BASE}/${f.asignacionId}/submit`, tokens.EVA, {
      claveArchivo: f.clave,
      recomendacion: 'APROBADO',
    });
    expect(primera.status).toBe(201);

    const segunda = await post(`${BASE}/${f.asignacionId}/submit`, tokens.EVA, {
      claveArchivo: f.clave,
      recomendacion: 'CIERRE_DEFINITIVO',
      observaciones: 'cambio de opinión',
    });
    expect(segunda.status).toBe(409);
    expect(segunda.body.message).toBe(ENTREGADA);
    const otraUrl = await post(
      `${BASE}/${f.asignacionId}/upload-url`,
      tokens.EVA,
    );
    expect(otraUrl.status).toBe(409);
    expect(otraUrl.body.message).toBe(ENTREGADA);
    expect(await filaDe(f.asignacionId)).toMatchObject({
      estado_id: COMPLETADA,
      recomendacion: 'APROBADO',
      observaciones_evaluador: null,
    });
  });

  it('asignación en un estado no vigente (ARCHIVADA) → 409 en los dos pasos', async () => {
    const f = await crearAsignacion([evaluadorId], 10, ARCHIVADA);
    subirPdf(f.clave);

    const url = await post(`${BASE}/${f.asignacionId}/upload-url`, tokens.EVA);
    const res = await post(`${BASE}/${f.asignacionId}/submit`, tokens.EVA, {
      claveArchivo: f.clave,
      recomendacion: 'APROBADO',
    });

    for (const r of [url, res]) {
      expect(r.status).toBe(409);
      expect(r.body.message).toBe('La asignación no está vigente.');
    }
  });

  it('asignación de otro evaluador o inexistente → 404 en los dos pasos', async () => {
    const f = await crearAsignacion([evaluadorId, otroEvaluadorId]);
    subirPdf(f.clave);
    const [{ max }] = await ds.query(
      `SELECT COALESCE(max(id), 0)::int + 1000 AS max FROM evaluacion.asignaciones_informe`,
    );

    const respuestas = [
      await post(`${BASE}/${f.asignacionId}/upload-url`, tokens.EVB),
      await post(`${BASE}/${f.asignacionId}/submit`, tokens.EVB, {
        claveArchivo: f.clave,
        recomendacion: 'APROBADO',
      }),
      await post(`${BASE}/${max}/upload-url`, tokens.EVA),
    ];

    for (const r of respuestas) {
      expect(r.status).toBe(404);
      expect(r.body.message).toBe(NO_ENCONTRADA);
    }
    expect((await filaDe(f.asignacionId)).estado_id).toBe(ASIGNADA);
  });

  it('clave de otra asignación o del informe del investigador (INFORME_SEGUIMIENTO) → 400', async () => {
    const f = await crearAsignacion();
    const otra = await crearAsignacion();
    const claveInforme = `protocols/${f.protocoloId}/follow-up/${f.hitoId}/${randomUUID()}.pdf`;
    subirPdf(otra.clave);
    subirPdf(claveInforme);

    for (const claveArchivo of [otra.clave, claveInforme]) {
      const res = await post(`${BASE}/${f.asignacionId}/submit`, tokens.EVA, {
        claveArchivo,
        recomendacion: 'APROBADO',
      });
      expect(res.status).toBe(400);
      expect(res.body.message).toBe(CLAVE_AJENA);
    }
    expect((await filaDe(f.asignacionId)).estado_id).toBe(ASIGNADA);
  });

  it('PDF inválido (cabecera distinta de %PDF-) → 400, se borra y no registra', async () => {
    const f = await crearAsignacion();
    subirPdf(f.clave, Buffer.from('no es un pdf, solo texto'));

    const res = await post(`${BASE}/${f.asignacionId}/submit`, tokens.EVA, {
      claveArchivo: f.clave,
      recomendacion: 'APROBADO',
    });

    expect(res.status).toBe(400);
    expect(res.body.message).toBe('El archivo no es un PDF válido.');
    expect(deleteSpy).toHaveBeenCalledWith(f.clave);
    expect((await filaDe(f.asignacionId)).estado_id).toBe(ASIGNADA);
  });

  it('entrega después de la fecha límite → 201 (no hay control de plazo); APROBADO sin observaciones', async () => {
    const f = await crearAsignacion([evaluadorId], -5);
    const [{ vencida }] = await ds.query(
      `SELECT fecha_limite < CURRENT_DATE AS vencida FROM evaluacion.asignaciones_informe WHERE id = $1`,
      [f.asignacionId],
    );
    expect(vencida).toBe(true);
    await prepararPdf(f);

    const res = await post(`${BASE}/${f.asignacionId}/submit`, tokens.EVA, {
      claveArchivo: f.clave,
      recomendacion: 'APROBADO',
    });

    expect(res.status).toBe(201);
    expect(await filaDe(f.asignacionId)).toMatchObject({
      estado_id: COMPLETADA,
      recomendacion: 'APROBADO',
      observaciones_evaluador: null,
    });
  });

  describe('bandeja y lectura del PDF de la revisión', () => {
    let entregada: Fixture;
    let pendiente: Fixture;

    beforeAll(async () => {
      await ds.query(
        `DELETE FROM evaluacion.asignaciones_informe WHERE evaluador_id = $1`,
        [evaluadorId],
      );
      entregada = await crearAsignacion([evaluadorId, otroEvaluadorId]);
      pendiente = await crearAsignacion([evaluadorId], 3);
      subirPdf(entregada.clave);
      const res = await post(
        `${BASE}/${entregada.asignacionId}/submit`,
        tokens.EVA,
        {
          claveArchivo: entregada.clave,
          recomendacion: 'CIERRE_DEFINITIVO',
          observaciones: 'El estudio terminó sin participantes.',
        },
      );
      expect(res.status).toBe(201);
    });

    it('my-follow-up-assignments: primero la pendiente; la entregada con entregado, recomendación, fecha y clave', async () => {
      const res = await api()
        .get('/api/evaluations/my-follow-up-assignments')
        .set('Authorization', `Bearer ${tokens.EVA}`);

      expect(res.status).toBe(200);
      const items = res.body.data;
      expect(items.map((i: any) => i.id)).toEqual([
        pendiente.asignacionId,
        entregada.asignacionId,
      ]);
      expect(items[0]).toMatchObject({
        informeEntregadoId: pendiente.informeId,
        entregado: false,
        recomendacion: null,
        fechaEntregaRevision: null,
        rutaInformePdf: null,
        daysRemaining: expect.any(Number),
        isExpired: false,
      });
      expect(items[1]).toMatchObject({
        informeEntregadoId: entregada.informeId,
        entregado: true,
        recomendacion: 'CIERRE_DEFINITIVO',
        fechaEntregaRevision: expect.any(String),
        rutaInformePdf: entregada.clave,
        daysRemaining: null,
        isUrgent: false,
        isExpired: false,
      });
    });

    /** Clave del PDF del investigador tal como está en la base (`informes_entregados.ruta_archivo`). */
    async function rutaArchivo(informeId: number): Promise<string> {
      const [r] = await ds.query(
        `SELECT ruta_archivo FROM seguimiento.informes_entregados WHERE id = $1`,
        [informeId],
      );
      return r.ruta_archivo as string;
    }

    it('SG08f: rutaInformeInvestigador = informes_entregados.ruta_archivo del informe asignado, en la pendiente y en la entregada', async () => {
      const res = await api()
        .get('/api/evaluations/my-follow-up-assignments')
        .set('Authorization', `Bearer ${tokens.EVA}`);

      expect(res.status).toBe(200);
      const [filaPendiente, filaEntregada] = res.body.data;
      expect(filaPendiente.id).toBe(pendiente.asignacionId);
      expect(filaPendiente.rutaInformeInvestigador).toBe(
        await rutaArchivo(pendiente.informeId),
      );
      expect(filaEntregada.id).toBe(entregada.asignacionId);
      expect(filaEntregada.rutaInformeInvestigador).toBe(
        await rutaArchivo(entregada.informeId),
      );
      // No es la clave del Anexo 19 del evaluador.
      expect(filaEntregada.rutaInformeInvestigador).not.toBe(
        filaEntregada.rutaInformePdf,
      );
    });

    it('SG08f: con la clave de la bandeja, el evaluador asignado obtiene la URL (POST 201, GET 200); otro evaluador sin asignación → 404', async () => {
      const bandeja = await api()
        .get('/api/evaluations/my-follow-up-assignments')
        .set('Authorization', `Bearer ${tokens.EVA}`);
      expect(bandeja.status).toBe(200);
      const claves: string[] = bandeja.body.data.map(
        (i: any) => i.rutaInformeInvestigador,
      );
      expect(claves).toHaveLength(2);
      for (const key of claves) {
        const viaPost = await post('/api/storage/download-url', tokens.EVA, {
          key,
        });
        expect(viaPost.status).toBe(201);
        expect(viaPost.body.data.downloadUrl).toBe('https://download.test/x');
        const viaGet = await api()
          .get(urlDescarga(key))
          .set('Authorization', `Bearer ${tokens.EVA}`);
        expect(viaGet.status).toBe(200);
      }
      // EVB no tiene asignación en el informe pendiente.
      const ajeno = await post('/api/storage/download-url', tokens.EVB, {
        key: claves[0],
      });
      expect(ajeno.status).toBe(404);
    });

    it.each(['EVA', 'SEC', 'PRE'])(
      '%s (dueño, Secretaría, Presidencia) lee el PDF de la revisión → 200',
      async (key) => {
        const res = await api()
          .get(urlDescarga(entregada.clave))
          .set('Authorization', `Bearer ${tokens[key]}`);
        expect(res.status).toBe(200);
      },
    );

    it.each(['EVB', 'INV'])(
      '%s (otro revisor del mismo informe, investigador principal) → 404',
      async (key) => {
        const res = await api()
          .get(urlDescarga(entregada.clave))
          .set('Authorization', `Bearer ${tokens[key]}`);
        expect(res.status).toBe(404);
        expect(res.body.message).toBe('Archivo no encontrado.');
      },
    );

    it('POST /storage/upload-url: otro evaluador → 404; el dueño con la revisión entregada → 409', async () => {
      const ajeno = await post('/api/storage/upload-url', tokens.EVB, {
        key: pendiente.clave,
        contentType: 'application/pdf',
      });
      expect(ajeno.status).toBe(404);
      const entregado = await post('/api/storage/upload-url', tokens.EVA, {
        key: entregada.clave,
        contentType: 'application/pdf',
      });
      expect(entregado.status).toBe(409);
      expect(entregado.body.message).toBe(ENTREGADA);
    });
  });
});
