export enum AgendaSectionType {
  ACTA_ANTERIOR = 'ACTA_ANTERIOR',
  EVALUACION_DICTAMEN = 'EVALUACION_DICTAMEN',
  SEGUIMIENTO_INFORMES = 'SEGUIMIENTO_INFORMES',
  ASUNTOS_VARIOS = 'ASUNTOS_VARIOS',
}

/** Tipo de punto del orden del día (sin columna en la base). No confundir con ConvocatoriaItemTipo. */
export enum AgendaItemType {
  EVALUACION_INICIAL = 'EVALUACION_INICIAL',
  SUBSANACION = 'SUBSANACION',
  INFORME_INICIO = 'INFORME_INICIO',
  INFORME_AVANCE = 'INFORME_AVANCE',
  INFORME_FIN = 'INFORME_FIN',
}

/**
 * Clase de ítem de una convocatoria: columna `evaluacion.convocatoria_protocolos.item_tipo`
 * (TSK-016-SG08a, spec-003 RF-15.2 v1.7.35). PROTOCOLO lleva version_id; INFORME_SEGUIMIENTO
 * lleva informe_entregado_id; SOLICITUD_RENOVACION (TSK-016-SG14, RF-16.2 v1.7.54) se vincula
 * a `seguimiento.solicitudes_renovacion`. No confundir con AgendaItemType (tipo de punto del
 * orden del día).
 */
export enum ConvocatoriaItemTipo {
  PROTOCOLO = 'PROTOCOLO',
  INFORME_SEGUIMIENTO = 'INFORME_SEGUIMIENTO',
  SOLICITUD_RENOVACION = 'SOLICITUD_RENOVACION',
}
