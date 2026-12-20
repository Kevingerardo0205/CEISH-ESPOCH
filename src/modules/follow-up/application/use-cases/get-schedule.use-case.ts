import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { Permission } from '../../../../shared/enums/permission.enum';
import {
  TipoDocumentoSeguimiento,
  tipoDocumentoDeHito,
  TipoHitoSeguimiento,
} from '../../domain/agenda-entregable.enums';

export interface ScheduleReader {
  id: number;
  permissions?: string[];
}

/** TSK-016-SG04 — spec-003 RF-15.6 v1.7.31. Puro, sin acceso a datos. */
export function canReadSchedule(
  principalInvestigatorId: number | null | undefined,
  reader: ScheduleReader,
): boolean {
  if (
    principalInvestigatorId != null &&
    typeof reader.id === 'number' &&
    principalInvestigatorId === reader.id
  ) {
    return true;
  }
  return (reader.permissions ?? []).includes(Permission.RESOLUCION_HISTORIAL);
}

export interface ScheduleHitoDto {
  id: number;
  tipoHito: string;
  numeroSecuencia: number;
  fechaVencimiento: string;
  estado: string;
  diasRestantes: number;
  informe: ScheduleInformeDto | null;
}

/** TSK-016-SG07 — RF-15.6 v1.7.34: último informe del hito (por fecha_entrega e id). */
export interface ScheduleInformeDto {
  id: number;
  tipoDocumento: TipoDocumentoSeguimiento;
  fechaEntrega: Date;
  pronunciamiento: string | null;
  fechaPronunciamiento: Date | null;
  /** TSK-016-SG09b — RF-15.6 v1.7.45. */
  observacionesPleno: string | null;
}

export interface ScheduleResponseDto {
  protocolId: number;
  codigoCeish: string | null;
  titulo: string | null;
  fechaAprobacion: string | null;
  fechaVencimientoAprobacion: string | null;
  periodoSeguimientoDias: number | null;
  duracionProyectoMeses: number | null;
  hitos: ScheduleHitoDto[];
}

interface ProtocolRow {
  id: number;
  codigo_ceish: string | null;
  titulo: string | null;
  fecha_aprobacion: string | null;
  investigador_principal_id: number | null;
  fecha_vencimiento_aprobacion: string | null;
  periodo_seguimiento_dias: number | null;
  duracion_proyecto_meses: number | null;
}

interface MilestoneRow {
  id: number;
  tipo_hito: TipoHitoSeguimiento;
  numero_secuencia: number;
  fecha_vencimiento: string;
  estado: string;
  dias_restantes: number;
  informe_id: number | null;
  informe_fecha_entrega: Date | null;
  informe_pronunciamiento: string | null;
  informe_fecha_pronunciamiento: Date | null;
  informe_observaciones_pleno: string | null;
}

/**
 * TSK-016-SG04 — spec-003 RF-15.6 v1.7.31. Devuelve la agenda de entregables del protocolo.
 * Acceso: investigador_principal_id = usuario.id O RESOLUCION_HISTORIAL; los demás: 404.
 * El estado VENCIDO se lee de la BD tal como está; lo escribe el cron SG11, no este GET.
 * diasRestantes = fecha_vencimiento - CURRENT_DATE, calculado en SQL con la fecha de la base.
 */
@Injectable()
export class GetScheduleUseCase {
  constructor(private readonly dataSource: DataSource) {}

  async execute(
    protocolId: number,
    reader: ScheduleReader,
  ): Promise<ScheduleResponseDto> {
    const protocols = await this.dataSource.query<ProtocolRow[]>(
      `SELECT p.id,
              p.codigo_ceish,
              p.titulo,
              to_char(p.fecha_aprobacion, 'YYYY-MM-DD') AS fecha_aprobacion,
              p.investigador_principal_id,
              to_char(r.fecha_vencimiento_aprobacion, 'YYYY-MM-DD') AS fecha_vencimiento_aprobacion,
              r.periodo_seguimiento_dias,
              r.duracion_proyecto_meses
         FROM public.protocolos p
         LEFT JOIN resolucion.resoluciones r ON r.version_id = p.version_actual_id
        WHERE p.id = $1`,
      [protocolId],
    );

    if (!protocols.length)
      throw new NotFoundException('Protocolo no encontrado.');
    const [protocol] = protocols;

    if (!canReadSchedule(protocol.investigador_principal_id, reader)) {
      throw new NotFoundException('Protocolo no encontrado.');
    }

    const milestones = await this.dataSource.query<MilestoneRow[]>(
      `SELECT ae.id,
              ae.tipo_hito,
              ae.numero_secuencia,
              to_char(ae.fecha_vencimiento, 'YYYY-MM-DD') AS fecha_vencimiento,
              ae.estado,
              (ae.fecha_vencimiento - CURRENT_DATE) AS dias_restantes,
              inf.id AS informe_id,
              inf.fecha_entrega AS informe_fecha_entrega,
              inf.pronunciamiento AS informe_pronunciamiento,
              inf.fecha_pronunciamiento AS informe_fecha_pronunciamiento,
              inf.observaciones_pleno AS informe_observaciones_pleno
         FROM seguimiento.agenda_entregables ae
         LEFT JOIN LATERAL (
              SELECT ie.id, ie.fecha_entrega, ie.pronunciamiento, ie.fecha_pronunciamiento,
                     ie.observaciones_pleno
                FROM seguimiento.informes_entregados ie
               WHERE ie.agenda_entregable_id = ae.id
               ORDER BY ie.fecha_entrega DESC, ie.id DESC
               LIMIT 1
         ) inf ON true
        WHERE ae.protocolo_id = $1
        ORDER BY ae.fecha_vencimiento ASC, ae.tipo_hito ASC, ae.numero_secuencia ASC`,
      [protocolId],
    );

    return {
      protocolId: Number(protocol.id),
      codigoCeish: protocol.codigo_ceish ?? null,
      titulo: protocol.titulo ?? null,
      fechaAprobacion: protocol.fecha_aprobacion ?? null,
      fechaVencimientoAprobacion: protocol.fecha_vencimiento_aprobacion ?? null,
      periodoSeguimientoDias:
        protocol.periodo_seguimiento_dias !== null &&
        protocol.periodo_seguimiento_dias !== undefined
          ? Number(protocol.periodo_seguimiento_dias)
          : null,
      duracionProyectoMeses:
        protocol.duracion_proyecto_meses !== null &&
        protocol.duracion_proyecto_meses !== undefined
          ? Number(protocol.duracion_proyecto_meses)
          : null,
      hitos: milestones.map((m) => ({
        id: Number(m.id),
        tipoHito: m.tipo_hito,
        numeroSecuencia: Number(m.numero_secuencia),
        fechaVencimiento: m.fecha_vencimiento,
        estado: m.estado,
        diasRestantes: Number(m.dias_restantes),
        informe:
          m.informe_id === null || m.informe_id === undefined
            ? null
            : {
                id: Number(m.informe_id),
                tipoDocumento: tipoDocumentoDeHito(m.tipo_hito),
                fechaEntrega: m.informe_fecha_entrega as Date,
                pronunciamiento: m.informe_pronunciamiento ?? null,
                fechaPronunciamiento: m.informe_fecha_pronunciamiento ?? null,
                observacionesPleno: m.informe_observaciones_pleno ?? null,
              },
      })),
    };
  }
}
