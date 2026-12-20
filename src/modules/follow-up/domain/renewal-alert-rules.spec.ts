import { decidirAlertaRenovacion } from './renewal-alert-rules';

describe('decidirAlertaRenovacion', () => {
  const umbrales = [60, 30, 7];

  it('retorna null si duracionProyectoMeses es null o <= 12', () => {
    expect(
      decidirAlertaRenovacion({
        duracionProyectoMeses: null,
        diasRestantes: 60,
        umbrales,
        yaEnviados: [],
      }),
    ).toBeNull();

    expect(
      decidirAlertaRenovacion({
        duracionProyectoMeses: 12,
        diasRestantes: 30,
        umbrales,
        yaEnviados: [],
      }),
    ).toBeNull();
  });

  it('retorna null si diasRestantes < 0 o mayor que el umbral máximo', () => {
    expect(
      decidirAlertaRenovacion({
        duracionProyectoMeses: 14,
        diasRestantes: -1,
        umbrales,
        yaEnviados: [],
      }),
    ).toBeNull();

    expect(
      decidirAlertaRenovacion({
        duracionProyectoMeses: 14,
        diasRestantes: 61,
        umbrales,
        yaEnviados: [],
      }),
    ).toBeNull();
  });

  it('selecciona el umbral exacto cuando coincide', () => {
    expect(
      decidirAlertaRenovacion({
        duracionProyectoMeses: 14,
        diasRestantes: 60,
        umbrales,
        yaEnviados: [],
      }),
    ).toEqual({ umbralAviso: 60, umbralesARegistrar: [60] });
  });

  it('en corrida atrasada toma el umbral más cercano ya alcanzado y registra los mayores', () => {
    expect(
      decidirAlertaRenovacion({
        duracionProyectoMeses: 18,
        diasRestantes: 25,
        umbrales,
        yaEnviados: [],
      }),
    ).toEqual({ umbralAviso: 30, umbralesARegistrar: [30, 60] });
  });

  it('retorna null si el umbral más cercano ya fue enviado', () => {
    expect(
      decidirAlertaRenovacion({
        duracionProyectoMeses: 18,
        diasRestantes: 25,
        umbrales,
        yaEnviados: [30],
      }),
    ).toBeNull();
  });
});
