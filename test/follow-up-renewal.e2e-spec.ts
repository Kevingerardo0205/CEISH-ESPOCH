/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */

/**
 * TSK-016-SG14 (spec-003 RF-16.1 v1.7.54, decisiones 124 a 128).
 * POST /api/follow-up/protocols/:id/renewal-request — el investigador principal registra la
 * solicitud de renovación subiendo la clave del Anexo 25 ya almacenado. Esta suite cubre solo los
 * casos listados para la primera fase de SG14: ventana, informes al día y guardia de rol/token.
 * Fases 2c/2d (pronunciamiento del pleno y cron de vencimiento) irán en archivos aparte. Solo
 * ceish_test_db.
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
import { IEmailServicePort } from '../src/modules/notifications/domain/ports/email.service.port';
import { AuditService } from '../src/modules/audit/application/services/audit.service';
import { IStorageService } from '../src/shared/storage/domain/ports/storage.service.port';

const PREFIX = 'ZZ_TEST_SG14_';
const EMAIL_DOMAIN = '@e2e-sg14.test';
const TIPO_IO = 5;
const ESTADO_APROBADO = 17;

interface Escenario {
  protocoloId: number;
  versionId: number;
  clave: string;
}

describe('SG14 — POST /api/follow-up/protocols/:id/renewal-request (ceish_test_db)', () => {
  let app: INestApplication;
  let ds: DataSource;

  let dueñoToken: string;
  let otroInvToken: string;
  let secretariaToken: string;
  let dueñoId: number;
  let otroInvId: number;

  const api = () => request(app.getHttpServer());
  const ruta = (protocolId: number) =>
    `/api/follow-up/protocols/${protocolId}/renewal-request`;
  const mensaje = (res: request.Response): string =>
    String(res.body?.message ?? res.body?.data?.message ?? '');

  async function cleanup(): Promise<void> {
    const porProtocolo = `protocolo_id IN (SELECT id FROM public.protocolos WHERE titulo LIKE $1)`;
    await ds.query(
      `DELETE FROM seguimiento.solicitudes_renovacion WHERE ${porProtocolo}`,
      [`${PREFIX}%`],
    );
    await ds.query(
      `DELETE FROM seguimiento.informes_entregados WHERE ${porProtocolo}`,
      [`${PREFIX}%`],
    );
    await ds.query(
      `DELETE FROM seguimiento.agenda_entregables WHERE ${porProtocolo}`,
      [`${PREFIX}%`],
    );
    await ds.query(
      `DELETE FROM resolucion.resoluciones WHERE ${porProtocolo}`,
      [`${PREFIX}%`],
    );
    await ds.query(
      `UPDATE public.protocolos SET version_actual_id = NULL WHERE titulo LIKE $1`,
      [`${PREFIX}%`],
    );
    await ds.query(
      `DELETE FROM public.versiones_protocolo WHERE ${porProtocolo}`,
      [`${PREFIX}%`],
    );
    await ds.query(`DELETE FROM public.protocolos WHERE titulo LIKE $1`, [
      `${PREFIX}%`,
    ]);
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

  /**
   * Crea un protocolo APROBADO del investigador dado con su versión actual y una resolución con
   * `fecha_vencimiento_aprobacion = CURRENT_DATE + offsetDias`. La clave del Anexo 25 que devuelve
   * ya está pre-emitida: la «subida real» a GCS la simula el doble de IStorageService.
   */
  async function crearProtocoloYVersion(
    sufijo: string,
    investigadorId: number,
    offsetDias: number,
  ): Promise<Escenario> {
    const titulo = `${PREFIX}${sufijo}`;
    const [p] = await ds.query(
      `INSERT INTO public.protocolos
         (titulo, investigador_principal_id, tipo_estudio_id, estado_id, version,
          nivel_riesgo_confirmado, fecha_aprobacion)
       VALUES ($1, $2, $3, $4, 1, true, CURRENT_DATE - INTERVAL '1 day') RETURNING id`,
      [titulo, investigadorId, TIPO_IO, ESTADO_APROBADO],
    );
    const protocoloId = p.id as number;

    const [v] = await ds.query(
      `INSERT INTO public.versiones_protocolo (protocolo_id, numero_version, estado_id)
       VALUES ($1, 1, $2) RETURNING id`,
      [protocoloId, ESTADO_APROBADO],
    );
    const versionId = v.id as number;

    await ds.query(
      `UPDATE public.protocolos SET version_actual_id = $1 WHERE id = $2`,
      [versionId, protocoloId],
    );

    await ds.query(
      `INSERT INTO resolucion.resoluciones
         (protocolo_id, version_id, vigencia_aprobacion_anios,
          fecha_vencimiento_aprobacion)
       VALUES ($1, $2, 1, (CURRENT_DATE + ($3::int) * INTERVAL '1 day')::date)`,
      [protocoloId, versionId, offsetDias],
    );

    const clave = `protocols/${protocoloId}/renewal/${randomUUID()}.pdf`;
    return { protocoloId, versionId, clave };
  }

  async function crearHito(
    protocoloId: number,
    tipo: string,
    secuencia: number,
    estado: string,
    offsetDiasVencimiento = 30,
  ): Promise<number> {
    const [row] = await ds.query(
      `INSERT INTO seguimiento.agenda_entregables
         (protocolo_id, tipo_hito, numero_secuencia, fecha_vencimiento, estado)
       VALUES ($1, $2, $3, (CURRENT_DATE + ($4::int) * INTERVAL '1 day')::date, $5) RETURNING id`,
      [protocoloId, tipo, secuencia, offsetDiasVencimiento, estado],
    );
    return row.id as number;
  }

  async function solicitudesDe(protocoloId: number): Promise<
    Array<{
      id: number;
      estado: string;
      archivo_anexo25_clave: string;
      solicitada_por: number;
    }>
  > {
    return ds.query(
      `SELECT id, estado, archivo_anexo25_clave, solicitada_por
         FROM seguimiento.solicitudes_renovacion
        WHERE protocolo_id = $1
        ORDER BY id`,
      [protocoloId],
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
        getMetadata: jest.fn().mockResolvedValue({
          contentType: 'application/pdf',
          contentLength: 32,
        }),
        readRange: jest.fn().mockResolvedValue(Buffer.from('%PDF-')),
        deleteFile: jest.fn().mockResolvedValue(undefined),
        uploadFile: jest.fn().mockResolvedValue(undefined),
      })
      .compile();

    app = fix.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalInterceptors(new ResponseInterceptor());
    app.useGlobalPipes(new GlobalValidationPipe());
    await app.init();

    ds = app.get(DataSource);
    const [{ current_database }] = await ds.query('SELECT current_database()');
    if (!String(current_database).includes('test')) {
      throw new Error(
        `ABORT: DataSource conectado a '${current_database}'. Solo ceish_test_db.`,
      );
    }

    await cleanup();

    const password = `${randomBytes(18).toString('base64url')}Aa1!`;
    const hash = await bcrypt.hash(password, 10);

    const crearUsuario = async (
      key: string,
      cedula: string,
      rol: string,
    ): Promise<number> => {
      const [row] = await ds.query(
        `INSERT INTO catalogos.usuarios
           (cedula, nombres_completos, email_institucional, password_hash, activo, email_verificado)
         VALUES ($1, $2, $3, $4, true, true) RETURNING id`,
        [
          cedula,
          `${PREFIX}${key}`,
          `${key.toLowerCase()}${EMAIL_DOMAIN}`,
          hash,
        ],
      );
      await ds.query(
        `INSERT INTO catalogos.usuarios_roles (usuario_id, rol_id)
         SELECT $1, id FROM catalogos.roles WHERE codigo = $2`,
        [row.id as number, rol],
      );
      return row.id as number;
    };

    dueñoId = await crearUsuario('DUEÑO', 'ZZS14INV1', 'INVESTIGADOR');
    otroInvId = await crearUsuario('OTRO', 'ZZS14INV2', 'INVESTIGADOR');
    await crearUsuario('SECRETARIA', 'ZZS14SEC1', 'SECRETARIA');

    const login = async (key: string): Promise<string> => {
      const res = await api()
        .post('/api/auth/login')
        .send({ email: `${key.toLowerCase()}${EMAIL_DOMAIN}`, password });
      const token: unknown = res.body?.data?.access_token;
      if (res.status !== 201 || typeof token !== 'string') {
        throw new Error(`Login de ${key} falló con status ${res.status}`);
      }
      return token;
    };
    dueñoToken = await login('DUEÑO');
    otroInvToken = await login('OTRO');
    secretariaToken = await login('SECRETARIA');
  });

  afterAll(async () => {
    if (ds) {
      await cleanup();
      const [r] = await ds.query(
        `SELECT
           (SELECT count(*)::int FROM public.protocolos WHERE titulo LIKE $1) AS protocolos,
           (SELECT count(*)::int FROM catalogos.usuarios WHERE email_institucional LIKE $2) AS usuarios,
           (SELECT count(*)::int FROM seguimiento.solicitudes_renovacion sr
              JOIN public.protocolos p ON p.id = sr.protocolo_id WHERE p.titulo LIKE $1) AS solicitudes`,
        [`${PREFIX}%`, `%${EMAIL_DOMAIN}`],
      );
      expect(r).toEqual({ protocolos: 0, usuarios: 0, solicitudes: 0 });
    }
    await app?.close();
  });

  it('solicitud válida (vencimiento a 30 días) con informes al día → 201 con estado = SOLICITADA', async () => {
    const e = await crearProtocoloYVersion('valida', dueñoId, 30);
    await crearHito(e.protocoloId, 'INFORME_INICIO', 1, 'APROBADO', -5);
    await crearHito(e.protocoloId, 'INFORME_AVANCE', 1, 'PRESENTADO', -3);

    const res = await api()
      .post(ruta(e.protocoloId))
      .set('Authorization', `Bearer ${dueñoToken}`)
      .send({ archivoClave: e.clave });

    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      protocoloId: e.protocoloId,
      versionId: e.versionId,
      estado: 'SOLICITADA',
      archivoAnexo25Clave: e.clave,
      solicitadaPor: dueñoId,
    });
    expect(typeof res.body.data.id).toBe('number');
    expect(typeof res.body.data.fechaSolicitud).toBe('string');
    expect(typeof res.body.data.fechaVencimientoAprobacion).toBe('string');

    const filas = await solicitudesDe(e.protocoloId);
    expect(filas).toHaveLength(1);
    expect(filas[0]).toMatchObject({
      estado: 'SOLICITADA',
      archivo_anexo25_clave: e.clave,
      solicitada_por: dueñoId,
    });
  });

  it('informe VENCIDO → 409 sin fila en solicitudes_renovacion', async () => {
    const e = await crearProtocoloYVersion('vencido', dueñoId, 30);
    await crearHito(e.protocoloId, 'INFORME_AVANCE', 1, 'VENCIDO', -2);

    const res = await api()
      .post(ruta(e.protocoloId))
      .set('Authorization', `Bearer ${dueñoToken}`)
      .send({ archivoClave: e.clave });

    expect(res.status).toBe(409);
    expect(mensaje(res)).toBe(
      'No se puede solicitar la renovación: existen informes de seguimiento vencidos.',
    );
    expect(await solicitudesDe(e.protocoloId)).toHaveLength(0);
  });

  it('fuera de ventana (vencimiento a 61 días → la ventana aún no abre) → 409 sin inserción', async () => {
    const e = await crearProtocoloYVersion('antes', dueñoId, 61);

    const res = await api()
      .post(ruta(e.protocoloId))
      .set('Authorization', `Bearer ${dueñoToken}`)
      .send({ archivoClave: e.clave });

    expect(res.status).toBe(409);
    expect(mensaje(res)).toBe(
      'La solicitud de renovación solo se admite dentro de los 60 días calendario previos al vencimiento del aval.',
    );
    expect(await solicitudesDe(e.protocoloId)).toHaveLength(0);
  });

  it('fuera de ventana (vencimiento el día anterior) → 409 sin inserción', async () => {
    const e = await crearProtocoloYVersion('despues', dueñoId, -1);

    const res = await api()
      .post(ruta(e.protocoloId))
      .set('Authorization', `Bearer ${dueñoToken}`)
      .send({ archivoClave: e.clave });

    expect(res.status).toBe(409);
    expect(mensaje(res)).toBe(
      'La solicitud de renovación solo se admite dentro de los 60 días calendario previos al vencimiento del aval.',
    );
    expect(await solicitudesDe(e.protocoloId)).toHaveLength(0);
  });

  it('sin token → 401 sin tocar la base', async () => {
    const e = await crearProtocoloYVersion('401', dueñoId, 30);
    const res = await api()
      .post(ruta(e.protocoloId))
      .send({ archivoClave: e.clave });
    expect(res.status).toBe(401);
    expect(await solicitudesDe(e.protocoloId)).toHaveLength(0);
  });

  it('rol no autorizado (Secretaría) → 403 sin inserción', async () => {
    const e = await crearProtocoloYVersion('403-sec', dueñoId, 30);
    const res = await api()
      .post(ruta(e.protocoloId))
      .set('Authorization', `Bearer ${secretariaToken}`)
      .send({ archivoClave: e.clave });
    expect(res.status).toBe(403);
    expect(await solicitudesDe(e.protocoloId)).toHaveLength(0);
  });

  it('otro investigador (no es el IP del protocolo) → 403 con mensaje de IP', async () => {
    const e = await crearProtocoloYVersion('403-no-ip', dueñoId, 30);
    const res = await api()
      .post(ruta(e.protocoloId))
      .set('Authorization', `Bearer ${otroInvToken}`)
      .send({ archivoClave: e.clave });
    expect(res.status).toBe(403);
    expect(mensaje(res)).toBe(
      'Solo el investigador principal del protocolo puede registrar la solicitud de renovación.',
    );
    expect(await solicitudesDe(e.protocoloId)).toHaveLength(0);
    // Sanity: otro investigador existe
    expect(otroInvId).toBeGreaterThan(0);
  });
});
