/* eslint-disable @typescript-eslint/no-explicit-any */
import { NotFoundException, BadRequestException } from '@nestjs/common';
import { ResolutionsService, canReadResolution } from './resolutions.service';

/**
 * TSK-015-N17 (RF-17.6): regla de lectura de GET /resolutions/protocol/:id.
 * Pruebas unitarias con mocks; el comportamiento HTTP está en test/resolutions-permisos.e2e-spec.ts.
 */
describe('TSK-015-N17 — canReadResolution', () => {
  it('el investigador principal puede leer', () => {
    expect(canReadResolution(7, { id: 7, permissions: [] })).toBe(true);
  });

  it('quien tiene RESOLUCION_HISTORIAL puede leer aunque no sea el principal', () => {
    expect(
      canReadResolution(7, { id: 9, permissions: ['RESOLUCION_HISTORIAL'] }),
    ).toBe(true);
  });

  it('otro investigador sin permiso no puede leer', () => {
    expect(canReadResolution(7, { id: 9, permissions: [] })).toBe(false);
  });

  it('un evaluador sin RESOLUCION_HISTORIAL no puede leer', () => {
    expect(
      canReadResolution(7, { id: 9, permissions: ['EVALUACION_PLENO'] }),
    ).toBe(false);
  });

  it('sin permisos en el token no hay lectura por permiso', () => {
    expect(canReadResolution(7, { id: 9 })).toBe(false);
  });

  it('un protocolo sin investigador principal no concede lectura por identidad', () => {
    expect(canReadResolution(null, { id: 0, permissions: [] })).toBe(false);
    expect(canReadResolution(undefined, { id: 0, permissions: [] })).toBe(
      false,
    );
  });
});

describe('TSK-015-N17 — ResolutionsService.findByProtocolIdForReader', () => {
  const filas = [{ id: 1, protocolId: 7 }];
  let protocolRepository: { findById: jest.Mock };
  let resolutionRepo: { find: jest.Mock };
  let service: ResolutionsService;

  beforeEach(() => {
    protocolRepository = {
      findById: jest
        .fn()
        .mockResolvedValue({ id: 7, principalInvestigatorId: 7 }),
    };
    resolutionRepo = { find: jest.fn().mockResolvedValue(filas) };
    service = new ResolutionsService(
      resolutionRepo as any,
      protocolRepository as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
    );
  });

  it('devuelve el mismo array al investigador principal', async () => {
    const res = await service.findByProtocolIdForReader(7, {
      id: 7,
      permissions: [],
    });
    expect(res).toEqual(filas);
    expect(resolutionRepo.find).toHaveBeenCalledWith({
      where: { protocolId: 7 },
      relations: ['protocol', 'version'],
    });
  });

  it('404 «Protocolo no encontrado.» a otro investigador, sin consultar resoluciones', async () => {
    await expect(
      service.findByProtocolIdForReader(7, { id: 9, permissions: [] }),
    ).rejects.toThrow(new NotFoundException('Protocolo no encontrado.'));
    expect(resolutionRepo.find).not.toHaveBeenCalled();
  });

  it('404 igual para un protocolo inexistente', async () => {
    protocolRepository.findById.mockResolvedValue(null);
    await expect(
      service.findByProtocolIdForReader(999, {
        id: 7,
        permissions: ['RESOLUCION_HISTORIAL'],
      }),
    ).rejects.toThrow(new NotFoundException('Protocolo no encontrado.'));
  });

  it('400 en español si el id no es un entero positivo', async () => {
    await expect(
      service.findByProtocolIdForReader(NaN, { id: 7, permissions: [] }),
    ).rejects.toThrow(new BadRequestException('ID de protocolo inválido'));
    await expect(
      service.findByProtocolIdForReader(-1, { id: 7, permissions: [] }),
    ).rejects.toThrow(BadRequestException);
    expect(protocolRepository.findById).not.toHaveBeenCalled();
  });
});

describe('TSK-015-N28-6a — createResolution tipo 2: aviso de evaluadores omitidos', () => {
  const omitidos = [{ evaluatorId: 9, reason: 'USUARIO_INACTIVO' }];

  function montar(
    creada: unknown = {
      omitted: omitidos,
      versionNumber: 2,
      inheritedCount: 1,
    },
  ) {
    const queryRunner = {
      connect: jest.fn(),
      startTransaction: jest.fn(),
      commitTransaction: jest.fn().mockResolvedValue(undefined),
      rollbackTransaction: jest.fn(),
      release: jest.fn(),
      manager: {
        findOne: jest.fn().mockResolvedValue({ id: 7 }),
        create: jest.fn((_entity: unknown, data: object) => data),
        save: jest.fn((_entity: unknown, data: object) =>
          Promise.resolve(data),
        ),
      },
    };
    const versionSubsanacion = {
      crearSiguiente: jest.fn().mockResolvedValue(creada),
      notifyOmitted: jest.fn().mockResolvedValue(undefined),
      notifyFloor: jest.fn().mockResolvedValue(undefined),
    };
    const service = new ResolutionsService(
      {} as never,
      {
        findById: jest
          .fn()
          .mockResolvedValue({ id: 7, ceishCode: 'CEISH-ZZ-001' }),
      } as never,
      {
        findVersionByProtocolId: jest
          .fn()
          .mockResolvedValue({ id: 11, versionNumber: 1 }),
        findAssignmentsByVersionId: jest
          .fn()
          .mockResolvedValue([{ id: 1, statusId: 7 }]),
        findEvaluationByAssignmentId: jest
          .fn()
          .mockResolvedValue({ result: 2 }),
      } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { createQueryRunner: () => queryRunner } as never,
      versionSubsanacion as never,
      { aplicar: jest.fn() },
    );
    return { service, queryRunner, versionSubsanacion };
  }

  it('avisa después del commit, con el protocolo y los omitidos', async () => {
    const { service, queryRunner, versionSubsanacion } = montar();

    await service.createResolution({ protocolId: 7 }, 3);

    expect(versionSubsanacion.notifyOmitted).toHaveBeenCalledWith(
      { protocolId: 7, protocolCode: 'CEISH-ZZ-001' },
      omitidos,
    );
    expect(
      versionSubsanacion.notifyOmitted.mock.invocationCallOrder[0],
    ).toBeGreaterThan(
      queryRunner.commitTransaction.mock.invocationCallOrder[0],
    );
  });

  it('si el commit falla no avisa', async () => {
    const { service, queryRunner, versionSubsanacion } = montar();
    queryRunner.commitTransaction.mockRejectedValue(
      new Error('fallo del commit'),
    );

    await expect(
      service.createResolution({ protocolId: 7 }, 3),
    ).rejects.toThrow('fallo del commit');
    expect(queryRunner.rollbackTransaction).toHaveBeenCalled();
    expect(versionSubsanacion.notifyOmitted).not.toHaveBeenCalled();
    expect(versionSubsanacion.notifyFloor).not.toHaveBeenCalled();
  });

  describe('TSK-015-N28-6c-3b — aviso del piso', () => {
    it('avisa del piso después del commit, con la versión creada y la cuenta heredada', async () => {
      const { service, queryRunner, versionSubsanacion } = montar({
        omitted: [],
        versionNumber: 2,
        inheritedCount: 1,
      });

      await service.createResolution({ protocolId: 7 }, 3);

      expect(versionSubsanacion.notifyFloor).toHaveBeenCalledWith(
        { protocolId: 7, protocolCode: 'CEISH-ZZ-001' },
        2,
        1,
      );
      expect(
        versionSubsanacion.notifyFloor.mock.invocationCallOrder[0],
      ).toBeGreaterThan(
        queryRunner.commitTransaction.mock.invocationCallOrder[0],
      );
    });

    it('sin herencia (crearSiguiente nulo) no llama al piso', async () => {
      const { service, versionSubsanacion } = montar(null);

      await service.createResolution({ protocolId: 7 }, 3);

      expect(versionSubsanacion.notifyFloor).not.toHaveBeenCalled();
    });
  });
});
