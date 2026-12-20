import {
  PLAZO_INFORME_FINAL_DIAS,
  PLAZO_INFORME_INICIO_DIAS,
} from '../../../shared/deadlines/deadline-rules';
import { addCalendarDaysToDateString } from '../../../shared/services/deadline-calculator.service';
import { TipoHitoSeguimiento } from './agenda-entregable.enums';

/**
 * TSK-016-SG03 — spec-003 RF-15.1 v1.7.30. Cálculo puro de la agenda de seguimiento.
 *
 * Todas las fechas son de calendario (`YYYY-MM-DD`, America/Guayaquil): la aritmética se hace sobre
 * año, mes y día (`addCalendarDaysToDateString`), así que no depende de la zona del proceso.
 *
 * - Vencimiento de la aprobación = aprobación + `vigencia` años (29/02 → 28/02 si no es bisiesto).
 * - INFORME_INICIO = aprobación + PLAZO_INFORME_INICIO_DIAS, solo si `requiresStartReport`.
 * - INFORME_AVANCE k = aprobación + periodicidad × k, solo mientras sea anterior al vencimiento.
 *   Periodicidad: la de la resolución o, si es null, la del tipo de estudio. La anual (365 días o
 *   más) no genera avances aunque el período incluya un 29 de febrero; 0 o null tampoco.
 * - INFORME_FINAL = vencimiento + PLAZO_INFORME_FINAL_DIAS, solo si `requiresFinalReport`.
 * - Con `reportBaseDate` (TSK-016-SG03b), INFORME_INICIO e INFORME_AVANCE se cuentan desde esa fecha;
 *   el vencimiento y el INFORME_FINAL siguen saliendo de la aprobación.
 */

/** Periodicidad desde la cual no hay avances: el año de vigencia lo cubre el informe final. */
const PERIODICIDAD_ANUAL_DIAS = 365;

export interface FollowUpScheduleInput {
  /** `protocolos.fecha_aprobacion` en formato `YYYY-MM-DD`. */
  approvalDate: string;
  /** Fecha base de los informes de inicio y avance (`YYYY-MM-DD`); por defecto, `approvalDate`. */
  reportBaseDate?: string;
  /** `resoluciones.vigencia_aprobacion_anios`. */
  validityYears: number;
  /** `resoluciones.periodo_seguimiento_dias` (puede ser null). */
  resolutionPeriodDays: number | null;
  /** `resoluciones.duracion_proyecto_meses` (puede ser null). */
  projectDurationMonths?: number | null;
  /** `tipos_estudio.periodicidad_informe_dias`: respaldo cuando la resolución no tiene periodicidad. */
  studyTypePeriodDays: number | null;
  /** `tipos_estudio.requiere_informe_inicio`. */
  requiresStartReport: boolean;
  /** `tipos_estudio.requiere_informe_final`. */
  requiresFinalReport: boolean;
}

export interface FollowUpMilestone {
  tipoHito: TipoHitoSeguimiento;
  numeroSecuencia: number;
  /** `YYYY-MM-DD`. */
  fechaVencimiento: string;
}

export interface FollowUpSchedule {
  /** `YYYY-MM-DD`: va a `resoluciones.fecha_vencimiento_aprobacion`. */
  approvalExpiryDate: string;
  milestones: FollowUpMilestone[];
}

interface CalendarDate {
  year: number;
  month: number; // 1-12
  day: number;
}

function parseCalendarDate(value: string): CalendarDate {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) {
    throw new Error(
      `Fecha de aprobación inválida para la agenda de seguimiento: '${value}'.`,
    );
  }
  return { year: +match[1], month: +match[2], day: +match[3] };
}

function formatCalendarDate({ year, month, day }: CalendarDate): string {
  const pad = (value: number, length: number) =>
    String(value).padStart(length, '0');
  return `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}`;
}

function addCalendarDays(base: CalendarDate, days: number): string {
  return addCalendarDaysToDateString(formatCalendarDate(base), days);
}

function addCalendarYears(base: CalendarDate, years: number): CalendarDate {
  const year = base.year + years;
  // Día 0 del mes siguiente = último día del mes de destino (28 o 29 en febrero).
  const lastDay = new Date(Date.UTC(year, base.month, 0)).getUTCDate();
  return { year, month: base.month, day: Math.min(base.day, lastDay) };
}

function addCalendarMonths(base: CalendarDate, months: number): CalendarDate {
  const totalMonths = base.year * 12 + (base.month - 1) + months;
  const year = Math.floor(totalMonths / 12);
  const month = (totalMonths % 12) + 1;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return { year, month, day: Math.min(base.day, lastDay) };
}

function diffCalendarDays(from: CalendarDate, to: CalendarDate): number {
  const fromMs = Date.UTC(from.year, from.month - 1, from.day);
  const toMs = Date.UTC(to.year, to.month - 1, to.day);
  return Math.round((toMs - fromMs) / 86_400_000);
}

export function computeFollowUpSchedule(
  input: FollowUpScheduleInput,
): FollowUpSchedule {
  const approval = parseCalendarDate(input.approvalDate);
  const reportBase = parseCalendarDate(
    input.reportBaseDate ?? input.approvalDate,
  );
  const expiry = addCalendarYears(approval, input.validityYears);
  const approvalExpiryDate = addCalendarDays(expiry, 0);
  const milestones: FollowUpMilestone[] = [];
  const startReportDate = addCalendarDays(
    reportBase,
    PLAZO_INFORME_INICIO_DIAS,
  );

  if (input.requiresStartReport) {
    milestones.push({
      tipoHito: TipoHitoSeguimiento.INFORME_INICIO,
      numeroSecuencia: 1,
      fechaVencimiento: startReportDate,
    });
  }

  const durationMonths = input.projectDurationMonths ?? null;

  if (durationMonths === null) {
    const period = input.resolutionPeriodDays ?? input.studyTypePeriodDays;
    if (period !== null && period > 0 && period < PERIODICIDAD_ANUAL_DIAS) {
      // Las fechas `YYYY-MM-DD` se comparan como texto: el orden lexicográfico es el cronológico.
      for (let k = 1; ; k++) {
        const due = addCalendarDays(reportBase, period * k);
        if (due >= approvalExpiryDate) break;
        milestones.push({
          tipoHito: TipoHitoSeguimiento.INFORME_AVANCE,
          numeroSecuencia: k,
          fechaVencimiento: due,
        });
      }
    }

    if (input.requiresFinalReport) {
      milestones.push({
        tipoHito: TipoHitoSeguimiento.INFORME_FINAL,
        numeroSecuencia: 1,
        fechaVencimiento: addCalendarDays(expiry, PLAZO_INFORME_FINAL_DIAS),
      });
    }

    return { approvalExpiryDate, milestones };
  }

  if (durationMonths <= 12) {
    const projectEnd = addCalendarMonths(approval, durationMonths);
    const projectEndDate = formatCalendarDate(projectEnd);

    if (input.resolutionPeriodDays !== null && input.resolutionPeriodDays > 0) {
      let seq = 1;
      for (let k = 1; ; k++) {
        const due = addCalendarDays(reportBase, input.resolutionPeriodDays * k);
        if (due >= projectEndDate) break;
        if (due > startReportDate) {
          milestones.push({
            tipoHito: TipoHitoSeguimiento.INFORME_AVANCE,
            numeroSecuencia: seq++,
            fechaVencimiento: due,
          });
        }
      }
    } else {
      const halfDays = Math.floor(diffCalendarDays(approval, projectEnd) / 2);
      const due = addCalendarDays(reportBase, halfDays);
      if (due > startReportDate) {
        milestones.push({
          tipoHito: TipoHitoSeguimiento.INFORME_AVANCE,
          numeroSecuencia: 1,
          fechaVencimiento: due,
        });
      }
    }

    if (input.requiresFinalReport) {
      milestones.push({
        tipoHito: TipoHitoSeguimiento.INFORME_FINAL,
        numeroSecuencia: 1,
        fechaVencimiento: addCalendarDays(projectEnd, PLAZO_INFORME_FINAL_DIAS),
      });
    }

    return { approvalExpiryDate, milestones };
  }

  // Duración > 12 meses: sin informe final hasta la renovación (SG14).
  if (
    input.resolutionPeriodDays !== null &&
    input.resolutionPeriodDays > 0 &&
    input.resolutionPeriodDays < PERIODICIDAD_ANUAL_DIAS
  ) {
    for (let k = 1; ; k++) {
      const due = addCalendarDays(reportBase, input.resolutionPeriodDays * k);
      if (due >= approvalExpiryDate) break;
      milestones.push({
        tipoHito: TipoHitoSeguimiento.INFORME_AVANCE,
        numeroSecuencia: k,
        fechaVencimiento: due,
      });
    }
  } else if (input.resolutionPeriodDays === null) {
    const due = formatCalendarDate(addCalendarMonths(reportBase, 6));
    if (due < approvalExpiryDate) {
      milestones.push({
        tipoHito: TipoHitoSeguimiento.INFORME_AVANCE,
        numeroSecuencia: 1,
        fechaVencimiento: due,
      });
    }
  }

  return { approvalExpiryDate, milestones };
}
