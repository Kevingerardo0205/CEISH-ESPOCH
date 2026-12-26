import type { EntityManager } from 'typeorm';
import { UserOrmEntity } from '../../infrastructure/database/user.entity.orm';

/** Código de 6 dígitos: confirmación de correo o invitación, y recuperación de contraseña. */
export type AuthCodeKind = 'CONFIRMATION' | 'PASSWORD_RESET';

export type CodeAttemptResult = 'RESERVED' | 'EXPIRED' | 'EXHAUSTED';

export abstract class IUserRepository {
  abstract findByEmail(email: string): Promise<UserOrmEntity | null>;
  abstract findById(id: number): Promise<UserOrmEntity | null>;
  abstract findAll(): Promise<UserOrmEntity[]>;
  abstract save(
    user: Partial<UserOrmEntity>,
    manager?: Record<string, unknown>,
  ): Promise<UserOrmEntity>;
  abstract update(
    id: number,
    data: Partial<UserOrmEntity>,
    manager?: Record<string, unknown>,
  ): Promise<void>;
  abstract findWithToken(
    where: Record<string, unknown>,
  ): Promise<UserOrmEntity[]>;
  /** Login: guarda el hash del refresh token y fija la última actividad en NOW(). */
  abstract startSession(id: number, refreshTokenHash: string): Promise<void>;
  /**
   * Fija la última actividad en NOW(), solo si no hay una guardada o es de hace más de
   * `minIntervalSeconds`. No cambia `actualizado_en`.
   */
  abstract recordActivity(
    id: number,
    minIntervalSeconds: number,
  ): Promise<void>;
  /**
   * Reemplaza el hash del refresh token solo si el guardado sigue siendo `previousHash`, y fija la
   * última actividad en NOW().
   * Devuelve false si otra renovación, un cierre de sesión o un login lo cambió antes.
   */
  abstract rotateRefreshTokenHash(
    id: number,
    previousHash: string,
    nextHash: string,
  ): Promise<boolean>;
  /** Guarda un código nuevo: vence `validMinutes` después de NOW() y con 0 intentos. */
  abstract issueCode(
    id: number,
    kind: AuthCodeKind,
    codeHash: string,
    validMinutes: number,
    manager?: EntityManager,
  ): Promise<void>;
  /**
   * Cuenta un intento de forma atómica ANTES de comparar el código. Solo reserva si el código
   * guardado sigue siendo `codeHash`, no venció (reloj de la base) y le quedan intentos.
   */
  abstract reserveCodeAttempt(
    id: number,
    kind: AuthCodeKind,
    codeHash: string,
    maxAttempts: number,
  ): Promise<CodeAttemptResult>;
  /** Devuelve usuarios activos cuyos roles incluyan alguno de los códigos dados. */
  abstract findByRoleCodes(codes: string[]): Promise<UserByRole[]>;
}

/** Usuario activo encontrado por rol. */
export interface UserByRole {
  id: number;
  fullName: string;
  institutionalEmail: string;
  /** TSK-009-N29: cuáles de los códigos pedidos tiene (no lista sus otros roles). */
  roleCodes: string[];
}
