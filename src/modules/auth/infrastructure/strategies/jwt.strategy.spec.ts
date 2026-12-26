import 'reflect-metadata';
import { Logger, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { IUserRepository } from '../../domain/ports/user.repository.port';
import { JwtStrategy } from './jwt.strategy';

function makeConfig(secret: string | undefined): ConfigService {
  return {
    getOrThrow: (path: string) => {
      if (path === 'app.jwtSecret') {
        if (secret === undefined)
          throw new Error(`Config key "${path}" not found`);
        return secret;
      }
      throw new Error(`Config key "${path}" not found`);
    },
  } as unknown as ConfigService;
}

const recordActivity = jest.fn();
const users = { recordActivity } as unknown as IUserRepository;

beforeEach(() => recordActivity.mockReset().mockResolvedValue(undefined));

describe('JwtStrategy — secret guard', () => {
  it('throws at construction when JWT_SECRET is absent', () => {
    expect(() => new JwtStrategy(makeConfig(undefined), users)).toThrow();
  });

  it('constructs successfully when JWT_SECRET is provided', () => {
    expect(
      () =>
        new JwtStrategy(
          makeConfig('test-secret-value-only-for-unit-tests'),
          users,
        ),
    ).not.toThrow();
  });

  it('validate() returns the payload unchanged', async () => {
    const strategy = new JwtStrategy(
      makeConfig('test-secret-value-only-for-unit-tests'),
      users,
    );
    const payload = {
      sub: 1,
      id: 1,
      email: 'usuario@test.ec',
      roles: ['SECRETARIA'],
      permissions: ['evaluators:assign'],
    };
    expect(await strategy.validate(payload)).toEqual({
      ...payload,
      id: payload.sub,
    });
    expect(recordActivity.mock.calls).toEqual([[1, 60]]);
  });

  it('TSK-SEC-03: rechaza un refresh token usado como access token y no registra actividad', async () => {
    const strategy = new JwtStrategy(
      makeConfig('test-secret-value-only-for-unit-tests'),
      users,
    );
    await expect(
      strategy.validate({
        sub: 1,
        id: 1,
        email: 'usuario@test.ec',
        roles: [],
        permissions: [],
        tokenUse: 'refresh',
      }),
    ).rejects.toThrow(UnauthorizedException);
    expect(recordActivity).not.toHaveBeenCalled();
  });

  it('TSK-SEC-04: si falla el registro de la actividad, la petición se atiende igual', async () => {
    const log = jest.spyOn(Logger.prototype, 'error').mockImplementation();
    recordActivity.mockRejectedValue(new Error('base no disponible'));
    const strategy = new JwtStrategy(
      makeConfig('test-secret-value-only-for-unit-tests'),
      users,
    );
    const payload = {
      sub: 1,
      id: 1,
      email: 'usuario@test.ec',
      roles: [],
      permissions: [],
    };
    await expect(strategy.validate(payload)).resolves.toEqual(payload);
    expect(log).toHaveBeenCalledTimes(1);
    expect(String(log.mock.calls[0][0])).not.toContain(payload.email);
    log.mockRestore();
  });
});
