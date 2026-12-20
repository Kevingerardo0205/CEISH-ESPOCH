import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { UpdateSystemParamUseCase } from './update-system-param.use-case';
import { SystemParamOrmEntity } from '../../infrastructure/database/system-param.entity.orm';
import {
  SystemParamsService,
  SYSTEM_PARAM_FALLBACKS,
  SystemParamKey,
  SP_PLAZO_SUBSANACION_DOCUMENTAL,
  SP_PLAZO_REVISION_OFICIO,
  SP_AVISO_HITO_SEGUIMIENTO_OFFSET_1,
  SP_AVISO_HITO_SEGUIMIENTO_OFFSET_2,
  SP_ALERTA_RENOVACION_OFFSET_1,
  SP_ALERTA_RENOVACION_OFFSET_2,
  SP_ALERTA_RENOVACION_OFFSET_3,
} from '../services/system-params.service';
import { AuditService } from '../../../audit/application/services/audit.service';
import { PARAMETROS_METADATA } from '../../domain/parametros-metadata';
import { NotFoundException, BadRequestException } from '@nestjs/common';

describe('UpdateSystemParamUseCase (TSK-SIS01)', () => {
  let useCase: UpdateSystemParamUseCase;
  let mockRefresh: jest.Mock;
  let mockCreateLog: jest.Mock;
  let mockGetParam: jest.Mock;
  let mockManager: {
    createQueryBuilder: jest.Mock;
    query: jest.Mock;
    findOneBy: jest.Mock;
  };

  const NOW = new Date('2026-12-18T12:00:00Z');

  function makeRow(
    clave: string,
    valor: string,
    actualizadoPor: number | null = null,
  ): Partial<SystemParamOrmEntity> {
    return {
      id: 1,
      clave,
      valor,
      tipoDato: 'INTEGER',
      descripcion: 'test',
      actualizadoPor,
      fechaActualizacion: NOW,
    };
  }

  beforeEach(async () => {
    mockRefresh = jest.fn().mockResolvedValue(undefined);
    mockCreateLog = jest.fn().mockResolvedValue(undefined);
    mockGetParam = jest.fn((k: SystemParamKey) => SYSTEM_PARAM_FALLBACKS[k]);

    const lockBuilder = {
      setLock: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      getOne: jest
        .fn()
        .mockResolvedValue(makeRow(SP_PLAZO_SUBSANACION_DOCUMENTAL, '30')),
    };

    mockManager = {
      createQueryBuilder: jest.fn().mockReturnValue(lockBuilder),
      query: jest.fn().mockResolvedValue(undefined),
      findOneBy: jest.fn().mockResolvedValue({
        ...makeRow(SP_PLAZO_SUBSANACION_DOCUMENTAL, '25'),
        fechaActualizacion: NOW,
      }),
    };

    const mockDataSource = {
      transaction: jest
        .fn()
        .mockImplementation(
          (fn: (manager: typeof mockManager) => Promise<unknown>) => {
            return fn(mockManager);
          },
        ),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UpdateSystemParamUseCase,
        {
          provide: getRepositoryToken(SystemParamOrmEntity),
          useValue: {},
        },
        { provide: DataSource, useValue: mockDataSource },
        {
          provide: SystemParamsService,
          useValue: { refresh: mockRefresh, get: mockGetParam },
        },
        { provide: AuditService, useValue: { createLog: mockCreateLog } },
      ],
    }).compile();

    useCase = module.get(UpdateSystemParamUseCase);
  });

  it('clave desconocida → 404', async () => {
    await expect(useCase.execute('clave_inventada', 10, 1)).rejects.toThrow(
      NotFoundException,
    );
  });

  describe.each(Object.keys(PARAMETROS_METADATA) as SystemParamKey[])(
    'validación de rango para %s',
    (key) => {
      const meta = PARAMETROS_METADATA[key];

      beforeEach(() => {
        const lockBuilder = {
          setLock: jest.fn().mockReturnThis(),
          where: jest.fn().mockReturnThis(),
          getOne: jest
            .fn()
            .mockResolvedValue(makeRow(key, String(meta.minimo))),
        };
        mockManager.createQueryBuilder.mockReturnValue(lockBuilder);
        mockManager.findOneBy.mockResolvedValue({
          ...makeRow(key, String(meta.maximo)),
          fechaActualizacion: NOW,
        });
      });

      it(`valor ${meta.minimo - 1} (bajo del mínimo) → 400`, async () => {
        await expect(useCase.execute(key, meta.minimo - 1, 1)).rejects.toThrow(
          BadRequestException,
        );
      });

      it(`valor ${meta.maximo + 1} (sobre el máximo) → 400`, async () => {
        await expect(useCase.execute(key, meta.maximo + 1, 1)).rejects.toThrow(
          BadRequestException,
        );
      });

      it(`valor ${meta.minimo} (mínimo exacto) → no lanza`, async () => {
        if (key === SP_AVISO_HITO_SEGUIMIENTO_OFFSET_1) {
          mockGetParam.mockImplementation((k: SystemParamKey) =>
            k === SP_AVISO_HITO_SEGUIMIENTO_OFFSET_2
              ? 0
              : SYSTEM_PARAM_FALLBACKS[k],
          );
        }
        if (key === SP_AVISO_HITO_SEGUIMIENTO_OFFSET_2) {
          mockGetParam.mockImplementation((k: SystemParamKey) =>
            k === SP_AVISO_HITO_SEGUIMIENTO_OFFSET_1
              ? meta.minimo + 1
              : SYSTEM_PARAM_FALLBACKS[k],
          );
        }
        if (key === SP_ALERTA_RENOVACION_OFFSET_1) {
          mockGetParam.mockImplementation((k: SystemParamKey) =>
            k === SP_ALERTA_RENOVACION_OFFSET_2
              ? meta.minimo - 1
              : SYSTEM_PARAM_FALLBACKS[k],
          );
        }
        if (key === SP_ALERTA_RENOVACION_OFFSET_2) {
          mockGetParam.mockImplementation((k: SystemParamKey) => {
            if (k === SP_ALERTA_RENOVACION_OFFSET_1) return meta.minimo + 1;
            if (k === SP_ALERTA_RENOVACION_OFFSET_3) return meta.minimo - 1;
            return SYSTEM_PARAM_FALLBACKS[k];
          });
        }
        await expect(
          useCase.execute(key, meta.minimo, 1),
        ).resolves.toBeDefined();
      });

      it(`valor ${meta.maximo} (máximo exacto) → no lanza`, async () => {
        if (key === SP_AVISO_HITO_SEGUIMIENTO_OFFSET_2) {
          mockGetParam.mockImplementation((k: SystemParamKey) =>
            k === SP_AVISO_HITO_SEGUIMIENTO_OFFSET_1
              ? meta.maximo + 1
              : SYSTEM_PARAM_FALLBACKS[k],
          );
        }
        if (key === SP_AVISO_HITO_SEGUIMIENTO_OFFSET_1) {
          mockGetParam.mockImplementation((k: SystemParamKey) =>
            k === SP_AVISO_HITO_SEGUIMIENTO_OFFSET_2
              ? meta.maximo - 1
              : SYSTEM_PARAM_FALLBACKS[k],
          );
        }
        if (key === SP_ALERTA_RENOVACION_OFFSET_2) {
          mockGetParam.mockImplementation((k: SystemParamKey) => {
            if (k === SP_ALERTA_RENOVACION_OFFSET_1) return meta.maximo + 1;
            if (k === SP_ALERTA_RENOVACION_OFFSET_3) return meta.maximo - 1;
            return SYSTEM_PARAM_FALLBACKS[k];
          });
        }
        if (key === SP_ALERTA_RENOVACION_OFFSET_3) {
          mockGetParam.mockImplementation((k: SystemParamKey) =>
            k === SP_ALERTA_RENOVACION_OFFSET_2
              ? meta.maximo + 1
              : SYSTEM_PARAM_FALLBACKS[k],
          );
        }
        const lockBuilder = {
          setLock: jest.fn().mockReturnThis(),
          where: jest.fn().mockReturnThis(),
          getOne: jest
            .fn()
            .mockResolvedValue(makeRow(key, String(meta.minimo))),
        };
        mockManager.createQueryBuilder.mockReturnValue(lockBuilder);
        await expect(
          useCase.execute(key, meta.maximo, 1),
        ).resolves.toBeDefined();
      });

      it('valor 0 → 400', async () => {
        await expect(useCase.execute(key, 0, 1)).rejects.toThrow(
          BadRequestException,
        );
      });

      it('valor negativo → 400', async () => {
        await expect(useCase.execute(key, -5, 1)).rejects.toThrow(
          BadRequestException,
        );
      });
    },
  );

  describe('regla offset_1 > offset_2', () => {
    it('offset_1 = offset_2 actual → 400', async () => {
      mockGetParam.mockImplementation((k: SystemParamKey) => {
        if (k === SP_AVISO_HITO_SEGUIMIENTO_OFFSET_2) return 5;
        return SYSTEM_PARAM_FALLBACKS[k];
      });
      await expect(
        useCase.execute(SP_AVISO_HITO_SEGUIMIENTO_OFFSET_1, 5, 1),
      ).rejects.toThrow(BadRequestException);
    });

    it('offset_1 < offset_2 actual → 400', async () => {
      mockGetParam.mockImplementation((k: SystemParamKey) => {
        if (k === SP_AVISO_HITO_SEGUIMIENTO_OFFSET_2) return 10;
        return SYSTEM_PARAM_FALLBACKS[k];
      });
      await expect(
        useCase.execute(SP_AVISO_HITO_SEGUIMIENTO_OFFSET_1, 5, 1),
      ).rejects.toThrow(BadRequestException);
    });

    it('offset_2 = offset_1 actual → 400', async () => {
      mockGetParam.mockImplementation((k: SystemParamKey) => {
        if (k === SP_AVISO_HITO_SEGUIMIENTO_OFFSET_1) return 10;
        return SYSTEM_PARAM_FALLBACKS[k];
      });
      await expect(
        useCase.execute(SP_AVISO_HITO_SEGUIMIENTO_OFFSET_2, 10, 1),
      ).rejects.toThrow(BadRequestException);
    });

    it('offset_2 > offset_1 actual → 400', async () => {
      mockGetParam.mockImplementation((k: SystemParamKey) => {
        if (k === SP_AVISO_HITO_SEGUIMIENTO_OFFSET_1) return 5;
        return SYSTEM_PARAM_FALLBACKS[k];
      });
      await expect(
        useCase.execute(SP_AVISO_HITO_SEGUIMIENTO_OFFSET_2, 10, 1),
      ).rejects.toThrow(BadRequestException);
    });

    it('offset_1 > offset_2 actual → OK', async () => {
      mockGetParam.mockImplementation((k: SystemParamKey) => {
        if (k === SP_AVISO_HITO_SEGUIMIENTO_OFFSET_2) return 1;
        return SYSTEM_PARAM_FALLBACKS[k];
      });
      const lockBuilder = {
        setLock: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        getOne: jest
          .fn()
          .mockResolvedValue(makeRow(SP_AVISO_HITO_SEGUIMIENTO_OFFSET_1, '15')),
      };
      mockManager.createQueryBuilder.mockReturnValue(lockBuilder);
      mockManager.findOneBy.mockResolvedValue({
        ...makeRow(SP_AVISO_HITO_SEGUIMIENTO_OFFSET_1, '10'),
        fechaActualizacion: NOW,
      });
      await expect(
        useCase.execute(SP_AVISO_HITO_SEGUIMIENTO_OFFSET_1, 10, 1),
      ).resolves.toBeDefined();
    });
  });

  it('valor igual al actual → no escribe ni audita', async () => {
    const lockBuilder = {
      setLock: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      getOne: jest
        .fn()
        .mockResolvedValue(makeRow(SP_PLAZO_SUBSANACION_DOCUMENTAL, '30')),
    };
    mockManager.createQueryBuilder.mockReturnValue(lockBuilder);

    const { changed, result } = await useCase.execute(
      SP_PLAZO_SUBSANACION_DOCUMENTAL,
      30,
      1,
    );
    expect(changed).toBe(false);
    expect(result.valorAnterior).toBe(30);
    expect(result.valor).toBe(30);
    expect(mockManager.query).not.toHaveBeenCalled();
    expect(mockCreateLog).not.toHaveBeenCalled();
    expect(mockRefresh).not.toHaveBeenCalled();
  });

  it('valor distinto → escribe, audita y refresca', async () => {
    const lockBuilder = {
      setLock: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      getOne: jest
        .fn()
        .mockResolvedValue(makeRow(SP_PLAZO_SUBSANACION_DOCUMENTAL, '30')),
    };
    mockManager.createQueryBuilder.mockReturnValue(lockBuilder);
    mockManager.findOneBy.mockResolvedValue({
      ...makeRow(SP_PLAZO_SUBSANACION_DOCUMENTAL, '25'),
      fechaActualizacion: NOW,
    });

    const { changed, result } = await useCase.execute(
      SP_PLAZO_SUBSANACION_DOCUMENTAL,
      25,
      42,
      '127.0.0.1',
    );
    expect(changed).toBe(true);
    expect(result.valorAnterior).toBe(30);
    expect(result.valor).toBe(25);
    expect(result.actualizadoPor).toBe(42);
    expect(mockManager.query).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE'),
      ['25', 42, SP_PLAZO_SUBSANACION_DOCUMENTAL],
    );
    expect(mockRefresh).toHaveBeenCalledTimes(1);
    expect(mockCreateLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'SYSTEM_PARAM_UPDATED',
        oldData: { clave: SP_PLAZO_SUBSANACION_DOCUMENTAL, valorAnterior: 30 },
        newData: {
          clave: SP_PLAZO_SUBSANACION_DOCUMENTAL,
          valorNuevo: 25,
          usuario: 42,
        },
      }),
    );
  });

  it('respuesta incluye valorAnterior distinto de valor', async () => {
    const lockBuilder = {
      setLock: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      getOne: jest
        .fn()
        .mockResolvedValue(makeRow(SP_PLAZO_REVISION_OFICIO, '8')),
    };
    mockManager.createQueryBuilder.mockReturnValue(lockBuilder);
    mockManager.findOneBy.mockResolvedValue({
      ...makeRow(SP_PLAZO_REVISION_OFICIO, '10'),
      fechaActualizacion: NOW,
    });

    const { result } = await useCase.execute(SP_PLAZO_REVISION_OFICIO, 10, 1);
    expect(result.valorAnterior).toBe(8);
    expect(result.valor).toBe(10);
  });
});

describe('PARAMETROS_METADATA ↔ SYSTEM_PARAM_FALLBACKS sync (TSK-SIS01)', () => {
  it('toda clave de SYSTEM_PARAM_FALLBACKS tiene metadata', () => {
    for (const key of Object.keys(SYSTEM_PARAM_FALLBACKS)) {
      expect(PARAMETROS_METADATA).toHaveProperty(key);
    }
  });

  it('toda clave de PARAMETROS_METADATA está en SYSTEM_PARAM_FALLBACKS', () => {
    for (const key of Object.keys(PARAMETROS_METADATA)) {
      expect(SYSTEM_PARAM_FALLBACKS).toHaveProperty(key);
    }
  });
});
