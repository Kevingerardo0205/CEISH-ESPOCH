import { HttpException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { DataSource } from 'typeorm';
import { IEmailServicePort } from '../../../notifications/domain/ports/email.service.port';
import { IInvestigatorProfileRepository } from '../../domain/ports/investigator-profile.repository.port';
import { IUserRepository } from '../../domain/ports/user.repository.port';
import { hashRefreshToken } from '../../domain/services/refresh-token-hash';
import { UserOrmEntity } from '../../infrastructure/database/user.entity.orm';
import { AuthService } from './auth.service';

/**
 * TSK-SEC-03 — HU-001 l) y m). JwtService y hash reales; el usuario vive en memoria.
 * Secretos y correo ficticios.
 */
describe('TSK-SEC-03 — AuthService.refreshTokens y logout', () => {
  const ACCESS_SECRET = 'secreto-ficticio-acceso';
  const REFRESH_SECRET = 'secreto-ficticio-refresh';
  const EMAIL = 'persona.ficticia@example.test';
  const USER_ID = 7;

  let user: UserOrmEntity;
  let service: AuthService;
  let jwt: JwtService;
  let getRepository: jest.Mock;
  let query: jest.Mock;
  let rotate: jest.Mock;
  let andWhere: jest.Mock;
  let inactive: boolean;

  const build = (refreshSecret = REFRESH_SECRET): void => {
    // La base no devuelve la fila de una persona inactiva solo si la consulta lleva la condición.
    andWhere = jest.fn(() => qb);
    const qb = {
      addSelect: () => qb,
      where: () => qb,
      andWhere,
      getOne: () =>
        Promise.resolve(
          inactive && andWhere.mock.calls.length > 0 ? null : { ...user },
        ),
    };
    getRepository = jest.fn(() => ({ createQueryBuilder: () => qb }));
    query = jest.fn().mockResolvedValue([
      {
        role_code: 'SECRETARIA',
        perm_code: 'DASHBOARD_RESUMEN',
        mod_code: null,
        mod_name: null,
        mod_icon: null,
        mod_order: null,
      },
    ]);
    rotate = jest.fn((_id: number, previous: string, next: string) => {
      if (user.refreshTokenHash !== previous) return Promise.resolve(false);
      user.refreshTokenHash = next;
      return Promise.resolve(true);
    });
    const repository = {
      update: jest.fn((_id: number, data: Partial<UserOrmEntity>) => {
        Object.assign(user, data);
        return Promise.resolve();
      }),
      startSession: jest.fn((_id: number, hash: string) => {
        user.refreshTokenHash = hash;
        return Promise.resolve();
      }),
      rotateRefreshTokenHash: rotate,
    };
    jwt = new JwtService({ secret: ACCESS_SECRET });
    service = new AuthService(
      repository as unknown as IUserRepository,
      {} as IInvestigatorProfileRepository,
      jwt,
      {} as IEmailServicePort,
      { getRepository, query } as unknown as DataSource,
      {
        getOrThrow: (key: string) =>
          key === 'app.jwtSecret' ? ACCESS_SECRET : refreshSecret,
      } as unknown as ConfigService,
    );
  };

  const errorOf = async (
    promise: Promise<unknown>,
  ): Promise<{ status: number; code?: string; message?: string }> => {
    try {
      await promise;
    } catch (err) {
      if (!(err instanceof HttpException)) throw err;
      const body = err.getResponse() as { code?: string; message?: string };
      return {
        status: err.getStatus(),
        code: body.code,
        message: body.message,
      };
    }
    throw new Error('Se esperaba un rechazo');
  };

  const INVALID = {
    status: 401,
    code: 'INVALID_REFRESH_TOKEN',
    message: 'Su sesión ha expirado. Inicie sesión nuevamente.',
  };

  beforeEach(() => {
    inactive = false;
    user = Object.assign(new UserOrmEntity(), {
      id: USER_ID,
      institutionalEmail: EMAIL,
      isActive: true,
      isEmailVerified: true,
      blockedUntil: null,
      refreshTokenHash: null,
    });
    build();
  });

  afterEach(() => jest.useRealTimers());

  describe('se rechaza sin consultar la base', () => {
    const claims = { sub: USER_ID, tokenUse: 'refresh', jti: 'j' };
    const b64 = (value: object): string =>
      Buffer.from(JSON.stringify(value)).toString('base64url');

    const cases: Array<[string, () => string]> = [
      [
        'vencido',
        () => jwt.sign(claims, { secret: REFRESH_SECRET, expiresIn: -3600 }),
      ],
      [
        'firmado con otro secreto',
        () => jwt.sign(claims, { secret: 'otro-secreto', expiresIn: '7d' }),
      ],
      [
        'fabricado solo con el correo',
        () => `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ email: EMAIL })}.x`,
      ],
      [
        'sin firma (alg none)',
        () => `${b64({ alg: 'none', typ: 'JWT' })}.${b64(claims)}.`,
      ],
      [
        'firmado con otro algoritmo',
        () =>
          jwt.sign(claims, {
            secret: REFRESH_SECRET,
            algorithm: 'HS512',
            expiresIn: '7d',
          }),
      ],
      [
        'firma válida sin tokenUse',
        () =>
          jwt.sign(
            { sub: USER_ID },
            { secret: REFRESH_SECRET, expiresIn: '7d' },
          ),
      ],
      [
        'sub que no es un número',
        () =>
          jwt.sign(
            { ...claims, sub: 'x' },
            { secret: REFRESH_SECRET, expiresIn: '7d' },
          ),
      ],
      ['mal formado', () => 'hola'],
    ];

    it.each(cases)('%s', async (_name, makeToken) => {
      const token = makeToken();
      // El hash guardado coincide: el rechazo solo puede venir de la verificación del JWT.
      user.refreshTokenHash = hashRefreshToken(token);
      expect(await errorOf(service.refreshTokens(token))).toEqual(INVALID);
      expect(getRepository).not.toHaveBeenCalled();
      expect(query).not.toHaveBeenCalled();
    });

    it('un access token, aunque los dos secretos sean iguales', async () => {
      build(ACCESS_SECRET);
      const { access_token } = await service.login(user);
      user.refreshTokenHash = hashRefreshToken(access_token);
      getRepository.mockClear();
      query.mockClear();
      expect(await errorOf(service.refreshTokens(access_token))).toEqual(
        INVALID,
      );
      expect(getRepository).not.toHaveBeenCalled();
      expect(query).not.toHaveBeenCalled();
    });
  });

  it('el refresh token lleva solo sub, tokenUse, jti y fechas', async () => {
    const { refresh_token } = await service.login(user);
    const claims = jwt.decode<Record<string, unknown>>(refresh_token);
    expect(Object.keys(claims).sort()).toEqual([
      'exp',
      'iat',
      'jti',
      'sub',
      'tokenUse',
    ]);
  });

  it('firma válida y mismos primeros 72 caracteres que el guardado → 401', async () => {
    const claims = { sub: USER_ID, tokenUse: 'refresh' };
    const sign = (jti: string): string =>
      jwt.sign({ ...claims, jti }, { secret: REFRESH_SECRET, expiresIn: '7d' });
    const stored = sign('a');
    const other = sign('b');
    expect(other.slice(0, 72)).toBe(stored.slice(0, 72));
    user.refreshTokenHash = hashRefreshToken(stored);
    expect(await errorOf(service.refreshTokens(other))).toEqual(INVALID);
  });

  it('hash bcrypt anterior o sin hash → 401', async () => {
    const { refresh_token } = await service.login(user);
    user.refreshTokenHash = await bcrypt.hash(refresh_token, 4);
    expect(await errorOf(service.refreshTokens(refresh_token))).toEqual(
      INVALID,
    );
    user.refreshTokenHash = null;
    expect(await errorOf(service.refreshTokens(refresh_token))).toEqual(
      INVALID,
    );
  });

  it('rotación en el mismo segundo: el token anterior deja de servir y el nuevo sirve', async () => {
    jest.useFakeTimers({
      now: new Date('2026-12-24T15:00:00Z'),
      doNotFake: ['nextTick', 'setImmediate', 'setTimeout', 'queueMicrotask'],
    });
    const first = (await service.login(user)).refresh_token;
    const second = (await service.refreshTokens(first)).refresh_token;
    expect(second).not.toBe(first);
    expect(user.refreshTokenHash).toBe(hashRefreshToken(second));

    expect(await errorOf(service.refreshTokens(first))).toEqual(INVALID);
    // Reutilizar el anterior no cierra la sesión vigente.
    const third = await service.refreshTokens(second);
    expect(
      jwt.verify<{ sub: number }>(third.access_token, {
        secret: ACCESS_SECRET,
      }).sub,
    ).toBe(USER_ID);
  });

  it('si otra renovación rotó el hash antes, responde 401 sin entregar tokens', async () => {
    const { refresh_token } = await service.login(user);
    rotate.mockResolvedValueOnce(false);
    expect(await errorOf(service.refreshTokens(refresh_token))).toEqual(
      INVALID,
    );
  });

  it.each([
    [
      'desactivada',
      { isActive: false },
      {
        status: 401,
        code: 'ACCOUNT_DISABLED',
        message: 'Su cuenta está desactivada. Contacte al administrador.',
      },
    ],
    [
      'sin verificar',
      { isEmailVerified: false },
      {
        status: 403,
        code: 'EMAIL_NOT_VERIFIED',
        message:
          'Por favor, confirma tu correo electrónico antes de iniciar sesión.',
      },
    ],
    [
      'bloqueada',
      { blockedUntil: new Date(Date.now() + 900_000) },
      {
        status: 403,
        code: 'ACCOUNT_LOCKED',
        message:
          'Cuenta bloqueada temporalmente por intentos fallidos. Intente más tarde.',
      },
    ],
  ])('cuenta %s → mismo rechazo que el login', async (_n, state, expected) => {
    const { refresh_token } = await service.login(user);
    const hash = user.refreshTokenHash;
    Object.assign(user, state);
    expect(await errorOf(service.refreshTokens(refresh_token))).toEqual(
      expected,
    );
    expect(rotate).not.toHaveBeenCalled();
    expect(user.refreshTokenHash).toBe(hash);
  });

  it('el estado de la cuenta no se revela con un token que ya no es el vigente', async () => {
    const { refresh_token } = await service.login(user);
    await service.login(user);
    user.isActive = false;
    expect(await errorOf(service.refreshTokens(refresh_token))).toEqual(
      INVALID,
    );
  });

  it.each([true, false])(
    'TSK-SEC-04: sin actividad en la última hora → 401 sin rotar (cuenta activa: %s)',
    async (isActive) => {
      const { refresh_token } = await service.login(user);
      Object.assign(user, { isActive });
      inactive = true;
      query.mockClear();
      expect(await errorOf(service.refreshTokens(refresh_token))).toEqual(
        INVALID,
      );
      expect(andWhere).toHaveBeenCalledWith(
        expect.stringContaining('user.lastAccess > NOW()'),
        { inactivityMinutes: 60 },
      );
      expect(query).not.toHaveBeenCalled();
      expect(rotate).not.toHaveBeenCalled();
    },
  );

  it('logout borra el hash y el refresh token deja de servir', async () => {
    const { refresh_token } = await service.login(user);
    await service.logout(USER_ID);
    expect(user.refreshTokenHash).toBeNull();
    expect(await errorOf(service.refreshTokens(refresh_token))).toEqual(
      INVALID,
    );
  });
});
