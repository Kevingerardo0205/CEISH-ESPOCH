import type { EntityManager } from 'typeorm';
import { VersionSubsanacionService } from './version-subsanacion.service';
import type { ProtocolDeadlineService } from '../../../protocols/application/services/protocol-deadline.service';
import type { ProtocolOrmEntity } from '../../../protocols/infrastructure/database/protocol.entity.orm';
import { ProtocolVersionOrmEntity } from '../../../evaluations/infrastructure/database/protocol-version.entity.orm';
import { ReceptionOrmEntity } from '../../../reception/infrastructure/database/reception.entity.orm';
import { ProtocolStatus } from '../../../protocols/domain/enums/protocol-status.enum';
import { RequirementStatus } from '../../../protocols/domain/enums/requirement-status.enum';

/**
 * TSK-015-N28-2 (RF-14.4 v1.7.2): snapshot del checklist al crear la v2.0.
 * Los comportamientos de datos reales (qué filas quedan y con qué estado) los prueba el e2e
 * `test/resolutions-requisitos-snapshot-v2.e2e-spec.ts`; aquí se fija la forma de la llamada.
 */

const PROTOCOLO_ID = 7;
const VERSION_ANTERIOR_ID = 11;
const VERSION_NUEVA_ID = 20;

function crearDeadlineService(): ProtocolDeadlineService {
  return {
    calculateSubsanacionDeadline: jest.fn(() => new Date('2026-12-31')),
    getCondicionDias: jest.fn(() => 30),
  } as unknown as ProtocolDeadlineService;
}

function crearProtocolo(
  versionActualId: number | undefined,
): ProtocolOrmEntity {
  return {
    id: PROTOCOLO_ID,
    versionActualId,
    statusId: ProtocolStatus.REQUIERE_SUBSANACION_VERSION,
  } as unknown as ProtocolOrmEntity;
}

function crearManager() {
  const query = jest.fn().mockResolvedValue(undefined);
  const update = jest.fn();
  const remove = jest.fn();
  const del = jest.fn();
  const find = jest.fn();
  const create = jest.fn((_entity: unknown, data: object) => ({ ...data }));
  const save = jest.fn((entity: unknown, data: object) =>
    entity === ProtocolVersionOrmEntity
      ? { ...data, id: VERSION_NUEVA_ID }
      : { ...data },
  );
  const manager = {
    query,
    update,
    remove,
    delete: del,
    find,
    create,
    save,
  } as unknown as EntityManager;
  return { manager, query, update, remove, del, find, create, save };
}

describe('VersionSubsanacionService.crearSiguiente — snapshot por versión (TSK-015-N28-2)', () => {
  let service: VersionSubsanacionService;

  beforeEach(() => {
    service = new VersionSubsanacionService(crearDeadlineService());
  });

  it('copia solo las filas de la versión anterior a la nueva, sin eliminadas', async () => {
    const { manager, query } = crearManager();

    await service.crearSiguiente(manager, {
      protocolId: PROTOCOLO_ID,
      protocolOrm: crearProtocolo(VERSION_ANTERIOR_ID),
      versionNumber: 1,
      userId: 3,
    });

    expect(query).toHaveBeenCalledTimes(1);
    const [sql, params] = query.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain('INSERT INTO public.protocolo_requisitos');
    expect(sql).toContain('WHERE protocolo_id = $2');
    expect(sql).toContain('AND version_id = $6');
    expect(sql).toContain('eliminado_en IS NULL');
    expect(params).toEqual([
      VERSION_NUEVA_ID,
      PROTOCOLO_ID,
      RequirementStatus.APROBADO,
      RequirementStatus.NO_APLICA,
      RequirementStatus.NO_PRESENTADO,
      VERSION_ANTERIOR_ID,
    ]);
  });

  it('no hace UPDATE, DELETE ni lectura sobre los requisitos de la versión anterior', async () => {
    const { manager, query, update, remove, del, find } = crearManager();

    await service.crearSiguiente(manager, {
      protocolId: PROTOCOLO_ID,
      protocolOrm: crearProtocolo(VERSION_ANTERIOR_ID),
      versionNumber: 1,
      userId: 3,
    });

    expect(update).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
    expect(del).not.toHaveBeenCalled();
    expect(find).not.toHaveBeenCalled();
    const [sql] = query.mock.calls[0] as [string];
    expect(sql).not.toMatch(/\bUPDATE\b|\bDELETE\b/);
  });

  it('la regla de estados viaja en la consulta: APROBADO y NO_APLICA se conservan, el resto pasa a NO_PRESENTADO', async () => {
    const { manager, query } = crearManager();

    await service.crearSiguiente(manager, {
      protocolId: PROTOCOLO_ID,
      protocolOrm: crearProtocolo(VERSION_ANTERIOR_ID),
      versionNumber: 1,
      userId: 3,
    });

    const [sql, params] = query.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain('CASE WHEN estado::text IN ($3, $4) THEN estado');
    expect(sql).toContain('ELSE $5::public.protocolo_requisitos_estado_enum');
    expect(sql).toContain('THEN observaciones ELSE NULL');
    expect(sql).toContain('THEN numero_paginas ELSE 0');
    expect(params.slice(2, 5)).toEqual([
      RequirementStatus.APROBADO,
      RequirementStatus.NO_APLICA,
      RequirementStatus.NO_PRESENTADO,
    ]);
  });

  it('sin versión anterior no ejecuta la copia y no falla', async () => {
    const { manager, query } = crearManager();

    await expect(
      service.crearSiguiente(manager, {
        protocolId: PROTOCOLO_ID,
        protocolOrm: crearProtocolo(undefined),
        versionNumber: 1,
        userId: 3,
      }),
    ).resolves.toBeUndefined();

    expect(query).not.toHaveBeenCalled();
  });

  it('un error de la copia se propaga al llamador, que hace rollback de su transacción', async () => {
    const { manager, query } = crearManager();
    query.mockRejectedValueOnce(new Error('violación de clave única'));

    await expect(
      service.crearSiguiente(manager, {
        protocolId: PROTOCOLO_ID,
        protocolOrm: crearProtocolo(VERSION_ANTERIOR_ID),
        versionNumber: 1,
        userId: 3,
      }),
    ).rejects.toThrow('violación de clave única');
  });

  it('mantiene los pasos 1 a 3: versión n+1 en 21 y recepción nueva en INICIADO (9)', async () => {
    const { manager, create, save } = crearManager();
    const protocolo = crearProtocolo(VERSION_ANTERIOR_ID);

    await service.crearSiguiente(manager, {
      protocolId: PROTOCOLO_ID,
      protocolOrm: protocolo,
      versionNumber: 2,
      userId: 3,
    });

    expect(create).toHaveBeenCalledWith(
      ProtocolVersionOrmEntity,
      expect.objectContaining({
        protocolId: PROTOCOLO_ID,
        versionNumber: 3,
        statusId: ProtocolStatus.EN_CONTROL_DOCUMENTAL,
        correctionDeadlineDays: 30,
      }),
    );
    expect(protocolo.versionActualId).toBe(VERSION_NUEVA_ID);
    expect(save).toHaveBeenCalledWith(
      ReceptionOrmEntity,
      expect.objectContaining({
        versionId: VERSION_NUEVA_ID,
        statusId: ProtocolStatus.INICIADO,
        hasMissingItems: false,
      }),
    );
  });
});
