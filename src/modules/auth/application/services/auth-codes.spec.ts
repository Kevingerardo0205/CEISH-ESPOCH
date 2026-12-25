import { HttpException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { DataSource } from 'typeorm';
import { IEmailServicePort } from '../../../notifications/domain/ports/email.service.port';
import { IInvestigatorProfileRepository } from '../../domain/ports/investigator-profile.repository.port';
import {
  CodeAttemptResult,
  IUserRepository,
} from '../../domain/ports/user.repository.port';
import { AuthService } from './auth.service';

/** TSK-SEC-03 — HU-001 n): emisión y validación de los códigos de 6 dígitos. */
describe('TSK-SEC-03 — códigos de 6 dígitos en AuthService', () => {
  const EMAIL = 'persona.ficticia@example.test';
  const CODE = '123456';
  let codeHash: string;
  let found: Record<string, unknown> | null;
  let attempt: CodeAttemptResult;
  let service: AuthService;
  const repository = {
    findByEmail: jest.fn(),
    issueCode: jest.fn(),
    reserveCodeAttempt: jest.fn(),
    update: jest.fn(),
  };
  const email = {
    sendAccountInvitation: jest.fn(),
    sendEmailConfirmation: jest.fn(),
    sendPasswordReset: jest.fn(),
  };
  const createQueryRunner = jest.fn();

  beforeAll(async () => {
    codeHash = await bcrypt.hash(CODE, 4);
  });

  beforeEach(() => {
    jest.clearAllMocks();
    attempt = 'RESERVED';
    found = {
      id: 7,
      institutionalEmail: EMAIL,
      fullName: 'Persona Ficticia',
      isActive: false,
      isEmailVerified: false,
      confirmationTokenHash: codeHash,
      resetPasswordTokenHash: codeHash,
    };
    repository.findByEmail.mockImplementation(() => Promise.resolve(found));
    repository.reserveCodeAttempt.mockImplementation(() =>
      Promise.resolve(attempt),
    );
    service = new AuthService(
      repository as unknown as IUserRepository,
      {} as IInvestigatorProfileRepository,
      {} as JwtService,
      email as unknown as IEmailServicePort,
      { createQueryRunner } as unknown as DataSource,
      {} as ConfigService,
    );
  });

  const rejection = async (
    promise: Promise<unknown>,
  ): Promise<{ status: number; body: Record<string, unknown> }> => {
    try {
      await promise;
    } catch (err) {
      if (!(err instanceof HttpException)) throw err;
      return {
        status: err.getStatus(),
        body: err.getResponse() as Record<string, unknown>,
      };
    }
    throw new Error('Se esperaba un rechazo');
  };

  const confirmationFlows: Array<[string, (code: string) => Promise<unknown>]> =
    [
      ['confirm-email', (code) => service.confirmEmail(EMAIL, code)],
      [
        'setup-account',
        (code) =>
          service.setupAccount({
            email: EMAIL,
            otp: code,
            password: 'Clave_001!',
          }),
      ],
    ];

  describe.each(confirmationFlows)('%s', (_name, run) => {
    it.each([
      ['EXPIRED', 'CODE_EXPIRED'],
      ['EXHAUSTED', 'CODE_ATTEMPTS_EXCEEDED'],
    ] as const)('código correcto con intento %s → 400 %s', async (r, code) => {
      attempt = r;
      const res = await rejection(run(CODE));
      expect(res.status).toBe(400);
      expect(res.body.code).toBe(code);
      expect(createQueryRunner).not.toHaveBeenCalled();
    });

    it('código incorrecto → 400 CODE_INVALID, con el intento contado (máximo 5)', async () => {
      const res = await rejection(run('654321'));
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('CODE_INVALID');
      expect(repository.reserveCodeAttempt).toHaveBeenCalledWith(
        7,
        'CONFIRMATION',
        codeHash,
        5,
      );
      expect(createQueryRunner).not.toHaveBeenCalled();
    });
  });

  describe('reset-password', () => {
    const reset = (code: string): Promise<void> =>
      service.resetPassword(EMAIL, code, 'NuevaClave_001!');

    it('todos los rechazos devuelven el mismo cuerpo', async () => {
      const wrong = await rejection(reset('654321'));
      attempt = 'EXPIRED';
      const expired = await rejection(reset(CODE));
      attempt = 'EXHAUSTED';
      const exhausted = await rejection(reset(CODE));
      found = null;
      const unknown = await rejection(reset(CODE));

      expect(wrong.status).toBe(400);
      expect(wrong.body).toEqual({
        statusCode: 400,
        error: 'Bad Request',
        code: 'CODE_INVALID',
        message: 'Código inválido o expirado. Solicite uno nuevo.',
      });
      expect([expired, exhausted, unknown]).toEqual([wrong, wrong, wrong]);
      expect(repository.update).not.toHaveBeenCalled();
    });

    it('con el código correcto borra el código y el hash de renovación', async () => {
      await reset(CODE);
      expect(repository.update).toHaveBeenCalledWith(
        7,
        expect.objectContaining({
          resetPasswordTokenHash: null,
          resetPasswordExpires: null,
          resetPasswordTokenAttempts: 0,
          refreshTokenHash: null,
        }),
      );
    });
  });

  describe('emisión', () => {
    it.each([
      ['invitación (sin contraseña): 72 horas', undefined, 4320],
      ['autoregistro (con contraseña): 15 minutos', 'hash', 15],
    ])('reenvío de %s', async (_n, passwordHash, minutes) => {
      found = { ...found, passwordHash };
      await service.resendConfirmation(EMAIL);
      expect(repository.issueCode).toHaveBeenCalledWith(
        7,
        'CONFIRMATION',
        expect.any(String),
        minutes,
      );
    });

    it('recuperación: 2 horas, y el código no sale de Math.random', async () => {
      const random = jest.spyOn(Math, 'random');
      await service.forgotPassword(EMAIL);
      await service.resendConfirmation(EMAIL);
      const calls = random.mock.calls.length;
      random.mockRestore();
      expect(calls).toBe(0);
      expect(repository.issueCode).toHaveBeenCalledWith(
        7,
        'PASSWORD_RESET',
        expect.any(String),
        120,
      );
    });
  });
});
