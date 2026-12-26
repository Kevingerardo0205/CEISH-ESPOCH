import {
  Injectable,
  UnauthorizedException,
  ForbiddenException,
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { UserOrmEntity } from '../../infrastructure/database/user.entity.orm';
import { InvestigatorProfileOrmEntity } from '../../infrastructure/database/investigator-profile.entity.orm';
import { RoleOrmEntity } from '../../infrastructure/database/role.entity.orm';
import { IEmailServicePort } from '../../../notifications/domain/ports/email.service.port';
import { RegisterInvestigatorDto } from '../dtos/register-investigator.dto';
import {
  AuthCodeKind,
  IUserRepository,
} from '../../domain/ports/user.repository.port';
import { IInvestigatorProfileRepository } from '../../domain/ports/investigator-profile.repository.port';

import { RoleCode } from '../../domain/enums/role.enum';
import {
  LoginErrorCode,
  LOGIN_ERROR_MESSAGES,
} from '../../domain/enums/login-error-code.enum';

import {
  AuthErrorCode,
  AUTH_ERROR_MESSAGES,
} from '../../domain/enums/auth-error-code.enum';
import { generateOtpCode } from '../../domain/services/otp-code';
import {
  hashRefreshToken,
  matchesRefreshTokenHash,
} from '../../domain/services/refresh-token-hash';
import {
  INACTIVIDAD_SESION_MINUTOS,
  MAX_INTENTOS_CODIGO,
  VIGENCIA_CODIGO_CONFIRMACION_MINUTOS,
  VIGENCIA_CODIGO_INVITACION_MINUTOS,
  VIGENCIA_CODIGO_RECUPERACION_MINUTOS,
} from '../../../../shared/deadlines/deadline-rules';

import { SetupAccountDto } from '../dtos/setup-account.dto';

/** HU-001 l) decisión 148: distingue un refresh token de un access token. */
const REFRESH_TOKEN_USE = 'refresh';
const REFRESH_TOKEN_ALGORITHM = 'HS256';

/**
 * HU-001 k) Cuerpo de un rechazo del login: conserva la forma por defecto de
 * Nest (statusCode, message, error) y añade el código estable `code`.
 */
function loginErrorBody(
  code: LoginErrorCode,
  statusCode: 401 | 403,
): {
  statusCode: number;
  message: string;
  error: string;
  code: LoginErrorCode;
} {
  return {
    statusCode,
    message: LOGIN_ERROR_MESSAGES[code],
    error: statusCode === 401 ? 'Unauthorized' : 'Forbidden',
    code,
  };
}

/** HU-001 l) y n) Cuerpo de un rechazo con código estable, con la misma forma que el del login. */
function authErrorBody(
  code: AuthErrorCode,
  statusCode: 400 | 401,
): {
  statusCode: number;
  message: string;
  error: string;
  code: AuthErrorCode;
} {
  return {
    statusCode,
    message: AUTH_ERROR_MESSAGES[code],
    error: statusCode === 401 ? 'Unauthorized' : 'Bad Request',
    code,
  };
}

@Injectable()
export class AuthService {
  private readonly MAX_FAILED_ATTEMPTS = 3;
  private readonly LOCK_TIME_MS = 15 * 60 * 1000; // 15 minutes

  constructor(
    private readonly userRepository: IUserRepository,
    private readonly profileRepository: IInvestigatorProfileRepository,
    private readonly jwtService: JwtService,
    private readonly emailService: IEmailServicePort,
    private readonly dataSource: DataSource,
    private readonly configService: ConfigService,
  ) {}

  async setupAccount(dto: SetupAccountDto): Promise<void> {
    const { email, otp, password } = dto;

    if (!email || !otp || !password) {
      throw new BadRequestException(
        'Email, código y contraseña son requeridos',
      );
    }

    // 1. Buscar el usuario
    const user = await this.userRepository.findByEmail(email);

    if (!user) {
      throw new BadRequestException('Usuario no encontrado');
    }

    if (user.isActive && user.isEmailVerified && !user.confirmationTokenHash) {
      throw new BadRequestException('La cuenta ya ha sido configurada');
    }

    if (!user.confirmationTokenHash) {
      throw new BadRequestException(
        'No hay una configuración de cuenta pendiente para este usuario',
      );
    }

    // 2. Validar el código OTP
    await this.assertCodeMatches(
      user.id,
      'CONFIRMATION',
      otp,
      user.confirmationTokenHash,
    );

    // 3. Activar Cuenta y Establecer Password
    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(password, salt);

    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      await queryRunner.manager.update(UserOrmEntity, user.id, {
        passwordHash: hashedPassword,
        isActive: true,
        isEmailVerified: true,
        confirmationTokenHash: null,
        confirmationTokenExpires: null,
        confirmationTokenAttempts: 0,
      });

      await queryRunner.commitTransaction();
      console.log(
        `[AUTH] Cuenta ${email} configurada y activada exitosamente.`,
      );
    } catch (err) {
      await queryRunner.rollbackTransaction();
      console.error('[AUTH ERROR] Error al configurar la cuenta:', err);
      throw err;
    } finally {
      await queryRunner.release();
    }
  }

  async validateUser(email: string, pass: string): Promise<unknown> {
    const user = await this.userRepository.findByEmail(email);

    if (!user || !user.passwordHash) {
      throw new UnauthorizedException(
        loginErrorBody(LoginErrorCode.INVALID_CREDENTIALS, 401),
      );
    }

    this.assertAccountUsable(user);

    const isMatch = await bcrypt.compare(pass, user.passwordHash);

    if (!isMatch) {
      await this.handleFailedAttempt(user);
      throw new UnauthorizedException(
        loginErrorBody(LoginErrorCode.INVALID_CREDENTIALS, 401),
      );
    }

    // Reset failed attempts on success
    if (user.failedAttempts > 0) {
      await this.userRepository.update(user.id, {
        failedAttempts: 0,
        blockedUntil: null,
      });
    }

    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { passwordHash: _pwHash, ...result } = user;
    return result;
  }

  /** Estado de la cuenta (HU-001 k): mismas reglas y orden en el login y en la renovación. */
  private assertAccountUsable(
    user: Pick<UserOrmEntity, 'isActive' | 'isEmailVerified' | 'blockedUntil'>,
  ): void {
    if (!user.isActive) {
      throw new UnauthorizedException(
        loginErrorBody(LoginErrorCode.ACCOUNT_DISABLED, 401),
      );
    }

    if (!user.isEmailVerified) {
      throw new ForbiddenException(
        loginErrorBody(LoginErrorCode.EMAIL_NOT_VERIFIED, 403),
      );
    }

    // Check lockout
    if (user.blockedUntil && user.blockedUntil > new Date()) {
      throw new ForbiddenException(
        loginErrorBody(LoginErrorCode.ACCOUNT_LOCKED, 403),
      );
    }
  }

  /**
   * HU-001 n) decisión 158: cuenta el intento antes de comparar. Rechaza con 400 si el código
   * venció, agotó sus intentos o no coincide.
   */
  private async assertCodeMatches(
    userId: number,
    kind: AuthCodeKind,
    code: string,
    codeHash: string,
  ): Promise<void> {
    const attempt = await this.userRepository.reserveCodeAttempt(
      userId,
      kind,
      codeHash,
      MAX_INTENTOS_CODIGO,
    );
    if (attempt === 'RESERVED' && (await bcrypt.compare(code, codeHash))) {
      return;
    }

    let errorCode = AuthErrorCode.CODE_INVALID;
    // En la recuperación, un solo mensaje: no revela si el correo está registrado.
    if (kind === 'CONFIRMATION') {
      if (attempt === 'EXPIRED') errorCode = AuthErrorCode.CODE_EXPIRED;
      if (attempt === 'EXHAUSTED')
        errorCode = AuthErrorCode.CODE_ATTEMPTS_EXCEEDED;
    }
    throw new BadRequestException(authErrorBody(errorCode, 400));
  }

  private async handleFailedAttempt(user: UserOrmEntity) {
    const newAttempts = user.failedAttempts + 1;
    const updateData: Partial<UserOrmEntity> = { failedAttempts: newAttempts };

    if (newAttempts >= this.MAX_FAILED_ATTEMPTS) {
      updateData.blockedUntil = new Date(Date.now() + this.LOCK_TIME_MS);
    }

    await this.userRepository.update(user.id, updateData);
  }

  /**
   * HU-001 j) Vigencia: construye roles y permisos de la sesión filtrando
   * solo usuarios_roles vigentes (fecha_inicio/fecha_fin), roles activos y
   * sin eliminado_en, y permisos sin eliminado_en.
   * Usada por login(), getMe() y refreshTokens().
   */
  private async buildActiveSessionData(userId: number): Promise<{
    roles: string[];
    permissions: Array<{
      code: string;
      module: {
        code: string;
        name: string;
        icon?: string;
        order: number;
      } | null;
    }>;
  }> {
    const rows: Array<{
      role_code: string;
      perm_code: string;
      mod_code: string | null;
      mod_name: string | null;
      mod_icon: string | null;
      mod_order: number | null;
    }> = await this.dataSource.query(
      `SELECT DISTINCT
         r.codigo   AS role_code,
         p.codigo   AS perm_code,
         m.codigo   AS mod_code,
         m.nombre   AS mod_name,
         m.icono    AS mod_icon,
         m.orden    AS mod_order
       FROM catalogos.usuarios_roles ur
       JOIN catalogos.roles r ON r.id = ur.rol_id
         AND r.activo = true
         AND r.eliminado_en IS NULL
       JOIN catalogos.rol_permisos rp ON rp.rol_id = r.id
       JOIN catalogos.permisos p ON p.id = rp.permiso_id
         AND p.eliminado_en IS NULL
       LEFT JOIN catalogos.modulos m ON m.id = p.modulo_id
       WHERE ur.usuario_id = $1
         AND (ur.fecha_inicio IS NULL OR ur.fecha_inicio <= NOW())
         AND (ur.fecha_fin IS NULL OR ur.fecha_fin >= NOW())`,
      [userId],
    );

    const roleSet = new Set<string>();
    const permMap = new Map<
      string,
      {
        code: string;
        module: {
          code: string;
          name: string;
          icon?: string;
          order: number;
        } | null;
      }
    >();

    for (const row of rows) {
      roleSet.add(row.role_code);
      if (!permMap.has(row.perm_code)) {
        permMap.set(row.perm_code, {
          code: row.perm_code,
          module: row.mod_code
            ? {
                code: row.mod_code,
                name: row.mod_name!,
                icon: row.mod_icon ?? undefined,
                order: row.mod_order!,
              }
            : null,
        });
      }
    }

    return {
      roles: Array.from(roleSet),
      permissions: Array.from(permMap.values()),
    };
  }

  async login(user: unknown) {
    const u = user as UserOrmEntity;

    const { roles, permissions: permissionArray } =
      await this.buildActiveSessionData(u.id);

    const temporalRolesRaw: Array<{
      code: string;
      valid_from: Date | null;
      valid_until: Date | null;
      is_expired: boolean;
    }> = await this.dataSource.query(
      `SELECT r.codigo as code, ur.fecha_inicio as valid_from, ur.fecha_fin as valid_until,
              (CASE
                WHEN (ur.fecha_inicio IS NOT NULL AND ur.fecha_inicio > NOW())
                  OR (ur.fecha_fin IS NOT NULL AND ur.fecha_fin < NOW())
                THEN true
                ELSE false
              END) as is_expired
       FROM catalogos.usuarios_roles ur
       JOIN catalogos.roles r ON ur.rol_id = r.id
         AND r.activo = true
         AND r.eliminado_en IS NULL
       WHERE ur.usuario_id = $1`,
      [u.id],
    );

    const payload = {
      email: u.institutionalEmail,
      sub: u.id,
      roles,
      permissions: permissionArray.map((p) => p.code),
      temporalRoles: temporalRolesRaw.map((tr) => ({
        code: tr.code,
        validFrom: tr.valid_from,
        validUntil: tr.valid_until,
        isExpired: tr.is_expired,
      })),
    };

    const tokens = await this.generateTokens(payload);
    await this.updateRefreshToken(u.id, tokens.refresh_token);

    return {
      access_token: tokens.access_token,
      refresh_token: tokens.refresh_token,
      user: {
        id: u.id,
        fullName: u.fullName,
        email: u.institutionalEmail,
        roles,
        permissions: permissionArray,
        isEmailVerified: u.isEmailVerified,
        investigatorProfile: u.investigatorProfile
          ? {
              documentType: u.investigatorProfile.documentType,
              firstName: u.investigatorProfile.firstName,
              lastName: u.investigatorProfile.firstLastName,
              phone: u.investigatorProfile.phone,
              nationality: u.investigatorProfile.nationality,
              position: u.investigatorProfile.position,
              institution: u.investigatorProfile.institution,
              senescytRegistration: u.investigatorProfile.senescytRegistration,
            }
          : null,
      },
    };
  }

  async getMe(userId: number) {
    const user = await this.userRepository.findById(userId);
    if (!user) throw new NotFoundException('Usuario no encontrado');
    const u = user;

    const { roles, permissions: permissionArray } =
      await this.buildActiveSessionData(userId);

    return {
      id: u.id,
      nationalId: u.nationalId,
      fullName: u.fullName,
      email: u.institutionalEmail,
      isEmailVerified: u.isEmailVerified,
      isActive: u.isActive,
      roles,
      permissions: permissionArray,
      investigatorProfile: u.investigatorProfile
        ? {
            documentType: u.investigatorProfile.documentType,
            firstName: u.investigatorProfile.firstName,
            lastName: u.investigatorProfile.firstLastName,
            phone: u.investigatorProfile.phone,
            nationality: u.investigatorProfile.nationality,
            position: u.investigatorProfile.position,
            institution: u.investigatorProfile.institution,
            senescytRegistration: u.investigatorProfile.senescytRegistration,
          }
        : null,
    };
  }

  /**
   * HU-001 l) Renovación: verifica el JWT antes de tocar la base, compara el SHA-256 completo,
   * exige actividad en la última hora, aplica el estado de la cuenta y rota el hash de forma atómica.
   */
  async refreshTokens(refreshToken: string) {
    const userId = await this.verifyRefreshToken(refreshToken);

    const user = await this.dataSource
      .getRepository(UserOrmEntity)
      .createQueryBuilder('user')
      .addSelect('user.refreshTokenHash')
      .where('user.id = :userId', { userId })
      // HU-001 p) Con 1 hora o más sin actividad, o sin actividad registrada, no hay fila.
      .andWhere(
        'user.lastAccess > NOW() - make_interval(mins => :inactivityMinutes)',
        { inactivityMinutes: INACTIVIDAD_SESION_MINUTOS },
      )
      .getOne();

    if (
      !user?.refreshTokenHash ||
      !matchesRefreshTokenHash(refreshToken, user.refreshTokenHash)
    ) {
      throw this.invalidRefreshToken();
    }

    this.assertAccountUsable(user);

    const { roles, permissions: permissionArray } =
      await this.buildActiveSessionData(userId);

    const payload = {
      email: user.institutionalEmail,
      sub: user.id,
      roles,
      permissions: permissionArray.map((p) => p.code),
    };
    const tokens = await this.generateTokens(payload);
    const rotated = await this.userRepository.rotateRefreshTokenHash(
      user.id,
      user.refreshTokenHash,
      hashRefreshToken(tokens.refresh_token),
    );
    if (!rotated) throw this.invalidRefreshToken();

    return tokens;
  }

  /** HU-001 m) Cierre de sesión: el refresh token del usuario deja de servir. */
  async logout(userId: number): Promise<void> {
    await this.userRepository.update(userId, { refreshTokenHash: null });
  }

  private invalidRefreshToken(): UnauthorizedException {
    return new UnauthorizedException(
      authErrorBody(AuthErrorCode.INVALID_REFRESH_TOKEN, 401),
    );
  }

  /** Firma, vencimiento, algoritmo y tipo del refresh token; devuelve su `sub`. */
  private async verifyRefreshToken(refreshToken: string): Promise<number> {
    const secret = this.configService.getOrThrow<string>(
      'app.jwtRefreshSecret',
    );
    let payload: { sub?: unknown; tokenUse?: unknown };
    try {
      payload = await this.jwtService.verifyAsync(refreshToken, {
        secret,
        algorithms: [REFRESH_TOKEN_ALGORITHM],
      });
    } catch {
      throw this.invalidRefreshToken();
    }
    if (
      payload.tokenUse !== REFRESH_TOKEN_USE ||
      typeof payload.sub !== 'number'
    ) {
      throw this.invalidRefreshToken();
    }
    return payload.sub;
  }

  private async generateTokens(payload: {
    sub: number;
    [key: string]: unknown;
  }) {
    const [at, rt] = await Promise.all([
      this.jwtService.signAsync(payload, {
        expiresIn: '15m',
        secret: this.configService.getOrThrow<string>('app.jwtSecret'),
      }),
      // jti: sin él, dos tokens del mismo usuario firmados en el mismo segundo serían idénticos.
      this.jwtService.signAsync(
        { sub: payload.sub, tokenUse: REFRESH_TOKEN_USE, jti: randomUUID() },
        {
          expiresIn: '7d',
          algorithm: REFRESH_TOKEN_ALGORITHM,
          secret: this.configService.getOrThrow<string>('app.jwtRefreshSecret'),
        },
      ),
    ]);

    return {
      access_token: at,
      refresh_token: rt,
    };
  }

  private async updateRefreshToken(userId: number, refreshToken: string) {
    await this.userRepository.startSession(
      userId,
      hashRefreshToken(refreshToken),
    );
  }

  async register(dto: RegisterInvestigatorDto) {
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      // 1. Verificar si ya existe el correo
      const existing = await this.userRepository.findByEmail(dto.email);
      if (existing)
        throw new BadRequestException(
          'Este correo electrónico ya está registrado',
        );

      const existingByNationalId = await queryRunner.manager.findOne(
        UserOrmEntity,
        {
          where: { nationalId: dto.nationalId },
        },
      );
      if (existingByNationalId) {
        throw new BadRequestException('Esta cédula ya está registrada');
      }

      // 2. Buscar el Rol de Investigador por CÓDIGO (Dinámico)
      const investigatorRole = await queryRunner.manager.findOne(
        RoleOrmEntity,
        {
          where: { code: RoleCode.INVESTIGADOR },
        },
      );

      if (!investigatorRole) {
        throw new Error(
          'Configuración del sistema incompleta: Rol "INVESTIGADOR" no encontrado.',
        );
      }

      // 3. Crear Usuario (Identidad para Auth)
      const salt = await bcrypt.genSalt(10);
      const hashedPassword = await bcrypt.hash(dto.password, salt);
      const code = generateOtpCode();
      const codeHash = await bcrypt.hash(code, 10);

      const user = queryRunner.manager.create(UserOrmEntity, {
        nationalId: dto.nationalId,
        fullName:
          `${dto.firstName} ${dto.middleName || ''} ${dto.firstLastName} ${dto.secondLastName || ''}`.trim(),
        institutionalEmail: dto.email,
        passwordHash: hashedPassword,
        isEmailVerified: false,
        isActive: false, // Inactivo hasta que confirme email
        confirmationTokenHash: codeHash,
        roles: [investigatorRole], // Asignación de rol inmediata
      });

      const savedUser = await queryRunner.manager.save(user);
      await this.userRepository.issueCode(
        savedUser.id,
        'CONFIRMATION',
        codeHash,
        VIGENCIA_CODIGO_CONFIRMACION_MINUTOS,
        queryRunner.manager,
      );

      // 4. Crear Perfil de Investigador (Datos Detallados)
      const profile = queryRunner.manager.create(InvestigatorProfileOrmEntity, {
        userId: savedUser.id,
        documentType: dto.documentType,
        firstName: dto.firstName,
        middleName: dto.middleName,
        firstLastName: dto.firstLastName,
        secondLastName: dto.secondLastName,
        nationality: dto.nationality,
        personalEmail: dto.email,
        phone: dto.phone,
        acceptsTerms: dto.acceptsTerms,
        acceptsRegulations: dto.acceptsRegulations,
      });

      await queryRunner.manager.save(profile);

      await queryRunner.commitTransaction();

      // 5. Enviar Correo con el Código OTP
      await this.emailService.sendEmailConfirmation(
        savedUser.institutionalEmail,
        code,
        savedUser.fullName,
      );

      return {
        id: savedUser.id,
        email: savedUser.institutionalEmail,
        message:
          'Registro exitoso. El código de verificación ha sido enviado a su correo.',
      };
    } catch (err) {
      await queryRunner.rollbackTransaction();
      console.error('[REGISTRATION FAILED]', err);
      throw err;
    } finally {
      await queryRunner.release();
    }
  }

  async confirmEmail(email: string, code: string): Promise<void> {
    if (!email || !code)
      throw new BadRequestException('Email y código son requeridos');

    // 1. Buscar el usuario (el repositorio ahora permite encontrar inactivos)
    const user = await this.userRepository.findByEmail(email);

    if (!user) {
      throw new BadRequestException('Usuario no encontrado');
    }

    if (user.isEmailVerified) {
      return; // Ya está verificado
    }

    if (!user.confirmationTokenHash) {
      throw new BadRequestException(
        'No hay una verificación pendiente para este usuario',
      );
    }

    // 2. Validar el código
    await this.assertCodeMatches(
      user.id,
      'CONFIRMATION',
      code,
      user.confirmationTokenHash,
    );

    // 3. Iniciar Transacción de Activación
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      // Activar campos
      user.isEmailVerified = true;
      user.isActive = true;
      user.confirmationTokenHash = null;
      user.confirmationTokenExpires = null;
      user.confirmationTokenAttempts = 0;

      // Asignar rol de investigador si aplica
      if (
        user.investigatorProfile &&
        (!user.roles || user.roles.length === 0)
      ) {
        const investigatorRole = await queryRunner.manager.findOne(
          RoleOrmEntity,
          {
            where: { code: RoleCode.INVESTIGADOR },
          },
        );
        if (investigatorRole) {
          user.roles = [investigatorRole];
        }
      }

      // IMPORTANTE: Usar save() para guardar la relación de roles
      await queryRunner.manager.save(UserOrmEntity, user);
      await queryRunner.commitTransaction();

      console.log(`[AUTH SUCCESS] Usuario ${email} activado exitosamente.`);
    } catch (err) {
      await queryRunner.rollbackTransaction();
      console.error(
        '[AUTH ERROR] Fallo en la transacción de confirmación:',
        err,
      );
      throw err;
    } finally {
      await queryRunner.release();
    }
  }

  async resendConfirmation(email: string): Promise<void> {
    if (!email)
      throw new BadRequestException('El correo institucional es requerido');

    const user = await this.userRepository.findByEmail(email);

    if (!user || user.isEmailVerified) return;

    const code = generateOtpCode();
    const codeHash = await bcrypt.hash(code, 10);

    // La vigencia depende del código emitido: invitación (sin contraseña) o autoregistro.
    await this.userRepository.issueCode(
      user.id,
      'CONFIRMATION',
      codeHash,
      user.passwordHash
        ? VIGENCIA_CODIGO_CONFIRMACION_MINUTOS
        : VIGENCIA_CODIGO_INVITACION_MINUTOS,
    );

    if (!user.passwordHash) {
      await this.emailService.sendAccountInvitation(
        user.institutionalEmail,
        code,
        user.fullName,
      );
    } else {
      await this.emailService.sendEmailConfirmation(
        user.institutionalEmail,
        code,
        user.fullName,
      );
    }
  }

  async forgotPassword(email: string): Promise<void> {
    const user = await this.userRepository.findByEmail(email);

    if (!user) return;

    const code = generateOtpCode();
    const hash = await bcrypt.hash(code, 10);

    await this.userRepository.issueCode(
      user.id,
      'PASSWORD_RESET',
      hash,
      VIGENCIA_CODIGO_RECUPERACION_MINUTOS,
    );

    await this.emailService.sendPasswordReset(
      user.institutionalEmail,
      code,
      user.fullName,
    );
  }

  async resetPassword(
    email: string,
    code: string,
    newPassword: string,
  ): Promise<void> {
    if (!email || !code)
      throw new BadRequestException('Email y código son requeridos');

    const user = await this.userRepository.findByEmail(email);

    if (!user?.resetPasswordTokenHash) {
      throw new BadRequestException(
        authErrorBody(AuthErrorCode.CODE_INVALID, 400),
      );
    }

    await this.assertCodeMatches(
      user.id,
      'PASSWORD_RESET',
      code,
      user.resetPasswordTokenHash,
    );

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(newPassword, salt);

    await this.userRepository.update(user.id, {
      passwordHash: hashedPassword,
      resetPasswordTokenHash: null,
      resetPasswordExpires: null,
      resetPasswordTokenAttempts: 0,
      // HU-001 l) decisión 154: cambiar la contraseña invalida la sesión renovable.
      refreshTokenHash: null,
    });
  }
}
