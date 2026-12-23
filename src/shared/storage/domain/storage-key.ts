import { BadRequestException } from '@nestjs/common';

/**
 * TSK-015-DT03: interpretación de claves de storage, movida sin cambios desde
 * `storage-key-access.policy.ts` (TSK-015-N22a, N22b, N09). Sin dependencias de `src/modules`,
 * para que la usen la política de acceso y el registro de documentos de recepción sin el ciclo
 * reception ↔ storage-access. La política la reexporta.
 */

export type StorageKeyRule =
  | 'RESOLUCION'
  | 'REQUISITO'
  | 'PROTOCOLO_EVALUACION'
  | 'CV'
  | 'PLANTILLA'
  | 'ANEXO9'
  | 'CARTA_FIRMADA'
  | 'INFORME_SEGUIMIENTO'
  | 'REVISION_INFORME'
  | 'ANEXO_25';

export interface ParsedStorageKey {
  rule: StorageKeyRule | null;
  protocolId?: number;
  ownerId?: number;
  /** Solo en requisitos de subsanación de versión: `protocols/{id}/v{n}/requirements/…`. */
  version?: number;
  /** Solo en cartas firmadas (TSK-015-N09): `protocols/{id}/resolutions/{cpId}/v{n}/…`. */
  convocatoriaProtocoloId?: string;
  cartaVersion?: number;
  /** Solo en informes de seguimiento (TSK-016-SG07): `protocols/{id}/follow-up/{hito}/{uuid}.pdf`. */
  agendaEntregableId?: number;
  /** Solo en revisiones del evaluador (TSK-016-SG08d): `protocols/{id}/follow-up/{hito}/reviews/{asignacionId}.pdf`. */
  asignacionInformeId?: number;
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const MAX_KEY_LENGTH = 1024;
const KEY_INVALIDA = 'Clave de archivo inválida.';

/**
 * TSK-015-DT03 (RF-17.6 v1.7.19): id del protocolo que nombra la ruta guardada de un documento
 * (`protocols/N/…` o `/uploads/protocols/N/…`). null si la ruta no tiene ese formato (legacy sin
 * `/`, `http…`). No usa parseStorageKey: rechazaría las rutas `/uploads/…` y `vN.N` históricas.
 * TSK-015-DT09: movida aquí desde la política para usarla también en `createResolution`.
 */
const RUTA_PROTOCOLO_RE = /^(?:\/uploads\/)?protocols\/(\d+)\//;

export function protocoloDeRuta(
  ruta: string | null | undefined,
): number | null {
  const coincidencia = ruta ? RUTA_PROTOCOLO_RE.exec(ruta) : null;
  return coincidencia ? Number(coincidencia[1]) : null;
}

/** Prefijos que se deniegan hasta TSK-015-N22c (sin dueño identificable). */
const PREFIJOS_DENEGADOS: readonly string[] = ['draft'];

/**
 * Interpreta una clave de storage. Lanza 400 si la clave está mal formada o usa un prefijo
 * denegado. Devuelve rule = null si el prefijo no es conocido (la política responde 404).
 */
export function parseStorageKey(key: string): ParsedStorageKey {
  if (
    typeof key !== 'string' ||
    key.length === 0 ||
    key.length > MAX_KEY_LENGTH
  ) {
    throw new BadRequestException(KEY_INVALIDA);
  }
  // Traversal, rutas absolutas, separadores de Windows, caracteres de control y segmentos vacíos.
  if (
    key.includes('..') ||
    key.includes('\\') ||
    key.startsWith('/') ||
    [...key].some((c) => c.charCodeAt(0) < 0x20)
  ) {
    throw new BadRequestException(KEY_INVALIDA);
  }
  const segmentos = key.split('/');
  if (segmentos.some((s) => s.length === 0)) {
    throw new BadRequestException(KEY_INVALIDA);
  }
  const [raiz, segundo, tercero] = segmentos;

  if (PREFIJOS_DENEGADOS.includes(raiz)) {
    throw new BadRequestException(KEY_INVALIDA);
  }

  if (raiz === 'protocols') {
    if (segmentos.length < 3 || !/^\d+$/.test(segundo)) {
      throw new BadRequestException(KEY_INVALIDA);
    }
    const protocolId = Number(segundo);
    // TSK-015-N22b: subsanación de versión, `protocols/{id}/v{n}/requirements/{req}/{file}`.
    if (tercero !== undefined && /^v\d+$/.test(tercero)) {
      const version = Number(tercero.slice(1));
      if (
        version < 1 ||
        segmentos[3] !== 'requirements' ||
        segmentos.length < 6
      ) {
        throw new BadRequestException(KEY_INVALIDA);
      }
      return { rule: 'REQUISITO', protocolId, version };
    }
    // TSK-015-N09 (RF-17.4 v1.6.6): carta firmada, protocols/{id}/resolutions/{cpId}/v{n}/{archivo}.
    if (
      tercero === 'resolutions' &&
      segmentos.length === 6 &&
      /^v\d+$/.test(segmentos[4])
    ) {
      const cartaVersion = Number(segmentos[4].slice(1));
      if (
        cartaVersion < 1 ||
        !UUID_RE.test(segmentos[3]) ||
        !segmentos[5].endsWith('.pdf')
      ) {
        throw new BadRequestException(KEY_INVALIDA);
      }
      return {
        rule: 'CARTA_FIRMADA',
        protocolId,
        convocatoriaProtocoloId: segmentos[3],
        cartaVersion,
      };
    }
    // TSK-016-SG14 (RF-16.1 v1.7.54): Anexo 25 de la solicitud de renovación,
    // protocols/{id}/renewal/{uuid}.pdf.
    if (tercero === 'renewal') {
      const [, , , archivoRenovacion] = segmentos;
      if (
        segmentos.length !== 4 ||
        !archivoRenovacion.toLowerCase().endsWith('.pdf') ||
        !UUID_RE.test(archivoRenovacion.slice(0, -4))
      ) {
        throw new BadRequestException(KEY_INVALIDA);
      }
      return { rule: 'ANEXO_25', protocolId };
    }
    // TSK-016-SG07 (RF-15.2 v1.7.34): informe de seguimiento, protocols/{id}/follow-up/{hito}/{uuid}.pdf.
    if (tercero === 'follow-up') {
      // TSK-016-SG08d (RF-15.2 v1.7.38): revisión del evaluador, seis segmentos con 'reviews'.
      if (segmentos.length === 6 && segmentos[4] === 'reviews') {
        const [, , , hitoRevision, , archivoRevision] = segmentos;
        if (
          !/^[1-9]\d*$/.test(hitoRevision) ||
          !/^[1-9]\d*\.pdf$/.test(archivoRevision)
        ) {
          throw new BadRequestException(KEY_INVALIDA);
        }
        return {
          rule: 'REVISION_INFORME',
          protocolId,
          agendaEntregableId: Number(hitoRevision),
          asignacionInformeId: Number(archivoRevision.slice(0, -4)),
        };
      }
      const [, , , hito, archivo] = segmentos;
      if (
        segmentos.length !== 5 ||
        !/^[1-9]\d*$/.test(hito) ||
        !archivo.toLowerCase().endsWith('.pdf') ||
        !UUID_RE.test(archivo.slice(0, -4))
      ) {
        throw new BadRequestException(KEY_INVALIDA);
      }
      return {
        rule: 'INFORME_SEGUIMIENTO',
        protocolId,
        agendaEntregableId: Number(hito),
      };
    }
    // Clave fija legacy de tres segmentos: se mantiene hasta TSK-015-N18.
    if (tercero === 'resolutions') return { rule: 'RESOLUCION', protocolId };
    if (tercero === 'requirements') return { rule: 'REQUISITO', protocolId };
    return { rule: 'PROTOCOLO_EVALUACION', protocolId };
  }

  if (raiz === 'investigators') {
    if (segmentos.length < 3 || tercero !== 'cv' || !/^\d+$/.test(segundo)) {
      throw new BadRequestException(KEY_INVALIDA);
    }
    return { rule: 'CV', ownerId: Number(segundo) };
  }

  if (raiz === 'templates') return { rule: 'PLANTILLA' };

  if (raiz === 'evaluations' && segundo === 'anexo9') return { rule: 'ANEXO9' };

  return { rule: null };
}
