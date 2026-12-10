import { AgendaEntregableOrmEntity } from './agenda-entregable.orm-entity';
import {
  TipoHitoSeguimiento,
  EstadoHitoSeguimiento,
  PronunciamientoInformeSeguimiento,
} from '../../../domain/agenda-entregable.enums';

describe('AgendaEntregableOrmEntity (TSK-016-SG02)', () => {
  it('instancia un hito de inicio con valores obligatorios', () => {
    const entity = new AgendaEntregableOrmEntity();
    entity.id = 1;
    entity.protocoloId = 42;
    entity.tipoHito = TipoHitoSeguimiento.INFORME_INICIO;
    entity.numeroSecuencia = 1;
    entity.fechaVencimiento = new Date('2027-01-30');
    entity.estado = EstadoHitoSeguimiento.PENDIENTE;

    expect(entity.id).toBe(1);
    expect(entity.protocoloId).toBe(42);
    expect(entity.tipoHito).toBe('INFORME_INICIO');
    expect(entity.numeroSecuencia).toBe(1);
    expect(entity.fechaVencimiento).toEqual(new Date('2027-01-30'));
    expect(entity.estado).toBe('PENDIENTE');
  });

  it('instancia un hito de avance con numero_secuencia mayor a 1', () => {
    const entity = new AgendaEntregableOrmEntity();
    entity.protocoloId = 42;
    entity.tipoHito = TipoHitoSeguimiento.INFORME_AVANCE;
    entity.numeroSecuencia = 2;
    entity.fechaVencimiento = new Date('2027-07-30');
    entity.estado = EstadoHitoSeguimiento.PRESENTADO;

    expect(entity.tipoHito).toBe('INFORME_AVANCE');
    expect(entity.numeroSecuencia).toBe(2);
    expect(entity.estado).toBe('PRESENTADO');
  });

  it('instancia un hito final con estado VENCIDO', () => {
    const entity = new AgendaEntregableOrmEntity();
    entity.protocoloId = 42;
    entity.tipoHito = TipoHitoSeguimiento.INFORME_FINAL;
    entity.numeroSecuencia = 1;
    entity.fechaVencimiento = new Date('2028-01-30');
    entity.estado = EstadoHitoSeguimiento.VENCIDO;

    expect(entity.tipoHito).toBe('INFORME_FINAL');
    expect(entity.estado).toBe('VENCIDO');
  });

  it('TipoHitoSeguimiento solo contiene los tres valores canónicos', () => {
    const valores = Object.values(TipoHitoSeguimiento);
    expect(valores).toHaveLength(3);
    expect(valores).toContain('INFORME_INICIO');
    expect(valores).toContain('INFORME_AVANCE');
    expect(valores).toContain('INFORME_FINAL');
  });

  it('EstadoHitoSeguimiento contiene exactamente los seis estados canónicos (sin NO_VALIDO)', () => {
    const valores = Object.values(EstadoHitoSeguimiento);
    expect(valores).toHaveLength(6);
    expect(valores).toContain('PENDIENTE');
    expect(valores).toContain('PRESENTADO');
    expect(valores).toContain('APROBADO');
    expect(valores).toContain('OBSERVADO');
    expect(valores).toContain('CIERRE_DEFINITIVO');
    expect(valores).toContain('VENCIDO');
    expect(valores).not.toContain('NO_VALIDO');
  });

  it('PronunciamientoInformeSeguimiento (SG06) contiene APROBADO, OBSERVADO y CIERRE_DEFINITIVO, sin CONVALIDADO', () => {
    const valores = Object.values(PronunciamientoInformeSeguimiento);
    expect(valores).toEqual(['APROBADO', 'OBSERVADO', 'CIERRE_DEFINITIVO']);
    expect(valores).not.toContain('CONVALIDADO');
    for (const v of valores) {
      expect(Object.values(EstadoHitoSeguimiento)).toContain(v);
    }
  });
});
