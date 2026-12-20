import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { CartasFirmadasService } from './cartas-firmadas.service';
import { VersionSubsanacionService } from './version-subsanacion.service';
import { ResultadoResolucionService } from './resultado-resolucion.service';
import { GenerateScheduleUseCase } from '../../../follow-up/application/use-cases/generate-schedule.use-case';
import { ProtocolOrmEntity } from '../../../protocols/infrastructure/database/protocol.entity.orm';
import { ProtocolStatus } from '../../../protocols/domain/enums/protocol-status.enum';
import { IStorageService } from '../../../../shared/storage/domain/ports/storage.service.port';
import { IEmailServicePort } from '../../../notifications/domain/ports/email.service.port';
import { Permission } from '../../../../shared/enums/permission.enum';
import 'reflect-metadata';
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { RegistrarCartaFirmadaDto } from '../dtos/cartas-firmadas.dto';

/** TSK-015-N09 — pruebas unitarias de CartasFirmadasService (RF-17.2, RF-17.4, RF-17.7 v1.6.6). */

const CP = '6f1c2a4e-1b2c-4d5e-8f90-123456789abc';
const CLAVE_V1 = `protocols/5/resolutions/${CP}/v1/a.pdf`;
const CLAVE_V2 = `protocols/5/resolutions/${CP}/v2/b.pdf`;
const PDF = Buffer.from('%PDF-1.4 contenido', 'latin1');

type Sql = string;
type Fila = Record<string, unknown>;
type Handler = (sql: Sql, params: unknown[]) => unknown[];

/** DataSource falso: responde a cada consulta según un fragmento del SQL. */
function fakeDataSource(handler: Handler) {
  const query = jest.fn((sql: Sql, params: unknown[] = []) =>
    Promise.resolve(handler(sql, params)),
  );
  const qr = {
    connect: jest.fn().mockResolvedValue(undefined),
    startTransaction: jest.fn().mockResolvedValue(undefined),
    commitTransaction: jest.fn().mockResolvedValue(undefined),
    rollbackTransaction: jest.fn().mockResolvedValue(undefined),
    release: jest.fn().mockResolvedValue(undefined),
    query,
    manager: {
      findOneByOrFail: jest.fn().mockResolvedValue({ version: 1 }),
    },
  };
  return {
    ds: { query, createQueryRunner: () => qr } as unknown as DataSource,
    query,
    qr,
  };
}

function contexto(tipo: string | null, resultado: string | null): Handler {
  return (sql) => {
    if (sql.includes('FROM evaluacion.convocatoria_protocolos cp')) {
      return [
        {
          id: CP,
          protocolo_id: 5,
          version_id: 9,
          dictamen_resultado: resultado,
          investigador_principal_id: 1,
          tipo_codigo: tipo,
        },
      ];
    }
    if (sql.includes('FOR UPDATE') && sql.includes('dictamen_resultado')) {
      return [{ id: CP, dictamen_resultado: resultado }];
    }
    return [];
  };
}

function conCartas(maximo: number, vigente: boolean, base: Handler): Handler {
  return (sql, params) => {
    if (sql.includes('COALESCE(MAX(numero_version)')) return [{ maximo }];
    if (sql.includes('AND vigente FOR UPDATE')) {
      return vigente ? [{ id: 'vigente-1' }] : [];
    }
    if (sql.includes('SELECT * FROM resolucion.cartas_firmadas')) {
      return vigente
        ? [
            {
              id: 'vigente-1',
              convocatoria_protocolo_id: CP,
              protocolo_id: 5,
              version_id: 9,
              numero_version: maximo,
              resultado: 'APROBADO_DEFINITIVO',
              anexo_codigo: 'ANEXO_13',
              clave_archivo: CLAVE_V1,
              vigente: true,
              motivo_reemplazo: null,
              subido_por: 7,
              subido_en: new Date('2026-11-26T10:00:00Z'),
            },
          ]
        : [];
    }
    return base(sql, params);
  };
}

function almacenamiento(opts: {
  contentType?: string;
  contentLength?: number;
  cabecera?: string;
}) {
  return {
    generateUploadUrl: jest.fn().mockResolvedValue('https://upload.test/x'),
    getMetadata: jest.fn().mockResolvedValue({
      contentType: opts.contentType ?? 'application/pdf',
      contentLength: opts.contentLength ?? PDF.length,
    }),
    readRange: jest
      .fn()
      .mockResolvedValue(Buffer.from(opts.cabecera ?? '%PDF-', 'latin1')),
    deleteFile: jest.fn().mockResolvedValue(undefined),
    getDownloadUrl: jest.fn().mockResolvedValue('https://download.test/x'),
  };
}

function servicio(handler: Handler, storage = almacenamiento({})) {
  const { ds, query, qr } = fakeDataSource(handler);
  const email = { sendResolutionEmail: jest.fn().mockResolvedValue(undefined) };
  const vs = {
    crearSiguiente: jest.fn().mockResolvedValue(null),
    notifyOmitted: jest.fn().mockResolvedValue(undefined),
    notifyFloor: jest.fn().mockResolvedValue(undefined),
  };
  // TSK-016-SG03: caso de uso de la agenda de seguimiento (se prueba aparte).
  const agenda = {
    execute: jest.fn().mockResolvedValue({ status: 'SKIPPED_EXISTING' }),
  };
  const svc = new CartasFirmadasService(
    ds,
    storage as unknown as IStorageService,
    email as unknown as IEmailServicePort,
    { aplicar: jest.fn() },
    vs as unknown as VersionSubsanacionService,
    agenda as unknown as GenerateScheduleUseCase,
  );
  return { svc, storage, email, query, qr, vs, agenda };
}

interface Escenario {
  tipo: string | null;
  /** TSK-015-N27-6 (v1.6.9): estado y fecha de la convocatoria; por defecto PROGRAMADA y reunión pasada. */
  estado?: string;
  fecha?: Date | null;
  /** Número de otra convocatoria de la misma versión con carta (cualquier estado). */
  otraCarta?: string;
  /** Asignaciones de la versión (estado y resultado_id). Por defecto: 3 completadas con dictamen 1. */
  asignaciones?: Array<{ estado: number; resultado: number | null }>;
  /** Resultado de la carta vigente; undefined = sin carta vigente. */
  vigente?: string;
  /** Fila en resolucion.resoluciones para la versión (flujo legacy). */
  legacy?: boolean;
  maximo?: number;
  /** TSK-015-DT15: `nivel_riesgo_confirmado` del protocolo; por defecto true. */
  riesgo?: boolean;
}

const COMPLETADA = 7;
const POR_DEFECTO = [
  { estado: COMPLETADA, resultado: 1 },
  { estado: COMPLETADA, resultado: 1 },
  { estado: COMPLETADA, resultado: 1 },
];

/** Enruta el SQL de la subida según el escenario (TSK-015-N27-6). */
function escenario(e: Escenario): Handler {
  const asignaciones = e.asignaciones ?? POR_DEFECTO;
  return (sql, params) => {
    if (sql.includes('cs.convocatoria_protocolo_id <> $2')) {
      return e.otraCarta ? [{ numero_convocatoria: e.otraCarta }] : [];
    }
    if (sql.includes('FROM evaluacion.convocatoria_protocolos cp')) {
      return [
        {
          id: CP,
          protocolo_id: 5,
          version_id: 9,
          investigador_principal_id: 1,
          tipo_codigo: e.tipo,
          nivel_riesgo_confirmado: e.riesgo ?? true,
          convocatoria_estado: e.estado ?? 'PROGRAMADA',
          numero_convocatoria: 'CONV-2026-01',
          fecha_reunion: e.fecha === undefined ? PASADA_CARTA : e.fecha,
          ahora: AHORA_CARTA,
        },
      ];
    }
    if (sql.includes('COALESCE(MAX(numero_version)')) {
      return [{ maximo: e.maximo ?? 0 }];
    }
    if (sql.includes('FROM resolucion.resoluciones r')) {
      return e.legacy === true ? [{ tipo_resolucion_id: 1 }] : [];
    }
    if (sql.includes('SELECT resultado FROM resolucion.cartas_firmadas')) {
      return e.vigente === undefined ? [] : [{ resultado: e.vigente }];
    }
    if (sql.includes('AND vigente FOR UPDATE')) {
      return e.vigente === undefined ? [] : [{ id: 'vigente-1' }];
    }
    if (sql.includes('SELECT numero_version FROM public.versiones_protocolo')) {
      return [{ numero_version: 1 }];
    }
    if (sql.includes('SET vigente = false')) return [];
    if (sql.includes('INSERT INTO resolucion.cartas_firmadas')) {
      return [
        {
          id: 'nueva-1',
          convocatoria_protocolo_id: params[0],
          protocolo_id: params[1],
          version_id: params[2],
          numero_version: params[3],
          resultado: params[4],
          anexo_codigo: params[5],
          clave_archivo: params[6],
          vigente: true,
          motivo_reemplazo: params[7],
          subido_por: params[8],
          subido_en: new Date('2026-11-27T10:00:00Z'),
        },
      ];
    }
    if (sql.includes('FROM evaluacion.asignaciones_evaluacion a')) {
      return asignaciones.map((a) => ({
        estado_id: a.estado,
        resultado_id: a.resultado,
      }));
    }
    if (
      sql.includes('FOR UPDATE') &&
      sql.includes('evaluacion.convocatoria_protocolos')
    ) {
      return [{ id: CP }];
    }
    if (sql.includes('FOR UPDATE') && sql.includes('public.protocolos')) {
      return [{ id: 5 }];
    }
    // TSK-015-N28-4: catálogo para la solicitud AGREGAR de la prueba de M2.
    if (
      sql.includes('FROM catalogos.tipos_documento') &&
      sql.includes('WHERE id = $1')
    ) {
      return [
        {
          id: params[0],
          nombre: 'Documento de prueba',
          codigo_anexo: 'DOC_PRUEBA',
        },
      ];
    }
    return [];
  };
}

const CARTA_V1 = { claveArchivo: CLAVE_V1 };
/** TSK-015-N27-6 (RF-17.2 v1.6.9): reunión pasada por defecto y NOW() de la base del falso. */
const PASADA_CARTA = new Date('2026-11-20T15:00:00Z');
const AHORA_CARTA = new Date('2026-11-27T15:00:00Z');

describe('CartasFirmadasService (TSK-015-N09, TSK-015-N27-6)', () => {
  describe('upload-url: anexo derivado del resultado calculado o congelado (RF-17.1 v1.6.8, RF-17.2)', () => {
    it('IO, todos dictamen 1 → APROBADO_DEFINITIVO → ANEXO_13 y clave v1', async () => {
      const { svc, storage } = servicio(escenario({ tipo: 'IO' }));
      const r = await svc.solicitarSubida('conv', CP, {});
      expect(r.anexoCodigo).toBe('ANEXO_13');
      expect(r.numeroVersion).toBe(1);
      expect(r.claveArchivo).toMatch(
        new RegExp(`^protocols/5/resolutions/${CP}/v1/[0-9a-f-]+\\.pdf$`),
      );
      expect(storage.generateUploadUrl).toHaveBeenCalledWith(
        r.claveArchivo,
        'application/pdf',
        900,
      );
    });

    it('EC, todos dictamen 1 → ANEXO_14 (ensayo clínico)', async () => {
      const { svc } = servicio(escenario({ tipo: 'EC' }));
      await expect(svc.solicitarSubida('conv', CP, {})).resolves.toMatchObject({
        anexoCodigo: 'ANEXO_14',
      });
    });

    it('mezcla 3×1 + 1×3 → APROBADO_CON_CONDICION → ANEXO_15', async () => {
      const { svc } = servicio(
        escenario({
          tipo: 'IO',
          asignaciones: [
            { estado: COMPLETADA, resultado: 1 },
            { estado: COMPLETADA, resultado: 1 },
            { estado: COMPLETADA, resultado: 1 },
            { estado: COMPLETADA, resultado: 3 },
          ],
        }),
      );
      await expect(svc.solicitarSubida('conv', CP, {})).resolves.toMatchObject({
        anexoCodigo: 'ANEXO_15',
      });
    });

    it('todos dictamen 3 → NO_APROBADO → ANEXO_16', async () => {
      const { svc } = servicio(
        escenario({
          tipo: 'IO',
          asignaciones: [
            { estado: COMPLETADA, resultado: 3 },
            { estado: COMPLETADA, resultado: 3 },
          ],
        }),
      );
      await expect(svc.solicitarSubida('conv', CP, {})).resolves.toMatchObject({
        anexoCodigo: 'ANEXO_16',
      });
    });

    it('con carta vigente usa el resultado congelado (NO_APROBADO) aunque el cálculo dé APROBADO_DEFINITIVO', async () => {
      const { svc } = servicio(
        escenario({ tipo: 'IO', vigente: 'NO_APROBADO', maximo: 1 }),
      );
      await expect(svc.solicitarSubida('conv', CP, {})).resolves.toMatchObject({
        anexoCodigo: 'ANEXO_16',
        numeroVersion: 2,
      });
    });

    it('EX responde 409 (no pasa por el pleno)', async () => {
      const { svc } = servicio(escenario({ tipo: 'EX' }));
      await expect(svc.solicitarSubida('conv', CP, {})).rejects.toThrow(
        ConflictException,
      );
    });

    it('pendiente (una asignación activa sin completar) responde 409', async () => {
      const { svc } = servicio(
        escenario({
          tipo: 'IO',
          asignaciones: [
            { estado: COMPLETADA, resultado: 1 },
            { estado: 6, resultado: null },
          ],
        }),
      );
      await expect(svc.solicitarSubida('conv', CP, {})).rejects.toThrow(
        'pendientes de dictamen',
      );
    });

    it('protocolo resuelto con el flujo legacy (fila en resoluciones, sin carta) responde 409', async () => {
      const { svc } = servicio(escenario({ tipo: 'IO', legacy: true }));
      await expect(svc.solicitarSubida('conv', CP, {})).rejects.toThrow(
        'flujo anterior',
      );
    });

    it('sin asignaciones activas → pendiente (409)', async () => {
      const { svc } = servicio(escenario({ tipo: 'IO', asignaciones: [] }));
      await expect(svc.solicitarSubida('conv', CP, {})).rejects.toThrow(
        ConflictException,
      );
    });
  });

  describe('registro: primera carta congela, reemplazo no recalcula, bloqueo legacy (RF-17.1 v1.6.8, RF-17.4)', () => {
    it('primera carta: calcula bajo bloqueo, deriva el anexo, no escribe dictamen_* ni la convocatoria-protocolo', async () => {
      const { svc, qr } = servicio(
        escenario({
          tipo: 'IO',
          asignaciones: [
            { estado: COMPLETADA, resultado: 1 },
            { estado: COMPLETADA, resultado: 2 },
            { estado: COMPLETADA, resultado: 1 },
          ],
        }),
      );
      // TSK-015-N28-4: con APROBADO_CON_CONDICION la carta exige al menos una solicitud.
      const vista = await svc.registrar(
        'conv',
        CP,
        {
          ...CARTA_V1,
          solicitudes: [{ tipo: 'AGREGAR', tipoDocumentoId: 7 }],
        },
        7,
      );
      expect(vista.resultado).toBe('APROBADO_CON_CONDICION');
      expect(vista.anexoCodigo).toBe('ANEXO_15');
      const sqls = qr.query.mock.calls.map(([sql]) => String(sql));
      expect(
        sqls.some((s) =>
          /UPDATE\s+evaluacion\.convocatoria_protocolos/.test(s),
        ),
      ).toBe(false);
      expect(
        sqls.some(
          (s) =>
            s.includes('FROM evaluacion.asignaciones_evaluacion a') &&
            s.includes('FOR UPDATE OF a'),
        ),
      ).toBe(true);
    });

    it('reemplazo con motivo: usa el resultado congelado (NO_APROBADO) y no recalcula', async () => {
      const { svc, qr } = servicio(
        escenario({
          tipo: 'IO',
          vigente: 'NO_APROBADO',
          maximo: 1,
          asignaciones: [
            { estado: COMPLETADA, resultado: 1 },
            { estado: COMPLETADA, resultado: 1 },
          ],
        }),
      );
      const vista = await svc.registrar(
        'conv',
        CP,
        {
          claveArchivo: `protocols/5/resolutions/${CP}/v2/b.pdf`,
          motivoReemplazo: 'Corrección de la firma',
        },
        7,
      );
      expect(vista.resultado).toBe('NO_APROBADO');
      expect(vista.anexoCodigo).toBe('ANEXO_16');
      const sqls = qr.query.mock.calls.map(([sql]) => String(sql));
      expect(sqls.some((s) => s.includes('SET vigente = false'))).toBe(true);
      expect(
        sqls.some((s) => s.includes('FROM evaluacion.asignaciones_evaluacion')),
      ).toBe(false);
    });

    it('primera carta con flujo legacy responde 409 y no inserta', async () => {
      const { svc, qr } = servicio(escenario({ tipo: 'IO', legacy: true }));
      await expect(svc.registrar('conv', CP, CARTA_V1, 7)).rejects.toThrow(
        ConflictException,
      );
      const sqls = qr.query.mock.calls.map(([sql]) => String(sql));
      expect(
        sqls.some((s) => s.includes('INSERT INTO resolucion.cartas_firmadas')),
      ).toBe(false);
    });

    it('clave de una versión distinta de la esperada responde 409', async () => {
      // Máximo 0 → se espera v1, pero la clave es v2.
      const { svc, storage } = servicio(escenario({ tipo: 'IO' }));
      await expect(
        svc.registrar('conv', CP, { claveArchivo: CLAVE_V2 }, 7),
      ).rejects.toThrow(ConflictException);
      expect(storage.getMetadata).not.toHaveBeenCalled();
    });

    it('segunda versión sin motivo de reemplazo responde 400', async () => {
      const { svc } = servicio(
        escenario({ tipo: 'IO', vigente: 'APROBADO_DEFINITIVO', maximo: 1 }),
      );
      await expect(
        svc.registrar('conv', CP, { claveArchivo: CLAVE_V2 }, 7),
      ).rejects.toThrow(BadRequestException);
    });

    it('un objeto que no es application/pdf responde 400 y se borra', async () => {
      const storage = almacenamiento({ contentType: 'text/html' });
      const { svc } = servicio(escenario({ tipo: 'IO' }), storage);
      await expect(svc.registrar('conv', CP, CARTA_V1, 7)).rejects.toThrow(
        BadRequestException,
      );
      expect(storage.deleteFile).toHaveBeenCalledWith(CLAVE_V1);
    });

    it('un PDF de más de 10 MB responde 400 y se borra', async () => {
      const storage = almacenamiento({ contentLength: 10 * 1024 * 1024 + 1 });
      const { svc } = servicio(escenario({ tipo: 'IO' }), storage);
      await expect(svc.registrar('conv', CP, CARTA_V1, 7)).rejects.toThrow(
        BadRequestException,
      );
      expect(storage.deleteFile).toHaveBeenCalledWith(CLAVE_V1);
    });

    it('sin cabecera %PDF- responde 400 y se borra', async () => {
      const storage = almacenamiento({ cabecera: '<htm' });
      const { svc } = servicio(escenario({ tipo: 'IO' }), storage);
      await expect(svc.registrar('conv', CP, CARTA_V1, 7)).rejects.toThrow(
        BadRequestException,
      );
      expect(storage.deleteFile).toHaveBeenCalledWith(CLAVE_V1);
    });
  });

  describe('guardas v1.6.9: reunión realizada, cancelada y versión única (RF-17.2)', () => {
    it('reunión futura: upload-url y registro responden 409 sin llegar al storage', async () => {
      const storage = almacenamiento({});
      const { svc, qr } = servicio(
        escenario({ tipo: 'IO', fecha: new Date('2026-12-30T15:00:00Z') }),
        storage,
      );
      await expect(svc.solicitarSubida('conv', CP, {})).rejects.toThrow(
        'aún no se ha realizado',
      );
      await expect(svc.registrar('conv', CP, CARTA_V1, 7)).rejects.toThrow(
        ConflictException,
      );
      expect(storage.generateUploadUrl).not.toHaveBeenCalled();
      expect(storage.getMetadata).not.toHaveBeenCalled();
      expect(
        qr.query.mock.calls
          .map(([sql]) => String(sql))
          .some((q) => q.includes('INSERT INTO resolucion.cartas_firmadas')),
      ).toBe(false);
    });

    it('sin fecha de reunión responde 409', async () => {
      const { svc } = servicio(escenario({ tipo: 'IO', fecha: null }));
      await expect(svc.solicitarSubida('conv', CP, {})).rejects.toThrow(
        'aún no se ha realizado',
      );
    });

    it('convocatoria cancelada responde 409 aunque la fecha ya haya pasado', async () => {
      const { svc } = servicio(escenario({ tipo: 'IO', estado: 'CANCELADA' }));
      await expect(svc.solicitarSubida('conv', CP, {})).rejects.toThrow(
        'fue cancelada',
      );
      await expect(svc.registrar('conv', CP, CARTA_V1, 7)).rejects.toThrow(
        'fue cancelada',
      );
    });

    it('versión con carta en otra convocatoria: upload-url y registro responden 409 con el número', async () => {
      const { svc, qr } = servicio(
        escenario({ tipo: 'IO', otraCarta: 'CONV-2026-02' }),
      );
      await expect(svc.solicitarSubida('conv', CP, {})).rejects.toThrow(
        'ya tiene carta en la convocatoria CONV-2026-02',
      );
      await expect(svc.registrar('conv', CP, CARTA_V1, 7)).rejects.toThrow(
        'ya tiene carta en la convocatoria CONV-2026-02',
      );
      const sqls = qr.query.mock.calls.map(([sql]) => String(sql));
      expect(
        sqls.some((q) => q.includes('INSERT INTO resolucion.cartas_firmadas')),
      ).toBe(false);
    });

    it('registro bloquea la versión (FOR UPDATE) antes de comprobar la carta de otra convocatoria', async () => {
      const { svc, qr } = servicio(escenario({ tipo: 'IO' }));
      await svc.registrar('conv', CP, CARTA_V1, 7);
      const sqls = qr.query.mock.calls.map(([sql]) => String(sql));
      const iVersion = sqls.findIndex((q) =>
        q.includes('public.versiones_protocolo WHERE id = $1 FOR UPDATE'),
      );
      const iOtra = sqls.findIndex(
        (q, i) =>
          i > iVersion && q.includes('cs.convocatoria_protocolo_id <> $2'),
      );
      expect(iVersion).toBeGreaterThanOrEqual(0);
      expect(iOtra).toBeGreaterThan(iVersion);
    });
  });

  describe('TSK-015-DT15: riesgo designado antes de la carta (RF-12.4 a, RF-14.17)', () => {
    const SIN_RIESGO =
      'No se puede registrar la carta: el nivel de riesgo aún no ha sido designado.';

    it('DT15-U-04: upload-url sin riesgo designado → 409 con el mensaje, sin URL de subida', async () => {
      const { svc, storage } = servicio(
        escenario({ tipo: 'IO', riesgo: false }),
      );
      await expect(svc.solicitarSubida('conv', CP, {})).rejects.toThrow(
        new ConflictException(SIN_RIESGO),
      );
      expect(storage.generateUploadUrl).not.toHaveBeenCalled();
    });

    it('DT15-U-05: registro sin riesgo designado → 409 con el mensaje, sin abrir la transacción ni insertar', async () => {
      const { svc, storage, qr } = servicio(
        escenario({ tipo: 'IO', riesgo: false }),
      );
      await expect(svc.registrar('conv', CP, CARTA_V1, 7)).rejects.toThrow(
        new ConflictException(SIN_RIESGO),
      );
      expect(storage.getMetadata).not.toHaveBeenCalled();
      expect(qr.startTransaction).not.toHaveBeenCalled();
      const sqls = qr.query.mock.calls.map(([sql]) => String(sql));
      expect(
        sqls.some((s) => s.includes('INSERT INTO resolucion.cartas_firmadas')),
      ).toBe(false);
    });

    it('DT15-U-06: reemplazo sin riesgo designado → 409 (la guarda también cubre la carta vigente)', async () => {
      const { svc } = servicio(
        escenario({
          tipo: 'IO',
          riesgo: false,
          vigente: 'NO_APROBADO',
          maximo: 1,
        }),
      );
      await expect(
        svc.registrar(
          'conv',
          CP,
          {
            claveArchivo: `protocols/5/resolutions/${CP}/v2/b.pdf`,
            motivoReemplazo: 'Corrección de la firma',
          },
          7,
        ),
      ).rejects.toThrow(new ConflictException(SIN_RIESGO));
    });

    it('DT15-U-07: con riesgo designado, upload-url y registro siguen funcionando', async () => {
      const { svc } = servicio(escenario({ tipo: 'IO', riesgo: true }));
      await expect(svc.solicitarSubida('conv', CP, {})).resolves.toMatchObject({
        anexoCodigo: 'ANEXO_13',
      });
      const vista = await svc.registrar('conv', CP, CARTA_V1, 7);
      expect(vista).toMatchObject({
        resultado: 'APROBADO_DEFINITIVO',
        anexoCodigo: 'ANEXO_13',
      });
    });

    it('DT15-U-08: el contexto lee nivel_riesgo_confirmado del protocolo', async () => {
      const { svc, query } = servicio(escenario({ tipo: 'IO' }));
      await svc.solicitarSubida('conv', CP, {});
      const sqlContexto = query.mock.calls
        .map(([sql]) => String(sql))
        .find((s) => s.includes('FROM evaluacion.convocatoria_protocolos cp'));
      expect(sqlContexto).toContain('p.nivel_riesgo_confirmado');
    });
  });

  describe('lectura: vista según permisos (RF-17.7)', () => {
    it('el investigador principal ve la vigente sin subidoPor ni motivoReemplazo', async () => {
      const { svc } = servicio(
        conCartas(1, true, contexto('IO', 'APROBADO_DEFINITIVO')),
      );
      const vista = await svc.vigente('conv', CP, {
        id: 1,
        permissions: [],
      });
      expect(vista).not.toHaveProperty('subidoPor');
      expect(vista).not.toHaveProperty('motivoReemplazo');
      expect(vista.vigente).toBe(true);
    });

    it('el investigador recibe 404 en el historial', async () => {
      const { svc } = servicio(
        conCartas(1, true, contexto('IO', 'APROBADO_DEFINITIVO')),
      );
      await expect(
        svc.historial('conv', CP, { id: 1, permissions: [] }),
      ).rejects.toThrow(NotFoundException);
    });

    it('un lector sin relación con el protocolo recibe 404 en la vigente', async () => {
      const { svc } = servicio(
        conCartas(1, true, contexto('IO', 'APROBADO_DEFINITIVO')),
      );
      await expect(
        svc.vigente('conv', CP, { id: 99, permissions: [] }),
      ).rejects.toThrow(NotFoundException);
    });
  });
});

/** TSK-015-N25 / TSK-015-N27-7 — contextoProtocolo: acceso, visibilidad, estado del resultado y permisos (RF-17.1 v1.6.8, RF-17.4, RF-17.6). */
describe('CartasFirmadasService.contextoProtocolo (TSK-015-N25, TSK-015-N27-7)', () => {
  const PASADA = new Date('2026-11-20T15:00:00Z');
  /** TSK-015-N27-7 (RF-17.2 v1.6.9): NOW() de la base del falso del contexto. */
  const AHORA_CTX = new Date('2026-11-27T15:00:00Z');
  const CONV = '1d2e3f40-1111-4222-8333-444455556666';
  const INVESTIGADOR_PRINCIPAL = 1;
  const SECRETARIA = {
    id: 99,
    permissions: [Permission.RESOLUCION_CREAR, Permission.RESOLUCION_HISTORIAL],
  };
  const PRINCIPAL = { id: INVESTIGADOR_PRINCIPAL, permissions: [] as string[] };
  const AJENO = { id: 42, permissions: [] as string[] };
  const COMPLETADA = 7;
  const COMPLETADAS_DICTAMEN_1 = [
    { estado: COMPLETADA, resultado: 1 },
    { estado: COMPLETADA, resultado: 1 },
    { estado: COMPLETADA, resultado: 1 },
  ];

  function fila(over: Fila = {}): Fila {
    return {
      convocatoria_protocolo_id: CP,
      convocatoria_id: CONV,
      numero_convocatoria: 'CONV-2026-01',
      fecha_reunion: PASADA,
      convocatoria_estado: 'PROGRAMADA',
      ahora: AHORA_CTX,
      version_id: 9,
      dictamen_motivo: 'Motivo interno',
      dictamen_observaciones: 'Observación interna',
      numero_version: 1,
      tipo_codigo: 'IO',
      ...over,
    };
  }

  function carta(over: Fila = {}): Fila {
    return {
      convocatoria_protocolo_id: CP,
      numero_version: 1,
      anexo_codigo: 'ANEXO_13',
      resultado: 'APROBADO_DEFINITIVO',
      subido_en: new Date('2026-11-25T10:00:00Z'),
      clave_archivo: CLAVE_V1,
      numero_convocatoria: 'CONV-2026-01',
      ...over,
    };
  }

  interface OpcionesCtx {
    principal?: number | null;
    filas?: Fila[];
    cartas?: Fila[];
    asignaciones?: Array<{ estado: number; resultado: number | null }>;
    /** Fila de resolucion.resoluciones para la versión (flujo legacy). */
    legacy?: { tipoResolucionId: number | null } | null;
  }

  function ctx(opts: OpcionesCtx): Handler {
    return (sql) => {
      if (
        sql.includes('SELECT investigador_principal_id FROM public.protocolos')
      ) {
        return opts.principal === undefined
          ? []
          : [{ investigador_principal_id: opts.principal }];
      }
      if (sql.includes('LEFT JOIN catalogos.tipos_estudio')) {
        return opts.filas ?? [];
      }
      if (sql.includes('FROM evaluacion.asignaciones_evaluacion a')) {
        return (opts.asignaciones ?? COMPLETADAS_DICTAMEN_1).map((a) => ({
          estado_id: a.estado,
          resultado_id: a.resultado,
        }));
      }
      if (sql.includes('FROM resolucion.resoluciones r')) {
        return opts.legacy
          ? [{ tipo_resolucion_id: opts.legacy.tipoResolucionId }]
          : [];
      }
      if (sql.includes('FROM resolucion.cartas_firmadas')) {
        return opts.cartas ?? [];
      }
      return [];
    };
  }

  function contextoDe(
    opts: OpcionesCtx,
    lector: { id: number; permissions?: string[] },
  ) {
    const { svc } = servicio(ctx(opts));
    return svc.contextoProtocolo(5, lector);
  }

  it('404 «Protocolo no encontrado.» para un ajeno sin RESOLUCION_HISTORIAL', async () => {
    await expect(
      contextoDe({ principal: INVESTIGADOR_PRINCIPAL, filas: [fila()] }, AJENO),
    ).rejects.toThrow(new NotFoundException('Protocolo no encontrado.'));
  });

  it('404 para un protocolo inexistente', async () => {
    await expect(
      contextoDe({ principal: undefined, filas: [] }, SECRETARIA),
    ).rejects.toThrow(NotFoundException);
  });

  it('principal sin carta: estado CALCULADO pero sin resultado, anexo, motivo, observaciones ni resumen', async () => {
    const [item] = await contextoDe(
      { principal: INVESTIGADOR_PRINCIPAL, filas: [fila()], cartas: [] },
      PRINCIPAL,
    );
    expect(item.estadoResultado).toBe('CALCULADO');
    expect(item.resultado).toBeNull();
    expect(item.resultadoCalculado).toBeNull();
    expect(item.anexoEsperado).toBeNull();
    expect(item.cartaVigente).toBeNull();
    expect(item.resolucionAnterior).toBeNull();
    expect(item).not.toHaveProperty('motivo');
    expect(item).not.toHaveProperty('observaciones');
    expect(item).not.toHaveProperty('resumenDictamenes');
    expect(item).not.toHaveProperty('puedeRegistrarResultado');
    expect(item.versionEvaluada).toBe(1);
  });

  it('principal con carta vigente: ve el resultado congelado (no el calculado), anexo y cartaVigente sin subidoPor ni motivoReemplazo', async () => {
    const [item] = await contextoDe(
      {
        principal: INVESTIGADOR_PRINCIPAL,
        filas: [fila()],
        cartas: [carta({ resultado: 'NO_APROBADO', anexo_codigo: 'ANEXO_16' })],
        // Asignaciones coherentes con el congelado: todos dictamen 3 → NO_APROBADO.
        asignaciones: [
          { estado: COMPLETADA, resultado: 3 },
          { estado: COMPLETADA, resultado: 3 },
        ],
      },
      PRINCIPAL,
    );
    expect(item.estadoResultado).toBe('CONGELADO');
    expect(item.resultado).toBe('NO_APROBADO');
    expect(item.resultadoCalculado).toBe('NO_APROBADO');
    expect(item.anexoEsperado).toBe('ANEXO_16');
    expect(item.cartaVigente).toEqual({
      numeroVersion: 1,
      anexoCodigo: 'ANEXO_16',
      subidoEn: new Date('2026-11-25T10:00:00Z'),
      claveArchivo: CLAVE_V1,
    });
    expect(item).not.toHaveProperty('motivo');
    expect(item).not.toHaveProperty('observaciones');
    const json = JSON.stringify(item);
    expect(json).not.toContain('subidoPor');
    expect(json).not.toContain('motivoReemplazo');
    expect(json).not.toContain('resumenDictamenes');
  });

  it('RESOLUCION_HISTORIAL sin carta ve el calculado, motivo, observaciones y resumen por conteo', async () => {
    const [item] = await contextoDe(
      { principal: INVESTIGADOR_PRINCIPAL, filas: [fila()], cartas: [] },
      SECRETARIA,
    );
    expect(item.estadoResultado).toBe('CALCULADO');
    expect(item.resultado).toBe('APROBADO_DEFINITIVO');
    expect(item.resultadoCalculado).toBe('APROBADO_DEFINITIVO');
    expect(item.anexoEsperado).toBe('ANEXO_13');
    expect(item.motivo).toBe('Motivo interno');
    expect(item.observaciones).toBe('Observación interna');
    expect(item.resumenDictamenes).toEqual({
      aprobado: 3,
      conCondicion: 0,
      noAprobado: 0,
      pendientes: 0,
    });
    expect(item.cartaVigente).toBeNull();
  });

  it('el resumen cuenta dictámenes sin identidad de evaluadores (solo las cuatro claves)', async () => {
    const [item] = await contextoDe(
      {
        principal: INVESTIGADOR_PRINCIPAL,
        filas: [fila()],
        cartas: [],
        asignaciones: [
          { estado: COMPLETADA, resultado: 1 },
          { estado: COMPLETADA, resultado: 2 },
          { estado: COMPLETADA, resultado: 3 },
          { estado: COMPLETADA, resultado: 3 },
        ],
      },
      SECRETARIA,
    );
    expect(Object.keys(item.resumenDictamenes ?? {}).sort()).toEqual([
      'aprobado',
      'conCondicion',
      'noAprobado',
      'pendientes',
    ]);
    expect(item.resumenDictamenes).toEqual({
      aprobado: 1,
      conCondicion: 1,
      noAprobado: 2,
      pendientes: 0,
    });
    expect(item.resultado).toBe('APROBADO_CON_CONDICION');
    expect(item.anexoEsperado).toBe('ANEXO_15');
    expect(JSON.stringify(item)).not.toMatch(/evaluador|email|cedula/i);
  });

  it('asignación activa sin completar: PENDIENTE, sin resultado calculado y con pendientes contados', async () => {
    const [item] = await contextoDe(
      {
        principal: INVESTIGADOR_PRINCIPAL,
        filas: [fila()],
        cartas: [],
        asignaciones: [
          { estado: COMPLETADA, resultado: 1 },
          { estado: 6, resultado: null },
        ],
      },
      SECRETARIA,
    );
    expect(item.estadoResultado).toBe('PENDIENTE');
    expect(item.resultado).toBeNull();
    expect(item.resultadoCalculado).toBeNull();
    expect(item.anexoEsperado).toBeNull();
    expect(item.puedeSubirCarta).toBe(false);
    expect(item.resumenDictamenes?.pendientes).toBe(1);
  });

  it('flujo legacy (resolución anterior y sin carta): RESUELTO_LEGACY, resolucionAnterior y sin subida', async () => {
    const [item] = await contextoDe(
      {
        principal: INVESTIGADOR_PRINCIPAL,
        filas: [fila()],
        cartas: [],
        legacy: { tipoResolucionId: 1 },
      },
      SECRETARIA,
    );
    expect(item.estadoResultado).toBe('RESUELTO_LEGACY');
    expect(item.resolucionAnterior).toEqual({ tipoResolucionId: 1 });
    expect(item.resultado).toBeNull();
    expect(item.resultadoCalculado).toBeNull();
    expect(item.anexoEsperado).toBeNull();
    expect(item.puedeSubirCarta).toBe(false);
  });

  it('claveArchivo solo aparece dentro de cartaVigente', async () => {
    const [item] = await contextoDe(
      { principal: INVESTIGADOR_PRINCIPAL, filas: [fila()], cartas: [carta()] },
      SECRETARIA,
    );
    expect(item).not.toHaveProperty('claveArchivo');
    expect(item.cartaVigente?.claveArchivo).toBe(CLAVE_V1);
  });

  it('EX: anexoEsperado null y puedeSubirCarta false', async () => {
    const [item] = await contextoDe(
      {
        principal: INVESTIGADOR_PRINCIPAL,
        filas: [fila({ tipo_codigo: 'EX' })],
        cartas: [],
      },
      SECRETARIA,
    );
    expect(item.anexoEsperado).toBeNull();
    expect(item.puedeSubirCarta).toBe(false);
    expect(item).not.toHaveProperty('puedeRegistrarResultado');
  });

  it('puedeSubirCarta exige RESOLUCION_CREAR, resultado calculado y reunión realizada (RF-17.2 v1.6.9)', async () => {
    const [conFechaFutura] = await contextoDe(
      {
        principal: INVESTIGADOR_PRINCIPAL,
        filas: [fila({ fecha_reunion: new Date('2026-12-30T15:00:00Z') })],
        cartas: [],
      },
      SECRETARIA,
    );
    expect(conFechaFutura.puedeSubirCarta).toBe(false);
    expect(conFechaFutura.estadoResultado).toBe('CALCULADO');
    const [conFechaPasada] = await contextoDe(
      { principal: INVESTIGADOR_PRINCIPAL, filas: [fila()], cartas: [] },
      SECRETARIA,
    );
    expect(conFechaPasada.puedeSubirCarta).toBe(true);
    const [sinCrear] = await contextoDe(
      { principal: INVESTIGADOR_PRINCIPAL, filas: [fila()], cartas: [] },
      { id: 99, permissions: [Permission.RESOLUCION_HISTORIAL] },
    );
    expect(sinCrear.puedeSubirCarta).toBe(false);
  });

  it('versión con carta en otra convocatoria: CONGELADO, resueltoEnConvocatoria y sin subida (RF-17.2 v1.6.9)', async () => {
    const [item] = await contextoDe(
      {
        principal: INVESTIGADOR_PRINCIPAL,
        filas: [fila()],
        cartas: [
          carta({
            convocatoria_protocolo_id: 'OTRA-CP',
            version_id: 9,
            numero_convocatoria: 'CONV-2026-02',
          }),
        ],
      },
      SECRETARIA,
    );
    expect(item.estadoResultado).toBe('CONGELADO');
    expect(item.resueltoEnConvocatoria).toBe('CONV-2026-02');
    expect(item.puedeSubirCarta).toBe(false);
  });

  it('sin carta de la versión: resueltoEnConvocatoria es null', async () => {
    const [item] = await contextoDe(
      { principal: INVESTIGADOR_PRINCIPAL, filas: [fila()], cartas: [] },
      SECRETARIA,
    );
    expect(item.resueltoEnConvocatoria).toBeNull();
  });

  it('principal con RESOLUCION_CREAR sin HISTORIAL: puede subir aunque no vea el resultado', async () => {
    const [item] = await contextoDe(
      { principal: INVESTIGADOR_PRINCIPAL, filas: [fila()], cartas: [] },
      {
        id: INVESTIGADOR_PRINCIPAL,
        permissions: [Permission.RESOLUCION_CREAR],
      },
    );
    expect(item.resultado).toBeNull();
    expect(item.anexoEsperado).toBeNull();
    expect(item.puedeSubirCarta).toBe(true);
  });

  it('el principal sin permisos no recibe puedeSubirCarta ni resumen', async () => {
    const [item] = await contextoDe(
      { principal: INVESTIGADOR_PRINCIPAL, filas: [fila()], cartas: [] },
      PRINCIPAL,
    );
    expect(item.puedeSubirCarta).toBe(false);
    expect(item).not.toHaveProperty('resumenDictamenes');
  });
});

/** TSK-015-N28-4 (RF-14.3, RF-14.4 v1.7.4): solicitudes de M2, guardas y listbox. */
const CONDICION_IO = {
  tipo: 'IO',
  asignaciones: [
    { estado: COMPLETADA, resultado: 1 },
    { estado: COMPLETADA, resultado: 2 },
    { estado: COMPLETADA, resultado: 1 },
  ],
};
const DEFINITIVO_IO = { tipo: 'IO' };
const NO_APROBADO_IO = {
  tipo: 'IO',
  asignaciones: [
    { estado: COMPLETADA, resultado: 3 },
    { estado: COMPLETADA, resultado: 3 },
    { estado: COMPLETADA, resultado: 3 },
  ],
};

interface OpcionesFalsas {
  catalogo?: Fila | null;
  requisitoClave?: string | null;
  presente?: boolean;
  /** Si se indica, la inserción de la carta lanza este error. */
  errorCarta?: Error;
}

/** Enruta las consultas de solicitudes sobre el escenario base (catálogo, fila a corregir, clave presente). */
function conSolicitudes(base: Handler, opts: OpcionesFalsas): Handler {
  return (sql, params) => {
    if (
      opts.errorCarta &&
      sql.includes('INSERT INTO resolucion.cartas_firmadas')
    ) {
      throw opts.errorCarta;
    }
    if (
      sql.includes('FROM catalogos.tipos_documento') &&
      sql.includes('WHERE id = $1')
    ) {
      if (opts.catalogo === null) return [];
      return [
        opts.catalogo ?? {
          id: params[0],
          nombre: 'Documento de prueba',
          codigo_anexo: 'DOC_PRUEBA',
        },
      ];
    }
    if (sql.includes('AS clave') && sql.includes('WHERE id = $1')) {
      return opts.requisitoClave === null
        ? []
        : [{ clave: opts.requisitoClave ?? 'REQ_A' }];
    }
    if (sql.includes('SELECT 1 FROM public.protocolo_requisitos')) {
      return opts.presente ? [{ '?column?': 1 }] : [];
    }
    return base(sql, params);
  };
}

describe('CartasFirmadasService — solicitudes de M2 (TSK-015-N28-4)', () => {
  it('resultado distinto de APROBADO_CON_CONDICION con solicitudes → 409; no inserta la carta ni crea la v2.0', async () => {
    const { svc, qr, vs } = servicio(
      conSolicitudes(escenario(DEFINITIVO_IO), {}),
    );
    await expect(
      svc.registrar(
        'conv',
        CP,
        {
          ...CARTA_V1,
          solicitudes: [{ tipo: 'AGREGAR', tipoDocumentoId: 7 }],
        },
        7,
      ),
    ).rejects.toThrow('solo se aceptan cuando la carta tiene resultado');
    const sqls = qr.query.mock.calls.map(([sql]) => String(sql));
    expect(
      sqls.some((s) => s.includes('INSERT INTO resolucion.cartas_firmadas')),
    ).toBe(false);
    expect(vs.crearSiguiente).not.toHaveBeenCalled();
    expect(qr.rollbackTransaction).toHaveBeenCalled();
    expect(qr.commitTransaction).not.toHaveBeenCalled();
  });

  it('NO_APROBADO con solicitudes → 409 y no crea la v2.0', async () => {
    const { svc, vs } = servicio(conSolicitudes(escenario(NO_APROBADO_IO), {}));
    await expect(
      svc.registrar(
        'conv',
        CP,
        {
          ...CARTA_V1,
          solicitudes: [{ tipo: 'CORREGIR', requisitoId: 3 }],
        },
        7,
      ),
    ).rejects.toThrow(ConflictException);
    expect(vs.crearSiguiente).not.toHaveBeenCalled();
  });

  it('APROBADO_CON_CONDICION sin solicitudes → 409 y no inserta la carta', async () => {
    const { svc, qr, vs } = servicio(
      conSolicitudes(escenario(CONDICION_IO), {}),
    );
    await expect(svc.registrar('conv', CP, CARTA_V1, 7)).rejects.toThrow(
      'al menos 1 solicitud',
    );
    const sqls = qr.query.mock.calls.map(([sql]) => String(sql));
    expect(
      sqls.some((s) => s.includes('INSERT INTO resolucion.cartas_firmadas')),
    ).toBe(false);
    expect(vs.crearSiguiente).not.toHaveBeenCalled();
    expect(qr.commitTransaction).not.toHaveBeenCalled();
  });

  it('CORREGIR válido: pasa a la v2.0 la clave de la fila de la versión evaluada', async () => {
    const { svc, vs } = servicio(
      conSolicitudes(escenario(CONDICION_IO), { requisitoClave: 'REQ_A' }),
    );
    await svc.registrar(
      'conv',
      CP,
      {
        ...CARTA_V1,
        solicitudes: [{ tipo: 'CORREGIR', requisitoId: 3 }],
      },
      7,
    );
    expect(vs.crearSiguiente).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        solicitudes: [{ tipo: 'CORREGIR', clave: 'REQ_A' }],
      }),
    );
  });

  it('AGREGAR válido: pasa a la v2.0 el código de catálogo y el nombre', async () => {
    const { svc, vs } = servicio(conSolicitudes(escenario(CONDICION_IO), {}));
    await svc.registrar(
      'conv',
      CP,
      {
        ...CARTA_V1,
        solicitudes: [{ tipo: 'AGREGAR', tipoDocumentoId: 7 }],
      },
      7,
    );
    expect(vs.crearSiguiente).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        solicitudes: [
          {
            tipo: 'AGREGAR',
            codigo: 'DOC_PRUEBA',
            nombre: 'Documento de prueba',
          },
        ],
      }),
    );
  });

  it('AGREGAR de un documento que ya está en la versión → 409 explícito', async () => {
    const { svc, vs } = servicio(
      conSolicitudes(escenario(CONDICION_IO), { presente: true }),
    );
    await expect(
      svc.registrar(
        'conv',
        CP,
        {
          ...CARTA_V1,
          solicitudes: [{ tipo: 'AGREGAR', tipoDocumentoId: 7 }],
        },
        7,
      ),
    ).rejects.toThrow('ya forma parte de la versión');
    expect(vs.crearSiguiente).not.toHaveBeenCalled();
  });

  it('AGREGAR de un anexo de la carta → 400', async () => {
    const { svc } = servicio(
      conSolicitudes(escenario(CONDICION_IO), {
        catalogo: { id: 102, nombre: 'Anexo 15', codigo_anexo: 'ANEXO_15' },
      }),
    );
    await expect(
      svc.registrar(
        'conv',
        CP,
        {
          ...CARTA_V1,
          solicitudes: [{ tipo: 'AGREGAR', tipoDocumentoId: 102 }],
        },
        7,
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('AGREGAR de un tipo de documento inexistente o eliminado → 400', async () => {
    const { svc } = servicio(
      conSolicitudes(escenario(CONDICION_IO), { catalogo: null }),
    );
    await expect(
      svc.registrar(
        'conv',
        CP,
        {
          ...CARTA_V1,
          solicitudes: [{ tipo: 'AGREGAR', tipoDocumentoId: 999 }],
        },
        7,
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('CORREGIR de una fila que no pertenece a la versión evaluada → 409', async () => {
    const { svc, vs } = servicio(
      conSolicitudes(escenario(CONDICION_IO), { requisitoClave: null }),
    );
    await expect(
      svc.registrar(
        'conv',
        CP,
        {
          ...CARTA_V1,
          solicitudes: [{ tipo: 'CORREGIR', requisitoId: 999 }],
        },
        7,
      ),
    ).rejects.toThrow('no pertenece a la versión evaluada');
    expect(vs.crearSiguiente).not.toHaveBeenCalled();
  });

  it('la misma solicitud dos veces → 409', async () => {
    const { svc } = servicio(conSolicitudes(escenario(CONDICION_IO), {}));
    await expect(
      svc.registrar(
        'conv',
        CP,
        {
          ...CARTA_V1,
          solicitudes: [
            { tipo: 'AGREGAR', tipoDocumentoId: 7 },
            { tipo: 'AGREGAR', tipoDocumentoId: 7 },
          ],
        },
        7,
      ),
    ).rejects.toThrow('más de una vez');
  });

  it('CORREGIR con tipoDocumentoId o AGREGAR con requisitoId → 400', async () => {
    const { svc } = servicio(conSolicitudes(escenario(CONDICION_IO), {}));
    await expect(
      svc.registrar(
        'conv',
        CP,
        {
          ...CARTA_V1,
          solicitudes: [
            { tipo: 'CORREGIR', requisitoId: 3, tipoDocumentoId: 7 },
          ],
        },
        7,
      ),
    ).rejects.toThrow(BadRequestException);
    await expect(
      svc.registrar(
        'conv',
        CP,
        {
          ...CARTA_V1,
          solicitudes: [
            { tipo: 'AGREGAR', tipoDocumentoId: 7, requisitoId: 3 },
          ],
        },
        7,
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('un error en la v2.0 revierte la transacción: sin commit y con el error original', async () => {
    const { svc, qr, vs } = servicio(
      conSolicitudes(escenario(CONDICION_IO), {}),
    );
    vs.crearSiguiente.mockRejectedValueOnce(new Error('fallo de la v2.0'));
    await expect(
      svc.registrar(
        'conv',
        CP,
        {
          ...CARTA_V1,
          solicitudes: [{ tipo: 'AGREGAR', tipoDocumentoId: 7 }],
        },
        7,
      ),
    ).rejects.toThrow('fallo de la v2.0');
    expect(qr.rollbackTransaction).toHaveBeenCalled();
    expect(qr.commitTransaction).not.toHaveBeenCalled();
  });

  it('un 23505 de otra restricción (no de la carta) se relanza sin el mensaje de carta registrada', async () => {
    const { svc, vs } = servicio(conSolicitudes(escenario(CONDICION_IO), {}));
    const error = Object.assign(new Error('duplicate key'), {
      code: '23505',
      constraint: 'uq_protocolo_requisitos_version_clave',
    });
    vs.crearSiguiente.mockRejectedValueOnce(error);
    await expect(
      svc.registrar(
        'conv',
        CP,
        {
          ...CARTA_V1,
          solicitudes: [{ tipo: 'AGREGAR', tipoDocumentoId: 7 }],
        },
        7,
      ),
    ).rejects.toBe(error);
  });

  it('un 23505 de la restricción única de la carta sí responde «ya fue registrada» (409)', async () => {
    const error = Object.assign(new Error('duplicate key'), {
      code: '23505',
      constraint: 'uq_cartas_firmadas_version',
    });
    const { svc } = servicio(
      conSolicitudes(escenario(CONDICION_IO), { errorCarta: error }),
    );
    await expect(
      svc.registrar(
        'conv',
        CP,
        {
          ...CARTA_V1,
          solicitudes: [{ tipo: 'AGREGAR', tipoDocumentoId: 7 }],
        },
        7,
      ),
    ).rejects.toThrow('ya fue registrada por otra operación concurrente');
  });

  it('listbox: CORREGIR desde la versión evaluada; AGREGAR excluye anexos de carta y claves presentes', async () => {
    const catalogoFilas = [
      { id: 1, nombre: 'Documento A', codigo_anexo: 'DOC_A' },
      { id: 100, nombre: 'Anexo 13', codigo_anexo: 'ANEXO_13' },
      { id: 2, nombre: 'Documento B', codigo_anexo: null },
    ];
    const base = escenario(CONDICION_IO);
    const handler: Handler = (sql, params) => {
      if (
        sql.includes('FROM public.protocolo_requisitos') &&
        sql.includes('AS clave')
      ) {
        return [
          { id: 9, codigo: 'DOC_A', nombre: 'Documento A', clave: 'DOC_A' },
        ];
      }
      if (
        sql.includes('FROM catalogos.tipos_documento') &&
        sql.includes('ORDER BY nombre')
      ) {
        return catalogoFilas;
      }
      return base(sql, params);
    };
    const { svc } = servicio(handler);
    const opciones = await svc.opcionesSolicitud('conv', CP);
    expect(opciones.corregir).toEqual([
      { id: 9, codigo: 'DOC_A', nombre: 'Documento A' },
    ]);
    expect(opciones.agregar).toEqual([
      { id: 2, codigo: 'REQ_2', nombre: 'Documento B' },
    ]);
    // Orden del catálogo (nombre): «Documento A» antes que «Anexo 13».
    expect(opciones.excluidos).toEqual([
      { codigo: 'DOC_A', motivo: 'YA_PRESENTE' },
      { codigo: 'ANEXO_13', motivo: 'ANEXO_CARTA' },
    ]);
  });
});

describe('CartasFirmadasService — aviso de evaluadores omitidos (TSK-015-N28-6a)', () => {
  const omitidos = [{ evaluatorId: 9, reason: 'USUARIO_INACTIVO' }];
  const carta = {
    ...CARTA_V1,
    solicitudes: [{ tipo: 'AGREGAR' as const, tipoDocumentoId: 7 }],
  };

  function preparado() {
    const piezas = servicio(conSolicitudes(escenario(CONDICION_IO), {}));
    piezas.qr.manager.findOneByOrFail.mockResolvedValue({
      version: 1,
      ceishCode: 'CEISH-ZZ-001',
    });
    piezas.vs.crearSiguiente.mockResolvedValue({
      omitted: omitidos,
      versionNumber: 2,
      inheritedCount: 3,
    });
    return piezas;
  }

  it('avisa después del commit, con el protocolo y los omitidos', async () => {
    const { svc, qr, vs } = preparado();

    await svc.registrar('conv', CP, carta, 7);

    expect(vs.notifyOmitted).toHaveBeenCalledWith(
      { protocolId: 5, protocolCode: 'CEISH-ZZ-001' },
      omitidos,
    );
    expect(vs.notifyOmitted.mock.invocationCallOrder[0]).toBeGreaterThan(
      qr.commitTransaction.mock.invocationCallOrder[0],
    );
  });

  it('si el commit falla no avisa', async () => {
    const { svc, qr, vs } = preparado();
    qr.commitTransaction.mockRejectedValueOnce(new Error('fallo del commit'));

    await expect(svc.registrar('conv', CP, carta, 7)).rejects.toThrow(
      'fallo del commit',
    );
    expect(qr.rollbackTransaction).toHaveBeenCalled();
    expect(vs.notifyOmitted).not.toHaveBeenCalled();
    expect(vs.notifyFloor).not.toHaveBeenCalled();
  });

  it('si la creación de la v2.0 revierte no avisa', async () => {
    const { svc, vs } = preparado();
    vs.crearSiguiente.mockRejectedValueOnce(new Error('fallo de la v2.0'));

    await expect(svc.registrar('conv', CP, carta, 7)).rejects.toThrow(
      'fallo de la v2.0',
    );
    expect(vs.notifyOmitted).not.toHaveBeenCalled();
    expect(vs.notifyFloor).not.toHaveBeenCalled();
  });

  describe('aviso del piso (TSK-015-N28-6c-3b)', () => {
    it.each([
      [0, 'sin heredados'],
      [1, 'con 1 heredado'],
      [2, 'con 2 heredados (el propio método no avisa)'],
    ])(
      'llama al piso tras el commit con la cuenta, %i (%s)',
      async (inheritedCount) => {
        const { svc, qr, vs } = preparado();
        vs.crearSiguiente.mockResolvedValue({
          omitted: [],
          versionNumber: 2,
          inheritedCount,
        });

        await svc.registrar('conv', CP, carta, 7);

        expect(vs.notifyFloor).toHaveBeenCalledWith(
          { protocolId: 5, protocolCode: 'CEISH-ZZ-001' },
          2,
          inheritedCount,
        );
        expect(vs.notifyFloor.mock.invocationCallOrder[0]).toBeGreaterThan(
          qr.commitTransaction.mock.invocationCallOrder[0],
        );
      },
    );

    it('sin versión creada (herencia nula) no llama al piso', async () => {
      const { svc, vs } = preparado();
      vs.crearSiguiente.mockResolvedValue(null);

      await svc.registrar('conv', CP, carta, 7);

      expect(vs.notifyFloor).not.toHaveBeenCalled();
    });
  });
});

/** TSK-016-SG01 (RF-15.1 v1.7.28): periodicidad de seguimiento en la carta de aprobación. */
describe('CartasFirmadasService — periodicidad de seguimiento (TSK-016-SG01)', () => {
  const MENSAJE_SOLO_DEFINITIVO =
    'La periodicidad solo aplica a la carta de aprobación definitiva.';

  /** Puente: simula la fila de resoluciones de la versión (reemplazo) y captura sus escrituras. */
  function conPuente(base: Handler, existente: boolean): Handler {
    return (sql, params) => {
      if (
        sql.includes('FROM resolucion.resoluciones WHERE version_id = $1') &&
        sql.includes('FOR UPDATE')
      ) {
        return existente ? [{ id: 44 }] : [];
      }
      return base(sql, params);
    };
  }

  function escrituraPuente(query: jest.Mock): {
    sql: string;
    params: unknown[];
  } {
    const llamada = query.mock.calls.find(([sql]) =>
      /(INSERT INTO|UPDATE)\s+resolucion\.resoluciones/.test(String(sql)),
    ) as [string, unknown[]] | undefined;
    if (!llamada) throw new Error('sin escritura en resolucion.resoluciones');
    return { sql: llamada[0], params: llamada[1] };
  }

  const REEMPLAZO = {
    claveArchivo: CLAVE_V2,
    motivoReemplazo: 'Corrección de la periodicidad',
  };

  it('SG01-U-01: aprobado definitivo con 90 → la resolución se inserta con 90', async () => {
    const { svc, qr } = servicio(conPuente(escenario(DEFINITIVO_IO), false));
    const vista = await svc.registrar(
      'conv',
      CP,
      { ...CARTA_V1, followUpPeriodDays: 90 },
      7,
    );
    expect(vista.resultado).toBe('APROBADO_DEFINITIVO');
    const { sql, params } = escrituraPuente(qr.query);
    expect(sql).toContain('INSERT INTO resolucion.resoluciones');
    expect(sql).toMatch(/VALUES \(\$1, \$2, \$3, \$4, 1, \$5, \$6, \$7\)/);
    expect(params).toEqual([5, 9, 1, null, 90, null, 7]);
    expect(qr.commitTransaction).toHaveBeenCalled();
  });

  it('SG01-U-02: aprobado definitivo sin el campo → periodo_seguimiento_dias NULL', async () => {
    const { svc, qr } = servicio(conPuente(escenario(DEFINITIVO_IO), false));
    await svc.registrar('conv', CP, CARTA_V1, 7);
    const { sql, params } = escrituraPuente(qr.query);
    expect(sql).toContain('INSERT INTO resolucion.resoluciones');
    expect(params[4]).toBeNull();
  });

  it('SG01-U-03: valor no permitido (366) → 400 con el mensaje; 30, 90, 180 y 365 se aceptan', async () => {
    const errores = await validate(
      plainToInstance(RegistrarCartaFirmadaDto, {
        claveArchivo: CLAVE_V1,
        followUpPeriodDays: 366,
      }),
    );
    const error = errores.find((e) => e.property === 'followUpPeriodDays');
    expect(Object.values(error?.constraints ?? {})).toEqual([
      'La frecuencia debe ser un número entero de días entre 1 y 365.',
    ]);
    for (const dias of [30, 90, 180, 365]) {
      const ok = await validate(
        plainToInstance(RegistrarCartaFirmadaDto, {
          claveArchivo: CLAVE_V1,
          followUpPeriodDays: dias,
        }),
      );
      expect(ok).toEqual([]);
    }
  });

  it('SG01-U-04: con condición y el campo → 400; no inserta la carta ni crea la v2.0', async () => {
    const { svc, qr, vs } = servicio(
      conSolicitudes(conPuente(escenario(CONDICION_IO), false), {}),
    );
    const promesa = svc.registrar(
      'conv',
      CP,
      {
        ...CARTA_V1,
        followUpPeriodDays: 180,
        solicitudes: [{ tipo: 'AGREGAR', tipoDocumentoId: 7 }],
      },
      7,
    );
    await expect(promesa).rejects.toThrow(BadRequestException);
    await expect(promesa).rejects.toThrow(MENSAJE_SOLO_DEFINITIVO);
    const sqls = qr.query.mock.calls.map(([sql]) => String(sql));
    expect(
      sqls.some((s) => s.includes('INSERT INTO resolucion.cartas_firmadas')),
    ).toBe(false);
    expect(vs.crearSiguiente).not.toHaveBeenCalled();
    expect(qr.commitTransaction).not.toHaveBeenCalled();
    expect(qr.rollbackTransaction).toHaveBeenCalled();
  });

  it('SG01-U-05: no aprobado con el campo → 400; no inserta la carta', async () => {
    const { svc, qr } = servicio(conPuente(escenario(NO_APROBADO_IO), false));
    const promesa = svc.registrar(
      'conv',
      CP,
      { ...CARTA_V1, followUpPeriodDays: 365 },
      7,
    );
    await expect(promesa).rejects.toThrow(BadRequestException);
    await expect(promesa).rejects.toThrow(MENSAJE_SOLO_DEFINITIVO);
    const sqls = qr.query.mock.calls.map(([sql]) => String(sql));
    expect(
      sqls.some((s) => s.includes('INSERT INTO resolucion.cartas_firmadas')),
    ).toBe(false);
    expect(qr.commitTransaction).not.toHaveBeenCalled();
  });

  it('SG01-U-06: reemplazo con valor nuevo → el UPDATE escribe el valor nuevo', async () => {
    const { svc, qr } = servicio(
      conPuente(
        escenario({ tipo: 'IO', vigente: 'APROBADO_DEFINITIVO', maximo: 1 }),
        true,
      ),
    );
    await svc.registrar(
      'conv',
      CP,
      { ...REEMPLAZO, followUpPeriodDays: 365 },
      7,
    );
    const { sql, params } = escrituraPuente(qr.query);
    expect(sql).toContain('UPDATE resolucion.resoluciones');
    expect(sql).toContain(
      'periodo_seguimiento_dias = COALESCE($4::int, periodo_seguimiento_dias)',
    );
    expect(params).toEqual([44, 1, null, 365, null]);
  });

  it('SG01-U-07: reemplazo sin valor → el UPDATE conserva el periodo anterior (COALESCE con NULL)', async () => {
    const { svc, qr } = servicio(
      conPuente(
        escenario({ tipo: 'IO', vigente: 'APROBADO_DEFINITIVO', maximo: 1 }),
        true,
      ),
    );
    await svc.registrar('conv', CP, REEMPLAZO, 7);
    const { sql, params } = escrituraPuente(qr.query);
    expect(sql).toContain('UPDATE resolucion.resoluciones');
    expect(sql).toContain(
      'periodo_seguimiento_dias = COALESCE($4::int, periodo_seguimiento_dias)',
    );
    expect(sql).not.toContain('periodo_seguimiento_dias = NULL');
    expect(params).toEqual([44, 1, null, null, null]);
  });

  it('SG03c-U-01: projectDurationMonths fuera de rango (<3 o >120) → error de validación', async () => {
    for (const meses of [2, 121]) {
      const errores = await validate(
        plainToInstance(RegistrarCartaFirmadaDto, {
          claveArchivo: CLAVE_V1,
          projectDurationMonths: meses,
        }),
      );
      expect(errores.some((e) => e.property === 'projectDurationMonths')).toBe(
        true,
      );
    }
    const ok = await validate(
      plainToInstance(RegistrarCartaFirmadaDto, {
        claveArchivo: CLAVE_V1,
        projectDurationMonths: 8,
      }),
    );
    expect(ok).toEqual([]);
  });

  it('SG03c-U-02: projectDurationMonths en carta NO APROBADO_DEFINITIVO → 400', async () => {
    const { svc, qr } = servicio(escenario(NO_APROBADO_IO));
    await expect(
      svc.registrar('conv', CP, { ...CARTA_V1, projectDurationMonths: 8 }, 7),
    ).rejects.toThrow(
      'La periodicidad solo aplica a la carta de aprobación definitiva.',
    );
    expect(qr.rollbackTransaction).toHaveBeenCalled();
  });

  it('SG03c-U-03: projectDurationMonths se persiste en INSERT de resoluciones', async () => {
    const { svc, qr } = servicio(conPuente(escenario(DEFINITIVO_IO), false));
    await svc.registrar(
      'conv',
      CP,
      { ...CARTA_V1, projectDurationMonths: 8 },
      7,
    );
    const { params } = escrituraPuente(qr.query);
    expect(params).toEqual([5, 9, 1, null, null, 8, 7]);
  });
});

describe('CartasFirmadasService — agenda de seguimiento (TSK-016-SG03)', () => {
  it('SG03-U-01: aprobado definitivo → genera la agenda con el QueryRunner antes del commit', async () => {
    const { svc, qr, agenda } = servicio(escenario(DEFINITIVO_IO));
    await svc.registrar('conv', CP, CARTA_V1, 7);
    expect(agenda.execute).toHaveBeenCalledTimes(1);
    expect(agenda.execute).toHaveBeenCalledWith(qr, {
      protocolId: 5,
      versionId: 9,
    });
    const [ordenAgenda] = agenda.execute.mock.invocationCallOrder;
    const [ordenCommit] = qr.commitTransaction.mock.invocationCallOrder;
    expect(ordenAgenda).toBeLessThan(ordenCommit);
  });

  it('SG03-U-02: con condición o no aprobado → no genera agenda', async () => {
    const condicion = servicio(conSolicitudes(escenario(CONDICION_IO), {}));
    await condicion.svc.registrar(
      'conv',
      CP,
      { ...CARTA_V1, solicitudes: [{ tipo: 'AGREGAR', tipoDocumentoId: 7 }] },
      7,
    );
    expect(condicion.qr.commitTransaction).toHaveBeenCalled();
    expect(condicion.agenda.execute).not.toHaveBeenCalled();

    const noAprobado = servicio(escenario(NO_APROBADO_IO));
    await noAprobado.svc.registrar('conv', CP, CARTA_V1, 7);
    expect(noAprobado.qr.commitTransaction).toHaveBeenCalled();
    expect(noAprobado.agenda.execute).not.toHaveBeenCalled();
  });

  it('SG03-U-03: si la agenda falla, se revierte el registro de la carta', async () => {
    const { svc, qr, agenda } = servicio(escenario(DEFINITIVO_IO));
    agenda.execute.mockRejectedValueOnce(new Error('fallo de agenda'));
    await expect(svc.registrar('conv', CP, CARTA_V1, 7)).rejects.toThrow(
      'fallo de agenda',
    );
    expect(qr.commitTransaction).not.toHaveBeenCalled();
    expect(qr.rollbackTransaction).toHaveBeenCalled();
  });
});

describe('ResultadoResolucionService — fecha de aprobación (TSK-016-SG03)', () => {
  function manager() {
    return {
      update: jest.fn().mockResolvedValue(undefined),
      save: jest.fn().mockResolvedValue(undefined),
    };
  }

  it('SG03-U-04: la primera aprobación fija la fecha de aprobación (día de Ecuador)', async () => {
    jest.useFakeTimers({ now: new Date('2027-01-16T03:00:00Z') });
    try {
      const m = manager();
      const protocolOrm = { id: 5, statusId: 3 } as ProtocolOrmEntity;
      await new ResultadoResolucionService().aplicar(m as never, {
        protocolOrm,
        versionId: 9,
        tipo: 1,
      });
      expect(protocolOrm.statusId).toBe(ProtocolStatus.APROBADO);
      // 03:00 UTC del 16/01 = 22:00 del 15/01 en Ecuador.
      expect(protocolOrm.approvalDate).toEqual(new Date(2027, 0, 15));
      expect(m.save).toHaveBeenCalledWith(ProtocolOrmEntity, protocolOrm);
    } finally {
      jest.useRealTimers();
    }
  });

  it('SG03-U-05: un reemplazo de la carta aprobada conserva la fecha de aprobación', async () => {
    jest.useFakeTimers({ now: new Date('2027-03-10T15:00:00Z') });
    try {
      const m = manager();
      const original = new Date(2027, 0, 15);
      const protocolOrm = {
        id: 5,
        statusId: ProtocolStatus.APROBADO,
        approvalDate: original,
      } as ProtocolOrmEntity;
      await new ResultadoResolucionService().aplicar(m as never, {
        protocolOrm,
        versionId: 9,
        tipo: 1,
      });
      expect(protocolOrm.approvalDate).toBe(original);
      expect(m.save).toHaveBeenCalledWith(ProtocolOrmEntity, protocolOrm);
    } finally {
      jest.useRealTimers();
    }
  });
});
