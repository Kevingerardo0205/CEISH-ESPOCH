import { Injectable, OnModuleInit, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { SystemParamOrmEntity } from '../../infrastructure/database/system-param.entity.orm';
import {
  PLAZO_SUBSANACION_DOCUMENTAL_DIAS,
  PLAZO_REVISION_OFICIO_DIAS,
  ENTREGA_EVALUACION_DIAS_HABILES_TRAS_REUNION,
  EVALUADOR_URGENTE_UMBRAL_DIAS,
  PLAZO_CONDICION_DIAS,
  DIAS_MAX_SIN_CONVOCATORIA,
  DIAS_ALERTA_NORMATIVO_SIN_CONVOCATORIA,
  PLAZO_OBSERVACIONES_SEGUIMIENTO_DIAS,
  AVISO_HITO_SEGUIMIENTO_OFFSET_1_DIAS,
  AVISO_HITO_SEGUIMIENTO_OFFSET_2_DIAS,
  ALERTA_RENOVACION_OFFSETS_DIAS,
} from '../../../../shared/deadlines/deadline-rules';

export const SP_PLAZO_SUBSANACION_DOCUMENTAL =
  'plazo_subsanacion_documental_dias' as const;
export const SP_PLAZO_REVISION_OFICIO = 'plazo_revision_oficio_dias' as const;
export const SP_ENTREGA_EVALUACION_DIAS =
  'entrega_evaluacion_dias_habiles_tras_reunion' as const;
export const SP_EVALUADOR_URGENTE_UMBRAL =
  'evaluador_urgente_umbral_dias' as const;
export const SP_PLAZO_CONDICION = 'plazo_condicion_dias' as const;
export const SP_DIAS_MAX_SIN_CONVOCATORIA =
  'dias_max_sin_convocatoria' as const;
export const SP_DIAS_ALERTA_NORMATIVO_SIN_CONVOCATORIA =
  'dias_alerta_normativo_sin_convocatoria' as const;
export const SP_PLAZO_OBSERVACIONES_SEGUIMIENTO =
  'plazo_observaciones_seguimiento_dias' as const;
export const SP_AVISO_HITO_SEGUIMIENTO_OFFSET_1 =
  'aviso_hito_seguimiento_offset_1_dias' as const;
export const SP_AVISO_HITO_SEGUIMIENTO_OFFSET_2 =
  'aviso_hito_seguimiento_offset_2_dias' as const;
export const SP_ALERTA_RENOVACION_OFFSET_1 =
  'alerta_renovacion_offset_1_dias' as const;
export const SP_ALERTA_RENOVACION_OFFSET_2 =
  'alerta_renovacion_offset_2_dias' as const;
export const SP_ALERTA_RENOVACION_OFFSET_3 =
  'alerta_renovacion_offset_3_dias' as const;
export const SP_PLAZO_PRORROGA_HITO_DIAS = 'plazo_prorroga_hito_dias' as const;
/** TSK-016-SG14b (v1.7.57, decisión 139): prórroga de vencimiento de una renovación aplazada. */
export const SP_PLAZO_PRORROGA_RENOVACION_DIAS =
  'plazo_prorroga_renovacion_dias' as const;

export type SystemParamKey =
  | typeof SP_PLAZO_SUBSANACION_DOCUMENTAL
  | typeof SP_PLAZO_REVISION_OFICIO
  | typeof SP_ENTREGA_EVALUACION_DIAS
  | typeof SP_EVALUADOR_URGENTE_UMBRAL
  | typeof SP_PLAZO_CONDICION
  | typeof SP_DIAS_MAX_SIN_CONVOCATORIA
  | typeof SP_DIAS_ALERTA_NORMATIVO_SIN_CONVOCATORIA
  | typeof SP_PLAZO_OBSERVACIONES_SEGUIMIENTO
  | typeof SP_AVISO_HITO_SEGUIMIENTO_OFFSET_1
  | typeof SP_AVISO_HITO_SEGUIMIENTO_OFFSET_2
  | typeof SP_ALERTA_RENOVACION_OFFSET_1
  | typeof SP_ALERTA_RENOVACION_OFFSET_2
  | typeof SP_ALERTA_RENOVACION_OFFSET_3
  | typeof SP_PLAZO_PRORROGA_HITO_DIAS
  | typeof SP_PLAZO_PRORROGA_RENOVACION_DIAS;

export const SYSTEM_PARAM_FALLBACKS: Record<SystemParamKey, number> = {
  [SP_PLAZO_SUBSANACION_DOCUMENTAL]: PLAZO_SUBSANACION_DOCUMENTAL_DIAS,
  [SP_PLAZO_REVISION_OFICIO]: PLAZO_REVISION_OFICIO_DIAS,
  [SP_ENTREGA_EVALUACION_DIAS]: ENTREGA_EVALUACION_DIAS_HABILES_TRAS_REUNION,
  [SP_EVALUADOR_URGENTE_UMBRAL]: EVALUADOR_URGENTE_UMBRAL_DIAS,
  [SP_PLAZO_CONDICION]: PLAZO_CONDICION_DIAS,
  [SP_DIAS_MAX_SIN_CONVOCATORIA]: DIAS_MAX_SIN_CONVOCATORIA,
  [SP_DIAS_ALERTA_NORMATIVO_SIN_CONVOCATORIA]:
    DIAS_ALERTA_NORMATIVO_SIN_CONVOCATORIA,
  [SP_PLAZO_OBSERVACIONES_SEGUIMIENTO]: PLAZO_OBSERVACIONES_SEGUIMIENTO_DIAS,
  [SP_AVISO_HITO_SEGUIMIENTO_OFFSET_1]: AVISO_HITO_SEGUIMIENTO_OFFSET_1_DIAS,
  [SP_AVISO_HITO_SEGUIMIENTO_OFFSET_2]: AVISO_HITO_SEGUIMIENTO_OFFSET_2_DIAS,
  [SP_ALERTA_RENOVACION_OFFSET_1]: ALERTA_RENOVACION_OFFSETS_DIAS[0],
  [SP_ALERTA_RENOVACION_OFFSET_2]: ALERTA_RENOVACION_OFFSETS_DIAS[1],
  [SP_ALERTA_RENOVACION_OFFSET_3]: ALERTA_RENOVACION_OFFSETS_DIAS[2],
  [SP_PLAZO_PRORROGA_HITO_DIAS]: 15,
  [SP_PLAZO_PRORROGA_RENOVACION_DIAS]: 15,
};

@Injectable()
export class SystemParamsService implements OnModuleInit {
  private readonly logger = new Logger(SystemParamsService.name);
  private readonly cache = new Map<string, number>();
  private readonly warnedKeys = new Set<string>();
  private degraded = false;

  constructor(
    @InjectRepository(SystemParamOrmEntity)
    private readonly repo: Repository<SystemParamOrmEntity>,
  ) {}

  async onModuleInit(): Promise<void> {
    try {
      await this.refresh();
    } catch (e) {
      this.degraded = true;
      this.logger.warn(
        `SystemParamsService: arranque degradado — usando fallbacks (${(e as Error).message})`,
      );
    }
  }

  async refresh(): Promise<void> {
    const rows = await this.repo.find();
    const knownKeys = new Set(Object.keys(SYSTEM_PARAM_FALLBACKS));
    const newCache = new Map<string, number>();

    for (const row of rows) {
      if (!knownKeys.has(row.clave)) {
        this.logger.warn(
          `SystemParam: clave desconocida '${row.clave}' en parametros_sistema — ignorada`,
        );
        continue;
      }
      if (row.tipoDato !== 'INTEGER') {
        this.logger.warn(
          `SystemParam: tipo_dato de '${row.clave}' es '${row.tipoDato}', se esperaba 'INTEGER' — ignorado`,
        );
        continue;
      }
      const valorStr = String(row.valor ?? '');
      if (!/^\d+$/.test(valorStr)) {
        this.logger.warn(
          `SystemParam: valor inválido para '${row.clave}': '${row.valor}' — ignorado, usando fallback`,
        );
        continue;
      }
      const valorNum = parseInt(valorStr, 10);
      if (valorNum <= 0) {
        this.logger.warn(
          `SystemParam: valor no positivo para '${row.clave}': ${valorNum} — ignorado, usando fallback`,
        );
        continue;
      }
      newCache.set(row.clave, valorNum);
    }

    this.cache.clear();
    for (const [k, v] of newCache) {
      this.cache.set(k, v);
    }

    for (const key of Object.keys(SYSTEM_PARAM_FALLBACKS) as SystemParamKey[]) {
      const cached = this.cache.get(key);
      if (cached !== undefined && cached !== SYSTEM_PARAM_FALLBACKS[key]) {
        this.logger.log(
          `SystemParam: ${key} = ${cached} (fallback hardcoded: ${SYSTEM_PARAM_FALLBACKS[key]})`,
        );
      }
    }

    this.degraded = false;
    this.warnedKeys.clear();
  }

  get(clave: SystemParamKey): number {
    const cached = this.cache.get(clave);
    if (cached !== undefined) {
      return cached;
    }
    if (!this.degraded && !this.warnedKeys.has(clave)) {
      this.warnedKeys.add(clave);
      this.logger.warn(
        `SystemParam: '${clave}' no está en caché, usando fallback ${SYSTEM_PARAM_FALLBACKS[clave]}`,
      );
    }
    return SYSTEM_PARAM_FALLBACKS[clave];
  }
}
