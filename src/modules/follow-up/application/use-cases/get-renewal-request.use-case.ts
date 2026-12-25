import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  ESTADOS_SOLICITUD_VIVA,
  EstadoSolicitudRenovacion,
  SQL_FECHA_VENCIMIENTO_EFECTIVA,
} from '../../domain/solicitud-renovacion.enums';
import {
  canReadSchedule,
  ScheduleProrrogaDto,
  ScheduleReader,
} from './get-schedule.use-case';

const MENSAJE_PROTOCOLO_NO_ENCONTRADO = 'Protocolo no encontrado.';

export interface RenewalRequestStatusDto {
  id: number;
  protocoloId: number;
  versionId: number;
  estado: EstadoSolicitudRenovacion;
  fechaSolicitud: Date;
  fechaVencimientoAprobacion: string;
  /** La mayor entre `fechaVencimientoAprobacion` y el `fechaFin` de sus prórrogas (decisión 135). */
  fechaVencimientoEfectiva: string;
  archivoAnexo25Clave: string;
  convocatoriaId: string | null;
  numeroConvocatoria: string | null;
  fechaReunion: Date | null;
  pronunciamientoMotivo: string | null;
  fechaPronunciamiento: Date | null;
  prorrogas: ScheduleProrrogaDto[];
}

export interface RenewalRequestStatusResponse {
  solicitud: RenewalRequestStatusDto | null;
}

interface ProtocoloRow {
  investigador_principal_id: number | null;
}

interface SolicitudRow {
  id: string;
  protocolo_id: number;
  version_id: number;
  estado: EstadoSolicitudRenovacion;
  fecha_solicitud: Date;
  fecha_vencimiento_aprobacion: string;
  fecha_vencimiento_efectiva: string;
  archivo_anexo25_clave: string;
  convocatoria_id: string | null;
  numero_convocatoria: string | null;
  fecha_reunion: Date | null;
  pronunciamiento_motivo: string | null;
  fecha_pronunciamiento: Date | null;
}

interface ProrrogaRow {
  numero_prorroga: number;
  dias_otorgados: number;
  fecha_inicio: string;
  fecha_fin: string;
  motivo: string | null;
}

/**
 * TSK-016-SG14c — spec-003 RF-16.1 (v1.7.58, decisión 147). Estado de la solicitud de renovación
 * del protocolo: la solicitud en trámite (`SOLICITADA`, `EN_PLENO` o `APLAZADA`) o, si no hay, la
 * última por `fecha_solicitud` e `id` descendentes; `{ solicitud: null }` si nunca hubo una.
 * Acceso con la regla de la agenda (`canReadSchedule`): investigador principal o
 * `RESOLUCION_HISTORIAL`; el resto y un protocolo inexistente reciben 404. Solo lectura.
 */
@Injectable()
export class GetRenewalRequestUseCase {
  constructor(private readonly dataSource: DataSource) {}

  async execute(
    protocolId: number,
    reader: ScheduleReader,
  ): Promise<RenewalRequestStatusResponse> {
    const [protocolo] = await this.dataSource.query<ProtocoloRow[]>(
      `SELECT investigador_principal_id FROM public.protocolos WHERE id = $1`,
      [protocolId],
    );
    if (
      !protocolo ||
      !canReadSchedule(
        protocolo.investigador_principal_id === null
          ? null
          : Number(protocolo.investigador_principal_id),
        reader,
      )
    ) {
      throw new NotFoundException(MENSAJE_PROTOCOLO_NO_ENCONTRADO);
    }

    const [fila] = await this.dataSource.query<SolicitudRow[]>(
      `SELECT sr.id::text AS id,
              sr.protocolo_id,
              sr.version_id,
              sr.estado,
              sr.fecha_solicitud,
              to_char(sr.fecha_vencimiento_aprobacion, 'YYYY-MM-DD') AS fecha_vencimiento_aprobacion,
              to_char(${SQL_FECHA_VENCIMIENTO_EFECTIVA}, 'YYYY-MM-DD') AS fecha_vencimiento_efectiva,
              sr.archivo_anexo25_clave,
              sr.convocatoria_id,
              c.numero_convocatoria,
              c.fecha_reunion,
              sr.pronunciamiento_motivo,
              sr.fecha_pronunciamiento
         FROM seguimiento.solicitudes_renovacion sr
         LEFT JOIN evaluacion.convocatorias c ON c.id = sr.convocatoria_id
        WHERE sr.protocolo_id = $1
        ORDER BY (sr.estado = ANY($2::text[])) DESC,
                 sr.fecha_solicitud DESC,
                 sr.id DESC
        LIMIT 1`,
      [protocolId, ESTADOS_SOLICITUD_VIVA],
    );
    if (!fila) return { solicitud: null };

    const prorrogas = await this.dataSource.query<ProrrogaRow[]>(
      `SELECT numero_prorroga,
              dias_otorgados,
              to_char(fecha_inicio, 'YYYY-MM-DD') AS fecha_inicio,
              to_char(fecha_fin, 'YYYY-MM-DD') AS fecha_fin,
              motivo
         FROM seguimiento.prorrogas_renovacion
        WHERE solicitud_renovacion_id = $1
        ORDER BY numero_prorroga ASC`,
      [fila.id],
    );

    return {
      solicitud: {
        id: Number(fila.id),
        protocoloId: Number(fila.protocolo_id),
        versionId: Number(fila.version_id),
        estado: fila.estado,
        fechaSolicitud: fila.fecha_solicitud,
        fechaVencimientoAprobacion: fila.fecha_vencimiento_aprobacion,
        fechaVencimientoEfectiva: fila.fecha_vencimiento_efectiva,
        archivoAnexo25Clave: fila.archivo_anexo25_clave,
        convocatoriaId: fila.convocatoria_id ?? null,
        numeroConvocatoria: fila.numero_convocatoria ?? null,
        fechaReunion: fila.fecha_reunion ?? null,
        pronunciamientoMotivo: fila.pronunciamiento_motivo ?? null,
        fechaPronunciamiento: fila.fecha_pronunciamiento ?? null,
        prorrogas: prorrogas.map((p) => ({
          numeroProrroga: Number(p.numero_prorroga),
          diasOtorgados: Number(p.dias_otorgados),
          fechaInicio: p.fecha_inicio,
          fechaFin: p.fecha_fin,
          motivo: p.motivo ?? null,
        })),
      },
    };
  }
}
