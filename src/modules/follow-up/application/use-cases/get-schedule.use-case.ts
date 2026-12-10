import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { Permission } from '../../../../shared/enums/permission.enum';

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
  informe: null;
}

export interface ScheduleResponseDto {
  protocolId: number;
  codigoCeish: string | null;
  titulo: string | null;
  fechaAprobacion: string | null;
  fechaVencimientoAprobacion: string | null;
  periodoSeguimientoDias: number | null;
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
}

interface MilestoneRow {
  id: number;
  tipo_hito: string;
  numero_secuencia: number;
  fecha_vencimiento: string;
  estado: string;
  dias_restantes: number;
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
              r.periodo_seguimiento_dias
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
      `SELECT id,
              tipo_hito,
              numero_secuencia,
              to_char(fecha_vencimiento, 'YYYY-MM-DD') AS fecha_vencimiento,
              estado,
              (fecha_vencimiento - CURRENT_DATE) AS dias_restantes
         FROM seguimiento.agenda_entregables
        WHERE protocolo_id = $1
        ORDER BY fecha_vencimiento ASC, tipo_hito ASC, numero_secuencia ASC`,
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
      hitos: milestones.map((m) => ({
        id: Number(m.id),
        tipoHito: m.tipo_hito,
        numeroSecuencia: Number(m.numero_secuencia),
        fechaVencimiento: m.fecha_vencimiento,
        estado: m.estado,
        diasRestantes: Number(m.dias_restantes),
        informe: null,
      })),
    };
  }
}
