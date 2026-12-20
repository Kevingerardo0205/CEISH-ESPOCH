import {
  computeFollowUpSchedule,
  FollowUpScheduleInput,
} from './compute-follow-up-schedule';
import { TipoHitoSeguimiento } from './agenda-entregable.enums';

/** TSK-016-SG03 — spec-003 RF-15.1 v1.7.30: cálculo puro de la agenda de seguimiento. */

const { INFORME_INICIO, INFORME_AVANCE, INFORME_FINAL } = TipoHitoSeguimiento;

function input(over: Partial<FollowUpScheduleInput>): FollowUpScheduleInput {
  return {
    approvalDate: '2027-01-15',
    validityYears: 1,
    resolutionPeriodDays: 90,
    studyTypePeriodDays: 180,
    requiresStartReport: true,
    requiresFinalReport: true,
    ...over,
  };
}

function avances(over: Partial<FollowUpScheduleInput>): string[] {
  return computeFollowUpSchedule(input(over))
    .milestones.filter((m) => m.tipoHito === INFORME_AVANCE)
    .map((m) => m.fechaVencimiento);
}

describe('TSK-016-SG03 — computeFollowUpSchedule', () => {
  it('SG03-D-01 ejemplo de control completo (15/01/2027, 90 días)', () => {
    expect(computeFollowUpSchedule(input({}))).toEqual({
      approvalExpiryDate: '2028-01-15',
      milestones: [
        {
          tipoHito: INFORME_INICIO,
          numeroSecuencia: 1,
          fechaVencimiento: '2027-02-14',
        },
        {
          tipoHito: INFORME_AVANCE,
          numeroSecuencia: 1,
          fechaVencimiento: '2027-04-15',
        },
        {
          tipoHito: INFORME_AVANCE,
          numeroSecuencia: 2,
          fechaVencimiento: '2027-07-14',
        },
        {
          tipoHito: INFORME_AVANCE,
          numeroSecuencia: 3,
          fechaVencimiento: '2027-10-12',
        },
        {
          tipoHito: INFORME_AVANCE,
          numeroSecuencia: 4,
          fechaVencimiento: '2028-01-10',
        },
        {
          tipoHito: INFORME_FINAL,
          numeroSecuencia: 1,
          fechaVencimiento: '2028-03-15',
        },
      ],
    });
  });

  it('SG03-D-02 con 180 días: avances el 14/07/2027 y el 10/01/2028', () => {
    expect(avances({ resolutionPeriodDays: 180 })).toEqual([
      '2027-07-14',
      '2028-01-10',
    ]);
  });

  it('SG03-D-03 con 365 días: sin avances (el aniversario cae en el vencimiento)', () => {
    expect(avances({ resolutionPeriodDays: 365 })).toEqual([]);
  });

  it('SG03-D-04 periodicidad NULL en la resolución: usa la del tipo de estudio', () => {
    expect(
      avances({ resolutionPeriodDays: null, studyTypePeriodDays: 180 }),
    ).toEqual(['2027-07-14', '2028-01-10']);
  });

  it('SG03-D-05 la periodicidad de la resolución manda sobre la del tipo de estudio', () => {
    expect(
      avances({ resolutionPeriodDays: 180, studyTypePeriodDays: 90 }),
    ).toEqual(['2027-07-14', '2028-01-10']);
  });

  it('SG03-D-06 periodicidad 0 o sin periodicidad: sin avances (no hay bucle)', () => {
    expect(avances({ resolutionPeriodDays: 0 })).toEqual([]);
    expect(
      avances({ resolutionPeriodDays: null, studyTypePeriodDays: 0 }),
    ).toEqual([]);
    expect(
      avances({ resolutionPeriodDays: null, studyTypePeriodDays: null }),
    ).toEqual([]);
  });

  it('SG03-D-07 el día del vencimiento no cuenta (73 días: el quinto cae el 15/01/2028)', () => {
    expect(avances({ resolutionPeriodDays: 73 })).toEqual([
      '2027-03-29',
      '2027-06-10',
      '2027-08-22',
      '2027-11-03',
    ]);
  });

  it('SG03-D-08 sin informe de inicio cuando el tipo de estudio no lo requiere', () => {
    const tipos = computeFollowUpSchedule(
      input({ requiresStartReport: false }),
    ).milestones.map((m) => m.tipoHito);
    expect(tipos).not.toContain(INFORME_INICIO);
    expect(tipos).toContain(INFORME_FINAL);
  });

  it('SG03-D-09 sin informe final cuando el tipo de estudio no lo requiere', () => {
    const tipos = computeFollowUpSchedule(
      input({ requiresFinalReport: false }),
    ).milestones.map((m) => m.tipoHito);
    expect(tipos).not.toContain(INFORME_FINAL);
    expect(tipos).toContain(INFORME_INICIO);
  });

  it('SG03-D-10 fin de mes: 31/01/2027 + 30 días = 02/03/2027', () => {
    const r = computeFollowUpSchedule(input({ approvalDate: '2027-01-31' }));
    expect(r.milestones[0]).toEqual({
      tipoHito: INFORME_INICIO,
      numeroSecuencia: 1,
      fechaVencimiento: '2027-03-02',
    });
    expect(r.approvalExpiryDate).toBe('2028-01-31');
  });

  it('SG03-D-11 aprobación el 29/02/2028: vence el 28/02/2029', () => {
    const r = computeFollowUpSchedule(
      input({ approvalDate: '2028-02-29', resolutionPeriodDays: 180 }),
    );
    expect(r.approvalExpiryDate).toBe('2029-02-28');
    expect(r.milestones).toEqual([
      {
        tipoHito: INFORME_INICIO,
        numeroSecuencia: 1,
        fechaVencimiento: '2028-03-30',
      },
      {
        tipoHito: INFORME_AVANCE,
        numeroSecuencia: 1,
        fechaVencimiento: '2028-08-27',
      },
      {
        tipoHito: INFORME_AVANCE,
        numeroSecuencia: 2,
        fechaVencimiento: '2029-02-23',
      },
      {
        tipoHito: INFORME_FINAL,
        numeroSecuencia: 1,
        fechaVencimiento: '2029-04-29',
      },
    ]);
  });

  it('SG03-D-12 período con 29 de febrero (01/03/2027–01/03/2028, 366 días) y 365: sin avances', () => {
    const r = computeFollowUpSchedule(
      input({ approvalDate: '2027-03-01', resolutionPeriodDays: 365 }),
    );
    expect(r.approvalExpiryDate).toBe('2028-03-01');
    expect(r.milestones.filter((m) => m.tipoHito === INFORME_AVANCE)).toEqual(
      [],
    );
  });

  it('SG03-D-13 rechaza una fecha de aprobación que no es YYYY-MM-DD', () => {
    expect(() =>
      computeFollowUpSchedule(input({ approvalDate: '15/01/2027' })),
    ).toThrow('Fecha de aprobación inválida');
  });

  it('SG03b-D-01 con fecha base propia solo se mueven inicio y avances; vencimiento y final salen de la aprobación', () => {
    const r = computeFollowUpSchedule(
      input({
        approvalDate: '2027-01-15',
        reportBaseDate: '2027-04-01',
        resolutionPeriodDays: 180,
      }),
    );
    expect(r.approvalExpiryDate).toBe('2028-01-15');
    expect(
      r.milestones.map((m) => [
        m.tipoHito,
        m.numeroSecuencia,
        m.fechaVencimiento,
      ]),
    ).toEqual([
      [INFORME_INICIO, 1, '2027-05-01'],
      // 2027-04-01 + 360 días = 2028-03-26, posterior al vencimiento real: no cuenta.
      [INFORME_AVANCE, 1, '2027-09-28'],
      [INFORME_FINAL, 1, '2028-03-15'],
    ]);
  });

  describe('TSK-016-SG03c — duración del proyecto en meses', () => {
    it.each([
      [3, '2027-01-05', '2027-04-21'],
      [4, '2027-01-19', '2027-05-19'],
      [6, '2027-02-18', '2027-07-19'],
      [8, '2027-03-21', '2027-09-18'],
      [11, '2027-05-06', '2027-12-19'],
      [12, '2027-05-21', '2028-01-19'],
    ])(
      'SG03c-D5 M=%i meses (aprobación 2026-11-20): avance en %s y final en %s',
      (months, expectedAdvance, expectedFinal) => {
        const r = computeFollowUpSchedule(
          input({
            approvalDate: '2026-11-20',
            projectDurationMonths: months,
            resolutionPeriodDays: null,
          }),
        );
        expect(r.approvalExpiryDate).toBe('2027-11-20');
        expect(
          r.milestones.map((m) => [
            m.tipoHito,
            m.numeroSecuencia,
            m.fechaVencimiento,
          ]),
        ).toEqual([
          [INFORME_INICIO, 1, '2026-12-20'],
          [INFORME_AVANCE, 1, expectedAdvance],
          [INFORME_FINAL, 1, expectedFinal],
        ]);
      },
    );

    it.each([13, 14, 18, 24])(
      'SG03c-D5 M=%i meses (>12): inicio, avance al mes 6 (2027-05-20) y sin informe final',
      (months) => {
        const r = computeFollowUpSchedule(
          input({
            approvalDate: '2026-11-20',
            projectDurationMonths: months,
            resolutionPeriodDays: null,
          }),
        );
        expect(r.approvalExpiryDate).toBe('2027-11-20');
        expect(
          r.milestones.map((m) => [
            m.tipoHito,
            m.numeroSecuencia,
            m.fechaVencimiento,
          ]),
        ).toEqual([
          [INFORME_INICIO, 1, '2026-12-20'],
          [INFORME_AVANCE, 1, '2027-05-20'],
        ]);
      },
    );

    it('SG03c-D5 M=3 con frecuencia manual de 30 días: omite el día 30 (choca con inicio) y agenda 60d y 90d', () => {
      const r = computeFollowUpSchedule(
        input({
          approvalDate: '2026-11-20',
          projectDurationMonths: 3,
          resolutionPeriodDays: 30,
        }),
      );
      expect(
        r.milestones.map((m) => [
          m.tipoHito,
          m.numeroSecuencia,
          m.fechaVencimiento,
        ]),
      ).toEqual([
        [INFORME_INICIO, 1, '2026-12-20'],
        [INFORME_AVANCE, 1, '2027-01-19'],
        [INFORME_AVANCE, 2, '2027-02-18'],
        [INFORME_FINAL, 1, '2027-04-21'],
      ]);
    });

    it('SG03c-D5 M=NULL mantiene el comportamiento actual', () => {
      const r = computeFollowUpSchedule(
        input({
          approvalDate: '2026-11-20',
          projectDurationMonths: null,
          resolutionPeriodDays: 180,
        }),
      );
      expect(
        r.milestones.map((m) => [
          m.tipoHito,
          m.numeroSecuencia,
          m.fechaVencimiento,
        ]),
      ).toEqual([
        [INFORME_INICIO, 1, '2026-12-20'],
        [INFORME_AVANCE, 1, '2027-05-19'],
        [INFORME_AVANCE, 2, '2027-11-15'],
        [INFORME_FINAL, 1, '2028-01-19'],
      ]);
    });

    it('SG03c-D5 aprobación el 31 de agosto con M=6 ajusta fin_proyecto al 28 de febrero', () => {
      const r = computeFollowUpSchedule(
        input({
          approvalDate: '2026-08-31',
          projectDurationMonths: 6,
          resolutionPeriodDays: null,
        }),
      );
      expect(
        r.milestones.find((m) => m.tipoHito === INFORME_FINAL)
          ?.fechaVencimiento,
      ).toBe('2027-04-29');
    });

    it('SG03c-D5 aprobación el 29 de febrero con M=12 ajusta fin_proyecto al 28 de febrero', () => {
      const r = computeFollowUpSchedule(
        input({
          approvalDate: '2024-02-29',
          projectDurationMonths: 12,
          resolutionPeriodDays: null,
        }),
      );
      expect(r.approvalExpiryDate).toBe('2025-02-28');
      expect(
        r.milestones.find((m) => m.tipoHito === INFORME_FINAL)
          ?.fechaVencimiento,
      ).toBe('2025-04-29');
    });
  });
});
