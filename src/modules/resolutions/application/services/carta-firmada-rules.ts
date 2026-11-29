/** Códigos de catalogo.tipos_estudio (StudyTypeCode): EX exento, EC ensayo clínico. */
const CODIGO_ESTUDIO_EXENTO = 'EX';
const CODIGO_ENSAYO_CLINICO = 'EC';
import type { ResultadoPleno } from '../../../evaluations/domain/services/calcular-resultado-pleno';
import type { TipoResolucion } from './resultado-resolucion.service';

/**
 * TSK-015-N09 — spec-003 RF-17.2 y RF-17.4 (v1.6.6). Reglas puras de la carta firmada.
 * Sin acceso a datos ni a almacenamiento.
 */

/** Anexos de la carta firmada (catalogos.tipos_documento, TSK-015-N14). */
export const ANEXOS_CARTA = [
  'ANEXO_13',
  'ANEXO_14',
  'ANEXO_15',
  'ANEXO_16',
] as const;
export type AnexoCarta = (typeof ANEXOS_CARTA)[number];

/** Tamaño máximo del PDF de la carta firmada (RF-17.4). */
export const TAMANO_MAXIMO_CARTA_BYTES = 10 * 1024 * 1024;

/** Cabecera que debe tener el contenido del archivo (verificación real, no solo el tipo declarado). */
export const CABECERA_PDF = '%PDF-';

/** Tipo de resolución de cada resultado (APROBADO=1, CON_OBSERVACIONES=2, RECHAZADO=3). */
const TIPO_RESOLUCION_POR_RESULTADO: Record<ResultadoPleno, TipoResolucion> = {
  APROBADO_DEFINITIVO: 1,
  APROBADO_CON_CONDICION: 2,
  NO_APROBADO: 3,
};

/**
 * Anexo exigido (RF-17.2): APROBADO_DEFINITIVO → 13 (observacional/intervención) o 14 (ensayo clínico);
 * APROBADO_CON_CONDICION → 15; NO_APROBADO → 16. El EX no pasa por el pleno: devuelve null.
 */
export function anexoParaResultado(
  resultado: ResultadoPleno,
  tipoEstudio: string,
): AnexoCarta | null {
  if (esEstudioExento(tipoEstudio)) return null;
  switch (resultado) {
    case 'APROBADO_DEFINITIVO':
      return tipoEstudio === CODIGO_ENSAYO_CLINICO ? 'ANEXO_14' : 'ANEXO_13';
    case 'APROBADO_CON_CONDICION':
      return 'ANEXO_15';
    case 'NO_APROBADO':
      return 'ANEXO_16';
    default:
      return null;
  }
}

export function esEstudioExento(tipoEstudio: string): boolean {
  return tipoEstudio === CODIGO_ESTUDIO_EXENTO;
}

/** numero_version independiente por convocatoria-protocolo: máximo existente + 1. */
export function numeroVersionSiguiente(maximoExistente: number): number {
  return maximoExistente + 1;
}

/** El motivo del reemplazo es obligatorio desde la versión 2. */
export function requiereMotivo(numeroVersion: number): boolean {
  return numeroVersion > 1;
}

export function tipoResolucionParaResultado(
  resultado: ResultadoPleno,
): TipoResolucion {
  return TIPO_RESOLUCION_POR_RESULTADO[resultado];
}

/** Prefijo de la clave de una versión: `protocols/{id}/resolutions/{cpId}/v{n}/`. */
export function prefijoClaveCarta(
  protocoloId: number,
  convocatoriaProtocoloId: string,
  numeroVersion: number,
): string {
  return `protocols/${protocoloId}/resolutions/${convocatoriaProtocoloId}/v${numeroVersion}/`;
}

/**
 * TSK-015-N28-4 (spec-003 RF-14.3, v1.7.4): solicitudes de documentos en M2 (carta APROBADO_CON_CONDICION).
 * [PENDIENTE-CONFIRMAR con la Secretaría; provisional]: mínimo de solicitudes cuando el resultado es
 * APROBADO_CON_CONDICION. Única constante de esta regla.
 */
export const MINIMO_SOLICITUDES_M2 = 1;

/** Tipos de solicitud (columna solicitud_tipo). */
export const TIPOS_SOLICITUD = ['CORREGIR', 'AGREGAR'] as const;
export type TipoSolicitud = (typeof TIPOS_SOLICITUD)[number];

/**
 * Código del requisito en el checklist: `codigo_anexo` o, si está vacío, `REQ_<id>` del catálogo.
 * Misma regla que `RequirementsService.calcularRequeridos` (requirements.service.ts).
 */
export function codigoRequisitoCatalogo(
  id: number,
  codigoAnexo: string | null | undefined,
): string {
  return codigoAnexo != null && codigoAnexo.trim() !== ''
    ? codigoAnexo
    : `REQ_${id}`;
}

/** Mensaje de error de la regla «al menos una solicitud» y de «solicitudes sin resultado M2». */
export const MENSAJE_SOLICITUDES_SIN_CONDICION =
  'Las solicitudes de documentos solo se aceptan cuando la carta tiene resultado «aprobado con condición».';
export const MENSAJE_SOLICITUDES_MINIMAS = `La carta «aprobado con condición» exige al menos ${MINIMO_SOLICITUDES_M2} solicitud de documento (corregir o agregar).`;

/** Error de la regla de cantidad de solicitudes en M2 según el resultado, o null si es válida. */
export function errorCantidadSolicitudesM2(
  resultado: ResultadoPleno,
  cantidad: number,
): string | null {
  if (resultado !== 'APROBADO_CON_CONDICION') {
    return cantidad > 0 ? MENSAJE_SOLICITUDES_SIN_CONDICION : null;
  }
  return cantidad < MINIMO_SOLICITUDES_M2 ? MENSAJE_SOLICITUDES_MINIMAS : null;
}

/** Etiqueta de la decisión para el asunto y el cuerpo del correo (igual que el legacy). */
export function etiquetaDecision(resultado: ResultadoPleno): string {
  switch (resultado) {
    case 'APROBADO_DEFINITIVO':
      return 'Protocolo Aprobado';
    case 'NO_APROBADO':
      return 'Protocolo Rechazado';
    default:
      return 'Aprobado con Observaciones / Subsanación';
  }
}
