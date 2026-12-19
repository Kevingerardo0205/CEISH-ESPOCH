/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-explicit-any */

/**
 * TSK-016-SG09 (spec-003 RF-15.3 v1.7.44): pronunciamiento del pleno sobre un informe de seguimiento.
 * PATCH /follow-up/meetings/:convocatoriaId/informes/:convocatoriaProtocoloId/pronunciamiento.
 * TSK-016-SG09b (v1.7.45): observaciones del pleno guardadas y en la agenda, convocatoriaProtocoloId
 * en GET /evaluations/meetings/:id y migración 2000000000014.
 *
 * App Nest completa (AppModule) contra ceish_test_db: casos de uso, guards, parámetros del sistema y
 * login reales. Solo se sustituyen efectos externos: correo, auditoría, PDF y almacenamiento (doble
 * en memoria, igual que follow-up-submit-deliverable).
 *
 * Datos: prefijo ZZ_TEST_SG09_, dominio @e2e-sg09.test y año lectivo dedicado 2095 para las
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
import { DataSource, QueryRunner } from 'typeorm';
import { AppModule } from '../src/app.module';
import { GlobalValidationPipe } from '../src/shared/pipes/validation.pipe';
import { ResponseInterceptor } from '../src/shared/interceptors/response.interceptor';
import { PermissionsGuard } from '../src/shared/guards/permissions.guard';
import { IEmailServicePort } from '../src/modules/notifications/domain/ports/email.service.port';
import { AuditService } from '../src/modules/audit/application/services/audit.service';
import { PdfGeneratorService } from '../src/shared/utils/pdf-generator.service';
import {
  SP_PLAZO_OBSERVACIONES_SEGUIMIENTO,
  SystemParamsService,
} from '../src/modules/sistema/application/services/system-params.service';
import { SeedPlazoObservacionesSeguimientoParam2000000000013 } from '../src/migrations/2000000000013-SeedPlazoObservacionesSeguimientoParam';
import { PlazoObservacionesSeguimientoCalendario2000000000016 } from '../src/migrations/2000000000016-PlazoObservacionesSeguimientoCalendario';
import { AddObservacionesPlenoToInformesEntregados2000000000014 } from '../src/migrations/2000000000014-AddObservacionesPlenoToInformesEntregados';
import { IStorageService } from '../src/shared/storage/domain/ports/storage.service.port';

const PREFIX = 'ZZ_TEST_SG09_';
const EMAIL_DOMAIN = '@e2e-sg09.test';
const ANIO = 2095;
const TIPO_IO = 5;
const ESTADO_APROBADO = 17;
const PDF = Buffer.from('%PDF-1.7\n% informe corregido de prueba\n');
const YA_PRONUNCIADO = 'Este informe ya tiene pronunciamiento.';
const NO_REALIZADA = 'La reunión de esta convocatoria aún no se ha realizado.';
const CANCELADA = 'La convocatoria fue cancelada.';
const NO_AGENDADO = 'Informe no encontrado en esta convocatoria.';

interface Fixture {
  protocoloId: number;
  codigo: string;
  hitoId: number;
  informeId: number;
  convocatoriaId: string;
  itemId: string;
}

describe('SG09 — pronunciamiento del pleno sobre un informe (ceish_test_db)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let params: SystemParamsService;
  let password: string;
  let investigadorId: number;
  let evaluadorId: number;
  let valorInicialParametro: string;
  const tokens: Record<string, string> = {};
  let fixtures = 0;
  const objetos = new Map<string, { contentType: string; bytes: Buffer }>();
  const sendHtml = jest.fn().mockResolvedValue(undefined);
  const createLog = jest.fn().mockResolvedValue(undefined);

  const api = () => request(app.getHttpServer());
  const ruta = (convocatoriaId: string, itemId: string) =>
    `/api/follow-up/meetings/${convocatoriaId}/informes/${itemId}/pronunciamiento`;
  const pronunciar = (f: Fixture, body: object, token = tokens.SEC) =>
    api()
      .patch(ruta(f.convocatoriaId, f.itemId))
      .set('Authorization', `Bearer ${token}`)
      .send(body);

  async function cleanup(): Promise<void> {
    const protocolIds = `SELECT id FROM public.protocolos WHERE titulo LIKE '${PREFIX}%'`;
    await ds.query(
      `DELETE FROM evaluacion.asignaciones_informe
        WHERE convocatoria_id IN (SELECT id FROM evaluacion.convocatorias WHERE anio_lectivo = $1)`,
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
      [`ZZ9${key}`, `${PREFIX}${key}`, `${key}${EMAIL_DOMAIN}`, hash],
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
   * Protocolo aprobado con tres hitos (inicio PRESENTADO, avance PENDIENTE y final PENDIENTE) y el
   * informe de inicio agendado en una convocatoria de 2095. `diasReunion` negativo: ya se realizó.
   */
  async function crear(
    diasReunion = -1,
    estadoConvocatoria = 'PROGRAMADA',
  ): Promise<Fixture> {
    fixtures += 1;
    const codigo = `ZZ9-${fixtures}`;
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
    const [h] = await ds.query(
      `INSERT INTO seguimiento.agenda_entregables
         (protocolo_id, tipo_hito, numero_secuencia, fecha_vencimiento, estado)
       VALUES ($1, 'INFORME_INICIO', 1, CURRENT_DATE + 5, 'PRESENTADO') RETURNING id`,
      [p.id],
    );
    await ds.query(
      `INSERT INTO seguimiento.agenda_entregables
         (protocolo_id, tipo_hito, numero_secuencia, fecha_vencimiento, estado)
       VALUES ($1, 'INFORME_AVANCE', 1, CURRENT_DATE + 180, 'PENDIENTE'),
              ($1, 'INFORME_FINAL', 1, CURRENT_DATE + 400, 'PENDIENTE')`,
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
       VALUES ($1, $2, NOW() + ($3 || ' days')::interval, NOW(), $4) RETURNING id`,
      [`ZZ9-${fixtures}`, ANIO, String(diasReunion), estadoConvocatoria],
    );
    const [cp] = await ds.query(
      `INSERT INTO evaluacion.convocatoria_protocolos
         (convocatoria_id, protocolo_id, orden, fecha_plazo_normativo, item_tipo,
          informe_entregado_id)
       VALUES ($1, $2, 1, NOW(), 'INFORME_SEGUIMIENTO', $3) RETURNING id`,
      [c.id, p.id, ie.id],
    );
    return {
      protocoloId: p.id,
      codigo,
      hitoId: h.id,
      informeId: ie.id,
      convocatoriaId: c.id,
      itemId: cp.id,
    };
  }

  async function informeDe(id: number): Promise<any> {
    const [fila] = await ds.query(
      `SELECT pronunciamiento, observaciones_pleno,
              fecha_pronunciamiento BETWEEN NOW()::timestamp - INTERVAL '2 minutes'
                                        AND NOW()::timestamp AS fecha_de_la_base
         FROM seguimiento.informes_entregados WHERE id = $1`,
      [id],
    );
    return fila;
  }

  /** Hitos del protocolo: estado, fecha límite y marca de actualización. */
  async function hitosDe(protocoloId: number): Promise<any[]> {
    return ds.query(
      `SELECT id, tipo_hito, estado, to_char(fecha_vencimiento, 'YYYY-MM-DD') AS vence,
              updated_at::text AS updated_at
         FROM seguimiento.agenda_entregables WHERE protocolo_id = $1 ORDER BY id`,
      [protocoloId],
    );
  }

  /** N días calendario después de hoy en Ecuador, calculados en SQL. */
  async function diasCalendarioDesdeHoy(n: number): Promise<string> {
    const [r] = await ds.query(
      `SELECT to_char((NOW() AT TIME ZONE 'America/Guayaquil')::date + $1::int,
                      'YYYY-MM-DD') AS fecha`,
      [n],
    );
    return r.fecha as string;
  }

  /** El investigador sube un informe al hito por los dos pasos de RF-15.2. */
  async function subirInforme(f: Fixture) {
    const base = `/api/follow-up/protocols/${f.protocoloId}/deliverables/${f.hitoId}`;
    const auth = { Authorization: `Bearer ${tokens.INV}` };
    const url = await api().post(`${base}/upload-url`).set(auth).send({});
    if (url.status !== 201) return url;
    const { claveArchivo } = url.body.data;
    objetos.set(claveArchivo, { contentType: 'application/pdf', bytes: PDF });
    return api().post(`${base}/submit`).set(auth).send({ claveArchivo });
  }

  const agenda = (f: Fixture) =>
    api()
      .get(`/api/follow-up/protocols/${f.protocoloId}/schedule`)
      .set('Authorization', `Bearer ${tokens.INV}`);

  async function expectSinCambios(f: Fixture): Promise<void> {
    expect((await informeDe(f.informeId)).pronunciamiento).toBeNull();
    const [inicio] = await hitosDe(f.protocoloId);
    expect(inicio.estado).toBe('PRESENTADO');
    expect(sendHtml).not.toHaveBeenCalled();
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
      .useValue({
        generateUploadUrl: jest.fn((clave: string) =>
          Promise.resolve(`https://upload.test/${clave}`),
        ),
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
        deleteFile: jest.fn().mockResolvedValue(undefined),
      })
      .compile();

    app = fix.createNestApplication();
    app.setGlobalPrefix('api');
    // Igual que main.ts: envoltura { data, statusCode, message } y validación global.
    app.useGlobalInterceptors(new ResponseInterceptor());
    app.useGlobalPipes(new GlobalValidationPipe());
    await app.init();
    ds = app.get(DataSource);
    params = app.get(SystemParamsService, { strict: false });

    const [{ current_database: activa }] = await ds.query(
      'SELECT current_database()',
    );
    if (!String(activa).includes('test')) {
      throw new Error(`ABORT: DataSource conectado a '${activa}'.`);
    }

    await cleanup();
    (PermissionsGuard as any).cache.clear();
    const [parametro] = await ds.query(
      `SELECT valor FROM sistema.parametros_sistema WHERE clave = $1`,
      [SP_PLAZO_OBSERVACIONES_SEGUIMIENTO],
    );
    valorInicialParametro = parametro.valor;

    // Contraseña generada aquí; nunca se imprime ni se escribe en el código.
    password = `${randomBytes(12).toString('base64url')}Aa1!`;
    const hash = await bcrypt.hash(password, 10);
    await insertUser('SEC', hash, 'SECRETARIA');
    await insertUser('PRE', hash, 'PRESIDENTE');
    investigadorId = await insertUser('INV', hash, 'INVESTIGADOR');
    evaluadorId = await insertUser('EVA', hash, 'EVALUADOR');
    for (const key of ['SEC', 'PRE', 'INV', 'EVA']) {
      tokens[key] = await login(key);
    }
  }, 120_000);

  beforeEach(() => {
    objetos.clear();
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
           (SELECT valor FROM sistema.parametros_sistema WHERE clave = $4) AS parametro`,
        [
          `${PREFIX}%`,
          `%${EMAIL_DOMAIN}`,
          ANIO,
          SP_PLAZO_OBSERVACIONES_SEGUIMIENTO,
        ],
      );
      expect(r).toEqual({
        protocolos: 0,
        usuarios: 0,
        convocatorias: 0,
        parametro: valorInicialParametro,
      });
    }
    await app?.close();
  });

  it('APROBADO → informe con pronunciamiento y fecha de la base; hito APROBADO y cerrado (otra subida → 409)', async () => {
    const f = await crear();
    const antes = await hitosDe(f.protocoloId);
    // Hay un revisor que no entregó su Anexo 19: no se exige.
    await ds.query(
      `INSERT INTO evaluacion.asignaciones_informe
         (informe_entregado_id, convocatoria_id, evaluador_id, estado_id, fecha_limite,
          fecha_limite_ts)
       VALUES ($1, $2, $3, 6, CURRENT_DATE, NOW())`,
      [f.informeId, f.convocatoriaId, evaluadorId],
    );

    const res = await pronunciar(f, { pronunciamiento: 'APROBADO' });

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      convocatoriaId: f.convocatoriaId,
      convocatoriaProtocoloId: f.itemId,
      informeEntregadoId: f.informeId,
      protocolId: f.protocoloId,
      agendaEntregableId: f.hitoId,
      pronunciamiento: 'APROBADO',
      fechaPronunciamiento: expect.any(String),
      estadoHito: 'APROBADO',
      fechaVencimiento: antes[0].vence,
    });
    expect(await informeDe(f.informeId)).toEqual({
      pronunciamiento: 'APROBADO',
      observaciones_pleno: null,
      fecha_de_la_base: true,
    });
    const despues = await hitosDe(f.protocoloId);
    expect(despues[0]).toMatchObject({
      estado: 'APROBADO',
      vence: antes[0].vence,
    });

    const otra = await subirInforme(f);
    expect(otra.status).toBe(409);
    expect(otra.body.message).toBe('El hito ya está cerrado.');
  });

  it('OBSERVADO → fecha límite = N días calendario; la agenda la muestra; el informe nuevo → PRESENTADO y el observado queda en el historial', async () => {
    const f = await crear();
    const esperada = await diasCalendarioDesdeHoy(
      Number(valorInicialParametro),
    );

    const res = await pronunciar(f, {
      pronunciamiento: 'OBSERVADO',
      observaciones: 'Falta el cronograma.',
    });

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      estadoHito: 'OBSERVADO',
      fechaVencimiento: esperada,
    });
    const [inicio] = await hitosDe(f.protocoloId);
    expect(inicio).toMatchObject({ estado: 'OBSERVADO', vence: esperada });

    const consulta = await agenda(f);
    expect(consulta.status).toBe(200);
    const hito = consulta.body.data.hitos.find((h: any) => h.id === f.hitoId);
    expect(hito).toMatchObject({
      estado: 'OBSERVADO',
      fechaVencimiento: esperada,
      informe: {
        id: f.informeId,
        pronunciamiento: 'OBSERVADO',
        fechaPronunciamiento: expect.any(String),
      },
    });

    const nuevo = await subirInforme(f);
    expect(nuevo.status).toBe(201);
    expect((await hitosDe(f.protocoloId))[0].estado).toBe('PRESENTADO');
    const historial = await ds.query(
      `SELECT id, pronunciamiento FROM seguimiento.informes_entregados
        WHERE agenda_entregable_id = $1 ORDER BY id`,
      [f.hitoId],
    );
    expect(historial).toEqual([
      { id: f.informeId, pronunciamiento: 'OBSERVADO' },
      { id: nuevo.body.data.id, pronunciamiento: null },
    ]);
  });

  it('el plazo sale del parámetro: con 7 en la base, la fecha límite son 7 días calendario', async () => {
    const f = await crear();
    const cambiar = async (valor: string) => {
      await ds.query(
        `UPDATE sistema.parametros_sistema SET valor = $2 WHERE clave = $1`,
        [SP_PLAZO_OBSERVACIONES_SEGUIMIENTO, valor],
      );
      await params.refresh();
    };
    try {
      await cambiar('7');
      const res = await pronunciar(f, { pronunciamiento: 'OBSERVADO' });
      expect(res.status).toBe(200);
      expect(res.body.data.fechaVencimiento).toBe(
        await diasCalendarioDesdeHoy(7),
      );
    } finally {
      await cambiar(valorInicialParametro);
    }
  });

  it('CIERRE_DEFINITIVO → cierra solo ese hito; los demás hitos del protocolo no cambian', async () => {
    const f = await crear();
    const antes = await hitosDe(f.protocoloId);

    const res = await pronunciar(f, {
      pronunciamiento: 'CIERRE_DEFINITIVO',
      observaciones: 'El estudio no inició.',
    });

    expect(res.status).toBe(200);
    expect((await informeDe(f.informeId)).pronunciamiento).toBe(
      'CIERRE_DEFINITIVO',
    );
    const despues = await hitosDe(f.protocoloId);
    expect(despues[0]).toMatchObject({
      estado: 'CIERRE_DEFINITIVO',
      vence: antes[0].vence,
    });
    expect(despues.slice(1)).toEqual(antes.slice(1));
    expect(despues.slice(1).map((h) => h.estado)).toEqual([
      'PENDIENTE',
      'PENDIENTE',
    ]);
    const otra = await subirInforme(f);
    expect(otra.status).toBe(409);
    expect(otra.body.message).toBe('El hito ya está cerrado.');
  });

  it('segundo pronunciamiento → 409 y queda el primero', async () => {
    const f = await crear();
    const primero = await pronunciar(f, { pronunciamiento: 'APROBADO' });
    expect(primero.status).toBe(200);

    const segundo = await pronunciar(f, { pronunciamiento: 'OBSERVADO' });

    expect(segundo.status).toBe(409);
    expect(segundo.body.message).toBe(YA_PRONUNCIADO);
    expect((await informeDe(f.informeId)).pronunciamiento).toBe('APROBADO');
    expect((await hitosDe(f.protocoloId))[0].estado).toBe('APROBADO');
    expect(sendHtml).toHaveBeenCalledTimes(1);
  });

  it('dos pronunciamientos simultáneos → uno 200 y el otro 409; un solo correo', async () => {
    const f = await crear();
    // Se retiene la fila del informe hasta que las dos llamadas estén esperándola: las dos ya
    // pasaron la validación previa y solo el bloqueo con revalidación puede separarlas.
    const retenedor = ds.createQueryRunner();
    await retenedor.connect();
    await retenedor.startTransaction();
    let respuestas: request.Response[];
    try {
      await retenedor.query(
        `SELECT id FROM seguimiento.informes_entregados WHERE id = $1 FOR UPDATE`,
        [f.informeId],
      );
      const llamadas = Promise.all([
        pronunciar(f, { pronunciamiento: 'APROBADO' }),
        pronunciar(f, { pronunciamiento: 'CIERRE_DEFINITIVO' }),
      ]);
      let esperando = 0;
      for (let i = 0; i < 100 && esperando < 2; i += 1) {
        await new Promise((r) => setTimeout(r, 100));
        const [{ n }] = await ds.query(
          `SELECT count(*)::int AS n FROM pg_stat_activity
            WHERE datname = current_database() AND wait_event_type = 'Lock'
              AND query LIKE '%seguimiento.informes_entregados%'`,
        );
        esperando = n;
      }
      await retenedor.commitTransaction();
      respuestas = await llamadas;
      expect(esperando).toBe(2);
    } finally {
      if (retenedor.isTransactionActive) await retenedor.rollbackTransaction();
      await retenedor.release();
    }

    expect(respuestas.map((r) => r.status).sort()).toEqual([200, 409]);
    const rechazada = respuestas.find((r) => r.status === 409);
    const aceptada = respuestas.find((r) => r.status === 200);
    expect(rechazada?.body.message).toBe(YA_PRONUNCIADO);
    const guardado = aceptada?.body.data.pronunciamiento;
    expect((await informeDe(f.informeId)).pronunciamiento).toBe(guardado);
    expect((await hitosDe(f.protocoloId))[0].estado).toBe(guardado);
    expect(sendHtml).toHaveBeenCalledTimes(1);
  }, 30_000);

  it.each([
    ['reunión no realizada', 2, 'PROGRAMADA', NO_REALIZADA],
    ['convocatoria CANCELADA', -1, 'CANCELADA', CANCELADA],
  ])('%s → 409 sin cambios', async (_caso, dias, estado, mensaje) => {
    const f = await crear(dias, estado);

    const res = await pronunciar(f, { pronunciamiento: 'APROBADO' });

    expect(res.status).toBe(409);
    expect(res.body.message).toBe(mensaje);
    await expectSinCambios(f);
  });

  it('convocatoria inexistente, ítem de otra convocatoria, ítem PROTOCOLO e ítem inexistente → 404', async () => {
    const f = await crear();
    const otra = await crear();
    const [version] = await ds.query(
      `SELECT id, protocolo_id FROM public.versiones_protocolo ORDER BY id LIMIT 1`,
    );
    const [itemProtocolo] = await ds.query(
      `INSERT INTO evaluacion.convocatoria_protocolos
         (convocatoria_id, protocolo_id, version_id, orden, fecha_plazo_normativo, item_tipo)
       VALUES ($1, $2, $3, 2, NOW(), 'PROTOCOLO') RETURNING id`,
      [f.convocatoriaId, version.protocolo_id, version.id],
    );
    const casos: Array<[Fixture, string]> = [
      [{ ...f, convocatoriaId: randomUUID() }, 'Convocatoria no encontrada.'],
      [{ ...f, itemId: otra.itemId }, NO_AGENDADO],
      [{ ...f, itemId: itemProtocolo.id }, NO_AGENDADO],
      [{ ...f, itemId: randomUUID() }, NO_AGENDADO],
    ];

    for (const [caso, mensaje] of casos) {
      const res = await pronunciar(caso, { pronunciamiento: 'APROBADO' });
      expect(res.status).toBe(404);
      expect(res.body.message).toBe(mensaje);
    }
    await expectSinCambios(f);
    await expectSinCambios(otra);
  });

  it.each([
    ['valor no admitido', { pronunciamiento: 'NO_APROBADO' }],
    [
      'estado del hito que no es pronunciamiento',
      { pronunciamiento: 'VENCIDO' },
    ],
    ['sin pronunciamiento', {}],
    ['propiedad extra', { pronunciamiento: 'APROBADO', plazo: 90 }],
  ])('cuerpo inválido (%s) → 400', async (_caso, body) => {
    const f = await crear();

    const res = await pronunciar(f, body);

    expect(res.status).toBe(400);
    await expectSinCambios(f);
  });

  it.each(['EVA', 'INV', 'PRE'])(
    '%s (sin PLENO_RESULTADO_REGISTRAR) → 403',
    async (key) => {
      const f = await crear();

      const res = await pronunciar(
        f,
        { pronunciamiento: 'APROBADO' },
        tokens[key],
      );

      expect(res.status).toBe(403);
      await expectSinCambios(f);
    },
  );

  it.each([
    ['APROBADO', 'Aprobado', undefined],
    ['OBSERVADO', 'Observado', 'Falta el cronograma.'],
    ['CIERRE_DEFINITIVO', 'Cierre definitivo', 'El estudio no inició.'],
  ])(
    'correo de %s: uno al investigador principal, con la fecha límite solo en OBSERVADO; la auditoría guarda las observaciones',
    async (pronunciamiento, etiqueta, observaciones) => {
      const f = await crear();

      const res = await pronunciar(f, {
        pronunciamiento,
        ...(observaciones ? { observaciones } : {}),
      });

      expect(res.status).toBe(200);
      expect(sendHtml).toHaveBeenCalledTimes(1);
      const [destino, asunto, html] = sendHtml.mock.calls[0];
      expect(destino).toBe(`INV${EMAIL_DOMAIN}`);
      expect(asunto).toContain(f.codigo);
      expect(html).toContain(f.codigo);
      expect(html).toContain('Informe de inicio de actividades');
      expect(html).toContain(etiqueta);
      if (observaciones) expect(html).toContain(observaciones);
      else expect(html).not.toContain('Observaciones');
      const [anio, mes, dia] = res.body.data.fechaVencimiento.split('-');
      const fecha = `${dia}/${mes}/${anio}`;
      if (pronunciamiento === 'OBSERVADO') expect(html).toContain(fecha);
      else expect(html).not.toContain(fecha);

      expect(createLog).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'FOLLOW_UP_VERDICT_RECORDED',
          newData: expect.objectContaining({
            informeEntregadoId: f.informeId,
            pronunciamiento,
            observaciones: observaciones ?? null,
          }),
        }),
      );
    },
  );

  /** Informe del hito tal como lo ve el investigador en su agenda. */
  async function informeEnAgenda(f: Fixture): Promise<any> {
    const res = await agenda(f);
    expect(res.status).toBe(200);
    return res.body.data.hitos.find((h: any) => h.id === f.hitoId).informe;
  }

  it.each(['APROBADO', 'OBSERVADO', 'CIERRE_DEFINITIVO'])(
    'SG09b: %s con observaciones → quedan guardadas sin espacios sobrantes y salen en la agenda',
    async (pronunciamiento) => {
      const f = await crear();
      const texto = 'Falta el cronograma.\nAdjuntar el <b>Anexo 17</b>.';

      const res = await pronunciar(f, {
        pronunciamiento,
        observaciones: `  ${texto}\n `,
      });

      expect(res.status).toBe(200);
      expect(await informeDe(f.informeId)).toEqual({
        pronunciamiento,
        observaciones_pleno: texto,
        fecha_de_la_base: true,
      });
      expect(await informeEnAgenda(f)).toMatchObject({
        id: f.informeId,
        pronunciamiento,
        observacionesPleno: texto,
      });
    },
  );

  it.each([
    ['sin el campo', {}],
    ['vacías', { observaciones: '' }],
    ['solo espacios', { observaciones: ' \n ' }],
  ])(
    'SG09b: observaciones %s → null en la base y en la agenda',
    async (_caso, body) => {
      const f = await crear();
      expect((await informeEnAgenda(f)).observacionesPleno).toBeNull();

      const res = await pronunciar(f, {
        pronunciamiento: 'OBSERVADO',
        ...body,
      });

      expect(res.status).toBe(200);
      expect((await informeDe(f.informeId)).observaciones_pleno).toBeNull();
      const informe = await informeEnAgenda(f);
      expect(informe.pronunciamiento).toBe('OBSERVADO');
      expect(informe.observacionesPleno).toBeNull();
    },
  );

  it('SG09b: un segundo pronunciamiento (409) no cambia las observaciones; el informe corregido sale sin ellas y el observado las conserva', async () => {
    const f = await crear();
    const body = { pronunciamiento: 'OBSERVADO', observaciones: 'Primera.' };
    expect((await pronunciar(f, body)).status).toBe(200);

    const segundo = await pronunciar(f, { ...body, observaciones: 'Segunda.' });
    expect(segundo.status).toBe(409);
    expect((await informeEnAgenda(f)).observacionesPleno).toBe('Primera.');

    const nuevo = await subirInforme(f);
    expect(nuevo.status).toBe(201);
    expect(await informeEnAgenda(f)).toMatchObject({
      id: nuevo.body.data.id,
      observacionesPleno: null,
    });
    expect((await informeDe(f.informeId)).observaciones_pleno).toBe('Primera.');
  });

  it('SG09b: GET /evaluations/meetings/:id trae el convocatoriaProtocoloId real de cada ítem y el del informe sirve para el PATCH', async () => {
    const f = await crear();
    const [version] = await ds.query(
      `SELECT id, protocolo_id FROM public.versiones_protocolo ORDER BY id LIMIT 1`,
    );
    const [itemProtocolo] = await ds.query(
      `INSERT INTO evaluacion.convocatoria_protocolos
         (convocatoria_id, protocolo_id, version_id, orden, fecha_plazo_normativo, item_tipo)
       VALUES ($1, $2, $3, 2, NOW(), 'PROTOCOLO') RETURNING id`,
      [f.convocatoriaId, version.protocolo_id, version.id],
    );

    const detalle = await api()
      .get(`/api/evaluations/meetings/${f.convocatoriaId}`)
      .set('Authorization', `Bearer ${tokens.SEC}`);

    expect(detalle.status).toBe(200);
    // MeetingsController ya devuelve { data, statusCode, message }: el interceptor lo envuelve.
    const items: any[] = detalle.body.data.data.protocols;
    expect(items.map((i) => [i.itemTipo, i.convocatoriaProtocoloId])).toEqual([
      ['INFORME_SEGUIMIENTO', f.itemId],
      ['PROTOCOLO', itemProtocolo.id],
    ]);

    const res = await pronunciar(
      { ...f, itemId: items[0].convocatoriaProtocoloId },
      { pronunciamiento: 'APROBADO' },
    );
    expect(res.status).toBe(200);
    expect(res.body.data.informeEntregadoId).toBe(f.informeId);
  });

  describe('SG09c: pronunciamiento, fechaPronunciamiento y observacionesPleno en GET /meetings/:id', () => {
    it('ítem INFORME_SEGUIMIENTO sin pronunciamiento → tres campos null', async () => {
      const f = await crear();
      const res = await api()
        .get(`/api/evaluations/meetings/${f.convocatoriaId}`)
        .set('Authorization', `Bearer ${tokens.SEC}`);
      expect(res.status).toBe(200);
      const item = res.body.data.data.protocols.find(
        (p: any) => p.itemTipo === 'INFORME_SEGUIMIENTO',
      );
      expect(item).toBeDefined();
      expect(item.pronunciamiento).toBeNull();
      expect(item.fechaPronunciamiento).toBeNull();
      expect(item.observacionesPleno).toBeNull();
    });

    it('ítem INFORME_SEGUIMIENTO tras PATCH OBSERVADO con observaciones → tres campos con valor', async () => {
      const f = await crear();
      const obs = 'Se requiere corrección del formulario de consentimiento.';
      const patch = await pronunciar(f, {
        pronunciamiento: 'OBSERVADO',
        observaciones: obs,
      });
      expect(patch.status).toBe(200);

      const res = await api()
        .get(`/api/evaluations/meetings/${f.convocatoriaId}`)
        .set('Authorization', `Bearer ${tokens.SEC}`);
      expect(res.status).toBe(200);
      const item = res.body.data.data.protocols.find(
        (p: any) => p.itemTipo === 'INFORME_SEGUIMIENTO',
      );
      expect(item).toBeDefined();
      expect(item.pronunciamiento).toBe('OBSERVADO');
      expect(typeof item.fechaPronunciamiento).toBe('string');
      expect(item.observacionesPleno).toBe(obs);
    });

    it('ítem PROTOCOLO en la misma convocatoria → tres campos null', async () => {
      const f = await crear();
      const [version] = await ds.query(
        `SELECT id, protocolo_id FROM public.versiones_protocolo ORDER BY id LIMIT 1`,
      );
      await ds.query(
        `INSERT INTO evaluacion.convocatoria_protocolos
           (convocatoria_id, protocolo_id, version_id, orden, fecha_plazo_normativo, item_tipo)
         VALUES ($1, $2, $3, 2, NOW(), 'PROTOCOLO')`,
        [f.convocatoriaId, version.protocolo_id, version.id],
      );
      const res = await api()
        .get(`/api/evaluations/meetings/${f.convocatoriaId}`)
        .set('Authorization', `Bearer ${tokens.SEC}`);
      expect(res.status).toBe(200);
      const proto = res.body.data.data.protocols.find(
        (p: any) => p.itemTipo === 'PROTOCOLO',
      );
      expect(proto).toBeDefined();
      expect(proto.pronunciamiento).toBeNull();
      expect(proto.fechaPronunciamiento).toBeNull();
      expect(proto.observacionesPleno).toBeNull();
    });
  });

  describe('SG09b: migración 2000000000014 (transacción con ROLLBACK)', () => {
    const migracion =
      new AddObservacionesPlenoToInformesEntregados2000000000014();
    const columna = (qr: QueryRunner) =>
      qr.query(
        `SELECT data_type, is_nullable FROM information_schema.columns
          WHERE table_schema = 'seguimiento' AND table_name = 'informes_entregados'
            AND column_name = 'observaciones_pleno'`,
      );

    async function enTransaccion(
      accion: (qr: QueryRunner) => Promise<void>,
    ): Promise<void> {
      const qr = ds.createQueryRunner();
      await qr.connect();
      await qr.startTransaction();
      try {
        // Las observaciones de las pruebas anteriores se vacían solo en esta transacción.
        await qr.query(
          `UPDATE seguimiento.informes_entregados SET observaciones_pleno = NULL`,
        );
        await accion(qr);
      } finally {
        await qr.rollbackTransaction();
        await qr.release();
      }
    }

    it('down() aborta si un informe tiene observaciones y la columna sigue con su valor', async () => {
      const f = await crear();
      await enTransaccion(async (qr) => {
        await qr.query(
          `UPDATE seguimiento.informes_entregados SET observaciones_pleno = 'Con datos.'
            WHERE id = $1`,
          [f.informeId],
        );
        await expect(migracion.down(qr)).rejects.toThrow(
          /SG09b: 1 informe\(s\) con observaciones del pleno/,
        );
        expect(await columna(qr)).toEqual([
          { data_type: 'text', is_nullable: 'YES' },
        ]);
      });
    });

    it('sin observaciones, down() quita la columna y up() la crea en NULL', async () => {
      const f = await crear();
      await enTransaccion(async (qr) => {
        await migracion.down(qr);
        expect(await columna(qr)).toEqual([]);
        await migracion.up(qr);
        expect(await columna(qr)).toEqual([
          { data_type: 'text', is_nullable: 'YES' },
        ]);
        const [fila] = await qr.query(
          `SELECT observaciones_pleno FROM seguimiento.informes_entregados WHERE id = $1`,
          [f.informeId],
        );
        expect(fila).toEqual({ observaciones_pleno: null });
      });
    });
  });

  it('migración 2000000000013: down() borra el parámetro y up() lo siembra en 30; un valor existente se conserva (ROLLBACK)', async () => {
    const migracion = new SeedPlazoObservacionesSeguimientoParam2000000000013();
    const qr = ds.createQueryRunner();
    await qr.connect();
    await qr.startTransaction();
    const leer = () =>
      qr.query(
        `SELECT valor, tipo_dato FROM sistema.parametros_sistema WHERE clave = $1`,
        [SP_PLAZO_OBSERVACIONES_SEGUIMIENTO],
      );
    try {
      await migracion.down(qr);
      expect(await leer()).toEqual([]);
      await migracion.up(qr);
      expect(await leer()).toEqual([{ valor: '30', tipo_dato: 'INTEGER' }]);
      await qr.query(
        `UPDATE sistema.parametros_sistema SET valor = '45' WHERE clave = $1`,
        [SP_PLAZO_OBSERVACIONES_SEGUIMIENTO],
      );
      await migracion.up(qr);
      expect(await leer()).toEqual([{ valor: '45', tipo_dato: 'INTEGER' }]);
    } finally {
      await qr.rollbackTransaction();
      await qr.release();
    }
  });

  it('SG09d: migración 2000000000016: up() pasa de 30 a 15 días calendario y down() lo revierte; un valor distinto no se toca (ROLLBACK)', async () => {
    const migracion =
      new PlazoObservacionesSeguimientoCalendario2000000000016();
    const qr = ds.createQueryRunner();
    await qr.connect();
    await qr.startTransaction();
    const fijar = (valor: string, descripcion: string) =>
      qr.query(
        `UPDATE sistema.parametros_sistema SET valor = $2, descripcion = $3 WHERE clave = $1`,
        [SP_PLAZO_OBSERVACIONES_SEGUIMIENTO, valor, descripcion],
      );
    const leer = async () => {
      const [fila] = await qr.query(
        `SELECT valor, descripcion FROM sistema.parametros_sistema WHERE clave = $1`,
        [SP_PLAZO_OBSERVACIONES_SEGUIMIENTO],
      );
      return fila;
    };
    const otros = () =>
      qr.query(
        `SELECT clave, valor, descripcion FROM sistema.parametros_sistema
          WHERE clave <> $1 ORDER BY clave`,
        [SP_PLAZO_OBSERVACIONES_SEGUIMIENTO],
      );
    try {
      const otrosAntes = await otros();
      await fijar('30', 'anterior');
      await migracion.up(qr);
      expect(await leer()).toEqual({
        valor: '15',
        descripcion: expect.stringContaining('días calendario'),
      });
      await migracion.down(qr);
      expect(await leer()).toEqual({
        valor: '30',
        descripcion: expect.stringContaining('días hábiles'),
      });

      await fijar('45', 'elegido por el comité');
      const elegido = { valor: '45', descripcion: 'elegido por el comité' };
      await migracion.up(qr);
      expect(await leer()).toEqual(elegido);
      await migracion.down(qr);
      expect(await leer()).toEqual(elegido);
      expect(await otros()).toEqual(otrosAntes);
    } finally {
      await qr.rollbackTransaction();
      await qr.release();
    }
  });
});
