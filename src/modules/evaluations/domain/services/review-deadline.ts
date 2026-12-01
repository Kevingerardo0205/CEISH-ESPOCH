import { BusinessDayCalculator } from '../../../../shared/services/deadline-calculator.service';

/**
 * TSK-015-N28-6b (spec-003 RF-14.12; spec-002 RF-12.7 c.1): fecha límite del plazo de evaluación.
 * Día de la asignación en America/Guayaquil + `businessDays` días laborables, sin feriados, a las
 * 23:59:59.999 de Ecuador. La usan la asignación de la v1 y la activación de los heredados.
 */
export function computeReviewDeadline(
  assignedAt: Date,
  businessDays: number,
): Date {
  return BusinessDayCalculator.calculateDetailedDeadline({
    startDate: assignedAt,
    businessDaysToAdd: businessDays,
    holidays: [],
  }).deadlineInstant;
}
