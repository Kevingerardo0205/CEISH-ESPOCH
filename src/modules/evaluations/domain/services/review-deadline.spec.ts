import { computeReviewDeadline } from './review-deadline';
import { BusinessDayCalculator } from '../../../../shared/services/deadline-calculator.service';

/**
 * TSK-015-N28-6b (RF-14.12; spec-002 RF-12.7 c.1): el plazo de la activación es el de la v1.
 * Guayaquil es UTC-5 todo el año: las 23:59:59.999 locales son las 04:59:59.999Z del día siguiente.
 */
describe('computeReviewDeadline (TSK-015-N28-6b)', () => {
  const PLAZO = 8;

  afterEach(() => {
    jest.useRealTimers();
  });

  /** El cálculo que la v1 hacía en AssignEvaluatorsUseCase antes de extraerlo. */
  const calculoV1 = (assignedAt: Date): Date =>
    BusinessDayCalculator.calculateDetailedDeadline({
      startDate: assignedAt,
      businessDaysToAdd: PLAZO,
      holidays: [],
    }).deadlineInstant;

  it.each([
    [
      'viernes a media mañana',
      '2026-12-04T10:00:00-05:00',
      '2026-12-17T04:59:59.999Z',
    ],
    [
      'jueves 23:59:59 de Guayaquil (en UTC ya es viernes)',
      '2026-12-03T23:59:59-05:00',
      '2026-12-16T04:59:59.999Z',
    ],
    [
      'viernes 00:00:01 de Guayaquil',
      '2026-12-04T00:00:01-05:00',
      '2026-12-17T04:59:59.999Z',
    ],
    [
      'viernes 23:59:59 de Guayaquil (en UTC ya es sábado)',
      '2026-12-04T23:59:59-05:00',
      '2026-12-17T04:59:59.999Z',
    ],
  ])('%s: misma salida que la v1', (_caso, ahora, esperado) => {
    jest.useFakeTimers({ now: new Date(ahora) });

    const resultado = computeReviewDeadline(new Date(), PLAZO);

    expect(resultado.toISOString()).toBe(esperado);
    expect(resultado.getTime()).toBe(calculoV1(new Date()).getTime());
  });
});
