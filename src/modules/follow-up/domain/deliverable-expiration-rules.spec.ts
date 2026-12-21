import {
  debeVencerHito,
  decidirAvisosProrroga,
} from './deliverable-expiration-rules';

describe('deliverable-expiration-rules', () => {
  describe('debeVencerHito', () => {
    it('vence PENDIENTE cuando fecha_vencimiento < hoy', () => {
      expect(debeVencerHito('PENDIENTE', '2026-12-17', '2026-12-18')).toBe(
        true,
      );
    });

    it('vence OBSERVADO cuando fecha_vencimiento < hoy', () => {
      expect(debeVencerHito('OBSERVADO', '2026-12-17', '2026-12-18')).toBe(
        true,
      );
    });

    it('no vence si fecha_vencimiento === hoy', () => {
      expect(debeVencerHito('PENDIENTE', '2026-12-18', '2026-12-18')).toBe(
        false,
      );
      expect(debeVencerHito('OBSERVADO', '2026-12-18', '2026-12-18')).toBe(
        false,
      );
    });

    it('no vence hitos en VENCIDO, PRESENTADO ni APROBADO', () => {
      expect(debeVencerHito('VENCIDO', '2026-12-10', '2026-12-18')).toBe(false);
      expect(debeVencerHito('PRESENTADO', '2026-12-10', '2026-12-18')).toBe(
        false,
      );
      expect(debeVencerHito('APROBADO', '2026-12-10', '2026-12-18')).toBe(
        false,
      );
    });
  });

  describe('decidirAvisosProrroga', () => {
    it('para 15 días, usa floor(15/2)=7 para MITAD y <=1 para 24H', () => {
      expect(decidirAvisosProrroga(15, 8, [])).toEqual([]);
      expect(decidirAvisosProrroga(15, 7, [])).toEqual(['MITAD']);
      expect(decidirAvisosProrroga(15, 7, ['MITAD'])).toEqual([]);
      expect(decidirAvisosProrroga(15, 2, ['MITAD'])).toEqual([]);
      expect(decidirAvisosProrroga(15, 1, ['MITAD'])).toEqual(['24H']);
      expect(decidirAvisosProrroga(15, 1, [])).toEqual(['MITAD', '24H']);
      expect(decidirAvisosProrroga(15, 0, ['MITAD', '24H'])).toEqual([]);
    });

    it('no envía avisos si la prórroga ya pasó (diasRestantes < 0)', () => {
      expect(decidirAvisosProrroga(15, -1, [])).toEqual([]);
    });
  });
});
