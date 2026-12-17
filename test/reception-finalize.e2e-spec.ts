/**
 * TSK-015-DT01 y TSK-015-DT35 (spec-003 RF-14.18, v1.7.42; en el frontend, TSK-F02-14 y TSK-F02-13).
 *  - Finalizar o verificar una recepción de la versión vigente ya cerrada (10, 11, 12) → 409 sin
 *    escribir nada, sin constancia (Anexo 7) ni correos.
 *  - Dos finalize simultáneos: uno 201 y otro 409. La prueba retiene la fila de la recepción con
 *    otra conexión hasta que las dos peticiones esperan el bloqueo, para que el cruce no dependa
 *    del azar.
 *  - Una v2 con la recepción abierta se finaliza.
 *  - GET validation-detail muestra el estado real de la recepción (COMPLETO / isComplete true).
 * AppModule real sobre ceish_test_db; mocks solo de correo, storage, auditoría y PDF.
 * Datos ZZ_TEST_DT01_ con limpieza al inicio y al final. Residuos = 0.
 */

jest.mock('../src/shared/middleware/dos-defense.config', () => {
  const actual = jest.requireActual<
    typeof import('../src/shared/middleware/dos-defense.config')
  >('../src/shared/middleware/dos-defense.config');
  return {
    ...actual,
    DOS_DEFENSE_CONFIG: {
      ...actual.DOS_DEFENSE_CONFIG,
      MAX_PETICIONES: 10_000,
      MAX_PETICIONES_AUTH: 10_000,
      MAX_PETICIONES_MEDIA: 10_000,
      MAX_INFRACCIONES: 10_000,
      DURACION_BLOQUEO_MS: 0,
    },
  };
});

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
import type { Server } from 'http';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { GlobalValidationPipe } from '../src/shared/pipes/validation.pipe';
import { ResponseInterceptor } from '../src/shared/interceptors/response.interceptor';
import { IEmailServicePort } from '../src/modules/notifications/domain/ports/email.service.port';
import { AuditService } from '../src/modules/audit/application/services/audit.service';
import { IStorageService } from '../src/shared/storage/domain/ports/storage.service.port';
import { PdfGeneratorService } from '../src/shared/utils/pdf-generator.service';
import { RequirementsService } from '../src/modules/protocols/application/services/requirements.service';
import { StudyTypeCode } from '../src/modules/protocols/domain/enums/study-type.enum';

const PREFIX = 'ZZ_TEST_DT01_';
const EMAIL_DOMAIN = '@e2e-dt01.test';
const ESTADO_EN_CONTROL = 21;
const MENSAJE_CERRADA = (estado: string): string =>
  `La recepción de la versión vigente ya está cerrada (${estado}); no se puede volver a finalizar ni verificar.`;

type Respuesta = request.Response;
type FilaRecepcion = Record<string, unknown>;

describe('TSK-015-DT01 / DT35 — cierre único de la recepción (ceish_test_db)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let tipoEstudioIo: number;
  let investigadorId: number;
  let secretariaToken: string;
  let requeridos: Array<{ code: string; name: string }> = [];
  let contador = 0;

  const correo = {
    sendPasswordReset: jest.fn(),
    sendWelcomeEmail: jest.fn(),
    sendEmailConfirmation: jest.fn(),
    sendAccountInvitation: jest.fn(),
    sendResolutionEmail: jest.fn(),
    sendReceptionIncomplete: jest.fn(),
    sendReceptionComplete: jest.fn(),
    notifyPresidentNewProtocol: jest.fn(),
    sendHtml: jest.fn(),
  };
  const pdf = {
    generateReceptionCertificate: jest.fn(),
  };

  const api = () => request(app.getHttpServer() as Server);
  const auth = () => ({ Authorization: `Bearer ${secretariaToken}` });

  function limpiarMocks(): void {
    for (const mock of [...Object.values(correo), ...Object.values(pdf)]) {
      mock.mockClear();
    }
  }

  async function cleanup(): Promise<void> {
    const protocolos = `SELECT id FROM public.protocolos WHERE titulo LIKE '${PREFIX}%'`;
    await ds.query(
      `DELETE FROM recepcion.documentos WHERE protocolo_id IN (${protocolos})`,
    );
    await ds.query(
      `DELETE FROM recepcion.recepciones WHERE version_id IN
         (SELECT id FROM public.versiones_protocolo WHERE protocolo_id IN (${protocolos}))`,
    );
    await ds.query(
      `DELETE FROM public.protocolo_requisitos WHERE protocolo_id IN (${protocolos})`,
    );
    await ds.query(
      `UPDATE public.protocolos SET version_actual_id = NULL WHERE titulo LIKE '${PREFIX}%'`,
    );
    await ds.query(
      `DELETE FROM public.versiones_protocolo WHERE protocolo_id IN (${protocolos})`,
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

  async function contarResiduos(): Promise<number> {
    const [r] = await ds.query<Array<{ c: number }>>(
      `SELECT (SELECT count(*)::int FROM public.protocolos WHERE titulo LIKE $1)
            + (SELECT count(*)::int FROM catalogos.usuarios WHERE email_institucional LIKE $2) AS c`,
      [`${PREFIX}%`, `%${EMAIL_DOMAIN}`],
    );
    return r.c;
  }

  async function usuario(
    clave: string,
    rol: string,
    hash: string,
  ): Promise<number> {
    const [u] = await ds.query<Array<{ id: number }>>(
      `INSERT INTO catalogos.usuarios
         (cedula, nombres_completos, email_institucional, password_hash, activo, email_verificado)
       VALUES ($1, $2, $3, $4, true, true) RETURNING id`,
      [
        `ZZD01${clave}`,
        `${PREFIX}${clave}`,
        `${clave.toLowerCase()}${EMAIL_DOMAIN}`,
        hash,
      ],
    );
    await ds.query(
      `INSERT INTO catalogos.usuarios_roles (usuario_id, rol_id)
       SELECT $1, id FROM catalogos.roles WHERE codigo = $2`,
      [u.id, rol],
    );
    return u.id;
  }

  /** Versión con su recepción y su checklist (todo APROBADO salvo que se pida un faltante). */
  async function version(
    protocoloId: number,
    numero: number,
    estadoRecepcion: number,
    conFaltante = false,
  ): Promise<number> {
    const [v] = await ds.query<Array<{ id: number }>>(
      `INSERT INTO public.versiones_protocolo (protocolo_id, numero_version, estado_id)
       VALUES ($1, $2, $3) RETURNING id`,
      [protocoloId, numero, ESTADO_EN_CONTROL],
    );
    await ds.query(
      `INSERT INTO recepcion.recepciones (version_id, estado_id, creado_por)
       VALUES ($1, $2, $3)`,
      [v.id, estadoRecepcion, investigadorId],
    );
    for (const [i, r] of requeridos.entries()) {
      await ds.query(
        `INSERT INTO public.protocolo_requisitos
           (protocolo_id, version_id, codigo_requisito, nombre_requisito, estado)
         VALUES ($1, $2, $3, $4, $5)`,
        [
          protocoloId,
          v.id,
          r.code,
          r.name,
          conFaltante && i === 0 ? 'NO_PRESENTADO' : 'APROBADO',
        ],
      );
    }
    return v.id;
  }

  /** Protocolo con la v1 vigente y su recepción en `estadoRecepcion` (15 = en revisión). */
  async function protocolo(
    clave: string,
    opciones: {
      estadoRecepcion?: number;
      conFaltante?: boolean;
      codigo?: string;
    } = {},
  ): Promise<{ protocoloId: number; v1Id: number }> {
    contador += 1;
    const [p] = await ds.query<Array<{ id: number }>>(
      `INSERT INTO public.protocolos
         (titulo, investigador_principal_id, tipo_estudio_id, estado_id, version, codigo_ceish)
       VALUES ($1, $2, $3, $4, 1, $5) RETURNING id`,
      [
        `${PREFIX}${clave}_${contador}`,
        investigadorId,
        tipoEstudioIo,
        ESTADO_EN_CONTROL,
        opciones.codigo ?? null,
      ],
    );
    const v1Id = await version(
      p.id,
      1,
      opciones.estadoRecepcion ?? 15,
      opciones.conFaltante,
    );
    await ds.query(
      `UPDATE public.protocolos SET version_actual_id = $1 WHERE id = $2`,
      [v1Id, p.id],
    );
    return { protocoloId: p.id, v1Id };
  }

  async function recepcion(versionId: number): Promise<FilaRecepcion> {
    const [r] = await ds.query<FilaRecepcion[]>(
      `SELECT * FROM recepcion.recepciones WHERE version_id = $1`,
      [versionId],
    );
    return r;
  }

  /** Estado observable de la base para un protocolo: recepciones, protocolo y versiones. */
  async function foto(protocoloId: number): Promise<unknown> {
    return {
      recepciones: await ds.query<unknown[]>(
        `SELECT r.* FROM recepcion.recepciones r
           JOIN public.versiones_protocolo v ON v.id = r.version_id
          WHERE v.protocolo_id = $1 ORDER BY r.id`,
        [protocoloId],
      ),
      protocolo: await ds.query<unknown[]>(
        `SELECT codigo_ceish, estado_id, version_actual_id, actualizado_en
           FROM public.protocolos WHERE id = $1`,
        [protocoloId],
      ),
      versiones: await ds.query<unknown[]>(
        `SELECT id, numero_version, estado_id FROM public.versiones_protocolo
          WHERE protocolo_id = $1 ORDER BY id`,
        [protocoloId],
      ),
    };
  }

  function finalizar(protocoloId: number): Promise<Respuesta> {
    return api()
      .post(`/api/reception/protocol/${protocoloId}/finalize`)
      .set(auth())
      .send({})
      .then((r) => r);
  }

  function verificar(
    protocoloId: number,
    cuerpo: { isComplete: boolean; missingItemsList?: string },
  ): Promise<Respuesta> {
    return api()
      .patch(`/api/reception/protocol/${protocoloId}/verify`)
      .set(auth())
      .send(cuerpo)
      .then((r) => r);
  }

  async function detalle(
    protocoloId: number,
  ): Promise<{ status: string; isComplete: boolean }> {
    const res = await api()
      .get(`/api/reception/protocol/${protocoloId}/validation-detail`)
      .set(auth());
    expect(res.status).toBe(200);
    const body = res.body as {
      data: { globalStatus: { status: string; isComplete: boolean } };
    };
    return {
      status: body.data.globalStatus.status,
      isComplete: body.data.globalStatus.isComplete,
    };
  }

  function envios(): Record<string, number> {
    return {
      constancias: pdf.generateReceptionCertificate.mock.calls.length,
      correosCompleto: correo.sendReceptionComplete.mock.calls.length,
      avisosPresidencia: correo.notifyPresidentNewProtocol.mock.calls.length,
      correosIncompleto: correo.sendReceptionIncomplete.mock.calls.length,
    };
  }

  /**
   * Espera a que `n` conexiones de esta base queden bloqueadas detrás de la conexión `pid`: la
   * primera espera a `pid` y la segunda, a la primera (cola de bloqueos de la fila).
   */
  async function esperarBloqueadas(pid: number, n: number): Promise<void> {
    const limite = Date.now() + 20_000;
    while (Date.now() < limite) {
      const [r] = await ds.query<Array<{ c: number }>>(
        `SELECT count(*)::int AS c FROM pg_stat_activity
          WHERE datname = current_database() AND pid <> $1
            AND cardinality(pg_blocking_pids(pid)) > 0`,
        [pid],
      );
      if (r.c >= n) return;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error(`No llegaron ${n} peticiones al bloqueo de la recepción`);
  }

  beforeAll(async () => {
    const dbName = process.env.DB_NAME || '';
    if (!dbName.includes('test')) {
      throw new Error(
        `ABORT: Solo se permite ceish_test_db. DB recibida: '${dbName}'`,
      );
    }
    for (const mock of Object.values(correo)) {
      mock.mockResolvedValue(undefined);
    }
    pdf.generateReceptionCertificate.mockResolvedValue(Buffer.from('%PDF-'));

    const fix: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(IEmailServicePort)
      .useValue(correo)
      .overrideProvider(PdfGeneratorService)
      .useValue(pdf)
      .overrideProvider(AuditService)
      .useValue({ createLog: jest.fn().mockResolvedValue(undefined) })
      .overrideProvider(IStorageService)
      .useValue({
        uploadFile: jest.fn().mockResolvedValue(undefined),
        getDownloadUrl: jest.fn().mockResolvedValue('https://test.local/f.pdf'),
        getMetadata: jest.fn().mockResolvedValue({}),
        deleteFile: jest.fn().mockResolvedValue(undefined),
      })
      .compile();

    app = fix.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalInterceptors(new ResponseInterceptor()); // igual que main.ts
    app.useGlobalPipes(new GlobalValidationPipe());
    await app.init();

    ds = app.get(DataSource);
    const [{ current_database }] = await ds.query<
      Array<{ current_database: string }>
    >('SELECT current_database()');
    if (!current_database.includes('test')) {
      throw new Error(`ABORT: DataSource conectado a '${current_database}'.`);
    }

    await cleanup();

    const [io] = await ds.query<Array<{ id: number }>>(
      `SELECT id FROM catalogos.tipos_estudio WHERE codigo = 'IO'`,
    );
    tipoEstudioIo = io.id;

    // Contraseña generada en cada ejecución; no se imprime ni se guarda.
    const password = `${randomBytes(18).toString('base64url')}Aa1!`;
    const hash = await bcrypt.hash(password, 10);
    investigadorId = await usuario('INV', 'INVESTIGADOR', hash);
    await usuario('SEC', 'SECRETARIA', hash);
    const login = await api()
      .post('/api/auth/login')
      .send({ email: `sec${EMAIL_DOMAIN}`, password });
    const token = (login.body as { data?: { access_token?: string } }).data
      ?.access_token;
    if (login.status !== 201 || typeof token !== 'string') {
      throw new Error(`Login de SECRETARIA falló con status ${login.status}`);
    }
    secretariaToken = token;

    const calculados = await app
      .get(RequirementsService, { strict: false })
      .calcularRequeridos(StudyTypeCode.IO, {
        muestras: false,
        vulnerable: false,
        multicentrico: false,
        institucionesPublicas: false,
        poblacionIndigena: false,
        tesis: false,
      });
    requeridos = calculados
      .filter((r) => r.isRequired)
      .map((r) => ({ code: r.code, name: r.name }));
    if (requeridos.length === 0) {
      throw new Error(
        'El catálogo no devuelve requisitos obligatorios para IO',
      );
    }
  }, 120_000);

  afterAll(async () => {
    if (!ds) return;
    await cleanup();
    const residuos = await contarResiduos();
    if (app) await app.close();
    if (residuos !== 0) {
      throw new Error(`Residuos ${PREFIX}: ${residuos}`);
    }
  });

  beforeEach(() => limpiarMocks());

  it('finalize sobre una recepción abierta → 201, recepción en 10, código CEISH, una constancia y un correo', async () => {
    const { protocoloId, v1Id } = await protocolo('abierta');

    const res = await finalizar(protocoloId);

    expect(res.status).toBe(201);
    expect((await recepcion(v1Id)).estado_id).toBe(10);
    const [p] = await ds.query<Array<{ codigo_ceish: string | null }>>(
      `SELECT codigo_ceish FROM public.protocolos WHERE id = $1`,
      [protocoloId],
    );
    expect(p.codigo_ceish).toMatch(/^CEISH-ESPOCH-/);
    expect(envios()).toEqual({
      constancias: 1,
      correosCompleto: 1,
      avisosPresidencia: 1,
      correosIncompleto: 0,
    });
  }, 60_000);

  it('segundo finalize → 409 con el mensaje, sin constancia ni correos nuevos y sin cambios en la base', async () => {
    const { protocoloId } = await protocolo('repetido');
    expect((await finalizar(protocoloId)).status).toBe(201);
    const antes = await foto(protocoloId);
    limpiarMocks();

    const res = await finalizar(protocoloId);

    expect(res.status).toBe(409);
    expect(JSON.stringify(res.body)).toContain(MENSAJE_CERRADA('COMPLETO'));
    expect(await foto(protocoloId)).toEqual(antes);
    expect(envios()).toEqual({
      constancias: 0,
      correosCompleto: 0,
      avisosPresidencia: 0,
      correosIncompleto: 0,
    });
  }, 60_000);

  it('dos finalize simultáneos → uno 201 y otro 409; una constancia y un correo', async () => {
    const { protocoloId, v1Id } = await protocolo('concurrente', {
      codigo: `${PREFIX}CONC`,
    });
    // Otra conexión retiene la fila hasta que las dos peticiones esperan el bloqueo.
    const retener = ds.createQueryRunner();
    await retener.connect();
    let respuestas: Respuesta[];
    try {
      await retener.startTransaction();
      await retener.query(
        `SELECT id FROM recepcion.recepciones WHERE version_id = $1 FOR UPDATE`,
        [v1Id],
      );
      const [{ pid }] = (await retener.query(
        'SELECT pg_backend_pid() AS pid',
      )) as Array<{ pid: number }>;
      const peticiones = Promise.all([
        finalizar(protocoloId),
        finalizar(protocoloId),
      ]);
      let fallo: Error | undefined;
      try {
        await esperarBloqueadas(pid, 2);
      } catch (error) {
        fallo = error as Error;
      } finally {
        await retener.commitTransaction();
      }
      // Aun si el sondeo falla, se esperan las dos peticiones para no dejar trabajo en curso.
      respuestas = await peticiones;
      if (fallo) throw fallo;
    } finally {
      await retener.release();
    }

    expect(respuestas.map((r) => r.status).sort()).toEqual([201, 409]);
    const perdedora = respuestas.find((r) => r.status === 409);
    expect(JSON.stringify(perdedora?.body)).toContain(
      MENSAJE_CERRADA('COMPLETO'),
    );
    expect((await recepcion(v1Id)).estado_id).toBe(10);
    expect(envios()).toEqual({
      constancias: 1,
      correosCompleto: 1,
      avisosPresidencia: 1,
      correosIncompleto: 0,
    });
  }, 60_000);

  it('v2 con la recepción abierta → se finaliza; la recepción de la v1 no cambia', async () => {
    const { protocoloId, v1Id } = await protocolo('v2', {
      estadoRecepcion: 10,
      codigo: `${PREFIX}V2`,
    });
    const v2Id = await version(protocoloId, 2, 15);
    await ds.query(
      `UPDATE public.protocolos SET version_actual_id = $1 WHERE id = $2`,
      [v2Id, protocoloId],
    );
    const v1Antes = await recepcion(v1Id);

    const res = await finalizar(protocoloId);

    expect(res.status).toBe(201);
    expect((await recepcion(v2Id)).estado_id).toBe(10);
    expect(await recepcion(v1Id)).toEqual(v1Antes);
    expect(envios()).toMatchObject({ constancias: 1, correosCompleto: 1 });
  }, 60_000);

  it('validation-detail muestra el estado real: EN_REVISION_SECRETARIA antes y COMPLETO / isComplete true después de finalizar', async () => {
    const { protocoloId } = await protocolo('detalle');
    expect(await detalle(protocoloId)).toEqual({
      status: 'EN_REVISION_SECRETARIA',
      isComplete: false,
    });

    expect((await finalizar(protocoloId)).status).toBe(201);

    expect(await detalle(protocoloId)).toEqual({
      status: 'COMPLETO',
      isComplete: true,
    });
  }, 60_000);

  it('finalize que deja la recepción INCOMPLETO y un segundo finalize → 409 sin otro correo de faltantes', async () => {
    const { protocoloId, v1Id } = await protocolo('incompleto', {
      conFaltante: true,
    });
    expect((await finalizar(protocoloId)).status).toBe(201);
    expect((await recepcion(v1Id)).estado_id).toBe(11);
    expect(envios().correosIncompleto).toBe(1);
    const antes = await foto(protocoloId);
    limpiarMocks();

    const res = await finalizar(protocoloId);

    expect(res.status).toBe(409);
    expect(JSON.stringify(res.body)).toContain(MENSAJE_CERRADA('INCOMPLETO'));
    expect(await foto(protocoloId)).toEqual(antes);
    expect(envios().correosIncompleto).toBe(0);
  }, 60_000);

  it('verify (D4) sobre una recepción cerrada → 409 por las dos ramas, sin cambios en la base', async () => {
    const { protocoloId } = await protocolo('verify');
    expect((await finalizar(protocoloId)).status).toBe(201);
    const antes = await foto(protocoloId);
    limpiarMocks();

    const completa = await verificar(protocoloId, { isComplete: true });
    const incompleta = await verificar(protocoloId, {
      isComplete: false,
      missingItemsList: `${PREFIX}faltante`,
    });

    expect([completa.status, incompleta.status]).toEqual([409, 409]);
    expect(JSON.stringify(incompleta.body)).toContain(
      MENSAJE_CERRADA('COMPLETO'),
    );
    expect(await foto(protocoloId)).toEqual(antes);
    expect(envios()).toEqual({
      constancias: 0,
      correosCompleto: 0,
      avisosPresidencia: 0,
      correosIncompleto: 0,
    });
  }, 60_000);
});
