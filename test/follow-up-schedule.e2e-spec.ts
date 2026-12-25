/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */

/**
 * TSK-016-SG04 (spec-003 RF-15.6 v1.7.31): GET /api/follow-up/protocols/:id/schedule.
 * Acceso: investigador principal o RESOLUCION_HISTORIAL; los demás 404. Sin token 401.
 * diasRestantes negativo para hito con fecha pasada. Solo ceish_test_db.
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
import { IEmailServicePort } from '../src/modules/notifications/domain/ports/email.service.port';
import { AuditService } from '../src/modules/audit/application/services/audit.service';
import { IStorageService } from '../src/shared/storage/domain/ports/storage.service.port';

const PREFIX = 'ZZ_TEST_SG04_';
const EMAIL_DOMAIN = '@e2e-sg04.test';
const TIPO_IO = 5; // tipo de estudio IO (con seguimiento)
const ESTADO_APROBADO = 17;

describe('SG04 — GET /api/follow-up/protocols/:id/schedule (ceish_test_db)', () => {
  let app: INestApplication;
  let ds: DataSource;

  let dueñoToken: string;
  let otroInvToken: string;
  let secretariaToken: string;
  let presidenteToken: string;
  let evaluadorToken: string;

  let dueñoId: number;
  let protocoloConAgendaId: number;
  let protocoloSinAgendaId: number;

  const api = () => request(app.getHttpServer());

  async function cleanup(): Promise<void> {
    // TSK-016-SG07: informes antes que la agenda (FK)
    await ds.query(
      `DELETE FROM seguimiento.informes_entregados WHERE protocolo_id IN
         (SELECT id FROM public.protocolos WHERE titulo LIKE $1)`,
      [`${PREFIX}%`],
    );
    // agenda antes que cartas (FK)
    await ds.query(
      `DELETE FROM seguimiento.agenda_entregables WHERE protocolo_id IN
         (SELECT id FROM public.protocolos WHERE titulo LIKE $1)`,
      [`${PREFIX}%`],
    );
    await ds.query(
      `DELETE FROM resolucion.resoluciones WHERE protocolo_id IN
         (SELECT id FROM public.protocolos WHERE titulo LIKE $1)`,
      [`${PREFIX}%`],
    );
    await ds.query(
      `UPDATE public.protocolos SET version_actual_id = NULL WHERE titulo LIKE $1`,
      [`${PREFIX}%`],
    );
    await ds.query(
      `DELETE FROM public.versiones_protocolo WHERE protocolo_id IN
         (SELECT id FROM public.protocolos WHERE titulo LIKE $1)`,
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
        generateUploadUrl: jest.fn().mockResolvedValue('https://upload.test/x'),
        getDownloadUrl: jest.fn().mockResolvedValue('https://download.test/x'),
        getMetadata: jest.fn().mockRejectedValue(new Error('NoSuchKey')),
        readRange: jest.fn().mockRejectedValue(new Error('NoSuchKey')),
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

    // Contraseña única por ejecución; no se imprime.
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

    dueñoId = await crearUsuario('DUEÑO', 'ZZS4INV1', 'INVESTIGADOR');
    await crearUsuario('OTRO_INV', 'ZZS4INV2', 'INVESTIGADOR');
    await crearUsuario('SECRETARIA', 'ZZS4SEC1', 'SECRETARIA');
    await crearUsuario('PRESIDENTE', 'ZZS4PRE1', 'PRESIDENTE');
    await crearUsuario('EVALUADOR', 'ZZS4EVA1', 'EVALUADOR');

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
    otroInvToken = await login('OTRO_INV');
    secretariaToken = await login('SECRETARIA');
    presidenteToken = await login('PRESIDENTE');
    evaluadorToken = await login('EVALUADOR');

    // Protocolo CON agenda: hitos sembrados directamente (sin pasar por la carta)
    const [p1] = await ds.query(
      `INSERT INTO public.protocolos
         (titulo, investigador_principal_id, tipo_estudio_id, estado_id, version,
          nivel_riesgo_confirmado, fecha_aprobacion)
       VALUES ($1, $2, $3, $4, 1, true, CURRENT_DATE - INTERVAL '10 days') RETURNING id`,
      [`${PREFIX}con_agenda`, dueñoId, TIPO_IO, ESTADO_APROBADO],
    );
    protocoloConAgendaId = p1.id as number;

    const [v1] = await ds.query(
      `INSERT INTO public.versiones_protocolo (protocolo_id, numero_version, estado_id)
       VALUES ($1, 1, $2) RETURNING id`,
      [protocoloConAgendaId, ESTADO_APROBADO],
    );
    const versionId: number = v1.id as number;

    await ds.query(
      `UPDATE public.protocolos SET version_actual_id = $1 WHERE id = $2`,
      [versionId, protocoloConAgendaId],
    );

    // Fila en resolucion.resoluciones (para periodoSeguimientoDias y fechaVencimientoAprobacion)
    await ds.query(
      `INSERT INTO resolucion.resoluciones
         (protocolo_id, version_id, vigencia_aprobacion_anios, periodo_seguimiento_dias,
          duracion_proyecto_meses, fecha_vencimiento_aprobacion)
       VALUES ($1, $2, 1, 180, 8, CURRENT_DATE + INTERVAL '355 days')`,
      [protocoloConAgendaId, versionId],
    );

    // Hitos insertados en orden INVERSO al esperado (AVANCE primero, INICIO al final)
    // para que la mutación "quitar ORDER BY" sea detectable: sin ORDER BY Postgres
    // devuelve AVANCE primero, rompiendo los tests de orden y diasRestantes negativo.
    await ds.query(
      `INSERT INTO seguimiento.agenda_entregables
         (protocolo_id, tipo_hito, numero_secuencia, fecha_vencimiento, estado)
       VALUES
         ($1, 'INFORME_AVANCE', 1, CURRENT_DATE + INTERVAL '100 days', 'PENDIENTE'),
         ($1, 'INFORME_INICIO', 1, CURRENT_DATE - INTERVAL '5 days', 'PENDIENTE')`,
      [protocoloConAgendaId],
    );

    // Protocolo SIN agenda (aprobado pero sin hitos)
    const [p2] = await ds.query(
      `INSERT INTO public.protocolos
         (titulo, investigador_principal_id, tipo_estudio_id, estado_id, version,
          nivel_riesgo_confirmado)
       VALUES ($1, $2, $3, $4, 1, true) RETURNING id`,
      [`${PREFIX}sin_agenda`, dueñoId, TIPO_IO, ESTADO_APROBADO],
    );
    protocoloSinAgendaId = p2.id as number;

    const [v2] = await ds.query(
      `INSERT INTO public.versiones_protocolo (protocolo_id, numero_version, estado_id)
       VALUES ($1, 1, $2) RETURNING id`,
      [protocoloSinAgendaId, ESTADO_APROBADO],
    );
    await ds.query(
      `UPDATE public.protocolos SET version_actual_id = $1 WHERE id = $2`,
      [v2.id as number, protocoloSinAgendaId],
    );
  });

  afterAll(async () => {
    if (ds) {
      await cleanup();

      // Residuos = 0
      const [r] = await ds.query(
        `SELECT count(*)::int AS protocolos,
                (SELECT count(*)::int FROM seguimiento.agenda_entregables
                  WHERE protocolo_id IN
                    (SELECT id FROM public.protocolos WHERE titulo LIKE $1)) AS hitos
           FROM public.protocolos WHERE titulo LIKE $1`,
        [`${PREFIX}%`],
      );
      expect(r.protocolos).toBe(0);
      expect(r.hitos).toBe(0);
    }
    await app?.close();
  });

  // ── Acceso ──────────────────────────────────────────────────────────────────

  it('sin token → 401', async () => {
    const res = await api().get(
      `/api/follow-up/protocols/${protocoloConAgendaId}/schedule`,
    );
    expect(res.status).toBe(401);
  });

  it('investigador dueño → 200 con hitos', async () => {
    const res = await api()
      .get(`/api/follow-up/protocols/${protocoloConAgendaId}/schedule`)
      .set('Authorization', `Bearer ${dueñoToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data?.protocolId).toBe(protocoloConAgendaId);
    expect(Array.isArray(res.body.data?.hitos)).toBe(true);
    expect(res.body.data?.hitos.length).toBe(2);
  });

  it('Secretaría (RESOLUCION_HISTORIAL) → 200', async () => {
    const res = await api()
      .get(`/api/follow-up/protocols/${protocoloConAgendaId}/schedule`)
      .set('Authorization', `Bearer ${secretariaToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data?.hitos.length).toBe(2);
  });

  it('Presidencia (RESOLUCION_HISTORIAL) → 200', async () => {
    const res = await api()
      .get(`/api/follow-up/protocols/${protocoloConAgendaId}/schedule`)
      .set('Authorization', `Bearer ${presidenteToken}`);
    expect(res.status).toBe(200);
  });

  it('otro investigador → 404', async () => {
    const res = await api()
      .get(`/api/follow-up/protocols/${protocoloConAgendaId}/schedule`)
      .set('Authorization', `Bearer ${otroInvToken}`);
    expect(res.status).toBe(404);
    expect(res.body?.message ?? res.body?.data?.message).toMatch(
      /protocolo no encontrado/i,
    );
  });

  it('evaluador → 404', async () => {
    const res = await api()
      .get(`/api/follow-up/protocols/${protocoloConAgendaId}/schedule`)
      .set('Authorization', `Bearer ${evaluadorToken}`);
    expect(res.status).toBe(404);
  });

  it('protocolo inexistente → 404', async () => {
    const res = await api()
      .get('/api/follow-up/protocols/999999/schedule')
      .set('Authorization', `Bearer ${secretariaToken}`);
    expect(res.status).toBe(404);
  });

  it(':id no entero → 400', async () => {
    const res = await api()
      .get('/api/follow-up/protocols/abc/schedule')
      .set('Authorization', `Bearer ${secretariaToken}`);
    expect(res.status).toBe(400);
  });

  // ── Contenido de la respuesta ───────────────────────────────────────────────

  it('protocolo sin agenda → 200 con hitos: []', async () => {
    const res = await api()
      .get(`/api/follow-up/protocols/${protocoloSinAgendaId}/schedule`)
      .set('Authorization', `Bearer ${dueñoToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data?.hitos).toEqual([]);
  });

  it('diasRestantes negativo para el hito con fecha pasada', async () => {
    const res = await api()
      .get(`/api/follow-up/protocols/${protocoloConAgendaId}/schedule`)
      .set('Authorization', `Bearer ${dueñoToken}`);
    expect(res.status).toBe(200);
    const hitos = res.body.data?.hitos as Array<{ diasRestantes: number }>;
    // El primer hito (INFORME_INICIO) tiene fecha = CURRENT_DATE - 5 días
    const primerHito = hitos[0];
    expect(primerHito?.diasRestantes).toBeLessThan(0);
  });

  it('hitos ordenados por fechaVencimiento ASC', async () => {
    const res = await api()
      .get(`/api/follow-up/protocols/${protocoloConAgendaId}/schedule`)
      .set('Authorization', `Bearer ${dueñoToken}`);
    const hitos = res.body.data?.hitos as Array<{
      fechaVencimiento: string;
      diasRestantes: number;
    }>;
    expect(hitos.length).toBe(2);
    expect(hitos[0].fechaVencimiento < hitos[1].fechaVencimiento).toBe(true);
  });

  it('periodoSeguimientoDias y duracionProyectoMeses vienen de resolucion.resoluciones', async () => {
    const res = await api()
      .get(`/api/follow-up/protocols/${protocoloConAgendaId}/schedule`)
      .set('Authorization', `Bearer ${dueñoToken}`);
    expect(res.body.data?.periodoSeguimientoDias).toBe(180);
    expect(res.body.data?.duracionProyectoMeses).toBe(8);
  });

  it('SG07: informe null en un hito sin informes', async () => {
    const res = await api()
      .get(`/api/follow-up/protocols/${protocoloConAgendaId}/schedule`)
      .set('Authorization', `Bearer ${dueñoToken}`);
    const hitos = res.body.data?.hitos as Array<{ informe: unknown }>;
    expect(hitos.length).toBe(2);
    for (const h of hitos) {
      expect(h.informe).toBeNull();
    }
  });

  it('SG07: informe = último por fecha_entrega (no por id), con tipoDocumento derivado', async () => {
    const [inicio] = await ds.query(
      `SELECT id FROM seguimiento.agenda_entregables
        WHERE protocolo_id = $1 AND tipo_hito = 'INFORME_INICIO'`,
      [protocoloConAgendaId],
    );
    const ruta = (n: number) =>
      `protocols/${protocoloConAgendaId}/follow-up/${inicio.id}/0a1b2c3d-0000-4000-8000-00000000000${n}.pdf`;
    // El más reciente se inserta primero (id menor): ordenar solo por id elegiría el viejo.
    const [reciente] = await ds.query(
      `INSERT INTO seguimiento.informes_entregados
         (agenda_entregable_id, protocolo_id, subido_por, ruta_archivo, fecha_entrega)
       VALUES ($1, $2, $3, $4, NOW() - INTERVAL '1 day') RETURNING id`,
      [inicio.id, protocoloConAgendaId, dueñoId, ruta(2)],
    );
    await ds.query(
      `INSERT INTO seguimiento.informes_entregados
         (agenda_entregable_id, protocolo_id, subido_por, ruta_archivo, fecha_entrega,
          pronunciamiento, fecha_pronunciamiento)
       VALUES ($1, $2, $3, $4, NOW() - INTERVAL '20 days', 'OBSERVADO', NOW() - INTERVAL '5 days')`,
      [inicio.id, protocoloConAgendaId, dueñoId, ruta(1)],
    );

    const res = await api()
      .get(`/api/follow-up/protocols/${protocoloConAgendaId}/schedule`)
      .set('Authorization', `Bearer ${dueñoToken}`);
    expect(res.status).toBe(200);
    const hitos = res.body.data?.hitos as Array<{
      id: number;
      tipoHito: string;
      informe: Record<string, unknown> | null;
    }>;
    const hInicio = hitos.find((h) => h.id === inicio.id);
    expect(hInicio?.informe).toMatchObject({
      id: reciente.id,
      tipoDocumento: 'INFORME_INICIO',
      pronunciamiento: null,
      fechaPronunciamiento: null,
      // TSK-016-SG14c (v1.7.58, decisión 146): clave del archivo del informe más reciente.
      rutaArchivo: ruta(2),
    });
    expect(typeof hInicio?.informe?.fechaEntrega).toBe('string');
    const hAvance = hitos.find((h) => h.tipoHito === 'INFORME_AVANCE');
    expect(hAvance?.informe).toBeNull();
  });

  it('SG11b: devuelve cantidadProrrogas y prorrogas ordenadas por numeroProrroga en cada hito', async () => {
    const [avance] = await ds.query(
      `SELECT id FROM seguimiento.agenda_entregables
        WHERE protocolo_id = $1 AND tipo_hito = 'INFORME_AVANCE'`,
      [protocoloConAgendaId],
    );

    // Insertamos primero numero_prorroga = 2 y luego 1 para verificar el orden por numeroProrroga ASC.
    await ds.query(
      `INSERT INTO seguimiento.prorrogas_hito
         (agenda_entregable_id, numero_prorroga, dias_otorgados,
          fecha_vencimiento_anterior, fecha_inicio, fecha_fin, otorgada_por_id, motivo)
       VALUES
         ($1, 2, 10, '2026-08-15', '2026-08-16', '2026-08-26', $2, 'Segunda prórroga'),
         ($1, 1, 15, '2026-07-31', '2026-08-01', '2026-08-16', $2, 'Primera prórroga')`,
      [avance.id, dueñoId],
    );

    const res = await api()
      .get(`/api/follow-up/protocols/${protocoloConAgendaId}/schedule`)
      .set('Authorization', `Bearer ${dueñoToken}`);
    expect(res.status).toBe(200);

    const hitos = res.body.data?.hitos as Array<{
      id: number;
      tipoHito: string;
      cantidadProrrogas: number;
      prorrogas: Array<{
        numeroProrroga: number;
        diasOtorgados: number;
        fechaInicio: string;
        fechaFin: string;
        motivo: string | null;
      }>;
    }>;

    const hInicio = hitos.find((h) => h.tipoHito === 'INFORME_INICIO');
    expect(hInicio?.cantidadProrrogas).toBe(0);
    expect(hInicio?.prorrogas).toEqual([]);

    const hAvance = hitos.find((h) => h.id === avance.id);
    expect(hAvance?.cantidadProrrogas).toBe(2);
    expect(hAvance?.prorrogas).toEqual([
      {
        numeroProrroga: 1,
        diasOtorgados: 15,
        fechaInicio: '2026-08-01',
        fechaFin: '2026-08-16',
        motivo: 'Primera prórroga',
      },
      {
        numeroProrroga: 2,
        diasOtorgados: 10,
        fechaInicio: '2026-08-16',
        fechaFin: '2026-08-26',
        motivo: 'Segunda prórroga',
      },
    ]);
  });
});
