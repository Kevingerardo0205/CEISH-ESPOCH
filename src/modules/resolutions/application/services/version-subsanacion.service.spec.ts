import type { EntityManager } from 'typeorm';
import type { InheritEvaluatorsUseCase } from '../../../evaluations/application/use-cases/inherit-evaluators.use-case';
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

function crearHerencia() {
  return {
    execute: jest
      .fn<Promise<unknown>, [unknown, unknown]>()
      .mockResolvedValue({ inherited: [], omitted: [] }),
    notifyOmitted: jest.fn().mockResolvedValue(undefined),
    notifyFloor: jest.fn().mockResolvedValue(undefined),
  };
}

function crearServicio(herencia = crearHerencia()): VersionSubsanacionService {
  return new VersionSubsanacionService(
    crearDeadlineService(),
    herencia as unknown as InheritEvaluatorsUseCase,
  );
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
  const query = jest
    .fn<Promise<unknown>, [string, unknown[]?]>()
    .mockResolvedValue(undefined);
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
    service = crearServicio();
  });

  it('copia solo las filas de la versión anterior a la nueva, sin eliminadas', async () => {
    const { manager, query } = crearManager();

    await service.crearSiguiente(manager, {
      protocolId: PROTOCOLO_ID,
      protocolOrm: crearProtocolo(VERSION_ANTERIOR_ID),
      versionNumber: 1,
      userId: 3,
    });

    // Snapshot (1) + filas espejo (2): TSK-015-N28-5.
    expect(query).toHaveBeenCalledTimes(2);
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
    ).resolves.toBeNull();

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

/** TSK-015-N28-4 (RF-14.3, RF-14.4 v1.7.4): solicitudes aplicadas sobre la v2.0 tras el snapshot. */
describe('VersionSubsanacionService.crearSiguiente — solicitudes de la carta (TSK-015-N28-4)', () => {
  let service: VersionSubsanacionService;

  beforeEach(() => {
    service = crearServicio();
  });

  /** Sin solicitudes no se escribe nada en protocolo_requisitos más allá del snapshot. */
  it('sin solicitudes no hace UPDATE ni INSERT de solicitudes', async () => {
    const { manager, query } = crearManager();
    await service.crearSiguiente(manager, {
      protocolId: PROTOCOLO_ID,
      protocolOrm: crearProtocolo(VERSION_ANTERIOR_ID),
      versionNumber: 2,
      userId: 3,
      solicitudes: [],
    });
    const sqls = query.mock.calls.map(([sql]) => String(sql));
    // TSK-015-N28-5: el espejo lee solicitud_tipo IS NULL; lo que se prueba es que no se escribe ninguna solicitud.
    expect(sqls.some((s) => s.includes("solicitud_tipo = 'CORREGIR'"))).toBe(
      false,
    );
    expect(sqls.some((s) => s.includes("'AGREGAR', 'CARTA'"))).toBe(false);
  });

  it('CORREGIR reabre la fila de la v2.0 identificada por su clave, con origen CARTA y el usuario de la carta', async () => {
    const { manager, query } = crearManager();
    query.mockImplementation((sql: string) =>
      Promise.resolve(
        sql.includes('UPDATE public.protocolo_requisitos')
          ? [[], 1]
          : undefined,
      ),
    );
    await service.crearSiguiente(manager, {
      protocolId: PROTOCOLO_ID,
      protocolOrm: crearProtocolo(VERSION_ANTERIOR_ID),
      versionNumber: 2,
      userId: 3,
      solicitudes: [{ tipo: 'CORREGIR', clave: 'REQ_A' }],
    });
    const update = query.mock.calls.find(([sql]) =>
      String(sql).includes('UPDATE public.protocolo_requisitos'),
    );
    expect(update).toBeDefined();
    expect(String(update?.[0])).toContain("solicitud_tipo = 'CORREGIR'");
    expect(String(update?.[0])).toContain("solicitud_origen = 'CARTA'");
    expect(update?.[1]).toEqual([
      PROTOCOLO_ID,
      VERSION_NUEVA_ID,
      'REQ_A',
      RequirementStatus.NO_PRESENTADO,
      3,
    ]);
  });

  it('CORREGIR sin fila en la v2.0 responde 409 en español', async () => {
    const { manager, query } = crearManager();
    query.mockImplementation((sql: string) =>
      Promise.resolve(
        sql.includes('UPDATE public.protocolo_requisitos')
          ? [[], 0]
          : undefined,
      ),
    );
    await expect(
      service.crearSiguiente(manager, {
        protocolId: PROTOCOLO_ID,
        protocolOrm: crearProtocolo(VERSION_ANTERIOR_ID),
        versionNumber: 2,
        userId: 3,
        solicitudes: [{ tipo: 'CORREGIR', clave: 'REQ_Z' }],
      }),
    ).rejects.toThrow('no existe en la nueva versión del protocolo');
  });

  it('AGREGAR inserta la fila nueva en la v2.0 con código, nombre, estado NO_PRESENTADO y origen CARTA', async () => {
    const { manager, query } = crearManager();
    await service.crearSiguiente(manager, {
      protocolId: PROTOCOLO_ID,
      protocolOrm: crearProtocolo(VERSION_ANTERIOR_ID),
      versionNumber: 2,
      userId: 3,
      solicitudes: [
        { tipo: 'AGREGAR', codigo: 'DOC_NUEVO', nombre: 'Documento nuevo' },
      ],
    });
    const insert = query.mock.calls.find(([sql]) =>
      String(sql).includes("'AGREGAR', 'CARTA'"),
    );
    expect(insert).toBeDefined();
    expect(String(insert?.[0])).toContain("'AGREGAR', 'CARTA'");
    expect(insert?.[1]).toEqual([
      PROTOCOLO_ID,
      VERSION_NUEVA_ID,
      'DOC_NUEVO',
      'Documento nuevo',
      RequirementStatus.NO_PRESENTADO,
      3,
    ]);
  });

  it('las solicitudes van después del snapshot, dentro de la misma transacción', async () => {
    const { manager, query } = crearManager();
    query.mockImplementation((sql: string) =>
      Promise.resolve(
        sql.includes('UPDATE public.protocolo_requisitos')
          ? [[], 1]
          : undefined,
      ),
    );
    await service.crearSiguiente(manager, {
      protocolId: PROTOCOLO_ID,
      protocolOrm: crearProtocolo(VERSION_ANTERIOR_ID),
      versionNumber: 2,
      userId: 3,
      solicitudes: [{ tipo: 'CORREGIR', clave: 'REQ_A' }],
    });
    const sqls = query.mock.calls.map(([sql]) => String(sql));
    const indiceSnapshot = sqls.findIndex((s) =>
      s.includes('INSERT INTO public.protocolo_requisitos'),
    );
    const indiceSolicitud = sqls.findIndex((s) =>
      s.includes('UPDATE public.protocolo_requisitos'),
    );
    expect(indiceSnapshot).toBeGreaterThanOrEqual(0);
    expect(indiceSolicitud).toBeGreaterThan(indiceSnapshot);
  });
});

/** TSK-015-N28-5 (RF-14.7 v1.7.5): filas espejo de los requisitos heredados, después de las solicitudes. */
describe('VersionSubsanacionService.crearSiguiente — filas espejo (TSK-015-N28-5)', () => {
  let service: VersionSubsanacionService;

  beforeEach(() => {
    service = crearServicio();
  });

  function llamadaEspejo(query: jest.Mock): [string, unknown[]] | undefined {
    return query.mock.calls.find(([sql]) =>
      String(sql).includes('INSERT INTO recepcion.documentos'),
    ) as [string, unknown[]] | undefined;
  }

  it('inserta el espejo con la versión nueva, la anterior, el protocolo y APROBADO como parámetros', async () => {
    const { manager, query } = crearManager();

    await service.crearSiguiente(manager, {
      protocolId: PROTOCOLO_ID,
      protocolOrm: crearProtocolo(VERSION_ANTERIOR_ID),
      versionNumber: 2,
      userId: 3,
    });

    expect(llamadaEspejo(query)?.[1]).toEqual([
      VERSION_NUEVA_ID,
      VERSION_ANTERIOR_ID,
      PROTOCOLO_ID,
      RequirementStatus.APROBADO,
    ]);
  });

  it('solo toma filas de la versión nueva, APROBADO y sin solicitud (CORREGIR y AGREGAR quedan fuera)', async () => {
    const { manager, query } = crearManager();

    await service.crearSiguiente(manager, {
      protocolId: PROTOCOLO_ID,
      protocolOrm: crearProtocolo(VERSION_ANTERIOR_ID),
      versionNumber: 2,
      userId: 3,
    });

    const [sql] = llamadaEspejo(query) as [string, unknown[]];
    expect(sql).toContain('r2.version_id = $1');
    expect(sql).toContain('r2.solicitud_tipo IS NULL');
    expect(sql).toContain('r2.estado::text = $4');
    expect(sql).toContain('r2.eliminado_en IS NULL');
  });

  it('copia los campos del documento origen sin subir nada nuevo', async () => {
    const { manager, query } = crearManager();

    await service.crearSiguiente(manager, {
      protocolId: PROTOCOLO_ID,
      protocolOrm: crearProtocolo(VERSION_ANTERIOR_ID),
      versionNumber: 2,
      userId: 3,
    });

    const [sql] = llamadaEspejo(query) as [string, unknown[]];
    for (const columna of [
      'o.protocolo_id',
      'o.tipo_documento_id',
      'o.nombre_archivo',
      'o.ruta',
      'o.numero_hojas',
      'o.hash_checksum',
      'o."tamaño_bytes"',
      'o.es_confidencial',
      'o.validado_secretaria',
      'o.subido_por',
      'o.creado_en',
    ]) {
      expect(sql).toContain(columna);
    }
  });

  it('elige el documento de id mayor entre los de la versión anterior con la misma clave', async () => {
    const { manager, query } = crearManager();

    await service.crearSiguiente(manager, {
      protocolId: PROTOCOLO_ID,
      protocolOrm: crearProtocolo(VERSION_ANTERIOR_ID),
      versionNumber: 2,
      userId: 3,
    });

    const [sql] = llamadaEspejo(query) as [string, unknown[]];
    expect(sql).toContain('ORDER BY d.id DESC');
    expect(sql).toContain('LIMIT 1');
    expect(sql).toContain(
      "COALESCE(NULLIF(btrim(r1.codigo_requisito), ''), r1.nombre_requisito)",
    );
    expect(sql).toContain('(d.version_id IS NULL OR d.version_id = $2)');
  });

  it('se ejecuta después de aplicar las solicitudes: una fila CORREGIR nunca recibe documento copiado', async () => {
    const { manager, query } = crearManager();
    query.mockImplementation((sql: string) =>
      Promise.resolve(
        sql.includes('UPDATE public.protocolo_requisitos')
          ? [[], 1]
          : undefined,
      ),
    );

    await service.crearSiguiente(manager, {
      protocolId: PROTOCOLO_ID,
      protocolOrm: crearProtocolo(VERSION_ANTERIOR_ID),
      versionNumber: 2,
      userId: 3,
      solicitudes: [{ tipo: 'CORREGIR', clave: 'REQ_A' }],
    });

    const sqls = query.mock.calls.map(([sql]) => String(sql));
    const indiceCorregir = sqls.findIndex((s) =>
      s.includes("solicitud_tipo = 'CORREGIR'"),
    );
    const indiceEspejo = sqls.findIndex((s) =>
      s.includes('INSERT INTO recepcion.documentos'),
    );
    expect(indiceCorregir).toBeGreaterThanOrEqual(0);
    expect(indiceEspejo).toBeGreaterThan(indiceCorregir);
  });

  it('no hace UPDATE ni DELETE en el espejo ni sobre la versión anterior', async () => {
    const { manager, query, update, remove, del } = crearManager();

    await service.crearSiguiente(manager, {
      protocolId: PROTOCOLO_ID,
      protocolOrm: crearProtocolo(VERSION_ANTERIOR_ID),
      versionNumber: 2,
      userId: 3,
    });

    const [sql] = llamadaEspejo(query) as [string, unknown[]];
    expect(sql).not.toMatch(/\bUPDATE\b|\bDELETE\b/);
    expect(update).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
    expect(del).not.toHaveBeenCalled();
  });

  it('sin versión anterior no inserta espejo', async () => {
    const { manager, query } = crearManager();

    await service.crearSiguiente(manager, {
      protocolId: PROTOCOLO_ID,
      protocolOrm: crearProtocolo(undefined),
      versionNumber: 2,
      userId: 3,
    });

    expect(llamadaEspejo(query)).toBeUndefined();
  });
});

describe('VersionSubsanacionService.crearSiguiente — evaluadores heredados (TSK-015-N28-6a)', () => {
  const params = (versionAnterior: number | undefined) => ({
    protocolId: PROTOCOLO_ID,
    protocolOrm: crearProtocolo(versionAnterior),
    versionNumber: 1,
    userId: 5,
  });

  it('hereda con el mismo manager, de la versión anterior a la nueva, y devuelve los omitidos', async () => {
    const herencia = crearHerencia();
    const omitidos = [{ evaluatorId: 9, reason: 'USUARIO_INACTIVO' }];
    herencia.execute.mockResolvedValue({ inherited: [], omitted: omitidos });
    const { manager } = crearManager();

    const res = await crearServicio(herencia).crearSiguiente(
      manager,
      params(VERSION_ANTERIOR_ID),
    );

    expect(herencia.execute).toHaveBeenCalledTimes(1);
    expect(herencia.execute.mock.calls[0][0]).toBe(manager);
    expect(herencia.execute.mock.calls[0][1]).toEqual({
      previousVersionId: VERSION_ANTERIOR_ID,
      newVersionId: VERSION_NUEVA_ID,
    });
    expect(res).toEqual({
      omitted: omitidos,
      versionNumber: 2,
      inheritedCount: 0,
    });
    expect(herencia.notifyOmitted).not.toHaveBeenCalled();
  });

  it('devuelve la cuenta de filas heredadas en estado 5 y el número de la versión nueva', async () => {
    const herencia = crearHerencia();
    herencia.execute.mockResolvedValue({
      inherited: [{ id: 1 }, { id: 2 }],
      omitted: [],
    });
    const { manager } = crearManager();

    const res = await crearServicio(herencia).crearSiguiente(
      manager,
      params(VERSION_ANTERIOR_ID),
    );

    expect(res).toEqual({ omitted: [], versionNumber: 2, inheritedCount: 2 });
  });

  it('notifyFloor delega en el caso de uso de herencia con la versión y la cuenta', async () => {
    const herencia = crearHerencia();
    const protocolo = { protocolId: PROTOCOLO_ID, protocolCode: 'ZZ' };

    await crearServicio(herencia).notifyFloor(protocolo, 2, 1);

    expect(herencia.notifyFloor).toHaveBeenCalledWith(protocolo, 2, 1);
  });

  it('la herencia es el último paso: después del checklist, las solicitudes y las filas espejo', async () => {
    const herencia = crearHerencia();
    const { manager, query, save } = crearManager();
    query.mockImplementation((sql) =>
      Promise.resolve(sql.includes('UPDATE') ? [[], 1] : undefined),
    );

    await crearServicio(herencia).crearSiguiente(manager, {
      ...params(VERSION_ANTERIOR_ID),
      solicitudes: [{ tipo: 'CORREGIR', clave: 'REQ_A' }],
    });

    const [orden] = herencia.execute.mock.invocationCallOrder;
    expect(orden).toBeGreaterThan(Math.max(...query.mock.invocationCallOrder));
    expect(orden).toBeGreaterThan(Math.max(...save.mock.invocationCallOrder));
  });

  it('sin versión anterior no hereda y devuelve nulo (sin aviso del piso)', async () => {
    const herencia = crearHerencia();
    const { manager } = crearManager();

    await expect(
      crearServicio(herencia).crearSiguiente(manager, params(undefined)),
    ).resolves.toBeNull();
    expect(herencia.execute).not.toHaveBeenCalled();
  });

  it('un fallo de la herencia se propaga para que el llamador revierta', async () => {
    const herencia = crearHerencia();
    herencia.execute.mockRejectedValue(new Error('fallo de herencia'));
    const { manager } = crearManager();

    await expect(
      crearServicio(herencia).crearSiguiente(
        manager,
        params(VERSION_ANTERIOR_ID),
      ),
    ).rejects.toThrow('fallo de herencia');
  });

  it('notifyOmitted delega en el caso de uso de herencia', async () => {
    const herencia = crearHerencia();
    const protocolo = { protocolId: PROTOCOLO_ID, protocolCode: 'ZZ' };

    await crearServicio(herencia).notifyOmitted(protocolo, []);

    expect(herencia.notifyOmitted).toHaveBeenCalledWith(protocolo, []);
  });
});
