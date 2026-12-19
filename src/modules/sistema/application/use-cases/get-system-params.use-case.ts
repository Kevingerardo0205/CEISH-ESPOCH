import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { SystemParamOrmEntity } from '../../infrastructure/database/system-param.entity.orm';
import { UserOrmEntity } from '../../../auth/infrastructure/database/user.entity.orm';
import {
  SYSTEM_PARAM_FALLBACKS,
  SystemParamKey,
} from '../services/system-params.service';
import { PARAMETROS_METADATA } from '../../domain/parametros-metadata';

export interface SystemParamRow {
  clave: string;
  valor: number;
  descripcion: string | null;
  tipoDato: string | null;
  unidad: string;
  minimo: number;
  maximo: number;
  alcance: 'FUTURO' | 'INMEDIATO';
  actualizadoPor: string | null;
  fechaActualizacion: Date | null;
  valido: boolean;
}

@Injectable()
export class GetSystemParamsUseCase {
  constructor(
    @InjectRepository(SystemParamOrmEntity)
    private readonly repo: Repository<SystemParamOrmEntity>,
  ) {}

  async execute(): Promise<SystemParamRow[]> {
    const rows = await this.repo
      .createQueryBuilder('p')
      .leftJoin(UserOrmEntity, 'u', 'u.id = p.actualizadoPor')
      .addSelect('u.nombres_completos', 'usuario_nombre')
      .orderBy('p.clave', 'ASC')
      .getRawMany<{
        p_id: number;
        p_clave: string;
        p_valor: string;
        p_tipo_dato: string | null;
        p_descripcion: string | null;
        p_actualizado_por: number | null;
        p_fecha_actualizacion: Date | null;
        usuario_nombre: string | null;
      }>();

    const knownKeys = new Set(
      Object.keys(SYSTEM_PARAM_FALLBACKS) as SystemParamKey[],
    );

    return rows
      .filter((r) => knownKeys.has(r.p_clave as SystemParamKey))
      .map((r) => {
        const key = r.p_clave as SystemParamKey;
        const meta = PARAMETROS_METADATA[key];
        const valorStr = String(r.p_valor ?? '');
        const parsed = parseInt(valorStr, 10);
        const isValidInteger =
          /^\d+$/.test(valorStr) && !isNaN(parsed) && parsed > 0;
        const inRange =
          isValidInteger && parsed >= meta.minimo && parsed <= meta.maximo;
        const tipoDatoOk = r.p_tipo_dato === 'INTEGER';

        return {
          clave: key,
          valor: isValidInteger ? parsed : parseInt(valorStr, 10) || 0,
          descripcion: r.p_descripcion,
          tipoDato: r.p_tipo_dato,
          unidad: meta.unidad,
          minimo: meta.minimo,
          maximo: meta.maximo,
          alcance: meta.alcance,
          actualizadoPor: r.usuario_nombre ?? null,
          fechaActualizacion: r.p_fecha_actualizacion ?? null,
          valido: tipoDatoOk && inRange,
        };
      });
  }
}
