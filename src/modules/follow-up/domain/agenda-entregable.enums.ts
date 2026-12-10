export enum TipoHitoSeguimiento {
  INFORME_INICIO = 'INFORME_INICIO',
  INFORME_AVANCE = 'INFORME_AVANCE',
  INFORME_FINAL = 'INFORME_FINAL',
}

export enum EstadoHitoSeguimiento {
  PENDIENTE = 'PENDIENTE',
  PRESENTADO = 'PRESENTADO',
  APROBADO = 'APROBADO',
  OBSERVADO = 'OBSERVADO',
  CIERRE_DEFINITIVO = 'CIERRE_DEFINITIVO',
  VENCIDO = 'VENCIDO',
}

/**
 * TSK-016-SG06 — spec-003 RF-15.3 (v1.7.33): pronunciamiento del pleno sobre un informe de
 * seguimiento (seguimiento.informes_entregados.pronunciamiento). Reutiliza los valores de
 * EstadoHitoSeguimiento; sin CONVALIDADO.
 */
export enum PronunciamientoInformeSeguimiento {
  APROBADO = EstadoHitoSeguimiento.APROBADO,
  OBSERVADO = EstadoHitoSeguimiento.OBSERVADO,
  CIERRE_DEFINITIVO = EstadoHitoSeguimiento.CIERRE_DEFINITIVO,
}

/** TSK-016-SG07 — spec-003 RF-15.2 (v1.7.34): código de catalogos.tipos_documento por tipo de hito. */
export const TIPO_DOCUMENTO_POR_HITO = {
  [TipoHitoSeguimiento.INFORME_INICIO]: 'INFORME_INICIO',
  [TipoHitoSeguimiento.INFORME_AVANCE]: 'ANEXO_17',
  [TipoHitoSeguimiento.INFORME_FINAL]: 'ANEXO_18',
} as const;

export type TipoDocumentoSeguimiento =
  (typeof TIPO_DOCUMENTO_POR_HITO)[TipoHitoSeguimiento];

export function tipoDocumentoDeHito(
  tipoHito: TipoHitoSeguimiento,
): TipoDocumentoSeguimiento {
  return TIPO_DOCUMENTO_POR_HITO[tipoHito];
}

export const MENSAJE_HITO_VENCIDO =
  'El hito está vencido y no admite nuevas entregas.';
export const MENSAJE_HITO_EN_REVISION =
  'Ya hay un informe en revisión para este hito.';
export const MENSAJE_HITO_CERRADO = 'El hito ya está cerrado.';

/**
 * TSK-016-SG07 — spec-003 RF-15.2 (v1.7.34): PENDIENTE y OBSERVADO admiten un informe (null);
 * los demás estados devuelven el mensaje del 409. Puro: lo usan los casos de uso y la política.
 */
export function rechazoEntregaInforme(estado: string): string | null {
  switch (estado as EstadoHitoSeguimiento) {
    case EstadoHitoSeguimiento.PENDIENTE:
    case EstadoHitoSeguimiento.OBSERVADO:
      return null;
    case EstadoHitoSeguimiento.VENCIDO:
      return MENSAJE_HITO_VENCIDO;
    case EstadoHitoSeguimiento.PRESENTADO:
      return MENSAJE_HITO_EN_REVISION;
    default:
      return MENSAJE_HITO_CERRADO;
  }
}
