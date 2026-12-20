import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import { SystemParamOrmEntity } from '../../infrastructure/database/system-param.entity.orm';
import {
  SYSTEM_PARAM_FALLBACKS,
  SystemParamKey,
  SystemParamsService,
  SP_ALERTA_RENOVACION_OFFSET_1,
  SP_ALERTA_RENOVACION_OFFSET_2,
  SP_ALERTA_RENOVACION_OFFSET_3,
  SP_AVISO_HITO_SEGUIMIENTO_OFFSET_1,
  SP_AVISO_HITO_SEGUIMIENTO_OFFSET_2,
} from '../services/system-params.service';
import { PARAMETROS_METADATA } from '../../domain/parametros-metadata';
import { AuditService } from '../../../audit/application/services/audit.service';

export interface UpdateParamResult {
  clave: string;
  valorAnterior: number;
  valor: number;
  unidad: string;
  alcance: 'FUTURO' | 'INMEDIATO';
  actualizadoPor: number;
  fechaActualizacion: Date;
}

@Injectable()
export class UpdateSystemParamUseCase {
  constructor(
    @InjectRepository(SystemParamOrmEntity)
    private readonly repo: Repository<SystemParamOrmEntity>,
    private readonly dataSource: DataSource,
    private readonly systemParams: SystemParamsService,
    private readonly auditService: AuditService,
  ) {}

  async execute(
    clave: string,
    valor: number,
    userId: number,
    ipAddress?: string,
  ): Promise<{ changed: boolean; result: UpdateParamResult }> {
    const knownKeys = Object.keys(SYSTEM_PARAM_FALLBACKS) as SystemParamKey[];
    if (!knownKeys.includes(clave as SystemParamKey)) {
      throw new NotFoundException(
        `La clave '${clave}' no existe en los parámetros del sistema.`,
      );
    }

    const key = clave as SystemParamKey;
    const meta = PARAMETROS_METADATA[key];

    if (valor < meta.minimo || valor > meta.maximo) {
      throw new BadRequestException(
        `El valor debe estar entre ${meta.minimo} y ${meta.maximo} (${meta.unidad}).`,
      );
    }

    this.validateCrossKeyRules(key, valor);

    const txResult = await this.dataSource.transaction(async (manager) => {
      const row = await manager
        .createQueryBuilder(SystemParamOrmEntity, 'p')
        .setLock('pessimistic_write')
        .where('p.clave = :clave', { clave: key })
        .getOne();

      if (!row) {
        throw new NotFoundException(
          `La clave '${clave}' no existe en los parámetros del sistema.`,
        );
      }

      const valorAnterior = parseInt(row.valor, 10);

      if (valorAnterior === valor) {
        return {
          changed: false,
          result: {
            clave: key,
            valorAnterior,
            valor,
            unidad: meta.unidad,
            alcance: meta.alcance,
            actualizadoPor: userId,
            fechaActualizacion: row.fechaActualizacion ?? new Date(),
          },
        };
      }

      await manager.query(
        `UPDATE sistema.parametros_sistema
         SET valor = $1, actualizado_por = $2, fecha_actualizacion = NOW()
         WHERE clave = $3`,
        [String(valor), userId, key],
      );

      const updated = await manager.findOneBy(SystemParamOrmEntity, {
        clave: key,
      });

      return {
        changed: true,
        result: {
          clave: key,
          valorAnterior,
          valor,
          unidad: meta.unidad,
          alcance: meta.alcance,
          actualizadoPor: userId,
          fechaActualizacion: updated?.fechaActualizacion ?? new Date(),
        },
      };
    });

    if (txResult.changed) {
      await this.systemParams.refresh();

      await this.auditService.createLog({
        userId,
        action: 'SYSTEM_PARAM_UPDATED',
        table: 'sistema.parametros_sistema',
        ipAddress,
        oldData: { clave: key, valorAnterior: txResult.result.valorAnterior },
        newData: { clave: key, valorNuevo: valor, usuario: userId },
      });
    }

    return txResult;
  }

  private validateCrossKeyRules(key: SystemParamKey, valor: number): void {
    if (key === SP_AVISO_HITO_SEGUIMIENTO_OFFSET_1) {
      const offset2 = this.systemParams.get(SP_AVISO_HITO_SEGUIMIENTO_OFFSET_2);
      if (valor <= offset2) {
        throw new BadRequestException(
          `El primer aviso (${valor} días) debe ser estrictamente mayor que el segundo aviso (${offset2} días).`,
        );
      }
    }

    if (key === SP_AVISO_HITO_SEGUIMIENTO_OFFSET_2) {
      const offset1 = this.systemParams.get(SP_AVISO_HITO_SEGUIMIENTO_OFFSET_1);
      if (offset1 <= valor) {
        throw new BadRequestException(
          `El segundo aviso (${valor} días) debe ser estrictamente menor que el primer aviso (${offset1} días).`,
        );
      }
    }

    if (key === SP_ALERTA_RENOVACION_OFFSET_1) {
      const offset2 = this.systemParams.get(SP_ALERTA_RENOVACION_OFFSET_2);
      if (valor <= offset2) {
        throw new BadRequestException(
          `La primera alerta de renovación (${valor} días) debe ser estrictamente mayor que la segunda (${offset2} días).`,
        );
      }
    }

    if (key === SP_ALERTA_RENOVACION_OFFSET_2) {
      const offset1 = this.systemParams.get(SP_ALERTA_RENOVACION_OFFSET_1);
      const offset3 = this.systemParams.get(SP_ALERTA_RENOVACION_OFFSET_3);
      if (offset1 <= valor) {
        throw new BadRequestException(
          `La segunda alerta de renovación (${valor} días) debe ser estrictamente menor que la primera (${offset1} días).`,
        );
      }
      if (valor <= offset3) {
        throw new BadRequestException(
          `La segunda alerta de renovación (${valor} días) debe ser estrictamente mayor que la tercera (${offset3} días).`,
        );
      }
    }

    if (key === SP_ALERTA_RENOVACION_OFFSET_3) {
      const offset2 = this.systemParams.get(SP_ALERTA_RENOVACION_OFFSET_2);
      if (offset2 <= valor) {
        throw new BadRequestException(
          `La tercera alerta de renovación (${valor} días) debe ser estrictamente menor que la segunda (${offset2} días).`,
        );
      }
    }
  }
}
