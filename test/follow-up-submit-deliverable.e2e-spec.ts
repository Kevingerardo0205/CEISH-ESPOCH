/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */

/**
 * TSK-016-SG07 (spec-003 RF-15.2 v1.7.34): subida del informe de seguimiento en dos pasos.
 * POST …/deliverables/:deliverableId/upload-url y POST …/submit. Solo el investigador principal;
 * PENDIENTE y OBSERVADO aceptan; VENCIDO, PRESENTADO y APROBADO → 409. GET …/schedule muestra el
 * último informe. IStorageService es un doble en memoria, igual que en cartas-firmadas.e2e-spec.ts:
 * la «subida» del cliente se simula guardando el objeto en el mapa. Solo ceish_test_db.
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

const PREFIX = 'ZZ_TEST_SG07_';
const EMAIL_DOMAIN = '@e2e-sg07.test';
const TIPO_IO = 5;
const ESTADO_APROBADO = 17;
const PDF = Buffer.from('%PDF-1.7\n% informe de prueba\n');
const UUID = '0a1b2c3d-0000-4000-8000-000000000007';

describe('SG07 — subida del informe de seguimiento (ceish_test_db)', () => {
  let app: INestApplication;
  let ds: DataSource;

  /** Objetos «subidos» por el cliente: clave → contenido. */
  const objetos = new Map<string, { contentType: string; bytes: Buffer }>();
  const deleteSpy = jest.fn((clave: string) => {
    objetos.delete(clave);
    return Promise.resolve();
  });

  let dueñoToken: string;
  let otroInvToken: string;
  let secretariaToken: string;
  let dueñoId: number;

  let protocoloId: number;
  let protocoloAjenoId: number;
  const hito: Record<string, number> = {};

  const api = () => request(app.getHttpServer());
  const base = (h: number, p = protocoloId) =>
    `/api/follow-up/protocols/${p}/deliverables/${h}`;
  interface HitoAgenda {
    id: number;
    estado: string;
    informe: Record<string, unknown> | null;
  }
  const hitoDeAgenda = (res: request.Response, id: number): HitoAgenda => {
    const hitos = res.body.data.hitos as HitoAgenda[];
    const encontrado = hitos.find((x) => x.id === id);
    if (!encontrado) throw new Error(`Hito ${id} ausente en la agenda`);
    return encontrado;
  };
  const mensaje = (res: request.Response): string =>
    String(res.body?.message ?? res.body?.data?.message ?? '');

  async function cleanup(): Promise<void> {
    const porProtocolo = `protocolo_id IN (SELECT id FROM public.protocolos WHERE titulo LIKE $1)`;
    await ds.query(
      `DELETE FROM seguimiento.informes_entregados WHERE ${porProtocolo}`,
      [`${PREFIX}%`],
    );
    await ds.query(
      `DELETE FROM seguimiento.agenda_entregables WHERE ${porProtocolo}`,
      [`${PREFIX}%`],
    );
    await ds.query(
      `DELETE FROM resolucion.cartas_firmadas WHERE ${porProtocolo}`,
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
    objetos.clear();
  }

  async function crearHito(
    p: number,
    tipo: string,
    secuencia: number,
    estado: string,
  ): Promise<number> {
    const [row] = await ds.query(
      `INSERT INTO seguimiento.agenda_entregables
         (protocolo_id, tipo_hito, numero_secuencia, fecha_vencimiento, estado)
       VALUES ($1, $2, $3, CURRENT_DATE + INTERVAL '30 days', $4) RETURNING id`,
      [p, tipo, secuencia, estado],
    );
    return row.id as number;
  }

  async function estadoHito(id: number): Promise<string> {
    const [row] = await ds.query(
      `SELECT estado FROM seguimiento.agenda_entregables WHERE id = $1`,
      [id],
    );
    return row.estado as string;
  }

  async function informesDe(id: number): Promise<
    Array<{
      id: number;
      pronunciamiento: string | null;
      ruta_archivo: string;
      subido_por: number;
    }>
  > {
    return ds.query(
      `SELECT id, pronunciamiento, ruta_archivo, subido_por
         FROM seguimiento.informes_entregados
        WHERE agenda_entregable_id = $1
        ORDER BY fecha_entrega, id`,
      [id],
    );
  }

  /** Paso 1 + «subida» del cliente. Devuelve la clave emitida. */
  async function pedirYSubir(
    h: number,
    contenido = { contentType: 'application/pdf', bytes: PDF },
  ): Promise<string> {
    const res = await api()
      .post(`${base(h)}/upload-url`)
      .set('Authorization', `Bearer ${dueñoToken}`)
      .send({});
    expect(res.status).toBe(201);
    const clave = res.body.data.claveArchivo as string;
    objetos.set(clave, contenido);
    return clave;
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

    dueñoId = await crearUsuario('DUEÑO', 'ZZS7INV1', 'INVESTIGADOR');
    const otroId = await crearUsuario('OTRO_INV', 'ZZS7INV2', 'INVESTIGADOR');
    await crearUsuario('SECRETARIA', 'ZZS7SEC1', 'SECRETARIA');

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

    const crearProtocolo = async (
      sufijo: string,
      investigador: number,
    ): Promise<number> => {
      const [row] = await ds.query(
        `INSERT INTO public.protocolos
           (titulo, investigador_principal_id, tipo_estudio_id, estado_id, version,
            nivel_riesgo_confirmado, fecha_aprobacion)
         VALUES ($1, $2, $3, $4, 1, true, CURRENT_DATE - INTERVAL '10 days') RETURNING id`,
        [`${PREFIX}${sufijo}`, investigador, TIPO_IO, ESTADO_APROBADO],
      );
      return row.id as number;
    };
    protocoloId = await crearProtocolo('dueño', dueñoId);
    protocoloAjenoId = await crearProtocolo('ajeno', otroId);

    hito.pendiente = await crearHito(
      protocoloId,
      'INFORME_INICIO',
      1,
      'PENDIENTE',
    );
    hito.vencido = await crearHito(protocoloId, 'INFORME_AVANCE', 1, 'VENCIDO');
    // Sin fila de informe a propósito: el 409 debe salir de la regla de estado, no del índice
    // único parcial (así la mutación «aceptar PRESENTADO» es detectable).
    hito.presentado = await crearHito(
      protocoloId,
      'INFORME_AVANCE',
      2,
      'PRESENTADO',
    );
    hito.aprobado = await crearHito(
      protocoloId,
      'INFORME_AVANCE',
      3,
      'APROBADO',
    );
    hito.claves = await crearHito(
      protocoloId,
      'INFORME_AVANCE',
      4,
      'PENDIENTE',
    );
    hito.observado = await crearHito(
      protocoloId,
      'INFORME_FINAL',
      1,
      'OBSERVADO',
    );
    await ds.query(
      `INSERT INTO seguimiento.informes_entregados
         (agenda_entregable_id, protocolo_id, subido_por, ruta_archivo, fecha_entrega,
          pronunciamiento, fecha_pronunciamiento)
       VALUES ($1, $2, $3, $4, NOW() - INTERVAL '10 days', 'OBSERVADO', NOW() - INTERVAL '2 days')`,
      [
        hito.observado,
        protocoloId,
        dueñoId,
        `protocols/${protocoloId}/follow-up/${hito.observado}/${UUID}.pdf`,
      ],
    );
    hito.ajeno = await crearHito(
      protocoloAjenoId,
      'INFORME_INICIO',
      1,
      'PENDIENTE',
    );
  });

  afterAll(async () => {
    if (ds) {
      await cleanup();
      const [r] = await ds.query(
        `SELECT
           (SELECT count(*)::int FROM public.protocolos WHERE titulo LIKE $1) AS protocolos,
           (SELECT count(*)::int FROM catalogos.usuarios WHERE email_institucional LIKE $2) AS usuarios,
           (SELECT count(*)::int FROM seguimiento.informes_entregados ie
              JOIN public.protocolos p ON p.id = ie.protocolo_id WHERE p.titulo LIKE $1) AS informes`,
        [`${PREFIX}%`, `%${EMAIL_DOMAIN}`],
      );
      expect(r).toEqual({ protocolos: 0, usuarios: 0, informes: 0 });
    }
    await app?.close();
  });

  // ── Acceso ──────────────────────────────────────────────────────────────────

  it('sin token → 401 en upload-url y en submit', async () => {
    const a = await api()
      .post(`${base(hito.claves)}/upload-url`)
      .send({});
    const b = await api()
      .post(`${base(hito.claves)}/submit`)
      .send({ claveArchivo: 'x' });
    expect(a.status).toBe(401);
    expect(b.status).toBe(401);
  });

  it.each([
    ['otro investigador', () => otroInvToken],
    ['Secretaría', () => secretariaToken],
  ])('%s → 404 «Protocolo no encontrado.»', async (_n, token) => {
    const clave = `protocols/${protocoloId}/follow-up/${hito.claves}/${UUID}.pdf`;
    const a = await api()
      .post(`${base(hito.claves)}/upload-url`)
      .set('Authorization', `Bearer ${token()}`)
      .send({});
    const b = await api()
      .post(`${base(hito.claves)}/submit`)
      .set('Authorization', `Bearer ${token()}`)
      .send({ claveArchivo: clave });
    expect([a.status, b.status]).toEqual([404, 404]);
    expect(mensaje(a)).toBe('Protocolo no encontrado.');
    expect(mensaje(b)).toBe('Protocolo no encontrado.');
    expect(await informesDe(hito.claves)).toHaveLength(0);
  });

  it('hito de otro protocolo → 404 «Hito no encontrado.»', async () => {
    const res = await api()
      .post(`${base(hito.ajeno)}/upload-url`)
      .set('Authorization', `Bearer ${dueñoToken}`)
      .send({});
    expect(res.status).toBe(404);
    expect(mensaje(res)).toBe('Hito no encontrado.');
  });

  it('upload-url con propiedades en el cuerpo → 400', async () => {
    const res = await api()
      .post(`${base(hito.claves)}/upload-url`)
      .set('Authorization', `Bearer ${dueñoToken}`)
      .send({ tipoDocumento: 'ANEXO_17' });
    expect(res.status).toBe(400);
  });

  // ── Flujo completo ──────────────────────────────────────────────────────────

  it('flujo completo: upload-url, subida, submit 201 y GET /schedule con PRESENTADO e informe', async () => {
    const pedido = await api()
      .post(`${base(hito.pendiente)}/upload-url`)
      .set('Authorization', `Bearer ${dueñoToken}`)
      .send({});
    expect(pedido.status).toBe(201);
    const { uploadUrl, claveArchivo, tipoDocumento } = pedido.body.data;
    expect(claveArchivo).toMatch(
      new RegExp(
        `^protocols/${protocoloId}/follow-up/${hito.pendiente}/[0-9a-f-]{36}\\.pdf$`,
      ),
    );
    expect(uploadUrl).toBe(`https://upload.test/${claveArchivo}`);
    expect(tipoDocumento).toBe('INFORME_INICIO');
    // upload-url no registra nada
    expect(await estadoHito(hito.pendiente)).toBe('PENDIENTE');
    expect(await informesDe(hito.pendiente)).toHaveLength(0);

    objetos.set(claveArchivo, { contentType: 'application/pdf', bytes: PDF });

    const envio = await api()
      .post(`${base(hito.pendiente)}/submit`)
      .set('Authorization', `Bearer ${dueñoToken}`)
      .send({ claveArchivo });
    expect(envio.status).toBe(201);
    expect(envio.body.data).toMatchObject({
      agendaEntregableId: hito.pendiente,
      protocolId: protocoloId,
      tipoDocumento: 'INFORME_INICIO',
      estado: 'PRESENTADO',
    });
    expect(typeof envio.body.data.fechaEntrega).toBe('string');

    expect(await estadoHito(hito.pendiente)).toBe('PRESENTADO');
    const filas = await informesDe(hito.pendiente);
    expect(filas).toHaveLength(1);
    expect(filas[0]).toMatchObject({
      id: envio.body.data.id,
      pronunciamiento: null,
      ruta_archivo: claveArchivo,
      subido_por: dueñoId,
    });

    const agenda = await api()
      .get(`/api/follow-up/protocols/${protocoloId}/schedule`)
      .set('Authorization', `Bearer ${dueñoToken}`);
    expect(agenda.status).toBe(200);
    const h = hitoDeAgenda(agenda, hito.pendiente);
    expect(h.estado).toBe('PRESENTADO');
    expect(h.informe).toMatchObject({
      id: envio.body.data.id,
      tipoDocumento: 'INFORME_INICIO',
      pronunciamiento: null,
      fechaPronunciamiento: null,
    });
    expect(typeof h.informe?.fechaEntrega).toBe('string');
  });

  it('doble envío sobre el hito ya PRESENTADO → 409 sin una segunda fila', async () => {
    const [fila] = await informesDe(hito.pendiente);
    const res = await api()
      .post(`${base(hito.pendiente)}/submit`)
      .set('Authorization', `Bearer ${dueñoToken}`)
      .send({ claveArchivo: fila.ruta_archivo });
    expect(res.status).toBe(409);
    expect(mensaje(res)).toBe('Ya hay un informe en revisión para este hito.');
    expect(await informesDe(hito.pendiente)).toHaveLength(1);
  });

  // ── Estados que no aceptan ──────────────────────────────────────────────────

  it.each([
    ['vencido', 'El hito está vencido y no admite nuevas entregas.'],
    ['presentado', 'Ya hay un informe en revisión para este hito.'],
    ['aprobado', 'El hito ya está cerrado.'],
  ])(
    'hito %s → 409 en upload-url y en submit, sin registrar',
    async (nombre, texto) => {
      const h = hito[nombre];
      const estadoAntes = await estadoHito(h);
      const clave = `protocols/${protocoloId}/follow-up/${h}/${UUID}.pdf`;
      objetos.set(clave, { contentType: 'application/pdf', bytes: PDF });

      const a = await api()
        .post(`${base(h)}/upload-url`)
        .set('Authorization', `Bearer ${dueñoToken}`)
        .send({});
      const b = await api()
        .post(`${base(h)}/submit`)
        .set('Authorization', `Bearer ${dueñoToken}`)
        .send({ claveArchivo: clave });

      expect([a.status, b.status]).toEqual([409, 409]);
      expect(mensaje(a)).toBe(texto);
      expect(mensaje(b)).toBe(texto);
      expect(await estadoHito(h)).toBe(estadoAntes);
      expect(await informesDe(h)).toHaveLength(0);
    },
  );

  // ── Resubida con OBSERVADO ──────────────────────────────────────────────────

  it('OBSERVADO → resubida 201: 2 filas en el historial y GET con el último informe', async () => {
    const clave = await pedirYSubir(hito.observado);
    const res = await api()
      .post(`${base(hito.observado)}/submit`)
      .set('Authorization', `Bearer ${dueñoToken}`)
      .send({ claveArchivo: clave });
    expect(res.status).toBe(201);
    expect(res.body.data.tipoDocumento).toBe('ANEXO_18');

    expect(await estadoHito(hito.observado)).toBe('PRESENTADO');
    const filas = await informesDe(hito.observado);
    expect(filas).toHaveLength(2);
    expect(filas[0].pronunciamiento).toBe('OBSERVADO');
    expect(filas[1]).toMatchObject({
      id: res.body.data.id,
      pronunciamiento: null,
      ruta_archivo: clave,
    });

    const agenda = await api()
      .get(`/api/follow-up/protocols/${protocoloId}/schedule`)
      .set('Authorization', `Bearer ${secretariaToken}`);
    const h = hitoDeAgenda(agenda, hito.observado);
    expect(h.informe).toMatchObject({
      id: res.body.data.id,
      tipoDocumento: 'ANEXO_18',
      pronunciamiento: null,
    });
  });

  // ── Clave y archivo ─────────────────────────────────────────────────────────

  it('clave de otro hito → 400 sin registrar', async () => {
    const claveOtroHito = `protocols/${protocoloId}/follow-up/${hito.vencido}/${UUID}.pdf`;
    objetos.set(claveOtroHito, { contentType: 'application/pdf', bytes: PDF });
    const res = await api()
      .post(`${base(hito.claves)}/submit`)
      .set('Authorization', `Bearer ${dueñoToken}`)
      .send({ claveArchivo: claveOtroHito });
    expect(res.status).toBe(400);
    expect(mensaje(res)).toBe(
      'La clave del archivo no corresponde a este hito.',
    );
    expect(await estadoHito(hito.claves)).toBe('PENDIENTE');
    expect(await informesDe(hito.claves)).toHaveLength(0);
  });

  it('PDF inválido (cabecera distinta de %PDF-) → 400, se borra y no registra', async () => {
    const clave = await pedirYSubir(hito.claves, {
      contentType: 'application/pdf',
      bytes: Buffer.from('<html>no es pdf</html>'),
    });
    deleteSpy.mockClear();
    const res = await api()
      .post(`${base(hito.claves)}/submit`)
      .set('Authorization', `Bearer ${dueñoToken}`)
      .send({ claveArchivo: clave });
    expect(res.status).toBe(400);
    expect(mensaje(res)).toBe('El archivo no es un PDF válido.');
    expect(deleteSpy).toHaveBeenCalledWith(clave);
    expect(await estadoHito(hito.claves)).toBe('PENDIENTE');
    expect(await informesDe(hito.claves)).toHaveLength(0);
  });
});
