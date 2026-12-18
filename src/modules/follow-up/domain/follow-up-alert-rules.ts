import { EstadoHitoSeguimiento } from './agenda-entregable.enums';

/** TSK-016-SG10 — spec-003 RF-ALR / RF-15.1 (v1.7.47, decisión 87): estados que reciben avisos previos. */
export const ESTADOS_HITO_CON_AVISO: readonly string[] = [
  EstadoHitoSeguimiento.PENDIENTE,
  EstadoHitoSeguimiento.OBSERVADO,
];

export interface DecisionAvisoHito {
  /** Umbral cuyo correo se envía. */
  umbralAviso: number;
  /** Umbrales a registrar: el del aviso y los mayores ya alcanzados (se dan por cubiertos, decisión 90). */
  umbralesARegistrar: number[];
}

/** Días de calendario entre dos fechas YYYY-MM-DD; negativo si `hasta` es anterior. */
export function diasEntreFechas(desde: string, hasta: string): number {
  const utc = (fecha: string) => {
    const [anio, mes, dia] = fecha.split('-').map(Number);
    return Date.UTC(anio, mes - 1, dia);
  };
  return Math.round((utc(hasta) - utc(desde)) / 86_400_000);
}

/**
 * Decisiones 87 y 90: el umbral más cercano ya alcanzado (`diasRestantes <= umbral`) se avisa una
 * sola vez; si ya tiene registro, no sale nada aunque falten umbrales mayores. Puro.
 */
export function decidirAvisoHito(params: {
  estado: string;
  diasRestantes: number;
  umbrales: readonly number[];
  yaEnviados: readonly number[];
}): DecisionAvisoHito | null {
  const { estado, diasRestantes, umbrales, yaEnviados } = params;
  if (!ESTADOS_HITO_CON_AVISO.includes(estado) || diasRestantes < 0) {
    return null;
  }
  const alcanzados = [...new Set(umbrales)]
    .filter((umbral) => diasRestantes <= umbral)
    .sort((a, b) => a - b);
  if (!alcanzados.length || yaEnviados.includes(alcanzados[0])) return null;
  return { umbralAviso: alcanzados[0], umbralesARegistrar: alcanzados };
}
