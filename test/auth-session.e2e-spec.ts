/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument */

/**
 * TSK-SEC-03 — HU-001 l), m) y n): renovación y cierre de sesión, y códigos de 6 dígitos.
 * TSK-SEC-04 — HU-001 p): cierre de sesión por 1 hora de inactividad.
 *
 * Login real contra ceish_test_db, con el pipe y el filtro globales de main.ts. Los códigos se
 * leen del correo simulado. Crea usuarios @e2e-auth-session.test y los elimina en beforeAll y afterAll.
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
import { IEmailServicePort } from '../src/modules/notifications/domain/ports/email.service.port';
import { IUserRepository } from '../src/modules/auth/domain/ports/user.repository.port';
import { AuditService } from '../src/modules/audit/application/services/audit.service';
import { IStorageService } from '../src/shared/storage/domain/ports/storage.service.port';

describe('TSK-SEC-03 — sesión y códigos de auth (ceish_test_db)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let pwdHash: string;
  let seq = 0;

  const EMAIL_SUFFIX = '@e2e-auth-session.test';
  const PWD = 'E2eSesion_001!';
  const NEW_PWD = 'E2eSesion_002!';

  const mail = {
    sendPasswordReset: jest.fn().mockResolvedValue(undefined),
    sendWelcomeEmail: jest.fn().mockResolvedValue(undefined),
    sendEmailConfirmation: jest.fn().mockResolvedValue(undefined),
    sendAccountInvitation: jest.fn().mockResolvedValue(undefined),
    sendHtml: jest.fn().mockResolvedValue(undefined),
  };

  interface TestUser {
    id: number;
    email: string;
  }

  interface Row {
    refresh_token_hash: string | null;
    password_hash: string | null;
    activo: boolean;
    conf_intentos: number;
    conf_minutos: number | null;
    rec_intentos: number;
    rec_minutos: number | null;
  }

  const post = (path: string, body: object, token?: string) => {
    const req = request(app.getHttpServer()).post(`/api/auth/${path}`);
    if (token) void req.set('Authorization', `Bearer ${token}`);
    return req.send(body);
  };

  const refresh = (refreshToken: string) => post('refresh', { refreshToken });

  const login = async (
    user: TestUser,
    password = PWD,
  ): Promise<{ access: string; refresh: string }> => {
    const res = await post('login', { email: user.email, password });
    expect(res.status).toBe(201);
    return { access: res.body.access_token, refresh: res.body.refresh_token };
  };

  const createUser = async (
    opts: { pending?: boolean; invited?: boolean } = {},
  ): Promise<TestUser> => {
    seq++;
    const email = `u${seq}${EMAIL_SUFFIX}`;
    const active = !opts.pending && !opts.invited;
    const rows: Array<{ id: number }> = await ds.query(
      `INSERT INTO catalogos.usuarios
         (cedula, nombres_completos, email_institucional, password_hash, activo, email_verificado)
       VALUES ($1, $2, $3, $4, $5, $5) RETURNING id`,
      [
        `E2S${seq.toString().padStart(7, '0')}`,
        `E2E SESION ${seq}`,
        email,
        opts.invited ? null : pwdHash,
        active,
      ],
    );
    return { id: rows[0].id, email };
  };

  const row = async (user: TestUser): Promise<Row> => {
    const rows: Row[] = await ds.query(
      `SELECT refresh_token_hash, password_hash, activo,
              token_confirmacion_intentos AS conf_intentos,
              ROUND(EXTRACT(EPOCH FROM token_confirmacion_expira - NOW()) / 60)::int AS conf_minutos,
              token_recuperacion_intentos AS rec_intentos,
              ROUND(EXTRACT(EPOCH FROM token_recuperacion_expira - NOW()) / 60)::int AS rec_minutos
         FROM catalogos.usuarios WHERE id = $1`,
      [user.id],
    );
    return rows[0];
  };

  const lastCode = (fn: jest.Mock, email: string): string => {
    const calls = (fn.mock.calls as string[][]).filter((c) => c[0] === email);
    expect(calls.length).toBeGreaterThan(0);
    return calls[calls.length - 1][1];
  };

  const wrong = (code: string): string =>
    code === '111111' ? '222222' : '111111';

  const cleanup = async () => {
    const where = `(SELECT id FROM catalogos.usuarios WHERE email_institucional LIKE $1)`;
    for (const table of ['usuarios_roles', 'perfiles_investigador']) {
      await ds.query(
        `DELETE FROM catalogos.${table} WHERE usuario_id IN ${where}`,
        [`%${EMAIL_SUFFIX}`],
      );
    }
    await ds.query(
      `DELETE FROM catalogos.usuarios WHERE email_institucional LIKE $1`,
      [`%${EMAIL_SUFFIX}`],
    );
  };

  beforeAll(async () => {
    const dbName = process.env.DB_NAME || '';
    if (!dbName.includes('test')) {
      throw new Error(
        `ABORT: Solo se permite ceish_test_db. DB recibida: '${dbName}'`,
      );
    }
    const fix: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(IEmailServicePort)
      .useValue(mail)
      .overrideProvider(AuditService)
      .useValue({ createLog: jest.fn().mockResolvedValue(undefined) })
      .overrideProvider(IStorageService)
      .useValue({
        uploadFile: jest.fn().mockResolvedValue('https://test.local/f.pdf'),
        getFileUrl: jest.fn().mockResolvedValue('https://test.local/f.pdf'),
        getDownloadUrl: jest.fn().mockResolvedValue('https://test.local/f.pdf'),
        deleteFile: jest.fn().mockResolvedValue(undefined),
      })
      .overrideGuard(ThrottlerGuard)
      .useValue({ canActivate: () => true })
      .compile();

    app = fix.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(new GlobalValidationPipe());
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();

    ds = app.get(DataSource);
    const dbCheck: Array<{ current_database: string }> = await ds.query(
      'SELECT current_database()',
    );
    if (!dbCheck[0].current_database.includes('test')) {
      throw new Error(
        `ABORT: DataSource conectado a '${dbCheck[0].current_database}'.`,
      );
    }
    pwdHash = await bcrypt.hash(PWD, 10);
    await cleanup();
  }, 60_000);

  afterAll(async () => {
    await cleanup();
    await app.close();
  });

  const expectInvalidRefresh = (res: request.Response) => {
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_REFRESH_TOKEN');
    expect(res.body.error.message).toBe(
      'Su sesión ha expirado. Inicie sesión nuevamente.',
    );
  };

  describe('POST /auth/refresh', () => {
    it('con solo { refreshToken } → 201 y el access token nuevo sirve en /auth/me', async () => {
      const user = await createUser();
      const session = await login(user);
      const res = await refresh(session.refresh);
      expect(res.status).toBe(201);
      const me = await request(app.getHttpServer())
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${res.body.access_token}`);
      expect(me.status).toBe(200);
      expect(me.body.id).toBe(user.id);
    });

    it('userId en el cuerpo → 400; sin refreshToken → 400', async () => {
      const user = await createUser();
      const session = await login(user);
      const withUserId = await post('refresh', {
        userId: user.id,
        refreshToken: session.refresh,
      });
      expect(withUserId.status).toBe(400);
      expect((await post('refresh', {})).status).toBe(400);
    });

    it('el token rotado → 401 y el nuevo → 201', async () => {
      const session = await login(await createUser());
      const second = await refresh(session.refresh);
      expect(second.status).toBe(201);
      expectInvalidRefresh(await refresh(session.refresh));
      expect((await refresh(second.body.refresh_token)).status).toBe(201);
    });

    it('dos renovaciones simultáneas con el mismo token → una sola tiene éxito', async () => {
      const session = await login(await createUser());
      // Barrera: las dos peticiones ya validaron el hash cuando se escribe la primera rotación.
      const users = app.get<IUserRepository>(IUserRepository);
      const rotate = users.rotateRefreshTokenHash.bind(
        users,
      ) as IUserRepository['rotateRefreshTokenHash'];
      let arrived = 0;
      let open: () => void = () => undefined;
      const bothArrived = new Promise<void>((resolve) => (open = resolve));
      const spy = jest
        .spyOn(users, 'rotateRefreshTokenHash')
        .mockImplementation(async (id, previous, next) => {
          arrived++;
          if (arrived === 2) open();
          await bothArrived;
          return rotate(id, previous, next);
        });
      const results = await Promise.all([
        refresh(session.refresh),
        refresh(session.refresh),
      ]);
      spy.mockRestore();
      expect(arrived).toBe(2);
      expect(results.map((r) => r.status).sort()).toEqual([201, 401]);
    });

    it('un segundo login deja sin renovación a la primera sesión', async () => {
      const user = await createUser();
      const first = await login(user);
      const second = await login(user);
      expectInvalidRefresh(await refresh(first.refresh));
      expect((await refresh(second.refresh)).status).toBe(201);
    });

    it('un refresh token no sirve como access token', async () => {
      const session = await login(await createUser());
      const me = await request(app.getHttpServer())
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${session.refresh}`);
      expect(me.status).toBe(401);
    });

    it('cuenta desactivada → 401 ACCOUNT_DISABLED; bloqueada → 403 ACCOUNT_LOCKED', async () => {
      const disabled = await createUser();
      const locked = await createUser();
      const disabledSession = await login(disabled);
      const lockedSession = await login(locked);
      await ds.query(
        `UPDATE catalogos.usuarios SET activo = false WHERE id = $1`,
        [disabled.id],
      );
      await ds.query(
        `UPDATE catalogos.usuarios SET bloqueado_hasta = NOW() + INTERVAL '1 hour' WHERE id = $1`,
        [locked.id],
      );
      const a = await refresh(disabledSession.refresh);
      expect(a.status).toBe(401);
      expect(a.body.error.code).toBe('ACCOUNT_DISABLED');
      const b = await refresh(lockedSession.refresh);
      expect(b.status).toBe(403);
      expect(b.body.error.code).toBe('ACCOUNT_LOCKED');
    });
  });

  describe('TSK-SEC-04 — cierre por 1 hora de inactividad', () => {
    const get = (path: string, token: string) =>
      request(app.getHttpServer())
        .get(`/api/auth/${path}`)
        .set('Authorization', `Bearer ${token}`);

    /** Fija la última actividad hace `seconds` segundos; null = sin actividad. */
    const setIdle = (user: TestUser, seconds: number | null) =>
      ds.query(
        `UPDATE catalogos.usuarios SET ultimo_acceso = NOW() - make_interval(secs => $2::float8) WHERE id = $1`,
        [user.id, seconds],
      );

    const activity = async (
      user: TestUser,
    ): Promise<{
      idle: number | null;
      ultimo: string | null;
      actualizado: string;
    }> => {
      const rows: Array<{
        idle: number | null;
        ultimo: string | null;
        actualizado: string;
      }> = await ds.query(
        `SELECT EXTRACT(EPOCH FROM NOW() - ultimo_acceso)::float8 AS idle,
                ultimo_acceso::text AS ultimo, actualizado_en::text AS actualizado
           FROM catalogos.usuarios WHERE id = $1`,
        [user.id],
      );
      return rows[0];
    };

    const expectJustNow = async (user: TestUser) => {
      const { idle } = await activity(user);
      expect(idle).not.toBeNull();
      expect(idle).toBeLessThan(20);
    };

    it.each([
      ['61 minutos', 61 * 60],
      ['60 minutos', 60 * 60],
      ['sin actividad registrada', null],
    ])(
      '%s → 401 con el mismo cuerpo que un token rotado',
      async (_n, seconds) => {
        const user = await createUser();
        const first = await login(user);
        const session = await login(user);
        const rotated = await refresh(first.refresh);
        const hash = (await row(user)).refresh_token_hash;
        await setIdle(user, seconds);
        const res = await refresh(session.refresh);
        expectInvalidRefresh(res);
        expect(res.body.error).toEqual(rotated.body.error);
        expect((await row(user)).refresh_token_hash).toBe(hash);
      },
    );

    it('58 minutos → 201 y la renovación cuenta como actividad', async () => {
      const user = await createUser();
      const session = await login(user);
      await setIdle(user, 58 * 60);
      expect((await refresh(session.refresh)).status).toBe(201);
      await expectJustNow(user);
    });

    it('cuenta desactivada e inactiva → INVALID_REFRESH_TOKEN, no ACCOUNT_DISABLED', async () => {
      const user = await createUser();
      const session = await login(user);
      await ds.query(
        `UPDATE catalogos.usuarios SET activo = false WHERE id = $1`,
        [user.id],
      );
      await setIdle(user, 61 * 60);
      expectInvalidRefresh(await refresh(session.refresh));
    });

    it.each([
      ['200', 'me', 200],
      ['403', 'users', 403],
    ])(
      'una petición que responde %s registra la actividad sin tocar actualizado_en',
      async (_n, path, status) => {
        const user = await createUser();
        const session = await login(user);
        await setIdle(user, 65);
        const before = await activity(user);
        expect((await get(path, session.access)).status).toBe(status);
        await expectJustNow(user);
        expect((await activity(user)).actualizado).toBe(before.actualizado);
      },
    );

    it('con la última actividad de hace menos de 60 segundos no escribe', async () => {
      const user = await createUser();
      const session = await login(user);
      await setIdle(user, 30);
      const before = await activity(user);
      expect((await get('me', session.access)).status).toBe(200);
      expect((await activity(user)).ultimo).toBe(before.ultimo);
    });

    it('61 minutos, petición con el access token vigente y después refresh → 201', async () => {
      const user = await createUser();
      const session = await login(user);
      await setIdle(user, 61 * 60);
      expect((await get('me', session.access)).status).toBe(200);
      expect((await refresh(session.refresh)).status).toBe(201);
    });

    it.each([
      ['un valor viejo', 5 * 3600],
      ['NULL', null],
    ])('login con %s → última actividad ahora', async (_n, seconds) => {
      const user = await createUser();
      await setIdle(user, seconds);
      const session = await login(user);
      await expectJustNow(user);
      expect((await refresh(session.refresh)).status).toBe(201);
    });

    it('guardar un usuario cargado sin la columna no la borra', async () => {
      const user = await createUser();
      await login(user);
      const users = app.get<IUserRepository>(IUserRepository);
      const loaded = await users.findById(user.id);
      expect(loaded).not.toBeNull();
      expect(loaded?.lastAccess).toBeUndefined();
      await users.save(Object.assign(loaded!, { fullName: 'E2E SESION X' }));
      await expectJustNow(user);
    });
  });

  describe('POST /auth/logout', () => {
    it('borra el hash, el refresh deja de servir y repetirlo → 200', async () => {
      const user = await createUser();
      const session = await login(user);
      expect((await row(user)).refresh_token_hash).toMatch(/^[0-9a-f]{64}$/);

      const res = await post('logout', {}, session.access);
      expect(res.status).toBe(200);
      expect((await row(user)).refresh_token_hash).toBeNull();
      expectInvalidRefresh(await refresh(session.refresh));
      expect((await post('logout', {}, session.access)).status).toBe(200);
    });

    it('sin access token → 401 y la sesión sigue vigente', async () => {
      const session = await login(await createUser());
      expect((await post('logout', {})).status).toBe(401);
      expect((await refresh(session.refresh)).status).toBe(201);
    });
  });

  describe('gestión de usuarios (Secretaría)', () => {
    let secretaria: { access: string };

    beforeAll(async () => {
      const user = await createUser();
      await ds.query(
        `INSERT INTO catalogos.usuarios_roles (usuario_id, rol_id)
         SELECT $1, id FROM catalogos.roles WHERE codigo = 'SECRETARIA'`,
        [user.id],
      );
      secretaria = await login(user);
    });

    it('TSK-SEC-04: GET /auth/users no incluye lastAccess', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/auth/users')
        .set('Authorization', `Bearer ${secretaria.access}`);
      expect(res.status).toBe(200);
      const list = res.body as Array<Record<string, unknown>>;
      expect(list.length).toBeGreaterThan(0);
      expect(list.filter((u) => 'lastAccess' in u)).toEqual([]);
    });

    it('cambiar la contraseña con PATCH /auth/users/:id invalida el refresh anterior', async () => {
      const user = await createUser();
      const session = await login(user);
      const res = await request(app.getHttpServer())
        .patch(`/api/auth/users/${user.id}`)
        .set('Authorization', `Bearer ${secretaria.access}`)
        .send({ password: NEW_PWD });
      expect(res.status).toBe(200);
      expectInvalidRefresh(await refresh(session.refresh));
      await login(user, NEW_PWD);
    });

    it('invitar con POST /auth/users: vence en 72 horas, no expone los campos nuevos y activa la cuenta', async () => {
      const email = `invitada${EMAIL_SUFFIX}`;
      const res = await post(
        'users',
        {
          nationalId: 'E2SINV0001',
          fullName: 'E2E SESION INVITADA',
          email,
          roles: ['EVALUADOR'],
        },
        secretaria.access,
      );
      expect(res.status).toBe(201);
      for (const key of [
        'confirmationTokenHash',
        'confirmationTokenExpires',
        'confirmationTokenAttempts',
        'resetPasswordTokenAttempts',
      ]) {
        expect(res.body).not.toHaveProperty(key);
      }
      const user = { id: res.body.id as number, email };
      expect((await row(user)).conf_minutos).toBe(4320);

      const setup = await post('setup-account', {
        email,
        otp: lastCode(mail.sendAccountInvitation, email),
        password: PWD,
      });
      expect(setup.status).toBe(200);
      await login(user);
    });
  });

  it('registro: el código vence en 15 minutos y confirma el correo', async () => {
    const email = `registro${EMAIL_SUFFIX}`;
    const res = await post('register', {
      email,
      password: PWD,
      nationalId: 'E2SREG0001',
      documentType: 'CEDULA',
      firstName: 'E2E',
      firstLastName: 'Sesion',
      nationality: 'Ficticia',
      phone: '0000000000',
      acceptsTerms: true,
      acceptsRegulations: true,
    });
    expect(res.status).toBe(201);
    const user = { id: res.body.id as number, email };
    expect((await row(user)).conf_minutos).toBe(15);
    const code = lastCode(mail.sendEmailConfirmation, email);
    expect((await post('confirm-email', { email, code })).status).toBe(200);
    await login(user);
  });

  interface Flow {
    name: string;
    minutes: number;
    user: () => Promise<TestUser>;
    issue: (user: TestUser) => Promise<string>;
    use: (user: TestUser, code: string) => request.Test;
    column: 'conf' | 'rec';
    expired: string;
    exhausted: string;
    done: (user: TestUser) => Promise<void>;
  }

  const issueBy =
    (path: string, fn: jest.Mock) =>
    async (user: TestUser): Promise<string> => {
      expect((await post(path, { email: user.email })).status).toBe(200);
      return lastCode(fn, user.email);
    };

  const flows: Flow[] = [
    {
      name: 'confirm-email',
      minutes: 15,
      user: () => createUser({ pending: true }),
      issue: issueBy('resend-confirmation', mail.sendEmailConfirmation),
      use: (u, code) => post('confirm-email', { email: u.email, code }),
      column: 'conf',
      expired: 'CODE_EXPIRED',
      exhausted: 'CODE_ATTEMPTS_EXCEEDED',
      done: async (u) => void (await login(u)),
    },
    {
      name: 'setup-account',
      minutes: 4320,
      user: () => createUser({ invited: true }),
      issue: issueBy('resend-confirmation', mail.sendAccountInvitation),
      use: (u, code) =>
        post('setup-account', { email: u.email, otp: code, password: NEW_PWD }),
      column: 'conf',
      expired: 'CODE_EXPIRED',
      exhausted: 'CODE_ATTEMPTS_EXCEEDED',
      done: async (u) => void (await login(u, NEW_PWD)),
    },
    {
      name: 'reset-password',
      minutes: 120,
      user: () => createUser(),
      issue: issueBy('forgot-password', mail.sendPasswordReset),
      use: (u, code) =>
        post('reset-password', { email: u.email, code, newPassword: NEW_PWD }),
      column: 'rec',
      expired: 'CODE_INVALID',
      exhausted: 'CODE_INVALID',
      done: async (u) => void (await login(u, NEW_PWD)),
    },
  ];

  describe.each(flows)('códigos: POST /auth/$name', (flow) => {
    const attempts = async (u: TestUser): Promise<number> =>
      (await row(u))[`${flow.column}_intentos`];
    const setExpiry = (u: TestUser, sql: string) =>
      ds.query(
        `UPDATE catalogos.usuarios SET token_${
          flow.column === 'conf' ? 'confirmacion' : 'recuperacion'
        }_expira = ${sql} WHERE id = $1`,
        [u.id],
      );
    const expectRejected = async (
      u: TestUser,
      res: request.Response,
      code: string,
      before: Row,
    ) => {
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe(code);
      const after = await row(u);
      expect(after.password_hash).toBe(before.password_hash);
      expect(after.activo).toBe(before.activo);
    };

    it('código correcto dentro de la vigencia → 200', async () => {
      const u = await flow.user();
      const code = await flow.issue(u);
      expect((await row(u))[`${flow.column}_minutos`]).toBe(flow.minutes);
      expect((await flow.use(u, code)).status).toBe(200);
      expect(await attempts(u)).toBe(0);
      await flow.done(u);
    });

    it('código vencido o sin fecha de vencimiento → 400 aunque sea correcto', async () => {
      const u = await flow.user();
      const code = await flow.issue(u);
      const before = await row(u);
      await setExpiry(u, `NOW() - INTERVAL '1 second'`);
      await expectRejected(u, await flow.use(u, code), flow.expired, before);
      await setExpiry(u, 'NULL');
      await expectRejected(u, await flow.use(u, code), flow.expired, before);
    });

    it('5 intentos fallidos → el sexto se rechaza con el código correcto; un código nuevo sirve', async () => {
      const u = await flow.user();
      const code = await flow.issue(u);
      const before = await row(u);
      for (let i = 0; i < 5; i++) {
        const res = await flow.use(u, wrong(code));
        await expectRejected(u, res, 'CODE_INVALID', before);
      }
      expect(await attempts(u)).toBe(5);
      await expectRejected(u, await flow.use(u, code), flow.exhausted, before);

      const fresh = await flow.issue(u);
      expect(await attempts(u)).toBe(0);
      expect((await flow.use(u, fresh)).status).toBe(200);
      await flow.done(u);
    });

    it('10 intentos fallidos simultáneos dejan el contador en 5', async () => {
      const u = await flow.user();
      const code = await flow.issue(u);
      const results = await Promise.all(
        Array.from({ length: 10 }, () => flow.use(u, wrong(code))),
      );
      expect(results.every((r) => r.status === 400)).toBe(true);
      expect(await attempts(u)).toBe(5);
    });
  });

  it('reset-password invalida el refresh anterior', async () => {
    const user = await createUser();
    const session = await login(user);
    await post('forgot-password', { email: user.email });
    const res = await post('reset-password', {
      email: user.email,
      code: lastCode(mail.sendPasswordReset, user.email),
      newPassword: NEW_PWD,
    });
    expect(res.status).toBe(200);
    expectInvalidRefresh(await refresh(session.refresh));
  });

  it('reset-password responde el mismo cuerpo para correo inexistente y código incorrecto, vencido o agotado', async () => {
    const user = await createUser();
    await post('forgot-password', { email: user.email });
    const code = lastCode(mail.sendPasswordReset, user.email);
    const reset = async (email: string, value: string) => {
      const res = await post('reset-password', {
        email,
        code: value,
        newPassword: NEW_PWD,
      });
      return { status: res.status, error: res.body.error };
    };
    const unknown = await reset(`noexiste${EMAIL_SUFFIX}`, code);
    expect(unknown.status).toBe(400);
    expect(await reset(user.email, wrong(code))).toEqual(unknown);
    await ds.query(
      `UPDATE catalogos.usuarios SET token_recuperacion_intentos = 5 WHERE id = $1`,
      [user.id],
    );
    expect(await reset(user.email, code)).toEqual(unknown);
    await ds.query(
      `UPDATE catalogos.usuarios SET token_recuperacion_intentos = 0,
              token_recuperacion_expira = NOW() - INTERVAL '1 second' WHERE id = $1`,
      [user.id],
    );
    expect(await reset(user.email, code)).toEqual(unknown);
  });
});
