import { estaDentroDeVentanaRenovacion } from './solicitud-renovacion.enums';

describe('estaDentroDeVentanaRenovacion', () => {
  const fechaVencimiento = '2027-03-01';

  it('día −61 (fuera, antes de la ventana) → false', () => {
    // 2027-03-01 menos 61 días = 2026-12-30
    expect(estaDentroDeVentanaRenovacion('2026-12-30', fechaVencimiento)).toBe(
      false,
    );
  });

  it('día −60 (inicio inclusive de la ventana) → true', () => {
    // 2027-03-01 menos 60 días = 2026-12-31
    expect(estaDentroDeVentanaRenovacion('2026-12-31', fechaVencimiento)).toBe(
      true,
    );
  });

  it('día −1 (dentro de la ventana) → true', () => {
    // 2027-03-01 menos 1 día = 2027-02-28
    expect(estaDentroDeVentanaRenovacion('2027-02-28', fechaVencimiento)).toBe(
      true,
    );
  });

  it('día 0 (fecha de vencimiento inclusive) → true', () => {
    expect(estaDentroDeVentanaRenovacion('2027-03-01', fechaVencimiento)).toBe(
      true,
    );
  });

  it('día +1 (fuera, después del vencimiento) → false', () => {
    // 2027-03-01 más 1 día = 2027-03-02
    expect(estaDentroDeVentanaRenovacion('2027-03-02', fechaVencimiento)).toBe(
      false,
    );
  });
});
