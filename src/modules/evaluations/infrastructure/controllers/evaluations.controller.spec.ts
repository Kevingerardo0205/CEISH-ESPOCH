/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/unbound-method */
import 'reflect-metadata';
import { RequestMethod, UnauthorizedException } from '@nestjs/common';
import { ROLES_KEY } from '../../../../shared/decorators/roles.decorator';
import { PERMISSIONS_KEY } from '../../../../shared/decorators/permissions.decorator';
import { Permission } from '../../../../shared/enums/permission.enum';
import { EvaluationsController } from './evaluations.controller';

function makeController(reassignExecute: jest.Mock): EvaluationsController {
  return new EvaluationsController(
    {} as any, // evaluationsService
    {} as any, // consolidationService
    {} as any, // assignEvaluatorsUseCase
    { execute: reassignExecute } as any, // reassignEvaluatorUseCase
    {} as any, // submitEvaluationUseCase
    {} as any, // assignmentAdapterService
    {} as any, // getReassignmentHistoryUseCase
    {} as any, // getActiveAssignmentsUseCase
    {} as any, // replenishEvaluatorUseCase
    {} as any, // getEvaluatorReplenishmentUseCase
    {} as any, // requestFollowUpReviewUploadUseCase
    {} as any, // submitFollowUpReviewUseCase
  );
}

describe('EvaluationsController.reassignEvaluator (TSK-002-N11)', () => {
  let reassignMock: jest.Mock;
  let controller: EvaluationsController;

  beforeEach(() => {
    reassignMock = jest.fn().mockResolvedValue({ success: true });
    controller = makeController(reassignMock);
  });

  it('N11-U-01: req.user undefined → lanza UnauthorizedException sin llamar al caso de uso', async () => {
    await expect(
      controller.reassignEvaluator({} as any, { user: undefined } as any),
    ).rejects.toThrow(UnauthorizedException);

    expect(reassignMock).not.toHaveBeenCalled();
  });

  it('N11-U-02: req.user.id null → lanza UnauthorizedException sin llamar al caso de uso', async () => {
    await expect(
      controller.reassignEvaluator({} as any, { user: { id: null } } as any),
    ).rejects.toThrow(UnauthorizedException);

    expect(reassignMock).not.toHaveBeenCalled();
  });

  it('N11-U-03: req.user.id válido (número) → invoca el caso de uso con ese id exacto', async () => {
    const result = await controller.reassignEvaluator(
      {} as any,
      { user: { id: 42 } } as any,
    );

    expect(reassignMock).toHaveBeenCalledTimes(1);
    const [, adminUserId] = reassignMock.mock.calls[0] as [unknown, number];
    expect(adminUserId).toBe(42);
    expect(result).toEqual({ success: true });
  });

  // ── Nuevos casos negativos: ids inválidos deben lanzar UnauthorizedException ──

  it.each([
    ['0 (cero)', 0],
    ['-1 (negativo)', -1],
    ['1.5 (decimal)', 1.5],
    ['NaN', NaN],
    ['"" (cadena vacía)', ''],
    ['"abc" (texto no numérico)', 'abc'],
    ['true (boolean)', true],
    ['false (boolean)', false],
    ['undefined', undefined],
  ])(
    'N11-U-Neg: id = %s → lanza UnauthorizedException sin invocar el caso de uso',
    async (_label, idValue) => {
      await expect(
        controller.reassignEvaluator(
          {} as any,
          { user: { id: idValue } } as any,
        ),
      ).rejects.toThrow(UnauthorizedException);
      expect(reassignMock).not.toHaveBeenCalled();
    },
  );

  // ── Caso positivo: string numérico ────────────────────────────────────────

  it('N11-U-Pos: id "30" (string numérico) → caso de uso recibe 30 como number', async () => {
    const result = await controller.reassignEvaluator(
      {} as any,
      { user: { id: '30' } } as any,
    );

    expect(reassignMock).toHaveBeenCalledTimes(1);
    const [, adminUserId] = reassignMock.mock.calls[0] as [unknown, number];
    expect(adminUserId).toBe(30);
    expect(result).toEqual({ success: true });
  });
});

describe('EvaluationsController.getProtocolsPendingReplenishment (TSK-015-N28-6c-3)', () => {
  const handler =
    EvaluationsController.prototype.getProtocolsPendingReplenishment;

  it('delega en listWaiting y devuelve su resultado sin cambios', async () => {
    const filas = [{ protocolId: 7, versionNumber: 2, stage: null }];
    const listWaiting = jest.fn().mockResolvedValue(filas);
    const controller = new EvaluationsController(
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      { listWaiting } as any,
      {} as any,
      {} as any,
    );

    await expect(controller.getProtocolsPendingReplenishment()).resolves.toBe(
      filas,
    );
    expect(listWaiting).toHaveBeenCalledTimes(1);
  });

  it('GET protocols/pending-replenishment', () => {
    expect(Reflect.getMetadata('method', handler)).toBe(RequestMethod.GET);
    expect(Reflect.getMetadata('path', handler)).toBe(
      'protocols/pending-replenishment',
    );
  });

  it('solo PRESIDENTE y SECRETARIA, con el permiso EVALUACION_ASIGNAR', () => {
    expect(Reflect.getMetadata(ROLES_KEY, handler)).toEqual([
      'SECRETARIA',
      'PRESIDENTE',
    ]);
    expect(Reflect.getMetadata(PERMISSIONS_KEY, handler)).toEqual([
      Permission.EVALUATORS_ASSIGN,
    ]);
    expect(Permission.EVALUATORS_ASSIGN).toBe('EVALUACION_ASIGNAR');
  });

  it('ninguna ruta GET declarada antes la captura (orden de rutas)', () => {
    const proto = EvaluationsController.prototype as unknown as Record<
      string,
      unknown
    >;
    const gets = Object.getOwnPropertyNames(proto)
      .filter((name) => name !== 'constructor')
      .map((name) => ({ name, fn: proto[name] as object }))
      .filter(
        ({ fn }) => Reflect.getMetadata('method', fn) === RequestMethod.GET,
      )
      .map(({ name, fn }) => ({
        name,
        path: String(Reflect.getMetadata('path', fn)),
      }));
    const objetivo = 'protocols/pending-replenishment';
    const captura = (ruta: string): boolean =>
      new RegExp(`^${ruta.replace(/:[^/]+/g, '[^/]+')}$`).test(objetivo);

    const primera = gets.find((g) => captura(g.path));

    expect(primera?.name).toBe('getProtocolsPendingReplenishment');
  });

  it('pending-peer-assignment sigue siendo otra ruta y no cambia su contrato (sin @Roles propio)', () => {
    const otra =
      EvaluationsController.prototype.getProtocolsPendingPeerAssignment;
    expect(Reflect.getMetadata('path', otra)).toBe(
      'protocols/pending-peer-assignment',
    );
    expect(Reflect.getMetadata(ROLES_KEY, otra)).toBeUndefined();
  });
});
