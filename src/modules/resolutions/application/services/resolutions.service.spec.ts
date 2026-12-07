/* eslint-disable @typescript-eslint/no-explicit-any */
import { NotFoundException, BadRequestException, Logger } from '@nestjs/common';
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

describe('TSK-015-DT09 — createResolution: informe del evaluador de otro protocolo (RF-17.6 v1.7.21)', () => {
  const PDF_RESOLUCION = Buffer.from('%PDF-resolucion');
  const fetchOriginal = global.fetch;
  let fetchMock: jest.Mock;

  beforeEach(() => {
    fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      arrayBuffer: () => Promise.resolve(new TextEncoder().encode('informe')),
    });
    global.fetch = fetchMock;
  });

  afterEach(() => {
    global.fetch = fetchOriginal;
    jest.restoreAllMocks();
  });

  /** Protocolo 7 con una asignación completada por evaluación (dictamen 1, informe en cada una). */
  function montar(evaluaciones: Array<Record<string, unknown>>) {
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
    const emailService = {
      sendResolutionEmail: jest.fn().mockResolvedValue(undefined),
    };
    const storageService = {
      getDownloadUrl: jest.fn((clave: string) =>
        Promise.resolve(`https://storage.test/${clave}`),
      ),
    };
    const findEvaluationByAssignmentId = jest.fn((id: number) =>
      Promise.resolve(evaluaciones[id - 1]),
    );
    const service = new ResolutionsService(
      {} as never,
      {
        findById: jest.fn().mockResolvedValue({
          id: 7,
          ceishCode: 'CEISH-ZZ-001',
          title: 'ZZ_TEST_protocolo',
          principalInvestigator: {
            institutionalEmail: 'inv@zz-test.local',
            fullName: 'ZZ_TEST_investigador',
          },
        }),
      } as never,
      {
        findVersionByProtocolId: jest
          .fn()
          .mockResolvedValue({ id: 11, versionNumber: 1 }),
        findAssignmentsByVersionId: jest
          .fn()
          .mockResolvedValue(
            evaluaciones.map((_e, i) => ({ id: i + 1, statusId: 7 })),
          ),
        findEvaluationByAssignmentId,
      } as never,
      emailService as never,
      storageService as never,
      {} as never,
      {} as never,
      {} as never,
      { createQueryRunner: () => queryRunner } as never,
      {
        crearSiguiente: jest.fn(),
        notifyOmitted: jest.fn().mockResolvedValue(undefined),
        notifyFloor: jest.fn().mockResolvedValue(undefined),
      } as never,
      { aplicar: jest.fn() },
    );
    return { service, emailService, storageService };
  }

  const adjuntos = (emailService: {
    sendResolutionEmail: jest.Mock;
  }): unknown[] =>
    (emailService.sendResolutionEmail.mock.calls[0] as unknown[])[6] as [];

  it('ruta que nombra otro protocolo → no se descarga ni se adjunta, se avisa en el log y el correo sale igual', async () => {
    const warn = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
    const { service, emailService, storageService } = montar([
      { id: 31, result: 1, reportPath: 'protocols/8/docEvaluacion/x.pdf' },
      { id: 32, result: 1, reportPath: '/uploads/protocols/9/informe.pdf' },
    ]);

    await service.createResolution({ protocolId: 7 }, 3, PDF_RESOLUCION);

    expect(storageService.getDownloadUrl).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(emailService.sendResolutionEmail).toHaveBeenCalledTimes(1);
    expect(adjuntos(emailService)).toEqual([]);
    expect(warn).toHaveBeenCalledTimes(2);
    expect(warn.mock.calls[0][0]).toContain('protocolo 8');
  });

  it('solo se omite el informe ajeno; el del mismo protocolo se adjunta', async () => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const { service, emailService, storageService } = montar([
      { id: 31, result: 1, reportPath: 'protocols/8/docEvaluacion/x.pdf' },
      { id: 32, result: 1, reportPath: 'protocols/7/docEvaluacion/y.pdf' },
    ]);

    await service.createResolution({ protocolId: 7 }, 3, PDF_RESOLUCION);

    expect(storageService.getDownloadUrl).toHaveBeenCalledTimes(1);
    expect(storageService.getDownloadUrl).toHaveBeenCalledWith(
      'protocols/7/docEvaluacion/y.pdf',
    );
    expect(adjuntos(emailService)).toHaveLength(1);
  });

  it.each([
    ['legacy sin /', 'informe-legacy.pdf'],
    ['http', 'https://otro.servidor/protocols/8/x.pdf'],
    ['/uploads del mismo protocolo', '/uploads/protocols/7/informe.pdf'],
  ])('ruta %s → se procesa como antes y se adjunta', async (_caso, ruta) => {
    const { service, emailService, storageService } = montar([
      { id: 31, result: 1, reportPath: ruta },
    ]);

    await service.createResolution({ protocolId: 7 }, 3, PDF_RESOLUCION);

    expect(storageService.getDownloadUrl).toHaveBeenCalledWith(ruta);
    expect(adjuntos(emailService)).toHaveLength(1);
  });

  it('sin reportPath usa el Anexo 9 generado (rutaPdf) como antes', async () => {
    const { service, emailService, storageService } = montar([
      { id: 31, result: 1, rutaPdf: 'evaluations/anexo9/31-1.pdf' },
    ]);

    await service.createResolution({ protocolId: 7 }, 3, PDF_RESOLUCION);

    expect(storageService.getDownloadUrl).toHaveBeenCalledWith(
      'evaluations/anexo9/31-1.pdf',
    );
    expect(adjuntos(emailService)).toHaveLength(1);
  });
});
