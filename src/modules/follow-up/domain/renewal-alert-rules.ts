import { DecisionAvisoHito } from './follow-up-alert-rules';

export const MIN_DURACION_RENOVACION_MESES = 12;

/**
 * TSK-016-SG13 — spec-003 RF-16.5 / RF-ALR (v1.7.51, decisiones 117-120).
 * Solo protocolos con duracion_proyecto_meses > 12 y diasRestantes >= 0 reciben alertas.
 * Toma el umbral más cercano ya alcanzado (`diasRestantes <= umbral`) y registra también
 * los umbrales mayores ya alcanzados para cubrir corridas atrasadas sin doble correo.
 */
export function decidirAlertaRenovacion(params: {
  duracionProyectoMeses: number | null;
  diasRestantes: number;
  umbrales: readonly number[];
  yaEnviados: readonly number[];
}): DecisionAvisoHito | null {
  const { duracionProyectoMeses, diasRestantes, umbrales, yaEnviados } = params;
  if (
    duracionProyectoMeses === null ||
    duracionProyectoMeses <= MIN_DURACION_RENOVACION_MESES ||
    diasRestantes < 0
  ) {
    return null;
  }
  const alcanzados = [...new Set(umbrales)]
    .filter((umbral) => diasRestantes <= umbral)
    .sort((a, b) => a - b);
  if (!alcanzados.length || yaEnviados.includes(alcanzados[0])) return null;
  return { umbralAviso: alcanzados[0], umbralesARegistrar: alcanzados };
}
