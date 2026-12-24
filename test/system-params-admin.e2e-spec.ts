/**
 * TSK-SIS01: E2E — consulta y edición de los parámetros del sistema.
 *
 * Registra ResponseInterceptor igual que main.ts:39. Guards reales.
 * Usuarios de prueba creados por SQL con sufijo @e2e-sis01.test, eliminados en afterAll.
 * Los parámetros son estado compartido; afterAll restaura los valores originales.
 * Solo ceish_test_db; --runInBand obligatorio.
 */
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { randomBytes } from 'crypto';
import * as bcrypt from 'bcrypt';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { GlobalValidationPipe } from '../src/shared/pipes/validation.pipe';
import { ResponseInterceptor } from '../src/shared/interceptors/response.interceptor';
import { IEmailServicePort } from '../src/modules/notifications/domain/ports/email.service.port';
import { IStorageService } from '../src/shared/storage/domain/ports/storage.service.port';
import { SystemParamsService } from '../src/modules/sistema/application/services/system-params.service';

interface Envelope<T> {
  statusCode: number;
  message: string;
  data: T;
}

interface ParamRow {
  clave: string;
  valor: number;
  descripcion: string | null;
  tipoDato: string | null;
  unidad: string;
  minimo: number;
  maximo: number;
  alcance: string;
  actualizadoPor: string | null;
  fechaActualizacion: string | null;
  valido: boolean;
}

interface UpdateResult {
  clave: string;
  valorAnterior: number;
  valor: number;
  unidad: string;
  alcance: string;
  actualizadoPor: number;
  fechaActualizacion: string;
}

interface LoginBody {
  access_token: string;
  refresh_token: string;
}

const EMAIL_SUFFIX = '@e2e-sis01.test';
const emailOf = (k: string): string => `sis01-${k}${EMAIL_SUFFIX}`;

const ROL = {
  INVESTIGADOR: 6,
  SECRETARIA: 7,
  PRESIDENTE: 8,
  EVALUADOR: 9,
} as const;

type OriginalValues = Map<
  string,
  {
    valor: string;
    actualizado_por: number | null;
    fecha_actualizacion: Date | null;
  }
>;

describe('system-params-admin (TSK-SIS01)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let password: string;
  const tokens: Record<string, string> = {};
  const userIds: Record<string, number> = {};
  let originalValues: OriginalValues;

  const api = () => request(app.getHttpServer() as never);
  const auth = (role: string) => ({ Authorization: `Bearer ${tokens[role]}` });

  async function cleanup(): Promise<void> {
    await ds.query(
      `DELETE FROM sistema.audit_log WHERE accion = 'SYSTEM_PARAM_UPDATED' AND usuario_id IN
       (SELECT id FROM catalogos.usuarios WHERE email_institucional LIKE $1)`,
      [`%${EMAIL_SUFFIX}`],
    );
    await ds.query(
      `DELETE FROM catalogos.usuarios_roles WHERE usuario_id IN
       (SELECT id FROM catalogos.usuarios WHERE email_institucional LIKE $1)`,
      [`%${EMAIL_SUFFIX}`],
    );
    await ds.query(
      `DELETE FROM catalogos.usuarios WHERE email_institucional LIKE $1`,
      [`%${EMAIL_SUFFIX}`],
    );
  }

  async function saveOriginalValues(): Promise<OriginalValues> {
    const rows: Array<{
      clave: string;
      valor: string;
      actualizado_por: number | null;
      fecha_actualizacion: Date | null;
    }> = await ds.query(
      `SELECT clave, valor, actualizado_por, fecha_actualizacion FROM sistema.parametros_sistema`,
    );
    const map: OriginalValues = new Map();
    for (const r of rows) {
      map.set(r.clave, {
        valor: r.valor,
        actualizado_por: r.actualizado_por,
        fecha_actualizacion: r.fecha_actualizacion,
      });
    }
    return map;
  }

  async function restoreOriginalValues(): Promise<void> {
    for (const [clave, orig] of originalValues) {
      await ds.query(
        `UPDATE sistema.parametros_sistema SET valor = $1, actualizado_por = $2, fecha_actualizacion = $3 WHERE clave = $4`,
        [orig.valor, orig.actualizado_por, orig.fecha_actualizacion, clave],
      );
    }
  }

  beforeAll(async () => {
    const dbName = process.env.DB_NAME || '';
    if (!dbName.includes('test')) {
      throw new Error(`ABORT: solo ceish_test_db. DB recibida: '${dbName}'`);
    }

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
      .overrideProvider(IStorageService)
      .useValue({
        uploadFile: jest.fn().mockResolvedValue('https://test.local/f.pdf'),
        getFileUrl: jest.fn().mockResolvedValue('https://test.local/f.pdf'),
        getDownloadUrl: jest.fn().mockResolvedValue('https://test.local/f.pdf'),
        deleteFile: jest.fn().mockResolvedValue(undefined),
      })
      .compile();

    app = fix.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalInterceptors(new ResponseInterceptor());
    app.useGlobalPipes(new GlobalValidationPipe());
    await app.init();
    ds = app.get(DataSource);

    const rows: Array<{ current_database: string }> = await ds.query(
      'SELECT current_database()',
    );
    const active = rows[0].current_database;
    if (!String(active).includes('test')) {
      throw new Error(`ABORT: DataSource conectado a '${active}'.`);
    }

    await cleanup();

    password = `${randomBytes(12).toString('base64url')}Aa1!`;
    const hash = await bcrypt.hash(password, 10);

    const createUser = async (key: string, rolId: number): Promise<void> => {
      const email = emailOf(key);
      const cedula = `SIS${key.slice(0, 7).padEnd(7, '0')}`;
      const [row]: Array<{ id: number }> = await ds.query(
        `INSERT INTO catalogos.usuarios
           (cedula, nombres_completos, email_institucional, password_hash, activo, email_verificado)
         VALUES ($1, $2, $3, $4, true, true) RETURNING id`,
        [cedula, `E2E SIS01 ${key}`, email, hash],
      );
      await ds.query(
        `INSERT INTO catalogos.usuarios_roles (usuario_id, rol_id) VALUES ($1, $2)`,
        [row.id, rolId],
      );
      userIds[key] = row.id;
      const res = await api().post('/api/auth/login').send({ email, password });
      if (res.status !== 201) {
        throw new Error(`Login de ${email} falló con status ${res.status}`);
      }
      const login = (res.body as Envelope<LoginBody>).data;
      tokens[key] = login.access_token;
    };

    await createUser('secretaria', ROL.SECRETARIA);
    await createUser('presidente', ROL.PRESIDENTE);
    await createUser('evaluador', ROL.EVALUADOR);
    await createUser('investigador', ROL.INVESTIGADOR);

    originalValues = await saveOriginalValues();
  }, 120_000);

  afterAll(async () => {
    try {
      if (ds?.isInitialized) {
        await restoreOriginalValues();
        const sps = app.get(SystemParamsService);
        await sps.refresh();
        await cleanup();

        const rows: Array<{ clave: string; valor: string }> = await ds.query(
          `SELECT clave, valor FROM sistema.parametros_sistema ORDER BY clave`,
        );
        for (const r of rows) {
          const orig = originalValues.get(r.clave);
          if (orig && r.valor !== orig.valor) {
            console.error(
              `RESIDUO: ${r.clave} = ${r.valor}, esperado ${orig.valor}`,
            );
          }
        }
      }
    } finally {
      if (app) await app.close();
    }
  }, 30_000);

  describe('autorización', () => {
    it('sin token → 401', async () => {
      const res = await api().get('/api/sistema/parametros');
      expect(res.status).toBe(401);
    });

    it('PRESIDENTE → 403 en GET', async () => {
      const res = await api()
        .get('/api/sistema/parametros')
        .set(auth('presidente'));
      expect(res.status).toBe(403);
    });

    it('EVALUADOR → 403 en GET', async () => {
      const res = await api()
        .get('/api/sistema/parametros')
        .set(auth('evaluador'));
      expect(res.status).toBe(403);
    });

    it('INVESTIGADOR → 403 en GET', async () => {
      const res = await api()
        .get('/api/sistema/parametros')
        .set(auth('investigador'));
      expect(res.status).toBe(403);
    });

    it('PRESIDENTE → 403 en PUT', async () => {
      const res = await api()
        .put('/api/sistema/parametros/plazo_subsanacion_documental_dias')
        .set(auth('presidente'))
        .send({ valor: 25 });
      expect(res.status).toBe(403);
    });

    it('EVALUADOR → 403 en PUT', async () => {
      const res = await api()
        .put('/api/sistema/parametros/plazo_revision_oficio_dias')
        .set(auth('evaluador'))
        .send({ valor: 5 });
      expect(res.status).toBe(403);
    });

    it('INVESTIGADOR → 403 en PUT', async () => {
      const res = await api()
        .put('/api/sistema/parametros/plazo_condicion_dias')
        .set(auth('investigador'))
        .send({ valor: 20 });
      expect(res.status).toBe(403);
    });
  });

  describe('GET /api/sistema/parametros', () => {
    it('SECRETARIA obtiene las 13 claves con la forma esperada', async () => {
      const res = await api()
        .get('/api/sistema/parametros')
        .set(auth('secretaria'));
      expect(res.status).toBe(200);
      const envelope = res.body as Envelope<{
        statusCode: number;
        message: string;
        data: ParamRow[];
      }>;
      const data = envelope.data.data;
      expect(data).toHaveLength(15);

      const first = data[0];
      expect(first).toHaveProperty('clave');
      expect(first).toHaveProperty('valor');
      expect(first).toHaveProperty('descripcion');
      expect(first).toHaveProperty('tipoDato');
      expect(first).toHaveProperty('unidad');
      expect(first).toHaveProperty('minimo');
      expect(first).toHaveProperty('maximo');
      expect(first).toHaveProperty('alcance');
      expect(first).toHaveProperty('valido');

      const claves = data.map((d) => d.clave);
      const sorted = [...claves].sort();
      expect(claves).toEqual(sorted);
    });

    it('todas las claves tienen valido: true con los valores iniciales', async () => {
      const res = await api()
        .get('/api/sistema/parametros')
        .set(auth('secretaria'));
      const envelope = res.body as Envelope<{
        statusCode: number;
        message: string;
        data: ParamRow[];
      }>;
      const data = envelope.data.data;
      for (const d of data) {
        expect(d.valido).toBe(true);
      }
    });
  });

  describe('PUT /api/sistema/parametros/:clave', () => {
    afterEach(async () => {
      await restoreOriginalValues();
      const sps = app.get(SystemParamsService);
      await sps.refresh();
    });

    it('clave desconocida → 404', async () => {
      const res = await api()
        .put('/api/sistema/parametros/clave_inventada')
        .set(auth('secretaria'))
        .send({ valor: 10 });
      expect(res.status).toBe(404);
    });

    it('texto → 400', async () => {
      const res = await api()
        .put('/api/sistema/parametros/plazo_subsanacion_documental_dias')
        .set(auth('secretaria'))
        .send({ valor: 'abc' });
      expect(res.status).toBe(400);
    });

    it('decimal → 400', async () => {
      const res = await api()
        .put('/api/sistema/parametros/plazo_subsanacion_documental_dias')
        .set(auth('secretaria'))
        .send({ valor: 10.5 });
      expect(res.status).toBe(400);
    });

    it('0 → 400', async () => {
      const res = await api()
        .put('/api/sistema/parametros/plazo_subsanacion_documental_dias')
        .set(auth('secretaria'))
        .send({ valor: 0 });
      expect(res.status).toBe(400);
    });

    it('negativo → 400', async () => {
      const res = await api()
        .put('/api/sistema/parametros/plazo_subsanacion_documental_dias')
        .set(auth('secretaria'))
        .send({ valor: -5 });
      expect(res.status).toBe(400);
    });

    it('null → 400', async () => {
      const res = await api()
        .put('/api/sistema/parametros/plazo_subsanacion_documental_dias')
        .set(auth('secretaria'))
        .send({ valor: null });
      expect(res.status).toBe(400);
    });

    it('vacío → 400', async () => {
      const res = await api()
        .put('/api/sistema/parametros/plazo_subsanacion_documental_dias')
        .set(auth('secretaria'))
        .send({});
      expect(res.status).toBe(400);
    });

    it('fuera de rango (arriba) → 400 con mensaje del rango', async () => {
      const res = await api()
        .put('/api/sistema/parametros/plazo_revision_oficio_dias')
        .set(auth('secretaria'))
        .send({ valor: 91 });
      expect(res.status).toBe(400);
      const msg = (res.body as { message: string }).message;
      expect(msg).toMatch(/1.*90/);
    });

    it('fuera de rango (abajo, plazo_condicion_dias 0) → 400', async () => {
      const res = await api()
        .put('/api/sistema/parametros/plazo_condicion_dias')
        .set(auth('secretaria'))
        .send({ valor: 0 });
      expect(res.status).toBe(400);
    });

    it('regla offset_1 <= offset_2 → 400', async () => {
      const res = await api()
        .put('/api/sistema/parametros/aviso_hito_seguimiento_offset_1_dias')
        .set(auth('secretaria'))
        .send({ valor: 1 });
      expect(res.status).toBe(400);
      const msg = (res.body as { message: string }).message;
      expect(msg).toMatch(/aviso/i);
    });

    it('reglas de renovación offset_1 > offset_2 > offset_3 → 400 si no se cumplen', async () => {
      const r1 = await api()
        .put('/api/sistema/parametros/alerta_renovacion_offset_1_dias')
        .set(auth('secretaria'))
        .send({ valor: 30 });
      expect(r1.status).toBe(400);

      const r2 = await api()
        .put('/api/sistema/parametros/alerta_renovacion_offset_2_dias')
        .set(auth('secretaria'))
        .send({ valor: 60 });
      expect(r2.status).toBe(400);

      const r3 = await api()
        .put('/api/sistema/parametros/alerta_renovacion_offset_2_dias')
        .set(auth('secretaria'))
        .send({ valor: 7 });
      expect(r3.status).toBe(400);

      const r4 = await api()
        .put('/api/sistema/parametros/alerta_renovacion_offset_3_dias')
        .set(auth('secretaria'))
        .send({ valor: 30 });
      expect(r4.status).toBe(400);
    });

    it('PUT válido → 200 con valorAnterior, actualizado_por y fecha', async () => {
      const res = await api()
        .put('/api/sistema/parametros/plazo_observaciones_seguimiento_dias')
        .set(auth('secretaria'))
        .send({ valor: 20 });
      expect(res.status).toBe(200);
      const envelope = res.body as Envelope<{
        statusCode: number;
        message: string;
        data: UpdateResult;
      }>;
      const data = envelope.data.data;
      expect(data.valorAnterior).toBe(15);
      expect(data.valor).toBe(20);
      expect(data.actualizadoPor).toBe(userIds.secretaria);
      expect(data.fechaActualizacion).toBeDefined();
    });

    it('PUT válido se refleja en GET', async () => {
      await api()
        .put('/api/sistema/parametros/plazo_observaciones_seguimiento_dias')
        .set(auth('secretaria'))
        .send({ valor: 20 });

      const res = await api()
        .get('/api/sistema/parametros')
        .set(auth('secretaria'));
      const envelope = res.body as Envelope<{
        statusCode: number;
        message: string;
        data: ParamRow[];
      }>;
      const data = envelope.data.data;
      const obs = data.find(
        (d) => d.clave === 'plazo_observaciones_seguimiento_dias',
      );
      expect(obs).toBeDefined();
      expect(obs!.valor).toBe(20);
      expect(obs!.actualizadoPor).toBeTruthy();
    });

    it('PUT válido refresca SystemParamsService', async () => {
      await api()
        .put('/api/sistema/parametros/plazo_observaciones_seguimiento_dias')
        .set(auth('secretaria'))
        .send({ valor: 20 });

      const sps = app.get(SystemParamsService);
      expect(sps.get('plazo_observaciones_seguimiento_dias')).toBe(20);
    });

    it('PUT con valor igual al actual → 200 con mensaje "no cambió"', async () => {
      const [{ valor }]: Array<{ valor: string }> = await ds.query(
        `SELECT valor FROM sistema.parametros_sistema WHERE clave = 'plazo_subsanacion_documental_dias'`,
      );
      const res = await api()
        .put('/api/sistema/parametros/plazo_subsanacion_documental_dias')
        .set(auth('secretaria'))
        .send({ valor: parseInt(valor, 10) });
      expect(res.status).toBe(200);
      const envelope = res.body as Envelope<{ message: string }>;
      expect(envelope.data.message).toMatch(/no cambió/i);
    });

    it('evento de auditoría SYSTEM_PARAM_UPDATED con valor anterior', async () => {
      await api()
        .put('/api/sistema/parametros/plazo_observaciones_seguimiento_dias')
        .set(auth('secretaria'))
        .send({ valor: 7 });

      const [audit]: Array<{
        accion: string;
        datos_anteriores: Record<string, unknown> | null;
        datos_nuevos: Record<string, unknown> | null;
      }> = await ds.query(
        `SELECT accion, datos_anteriores, datos_nuevos FROM sistema.audit_log
         WHERE accion = 'SYSTEM_PARAM_UPDATED' AND usuario_id = $1
         ORDER BY id DESC LIMIT 1`,
        [userIds.secretaria],
      );
      expect(audit).toBeDefined();
      expect(audit.accion).toBe('SYSTEM_PARAM_UPDATED');
      expect(audit.datos_anteriores).toMatchObject({
        clave: 'plazo_observaciones_seguimiento_dias',
        valorAnterior: 15,
      });
      expect(audit.datos_nuevos).toMatchObject({
        clave: 'plazo_observaciones_seguimiento_dias',
        valorNuevo: 7,
      });
    });

    it('PUT con valor igual no crea evento de auditoría', async () => {
      const countBefore: Array<{ c: string }> = await ds.query(
        `SELECT count(*)::text AS c FROM sistema.audit_log
         WHERE accion = 'SYSTEM_PARAM_UPDATED' AND usuario_id = $1`,
        [userIds.secretaria],
      );

      const [{ valor }]: Array<{ valor: string }> = await ds.query(
        `SELECT valor FROM sistema.parametros_sistema WHERE clave = 'plazo_subsanacion_documental_dias'`,
      );
      await api()
        .put('/api/sistema/parametros/plazo_subsanacion_documental_dias')
        .set(auth('secretaria'))
        .send({ valor: parseInt(valor, 10) });

      const countAfter: Array<{ c: string }> = await ds.query(
        `SELECT count(*)::text AS c FROM sistema.audit_log
         WHERE accion = 'SYSTEM_PARAM_UPDATED' AND usuario_id = $1`,
        [userIds.secretaria],
      );
      expect(countAfter[0].c).toBe(countBefore[0].c);
    });

    it('caso inválido no cambia el valor en la base', async () => {
      const [before]: Array<{ valor: string }> = await ds.query(
        `SELECT valor FROM sistema.parametros_sistema WHERE clave = 'plazo_revision_oficio_dias'`,
      );
      await api()
        .put('/api/sistema/parametros/plazo_revision_oficio_dias')
        .set(auth('secretaria'))
        .send({ valor: 999 });
      const [after]: Array<{ valor: string }> = await ds.query(
        `SELECT valor FROM sistema.parametros_sistema WHERE clave = 'plazo_revision_oficio_dias'`,
      );
      expect(after.valor).toBe(before.valor);
    });
  });

  describe('verificación final', () => {
    it('las 13 claves están en su valor original', async () => {
      await restoreOriginalValues();
      const rows: Array<{ clave: string; valor: string }> = await ds.query(
        `SELECT clave, valor FROM sistema.parametros_sistema ORDER BY clave`,
      );
      expect(rows).toHaveLength(15);
      for (const r of rows) {
        const orig = originalValues.get(r.clave);
        expect(orig).toBeDefined();
        expect(r.valor).toBe(orig!.valor);
      }
    });
  });
});
