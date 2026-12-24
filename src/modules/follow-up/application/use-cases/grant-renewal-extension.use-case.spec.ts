/* eslint-disable @typescript-eslint/require-await, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call */
import { ConflictException, NotFoundException } from '@nestjs/common';
import { AuditService } from '../../../audit/application/services/audit.service';
import {
  SP_PLAZO_PRORROGA_RENOVACION_DIAS,
  SystemParamsService,
} from '../../../sistema/application/services/system-params.service';
import {
  MENSAJE_PRORROGA_RENOVACION_FECHA_PASADA,
  MENSAJE_PRORROGA_RENOVACION_NO_APLAZADA,
  MENSAJE_PRORROGA_RENOVACION_PROTOCOLO_VENCIDO,
} from '../../domain/solicitud-renovacion.enums';
import {
  ACCION_RENEWAL_EXTENSION_GRANTED,
  GrantRenewalExtensionUseCase,
} from './grant-renewal-extension.use-case';

/**
 * TSK-016-SG14b — spec-003 RF-16.3/RF-16.4 (v1.7.57, decisión 139). La E2E de
 * test/follow-up-renewal.e2e-spec.ts cubre la prórroga contra la base real.
 */
describe('GrantRenewalExtensionUseCase (TSK-016-SG14b)', () => {
  let useCase: GrantRenewalExtensionUseCase;
  let dataSource: { transaction: jest.Mock };
  let systemParams: jest.Mocked<Pick<SystemParamsService, 'get'>>;
  let audit: jest.Mocked<Pick<AuditService, 'createLog'>>;

  const solicitud = (cambios: Record<string, unknown> = {}) => ({
    id: '31',
    protocolo_id: 7,
    estado: 'APLAZADA',
    protocolo_estado_id: 17,
    fecha_efectiva: '2027-01-20',
    hoy: '2027-01-10',
    ...cambios,
  });

  /** Manager falso: la solicitud bloqueada, el conteo de prórrogas y el INSERT. */
  function armar(fila: unknown, conteo = 0) {
    const query = jest.fn(async (sql: string) => {
      if (sql.includes('FOR UPDATE OF sr')) return fila ? [fila] : [];
      if (sql.includes('count(*)')) return [{ conteo }];
      if (sql.includes('INSERT INTO seguimiento.prorrogas_renovacion')) {
        return [{ id: 501 }];
      }
      return [];
    });
    dataSource.transaction.mockImplementation(async (cb) => cb({ query }));
    return query;
  }

  beforeEach(() => {
    dataSource = { transaction: jest.fn() };
    systemParams = { get: jest.fn().mockReturnValue(15) };
    audit = { createLog: jest.fn().mockResolvedValue(undefined) };
    useCase = new GrantRenewalExtensionUseCase(
      dataSource as never,
      systemParams as unknown as SystemParamsService,
      audit as unknown as AuditService,
    );
  });

  it('SG14b-P-01: primera prórroga con el parámetro propio: fecha_fin = vencimiento + 15 y auditoría', async () => {
    const query = armar(solicitud());

    const r = await useCase.execute(7, { motivo: '  Pleno lo pidió  ' }, 9);

    expect(systemParams.get).toHaveBeenCalledWith(
      SP_PLAZO_PRORROGA_RENOVACION_DIAS,
    );
    expect(r).toEqual({
      id: 501,
      solicitudRenovacionId: 31,
      protocoloId: 7,
      numeroProrroga: 1,
      diasOtorgados: 15,
      fechaVencimientoAnterior: '2027-01-20',
      fechaInicio: '2027-01-10',
      fechaFin: '2027-02-04',
      motivo: 'Pleno lo pidió',
      estadoSolicitud: 'APLAZADA',
    });
    const insert = query.mock.calls.find(([sql]) =>
      sql.includes('INSERT INTO seguimiento.prorrogas_renovacion'),
    ) as unknown as [string, unknown[]];
    expect(insert[1]).toEqual([
      '31',
      1,
      15,
      '2027-01-20',
      '2027-01-10',
      '2027-02-04',
      9,
      'Pleno lo pidió',
    ]);
    const [lockSql, lockParams] = query.mock.calls[0] as unknown as [
      string,
      unknown[],
    ];
    expect(lockSql).toContain('seguimiento.prorrogas_renovacion');
    expect(lockParams[1]).toEqual([
      'SOLICITADA',
      'EN_PLENO',
      'APROBADA',
      'APLAZADA',
    ]);
    expect(audit.createLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: ACCION_RENEWAL_EXTENSION_GRANTED,
        userId: 9,
        recordId: 31,
      }),
    );
  });

  it('SG14b-P-02: sin tope: la cuarta prórroga se encadena desde la fecha efectiva anterior con los días del cuerpo', async () => {
    armar(solicitud({ fecha_efectiva: '2027-03-01' }), 3);

    const r = await useCase.execute(7, { dias: 10 }, 9);

    expect(r.numeroProrroga).toBe(4);
    expect(r.fechaVencimientoAnterior).toBe('2027-03-01');
    expect(r.fechaFin).toBe('2027-03-11');
    expect(r.motivo).toBeNull();
    expect(systemParams.get).not.toHaveBeenCalled();
  });

  it('SG14b-P-03: sin solicitud viva → 404 sin auditoría', async () => {
    armar(null);

    await expect(useCase.execute(7, {}, 9)).rejects.toThrow(NotFoundException);
    expect(audit.createLog).not.toHaveBeenCalled();
  });

  it.each(['SOLICITADA', 'EN_PLENO', 'APROBADA'])(
    'SG14b-P-04: solicitud %s (no APLAZADA) → 409 sin INSERT',
    async (estado) => {
      const query = armar(solicitud({ estado }));

      await expect(useCase.execute(7, {}, 9)).rejects.toThrow(
        new ConflictException(MENSAJE_PRORROGA_RENOVACION_NO_APLAZADA),
      );
      expect(
        query.mock.calls.some(([sql]) => sql.includes('INSERT INTO')),
      ).toBe(false);
    },
  );

  it('SG14b-P-05: protocolo ya en VENCIDO_SIN_RENOVACION (22) → 409', async () => {
    armar(solicitud({ protocolo_estado_id: 22 }));

    await expect(useCase.execute(7, {}, 9)).rejects.toThrow(
      new ConflictException(MENSAJE_PRORROGA_RENOVACION_PROTOCOLO_VENCIDO),
    );
  });

  it('SG14b-P-06: la fecha efectiva ya pasó → 409; si es hoy, se otorga', async () => {
    armar(solicitud({ fecha_efectiva: '2027-01-09' }));
    await expect(useCase.execute(7, {}, 9)).rejects.toThrow(
      new ConflictException(MENSAJE_PRORROGA_RENOVACION_FECHA_PASADA),
    );

    armar(solicitud({ fecha_efectiva: '2027-01-10' }));
    const r = await useCase.execute(7, {}, 9);
    expect(r.fechaFin).toBe('2027-01-25');
  });
});
