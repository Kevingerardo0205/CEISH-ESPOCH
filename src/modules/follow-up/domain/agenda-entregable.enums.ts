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
