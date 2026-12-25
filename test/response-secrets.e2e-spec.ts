/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */

/**
 * TSK-SEC-05 — HU-001 q) (decisión 171): ninguna respuesta GET trae un hash.
 *
 * Lee las rutas GET del router de la aplicación y las llama con cada rol, con login real contra
 * ceish_test_db. Una ruta nueva sin parámetros entra sola; una con parámetros que no estén en
 * PARAMS hace fallar la prueba. Crea usuarios @e2e-response-secrets.test y datos ZZ_TEST_SEC05_.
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

import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import request from 'supertest';
import * as bcrypt from 'bcrypt';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { GlobalValidationPipe } from '../src/shared/pipes/validation.pipe';
import { HttpExceptionFilter } from '../src/shared/filters/http-exception.filter';
import { ResponseInterceptor } from '../src/shared/interceptors/response.interceptor';
import { IEmailServicePort } from '../src/modules/notifications/domain/ports/email.service.port';
import { IStorageService } from '../src/shared/storage/domain/ports/storage.service.port';

type Rol = 'SECRETARIA' | 'PRESIDENTE' | 'EVALUADOR' | 'INV';

interface Usuario {
  id: number;
  email: string;
  cedula: string;
}

interface Respuesta {
  ruta: string;
  rol: Rol;
  status: number;
  body: unknown;
}

const EMAIL_DOMAIN = '@e2e-response-secrets.test';
const PREFIX = 'ZZ_TEST_SEC05_';
const CONVOCATORIA = 'ZZSEC05';
const PWD = 'E2eSecretos_001!';
const ROLES: Rol[] = ['SECRETARIA', 'PRESIDENTE', 'EVALUADOR', 'INV'];

const SECRET_KEY =
  /^(password_?hash|refresh_?token_?hash|confirmation_?token_?hash|reset_?password_?token_?hash|token_(confirmacion|recuperacion)_hash)$/i;
const BCRYPT_VALUE = /^\$2[aby]\$\d{2}\$/;

/** Rutas de los 4 endpoints de la decisión 169 y dónde está el protocolo en cada elemento. */
const LIMITADOS: Array<{ ruta: string; roles: Rol[]; clave?: string }> = [
  {
    ruta: '/api/evaluations/calls/protocols/pending',
    roles: ['SECRETARIA', 'PRESIDENTE'],
  },
  {
    ruta: '/api/evaluations/protocols/pending-peer-assignment',
    roles: ['SECRETARIA', 'PRESIDENTE'],
  },
  {
    ruta: '/api/evaluations/calls/:id/protocols',
    roles: ['SECRETARIA', 'PRESIDENTE', 'EVALUADOR'],
    clave: 'protocolo',
  },
  {
    ruta: '/api/evaluations/peer-assignments/my-pending',
    roles: ['EVALUADOR'],
    clave: 'protocol',
  },
];

/** Recorre un JSON y llama a `visitar` con cada clave y valor. */
function recorrer(
  valor: unknown,
  visitar: (clave: string, valor: unknown, camino: string) => void,
  camino = '',
): void {
  if (!valor || typeof valor !== 'object') return;
  for (const [clave, hijo] of Object.entries(valor)) {
    const aqui = Array.isArray(valor) ? `${camino}[]` : `${camino}.${clave}`;
    visitar(clave, hijo, aqui);
    recorrer(hijo, visitar, aqui);
  }
}

describe('TSK-SEC-05 — ninguna respuesta GET trae secretos (ceish_test_db)', () => {
  let app: INestApplication;
  let ds: DataSource;
  const usuarios = {} as Record<Rol, Usuario>;
  const respuestas: Respuesta[] = [];
  const hashes = new Set<string>();
  const protocolos: number[] = [];
  let rutas: string[] = [];
  let params: Record<string, string> = {};

  const PROTOCOLOS = `SELECT id FROM public.protocolos WHERE starts_with(titulo, '${PREFIX}')`;
  const VERSIONES = `SELECT id FROM public.versiones_protocolo WHERE protocolo_id IN (${PROTOCOLOS})`;
  const ASIGNACIONES = `SELECT id FROM evaluacion.asignaciones_evaluacion WHERE version_id IN (${VERSIONES})`;
  const USUARIOS = `SELECT id FROM catalogos.usuarios WHERE email_institucional LIKE '%${EMAIL_DOMAIN}'`;

  const query = <T>(sql: string, valores?: unknown[]): Promise<T[]> =>
    ds.query<T[]>(sql, valores);

  async function cleanup(): Promise<void> {
    for (const sql of [
      `DELETE FROM evaluacion.convocatorias WHERE starts_with(numero_convocatoria, '${CONVOCATORIA}')`,
      `DELETE FROM recepcion.recepciones WHERE version_id IN (${VERSIONES})`,
      `DELETE FROM evaluacion.asignaciones_pares_riesgo WHERE protocolo_id IN (${PROTOCOLOS})`,
      `DELETE FROM sistema.notificaciones WHERE usuario_id IN (${USUARIOS})`,
      `DELETE FROM sistema.audit_log WHERE usuario_id IN (${USUARIOS})`,
      `DELETE FROM evaluacion.evaluaciones WHERE asignacion_id IN (${ASIGNACIONES})`,
      `DELETE FROM evaluacion.asignaciones_evaluacion WHERE version_id IN (${VERSIONES})`,
      `UPDATE public.protocolos SET version_actual_id = NULL WHERE starts_with(titulo, '${PREFIX}')`,
      `DELETE FROM public.versiones_protocolo WHERE protocolo_id IN (${PROTOCOLOS})`,
      `DELETE FROM public.protocolos WHERE starts_with(titulo, '${PREFIX}')`,
      `DELETE FROM catalogos.evaluadores_perfil WHERE usuario_id IN (${USUARIOS})`,
      `DELETE FROM catalogos.usuarios_roles WHERE usuario_id IN (${USUARIOS})`,
      `DELETE FROM catalogos.usuarios WHERE email_institucional LIKE '%${EMAIL_DOMAIN}'`,
    ]) {
      await ds.query(sql);
    }
  }

  async function crearUsuario(rol: Rol, pwdHash: string): Promise<void> {
    const email = `${rol.toLowerCase()}${EMAIL_DOMAIN}`;
    const cedula = `ZZS5${rol}`;
    const [u] = await query<{ id: number }>(
      `INSERT INTO catalogos.usuarios
         (cedula, nombres_completos, email_institucional, password_hash, activo, email_verificado, token_confirmacion_hash)
       VALUES ($1, $2, $3, $4, true, true, $5) RETURNING id`,
      [cedula, `${PREFIX}${rol}`, email, pwdHash, await bcrypt.hash(rol, 10)],
    );
    await ds.query(
      `INSERT INTO catalogos.usuarios_roles (usuario_id, rol_id)
       SELECT $1, id FROM catalogos.roles WHERE codigo = $2`,
      [u.id, rol],
    );
    usuarios[rol] = { id: u.id, email, cedula };
  }

  /** Protocolo con recepción completa y tiempos aceptados, pendiente de asignación. */
  async function crearProtocolo(
    nombre: string,
  ): Promise<{ protocoloId: number; versionId: number }> {
    const [p] = await query<{ id: number }>(
      `INSERT INTO public.protocolos
         (titulo, investigador_principal_id, tipo_estudio_id, version, codigo_ceish, sometimiento_tiempos_aceptado)
       VALUES ($1, $2, (SELECT id FROM catalogos.tipos_estudio ORDER BY id LIMIT 1), 1, $3, true)
       RETURNING id`,
      [`${PREFIX}${nombre}`, usuarios.INV.id, `${CONVOCATORIA}-${nombre}`],
    );
    const [v] = await query<{ id: number }>(
      `INSERT INTO public.versiones_protocolo (protocolo_id, numero_version) VALUES ($1, 1) RETURNING id`,
      [p.id],
    );
    await ds.query(
      `UPDATE public.protocolos SET version_actual_id = $1 WHERE id = $2`,
      [v.id, p.id],
    );
    await ds.query(
      `INSERT INTO recepcion.recepciones (version_id, estado_id, creado_por) VALUES ($1, 10, $2)`,
      [v.id, usuarios.SECRETARIA.id],
    );
    protocolos.push(p.id);
    return { protocoloId: p.id, versionId: v.id };
  }

  const asignar = async (
    versionId: number,
    estado: number,
    anexo10: boolean,
  ): Promise<number> => {
    const [a] = await query<{ id: number }>(
      `INSERT INTO evaluacion.asignaciones_evaluacion
         (version_id, evaluador_id, estado_id, perfil_id, es_asignado_anexo_10)
       VALUES ($1, $2, $3, (SELECT id FROM catalogos.perfiles_evaluador WHERE activo ORDER BY id LIMIT 1), $4)
       RETURNING id`,
      [versionId, usuarios.EVALUADOR.id, estado, anexo10],
    );
    return a.id;
  };

  /** Rutas GET registradas en Express, con sus parámetros sin sustituir. */
  function rutasGet(): string[] {
    const express = app.getHttpAdapter().getInstance() as {
      router: {
        stack: Array<{
          route?: { path: string; methods: Record<string, boolean> };
        }>;
      };
    };
    return [
      ...new Set(
        express.router.stack.flatMap(({ route }) =>
          route?.methods.get ? [route.path] : [],
        ),
      ),
    ].sort();
  }

  /** Ids de prueba por ruta. `:id` cambia de significado según el recurso. */
  const parametro = (ruta: string, nombre: string): string | undefined =>
    params[`${ruta.replace('/api/', '').split('/:')[0]}/:${nombre}`] ??
    params[`:${nombre}`];

  const parametrosDe = (ruta: string): string[] =>
    [...ruta.matchAll(/:(\w+)/g)].map((m) => m[1]);

  const url = (ruta: string): string =>
    ruta.replace(/:(\w+)/g, (_todo, n: string) => parametro(ruta, n) ?? '0');

  beforeAll(async () => {
    const correo = {
      sendPasswordReset: jest.fn().mockResolvedValue(undefined),
      sendHtml: jest.fn().mockResolvedValue(undefined),
    };
    const firmada = jest.fn().mockResolvedValue('https://test.local/f.pdf');
    const fix: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(IEmailServicePort)
      .useValue(correo)
      .overrideProvider(IStorageService)
      .useValue({
        getDownloadUrl: firmada,
        getDownloadPresignedUrl: firmada,
        getFileUrl: firmada,
      })
      .overrideGuard(ThrottlerGuard)
      .useValue({ canActivate: () => true })
      .compile();
    app = fix.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(new GlobalValidationPipe());
    app.useGlobalFilters(new HttpExceptionFilter());
    app.useGlobalInterceptors(new ResponseInterceptor());
    await app.init();

    ds = app.get(DataSource);
    const [{ db }] = await query<{ db: string }>(
      'SELECT current_database() AS db',
    );
    if (!db.includes('test')) {
      throw new Error(`ABORT: DataSource conectado a '${db}'.`);
    }
    await cleanup();

    const pwdHash = await bcrypt.hash(PWD, 10);
    for (const rol of ROLES) await crearUsuario(rol, pwdHash);

    // A: canónico, en convocatoria. B: asignación legacy. C: con una evaluación entregada.
    const a = await crearProtocolo('A');
    const b = await crearProtocolo('B');
    const c = await crearProtocolo('C');
    await asignar(a.versionId, 6, true);
    await ds.query(
      `INSERT INTO evaluacion.asignaciones_pares_riesgo (protocolo_id, evaluador_id) VALUES ($1, $2)`,
      [b.protocoloId, usuarios.EVALUADOR.id],
    );
    const entregada = await asignar(c.versionId, 7, false);
    await ds.query(
      `INSERT INTO evaluacion.evaluaciones (asignacion_id, evaluado_por, resultado_id, ruta_informe_pdf, ruta_docx, ruta_pdf)
       VALUES ($1, $2, 1, 'zz/sec05.pdf', 'zz/sec05.docx', 'zz/sec05.pdf')`,
      [entregada, usuarios.EVALUADOR.id],
    );
    const [conv] = await query<{ id: string }>(
      `INSERT INTO evaluacion.convocatorias (numero_convocatoria, fecha_reunion, estado)
       VALUES ($1, NOW() + INTERVAL '10 days', 'PROGRAMADA') RETURNING id`,
      [`${CONVOCATORIA}-1`],
    );
    const [item] = await query<{ id: string }>(
      `INSERT INTO evaluacion.convocatoria_protocolos
         (convocatoria_id, protocolo_id, version_id, fecha_plazo_normativo, orden)
       VALUES ($1, $2, $3, CURRENT_DATE + 30, 1) RETURNING id`,
      [conv.id, a.protocoloId, a.versionId],
    );

    const uuid = '00000000-0000-4000-8000-000000000000';
    const [lugar] = await query<{ id: string }>(
      `SELECT id FROM evaluacion.lugares LIMIT 1`,
    );
    const idC = String(c.protocoloId);
    params = {
      ':protocolId': idC,
      ':code': 'ZZ_TEST',
      ':documentId': '0',
      ':convocatoriaId': conv.id,
      ':convocatoriaProtocoloId': item.id,
      'audit/protocol/:id': idC,
      'documents/protocol/:id': idC,
      'evaluations/:id': String(entregada),
      'evaluations/calls/:id': conv.id,
      'evaluations/calls/places/:id': lugar?.id ?? uuid,
      'evaluations/meetings/:id': conv.id,
      'evaluations/meetings/places/:id': lugar?.id ?? uuid,
      'follow-up/protocols/:id': idC,
      'protocols/:id': idC,
      'protocols/checklist/:id': idC,
    };

    // Códigos de recuperación reales y sesión de cada rol.
    const tokens = {} as Record<Rol, string>;
    const http = () => request(app.getHttpServer());
    for (const rol of ROLES) {
      const { email } = usuarios[rol];
      const login = await http()
        .post('/api/auth/login')
        .send({ email, password: PWD });
      tokens[rol] = login.body.data?.access_token;
      if (!tokens[rol]) throw new Error(`Login ${rol}: ${login.status}`);
      await http().post('/api/auth/forgot-password').send({ email });
    }
    const filas = await query<Record<string, string | null>>(
      `SELECT password_hash, refresh_token_hash, token_confirmacion_hash, token_recuperacion_hash
         FROM catalogos.usuarios WHERE id IN (${USUARIOS})`,
    );
    for (const fila of filas) {
      for (const hash of Object.values(fila)) if (hash) hashes.add(hash);
    }

    rutas = rutasGet();
    for (const ruta of rutas) {
      for (const rol of ROLES) {
        const res = await http()
          .get(url(ruta))
          .set('Authorization', `Bearer ${tokens[rol]}`);
        respuestas.push({ ruta, rol, status: res.status, body: res.body });
      }
    }
  }, 120_000);

  afterAll(async () => {
    if (ds?.isInitialized) await cleanup();
    await app?.close();
  });

  const buscar = (
    condicion: (clave: string, valor: unknown) => boolean,
  ): string[] => {
    const hallazgos = new Set<string>();
    for (const { ruta, rol, body } of respuestas) {
      recorrer(body, (clave, valor, camino) => {
        if (condicion(clave, valor)) hallazgos.add(`${rol} ${ruta} ${camino}`);
      });
    }
    return [...hallazgos];
  };

  it('los datos de prueba tienen los 4 hashes de cada usuario', () => {
    // La contraseña es la misma para todos: 1 + 3 hashes por cada uno de los 4 usuarios.
    expect(hashes.size).toBe(13);
  });

  it('conoce los parámetros de todas las rutas GET registradas', () => {
    expect(rutas.length).toBeGreaterThan(50);
    const desconocidas = rutas.filter((ruta) =>
      parametrosDe(ruta).some((n) => parametro(ruta, n) === undefined),
    );
    expect(desconocidas).toEqual([]);
  });

  it('ninguna respuesta trae una clave de hash, ni siquiera vacía', () => {
    expect(buscar((clave) => SECRET_KEY.test(clave))).toEqual([]);
  });

  it('ninguna respuesta trae un valor de hash, sea cual sea su clave', () => {
    expect(
      buscar(
        (_clave, valor) =>
          typeof valor === 'string' &&
          (hashes.has(valor) || BCRYPT_VALUE.test(valor)),
      ),
    ).toEqual([]);
  });

  it('la cédula de otra persona solo llega a la SECRETARIA en GET /auth/users', () => {
    const cedulas = new Map(ROLES.map((r) => [usuarios[r].cedula, r]));
    const ajenas = new Set<string>();
    for (const { ruta, rol, body } of respuestas) {
      recorrer(body, (_clave, valor) => {
        const duena =
          typeof valor === 'string' ? cedulas.get(valor) : undefined;
        if (duena && duena !== rol) ajenas.add(`${rol} ${ruta}`);
      });
    }
    expect([...ajenas]).toEqual(['SECRETARIA /api/auth/users']);
  });

  it.each(
    LIMITADOS.flatMap(({ ruta, roles, clave }) =>
      roles.map((rol) => ({ ruta, rol, clave })),
    ),
  )(
    '$rol $ruta: 200 y el investigador principal es solo { id, fullName }',
    ({ ruta, rol, clave }) => {
      const res = respuestas.find((r) => r.ruta === ruta && r.rol === rol);
      expect(res?.status).toBe(200);
      const lista = (res?.body as { data: Array<Record<string, unknown>> })
        .data;
      const propios = lista
        .map((item) => (clave ? item[clave] : item) as Record<string, unknown>)
        .filter((p) => protocolos.includes(p?.id as number));
      // my-pending trae el camino canónico (A) y el legacy (B).
      expect(propios.length).toBeGreaterThanOrEqual(
        ruta.endsWith('my-pending') ? 2 : 1,
      );
      for (const p of propios) {
        expect(p.principalInvestigator).toEqual({
          id: usuarios.INV.id,
          fullName: `${PREFIX}INV`,
        });
      }
    },
  );
});
