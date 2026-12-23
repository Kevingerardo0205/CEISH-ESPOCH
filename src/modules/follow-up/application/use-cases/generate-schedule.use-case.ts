import { Injectable } from '@nestjs/common';
import { QueryRunner } from 'typeorm';
import { StudyTypeCode } from '../../../protocols/domain/enums/study-type.enum';
import {
  computeFollowUpSchedule,
  FollowUpMilestone,
  FollowUpSchedule,
} from '../../domain/compute-follow-up-schedule';

export interface GenerateScheduleInput {
  protocolId: number;
  /** Versión aprobada: identifica la fila de `resolucion.resoluciones` (una por versión,
   *  o la primera encontrada; con renovación el llamador debe pasar `resolutionId`). */
  versionId: number;
  /**
   * TSK-016-SG03b: fecha base (`YYYY-MM-DD`) de los informes de inicio y avance. Sin ella se usa
   * `protocolos.fecha_aprobacion`. No mueve el vencimiento ni el informe final.
   */
  baseDate?: string;
  /**
   * TSK-016-SG14: id específico de la resolución a usar cuando el protocolo tiene varias filas en
   * `resolucion.resoluciones` (la original más una por renovación). Sin él se sigue el camino de
   * SG03, que filtra por `version_id`.
   */
  resolutionId?: number;
  /**
   * TSK-016-SG14 (RF-16.3, regla D5 v1.7.50): agenda del nuevo período tras la renovación aprobada.
   * `aprobacionEfectiva` es la fecha base del nuevo período (por decisión 127, el antiguo
   * `fecha_vencimiento_aprobacion`). `vigenciaAnios` es la extensión del aval (1 año por defecto
   * normativo). En este camino no se repite `INFORME_INICIO`, `INFORME_AVANCE` cae a la mitad del
   * nuevo período e `INFORME_FINAL` 60 días tras el nuevo vencimiento.
   */
  renewal?: RenewalScheduleContext;
}

export interface RenewalScheduleContext {
  aprobacionEfectiva: string;
  vigenciaAnios: number;
}

type SkippedSchedule =
  { status: 'SKIPPED_EXISTING' } | { status: 'SKIPPED_EXEMPT' };

export type GenerateScheduleResult =
  | { status: 'CREATED'; approvalExpiryDate: string; milestones: number }
  | SkippedSchedule;

export type PreviewScheduleResult =
  ({ status: 'PREVIEW' } & FollowUpSchedule) | SkippedSchedule;

type SchedulePlan =
  | { status: 'PLANNED'; resolutionId: number; schedule: FollowUpSchedule }
  | SkippedSchedule;

interface ScheduleSource {
  fecha_aprobacion: string | null;
  tipo_codigo: string | null;
  periodicidad_informe_dias: number | null;
  requiere_informe_inicio: boolean | null;
  requiere_informe_final: boolean | null;
  resolucion_id: number | null;
  vigencia_aprobacion_anios: number | null;
  periodo_seguimiento_dias: number | null;
  duracion_proyecto_meses: number | null;
}

/**
 * TSK-016-SG03 — spec-003 RF-15.1 v1.7.30. Genera la agenda de seguimiento al registrar la carta
 * APROBADO_DEFINITIVO. Corre dentro de la transacción del registro (recibe su QueryRunner): si
 * falla, se revierte todo. No importa nada del módulo de resoluciones (evita ciclos).
 *
 * - Si el protocolo ya tiene agenda para esta resolución (reemplazo de la carta, o el camino de
 *   renovación TSK-016-SG14 llamándose dos veces), no hace nada.
 * - EX no recibe agenda.
 * - Guarda `resoluciones.fecha_vencimiento_aprobacion` e inserta los hitos calculados por
 *   `computeFollowUpSchedule`.
 * - `preview()` (TSK-016-SG03b) devuelve lo que `execute()` escribiría, sin ningún INSERT ni UPDATE.
 *
 * TSK-016-SG14 (RF-16.3 v1.7.54): con `input.renewal`, el cómputo arranca en `aprobacionEfectiva`
 * (el antiguo `fecha_vencimiento_aprobacion`) y omite `INFORME_INICIO`. En ese camino la salvaguarda
 * `SKIPPED_EXISTING` ya no mira «cualquier agenda existente» sino «agenda para esta misma
 * resolución», detectada como un hito cuya `fecha_vencimiento` es mayor o igual al vencimiento
 * recién calculado (el `INFORME_FINAL` del nuevo período).
 */
@Injectable()
export class GenerateScheduleUseCase {
  async execute(
    qr: QueryRunner,
    input: GenerateScheduleInput,
  ): Promise<GenerateScheduleResult> {
    const plan = await this.plan(qr, input);
    if (plan.status !== 'PLANNED') return plan;
    const { resolutionId, schedule } = plan;

    await qr.query(
      `UPDATE resolucion.resoluciones
          SET fecha_vencimiento_aprobacion = $2::date
        WHERE id = $1`,
      [resolutionId, schedule.approvalExpiryDate],
    );
    await this.insertMilestones(qr, input.protocolId, schedule.milestones);

    return {
      status: 'CREATED',
      approvalExpiryDate: schedule.approvalExpiryDate,
      milestones: schedule.milestones.length,
    };
  }

  async preview(
    qr: QueryRunner,
    input: GenerateScheduleInput,
  ): Promise<PreviewScheduleResult> {
    const plan = await this.plan(qr, input);
    if (plan.status !== 'PLANNED') return plan;
    return { status: 'PREVIEW', ...plan.schedule };
  }

  /** Comprobaciones y cálculo comunes a `execute()` y `preview()`. Solo lee. */
  private async plan(
    qr: QueryRunner,
    input: GenerateScheduleInput,
  ): Promise<SchedulePlan> {
    // Camino de SG03 (sin `renewal`): mantiene la salvaguarda original «cualquier agenda» para no
    // tocar el reemplazo de la carta. TSK-016-SG14 agrega el camino de renovación debajo.
    if (!input.renewal) {
      const existing = (await qr.query(
        `SELECT 1 FROM seguimiento.agenda_entregables WHERE protocolo_id = $1 LIMIT 1`,
        [input.protocolId],
      )) as unknown[];
      if (existing.length > 0) return { status: 'SKIPPED_EXISTING' };
    }

    const [source] = (await qr.query(
      input.resolutionId !== undefined
        ? `SELECT to_char(p.fecha_aprobacion, 'YYYY-MM-DD') AS fecha_aprobacion,
                  te.codigo AS tipo_codigo, te.periodicidad_informe_dias,
                  te.requiere_informe_inicio, te.requiere_informe_final,
                  r.id AS resolucion_id, r.vigencia_aprobacion_anios, r.periodo_seguimiento_dias, r.duracion_proyecto_meses
             FROM public.protocolos p
             LEFT JOIN catalogos.tipos_estudio te ON te.id = p.tipo_estudio_id
             LEFT JOIN resolucion.resoluciones r ON r.id = $2
            WHERE p.id = $1`
        : `SELECT to_char(p.fecha_aprobacion, 'YYYY-MM-DD') AS fecha_aprobacion,
                  te.codigo AS tipo_codigo, te.periodicidad_informe_dias,
                  te.requiere_informe_inicio, te.requiere_informe_final,
                  r.id AS resolucion_id, r.vigencia_aprobacion_anios, r.periodo_seguimiento_dias, r.duracion_proyecto_meses
             FROM public.protocolos p
             LEFT JOIN catalogos.tipos_estudio te ON te.id = p.tipo_estudio_id
             LEFT JOIN resolucion.resoluciones r ON r.version_id = $2
            WHERE p.id = $1`,
      input.resolutionId !== undefined
        ? [input.protocolId, input.resolutionId]
        : [input.protocolId, input.versionId],
    )) as ScheduleSource[];
    if (!source) {
      throw new Error(
        `No se encontró el protocolo ${input.protocolId} para generar la agenda de seguimiento.`,
      );
    }
    if (source.tipo_codigo === StudyTypeCode.EX) {
      return { status: 'SKIPPED_EXEMPT' };
    }
    if (!source.fecha_aprobacion || source.resolucion_id === null) {
      throw new Error(
        'El protocolo no tiene fecha de aprobación o resolución; no se puede generar la agenda de seguimiento.',
      );
    }

    const schedule = input.renewal
      ? computeFollowUpSchedule({
          approvalDate: input.renewal.aprobacionEfectiva,
          reportBaseDate: input.baseDate ?? input.renewal.aprobacionEfectiva,
          validityYears: input.renewal.vigenciaAnios,
          // Regla D5: INFORME_AVANCE a la mitad; INFORME_FINAL 60 días tras el nuevo vencimiento.
          resolutionPeriodDays: null,
          projectDurationMonths: 12 * input.renewal.vigenciaAnios,
          studyTypePeriodDays: source.periodicidad_informe_dias,
          requiresStartReport: false,
          requiresFinalReport: source.requiere_informe_final === true,
        })
      : computeFollowUpSchedule({
          approvalDate: source.fecha_aprobacion,
          reportBaseDate: input.baseDate,
          // NOT NULL en resolucion.resoluciones; solo es nullable aquí por el LEFT JOIN.
          validityYears: source.vigencia_aprobacion_anios as number,
          resolutionPeriodDays: source.periodo_seguimiento_dias,
          projectDurationMonths: source.duracion_proyecto_meses,
          studyTypePeriodDays: source.periodicidad_informe_dias,
          requiresStartReport: source.requiere_informe_inicio === true,
          requiresFinalReport: source.requiere_informe_final === true,
        });

    // Camino de renovación: la salvaguarda detecta agenda del nuevo período (p. ej. un
    // `INFORME_FINAL` cuya `fecha_vencimiento` cae sobre o después del nuevo vencimiento).
    if (input.renewal) {
      const existing = (await qr.query(
        `SELECT 1 FROM seguimiento.agenda_entregables
          WHERE protocolo_id = $1 AND fecha_vencimiento >= $2::date LIMIT 1`,
        [input.protocolId, schedule.approvalExpiryDate],
      )) as unknown[];
      if (existing.length > 0) return { status: 'SKIPPED_EXISTING' };
    }

    return {
      status: 'PLANNED',
      resolutionId: source.resolucion_id,
      schedule,
    };
  }

  private async insertMilestones(
    qr: QueryRunner,
    protocolId: number,
    milestones: FollowUpMilestone[],
  ): Promise<void> {
    if (milestones.length === 0) return;
    const values: string[] = [];
    const params: Array<number | string> = [protocolId];
    for (const m of milestones) {
      const i = params.length;
      values.push(`($1, $${i + 1}, $${i + 2}, $${i + 3}::date)`);
      params.push(m.tipoHito, m.numeroSecuencia, m.fechaVencimiento);
    }
    await qr.query(
      `INSERT INTO seguimiento.agenda_entregables
         (protocolo_id, tipo_hito, numero_secuencia, fecha_vencimiento)
       VALUES ${values.join(', ')}`,
      params,
    );
  }
}
