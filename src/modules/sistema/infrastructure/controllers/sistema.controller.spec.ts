import { Test, TestingModule } from '@nestjs/testing';
import { SistemaController } from './sistema.controller';
import { GetSystemParamsUseCase } from '../../application/use-cases/get-system-params.use-case';
import { UpdateSystemParamUseCase } from '../../application/use-cases/update-system-param.use-case';
import { HttpStatus } from '@nestjs/common';
import { JwtAuthGuard } from '../../../../shared/guards/jwt-auth.guard';
import { RolesGuard } from '../../../../shared/guards/roles.guard';
import { PermissionsGuard } from '../../../../shared/guards/permissions.guard';

describe('SistemaController (TSK-SIS01)', () => {
  let controller: SistemaController;
  let mockGetExecute: jest.Mock;
  let mockUpdateExecute: jest.Mock;

  beforeEach(async () => {
    mockGetExecute = jest.fn().mockResolvedValue([]);
    mockUpdateExecute = jest.fn().mockResolvedValue({
      changed: true,
      result: {
        clave: 'plazo_subsanacion_documental_dias',
        valorAnterior: 30,
        valor: 25,
        unidad: 'días hábiles',
        alcance: 'FUTURO',
        actualizadoPor: 1,
        fechaActualizacion: new Date(),
      },
    });

    const module: TestingModule = await Test.createTestingModule({
      controllers: [SistemaController],
      providers: [
        {
          provide: GetSystemParamsUseCase,
          useValue: { execute: mockGetExecute },
        },
        {
          provide: UpdateSystemParamUseCase,
          useValue: { execute: mockUpdateExecute },
        },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(RolesGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(PermissionsGuard)
      .useValue({ canActivate: () => true })
      .compile();

    controller = module.get(SistemaController);
  });

  describe('GET /sistema/parametros', () => {
    it('devuelve envelope con statusCode 200', async () => {
      const result = await controller.getParametros();
      expect(result.statusCode).toBe(HttpStatus.OK);
      expect(result.message).toBeDefined();
      expect(result.data).toEqual([]);
      expect(mockGetExecute).toHaveBeenCalledTimes(1);
    });
  });

  describe('PUT /sistema/parametros/:clave', () => {
    const mockReq = { user: { id: 42 }, ip: '127.0.0.1' } as never;

    it('valor distinto → mensaje de actualización', async () => {
      const result = await controller.updateParametro(
        'plazo_subsanacion_documental_dias',
        { valor: 25 },
        mockReq,
      );
      expect(result.statusCode).toBe(HttpStatus.OK);
      expect(result.message).toContain('actualizado');
      expect(result.data.valorAnterior).toBe(30);
      expect(result.data.valor).toBe(25);
      expect(mockUpdateExecute).toHaveBeenCalledWith(
        'plazo_subsanacion_documental_dias',
        25,
        42,
        '127.0.0.1',
      );
    });

    it('valor igual → mensaje "no cambió"', async () => {
      mockUpdateExecute.mockResolvedValueOnce({
        changed: false,
        result: {
          clave: 'plazo_subsanacion_documental_dias',
          valorAnterior: 30,
          valor: 30,
          unidad: 'días hábiles',
          alcance: 'FUTURO',
          actualizadoPor: 42,
          fechaActualizacion: new Date(),
        },
      });
      const result = await controller.updateParametro(
        'plazo_subsanacion_documental_dias',
        { valor: 30 },
        mockReq,
      );
      expect(result.message).toContain('no cambió');
    });
  });
});
