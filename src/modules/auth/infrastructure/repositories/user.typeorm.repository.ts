import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  Repository,
  FindOptionsWhere,
  DataSource,
  EntityManager,
} from 'typeorm';
import {
  AuthCodeKind,
  CodeAttemptResult,
  IUserRepository,
  UserByRole,
} from '../../domain/ports/user.repository.port';
import { UserOrmEntity } from '../database/user.entity.orm';
import { BaseTypeOrmRepository } from '../../../../shared/db/base.repository';

const CODE_FIELDS = {
  CONFIRMATION: {
    hash: 'confirmationTokenHash',
    expires: 'confirmationTokenExpires',
    attempts: 'confirmationTokenAttempts',
    attemptsColumn: 'token_confirmacion_intentos',
  },
  PASSWORD_RESET: {
    hash: 'resetPasswordTokenHash',
    expires: 'resetPasswordExpires',
    attempts: 'resetPasswordTokenAttempts',
    attemptsColumn: 'token_recuperacion_intentos',
  },
} as const;

@Injectable()
export class UserTypeOrmRepository
  extends BaseTypeOrmRepository<UserOrmEntity>
  implements IUserRepository
{
  constructor(
    @InjectRepository(UserOrmEntity)
    private readonly userRepo: Repository<UserOrmEntity>,
    private readonly dataSource: DataSource,
  ) {
    super(userRepo);
  }

  async findById(id: number): Promise<UserOrmEntity | null> {
    return this.userRepo.findOne({
      where: { id },
      relations: [
        'roles',
        'investigatorProfile',
        'roles.permissions',
        'roles.permissions.module',
      ],
    });
  }

  async findAll(): Promise<UserOrmEntity[]> {
    return this.userRepo.find({
      relations: ['roles', 'investigatorProfile'],
      order: { id: 'DESC' },
    });
  }

  async save(
    user: Partial<UserOrmEntity>,
    manager?: Record<string, unknown>,
  ): Promise<UserOrmEntity> {
    const repo = manager
      ? (manager as any).getRepository(UserOrmEntity)
      : this.userRepo;
    return repo.save(user);
  }

  async update(
    id: number,
    data: Partial<UserOrmEntity>,
    manager?: Record<string, unknown>,
  ): Promise<void> {
    const repo = manager
      ? (manager as any).getRepository(UserOrmEntity)
      : this.userRepo;
    await repo.update(id, data);
  }

  async findByEmail(email: string): Promise<UserOrmEntity | null> {
    return this.userRepo.findOne({
      where: { institutionalEmail: email },
      relations: [
        'roles',
        'investigatorProfile',
        'roles.permissions',
        'roles.permissions.module',
      ],
      select: {
        id: true,
        nationalId: true,
        fullName: true,
        institutionalEmail: true,
        passwordHash: true,
        isActive: true,
        failedAttempts: true,
        blockedUntil: true,
        isEmailVerified: true,
        confirmationTokenHash: true,
        resetPasswordTokenHash: true,
        resetPasswordExpires: true,
      },
    });
  }

  async findWithToken(
    where: FindOptionsWhere<UserOrmEntity>,
  ): Promise<UserOrmEntity[]> {
    return this.userRepo.find({
      where,
      select: [
        'id',
        'confirmationTokenHash',
        'resetPasswordTokenHash',
        'resetPasswordExpires',
        'isEmailVerified',
      ],
    });
  }

  async startSession(id: number, refreshTokenHash: string): Promise<void> {
    await this.userRepo.update(id, {
      refreshTokenHash,
      lastAccess: () => 'NOW()',
    });
  }

  async recordActivity(id: number, minIntervalSeconds: number): Promise<void> {
    // SQL directo: update() de TypeORM cambiaría también actualizado_en.
    await this.userRepo.query(
      `UPDATE catalogos.usuarios SET ultimo_acceso = NOW()
        WHERE id = $1
          AND (ultimo_acceso IS NULL
               OR ultimo_acceso < NOW() - make_interval(secs => $2))`,
      [id, minIntervalSeconds],
    );
  }

  async rotateRefreshTokenHash(
    id: number,
    previousHash: string,
    nextHash: string,
  ): Promise<boolean> {
    const result = await this.userRepo.update(
      { id, refreshTokenHash: previousHash },
      { refreshTokenHash: nextHash, lastAccess: () => 'NOW()' },
    );
    return result.affected === 1;
  }

  async issueCode(
    id: number,
    kind: AuthCodeKind,
    codeHash: string,
    validMinutes: number,
    manager?: EntityManager,
  ): Promise<void> {
    const fields = CODE_FIELDS[kind];
    const repo = manager ? manager.getRepository(UserOrmEntity) : this.userRepo;
    await repo
      .createQueryBuilder()
      .update()
      .set({
        [fields.hash]: codeHash,
        [fields.expires]: () => 'NOW() + make_interval(mins => :validMinutes)',
        [fields.attempts]: 0,
      })
      .where('id = :id', { id })
      .setParameter('validMinutes', validMinutes)
      .execute();
  }

  async reserveCodeAttempt(
    id: number,
    kind: AuthCodeKind,
    codeHash: string,
    maxAttempts: number,
  ): Promise<CodeAttemptResult> {
    const fields = CODE_FIELDS[kind];
    const result = await this.userRepo
      .createQueryBuilder()
      .update()
      .set({ [fields.attempts]: () => `${fields.attemptsColumn} + 1` })
      .where('id = :id', { id })
      .andWhere(`${fields.hash} = :codeHash`, { codeHash })
      .andWhere(`${fields.attempts} < :maxAttempts`, { maxAttempts })
      .andWhere(`${fields.expires} > NOW()`)
      .execute();
    if (result.affected === 1) return 'RESERVED';

    const exhausted = await this.userRepo
      .createQueryBuilder('user')
      .where('user.id = :id', { id })
      .andWhere(`user.${fields.hash} = :codeHash`, { codeHash })
      .andWhere(`user.${fields.attempts} >= :maxAttempts`, { maxAttempts })
      .getExists();
    return exhausted ? 'EXHAUSTED' : 'EXPIRED';
  }

  async findByRoleCodes(codes: string[]): Promise<UserByRole[]> {
    if (!codes.length) return [];
    const rows: Array<{
      id: number;
      nombres_completos: string;
      email_institucional: string;
      role_codes: string[];
    }> = await this.dataSource.query(
      `SELECT u.id, u.nombres_completos, u.email_institucional,
              array_agg(DISTINCT r.codigo::text) AS role_codes
       FROM catalogos.usuarios u
       JOIN catalogos.usuarios_roles ur ON ur.usuario_id = u.id
       JOIN catalogos.roles r           ON r.id = ur.rol_id
       WHERE r.codigo = ANY($1)
         AND u.activo = true
       GROUP BY u.id, u.nombres_completos, u.email_institucional`,
      [codes],
    );
    return rows.map((row) => ({
      id: row.id,
      fullName: row.nombres_completos,
      institutionalEmail: row.email_institucional,
      roleCodes: row.role_codes,
    }));
  }
}
