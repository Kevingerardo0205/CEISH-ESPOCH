/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */

/**
 * TSK-016-SG14 (spec-003 RF-16.1/RF-16.3 v1.7.54, decisiones 124 a 131).
 * - POST /api/follow-up/protocols/:id/renewal-request — el investigador principal registra la
 *   solicitud de renovación subiendo la clave del Anexo 25 ya almacenado. Casos de ventana,
 *   informes al día y guardia de rol/token.
 * - PATCH /api/follow-up/protocols/:id/renewal-request/pronunciamiento — la Secretaría registra
 *   el pronunciamiento del pleno. Si APROBADO, se inserta una nueva fila en `resolucion.resoluciones`
 *   con `fecha_vencimiento_aprobacion = original + 1 año` y se genera la agenda del nuevo período
 *   (regla D5 v1.7.50). Si RECHAZADO, se registra el motivo.
 * - RF-16.4: `DeliverableExpirationService.expireProtocolsWithoutRenewal` pasa a
 *   VENCIDO_SIN_RENOVACION (22) los protocolos vencidos sin renovación aprobada y bloquea la subida
 *   de informes de seguimiento (409).
 * - RF-16.2 (v1.7.56, decisión 133): Sección III de la agenda del pleno — GET de la convocatoria y
 *   PDF con el ítem SOLICITUD_RENOVACION (fila insertada por SQL: el enganche aún no existe).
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
import * as fs from 'fs';
import * as path from 'path';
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
import { DeliverableExpirationService } from '../src/modules/follow-up/application/services/deliverable-expiration.service';
import { PdfGeneratorService } from '../src/shared/utils/pdf-generator.service';
import { MeetingPdfGeneratorAdapter } from '../src/modules/evaluations/infrastructure/adapters/meeting-pdf-generator.adapter';

const PREFIX = 'ZZ_TEST_SG14_';
const EMAIL_DOMAIN = '@e2e-sg14.test';
const TIPO_IO = 5;
const ESTADO_APROBADO = 17;
/** v1.7.56: prefijo de numero_convocatoria (varchar 20) de las convocatorias de prueba. */
const NUM_PREFIX = 'ZZS14R';
/**
 * v1.7.57 (TSK-016-SG14b): año lectivo dedicado de las convocatorias creadas por POST (número
 * NNN-2097); 2093 a 2096 ya los usan otras suites.
 */
const ANIO_SG14B = 2097;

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
  let secretariaId: number;

  const api = () => request(app.getHttpServer());
  const ruta = (protocolId: number) =>
    `/api/follow-up/protocols/${protocolId}/renewal-request`;
  const mensaje = (res: request.Response): string =>
    String(res.body?.message ?? res.body?.data?.message ?? '');

  async function cleanup(): Promise<void> {
    const porProtocolo = `protocolo_id IN (SELECT id FROM public.protocolos WHERE titulo LIKE $1)`;
    // v1.7.56: convocatorias de la Sección III (sus filas de convocatoria_protocolos caen en
    // cascada), por prefijo de número o por contener protocolos de prueba.
    // v1.7.57: antes que las solicitudes, porque convocatoria_protocolos.solicitud_renovacion_id
    // (migración 027) las referencia con RESTRICT; también las del año lectivo de SG14b.
    await ds.query(
      `DELETE FROM evaluacion.convocatorias WHERE numero_convocatoria LIKE $2
          OR anio_lectivo = $3
          OR id IN (SELECT cp.convocatoria_id FROM evaluacion.convocatoria_protocolos cp
                     WHERE cp.${porProtocolo})`,
      [`${PREFIX}%`, `${NUM_PREFIX}%`, ANIO_SG14B],
    );
    await ds.query(
      `DELETE FROM evaluacion.secuencias_convocatoria WHERE anio_lectivo = $1`,
      [ANIO_SG14B],
    );
    // Sus prórrogas (migración 026) caen en cascada.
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
   * v1.7.58 (TSK-016-SG14c, decisión 145): la resolución lleva `duracion_proyecto_meses = 24`
   * por defecto, porque la solicitud exige más de 12 meses; las pruebas del cron que necesitan
   * 12 o NULL lo fijan explícitamente.
   */
  async function crearProtocoloYVersion(
    sufijo: string,
    investigadorId: number,
    offsetDias: number,
    duracionMeses: number | null = 24,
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
          fecha_vencimiento_aprobacion, duracion_proyecto_meses)
       VALUES ($1, $2, 1, (CURRENT_DATE + ($3::int) * INTERVAL '1 day')::date, $4)`,
      [protocoloId, versionId, offsetDias, duracionMeses],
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

  /** v1.7.58 (TSK-016-SG14c, decisión 147): `GET …/renewal-request` → `data.solicitud`. */
  async function estadoSolicitud(
    protocoloId: number,
    token: string = dueñoToken,
  ): Promise<Record<string, unknown> | null> {
    const res = await api()
      .get(ruta(protocoloId))
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    return (res.body?.data?.solicitud ?? null) as Record<
      string,
      unknown
    > | null;
  }

  /** v1.7.58 (decisión 141): correos de «solicitud no registrada» al IP para el protocolo. */
  const correosInformesVencidos = (protocoloId: number): string[] => {
    const email: { sendHtml: jest.Mock } = app.get(IEmailServicePort);
    return (email.sendHtml.mock.calls as Array<[string, string, string]>)
      .filter(
        ([destino, asunto]) =>
          destino === `dueño${EMAIL_DOMAIN}` &&
          asunto ===
            `CEISH: Solicitud de renovación no registrada — Protocolo #${protocoloId}`,
      )
      .map(([, , html]) => html);
  };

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
    secretariaId = await crearUsuario('SECRETARIA', 'ZZS14SEC1', 'SECRETARIA');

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
              JOIN public.protocolos p ON p.id = sr.protocolo_id WHERE p.titulo LIKE $1) AS solicitudes,
           (SELECT count(*)::int FROM evaluacion.convocatorias
              WHERE numero_convocatoria LIKE $3) AS convocatorias`,
        [`${PREFIX}%`, `%${EMAIL_DOMAIN}`, `${NUM_PREFIX}%`],
      );
      expect(r).toEqual({
        protocolos: 0,
        usuarios: 0,
        solicitudes: 0,
        convocatorias: 0,
      });
      // v1.7.57: residuos de SG14b (convocatorias del año dedicado y prórrogas huérfanas).
      const [r2] = await ds.query(
        `SELECT
           (SELECT count(*)::int FROM evaluacion.convocatorias WHERE anio_lectivo = $1) AS convocatorias,
           (SELECT count(*)::int FROM seguimiento.prorrogas_renovacion pr
              WHERE NOT EXISTS (SELECT 1 FROM seguimiento.solicitudes_renovacion sr
                                 WHERE sr.id = pr.solicitud_renovacion_id)) AS prorrogas`,
        [ANIO_SG14B],
      );
      expect(r2).toEqual({ convocatorias: 0, prorrogas: 0 });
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
    // v1.7.58 (TSK-016-SG14c, decisión 141): un correo al IP con el informe vencido.
    const correos = correosInformesVencidos(e.protocoloId);
    expect(correos).toHaveLength(1);
    expect(correos[0]).toContain('Informe periódico de avance n.º 1');
  });

  it('v1.7.58: duración de 12 meses → 409 sin fila y sin correo; NULL → 409 (decisión 145)', async () => {
    const doce = await crearProtocoloYVersion('duracion-12', dueñoId, 30, 12);
    const res = await api()
      .post(ruta(doce.protocoloId))
      .set('Authorization', `Bearer ${dueñoToken}`)
      .send({ archivoClave: doce.clave });
    expect(res.status).toBe(409);
    expect(mensaje(res)).toBe(
      'La renovación del aval solo aplica a protocolos con una duración mayor a 12 meses.',
    );
    expect(await solicitudesDe(doce.protocoloId)).toHaveLength(0);
    expect(correosInformesVencidos(doce.protocoloId)).toHaveLength(0);

    const sinDuracion = await crearProtocoloYVersion(
      'duracion-null',
      dueñoId,
      30,
      null,
    );
    const resNull = await api()
      .post(ruta(sinDuracion.protocoloId))
      .set('Authorization', `Bearer ${dueñoToken}`)
      .send({ archivoClave: sinDuracion.clave });
    expect(resNull.status).toBe(409);
    expect(await solicitudesDe(sinDuracion.protocoloId)).toHaveLength(0);

    const trece = await crearProtocoloYVersion('duracion-13', dueñoId, 30, 13);
    const resTrece = await api()
      .post(ruta(trece.protocoloId))
      .set('Authorization', `Bearer ${dueñoToken}`)
      .send({ archivoClave: trece.clave });
    expect(resTrece.status).toBe(201);
  });

  it('v1.7.58: GET renewal-request → null sin solicitudes, SOLICITADA tras el POST; ajeno 404, Secretaría 200, sin token 401 (decisión 147)', async () => {
    const e = await crearProtocoloYVersion('get-estado', dueñoId, 30);

    expect(await estadoSolicitud(e.protocoloId)).toBeNull();

    const post = await api()
      .post(ruta(e.protocoloId))
      .set('Authorization', `Bearer ${dueñoToken}`)
      .send({ archivoClave: e.clave });
    expect(post.status).toBe(201);

    const propia = await estadoSolicitud(e.protocoloId);
    expect(propia).toMatchObject({
      id: post.body.data.id,
      protocoloId: e.protocoloId,
      versionId: e.versionId,
      estado: 'SOLICITADA',
      fechaVencimientoAprobacion: post.body.data.fechaVencimientoAprobacion,
      fechaVencimientoEfectiva: post.body.data.fechaVencimientoAprobacion,
      archivoAnexo25Clave: e.clave,
      convocatoriaId: null,
      numeroConvocatoria: null,
      pronunciamientoMotivo: null,
      prorrogas: [],
    });

    // Un segundo POST se rechaza: el frontend lo evita leyendo este GET.
    const duplicado = await api()
      .post(ruta(e.protocoloId))
      .set('Authorization', `Bearer ${dueñoToken}`)
      .send({ archivoClave: e.clave });
    expect(duplicado.status).toBe(409);

    expect(await estadoSolicitud(e.protocoloId, secretariaToken)).toMatchObject(
      { id: post.body.data.id, estado: 'SOLICITADA' },
    );

    const ajeno = await api()
      .get(ruta(e.protocoloId))
      .set('Authorization', `Bearer ${otroInvToken}`);
    expect(ajeno.status).toBe(404);
    expect(mensaje(ajeno)).toBe('Protocolo no encontrado.');

    const sinToken = await api().get(ruta(e.protocoloId));
    expect(sinToken.status).toBe(401);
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

  describe('PATCH pronunciamiento (RF-16.3)', () => {
    const rutaPron = (protocolId: number) =>
      `/api/follow-up/protocols/${protocolId}/renewal-request/pronunciamiento`;

    /**
     * Prepara el escenario completo para el pronunciamiento: protocolo, versión, resolución con
     * `fecha_vencimiento_aprobacion = CURRENT_DATE + offsetDias`, solicitud EN_PLENO del IP.
     */
    async function escenarioEnPleno(
      sufijo: string,
      offsetDias: number,
    ): Promise<
      Escenario & { solicitudId: number; vencimientoOriginal: string }
    > {
      const e = await crearProtocoloYVersion(sufijo, dueñoId, offsetDias);
      const [{ fecha_vencimiento_aprobacion }] = await ds.query(
        `SELECT to_char(fecha_vencimiento_aprobacion, 'YYYY-MM-DD') AS fecha_vencimiento_aprobacion
           FROM resolucion.resoluciones WHERE protocolo_id = $1`,
        [e.protocoloId],
      );
      const [{ id }] = await ds.query(
        `INSERT INTO seguimiento.solicitudes_renovacion
           (protocolo_id, version_id, solicitada_por, archivo_anexo25_clave,
            estado, fecha_vencimiento_aprobacion)
         VALUES ($1, $2, $3, $4, 'EN_PLENO', $5::date) RETURNING id`,
        [
          e.protocoloId,
          e.versionId,
          dueñoId,
          e.clave,
          fecha_vencimiento_aprobacion,
        ],
      );
      return {
        ...e,
        solicitudId: Number(id),
        vencimientoOriginal: fecha_vencimiento_aprobacion,
      };
    }

    async function resolucionesDe(
      protocoloId: number,
    ): Promise<
      Array<{ id: number; fecha_vencimiento_aprobacion: string | null }>
    > {
      return ds.query(
        `SELECT id, to_char(fecha_vencimiento_aprobacion, 'YYYY-MM-DD') AS fecha_vencimiento_aprobacion
           FROM resolucion.resoluciones WHERE protocolo_id = $1 ORDER BY id`,
        [protocoloId],
      );
    }

    async function agendaDe(
      protocoloId: number,
    ): Promise<Array<{ tipo_hito: string; fecha_vencimiento: string }>> {
      return ds.query(
        `SELECT tipo_hito, to_char(fecha_vencimiento, 'YYYY-MM-DD') AS fecha_vencimiento
           FROM seguimiento.agenda_entregables
          WHERE protocolo_id = $1 ORDER BY fecha_vencimiento, tipo_hito`,
        [protocoloId],
      );
    }

    it('APROBADO extiende el vencimiento 1 año y genera la agenda del nuevo período (regla D5)', async () => {
      const e = await escenarioEnPleno('pron-aprob', 30);

      const res = await api()
        .patch(rutaPron(e.protocoloId))
        .set('Authorization', `Bearer ${secretariaToken}`)
        .send({ pronunciamiento: 'APROBADO' });

      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({
        protocoloId: e.protocoloId,
        versionId: e.versionId,
        estado: 'APROBADA',
        pronunciamiento: 'APROBADO',
      });
      expect(typeof res.body.data.nuevaResolucionId).toBe('number');
      expect(typeof res.body.data.nuevaFechaVencimientoAprobacion).toBe(
        'string',
      );

      const [fila] = await ds.query(
        `SELECT estado,
                to_char(fecha_pronunciamiento, 'YYYY-MM-DD') AS fecha_pronunciamiento,
                pronunciada_por, pronunciamiento_motivo
           FROM seguimiento.solicitudes_renovacion WHERE id = $1`,
        [e.solicitudId],
      );
      expect(fila.estado).toBe('APROBADA');
      expect(fila.fecha_pronunciamiento).toBeTruthy();
      expect(fila.pronunciamiento_motivo).toBeNull();

      const resoluciones = await resolucionesDe(e.protocoloId);
      expect(resoluciones).toHaveLength(2);
      const original = resoluciones[0];
      const nueva = resoluciones[1];
      expect(original.fecha_vencimiento_aprobacion).toBe(e.vencimientoOriginal);
      // La nueva fila nace con `fecha_vencimiento_aprobacion = original + 1 año`
      // (ajustado para 29/02 por `addCalendarYears`).
      const [{ calculada }] = await ds.query(
        `SELECT to_char(
            CASE
              WHEN to_char($1::date, 'MM-DD') = '02-29'
                   AND NOT (EXTRACT(YEAR FROM $1::date) + 1)::int % 4 = 0
              THEN ($1::date + INTERVAL '1 year' - INTERVAL '1 day')::date
              ELSE ($1::date + INTERVAL '1 year')::date
            END, 'YYYY-MM-DD') AS calculada`,
        [e.vencimientoOriginal],
      );
      expect(nueva.fecha_vencimiento_aprobacion).toBe(calculada);
      expect(res.body.data.nuevaFechaVencimientoAprobacion).toBe(calculada);

      const agenda = await agendaDe(e.protocoloId);
      // Regla D5: no se repite INFORME_INICIO; hay INFORME_AVANCE y INFORME_FINAL.
      const tipos = agenda.map((r) => r.tipo_hito);
      expect(tipos).not.toContain('INFORME_INICIO');
      expect(tipos).toContain('INFORME_FINAL');
      expect(
        tipos.filter((t) => t === 'INFORME_AVANCE').length,
      ).toBeGreaterThanOrEqual(1);
      const final = agenda.find((r) => r.tipo_hito === 'INFORME_FINAL');
      // INFORME_FINAL 60 días tras el nuevo vencimiento.
      const [{ esperado_final }] = await ds.query(
        `SELECT to_char(($1::date + INTERVAL '60 days')::date, 'YYYY-MM-DD') AS esperado_final`,
        [calculada],
      );
      expect(final?.fecha_vencimiento).toBe(esperado_final);
    });

    it('RECHAZADO con motivo marca RECHAZADA y no crea agenda nueva', async () => {
      const e = await escenarioEnPleno('pron-rech', 30);

      const res = await api()
        .patch(rutaPron(e.protocoloId))
        .set('Authorization', `Bearer ${secretariaToken}`)
        .send({
          pronunciamiento: 'RECHAZADO',
          motivo: 'El plan de trabajo no justifica la extensión.',
        });

      expect(res.status).toBe(200);
      expect(res.body.data.estado).toBe('RECHAZADA');
      expect(res.body.data.pronunciamiento).toBe('RECHAZADO');
      expect(res.body.data.pronunciamientoMotivo).toBe(
        'El plan de trabajo no justifica la extensión.',
      );
      // Al rechazar no hay nueva resolución ni nueva agenda: la clave queda undefined (y se
      // omite al serializar JSON).
      expect(res.body.data.nuevaResolucionId ?? null).toBeNull();
      expect(res.body.data.nuevaFechaVencimientoAprobacion ?? null).toBeNull();

      const [fila] = await ds.query(
        `SELECT estado, pronunciamiento_motivo
           FROM seguimiento.solicitudes_renovacion WHERE id = $1`,
        [e.solicitudId],
      );
      expect(fila.estado).toBe('RECHAZADA');
      expect(fila.pronunciamiento_motivo).toBe(
        'El plan de trabajo no justifica la extensión.',
      );
      expect(await resolucionesDe(e.protocoloId)).toHaveLength(1);
      expect(await agendaDe(e.protocoloId)).toHaveLength(0);
    });

    it('RECHAZADO sin motivo → 400 por validación del DTO', async () => {
      const e = await escenarioEnPleno('pron-rech-sin-motivo', 30);

      const res = await api()
        .patch(rutaPron(e.protocoloId))
        .set('Authorization', `Bearer ${secretariaToken}`)
        .send({ pronunciamiento: 'RECHAZADO' });

      expect(res.status).toBe(400);
      const [fila] = await ds.query(
        `SELECT estado FROM seguimiento.solicitudes_renovacion WHERE id = $1`,
        [e.solicitudId],
      );
      expect(fila.estado).toBe('EN_PLENO');
    });

    it('pronunciamiento repetido → 409 sin modificar la solicitud ya APROBADA', async () => {
      const e = await escenarioEnPleno('pron-repetido', 30);

      const ok = await api()
        .patch(rutaPron(e.protocoloId))
        .set('Authorization', `Bearer ${secretariaToken}`)
        .send({ pronunciamiento: 'APROBADO' });
      expect(ok.status).toBe(200);

      const dup = await api()
        .patch(rutaPron(e.protocoloId))
        .set('Authorization', `Bearer ${secretariaToken}`)
        .send({ pronunciamiento: 'APROBADO' });
      expect(dup.status).toBe(409);
      expect(mensaje(dup)).toBe(
        'Esta solicitud de renovación ya tiene un pronunciamiento registrado.',
      );

      // Sigue habiendo exactamente dos resoluciones (original + la de la primera aprobación).
      expect(await resolucionesDe(e.protocoloId)).toHaveLength(2);
    });

    it('rol INVESTIGADOR → 403 sin modificar la solicitud', async () => {
      const e = await escenarioEnPleno('pron-403', 30);
      const res = await api()
        .patch(rutaPron(e.protocoloId))
        .set('Authorization', `Bearer ${dueñoToken}`)
        .send({ pronunciamiento: 'APROBADO' });
      expect(res.status).toBe(403);
      const [fila] = await ds.query(
        `SELECT estado FROM seguimiento.solicitudes_renovacion WHERE id = $1`,
        [e.solicitudId],
      );
      expect(fila.estado).toBe('EN_PLENO');
    });

    it('sin token → 401', async () => {
      const e = await escenarioEnPleno('pron-401', 30);
      const res = await api()
        .patch(rutaPron(e.protocoloId))
        .send({ pronunciamiento: 'APROBADO' });
      expect(res.status).toBe(401);
      const [fila] = await ds.query(
        `SELECT estado FROM seguimiento.solicitudes_renovacion WHERE id = $1`,
        [e.solicitudId],
      );
      expect(fila.estado).toBe('EN_PLENO');
    });
  });

  /**
   * RF-16.4 (v1.7.54, decisión 129). El reloj del cron se fija en 1990-01-02 y el vencimiento de
   * los protocolos de prueba en 1990-01-01: así el UPDATE no puede alcanzar ningún otro protocolo
   * de ceish_test_db (cualquier aprobación real vence después de 1990).
   */
  describe('cron de vencimiento sin renovación (RF-16.4)', () => {
    const VENCIMIENTO = '1990-01-01';
    const AHORA_CRON = new Date('1990-01-02T13:00:00.000Z');
    const CORREO_DUEÑO = `dueño${EMAIL_DOMAIN}`;

    /** `duracionMeses` va a `resoluciones.duracion_proyecto_meses` (criterio > 12 de SG13, v1.7.55). */
    async function protocoloVencido(
      sufijo: string,
      duracionMeses = 24,
    ): Promise<Escenario> {
      const e = await crearProtocoloYVersion(sufijo, dueñoId, 30);
      await ds.query(
        `UPDATE resolucion.resoluciones
            SET fecha_vencimiento_aprobacion = $2::date,
                duracion_proyecto_meses = $3
          WHERE protocolo_id = $1`,
        [e.protocoloId, VENCIMIENTO, duracionMeses],
      );
      return e;
    }

    async function estadoDe(protocoloId: number): Promise<number> {
      const [p] = await ds.query(
        `SELECT estado_id FROM public.protocolos WHERE id = $1`,
        [protocoloId],
      );
      return Number(p.estado_id);
    }

    const auditoriasVencido = (protocoloId: number): unknown[] => {
      const audit: { createLog: jest.Mock } = app.get(AuditService);
      return audit.createLog.mock.calls.filter(
        ([log]: [{ action: string; recordId: number }]) =>
          log.action === 'PROTOCOL_EXPIRED_NO_RENEWAL' &&
          log.recordId === protocoloId,
      );
    };

    const correosVencidoA = (protocoloId: number): unknown[] => {
      const email: { sendHtml: jest.Mock } = app.get(IEmailServicePort);
      return email.sendHtml.mock.calls.filter(
        ([destino, asunto, html]: [string, string, string]) =>
          destino === CORREO_DUEÑO &&
          asunto.includes('Aprobación vencida sin renovación') &&
          html.includes(`#${protocoloId}`),
      );
    };

    it('vencimiento sin renovación aprobada → el cron pasa el protocolo a 22, avisa al IP y audita PROTOCOL_EXPIRED_NO_RENEWAL una sola vez', async () => {
      const e = await protocoloVencido('cron-vence');
      const cron = app.get(DeliverableExpirationService);

      const r1 = await cron.expireProtocolsWithoutRenewal(AHORA_CRON);
      expect(r1.fechaReferencia).toBe('1990-01-02');
      expect(await estadoDe(e.protocoloId)).toBe(22);
      expect(auditoriasVencido(e.protocoloId)).toHaveLength(1);
      expect(correosVencidoA(e.protocoloId)).toHaveLength(1);

      // Segunda corrida: idempotente, sin re-notificar ni re-auditar.
      await cron.expireProtocolsWithoutRenewal(AHORA_CRON);
      expect(await estadoDe(e.protocoloId)).toBe(22);
      expect(auditoriasVencido(e.protocoloId)).toHaveLength(1);
      expect(correosVencidoA(e.protocoloId)).toHaveLength(1);
    });

    it('con solicitud APROBADA para esa fecha de vencimiento → el cron no toca el protocolo', async () => {
      const e = await protocoloVencido('cron-renovado');
      await ds.query(
        `INSERT INTO seguimiento.solicitudes_renovacion
           (protocolo_id, version_id, solicitada_por, archivo_anexo25_clave,
            estado, fecha_vencimiento_aprobacion)
         VALUES ($1, $2, $3, $4, 'APROBADA', $5::date)`,
        [e.protocoloId, e.versionId, dueñoId, e.clave, VENCIMIENTO],
      );

      await app
        .get(DeliverableExpirationService)
        .expireProtocolsWithoutRenewal(AHORA_CRON);

      expect(await estadoDe(e.protocoloId)).toBe(ESTADO_APROBADO);
      expect(auditoriasVencido(e.protocoloId)).toHaveLength(0);
    });

    it('protocolo en 22: submit-deliverable y upload-url → 409 sin registrar informe', async () => {
      const e = await protocoloVencido('cron-bloqueo');
      const hitoId = await crearHito(
        e.protocoloId,
        'INFORME_FINAL',
        1,
        'PENDIENTE',
        30,
      );
      await app
        .get(DeliverableExpirationService)
        .expireProtocolsWithoutRenewal(AHORA_CRON);
      expect(await estadoDe(e.protocoloId)).toBe(22);

      const mensajeVencido =
        'La aprobación del protocolo venció sin renovación aprobada; no admite nuevas entregas. Para continuar debe registrar un protocolo nuevo.';
      const base = `/api/follow-up/protocols/${e.protocoloId}/deliverables/${hitoId}`;

      const submit = await api()
        .post(`${base}/submit`)
        .set('Authorization', `Bearer ${dueñoToken}`)
        .send({
          claveArchivo: `protocols/${e.protocoloId}/follow-up/${hitoId}/${randomUUID()}.pdf`,
        });
      expect(submit.status).toBe(409);
      expect(mensaje(submit)).toBe(mensajeVencido);

      const upload = await api()
        .post(`${base}/upload-url`)
        .set('Authorization', `Bearer ${dueñoToken}`)
        .send({});
      expect(upload.status).toBe(409);
      expect(mensaje(upload)).toBe(mensajeVencido);

      const [{ n }] = await ds.query(
        `SELECT count(*)::int AS n FROM seguimiento.informes_entregados
          WHERE agenda_entregable_id = $1`,
        [hitoId],
      );
      expect(n).toBe(0);
      const [hito] = await ds.query(
        `SELECT estado FROM seguimiento.agenda_entregables WHERE id = $1`,
        [hitoId],
      );
      expect(hito.estado).toBe('PENDIENTE');
    });

    it('v1.7.55: protocolo de 12 meses vencido sin renovación → el cron no lo pasa a 22, no audita y su INFORME_FINAL se sube con normalidad', async () => {
      const e = await protocoloVencido('cron-corto', 12);
      const hitoId = await crearHito(
        e.protocoloId,
        'INFORME_FINAL',
        1,
        'PENDIENTE',
        30,
      );
      const cron = app.get(DeliverableExpirationService);

      // Dos corridas: ninguna puede forzar el paso a 22.
      await cron.expireProtocolsWithoutRenewal(AHORA_CRON);
      await cron.expireProtocolsWithoutRenewal(AHORA_CRON);
      expect(await estadoDe(e.protocoloId)).toBe(ESTADO_APROBADO);
      expect(auditoriasVencido(e.protocoloId)).toHaveLength(0);
      expect(correosVencidoA(e.protocoloId)).toHaveLength(0);

      const base = `/api/follow-up/protocols/${e.protocoloId}/deliverables/${hitoId}`;
      const upload = await api()
        .post(`${base}/upload-url`)
        .set('Authorization', `Bearer ${dueñoToken}`)
        .send({});
      expect(upload.status).toBe(201);
      const claveArchivo: string = upload.body.data.claveArchivo;

      const submit = await api()
        .post(`${base}/submit`)
        .set('Authorization', `Bearer ${dueñoToken}`)
        .send({ claveArchivo });
      expect(submit.status).toBe(201);
      expect(submit.body.data).toMatchObject({
        agendaEntregableId: hitoId,
        estado: 'PRESENTADO',
      });
      const [hito] = await ds.query(
        `SELECT estado FROM seguimiento.agenda_entregables WHERE id = $1`,
        [hitoId],
      );
      expect(hito.estado).toBe('PRESENTADO');
    });

    it('v1.7.55: protocolo con duración NULL vencido sin renovación → el cron no lo pasa a 22', async () => {
      const e = await crearProtocoloYVersion('cron-sin-duracion', dueñoId, 30);
      await ds.query(
        `UPDATE resolucion.resoluciones
            SET fecha_vencimiento_aprobacion = $2::date,
                duracion_proyecto_meses = NULL
          WHERE protocolo_id = $1`,
        [e.protocoloId, VENCIMIENTO],
      );

      await app
        .get(DeliverableExpirationService)
        .expireProtocolsWithoutRenewal(AHORA_CRON);

      expect(await estadoDe(e.protocoloId)).toBe(ESTADO_APROBADO);
      expect(auditoriasVencido(e.protocoloId)).toHaveLength(0);
    });

    /**
     * v1.7.57 (TSK-016-SG14b, decisión 140): una prórroga vigente (`fecha_fin` ≥ hoy) de la
     * solicitud APLAZADA o EN_PLENO de la misma ventana suspende el paso a 22; al pasar su
     * `fecha_fin`, el cron vuelve a aplicar la regla de siempre (sin cierre automático propio).
     */
    async function solicitudConProrroga(
      e: Escenario,
      estado: string,
      fechaFin: string,
    ): Promise<void> {
      const [sr] = await ds.query(
        `INSERT INTO seguimiento.solicitudes_renovacion
           (protocolo_id, version_id, solicitada_por, archivo_anexo25_clave,
            estado, fecha_vencimiento_aprobacion)
         VALUES ($1, $2, $3, $4, $5, $6::date) RETURNING id`,
        [e.protocoloId, e.versionId, dueñoId, e.clave, estado, VENCIMIENTO],
      );
      await ds.query(
        `INSERT INTO seguimiento.prorrogas_renovacion
           (solicitud_renovacion_id, numero_prorroga, dias_otorgados,
            fecha_vencimiento_anterior, fecha_inicio, fecha_fin, otorgada_por_id, motivo)
         VALUES ($1, 1, 10, '1989-12-22', '1989-12-22', $2::date, $3, NULL)`,
        [sr.id, fechaFin, secretariaId],
      );
    }

    it('v1.7.57: prórroga vigente de la solicitud APLAZADA → el cron no lo pasa a 22; vencida la prórroga, sí', async () => {
      const e = await protocoloVencido('cron-prorroga-aplazada');
      await solicitudConProrroga(e, 'APLAZADA', '1990-01-10');
      const cron = app.get(DeliverableExpirationService);

      await cron.expireProtocolsWithoutRenewal(AHORA_CRON);
      expect(await estadoDe(e.protocoloId)).toBe(ESTADO_APROBADO);
      expect(auditoriasVencido(e.protocoloId)).toHaveLength(0);
      expect(correosVencidoA(e.protocoloId)).toHaveLength(0);

      // Último día de la prórroga: sigue protegido.
      await cron.expireProtocolsWithoutRenewal(
        new Date('1990-01-10T13:00:00.000Z'),
      );
      expect(await estadoDe(e.protocoloId)).toBe(ESTADO_APROBADO);

      // Al día siguiente de fecha_fin, la regla de siempre.
      await cron.expireProtocolsWithoutRenewal(
        new Date('1990-01-11T13:00:00.000Z'),
      );
      expect(await estadoDe(e.protocoloId)).toBe(22);
      expect(auditoriasVencido(e.protocoloId)).toHaveLength(1);
      expect(correosVencidoA(e.protocoloId)).toHaveLength(1);
    });

    it('v1.7.57: prórroga vigente de una solicitud re-agendada (EN_PLENO) también protege', async () => {
      const e = await protocoloVencido('cron-prorroga-en-pleno');
      await solicitudConProrroga(e, 'EN_PLENO', '1990-01-10');

      await app
        .get(DeliverableExpirationService)
        .expireProtocolsWithoutRenewal(AHORA_CRON);

      expect(await estadoDe(e.protocoloId)).toBe(ESTADO_APROBADO);
      expect(auditoriasVencido(e.protocoloId)).toHaveLength(0);
    });

    it('v1.7.57: prórroga ya vencida (fecha_fin anterior a hoy) o de una solicitud RECHAZADA → el cron lo pasa a 22', async () => {
      const vencida = await protocoloVencido('cron-prorroga-vencida');
      await solicitudConProrroga(vencida, 'APLAZADA', '1990-01-01');
      const rechazada = await protocoloVencido('cron-prorroga-rechazada');
      await solicitudConProrroga(rechazada, 'RECHAZADA', '1990-01-10');

      await app
        .get(DeliverableExpirationService)
        .expireProtocolsWithoutRenewal(AHORA_CRON);

      expect(await estadoDe(vencida.protocoloId)).toBe(22);
      expect(await estadoDe(rechazada.protocoloId)).toBe(22);
      expect(auditoriasVencido(vencida.protocoloId)).toHaveLength(1);
      expect(auditoriasVencido(rechazada.protocoloId)).toHaveLength(1);
    });
  });

  /**
   * v1.7.56 (decisión 133): Sección III de la agenda del pleno. El enganche de RF-16.2 que agenda
   * la solicitud todavía no existe, así que la convocatoria y sus tres ítems (PROTOCOLO,
   * INFORME_SEGUIMIENTO y SOLICITUD_RENOVACION) se insertan por SQL. Fecha de reunión en 2096
   * para no ser «la próxima reunión» de otras suites.
   */
  describe('Sección III de la agenda del pleno (RF-16.2, v1.7.56)', () => {
    let convocatoriaId: string;
    let numero: string;
    let solicitudId: number;
    let informeId: number;
    let cpSolicitudId: string;
    let protocolo: Escenario;
    let informe: Escenario;
    let renovacion: Escenario;

    const rutaPdf = (): string =>
      path.resolve(
        process.cwd(),
        'uploads',
        'convocatorias',
        `convocatoria-${numero}-orden-del-dia.pdf`,
      );
    const borrarPdf = (): void => {
      if (numero && fs.existsSync(rutaPdf())) fs.unlinkSync(rutaPdf());
    };

    async function insertarItem(fila: {
      itemTipo: string;
      protocoloId: number;
      versionId: number | null;
      informeEntregadoId: number | null;
      orden: number;
    }): Promise<string> {
      const [row] = await ds.query(
        `INSERT INTO evaluacion.convocatoria_protocolos
           (convocatoria_id, item_tipo, protocolo_id, version_id, informe_entregado_id,
            orden, fecha_plazo_normativo)
         VALUES ($1, $2, $3, $4, $5, $6, NOW()) RETURNING id`,
        [
          convocatoriaId,
          fila.itemTipo,
          fila.protocoloId,
          fila.versionId,
          fila.informeEntregadoId,
          fila.orden,
        ],
      );
      return row.id as string;
    }

    beforeAll(async () => {
      numero = `${NUM_PREFIX}${randomBytes(4).toString('hex')}`;
      const [c] = await ds.query(
        `INSERT INTO evaluacion.convocatorias (numero_convocatoria, fecha_reunion)
         VALUES ($1, '2096-03-10T15:00:00Z') RETURNING id`,
        [numero],
      );
      convocatoriaId = c.id as string;

      protocolo = await crearProtocoloYVersion('agenda-prot', dueñoId, 30);
      informe = await crearProtocoloYVersion('agenda-inf', dueñoId, 30);
      renovacion = await crearProtocoloYVersion('agenda-ren', dueñoId, 30);

      const hitoId = await crearHito(
        informe.protocoloId,
        'INFORME_AVANCE',
        1,
        'PRESENTADO',
      );
      const [ie] = await ds.query(
        `INSERT INTO seguimiento.informes_entregados
           (agenda_entregable_id, protocolo_id, subido_por, ruta_archivo)
         VALUES ($1, $2, $3, $4) RETURNING id`,
        [
          hitoId,
          informe.protocoloId,
          dueñoId,
          `protocols/${informe.protocoloId}/follow-up/${hitoId}/informe.pdf`,
        ],
      );
      informeId = Number(ie.id);

      await insertarItem({
        itemTipo: 'PROTOCOLO',
        protocoloId: protocolo.protocoloId,
        versionId: protocolo.versionId,
        informeEntregadoId: null,
        orden: 1,
      });
      await insertarItem({
        itemTipo: 'INFORME_SEGUIMIENTO',
        protocoloId: informe.protocoloId,
        versionId: null,
        informeEntregadoId: informeId,
        orden: 2,
      });
      cpSolicitudId = await insertarItem({
        itemTipo: 'SOLICITUD_RENOVACION',
        protocoloId: renovacion.protocoloId,
        versionId: null,
        informeEntregadoId: null,
        orden: 3,
      });

      const [{ fecha }] = await ds.query(
        `SELECT to_char(fecha_vencimiento_aprobacion, 'YYYY-MM-DD') AS fecha
           FROM resolucion.resoluciones WHERE protocolo_id = $1`,
        [renovacion.protocoloId],
      );
      const [sr] = await ds.query(
        `INSERT INTO seguimiento.solicitudes_renovacion
           (protocolo_id, version_id, solicitada_por, archivo_anexo25_clave, estado,
            fecha_vencimiento_aprobacion, convocatoria_id, convocatoria_protocolo_id)
         VALUES ($1, $2, $3, $4, 'EN_PLENO', $5::date, $6, $7) RETURNING id`,
        [
          renovacion.protocoloId,
          renovacion.versionId,
          dueñoId,
          renovacion.clave,
          fecha,
          convocatoriaId,
          cpSolicitudId,
        ],
      );
      solicitudId = Number(sr.id);
      borrarPdf();
    });

    afterAll(() => {
      borrarPdf();
    });

    it('GET /evaluations/meetings/:id devuelve el ítem SOLICITUD_RENOVACION con su solicitudRenovacionId; PROTOCOLO e INFORME_SEGUIMIENTO sin cambios', async () => {
      const res = await api()
        .get(`/api/evaluations/meetings/${convocatoriaId}`)
        .set('Authorization', `Bearer ${secretariaToken}`);
      expect(res.status).toBe(200);
      const data = res.body?.data?.data ?? res.body?.data;
      expect(data.protocolCount).toBe(1);
      expect(data.informesCount).toBe(1);
      const items: Array<Record<string, unknown>> = data.protocols;
      expect(items.map((i) => i.itemTipo)).toEqual([
        'PROTOCOLO',
        'INFORME_SEGUIMIENTO',
        'SOLICITUD_RENOVACION',
      ]);
      expect(items[0]).toMatchObject({
        protocolId: protocolo.protocoloId,
        versionId: protocolo.versionId,
        informeEntregadoId: null,
        solicitudRenovacionId: null,
      });
      expect(items[1]).toMatchObject({
        protocolId: informe.protocoloId,
        versionId: null,
        informeEntregadoId: informeId,
        tipoHito: 'INFORME_AVANCE',
        numeroSecuencia: 1,
        solicitudRenovacionId: null,
      });
      expect(items[2]).toMatchObject({
        convocatoriaProtocoloId: cpSolicitudId,
        protocolId: renovacion.protocoloId,
        versionId: null,
        informeEntregadoId: null,
        solicitudRenovacionId: solicitudId,
        title: `${PREFIX}agenda-ren`,
        investigatorName: `${PREFIX}DUEÑO`,
        tipoHito: null,
      });
    });

    it('el PDF de la convocatoria lista la solicitud en la Sección III con su propio rótulo; protocolos e informes sin cambios', async () => {
      borrarPdf();
      const spy = jest.spyOn(PdfGeneratorService.prototype, 'generateCallPdf');
      try {
        const res = await api()
          .get(`/api/evaluations/meetings/${convocatoriaId}/pdf`)
          .set('Authorization', `Bearer ${secretariaToken}`)
          .buffer(true)
          .parse((r, cb) => {
            const partes: Buffer[] = [];
            r.on('data', (d: Buffer) => partes.push(d));
            r.on('end', () => cb(null, Buffer.concat(partes)));
          });
        expect(res.status).toBe(200);
        expect(res.headers['content-type']).toMatch(/application\/pdf/);
        expect((res.body as Buffer).subarray(0, 5).toString('ascii')).toBe(
          '%PDF-',
        );
        expect(spy).toHaveBeenCalledTimes(1);
        const arg = spy.mock.calls[0][0];
        expect(arg.protocols.map((p) => p.title)).toEqual([
          `${PREFIX}agenda-prot`,
        ]);
        expect(arg.informes).toEqual([
          {
            ceishCode: `PROT-${informe.protocoloId}`,
            title: `${PREFIX}agenda-inf`,
            investigatorName: `${PREFIX}DUEÑO`,
            informeLabel: 'Informe periódico de avance n.º 1',
          },
          {
            ceishCode: `PROT-${renovacion.protocoloId}`,
            title: `${PREFIX}agenda-ren`,
            investigatorName: `${PREFIX}DUEÑO`,
            informeLabel: 'Solicitud de renovación del aval (Anexo 25)',
          },
        ]);
      } finally {
        spy.mockRestore();
        borrarPdf();
      }
    });

    it('ck_cp_item_coherencia (migración 024): SOLICITUD_RENOVACION con version_id → rechazado', async () => {
      await expect(
        insertarItem({
          itemTipo: 'SOLICITUD_RENOVACION',
          protocoloId: renovacion.protocoloId,
          versionId: renovacion.versionId,
          informeEntregadoId: null,
          orden: 4,
        }),
      ).rejects.toThrow(/ck_cp_item_coherencia/);
    });
  });

  /**
   * v1.7.57 (TSK-016-SG14b, decisiones 134 a 139): el enganche real. La Secretaría agenda la
   * solicitud con `renewalRequestIds` en POST /evaluations/meetings, el pleno la aplaza, la
   * Secretaría otorga prórrogas, se re-agenda y el pleno resuelve. Vencimientos en 2097 y
   * convocatorias del año lectivo 2097 (ANIO_SG14B). El PDF del orden del día se sustituye por
   * un doble para no escribir en uploads/ ni competir con la limpieza.
   */
  describe('TSK-016-SG14b: agendar, aplazar, prorrogar y re-agendar (v1.7.57)', () => {
    const VENCE = '2097-06-30';
    const rutaMeetings = '/api/evaluations/meetings';
    const rutaPron = (protocolId: number) =>
      `/api/follow-up/protocols/${protocolId}/renewal-request/pronunciamiento`;
    const rutaProrroga = (protocolId: number) =>
      `/api/follow-up/protocols/${protocolId}/renewal-request/prorroga`;
    let pdfSpy: jest.SpyInstance;

    beforeAll(() => {
      pdfSpy = jest
        .spyOn(MeetingPdfGeneratorAdapter.prototype, 'generateAgendaPdf')
        .mockResolvedValue({
          url: 'https://test.local/agenda.pdf',
          buffer: Buffer.from('%PDF-'),
        });
    });

    afterAll(() => {
      pdfSpy.mockRestore();
    });

    /** Protocolo APROBADO con aval que vence en `vence` y su solicitud SOLICITADA. */
    async function solicitudSolicitada(
      sufijo: string,
      vence = VENCE,
    ): Promise<Escenario & { solicitudId: number }> {
      const e = await crearProtocoloYVersion(sufijo, dueñoId, 30);
      await ds.query(
        `UPDATE resolucion.resoluciones SET fecha_vencimiento_aprobacion = $2::date
          WHERE protocolo_id = $1`,
        [e.protocoloId, vence],
      );
      const [sr] = await ds.query(
        `INSERT INTO seguimiento.solicitudes_renovacion
           (protocolo_id, version_id, solicitada_por, archivo_anexo25_clave,
            estado, fecha_vencimiento_aprobacion)
         VALUES ($1, $2, $3, $4, 'SOLICITADA', $5::date) RETURNING id`,
        [e.protocoloId, e.versionId, dueñoId, e.clave, vence],
      );
      return { ...e, solicitudId: Number(sr.id) };
    }

    const agendar = (meetingDate: string, renewalRequestIds: number[]) =>
      api()
        .post(rutaMeetings)
        .set('Authorization', `Bearer ${secretariaToken}`)
        .send({ sessionType: 'ORDINARIA', meetingDate, renewalRequestIds });

    async function solicitud(id: number): Promise<{
      estado: string;
      convocatoria_id: string | null;
      convocatoria_protocolo_id: string | null;
      pronunciada_por: number | null;
      pronunciamiento_motivo: string | null;
    }> {
      const [fila] = await ds.query(
        `SELECT estado, convocatoria_id, convocatoria_protocolo_id::text AS convocatoria_protocolo_id,
                pronunciada_por, pronunciamiento_motivo
           FROM seguimiento.solicitudes_renovacion WHERE id = $1`,
        [id],
      );
      return fila;
    }

    async function itemsDe(convocatoriaId: string): Promise<
      Array<{
        id: string;
        item_tipo: string;
        protocolo_id: number;
        version_id: number | null;
        informe_entregado_id: number | null;
        solicitud_renovacion_id: string | null;
      }>
    > {
      return ds.query(
        `SELECT id::text AS id, item_tipo, protocolo_id, version_id, informe_entregado_id,
                solicitud_renovacion_id::text AS solicitud_renovacion_id
           FROM evaluacion.convocatoria_protocolos WHERE convocatoria_id = $1 ORDER BY orden`,
        [convocatoriaId],
      );
    }

    const convocatoriasDelAnio = async (): Promise<number> => {
      const [{ n }] = await ds.query(
        `SELECT count(*)::int AS n FROM evaluacion.convocatorias WHERE anio_lectivo = $1`,
        [ANIO_SG14B],
      );
      return Number(n);
    };

    const pendientes = async (): Promise<Array<Record<string, unknown>>> => {
      const res = await api()
        .get(`${rutaMeetings}/pending-renewal-requests`)
        .set('Authorization', `Bearer ${secretariaToken}`);
      expect(res.status).toBe(200);
      return res.body?.data?.data ?? res.body?.data;
    };

    it('ciclo completo: agendar (EN_PLENO) → APLAZADO → dos prórrogas → re-agendar en otra sesión → APROBADO', async () => {
      const e = await solicitudSolicitada('ciclo-aprob');

      // Candidata en la lista de pendientes, con su fecha efectiva (sin prórroga = vencimiento).
      const antes = (await pendientes()).find(
        (p) => p.solicitudRenovacionId === e.solicitudId,
      );
      expect(antes).toMatchObject({
        protocolId: e.protocoloId,
        estado: 'SOLICITADA',
        fechaVencimientoAprobacion: VENCE,
        fechaVencimientoEfectiva: VENCE,
        title: `${PREFIX}ciclo-aprob`,
      });

      // 1. Agendar.
      const c1 = await agendar('2097-03-10T15:00:00.000Z', [e.solicitudId]);
      expect(c1.status).toBe(201);
      const conv1: string = c1.body.data.data.id;
      expect(c1.body.data.data.meetingNumber).toMatch(/^\d{3}-2097$/);
      const items1 = await itemsDe(conv1);
      expect(items1).toEqual([
        {
          id: expect.any(String),
          item_tipo: 'SOLICITUD_RENOVACION',
          protocolo_id: e.protocoloId,
          version_id: null,
          informe_entregado_id: null,
          solicitud_renovacion_id: String(e.solicitudId),
        },
      ]);
      expect(await solicitud(e.solicitudId)).toMatchObject({
        estado: 'EN_PLENO',
        convocatoria_id: conv1,
        convocatoria_protocolo_id: items1[0].id,
      });
      // v1.7.58 (decisión 147): el investigador ve la solicitud EN_PLENO con su convocatoria.
      expect(await estadoSolicitud(e.protocoloId)).toMatchObject({
        id: e.solicitudId,
        estado: 'EN_PLENO',
        convocatoriaId: conv1,
        numeroConvocatoria: c1.body.data.data.meetingNumber,
      });
      expect(
        (await pendientes()).some(
          (p) => p.solicitudRenovacionId === e.solicitudId,
        ),
      ).toBe(false);

      // GET de la convocatoria: el ítem trae su solicitudRenovacionId (de la columna nueva).
      const detalle = await api()
        .get(`${rutaMeetings}/${conv1}`)
        .set('Authorization', `Bearer ${secretariaToken}`);
      expect(detalle.status).toBe(200);
      const datos = detalle.body?.data?.data ?? detalle.body?.data;
      expect(datos.protocols).toEqual([
        expect.objectContaining({
          itemTipo: 'SOLICITUD_RENOVACION',
          solicitudRenovacionId: e.solicitudId,
        }),
      ]);

      // En EN_PLENO no se prorroga.
      const prorrogaEnPleno = await api()
        .post(rutaProrroga(e.protocoloId))
        .set('Authorization', `Bearer ${secretariaToken}`)
        .send({ dias: 10 });
      expect(prorrogaEnPleno.status).toBe(409);
      expect(mensaje(prorrogaEnPleno)).toBe(
        'Solo se puede otorgar una prórroga a una solicitud de renovación aplazada por el pleno.',
      );

      // 2. APLAZADO: sin motivo → 400; con motivo → APLAZADA con pronunciada_por y motivo.
      const sinMotivo = await api()
        .patch(rutaPron(e.protocoloId))
        .set('Authorization', `Bearer ${secretariaToken}`)
        .send({ pronunciamiento: 'APLAZADO' });
      expect(sinMotivo.status).toBe(400);
      expect((await solicitud(e.solicitudId)).estado).toBe('EN_PLENO');

      const aplazado = await api()
        .patch(rutaPron(e.protocoloId))
        .set('Authorization', `Bearer ${secretariaToken}`)
        .send({
          pronunciamiento: 'APLAZADO',
          motivo: 'Falta el informe del monitor externo.',
        });
      expect(aplazado.status).toBe(200);
      expect(aplazado.body.data).toMatchObject({
        estado: 'APLAZADA',
        pronunciamiento: 'APLAZADO',
        pronunciamientoMotivo: 'Falta el informe del monitor externo.',
      });
      expect(aplazado.body.data.nuevaResolucionId ?? null).toBeNull();
      expect(await solicitud(e.solicitudId)).toMatchObject({
        estado: 'APLAZADA',
        pronunciada_por: secretariaId,
        pronunciamiento_motivo: 'Falta el informe del monitor externo.',
      });
      expect(await estadoSolicitud(e.protocoloId)).toMatchObject({
        estado: 'APLAZADA',
        pronunciamientoMotivo: 'Falta el informe del monitor externo.',
        fechaPronunciamiento: expect.any(String),
      });
      // Un segundo PATCH sobre la APLAZADA (aún no re-agendada) → 409.
      const pronSobreAplazada = await api()
        .patch(rutaPron(e.protocoloId))
        .set('Authorization', `Bearer ${secretariaToken}`)
        .send({ pronunciamiento: 'APROBADO' });
      expect(pronSobreAplazada.status).toBe(409);
      expect(
        (await pendientes()).find(
          (p) => p.solicitudRenovacionId === e.solicitudId,
        ),
      ).toMatchObject({ estado: 'APLAZADA' });

      // 3. Prórrogas: la primera con días del cuerpo, la segunda con el parámetro (15),
      //    encadenada desde la fecha efectiva anterior.
      const p1 = await api()
        .post(rutaProrroga(e.protocoloId))
        .set('Authorization', `Bearer ${secretariaToken}`)
        .send({ dias: 20, motivo: 'Plazo para el informe del monitor.' });
      expect(p1.status).toBe(201);
      expect(p1.body.data).toMatchObject({
        solicitudRenovacionId: e.solicitudId,
        protocoloId: e.protocoloId,
        numeroProrroga: 1,
        diasOtorgados: 20,
        fechaVencimientoAnterior: VENCE,
        fechaFin: '2097-07-20',
        estadoSolicitud: 'APLAZADA',
      });
      const p2 = await api()
        .post(rutaProrroga(e.protocoloId))
        .set('Authorization', `Bearer ${secretariaToken}`)
        .send({});
      expect(p2.status).toBe(201);
      expect(p2.body.data).toMatchObject({
        numeroProrroga: 2,
        diasOtorgados: 15,
        fechaVencimientoAnterior: '2097-07-20',
        fechaFin: '2097-08-04',
      });
      const filasProrroga = await ds.query(
        `SELECT numero_prorroga, dias_otorgados, otorgada_por_id,
                to_char(fecha_fin, 'YYYY-MM-DD') AS fecha_fin
           FROM seguimiento.prorrogas_renovacion
          WHERE solicitud_renovacion_id = $1 ORDER BY numero_prorroga`,
        [e.solicitudId],
      );
      expect(filasProrroga).toEqual([
        {
          numero_prorroga: 1,
          dias_otorgados: 20,
          otorgada_por_id: secretariaId,
          fecha_fin: '2097-07-20',
        },
        {
          numero_prorroga: 2,
          dias_otorgados: 15,
          otorgada_por_id: secretariaId,
          fecha_fin: '2097-08-04',
        },
      ]);
      expect(
        (await pendientes()).find(
          (p) => p.solicitudRenovacionId === e.solicitudId,
        ),
      ).toMatchObject({
        fechaVencimientoAprobacion: VENCE,
        fechaVencimientoEfectiva: '2097-08-04',
      });
      const conProrrogas = await estadoSolicitud(e.protocoloId);
      expect(conProrrogas).toMatchObject({
        estado: 'APLAZADA',
        fechaVencimientoAprobacion: VENCE,
        fechaVencimientoEfectiva: '2097-08-04',
      });
      expect(conProrrogas?.prorrogas).toEqual([
        {
          numeroProrroga: 1,
          diasOtorgados: 20,
          fechaInicio: expect.any(String),
          fechaFin: '2097-07-20',
          motivo: 'Plazo para el informe del monitor.',
        },
        {
          numeroProrroga: 2,
          diasOtorgados: 15,
          fechaInicio: expect.any(String),
          fechaFin: '2097-08-04',
          motivo: null,
        },
      ]);

      // 4. Re-agendar: una sesión posterior a la fecha efectiva → 409 sin crear nada.
      const total = await convocatoriasDelAnio();
      const tarde = await agendar('2097-08-05T15:00:00.000Z', [e.solicitudId]);
      expect(tarde.status).toBe(409);
      expect(mensaje(tarde)).toBe(
        `SESION_POSTERIOR_AL_VENCIMIENTO: La sesión del 05/08/2097 es posterior al vencimiento del aval (04/08/2097) de la solicitud de renovación con ID ${e.solicitudId}; elija una fecha de sesión anterior.`,
      );
      expect(await convocatoriasDelAnio()).toBe(total);
      expect((await solicitud(e.solicitudId)).estado).toBe('APLAZADA');

      // El mismo día de la fecha efectiva sí se agenda.
      const c2 = await agendar('2097-08-04T15:00:00.000Z', [e.solicitudId]);
      expect(c2.status).toBe(201);
      const conv2: string = c2.body.data.data.id;
      const items2 = await itemsDe(conv2);
      expect(items2).toHaveLength(1);
      expect(items2[0].solicitud_renovacion_id).toBe(String(e.solicitudId));
      expect(await solicitud(e.solicitudId)).toMatchObject({
        estado: 'EN_PLENO',
        convocatoria_id: conv2,
        convocatoria_protocolo_id: items2[0].id,
      });
      expect(await estadoSolicitud(e.protocoloId)).toMatchObject({
        estado: 'EN_PLENO',
        convocatoriaId: conv2,
      });
      // La convocatoria anterior conserva su ítem (historial por la columna nueva).
      expect((await itemsDe(conv1))[0].solicitud_renovacion_id).toBe(
        String(e.solicitudId),
      );

      // 5. APROBADO: nueva resolución; el motivo del aplazamiento se sobrescribe.
      const aprobado = await api()
        .patch(rutaPron(e.protocoloId))
        .set('Authorization', `Bearer ${secretariaToken}`)
        .send({ pronunciamiento: 'APROBADO' });
      expect(aprobado.status).toBe(200);
      expect(aprobado.body.data.estado).toBe('APROBADA');
      expect(typeof aprobado.body.data.nuevaResolucionId).toBe('number');
      expect(await solicitud(e.solicitudId)).toMatchObject({
        estado: 'APROBADA',
        pronunciada_por: secretariaId,
        pronunciamiento_motivo: null,
      });
      // Sin solicitud en trámite: el GET devuelve la última (APROBADA).
      expect(await estadoSolicitud(e.protocoloId)).toMatchObject({
        id: e.solicitudId,
        estado: 'APROBADA',
      });

      // Aprobada: ya no admite prórroga.
      const prorrogaAprobada = await api()
        .post(rutaProrroga(e.protocoloId))
        .set('Authorization', `Bearer ${secretariaToken}`)
        .send({});
      expect(prorrogaAprobada.status).toBe(409);
    });

    it('variante: agendar → APLAZADO → prórroga → re-agendar → RECHAZADO con su motivo', async () => {
      const e = await solicitudSolicitada('ciclo-rech');

      const c1 = await agendar('2097-04-10T15:00:00.000Z', [e.solicitudId]);
      expect(c1.status).toBe(201);
      const aplazado = await api()
        .patch(rutaPron(e.protocoloId))
        .set('Authorization', `Bearer ${secretariaToken}`)
        .send({
          pronunciamiento: 'APLAZADO',
          motivo: 'Aclarar el cronograma.',
        });
      expect(aplazado.status).toBe(200);
      const p1 = await api()
        .post(rutaProrroga(e.protocoloId))
        .set('Authorization', `Bearer ${secretariaToken}`)
        .send({ dias: 5 });
      expect(p1.status).toBe(201);
      expect(p1.body.data.fechaFin).toBe('2097-07-05');

      const c2 = await agendar('2097-07-05T15:00:00.000Z', [e.solicitudId]);
      expect(c2.status).toBe(201);
      const rechazado = await api()
        .patch(rutaPron(e.protocoloId))
        .set('Authorization', `Bearer ${secretariaToken}`)
        .send({
          pronunciamiento: 'RECHAZADO',
          motivo: 'El cronograma no justifica la extensión.',
        });
      expect(rechazado.status).toBe(200);
      expect(await solicitud(e.solicitudId)).toMatchObject({
        estado: 'RECHAZADA',
        pronunciada_por: secretariaId,
        pronunciamiento_motivo: 'El cronograma no justifica la extensión.',
      });
      const [{ n }] = await ds.query(
        `SELECT count(*)::int AS n FROM resolucion.resoluciones WHERE protocolo_id = $1`,
        [e.protocoloId],
      );
      expect(n).toBe(1);
    });

    it('agendar: EN_PLENO → 409 NO_AGENDABLE, inexistente → 404, informe VENCIDO → 409; nada queda a medias', async () => {
      const ok = await solicitudSolicitada('agendar-errores-ok');
      const enPleno = await solicitudSolicitada('agendar-errores-pleno');
      await ds.query(
        `UPDATE seguimiento.solicitudes_renovacion SET estado = 'EN_PLENO' WHERE id = $1`,
        [enPleno.solicitudId],
      );
      const vencido = await solicitudSolicitada('agendar-errores-vencido');
      await crearHito(vencido.protocoloId, 'INFORME_AVANCE', 1, 'VENCIDO', -2);
      const total = await convocatoriasDelAnio();

      const r1 = await agendar('2097-05-10T15:00:00.000Z', [
        ok.solicitudId,
        enPleno.solicitudId,
      ]);
      expect(r1.status).toBe(409);
      expect(mensaje(r1)).toBe(
        `SOLICITUD_RENOVACION_NO_AGENDABLE: La solicitud de renovación con ID ${enPleno.solicitudId} está en estado EN_PLENO; solo se agendan solicitudes SOLICITADA o APLAZADA.`,
      );

      const r2 = await agendar('2097-05-10T15:00:00.000Z', [999_999_999]);
      expect(r2.status).toBe(404);
      expect(mensaje(r2)).toBe(
        'SOLICITUD_RENOVACION_NO_ENCONTRADA: La solicitud de renovación con ID 999999999 no fue encontrada.',
      );

      const r3 = await agendar('2097-05-10T15:00:00.000Z', [
        vencido.solicitudId,
      ]);
      expect(r3.status).toBe(409);
      expect(mensaje(r3)).toMatch(/^SOLICITUD_RENOVACION_INFORMES_VENCIDOS: /);

      const dup = await agendar('2097-05-10T15:00:00.000Z', [
        ok.solicitudId,
        ok.solicitudId,
      ]);
      expect(dup.status).toBe(400);

      // Rollback: la primera solicitud del lote fallido sigue SOLICITADA y sin convocatoria.
      expect(await solicitud(ok.solicitudId)).toMatchObject({
        estado: 'SOLICITADA',
        convocatoria_id: null,
        convocatoria_protocolo_id: null,
      });
      expect(await convocatoriasDelAnio()).toBe(total);
    });

    it('prórroga: SOLICITADA → 409; INVESTIGADOR → 403; sin token → 401; sin solicitud → 404; sin filas nuevas', async () => {
      const e = await solicitudSolicitada('prorroga-guardas');
      const sinSolicitud = await crearProtocoloYVersion(
        'prorroga-sin-solicitud',
        dueñoId,
        30,
      );

      const solicitada = await api()
        .post(rutaProrroga(e.protocoloId))
        .set('Authorization', `Bearer ${secretariaToken}`)
        .send({});
      expect(solicitada.status).toBe(409);

      const investigador = await api()
        .post(rutaProrroga(e.protocoloId))
        .set('Authorization', `Bearer ${dueñoToken}`)
        .send({});
      expect(investigador.status).toBe(403);

      const anonimo = await api().post(rutaProrroga(e.protocoloId)).send({});
      expect(anonimo.status).toBe(401);

      const noExiste = await api()
        .post(rutaProrroga(sinSolicitud.protocoloId))
        .set('Authorization', `Bearer ${secretariaToken}`)
        .send({});
      expect(noExiste.status).toBe(404);

      const diasInvalidos = await api()
        .post(rutaProrroga(e.protocoloId))
        .set('Authorization', `Bearer ${secretariaToken}`)
        .send({ dias: 0 });
      expect(diasInvalidos.status).toBe(400);

      const [{ n }] = await ds.query(
        `SELECT count(*)::int AS n FROM seguimiento.prorrogas_renovacion
          WHERE solicitud_renovacion_id = $1`,
        [e.solicitudId],
      );
      expect(n).toBe(0);
    });
  });
});
