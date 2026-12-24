import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { addCalendarDaysToDateString } from '../../../../shared/services/deadline-calculator.service';
import { AuditService } from '../../../audit/application/services/audit.service';
import { ProtocolStatus } from '../../../protocols/domain/enums/protocol-status.enum';
import {
  SP_PLAZO_PRORROGA_RENOVACION_DIAS,
  SystemParamsService,
} from '../../../sistema/application/services/system-params.service';
import {
  EstadoSolicitudRenovacion,
  MENSAJE_PRORROGA_RENOVACION_FECHA_PASADA,
  MENSAJE_PRORROGA_RENOVACION_NO_APLAZADA,
  MENSAJE_PRORROGA_RENOVACION_PROTOCOLO_VENCIDO,
  SQL_FECHA_VENCIMIENTO_EFECTIVA,
} from '../../domain/solicitud-renovacion.enums';
import { GrantDeliverableExtensionDto } from '../dtos/grant-deliverable-extension.dto';
import { MENSAJE_SOLICITUD_NO_ENCONTRADA } from './process-renewal-verdict.use-case';

export const ACCION_RENEWAL_EXTENSION_GRANTED = 'RENEWAL_EXTENSION_GRANTED';

export interface ProrrogaRenovacionResult {
  id: number;
  solicitudRenovacionId: number;
  protocoloId: number;
  numeroProrroga: number;
  diasOtorgados: number;
  fechaVencimientoAnterior: string;
  fechaInicio: string;
  fechaFin: string;
  motivo: string | null;
  estadoSolicitud: EstadoSolicitudRenovacion.APLAZADA;
}

interface SolicitudLockedRow {
  id: string;
  protocolo_id: number;
  estado: EstadoSolicitudRenovacion;
  protocolo_estado_id: number | null;
  fecha_efectiva: string;
  hoy: string;
}

/** Estados vivos de una solicitud (los del índice `uq_solicitudes_renovacion_ventana_viva`). */
const ESTADOS_VIVOS: readonly EstadoSolicitudRenovacion[] = [
  EstadoSolicitudRenovacion.SOLICITADA,
  EstadoSolicitudRenovacion.EN_PLENO,
  EstadoSolicitudRenovacion.APROBADA,
  EstadoSolicitudRenovacion.APLAZADA,
];

/**
 * TSK-016-SG14b — spec-003 RF-16.3/RF-16.4 (v1.7.57, decisión 139). Patrón de
 * `GrantDeliverableExtensionUseCase` (SG11).
 *
 * La Secretaría otorga una prórroga de vencimiento sobre la solicitud de renovación APLAZADA del
 * protocolo. Transacción: `SELECT … FOR UPDATE` de la solicitud viva más reciente; 404 si no hay;
 * 409 si no está APLAZADA, si el protocolo ya está en VENCIDO_SIN_RENOVACION o si la fecha efectiva
 * de vencimiento ya pasó (hoy en America/Guayaquil, de `NOW()` de la base). Sin tope de prórrogas:
 * `numero_prorroga` = las ya otorgadas + 1. `fecha_fin = fecha efectiva anterior + días`
 * (`dias` del cuerpo o el parámetro `plazo_prorroga_renovacion_dias`). La solicitud no cambia de
 * estado. Auditoría `RENEWAL_EXTENSION_GRANTED` tras el commit.
 */
@Injectable()
export class GrantRenewalExtensionUseCase {
  constructor(
    private readonly dataSource: DataSource,
    private readonly systemParams: SystemParamsService,
    private readonly audit: AuditService,
  ) {}

  async execute(
    protocoloId: number,
    dto: GrantDeliverableExtensionDto,
    usuarioId: number,
  ): Promise<ProrrogaRenovacionResult> {
    const dias =
      dto.dias ?? this.systemParams.get(SP_PLAZO_PRORROGA_RENOVACION_DIAS);
    const motivo = dto.motivo?.trim() ? dto.motivo.trim() : null;

    const resultado = await this.dataSource.transaction(async (manager) => {
      const [solicitud] = await manager.query<SolicitudLockedRow[]>(
        `SELECT sr.id::text AS id,
                sr.protocolo_id,
                sr.estado,
                p.estado_id AS protocolo_estado_id,
                to_char(${SQL_FECHA_VENCIMIENTO_EFECTIVA}, 'YYYY-MM-DD') AS fecha_efectiva,
                to_char(NOW() AT TIME ZONE 'America/Guayaquil', 'YYYY-MM-DD') AS hoy
           FROM seguimiento.solicitudes_renovacion sr
           JOIN public.protocolos p ON p.id = sr.protocolo_id AND p.eliminado_en IS NULL
          WHERE sr.protocolo_id = $1
            AND sr.estado = ANY($2::text[])
          ORDER BY sr.id DESC
          LIMIT 1
            FOR UPDATE OF sr`,
        [protocoloId, ESTADOS_VIVOS],
      );

      if (!solicitud) {
        throw new NotFoundException(MENSAJE_SOLICITUD_NO_ENCONTRADA);
      }
      if (solicitud.estado !== EstadoSolicitudRenovacion.APLAZADA) {
        throw new ConflictException(MENSAJE_PRORROGA_RENOVACION_NO_APLAZADA);
      }
      if (
        Number(solicitud.protocolo_estado_id) ===
        Number(ProtocolStatus.VENCIDO_SIN_RENOVACION)
      ) {
        throw new ConflictException(
          MENSAJE_PRORROGA_RENOVACION_PROTOCOLO_VENCIDO,
        );
      }
      if (solicitud.fecha_efectiva < solicitud.hoy) {
        throw new ConflictException(MENSAJE_PRORROGA_RENOVACION_FECHA_PASADA);
      }

      const [{ conteo }] = await manager.query<Array<{ conteo: number }>>(
        `SELECT count(*)::int AS conteo
           FROM seguimiento.prorrogas_renovacion
          WHERE solicitud_renovacion_id = $1`,
        [solicitud.id],
      );
      const numeroProrroga = Number(conteo) + 1;
      const fechaFin = addCalendarDaysToDateString(
        solicitud.fecha_efectiva,
        dias,
      );

      const [insertada] = await manager.query<Array<{ id: number }>>(
        `INSERT INTO seguimiento.prorrogas_renovacion (
           solicitud_renovacion_id,
           numero_prorroga,
           dias_otorgados,
           fecha_vencimiento_anterior,
           fecha_inicio,
           fecha_fin,
           otorgada_por_id,
           motivo
         )
         VALUES ($1, $2, $3, $4::date, $5::date, $6::date, $7, $8)
         RETURNING id`,
        [
          solicitud.id,
          numeroProrroga,
          dias,
          solicitud.fecha_efectiva,
          solicitud.hoy,
          fechaFin,
          usuarioId,
          motivo,
        ],
      );

      return {
        id: Number(insertada.id),
        solicitudRenovacionId: Number(solicitud.id),
        protocoloId,
        numeroProrroga,
        diasOtorgados: dias,
        fechaVencimientoAnterior: solicitud.fecha_efectiva,
        fechaInicio: solicitud.hoy,
        fechaFin,
        motivo,
        estadoSolicitud: EstadoSolicitudRenovacion.APLAZADA as const,
      };
    });

    await this.audit.createLog({
      userId: usuarioId,
      action: ACCION_RENEWAL_EXTENSION_GRANTED,
      table: 'solicitud_renovacion',
      recordId: resultado.solicitudRenovacionId,
      oldData: { fechaVencimientoEfectiva: resultado.fechaVencimientoAnterior },
      newData: {
        prorrogaId: resultado.id,
        protocoloId: resultado.protocoloId,
        numeroProrroga: resultado.numeroProrroga,
        diasOtorgados: resultado.diasOtorgados,
        fechaVencimientoEfectiva: resultado.fechaFin,
        motivo: resultado.motivo,
      },
    });

    return resultado;
  }
}
