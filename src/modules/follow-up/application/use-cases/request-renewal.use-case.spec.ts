/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment */
import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { AuditService } from '../../../audit/application/services/audit.service';
import { IEmailServicePort } from '../../../notifications/domain/ports/email.service.port';
import { StorageKeyAccessPolicy } from '../../../storage-access/application/storage-key-access.policy';
import {
  ACCION_RENEWAL_REQUEST_CREATED,
  RequestRenewalUseCase,
} from './request-renewal.use-case';
import {
  EstadoSolicitudRenovacion,
  MENSAJE_RENOVACION_DUPLICADA,
  MENSAJE_RENOVACION_DURACION_NO_APLICA,
  MENSAJE_RENOVACION_FUERA_DE_VENTANA,
  MENSAJE_RENOVACION_INFORME_VENCIDO,
  MENSAJE_RENOVACION_SOLICITANTE_NO_IP,
} from '../../domain/solicitud-renovacion.enums';

/**
 * TSK-016-SG14 — spec-003 RF-16.1 (v1.7.54). Unitarias de RequestRenewalUseCase. Los casos se
 * agrupan en la tabla del README del spec: dentro/fuera de ventana, informe VENCIDO, duplicado,
 * no-IP. La «ahora» de la base se devuelve en el SELECT del protocolo, no viene del reloj de Node.
 */

const PROTOCOLO = 11;
const USUARIO_IP = 101;
const USUARIO_AJENO = 202;
const VERSION_ID = 55;
const UUID = '0a1b2c3d-0000-4000-8000-000000000025';
const CLAVE = `protocols/${PROTOCOLO}/renewal/${UUID}.pdf`;

interface Fila {
  protocolo_id: number;
  investigador_principal_id: number | null;
  version_id: number | null;
  fecha_vencimiento_aprobacion: string | null;
  duracion_proyecto_meses: number | null;
  hoy: string;
}

interface HitoVencido {
  tipo_hito: string;
  numero_secuencia: number;
  fecha_vencimiento: string;
}

interface Escenario {
  fila?: Fila | null;
  hitosVencidos?: boolean | HitoVencido[];
  errorInsert?: Error;
  errorCorreo?: Error;
}

const HITO_INICIO_VENCIDO: HitoVencido = {
  tipo_hito: 'INFORME_INICIO',
  numero_secuencia: 1,
  fecha_vencimiento: '2094-10-15',
};
const HITO_AVANCE_VENCIDO: HitoVencido = {
  tipo_hito: 'INFORME_AVANCE',
  numero_secuencia: 2,
  fecha_vencimiento: '2095-01-20',
};
const CORREO_IP = 'ip.renovacion@zz-test.local';

function filaBase(overrides: Partial<Fila> = {}): Fila {
  return {
    protocolo_id: PROTOCOLO,
    investigador_principal_id: USUARIO_IP,
    version_id: VERSION_ID,
    fecha_vencimiento_aprobacion: '2095-03-01',
    duracion_proyecto_meses: 24, // > 12 → la renovación aplica (decisión 145)
    hoy: '2095-02-01', // 28 días antes del vencimiento → dentro de ventana
    ...overrides,
  };
}

function crearDs(e: Escenario = {}) {
  const queries: string[] = [];
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const query = jest.fn((sql: string, _params?: unknown[]) => {
    queries.push(sql);
    if (sql.includes('FROM public.protocolos')) {
      const fila = e.fila === undefined ? filaBase() : e.fila;
      return Promise.resolve(fila ? [fila] : []);
    }
    if (sql.includes('FROM seguimiento.agenda_entregables')) {
      if (Array.isArray(e.hitosVencidos))
        return Promise.resolve(e.hitosVencidos);
      return Promise.resolve(e.hitosVencidos ? [HITO_INICIO_VENCIDO] : []);
    }
    if (sql.includes('INSERT INTO seguimiento.solicitudes_renovacion')) {
      if (e.errorInsert) return Promise.reject(e.errorInsert);
      return Promise.resolve([
        { id: '77', fecha_solicitud: new Date('2095-02-01T13:00:00Z') },
      ]);
    }
    return Promise.resolve([]);
  });
  const qr = {
    connect: jest.fn().mockResolvedValue(undefined),
    startTransaction: jest.fn().mockResolvedValue(undefined),
    commitTransaction: jest.fn().mockResolvedValue(undefined),
    rollbackTransaction: jest.fn().mockResolvedValue(undefined),
    release: jest.fn().mockResolvedValue(undefined),
    query,
  };
  // Lectura del destinatario del correo de informes vencidos (fuera de la transacción).
  const dsQuery = jest.fn((sql: string) => {
    if (sql.includes('FROM public.protocolos p')) {
      return Promise.resolve([
        {
          codigo_ceish: 'CEISH-ZZ-001',
          nombres_completos: 'ZZ_TEST_ Investigador',
          email_institucional: CORREO_IP,
        },
      ]);
    }
    return Promise.resolve([]);
  });
  const dataSource = {
    createQueryRunner: jest.fn().mockReturnValue(qr),
    query: dsQuery,
  } as any;
  return { dataSource, qr, query, queries };
}

function crearCaso(e: Escenario = {}) {
  const { dataSource, qr, query, queries } = crearDs(e);
  const storageAccess = {
    assertCanRead: jest.fn().mockResolvedValue(undefined),
  } as unknown as jest.Mocked<Pick<StorageKeyAccessPolicy, 'assertCanRead'>>;
  const audit = {
    createLog: jest.fn().mockResolvedValue(undefined),
  } as unknown as jest.Mocked<Pick<AuditService, 'createLog'>>;
  const email = {
    sendHtml: e.errorCorreo
      ? jest.fn().mockRejectedValue(e.errorCorreo)
      : jest.fn().mockResolvedValue(undefined),
  };
  const useCase = new RequestRenewalUseCase(
    dataSource,
    storageAccess as unknown as StorageKeyAccessPolicy,
    audit as unknown as AuditService,
    email as unknown as IEmailServicePort,
  );
  return { useCase, qr, query, queries, storageAccess, audit, email };
}

describe('RequestRenewalUseCase', () => {
  const dto = { archivoClave: CLAVE };
  const reader = { id: USUARIO_IP, permissions: [] };

  it('informes al día y dentro de ventana → inserta SOLICITADA y audita RENEWAL_REQUEST_CREATED', async () => {
    const { useCase, qr, queries, storageAccess, audit } = crearCaso();

    const res = await useCase.execute(PROTOCOLO, dto, reader);

    expect(res).toMatchObject({
      id: 77,
      protocoloId: PROTOCOLO,
      versionId: VERSION_ID,
      fechaVencimientoAprobacion: '2095-03-01',
      estado: EstadoSolicitudRenovacion.SOLICITADA,
      archivoAnexo25Clave: CLAVE,
      solicitadaPor: USUARIO_IP,
    });
    expect(storageAccess.assertCanRead).toHaveBeenCalledWith(CLAVE, reader);
    expect(qr.commitTransaction).toHaveBeenCalledTimes(1);
    expect(qr.rollbackTransaction).not.toHaveBeenCalled();
    expect(queries.some((q) => /FOR UPDATE OF p/.test(q))).toBe(true);
    expect(queries.some((q) => q.includes('NOW() AT TIME ZONE'))).toBe(true);
    expect(audit.createLog).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: USUARIO_IP,
        action: ACCION_RENEWAL_REQUEST_CREATED,
        recordId: 77,
      }),
    );
  });

  it('informe VENCIDO → 409 sin INSERT y sin auditoría', async () => {
    const { useCase, qr, queries, audit } = crearCaso({ hitosVencidos: true });

    await expect(useCase.execute(PROTOCOLO, dto, reader)).rejects.toThrow(
      new ConflictException(MENSAJE_RENOVACION_INFORME_VENCIDO),
    );
    expect(
      queries.some((q) =>
        q.includes('INSERT INTO seguimiento.solicitudes_renovacion'),
      ),
    ).toBe(false);
    expect(qr.commitTransaction).not.toHaveBeenCalled();
    expect(qr.rollbackTransaction).toHaveBeenCalledTimes(1);
    expect(audit.createLog).not.toHaveBeenCalled();
  });

  it('fuera de ventana: 61 días antes del vencimiento → 409 sin INSERT', async () => {
    const { useCase, qr, queries } = crearCaso({
      fila: filaBase({ hoy: '2094-12-30' }), // 2095-03-01 − 61 = 2094-12-30
    });

    await expect(useCase.execute(PROTOCOLO, dto, reader)).rejects.toThrow(
      new ConflictException(MENSAJE_RENOVACION_FUERA_DE_VENTANA),
    );
    expect(
      queries.some((q) =>
        q.includes('INSERT INTO seguimiento.solicitudes_renovacion'),
      ),
    ).toBe(false);
    expect(qr.rollbackTransaction).toHaveBeenCalledTimes(1);
  });

  it('fuera de ventana: 1 día después del vencimiento → 409 sin INSERT', async () => {
    const { useCase, qr, queries } = crearCaso({
      fila: filaBase({ hoy: '2095-03-02' }),
    });

    await expect(useCase.execute(PROTOCOLO, dto, reader)).rejects.toThrow(
      new ConflictException(MENSAJE_RENOVACION_FUERA_DE_VENTANA),
    );
    expect(
      queries.some((q) =>
        q.includes('INSERT INTO seguimiento.solicitudes_renovacion'),
      ),
    ).toBe(false);
    expect(qr.rollbackTransaction).toHaveBeenCalledTimes(1);
  });

  it('solicitud duplicada viva (23505 uq_solicitudes_renovacion_ventana_viva) → 409 con mensaje de duplicado', async () => {
    const dupError = Object.assign(new Error('duplicate'), {
      code: '23505',
      constraint: 'uq_solicitudes_renovacion_ventana_viva',
    });
    const { useCase, qr, audit } = crearCaso({ errorInsert: dupError });

    await expect(useCase.execute(PROTOCOLO, dto, reader)).rejects.toThrow(
      new ConflictException(MENSAJE_RENOVACION_DUPLICADA),
    );
    expect(qr.rollbackTransaction).toHaveBeenCalledTimes(1);
    expect(audit.createLog).not.toHaveBeenCalled();
  });

  it('no-IP (solicitante distinto del investigador principal) → 403 sin INSERT y sin validar el storage', async () => {
    const { useCase, qr, queries, storageAccess } = crearCaso();

    await expect(
      useCase.execute(PROTOCOLO, dto, { id: USUARIO_AJENO }),
    ).rejects.toThrow(
      new ForbiddenException(MENSAJE_RENOVACION_SOLICITANTE_NO_IP),
    );
    // El IP se verifica antes que la clave: la política de storage no debe consultarse.
    expect(storageAccess.assertCanRead).not.toHaveBeenCalled();
    expect(
      queries.some((q) =>
        q.includes('INSERT INTO seguimiento.solicitudes_renovacion'),
      ),
    ).toBe(false);
    expect(qr.rollbackTransaction).toHaveBeenCalledTimes(1);
  });

  it('protocolo inexistente → 404 sin INSERT', async () => {
    const { useCase, qr } = crearCaso({ fila: null });

    await expect(useCase.execute(PROTOCOLO, dto, reader)).rejects.toThrow(
      NotFoundException,
    );
    expect(qr.rollbackTransaction).toHaveBeenCalledTimes(1);
  });

  it('otro 23505 distinto del UNIQUE parcial se propaga como 500 (no se traduce en 409)', async () => {
    const otroError = Object.assign(new Error('fk'), {
      code: '23503',
      constraint: 'fk_sr_version',
    });
    const { useCase, qr, audit } = crearCaso({ errorInsert: otroError });

    await expect(useCase.execute(PROTOCOLO, dto, reader)).rejects.toBe(
      otroError,
    );
    expect(qr.rollbackTransaction).toHaveBeenCalledTimes(1);
    expect(audit.createLog).not.toHaveBeenCalled();
  });
  // ---------------------------------------------------------------------------------------------
  // TSK-016-SG14c — spec-003 RF-16.1 v1.7.58 (decisiones 141 y 145).

  const sinInsert = (queries: string[]) =>
    !queries.some((q) =>
      q.includes('INSERT INTO seguimiento.solicitudes_renovacion'),
    );

  it('SG14c-D-01: duración del proyecto NULL → 409 sin INSERT ni correo', async () => {
    const { useCase, qr, queries, email } = crearCaso({
      fila: filaBase({ duracion_proyecto_meses: null }),
    });

    await expect(useCase.execute(PROTOCOLO, dto, reader)).rejects.toThrow(
      new ConflictException(MENSAJE_RENOVACION_DURACION_NO_APLICA),
    );
    expect(sinInsert(queries)).toBe(true);
    expect(qr.rollbackTransaction).toHaveBeenCalledTimes(1);
    expect(email.sendHtml).not.toHaveBeenCalled();
  });

  it('SG14c-D-02: duración de 12 meses (frontera) → 409 sin INSERT', async () => {
    const { useCase, queries, email } = crearCaso({
      fila: filaBase({ duracion_proyecto_meses: 12 }),
    });

    await expect(useCase.execute(PROTOCOLO, dto, reader)).rejects.toThrow(
      new ConflictException(MENSAJE_RENOVACION_DURACION_NO_APLICA),
    );
    expect(sinInsert(queries)).toBe(true);
    expect(email.sendHtml).not.toHaveBeenCalled();
  });

  it('SG14c-D-03: duración de 13 meses → 201 con INSERT', async () => {
    const { useCase, queries, qr } = crearCaso({
      fila: filaBase({ duracion_proyecto_meses: 13 }),
    });

    await expect(
      useCase.execute(PROTOCOLO, dto, reader),
    ).resolves.toMatchObject({
      id: 77,
      estado: EstadoSolicitudRenovacion.SOLICITADA,
    });
    expect(sinInsert(queries)).toBe(false);
    expect(qr.commitTransaction).toHaveBeenCalledTimes(1);
  });

  it('SG14c-D-04: la duración se lee de la resolución vigente en el SELECT … FOR UPDATE', async () => {
    const { useCase, queries } = crearCaso();

    await useCase.execute(PROTOCOLO, dto, reader);

    const select = queries.find((q) => /FOR UPDATE OF p/.test(q)) ?? '';
    expect(select).toContain('r.duracion_proyecto_meses');
  });

  it('SG14c-C-01: dos informes vencidos → mismo 409, un correo al IP con los dos hitos y sin INSERT', async () => {
    const { useCase, qr, queries, email } = crearCaso({
      hitosVencidos: [HITO_INICIO_VENCIDO, HITO_AVANCE_VENCIDO],
    });

    await expect(useCase.execute(PROTOCOLO, dto, reader)).rejects.toThrow(
      new ConflictException(MENSAJE_RENOVACION_INFORME_VENCIDO),
    );
    expect(sinInsert(queries)).toBe(true);
    expect(qr.rollbackTransaction).toHaveBeenCalledTimes(1);
    expect(email.sendHtml).toHaveBeenCalledTimes(1);
    const [destino, asunto, html] = email.sendHtml.mock.calls[0] as [
      string,
      string,
      string,
    ];
    expect(destino).toBe(CORREO_IP);
    expect(asunto).toContain('CEISH-ZZ-001');
    expect(html).toContain('Informe de inicio de actividades');
    expect(html).toContain('15/10/2094');
    expect(html).toContain('Informe periódico de avance n.º 2');
    expect(html).toContain('20/01/2095');
  });

  it('SG14c-C-02: el correo falla → la respuesta sigue siendo el mismo 409', async () => {
    const { useCase, email } = crearCaso({
      hitosVencidos: true,
      errorCorreo: new Error('smtp caído'),
    });

    await expect(useCase.execute(PROTOCOLO, dto, reader)).rejects.toThrow(
      new ConflictException(MENSAJE_RENOVACION_INFORME_VENCIDO),
    );
    expect(email.sendHtml).toHaveBeenCalledTimes(1);
  });

  it.each([
    [
      'fuera de ventana',
      { fila: filaBase({ hoy: '2095-03-02' }), hitosVencidos: true },
      MENSAJE_RENOVACION_FUERA_DE_VENTANA,
    ],
    [
      'duración no aplicable',
      {
        fila: filaBase({ duracion_proyecto_meses: 6 }),
        hitosVencidos: true,
      },
      MENSAJE_RENOVACION_DURACION_NO_APLICA,
    ],
    [
      'solicitud duplicada',
      {
        errorInsert: Object.assign(new Error('duplicate'), {
          code: '23505',
          constraint: 'uq_solicitudes_renovacion_ventana_viva',
        }),
      },
      MENSAJE_RENOVACION_DUPLICADA,
    ],
  ] as Array<[string, Escenario, string]>)(
    'SG14c-C-03: 409 por %s → sin correo',
    async (_caso, escenario, mensaje) => {
      const { useCase, email } = crearCaso(escenario);

      await expect(useCase.execute(PROTOCOLO, dto, reader)).rejects.toThrow(
        new ConflictException(mensaje),
      );
      expect(email.sendHtml).not.toHaveBeenCalled();
    },
  );
});
