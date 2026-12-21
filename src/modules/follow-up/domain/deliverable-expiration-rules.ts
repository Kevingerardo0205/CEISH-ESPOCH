export type OffsetTipoProrroga = 'MITAD' | '24H';

const ESTADOS_VENCIBLES = new Set(['PENDIENTE', 'OBSERVADO']);

/**
 * Determina si un hito debe pasar a VENCIDO en la fecha calendario actual (America/Guayaquil).
 * Aplica únicamente a hitos en estado PENDIENTE u OBSERVADO cuya fecha_vencimiento ya pasó (< hoy).
 */
export function debeVencerHito(
  estado: string,
  fechaVencimiento: string,
  hoyGuayaquil: string,
): boolean {
  return ESTADOS_VENCIBLES.has(estado) && fechaVencimiento < hoyGuayaquil;
}

/**
 * Decide qué avisos de prórroga deben enviarse hoy según los días otorgados,
 * los días restantes hasta fecha_fin y los avisos ya registrados.
 */
export function decidirAvisosProrroga(
  diasOtorgados: number,
  diasRestantes: number,
  yaEnviados: readonly OffsetTipoProrroga[],
): OffsetTipoProrroga[] {
  if (diasRestantes < 0 || diasOtorgados <= 0) {
    return [];
  }
  const porEnviar: OffsetTipoProrroga[] = [];
  const umbralMitad = Math.floor(diasOtorgados / 2);

  if (diasRestantes <= umbralMitad && !yaEnviados.includes('MITAD')) {
    porEnviar.push('MITAD');
  }
  if (diasRestantes <= 1 && !yaEnviados.includes('24H')) {
    porEnviar.push('24H');
  }

  return porEnviar;
}
