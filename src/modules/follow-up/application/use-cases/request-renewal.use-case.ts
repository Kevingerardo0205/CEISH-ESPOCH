import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { toDayMonthYear } from '../../../../shared/services/deadline-calculator.service';
import { AuditService } from '../../../audit/application/services/audit.service';
import { escapeHtml } from '../../../evaluations/application/services/omitted-evaluators-notice';
import { IEmailServicePort } from '../../../notifications/domain/ports/email.service.port';
import { StorageKeyAccessPolicy } from '../../../storage-access/application/storage-key-access.policy';
import {
  etiquetaInformeSeguimiento,
  TipoHitoSeguimiento,
} from '../../domain/agenda-entregable.enums';
import { MIN_DURACION_RENOVACION_MESES } from '../../domain/renewal-alert-rules';
import {
  EstadoSolicitudRenovacion,
  estaDentroDeVentanaRenovacion,
  MENSAJE_RENOVACION_DUPLICADA,
  MENSAJE_RENOVACION_DURACION_NO_APLICA,
  MENSAJE_RENOVACION_FUERA_DE_VENTANA,
  MENSAJE_RENOVACION_INFORME_VENCIDO,
  MENSAJE_RENOVACION_SOLICITANTE_NO_IP,
} from '../../domain/solicitud-renovacion.enums';
import { RequestRenewalDto } from '../dtos/request-renewal.dto';

export const ACCION_RENEWAL_REQUEST_CREATED = 'RENEWAL_REQUEST_CREATED';

const MENSAJE_PROTOCOLO_NO_ENCONTRADO = 'Protocolo no encontrado.';
const MENSAJE_SIN_RESOLUCION_VIGENTE =
  'El protocolo no tiene una resolución vigente con fecha de vencimiento.';

export interface RequestRenewalReader {
  id: number;
  permissions?: string[];
}

export interface RequestRenewalResult {
  id: number;
  protocoloId: number;
  versionId: number;
  fechaVencimientoAprobacion: string;
  fechaSolicitud: Date;
  estado: EstadoSolicitudRenovacion.SOLICITADA;
  archivoAnexo25Clave: string;
  solicitadaPor: number;
}

interface ProtocoloConResolucionRow {
  protocolo_id: number;
  investigador_principal_id: number | null;
  version_id: number | null;
  fecha_vencimiento_aprobacion: string | null;
  duracion_proyecto_meses: number | null;
  hoy: string;
}

/** TSK-016-SG14c (decisión 141): hito vencido que se enumera en el correo al investigador. */
interface HitoVencidoRow {
  tipo_hito: string;
  numero_secuencia: number;
  fecha_vencimiento: string;
}

interface SolicitudInsertadaRow {
  id: string;
  fecha_solicitud: Date;
}

/**
 * TSK-016-SG14 — spec-003 RF-16.1 (v1.7.54, decisiones 124 a 128).
 *
 * El investigador principal registra la solicitud de renovación del aval ético subiendo la clave
 * del Anexo 25 ya almacenado. Flujo (transaccional):
 *   1. La clave del Anexo 25 se valida con `StorageKeyAccessPolicy.assertCanRead`: comprueba la
 *      forma de la clave (400) y que el solicitante tenga acceso al archivo (404).
 *   2. Dentro de una transacción, `SELECT … FOR UPDATE` sobre el protocolo y su resolución vigente
 *      (`version_actual_id`), leyendo `NOW()` de la base para evaluar la ventana (regla 124: se abre
 *      60 días calendario antes de `fecha_vencimiento_aprobacion` y se cierra en el vencimiento).
 *   3. Si el solicitante no es el investigador principal del protocolo → 403.
 *   4. Si el protocolo no existe o no tiene resolución vigente → 404 / 409.
 *   4b. TSK-016-SG14c (v1.7.58, decisión 145): si `duracion_proyecto_meses` de la resolución
 *      vigente es NULL o <= MIN_DURACION_RENOVACION_MESES → 409 (mismo criterio que RF-16.4).
 *   5. Si algún hito INFORME_INICIO o INFORME_AVANCE está VENCIDO → 409. TSK-016-SG14c (decisión
 *      141): después del rollback se envía un correo al investigador principal con esos hitos; un
 *      fallo del correo solo se registra en el log y la respuesta sigue siendo el mismo 409.
 *   6. `INSERT` en `seguimiento.solicitudes_renovacion` con estado `SOLICITADA`. El índice único
 *      parcial garantiza una sola solicitud viva por `(protocolo_id, fecha_vencimiento_aprobacion)`:
 *      el 23505 se traduce en 409 con mensaje en español.
 *   7. Auditoría `RENEWAL_REQUEST_CREATED` (después del commit; no bloquea el 201 si falla).
 */
@Injectable()
export class RequestRenewalUseCase {
  private readonly logger = new Logger(RequestRenewalUseCase.name);

  constructor(
    private readonly dataSource: DataSource,
    @Inject(StorageKeyAccessPolicy)
    private readonly storageAccess: StorageKeyAccessPolicy,
    private readonly audit: AuditService,
    @Inject(IEmailServicePort)
    private readonly email: IEmailServicePort,
  ) {}

  async execute(
    protocolId: number,
    dto: RequestRenewalDto,
    reader: RequestRenewalReader,
  ): Promise<RequestRenewalResult> {
    const qr = this.dataSource.createQueryRunner();
    await qr.connect();
    await qr.startTransaction();
    let respuesta: RequestRenewalResult;
    let hitosVencidos: HitoVencidoRow[] = [];
    try {
      const [fila] = (await qr.query(
        `SELECT p.id AS protocolo_id,
                p.investigador_principal_id,
                r.version_id,
                to_char(r.fecha_vencimiento_aprobacion, 'YYYY-MM-DD') AS fecha_vencimiento_aprobacion,
                r.duracion_proyecto_meses,
                to_char(NOW() AT TIME ZONE 'America/Guayaquil', 'YYYY-MM-DD') AS hoy
           FROM public.protocolos p
           LEFT JOIN resolucion.resoluciones r ON r.version_id = p.version_actual_id
          WHERE p.id = $1
            FOR UPDATE OF p`,
        [protocolId],
      )) as ProtocoloConResolucionRow[];

      if (!fila) throw new NotFoundException(MENSAJE_PROTOCOLO_NO_ENCONTRADO);
      if (
        fila.investigador_principal_id === null ||
        Number(fila.investigador_principal_id) !== reader.id
      ) {
        throw new ForbiddenException(MENSAJE_RENOVACION_SOLICITANTE_NO_IP);
      }

      // La propiedad del Anexo 25 se valida después del IP: así un solicitante que no es dueño del
      // protocolo recibe 403 explícito en lugar de 404 enmascarado por la política de storage.
      await this.storageAccess.assertCanRead(dto.archivoClave, reader);

      if (fila.version_id === null || !fila.fecha_vencimiento_aprobacion) {
        throw new ConflictException(MENSAJE_SIN_RESOLUCION_VIGENTE);
      }

      if (
        fila.duracion_proyecto_meses === null ||
        Number(fila.duracion_proyecto_meses) <= MIN_DURACION_RENOVACION_MESES
      ) {
        throw new ConflictException(MENSAJE_RENOVACION_DURACION_NO_APLICA);
      }

      if (
        !estaDentroDeVentanaRenovacion(
          fila.hoy,
          fila.fecha_vencimiento_aprobacion,
        )
      ) {
        throw new ConflictException(MENSAJE_RENOVACION_FUERA_DE_VENTANA);
      }

      hitosVencidos = await this.informesVencidos(qr, protocolId);
      if (hitosVencidos.length > 0) {
        throw new ConflictException(MENSAJE_RENOVACION_INFORME_VENCIDO);
      }

      let insertada: SolicitudInsertadaRow;
      try {
        const [ins] = (await qr.query(
          `INSERT INTO seguimiento.solicitudes_renovacion
             (protocolo_id, version_id, fecha_vencimiento_aprobacion,
              archivo_anexo25_clave, solicitada_por)
           VALUES ($1, $2, $3::date, $4, $5)
           RETURNING id::text, fecha_solicitud`,
          [
            protocolId,
            Number(fila.version_id),
            fila.fecha_vencimiento_aprobacion,
            dto.archivoClave,
            reader.id,
          ],
        )) as SolicitudInsertadaRow[];
        insertada = ins;
      } catch (error) {
        if (esSolicitudVivaDuplicada(error)) {
          throw new ConflictException(MENSAJE_RENOVACION_DUPLICADA);
        }
        throw error;
      }

      respuesta = {
        id: Number(insertada.id),
        protocoloId: protocolId,
        versionId: Number(fila.version_id),
        fechaVencimientoAprobacion: fila.fecha_vencimiento_aprobacion,
        fechaSolicitud: insertada.fecha_solicitud,
        estado: EstadoSolicitudRenovacion.SOLICITADA,
        archivoAnexo25Clave: dto.archivoClave,
        solicitadaPor: reader.id,
      };

      await qr.commitTransaction();
    } catch (error) {
      await qr.rollbackTransaction();
      if (hitosVencidos.length > 0) {
        await this.notificarInformesVencidos(protocolId, hitosVencidos).catch(
          (errorCorreo) => {
            this.logger.error(
              `No se pudo enviar el correo de informes vencidos de la solicitud de renovación (protocolo ${protocolId}): ${String(errorCorreo)}`,
            );
          },
        );
      }
      throw error;
    } finally {
      await qr.release();
    }

    await this.audit.createLog({
      userId: reader.id,
      action: ACCION_RENEWAL_REQUEST_CREATED,
      table: 'solicitud_renovacion',
      recordId: respuesta.id,
      newData: {
        protocoloId: respuesta.protocoloId,
        versionId: respuesta.versionId,
        fechaVencimientoAprobacion: respuesta.fechaVencimientoAprobacion,
        archivoAnexo25Clave: respuesta.archivoAnexo25Clave,
        estado: respuesta.estado,
      },
    });

    return respuesta;
  }

  /**
   * RF-16.1 (decisión 124): hitos INFORME_INICIO o INFORME_AVANCE en estado VENCIDO; con alguno,
   * la solicitud se rechaza. Los INFORME_FINAL quedan fuera: vencen al cierre del período de
   * aprobación y la renovación se evalúa antes. TSK-016-SG14c (decisión 141): devuelve la lista
   * completa para el correo al investigador.
   */
  private async informesVencidos(
    qr: { query: (sql: string, params?: unknown[]) => Promise<unknown> },
    protocolId: number,
  ): Promise<HitoVencidoRow[]> {
    return (await qr.query(
      `SELECT tipo_hito, numero_secuencia,
              to_char(fecha_vencimiento, 'YYYY-MM-DD') AS fecha_vencimiento
         FROM seguimiento.agenda_entregables
        WHERE protocolo_id = $1
          AND estado = 'VENCIDO'
          AND tipo_hito = ANY($2::text[])
        ORDER BY fecha_vencimiento, numero_secuencia`,
      [
        protocolId,
        [
          TipoHitoSeguimiento.INFORME_INICIO,
          TipoHitoSeguimiento.INFORME_AVANCE,
        ],
      ],
    )) as HitoVencidoRow[];
  }

  /** TSK-016-SG14c (decisión 141): correo al investigador principal con los informes vencidos. */
  private async notificarInformesVencidos(
    protocolId: number,
    hitos: HitoVencidoRow[],
  ): Promise<void> {
    const [destino] = await this.dataSource.query<
      Array<{
        codigo_ceish: string | null;
        nombres_completos: string | null;
        email_institucional: string | null;
      }>
    >(
      `SELECT p.codigo_ceish, u.nombres_completos, u.email_institucional
         FROM public.protocolos p
         JOIN catalogos.usuarios u ON u.id = p.investigador_principal_id
        WHERE p.id = $1`,
      [protocolId],
    );
    if (!destino?.email_institucional) return;

    const codigo = destino.codigo_ceish ?? `#${protocolId}`;
    const nombre = destino.nombres_completos ?? 'investigador/a';
    const filas = hitos
      .map(
        (h) =>
          `<li>${escapeHtml(etiquetaInformeSeguimiento(h.tipo_hito, Number(h.numero_secuencia)))}` +
          ` — vencido el ${escapeHtml(toDayMonthYear(h.fecha_vencimiento) ?? h.fecha_vencimiento)}</li>`,
      )
      .join('');
    await this.email.sendHtml(
      destino.email_institucional,
      `CEISH: Solicitud de renovación no registrada — Protocolo ${codigo}`,
      `<p>Estimado/a ${escapeHtml(nombre)},</p>` +
        `<p>Su solicitud de renovación del aval ético del protocolo <b>${escapeHtml(codigo)}</b> no se registró porque tiene informes de seguimiento vencidos:</p>` +
        `<ul>${filas}</ul>` +
        '<p>Comuníquese con la Secretaría del CEISH para regularizar estos informes antes de volver a solicitar la renovación.</p>',
    );
  }
}

function esSolicitudVivaDuplicada(error: unknown): boolean {
  const e = error as { code?: string; constraint?: string };
  return (
    e.code === '23505' &&
    e.constraint === 'uq_solicitudes_renovacion_ventana_viva'
  );
}
