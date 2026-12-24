import { SystemParamKey } from '../application/services/system-params.service';

export interface ParamMetadata {
  unidad: string;
  minimo: number;
  maximo: number;
  alcance: 'FUTURO' | 'INMEDIATO';
}

export const PARAMETROS_METADATA: Record<SystemParamKey, ParamMetadata> = {
  plazo_subsanacion_documental_dias: {
    unidad: 'días hábiles',
    minimo: 1,
    maximo: 365,
    alcance: 'FUTURO',
  },
  plazo_revision_oficio_dias: {
    unidad: 'días hábiles',
    minimo: 1,
    maximo: 90,
    alcance: 'FUTURO',
  },
  entrega_evaluacion_dias_habiles_tras_reunion: {
    unidad: 'días hábiles',
    minimo: 1,
    maximo: 30,
    alcance: 'FUTURO',
  },
  evaluador_urgente_umbral_dias: {
    unidad: 'días',
    minimo: 1,
    maximo: 30,
    alcance: 'INMEDIATO',
  },
  plazo_condicion_dias: {
    unidad: 'días hábiles',
    minimo: 1,
    maximo: 365,
    alcance: 'FUTURO',
  },
  dias_max_sin_convocatoria: {
    unidad: 'días hábiles',
    minimo: 1,
    maximo: 90,
    alcance: 'INMEDIATO',
  },
  dias_alerta_normativo_sin_convocatoria: {
    unidad: 'días hábiles',
    minimo: 1,
    maximo: 90,
    alcance: 'INMEDIATO',
  },
  plazo_observaciones_seguimiento_dias: {
    unidad: 'días calendario',
    minimo: 1,
    maximo: 365,
    alcance: 'FUTURO',
  },
  aviso_hito_seguimiento_offset_1_dias: {
    unidad: 'días',
    minimo: 1,
    maximo: 180,
    alcance: 'INMEDIATO',
  },
  aviso_hito_seguimiento_offset_2_dias: {
    unidad: 'días',
    minimo: 1,
    maximo: 90,
    alcance: 'INMEDIATO',
  },
  alerta_renovacion_offset_1_dias: {
    unidad: 'días',
    minimo: 1,
    maximo: 365,
    alcance: 'INMEDIATO',
  },
  alerta_renovacion_offset_2_dias: {
    unidad: 'días',
    minimo: 1,
    maximo: 180,
    alcance: 'INMEDIATO',
  },
  alerta_renovacion_offset_3_dias: {
    unidad: 'días',
    minimo: 1,
    maximo: 90,
    alcance: 'INMEDIATO',
  },
  plazo_prorroga_hito_dias: {
    unidad: 'días',
    minimo: 1,
    maximo: 90,
    alcance: 'FUTURO',
  },
  // TSK-016-SG14b (v1.7.57, decisión 139).
  plazo_prorroga_renovacion_dias: {
    unidad: 'días',
    minimo: 1,
    maximo: 90,
    alcance: 'FUTURO',
  },
};
