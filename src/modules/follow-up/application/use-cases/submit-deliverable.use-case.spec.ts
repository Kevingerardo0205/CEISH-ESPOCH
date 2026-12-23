/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument */
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import {
  rechazoEntregaInforme,
  tipoDocumentoDeHito,
  TipoHitoSeguimiento,
} from '../../domain/agenda-entregable.enums';
import {
  canUploadInProtocolStage,
  MENSAJE_PROTOCOLO_VENCIDO_SIN_RENOVACION,
  SubmitDeliverableUseCase,
} from './submit-deliverable.use-case';
import { RequestDeliverableUploadUseCase } from './request-deliverable-upload.use-case';

/** TSK-016-SG07 — spec-003 RF-15.2 (v1.7.34): subida del informe de seguimiento en dos pasos. */

const PROTOCOLO = 5;
const HITO = 42;
const DUEÑO = 1;
const UUID = '0a1b2c3d-0000-4000-8000-000000000001';
const CLAVE = `protocols/${PROTOCOLO}/follow-up/${HITO}/${UUID}.pdf`;
const PDF = Buffer.from('%PDF-1.7 contenido');

const MSG_PROTOCOLO = 'Protocolo no encontrado.';
const MSG_HITO = 'Hito no encontrado.';
const MSG_VENCIDO = 'El hito está vencido y no admite nuevas entregas.';
const MSG_REVISION = 'Ya hay un informe en revisión para este hito.';
const MSG_CERRADO = 'El hito ya está cerrado.';

interface Escenario {
  protocolo?: {
    investigador_principal_id: number | null;
    estado_id?: number | null;
  } | null;
  hito?: {
    id: number;
    protocolo_id: number;
    tipo_hito: string;
    estado: string;
  } | null;
  /** Estado del hito al bloquearlo en la transacción (por defecto, el mismo). */
  estadoBloqueado?: string;
  errorInsert?: Error;
}

function hitoFila(estado = 'PENDIENTE', tipo = 'INFORME_AVANCE') {
  return { id: HITO, protocolo_id: PROTOCOLO, tipo_hito: tipo, estado };
}

/** Responde a la carga del hito (fuera y dentro de la transacción), al INSERT y al UPDATE. */
function crearSql(e: Escenario, enTransaccion: boolean) {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  return jest.fn((sql: string, _params?: unknown[]) => {
    if (sql.includes('FROM public.protocolos')) {
      const p =
        e.protocolo === undefined
          ? { investigador_principal_id: DUEÑO }
          : e.protocolo;
      return Promise.resolve(p ? [p] : []);
    }
    if (sql.includes('FROM seguimiento.agenda_entregables')) {
      const h = e.hito === undefined ? hitoFila() : e.hito;
      if (!h) return Promise.resolve([]);
      const estado =
        enTransaccion && e.estadoBloqueado ? e.estadoBloqueado : h.estado;
      return Promise.resolve([{ ...h, estado }]);
    }
    if (sql.includes('INSERT INTO seguimiento.informes_entregados')) {
      if (e.errorInsert) return Promise.reject(e.errorInsert);
      return Promise.resolve([
        { id: 7, fecha_entrega: new Date('2026-12-09T10:00:00Z') },
      ]);
    }
    return Promise.resolve([]);
  });
}

function crearDs(e: Escenario = {}) {
  const qr = {
    connect: jest.fn().mockResolvedValue(undefined),
    startTransaction: jest.fn().mockResolvedValue(undefined),
    commitTransaction: jest.fn().mockResolvedValue(undefined),
    rollbackTransaction: jest.fn().mockResolvedValue(undefined),
    release: jest.fn().mockResolvedValue(undefined),
    query: crearSql(e, true),
  };
  const ds = {
    query: crearSql(e, false),
    createQueryRunner: jest.fn(() => qr),
  };
  return { ds, qr };
}

function crearStorage(
  objeto: { contentType?: string; bytes?: Buffer } | null = {
    contentType: 'application/pdf',
    bytes: PDF,
  },
) {
  return {
    generateUploadUrl: jest.fn((clave: string) =>
      Promise.resolve(`https://upload.test/${clave}`),
    ),
    getMetadata: jest.fn(() =>
      objeto
        ? Promise.resolve({
            contentType: objeto.contentType,
            contentLength: objeto.bytes?.length ?? 0,
          })
        : Promise.reject(new Error('NoSuchKey')),
    ),
    readRange: jest.fn((_c: string, start: number, end: number) =>
      objeto?.bytes
        ? Promise.resolve(objeto.bytes.subarray(start, end + 1))
        : Promise.reject(new Error('NoSuchKey')),
    ),
    deleteFile: jest.fn().mockResolvedValue(undefined),
  };
}

describe('rechazoEntregaInforme y tipoDocumentoDeHito (puros)', () => {
  it.each([
    ['PENDIENTE', null],
    ['OBSERVADO', null],
    ['VENCIDO', MSG_VENCIDO],
    ['PRESENTADO', MSG_REVISION],
    ['APROBADO', MSG_CERRADO],
    ['CIERRE_DEFINITIVO', MSG_CERRADO],
  ])('%s → %s', (estado, esperado) => {
    expect(rechazoEntregaInforme(estado)).toBe(esperado);
  });

  it.each([
    [TipoHitoSeguimiento.INFORME_INICIO, 'INFORME_INICIO'],
    [TipoHitoSeguimiento.INFORME_AVANCE, 'ANEXO_17'],
    [TipoHitoSeguimiento.INFORME_FINAL, 'ANEXO_18'],
  ])('%s → %s', (tipo, codigo) => {
    expect(tipoDocumentoDeHito(tipo)).toBe(codigo);
  });
});

describe('RequestDeliverableUploadUseCase (paso 1)', () => {
  it('hito PENDIENTE del dueño → URL, clave del hito con UUID y tipo de documento', async () => {
    const { ds } = crearDs({ hito: hitoFila('PENDIENTE', 'INFORME_FINAL') });
    const storage = crearStorage();
    const uc = new RequestDeliverableUploadUseCase(ds as any, storage as any);

    const r = await uc.execute(PROTOCOLO, HITO, DUEÑO);

    expect(r.claveArchivo).toMatch(
      new RegExp(
        `^protocols/${PROTOCOLO}/follow-up/${HITO}/[0-9a-f-]{36}\\.pdf$`,
      ),
    );
    expect(r.uploadUrl).toBe(`https://upload.test/${r.claveArchivo}`);
    expect(r.tipoDocumento).toBe('ANEXO_18');
    expect(storage.generateUploadUrl).toHaveBeenCalledWith(
      r.claveArchivo,
      'application/pdf',
      900,
    );
  });

  it('hito OBSERVADO → se acepta (resubida)', async () => {
    const { ds } = crearDs({ hito: hitoFila('OBSERVADO') });
    const uc = new RequestDeliverableUploadUseCase(
      ds as any,
      crearStorage() as any,
    );
    await expect(uc.execute(PROTOCOLO, HITO, DUEÑO)).resolves.toMatchObject({
      tipoDocumento: 'ANEXO_17',
    });
  });

  it.each([
    ['VENCIDO', MSG_VENCIDO],
    ['PRESENTADO', MSG_REVISION],
    ['APROBADO', MSG_CERRADO],
    ['CIERRE_DEFINITIVO', MSG_CERRADO],
  ])('hito %s → 409 sin firmar URL', async (estado, mensaje) => {
    const { ds } = crearDs({ hito: hitoFila(estado) });
    const storage = crearStorage();
    const uc = new RequestDeliverableUploadUseCase(ds as any, storage as any);
    await expect(uc.execute(PROTOCOLO, HITO, DUEÑO)).rejects.toThrow(
      new ConflictException(mensaje),
    );
    expect(storage.generateUploadUrl).not.toHaveBeenCalled();
  });

  it('otro usuario → 404 de protocolo', async () => {
    const { ds } = crearDs();
    const uc = new RequestDeliverableUploadUseCase(
      ds as any,
      crearStorage() as any,
    );
    await expect(uc.execute(PROTOCOLO, HITO, 99)).rejects.toThrow(
      new NotFoundException(MSG_PROTOCOLO),
    );
  });

  it('hito inexistente o de otro protocolo → 404 de hito', async () => {
    const { ds } = crearDs({ hito: null });
    const uc = new RequestDeliverableUploadUseCase(
      ds as any,
      crearStorage() as any,
    );
    await expect(uc.execute(PROTOCOLO, HITO, DUEÑO)).rejects.toThrow(
      new NotFoundException(MSG_HITO),
    );
  });
});

describe('SubmitDeliverableUseCase (paso 2)', () => {
  const dto = { claveArchivo: CLAVE };

  it('hito PENDIENTE → inserta con NOW(), pasa a PRESENTADO y confirma', async () => {
    const { ds, qr } = crearDs();
    const uc = new SubmitDeliverableUseCase(ds as any, crearStorage() as any);

    const r = await uc.execute(PROTOCOLO, HITO, dto, DUEÑO);

    expect(r).toEqual({
      id: 7,
      agendaEntregableId: HITO,
      protocolId: PROTOCOLO,
      tipoDocumento: 'ANEXO_17',
      estado: 'PRESENTADO',
      fechaEntrega: new Date('2026-12-09T10:00:00Z'),
    });
    const sqls = qr.query.mock.calls.map((c) => String(c[0]));
    expect(sqls.some((s) => /FOR UPDATE/.test(s))).toBe(true);
    const insert = qr.query.mock.calls.find((c) =>
      String(c[0]).includes('INSERT INTO seguimiento.informes_entregados'),
    );
    expect(String(insert?.[0])).toContain('NOW()');
    expect(insert?.[1]).toEqual([HITO, PROTOCOLO, DUEÑO, CLAVE]);
    const update = qr.query.mock.calls.find((c) =>
      String(c[0]).includes('UPDATE seguimiento.agenda_entregables'),
    );
    expect(update?.[1]).toEqual(['PRESENTADO', HITO]);
    expect(qr.commitTransaction).toHaveBeenCalled();
    expect(qr.release).toHaveBeenCalled();
  });

  it('hito OBSERVADO → resubida aceptada (nuevo informe y PRESENTADO)', async () => {
    const { ds, qr } = crearDs({ hito: hitoFila('OBSERVADO') });
    const uc = new SubmitDeliverableUseCase(ds as any, crearStorage() as any);
    await expect(
      uc.execute(PROTOCOLO, HITO, dto, DUEÑO),
    ).resolves.toMatchObject({ estado: 'PRESENTADO' });
    expect(qr.commitTransaction).toHaveBeenCalled();
  });

  it.each([
    ['VENCIDO', MSG_VENCIDO],
    ['PRESENTADO', MSG_REVISION],
    ['APROBADO', MSG_CERRADO],
    ['CIERRE_DEFINITIVO', MSG_CERRADO],
  ])(
    'hito %s → 409 sin verificar el archivo ni abrir transacción',
    async (estado, mensaje) => {
      const { ds } = crearDs({ hito: hitoFila(estado) });
      const storage = crearStorage();
      const uc = new SubmitDeliverableUseCase(ds as any, storage as any);
      await expect(uc.execute(PROTOCOLO, HITO, dto, DUEÑO)).rejects.toThrow(
        new ConflictException(mensaje),
      );
      expect(storage.getMetadata).not.toHaveBeenCalled();
      expect(ds.createQueryRunner).not.toHaveBeenCalled();
    },
  );

  it('el estado cambió a PRESENTADO antes del bloqueo → 409 y rollback', async () => {
    const { ds, qr } = crearDs({ estadoBloqueado: 'PRESENTADO' });
    const uc = new SubmitDeliverableUseCase(ds as any, crearStorage() as any);
    await expect(uc.execute(PROTOCOLO, HITO, dto, DUEÑO)).rejects.toThrow(
      new ConflictException(MSG_REVISION),
    );
    expect(qr.rollbackTransaction).toHaveBeenCalled();
    expect(qr.commitTransaction).not.toHaveBeenCalled();
  });

  it('choque con el índice único parcial (concurrencia) → 409 de informe en revisión', async () => {
    const { ds, qr } = crearDs({
      errorInsert: Object.assign(new Error('duplicada'), {
        code: '23505',
        constraint: 'uq_ie_hito_en_revision',
      }),
    });
    const uc = new SubmitDeliverableUseCase(ds as any, crearStorage() as any);
    await expect(uc.execute(PROTOCOLO, HITO, dto, DUEÑO)).rejects.toThrow(
      new ConflictException(MSG_REVISION),
    );
    expect(qr.rollbackTransaction).toHaveBeenCalled();
  });

  it('otra violación única se propaga sin traducir', async () => {
    const error = Object.assign(new Error('duplicada'), {
      code: '23505',
      constraint: 'otra',
    });
    const { ds } = crearDs({ errorInsert: error });
    const uc = new SubmitDeliverableUseCase(ds as any, crearStorage() as any);
    await expect(uc.execute(PROTOCOLO, HITO, dto, DUEÑO)).rejects.toBe(error);
  });

  it.each([
    ['otro investigador', { investigador_principal_id: DUEÑO }, 99],
    ['protocolo inexistente', null, DUEÑO],
    ['protocolo sin investigador', { investigador_principal_id: null }, DUEÑO],
  ])('%s → 404 de protocolo', async (_n, protocolo, usuario) => {
    const { ds } = crearDs({ protocolo });
    const uc = new SubmitDeliverableUseCase(ds as any, crearStorage() as any);
    await expect(uc.execute(PROTOCOLO, HITO, dto, usuario)).rejects.toThrow(
      new NotFoundException(MSG_PROTOCOLO),
    );
  });

  it('hito de otro protocolo → 404 de hito (la consulta filtra por protocolo)', async () => {
    const { ds } = crearDs({ hito: null });
    const uc = new SubmitDeliverableUseCase(ds as any, crearStorage() as any);
    await expect(uc.execute(PROTOCOLO, HITO, dto, DUEÑO)).rejects.toThrow(
      new NotFoundException(MSG_HITO),
    );
    const consulta = ds.query.mock.calls.find((c) =>
      String(c[0]).includes('FROM seguimiento.agenda_entregables'),
    );
    expect(String(consulta?.[0])).toContain('protocolo_id = $2');
    expect(consulta?.[1]).toEqual([HITO, PROTOCOLO]);
  });

  it.each([
    [`protocols/${PROTOCOLO}/follow-up/43/${UUID}.pdf`, 'otro hito'],
    [`protocols/6/follow-up/${HITO}/${UUID}.pdf`, 'otro protocolo'],
    [`protocols/${PROTOCOLO}/requirements/r/${UUID}.pdf`, 'otra regla'],
  ])('clave de %s → 400 sin verificar el archivo', async (clave) => {
    const { ds } = crearDs();
    const storage = crearStorage();
    const uc = new SubmitDeliverableUseCase(ds as any, storage as any);
    await expect(
      uc.execute(PROTOCOLO, HITO, { claveArchivo: clave }, DUEÑO),
    ).rejects.toThrow(
      new BadRequestException(
        'La clave del archivo no corresponde a este hito.',
      ),
    );
    expect(storage.getMetadata).not.toHaveBeenCalled();
  });

  it('clave mal formada → 400', async () => {
    const { ds } = crearDs();
    const uc = new SubmitDeliverableUseCase(ds as any, crearStorage() as any);
    await expect(
      uc.execute(
        PROTOCOLO,
        HITO,
        { claveArchivo: `protocols/${PROTOCOLO}/follow-up/${HITO}/x.pdf` },
        DUEÑO,
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it.each([
    [
      'objeto inexistente',
      null,
      'El archivo no existe en el almacenamiento. Súbalo antes de registrarlo.',
      false,
    ],
    [
      'tipo no PDF',
      { contentType: 'image/png', bytes: PDF },
      'El archivo debe ser un PDF.',
      true,
    ],
    [
      'archivo vacío',
      { contentType: 'application/pdf', bytes: Buffer.alloc(0) },
      'El PDF debe pesar entre 1 byte y 10 MB.',
      true,
    ],
    [
      'cabecera distinta de %PDF-',
      { contentType: 'application/pdf', bytes: Buffer.from('<html>') },
      'El archivo no es un PDF válido.',
      true,
    ],
  ])('%s → 400', async (_n, objeto, mensaje, borra) => {
    const { ds } = crearDs();
    const storage = crearStorage(objeto);
    const uc = new SubmitDeliverableUseCase(ds as any, storage as any);
    await expect(uc.execute(PROTOCOLO, HITO, dto, DUEÑO)).rejects.toThrow(
      new BadRequestException(mensaje),
    );
    expect(ds.createQueryRunner).not.toHaveBeenCalled();
    if (borra) expect(storage.deleteFile).toHaveBeenCalledWith(CLAVE);
  });

  it('PDF de más de 10 MB → 400 y se borra', async () => {
    const { ds } = crearDs();
    const storage = crearStorage();
    storage.getMetadata.mockResolvedValue({
      contentType: 'application/pdf',
      contentLength: 10 * 1024 * 1024 + 1,
    });
    const uc = new SubmitDeliverableUseCase(ds as any, storage as any);
    await expect(uc.execute(PROTOCOLO, HITO, dto, DUEÑO)).rejects.toThrow(
      new BadRequestException('El PDF debe pesar entre 1 byte y 10 MB.'),
    );
    expect(storage.deleteFile).toHaveBeenCalledWith(CLAVE);
  });

  it('PDF de exactamente 10 MB → se acepta', async () => {
    const { ds } = crearDs();
    const storage = crearStorage();
    storage.getMetadata.mockResolvedValue({
      contentType: 'application/pdf',
      contentLength: 10 * 1024 * 1024,
    });
    const uc = new SubmitDeliverableUseCase(ds as any, storage as any);
    await expect(
      uc.execute(PROTOCOLO, HITO, dto, DUEÑO),
    ).resolves.toMatchObject({ estado: 'PRESENTADO' });
  });
});

describe('TSK-016-SG14 — RF-16.4: protocolo VENCIDO_SIN_RENOVACION (22) bloquea la subida', () => {
  const protocoloVencido = { investigador_principal_id: DUEÑO, estado_id: 22 };

  it('canUploadInProtocolStage: 22 → false; 17, null o undefined → true', () => {
    expect(canUploadInProtocolStage(22)).toBe(false);
    expect(canUploadInProtocolStage(17)).toBe(true);
    expect(canUploadInProtocolStage(null)).toBe(true);
    expect(canUploadInProtocolStage(undefined)).toBe(true);
  });

  it('upload-url con hito PENDIENTE y protocolo en 22 → 409 sin firmar URL', async () => {
    const { ds } = crearDs({ protocolo: protocoloVencido });
    const storage = crearStorage();
    const uc = new RequestDeliverableUploadUseCase(ds as any, storage as any);
    await expect(uc.execute(PROTOCOLO, HITO, DUEÑO)).rejects.toThrow(
      new ConflictException(MENSAJE_PROTOCOLO_VENCIDO_SIN_RENOVACION),
    );
    expect(storage.generateUploadUrl).not.toHaveBeenCalled();
  });

  it('submit con hito PENDIENTE y protocolo en 22 → 409 sin abrir transacción ni leer el PDF', async () => {
    const { ds } = crearDs({ protocolo: protocoloVencido });
    const storage = crearStorage();
    const uc = new SubmitDeliverableUseCase(ds as any, storage as any);
    await expect(
      uc.execute(PROTOCOLO, HITO, { claveArchivo: CLAVE }, DUEÑO),
    ).rejects.toThrow(
      new ConflictException(MENSAJE_PROTOCOLO_VENCIDO_SIN_RENOVACION),
    );
    expect(ds.createQueryRunner).not.toHaveBeenCalled();
    expect(storage.getMetadata).not.toHaveBeenCalled();
  });

  it('otro usuario con protocolo en 22 → sigue siendo 404 (no revela el estado)', async () => {
    const { ds } = crearDs({ protocolo: protocoloVencido });
    const uc = new RequestDeliverableUploadUseCase(
      ds as any,
      crearStorage() as any,
    );
    await expect(uc.execute(PROTOCOLO, HITO, 99)).rejects.toThrow(
      new NotFoundException(MSG_PROTOCOLO),
    );
  });
});
