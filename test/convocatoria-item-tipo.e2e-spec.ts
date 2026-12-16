/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */

/**
 * TSK-016-SG08a (spec-003 RF-15.2 «Enlace con la convocatoria», v1.7.35): integración de
 * evaluacion.convocatoria_protocolos con item_tipo e informe_entregado_id sobre ceish_test_db
 * (migración 2000000000010 aplicada).
 * - CHECK de item_tipo y de coherencia por tipo; protocolo_id siempre con valor.
 * - UNIQUE (convocatoria_id, informe_entregado_id) y FK a seguimiento.informes_entregados.
 * - saveMeetingWithAtomicNumber graba item_tipo = 'PROTOCOLO'.
 * - down() aborta con filas INFORME_SEGUIMIENTO (en transacción con ROLLBACK).
 * - DT-32: down() de la 2000000000011 aborta con filas en asignaciones_informe (ídem).
 * - TSK-016-SG08e: down() de la 2000000000012 aborta con datos de revisión o con ANEXO_19
 *   referenciado (ídem).
 * Solo ceish_test_db.
 */

jest.mock('../src/shared/middleware/dos-defense.config', () => ({
  ...jest.requireActual('../src/shared/middleware/dos-defense.config'),
  DOS_DEFENSE_CONFIG: {
    ...jest.requireActual('../src/shared/middleware/dos-defense.config')
      .DOS_DEFENSE_CONFIG,
    MAX_PETICIONES: 10_000,
    MAX_PETICIONES_AUTH: 10_000,
    MAX_PETICIONES_MEDIA: 10_000,
    MAX_INFRACCIONES: 10_000,
    DURACION_BLOQUEO_MS: 0,
  },
}));

process.env.DB_NAME = process.env.TEST_DB_NAME || 'ceish_test_db';
process.env.DB_HOST =
  process.env.TEST_DB_HOST || process.env.DB_HOST || 'localhost';
process.env.DB_PORT = process.env.TEST_DB_PORT || process.env.DB_PORT || '3100';
if (process.env.TEST_DB_USER)
  process.env.DB_USERNAME = process.env.TEST_DB_USER;
if (process.env.TEST_DB_PASSWORD)
  process.env.DB_PASSWORD = process.env.TEST_DB_PASSWORD;

import { randomBytes } from 'crypto';
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { DataSource, QueryRunner } from 'typeorm';
import { AppModule } from '../src/app.module';
import { IEmailServicePort } from '../src/modules/notifications/domain/ports/email.service.port';
import { AuditService } from '../src/modules/audit/application/services/audit.service';
import { IStorageService } from '../src/shared/storage/domain/ports/storage.service.port';
import type { IMeetingRepositoryPort } from '../src/modules/evaluations/domain/ports/meeting-repository.port';
import { ConvocatoriaItemTipoInformes2000000000010 } from '../src/migrations/2000000000010-ConvocatoriaItemTipoInformes';
import { CreateAsignacionesInforme2000000000011 } from '../src/migrations/2000000000011-CreateAsignacionesInforme';
import { RevisionInformeAnexo192000000000012 } from '../src/migrations/2000000000012-RevisionInformeAnexo19';

const PREFIX = 'ZZ_TEST_SG08A_';
const EMAIL_DOMAIN = '@e2e-sg08a.test';
const NUM_PREFIX = 'ZZS8A';
const TIPO_IO = 5;
const ESTADO_APROBADO = 17;

describe('SG08a — convocatoria_protocolos admite informes de seguimiento (ceish_test_db)', () => {
  let app: INestApplication;
  let ds: DataSource;

  let usuarioId: number;
  let protocoloId: number;
  let versionId: number;
  let versionId2: number;
  let informeId: number;
  let convocatoriaId: string;

  async function cleanup(): Promise<void> {
    // Convocatorias con filas de los protocolos de prueba (incluye las del flujo actual) y las
    // creadas por SQL con el prefijo; las filas de convocatoria_protocolos caen en cascada.
    await ds.query(
      `DELETE FROM evaluacion.convocatorias WHERE id IN (
         SELECT cp.convocatoria_id FROM evaluacion.convocatoria_protocolos cp
           JOIN public.protocolos p ON p.id = cp.protocolo_id
          WHERE p.titulo LIKE $1)
         OR numero_convocatoria LIKE $2`,
      [`${PREFIX}%`, `${NUM_PREFIX}%`],
    );
    await ds.query(
      `DELETE FROM seguimiento.informes_entregados WHERE protocolo_id IN
         (SELECT id FROM public.protocolos WHERE titulo LIKE $1)`,
      [`${PREFIX}%`],
    );
    await ds.query(
      `DELETE FROM seguimiento.agenda_entregables WHERE protocolo_id IN
         (SELECT id FROM public.protocolos WHERE titulo LIKE $1)`,
      [`${PREFIX}%`],
    );
    await ds.query(
      `UPDATE public.protocolos SET version_actual_id = NULL WHERE titulo LIKE $1`,
      [`${PREFIX}%`],
    );
    await ds.query(
      `DELETE FROM public.versiones_protocolo WHERE protocolo_id IN
         (SELECT id FROM public.protocolos WHERE titulo LIKE $1)`,
      [`${PREFIX}%`],
    );
    await ds.query(`DELETE FROM public.protocolos WHERE titulo LIKE $1`, [
      `${PREFIX}%`,
    ]);
    await ds.query(
      `DELETE FROM catalogos.usuarios WHERE email_institucional LIKE $1`,
      [`%${EMAIL_DOMAIN}`],
    );
  }

  /** Inserta una fila con las columnas dadas; las demás quedan por defecto o NULL. */
  async function insertarFila(fila: {
    itemTipo?: string;
    protocoloId?: number | null;
    versionId?: number | null;
    informeEntregadoId?: number | null;
    orden?: number;
  }): Promise<string> {
    const [row] = await ds.query(
      `INSERT INTO evaluacion.convocatoria_protocolos
         (convocatoria_id, item_tipo, protocolo_id, version_id, informe_entregado_id,
          orden, fecha_plazo_normativo)
       VALUES ($1, $2, $3, $4, $5, $6, NOW()) RETURNING id`,
      [
        convocatoriaId,
        fila.itemTipo ?? 'PROTOCOLO',
        fila.protocoloId === undefined ? protocoloId : fila.protocoloId,
        fila.versionId ?? null,
        fila.informeEntregadoId ?? null,
        fila.orden ?? 1,
      ],
    );
    return row.id as string;
  }

  beforeAll(async () => {
    const fix: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(IEmailServicePort)
      .useValue({
        sendPasswordReset: jest.fn().mockResolvedValue(undefined),
        sendWelcomeEmail: jest.fn().mockResolvedValue(undefined),
        sendEmailConfirmation: jest.fn().mockResolvedValue(undefined),
        sendAccountInvitation: jest.fn().mockResolvedValue(undefined),
        sendResolutionEmail: jest.fn().mockResolvedValue(undefined),
        sendHtml: jest.fn().mockResolvedValue(undefined),
      })
      .overrideProvider(AuditService)
      .useValue({ createLog: jest.fn().mockResolvedValue(undefined) })
      .overrideProvider(IStorageService)
      .useValue({
        generateUploadUrl: jest.fn().mockResolvedValue('https://upload.test/x'),
        getDownloadUrl: jest.fn().mockResolvedValue('https://download.test/x'),
        getMetadata: jest.fn().mockRejectedValue(new Error('NoSuchKey')),
        readRange: jest.fn().mockRejectedValue(new Error('NoSuchKey')),
        deleteFile: jest.fn().mockResolvedValue(undefined),
        uploadFile: jest.fn().mockResolvedValue(undefined),
      })
      .compile();

    app = fix.createNestApplication();
    await app.init();

    ds = app.get(DataSource);
    const [{ current_database }] = await ds.query('SELECT current_database()');
    if (!String(current_database).includes('test')) {
      throw new Error(
        `ABORT: DataSource conectado a '${current_database}'. Solo ceish_test_db.`,
      );
    }

    await cleanup();

    // Usuario de prueba sin contraseña utilizable (no inicia sesión).
    const [u] = await ds.query(
      `INSERT INTO catalogos.usuarios
         (cedula, nombres_completos, email_institucional, password_hash, activo, email_verificado)
       VALUES ('ZZS8AINV1', $1, $2, 'sin-login', true, true) RETURNING id`,
      [`${PREFIX}INV`, `inv${EMAIL_DOMAIN}`],
    );
    usuarioId = u.id as number;

    const [p] = await ds.query(
      `INSERT INTO public.protocolos
         (titulo, investigador_principal_id, tipo_estudio_id, estado_id, version,
          nivel_riesgo_confirmado, fecha_aprobacion)
       VALUES ($1, $2, $3, $4, 1, true, CURRENT_DATE) RETURNING id`,
      [`${PREFIX}protocolo`, usuarioId, TIPO_IO, ESTADO_APROBADO],
    );
    protocoloId = p.id as number;

    const versiones: Array<{ id: number }> = await ds.query(
      `INSERT INTO public.versiones_protocolo (protocolo_id, numero_version, estado_id)
       VALUES ($1, 1, $2), ($1, 2, $2) RETURNING id`,
      [protocoloId, ESTADO_APROBADO],
    );
    versionId = versiones[0].id;
    versionId2 = versiones[1].id;

    const [h] = await ds.query(
      `INSERT INTO seguimiento.agenda_entregables
         (protocolo_id, tipo_hito, numero_secuencia, fecha_vencimiento, estado)
       VALUES ($1, 'INFORME_AVANCE', 1, CURRENT_DATE + 90, 'PRESENTADO') RETURNING id`,
      [protocoloId],
    );
    const [ie] = await ds.query(
      `INSERT INTO seguimiento.informes_entregados
         (agenda_entregable_id, protocolo_id, subido_por, ruta_archivo)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [
        h.id,
        protocoloId,
        usuarioId,
        `protocols/${protocoloId}/follow-up/${h.id}/informe.pdf`,
      ],
    );
    informeId = ie.id as number;

    const [c] = await ds.query(
      `INSERT INTO evaluacion.convocatorias (numero_convocatoria, fecha_reunion)
       VALUES ($1, now() + interval '10 days') RETURNING id`,
      [`${NUM_PREFIX}${randomBytes(4).toString('hex')}`],
    );
    convocatoriaId = c.id as string;
  });

  afterAll(async () => {
    if (ds) {
      await cleanup();
      const [r] = await ds.query(
        `SELECT
           (SELECT count(*)::int FROM public.protocolos WHERE titulo LIKE $1) AS protocolos,
           (SELECT count(*)::int FROM catalogos.usuarios WHERE email_institucional LIKE $2) AS usuarios,
           (SELECT count(*)::int FROM evaluacion.convocatorias
             WHERE numero_convocatoria LIKE $3) AS convocatorias,
           (SELECT count(*)::int FROM evaluacion.convocatorias WHERE id = $4) AS convocatoria_flujo`,
        [`${PREFIX}%`, `%${EMAIL_DOMAIN}`, `${NUM_PREFIX}%`, convocatoriaId],
      );
      expect(r).toEqual({
        protocolos: 0,
        usuarios: 0,
        convocatorias: 0,
        convocatoria_flujo: 0,
      });
    }
    await app?.close();
  });

  afterEach(async () => {
    if (ds && convocatoriaId) {
      await ds.query(
        `DELETE FROM evaluacion.convocatoria_protocolos WHERE convocatoria_id = $1`,
        [convocatoriaId],
      );
    }
  });

  it('una fila PROTOCOLO válida pasa', async () => {
    const id = await insertarFila({ itemTipo: 'PROTOCOLO', versionId });
    const [row] = await ds.query(
      `SELECT item_tipo, protocolo_id, version_id, informe_entregado_id
         FROM evaluacion.convocatoria_protocolos WHERE id = $1`,
      [id],
    );
    expect(row).toEqual({
      item_tipo: 'PROTOCOLO',
      protocolo_id: protocoloId,
      version_id: versionId,
      informe_entregado_id: null,
    });
  });

  it('una fila INFORME_SEGUIMIENTO válida (con protocolo_id e informe_entregado_id) pasa', async () => {
    const id = await insertarFila({
      itemTipo: 'INFORME_SEGUIMIENTO',
      informeEntregadoId: informeId,
    });
    const [row] = await ds.query(
      `SELECT item_tipo, protocolo_id, version_id, informe_entregado_id
         FROM evaluacion.convocatoria_protocolos WHERE id = $1`,
      [id],
    );
    expect(row).toEqual({
      item_tipo: 'INFORME_SEGUIMIENTO',
      protocolo_id: protocoloId,
      version_id: null,
      informe_entregado_id: informeId,
    });
  });

  it('INFORME_SEGUIMIENTO sin informe_entregado_id viola el CHECK de coherencia', async () => {
    await expect(
      insertarFila({ itemTipo: 'INFORME_SEGUIMIENTO' }),
    ).rejects.toMatchObject({
      code: '23514',
      constraint: 'ck_cp_item_coherencia',
    });
  });

  it('INFORME_SEGUIMIENTO con version_id viola el CHECK de coherencia', async () => {
    await expect(
      insertarFila({
        itemTipo: 'INFORME_SEGUIMIENTO',
        informeEntregadoId: informeId,
        versionId,
      }),
    ).rejects.toMatchObject({
      code: '23514',
      constraint: 'ck_cp_item_coherencia',
    });
  });

  it('PROTOCOLO con informe_entregado_id viola el CHECK de coherencia', async () => {
    await expect(
      insertarFila({
        itemTipo: 'PROTOCOLO',
        versionId,
        informeEntregadoId: informeId,
      }),
    ).rejects.toMatchObject({
      code: '23514',
      constraint: 'ck_cp_item_coherencia',
    });
  });

  it('cualquier fila sin protocolo_id falla (PROTOCOLO e INFORME_SEGUIMIENTO)', async () => {
    await expect(
      insertarFila({ itemTipo: 'PROTOCOLO', versionId, protocoloId: null }),
    ).rejects.toMatchObject({ code: expect.stringMatching(/^(23502|23514)$/) });
    await expect(
      insertarFila({
        itemTipo: 'INFORME_SEGUIMIENTO',
        informeEntregadoId: informeId,
        protocoloId: null,
      }),
    ).rejects.toMatchObject({ code: expect.stringMatching(/^(23502|23514)$/) });
  });

  it('un item_tipo inválido viola un CHECK (item_tipo o coherencia, ambos lo rechazan)', async () => {
    // Postgres evalúa los CHECK por nombre: ck_cp_item_coherencia va antes que ck_cp_item_tipo.
    await expect(
      insertarFila({ itemTipo: 'EVALUACION_INICIAL', versionId }),
    ).rejects.toMatchObject({
      code: '23514',
      constraint: expect.stringMatching(/^ck_cp_item_(tipo|coherencia)$/),
    });
  });

  it('el mismo informe dos veces en la misma convocatoria viola la UNIQUE', async () => {
    await insertarFila({
      itemTipo: 'INFORME_SEGUIMIENTO',
      informeEntregadoId: informeId,
      orden: 1,
    });
    await expect(
      insertarFila({
        itemTipo: 'INFORME_SEGUIMIENTO',
        informeEntregadoId: informeId,
        orden: 2,
      }),
    ).rejects.toMatchObject({
      code: '23505',
      constraint: 'uq_convocatoria_protocolos_informe',
    });
  });

  it('un informe_entregado_id inexistente viola la FK', async () => {
    await expect(
      insertarFila({
        itemTipo: 'INFORME_SEGUIMIENTO',
        informeEntregadoId: -1,
      }),
    ).rejects.toMatchObject({
      code: '23503',
      constraint: 'fk_cp_informe_entregado',
    });
  });

  it('dos versiones distintas en la misma convocatoria siguen permitidas (UNIQUE de informes no afecta a protocolos)', async () => {
    await insertarFila({ itemTipo: 'PROTOCOLO', versionId, orden: 1 });
    await insertarFila({
      itemTipo: 'PROTOCOLO',
      versionId: versionId2,
      orden: 2,
    });
    const [{ total }] = await ds.query(
      `SELECT count(*)::int AS total FROM evaluacion.convocatoria_protocolos
        WHERE convocatoria_id = $1`,
      [convocatoriaId],
    );
    expect(total).toBe(2);
  });

  it('crear una convocatoria por el flujo actual (saveMeetingWithAtomicNumber) graba item_tipo PROTOCOLO', async () => {
    const repo = app.get<IMeetingRepositoryPort>('IMeetingRepositoryPort');
    const anio = new Intl.DateTimeFormat('en', {
      timeZone: 'America/Guayaquil',
      year: 'numeric',
    }).format(new Date());
    const meeting = await repo.saveMeetingWithAtomicNumber(
      {
        sessionType: 'ORDINARIA',
        meetingDate: new Date(Date.now() + 20 * 24 * 3600 * 1000),
        protocolVersionIds: [versionId],
      },
      anio,
      new Date(Date.now() + 22 * 24 * 3600 * 1000),
    );
    const rows = await ds.query(
      `SELECT item_tipo, protocolo_id, version_id, informe_entregado_id
         FROM evaluacion.convocatoria_protocolos WHERE convocatoria_id = $1`,
      [meeting.id],
    );
    expect(rows).toEqual([
      {
        item_tipo: 'PROTOCOLO',
        protocolo_id: protocoloId,
        version_id: versionId,
        informe_entregado_id: null,
      },
    ]);
  });

  describe('down() de la migración 2000000000010 (transacción con ROLLBACK)', () => {
    const migration = new ConvocatoriaItemTipoInformes2000000000010();

    it('aborta si hay filas INFORME_SEGUIMIENTO', async () => {
      const qr = ds.createQueryRunner();
      await qr.connect();
      await qr.startTransaction();
      try {
        await qr.query(
          `INSERT INTO evaluacion.convocatoria_protocolos
             (convocatoria_id, item_tipo, protocolo_id, informe_entregado_id, orden,
              fecha_plazo_normativo)
           VALUES ($1, 'INFORME_SEGUIMIENTO', $2, $3, 1, NOW())`,
          [convocatoriaId, protocoloId, informeId],
        );
        await expect(migration.down(qr)).rejects.toThrow(
          /SG08a: 1 fila\(s\) INFORME_SEGUIMIENTO/,
        );
      } finally {
        await qr.rollbackTransaction();
        await qr.release();
      }
    });
  });

  // DT-32: faltaba la prueba del guard de down() de la 2000000000011 (TSK-016-SG08c).
  describe('down() de la migración 2000000000011 (transacción con ROLLBACK)', () => {
    const migration = new CreateAsignacionesInforme2000000000011();

    it('aborta si asignaciones_informe tiene filas', async () => {
      const qr = ds.createQueryRunner();
      await qr.connect();
      await qr.startTransaction();
      try {
        await qr.query(
          `INSERT INTO evaluacion.asignaciones_informe
             (informe_entregado_id, convocatoria_id, evaluador_id, fecha_limite, fecha_limite_ts)
           VALUES ($1, $2, $3, CURRENT_DATE + 10, NOW() + interval '10 days')`,
          [informeId, convocatoriaId, usuarioId],
        );
        await expect(migration.down(qr)).rejects.toThrow(
          /SG08c: 1 fila\(s\) en evaluacion\.asignaciones_informe/,
        );
        // La tabla sigue en su sitio: down() no llegó al DROP.
        const [{ tabla }] = await qr.query(
          `SELECT to_regclass('evaluacion.asignaciones_informe')::text AS tabla`,
        );
        expect(tabla).toBe('evaluacion.asignaciones_informe');
      } finally {
        await qr.rollbackTransaction();
        await qr.release();
      }
    });
  });

  // TSK-016-SG08e (decisión 66): guardas de down() de la 2000000000012 (TSK-016-SG08d).
  describe('down() de la migración 2000000000012 (transacción con ROLLBACK)', () => {
    const migration = new RevisionInformeAnexo192000000000012();

    /** Columnas de revisión que down() borraría si no abortara. */
    async function columnasRevision(qr: QueryRunner): Promise<string[]> {
      const filas: Array<{ column_name: string }> = await qr.query(
        `SELECT column_name FROM information_schema.columns
          WHERE table_schema = 'evaluacion' AND table_name = 'asignaciones_informe'
            AND column_name IN ('ruta_informe_pdf', 'recomendacion',
                                'observaciones_evaluador', 'fecha_entrega_revision')
          ORDER BY column_name`,
      );
      return filas.map((f) => f.column_name);
    }

    const COLUMNAS = [
      'fecha_entrega_revision',
      'observaciones_evaluador',
      'recomendacion',
      'ruta_informe_pdf',
    ];

    it('aborta si una asignación tiene datos de revisión', async () => {
      const qr = ds.createQueryRunner();
      await qr.connect();
      await qr.startTransaction();
      try {
        await qr.query(
          `INSERT INTO evaluacion.asignaciones_informe
             (informe_entregado_id, convocatoria_id, evaluador_id, fecha_limite, fecha_limite_ts,
              recomendacion)
           VALUES ($1, $2, $3, CURRENT_DATE + 10, NOW() + interval '10 days', 'APROBADO')`,
          [informeId, convocatoriaId, usuarioId],
        );
        await expect(migration.down(qr)).rejects.toThrow(
          /SG08d: 1 asignación\(es\) con datos de revisión/,
        );
        expect(await columnasRevision(qr)).toEqual(COLUMNAS);
      } finally {
        await qr.rollbackTransaction();
        await qr.release();
      }
    });

    it('aborta si ANEXO_19 está referenciado (tipo_documento_estudio)', async () => {
      const qr = ds.createQueryRunner();
      await qr.connect();
      await qr.startTransaction();
      try {
        await qr.query(
          `INSERT INTO catalogos.tipo_documento_estudio (tipo_documento_id, tipo_estudio_id)
           SELECT id, $1 FROM catalogos.tipos_documento WHERE codigo_anexo = 'ANEXO_19'`,
          [TIPO_IO],
        );
        await expect(migration.down(qr)).rejects.toThrow(
          /SG08d: 1 fila\(s\) referencian el tipo de documento ANEXO_19/,
        );
        expect(await columnasRevision(qr)).toEqual(COLUMNAS);
        const [{ n }] = await qr.query(
          `SELECT count(*)::int AS n FROM catalogos.tipos_documento WHERE codigo_anexo = 'ANEXO_19'`,
        );
        expect(n).toBe(1);
      } finally {
        await qr.rollbackTransaction();
        await qr.release();
      }
    });
  });
});
