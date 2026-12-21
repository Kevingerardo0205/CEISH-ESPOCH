/* eslint-disable @typescript-eslint/require-await, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call */
import { ConflictException, NotFoundException } from '@nestjs/common';
import { AuditService } from '../../../audit/application/services/audit.service';
import { SystemParamsService } from '../../../sistema/application/services/system-params.service';
import {
  ACCION_PRORROGA_OTORGADA,
  GrantDeliverableExtensionUseCase,
} from './grant-deliverable-extension.use-case';

describe('GrantDeliverableExtensionUseCase', () => {
  let useCase: GrantDeliverableExtensionUseCase;
  let dataSource: { transaction: jest.Mock };
  let systemParams: jest.Mocked<Pick<SystemParamsService, 'get'>>;
  let audit: jest.Mocked<Pick<AuditService, 'createLog'>>;

  beforeEach(() => {
    dataSource = {
      transaction: jest.fn(),
    };
    systemParams = {
      get: jest.fn().mockReturnValue(15),
    };
    audit = {
      createLog: jest.fn().mockResolvedValue(undefined),
    };

    useCase = new GrantDeliverableExtensionUseCase(
      dataSource as never,
      systemParams as unknown as SystemParamsService,
      audit as unknown as AuditService,
    );
  });

  it('lanza 404 si el hito no existe', async () => {
    dataSource.transaction.mockImplementation(async (cb) =>
      cb({ query: jest.fn().mockResolvedValueOnce([]) }),
    );

    await expect(
      useCase.execute(1, 99, {}, 5, new Date('2026-12-18T13:00:00.000Z')),
    ).rejects.toThrow(NotFoundException);
  });

  it('lanza 409 si el hito no está VENCIDO', async () => {
    dataSource.transaction.mockImplementation(async (cb) =>
      cb({
        query: jest.fn().mockResolvedValueOnce([
          {
            id: 10,
            protocolo_id: 1,
            estado: 'PENDIENTE',
            fecha_vencimiento: '2026-12-20',
          },
        ]),
      }),
    );

    await expect(
      useCase.execute(1, 10, {}, 5, new Date('2026-12-18T13:00:00.000Z')),
    ).rejects.toThrow(new ConflictException('El hito no está vencido.'));
  });

  it('otorga la primera prórroga con días por defecto del parámetro del sistema y motivo opcional', async () => {
    const managerQuery = jest
      .fn()
      .mockResolvedValueOnce([
        {
          id: 10,
          protocolo_id: 1,
          estado: 'VENCIDO',
          fecha_vencimiento: '2026-12-17',
        },
      ])
      .mockResolvedValueOnce([{ conteo: 0 }])
      .mockResolvedValueOnce([{ id: 77 }])
      .mockResolvedValueOnce([]);

    dataSource.transaction.mockImplementation(async (cb) =>
      cb({ query: managerQuery }),
    );

    const res = await useCase.execute(
      1,
      10,
      {},
      5,
      new Date('2026-12-18T13:00:00.000Z'),
    );

    expect(res).toEqual({
      id: 77,
      agendaEntregableId: 10,
      protocoloId: 1,
      numeroProrroga: 1,
      diasOtorgados: 15,
      fechaVencimientoAnterior: '2026-12-17',
      fechaInicio: '2026-12-18',
      fechaFin: '2027-01-02',
      motivo: null,
      estadoHito: 'PENDIENTE',
    });
    expect(audit.createLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: ACCION_PRORROGA_OTORGADA,
        recordId: 10,
      }),
    );
  });

  it('otorga segunda y tercera prórroga y rechaza la cuarta con 409', async () => {
    for (const conteoActual of [1, 2]) {
      const managerQuery = jest
        .fn()
        .mockResolvedValueOnce([
          {
            id: 10,
            protocolo_id: 1,
            estado: 'VENCIDO',
            fecha_vencimiento: '2027-01-02',
          },
        ])
        .mockResolvedValueOnce([{ conteo: conteoActual }])
        .mockResolvedValueOnce([{ id: 77 + conteoActual }])
        .mockResolvedValueOnce([]);

      dataSource.transaction.mockImplementation(async (cb) =>
        cb({ query: managerQuery }),
      );

      const res = await useCase.execute(
        1,
        10,
        { dias: 10, motivo: 'Justificación válida' },
        5,
        new Date('2027-01-03T13:00:00.000Z'),
      );
      expect(res.numeroProrroga).toBe(conteoActual + 1);
      expect(res.diasOtorgados).toBe(10);
    }

    const managerQuery4 = jest
      .fn()
      .mockResolvedValueOnce([
        {
          id: 10,
          protocolo_id: 1,
          estado: 'VENCIDO',
          fecha_vencimiento: '2027-01-13',
        },
      ])
      .mockResolvedValueOnce([{ conteo: 3 }]);

    dataSource.transaction.mockImplementation(async (cb) =>
      cb({ query: managerQuery4 }),
    );

    await expect(
      useCase.execute(1, 10, {}, 5, new Date('2027-01-14T13:00:00.000Z')),
    ).rejects.toThrow(
      new ConflictException(
        'Se alcanzó el máximo de 3 prórrogas para este hito; debe llevarse a revocatoria por el pleno.',
      ),
    );
  });
});
