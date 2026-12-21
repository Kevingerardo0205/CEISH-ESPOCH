import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  addCalendarDaysToDateString,
  toCalendarDateString,
} from '../../../../shared/services/deadline-calculator.service';
import { AuditService } from '../../../audit/application/services/audit.service';
import {
  SP_PLAZO_PRORROGA_HITO_DIAS,
  SystemParamsService,
} from '../../../sistema/application/services/system-params.service';
import { GrantDeliverableExtensionDto } from '../dtos/grant-deliverable-extension.dto';

export const ACCION_PRORROGA_OTORGADA = 'DELIVERABLE_EXTENSION_GRANTED';
export const MAX_PRORROGAS_HITO = 3;

export interface ProrrogaOtorgadaResult {
  id: number;
  agendaEntregableId: number;
  protocoloId: number;
  numeroProrroga: number;
  diasOtorgados: number;
  fechaVencimientoAnterior: string;
  fechaInicio: string;
  fechaFin: string;
  motivo: string | null;
  estadoHito: 'PENDIENTE';
}

interface HitoLockedRow {
  id: number;
  protocolo_id: number;
  estado: string;
  fecha_vencimiento: string;
}

@Injectable()
export class GrantDeliverableExtensionUseCase {
  constructor(
    private readonly dataSource: DataSource,
    private readonly systemParams: SystemParamsService,
    private readonly audit: AuditService,
  ) {}

  async execute(
    protocoloId: number,
    deliverableId: number,
    dto: GrantDeliverableExtensionDto,
    usuarioId: number,
    now?: Date,
  ): Promise<ProrrogaOtorgadaResult> {
    const dias = dto.dias ?? this.systemParams.get(SP_PLAZO_PRORROGA_HITO_DIAS);
    const fechaInicio = toCalendarDateString(now ?? new Date());
    const fechaFin = addCalendarDaysToDateString(fechaInicio, dias);
    const motivo = dto.motivo?.trim() ? dto.motivo.trim() : null;

    const resultado = await this.dataSource.transaction(async (manager) => {
      const [hito] = await manager.query<HitoLockedRow[]>(
        `SELECT ae.id, ae.protocolo_id, ae.estado,
                to_char(ae.fecha_vencimiento, 'YYYY-MM-DD') AS fecha_vencimiento
           FROM seguimiento.agenda_entregables ae
           JOIN public.protocolos p ON p.id = ae.protocolo_id AND p.eliminado_en IS NULL
          WHERE ae.id = $1 AND ae.protocolo_id = $2
          FOR UPDATE OF ae`,
        [deliverableId, protocoloId],
      );

      if (!hito) {
        throw new NotFoundException('El hito de seguimiento no existe.');
      }

      if (hito.estado !== 'VENCIDO') {
        throw new ConflictException('El hito no está vencido.');
      }

      const [{ conteo }] = await manager.query<Array<{ conteo: number }>>(
        `SELECT count(*)::int AS conteo
           FROM seguimiento.prorrogas_hito
          WHERE agenda_entregable_id = $1`,
        [deliverableId],
      );

      if (conteo >= MAX_PRORROGAS_HITO) {
        throw new ConflictException(
          'Se alcanzó el máximo de 3 prórrogas para este hito; debe llevarse a revocatoria por el pleno.',
        );
      }

      const numeroProrroga = conteo + 1;

      const [insertada] = await manager.query<Array<{ id: number }>>(
        `INSERT INTO seguimiento.prorrogas_hito (
           agenda_entregable_id,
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
          deliverableId,
          numeroProrroga,
          dias,
          hito.fecha_vencimiento,
          fechaInicio,
          fechaFin,
          usuarioId,
          motivo,
        ],
      );

      await manager.query(
        `UPDATE seguimiento.agenda_entregables
            SET estado = 'PENDIENTE',
                fecha_vencimiento = $1::date,
                updated_at = NOW()
          WHERE id = $2`,
        [fechaFin, deliverableId],
      );

      return {
        id: insertada.id,
        agendaEntregableId: deliverableId,
        protocoloId,
        numeroProrroga,
        diasOtorgados: dias,
        fechaVencimientoAnterior: hito.fecha_vencimiento,
        fechaInicio,
        fechaFin,
        motivo,
        estadoHito: 'PENDIENTE' as const,
      };
    });

    await this.audit.createLog({
      userId: usuarioId,
      action: ACCION_PRORROGA_OTORGADA,
      table: 'agenda_entregable',
      recordId: deliverableId,
      oldData: {
        estado: 'VENCIDO',
        fechaVencimiento: resultado.fechaVencimientoAnterior,
      },
      newData: {
        estado: 'PENDIENTE',
        fechaVencimiento: resultado.fechaFin,
        prorrogaId: resultado.id,
        numeroProrroga: resultado.numeroProrroga,
        diasOtorgados: resultado.diasOtorgados,
        motivo: resultado.motivo,
      },
    });

    return resultado;
  }
}
