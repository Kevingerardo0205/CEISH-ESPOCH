import { ExtractJwt, Strategy } from 'passport-jwt';
import { PassportStrategy } from '@nestjs/passport';
import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { INTERVALO_REGISTRO_ACTIVIDAD_SEGUNDOS } from '../../../../shared/deadlines/deadline-rules';
import { IUserRepository } from '../../domain/ports/user.repository.port';

export interface JwtPayload {
  sub: number;
  id: number;
  email: string;
  roles: string[];
  permissions: string[];
  /** 'refresh' solo en los refresh tokens (HU-001 l, decisión 148). */
  tokenUse?: string;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  private readonly logger = new Logger(JwtStrategy.name);

  constructor(
    configService: ConfigService,
    private readonly userRepository: IUserRepository,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromExtractors([
        ExtractJwt.fromAuthHeaderAsBearerToken(),
        (request: Request) => {
          const data = (request?.query?.token as string) ?? '';
          if (!data) {
            return null;
          }
          return data;
        },
      ]),
      ignoreExpiration: false,
      secretOrKey: configService.getOrThrow<string>('app.jwtSecret'),
    });
  }

  async validate(payload: JwtPayload): Promise<JwtPayload> {
    if (payload.tokenUse === 'refresh') {
      throw new UnauthorizedException();
    }
    await this.recordActivity(payload.sub);
    return {
      sub: payload.sub,
      id: payload.sub,
      email: payload.email,
      roles: payload.roles,
      permissions: payload.permissions,
    };
  }

  /** HU-001 p) Registra la actividad de la sesión; si falla, la petición se atiende igual. */
  private async recordActivity(userId: number): Promise<void> {
    try {
      await this.userRepository.recordActivity(
        userId,
        INTERVALO_REGISTRO_ACTIVIDAD_SEGUNDOS,
      );
    } catch (error) {
      this.logger.error(
        `No se pudo registrar la actividad de la sesión: ${error instanceof Error ? error.message : 'error desconocido'}`,
      );
    }
  }
}
