/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */

/**
 * TSK-016-SG06 (spec-003 RF-15.2 v1.7.33): integración de seguimiento.informes_entregados y de los
 * tipos de documento de seguimiento sobre ceish_test_db (migración 2000000000009 aplicada).
 * - Un solo informe sin pronunciamiento por hito (índice único parcial); historial permitido.
 * - CHECK de pronunciamiento sin CONVALIDADO; FK obligatorias.
 * - ANEXO_17, ANEXO_18 e INFORME_INICIO existen sin relación con tipos de estudio.
 * - down() aborta con filas o con referencias a los tipos (en transacción con ROLLBACK).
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

import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { IEmailServicePort } from '../src/modules/notifications/domain/ports/email.service.port';
import { AuditService } from '../src/modules/audit/application/services/audit.service';
import { IStorageService } from '../src/shared/storage/domain/ports/storage.service.port';
import { CreateInformesEntregados2000000000009 } from '../src/migrations/2000000000009-CreateInformesEntregados';
import { ConvocatoriaItemTipoInformes2000000000010 } from '../src/migrations/2000000000010-ConvocatoriaItemTipoInformes';
import { CreateAsignacionesInforme2000000000011 } from '../src/migrations/2000000000011-CreateAsignacionesInforme';

const PREFIX = 'ZZ_TEST_SG06_';
const EMAIL_DOMAIN = '@e2e-sg06.test';
const TIPO_IO = 5;
const ESTADO_APROBADO = 17;
const CODIGOS = ['ANEXO_17', 'ANEXO_18', 'INFORME_INICIO'];

describe('SG06 — seguimiento.informes_entregados y tipos de documento (ceish_test_db)', () => {
  let app: INestApplication;
  let ds: DataSource;

  let usuarioId: number;
  let protocoloId: number;
  let hitoInicioId: number;
  let hitoAvanceId: number;

  async function cleanup(): Promise<void> {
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
    await ds.query(`DELETE FROM public.protocolos WHERE titulo LIKE $1`, [
      `${PREFIX}%`,
    ]);
    await ds.query(
      `DELETE FROM catalogos.usuarios WHERE email_institucional LIKE $1`,
      [`%${EMAIL_DOMAIN}`],
    );
  }

  async function insertarInforme(
    agendaEntregableId: number,
    archivo: string,
    pronunciamiento: string | null = null,
  ): Promise<number> {
    const [row] = await ds.query(
      `INSERT INTO seguimiento.informes_entregados
         (agenda_entregable_id, protocolo_id, subido_por, ruta_archivo, pronunciamiento)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [
        agendaEntregableId,
        protocoloId,
        usuarioId,
        `protocols/${protocoloId}/follow-up/${agendaEntregableId}/${archivo}.pdf`,
        pronunciamiento,
      ],
    );
    return row.id as number;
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
       VALUES ('ZZS6INV1', $1, $2, 'sin-login', true, true) RETURNING id`,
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

    const hitos: Array<{ id: number; tipo_hito: string }> = await ds.query(
      `INSERT INTO seguimiento.agenda_entregables
         (protocolo_id, tipo_hito, numero_secuencia, fecha_vencimiento, estado)
       VALUES
         ($1, 'INFORME_INICIO', 1, CURRENT_DATE + 30, 'PENDIENTE'),
         ($1, 'INFORME_AVANCE', 1, CURRENT_DATE + 180, 'PENDIENTE')
       RETURNING id, tipo_hito`,
      [protocoloId],
    );
    const idDe = (tipo: string): number => {
      const hito = hitos.find((h) => h.tipo_hito === tipo);
      if (!hito) throw new Error(`No se creó el hito ${tipo}`);
      return hito.id;
    };
    hitoInicioId = idDe('INFORME_INICIO');
    hitoAvanceId = idDe('INFORME_AVANCE');
  });

  afterAll(async () => {
    if (ds) {
      await cleanup();
      const [r] = await ds.query(
        `SELECT
           (SELECT count(*)::int FROM public.protocolos WHERE titulo LIKE $1) AS protocolos,
           (SELECT count(*)::int FROM catalogos.usuarios WHERE email_institucional LIKE $2) AS usuarios,
           (SELECT count(*)::int FROM seguimiento.informes_entregados ie
              JOIN public.protocolos p ON p.id = ie.protocolo_id WHERE p.titulo LIKE $1) AS informes`,
        [`${PREFIX}%`, `%${EMAIL_DOMAIN}`],
      );
      expect(r).toEqual({ protocolos: 0, usuarios: 0, informes: 0 });
    }
    await app?.close();
  });

  it('inserta un informe válido sin pronunciamiento, con fecha_entrega por defecto', async () => {
    const id = await insertarInforme(hitoInicioId, 'inicio-v1');
    const [row] = await ds.query(
      `SELECT pronunciamiento, fecha_entrega, fecha_pronunciamiento
         FROM seguimiento.informes_entregados WHERE id = $1`,
      [id],
    );
    expect(row.pronunciamiento).toBeNull();
    expect(row.fecha_entrega).toBeInstanceOf(Date);
    expect(row.fecha_pronunciamiento).toBeNull();
  });

  it('un segundo informe del mismo hito con el primero sin pronunciamiento viola el índice único parcial', async () => {
    await expect(
      insertarInforme(hitoInicioId, 'inicio-v2'),
    ).rejects.toMatchObject({
      code: '23505',
      constraint: 'uq_ie_hito_en_revision',
    });
  });

  it('con el primero OBSERVADO se permite un segundo informe del mismo hito (historial)', async () => {
    await ds.query(
      `UPDATE seguimiento.informes_entregados
          SET pronunciamiento = 'OBSERVADO', fecha_pronunciamiento = now()
        WHERE agenda_entregable_id = $1 AND pronunciamiento IS NULL`,
      [hitoInicioId],
    );
    await insertarInforme(hitoInicioId, 'inicio-v2');
    const [{ total }] = await ds.query(
      `SELECT count(*)::int AS total FROM seguimiento.informes_entregados
        WHERE agenda_entregable_id = $1`,
      [hitoInicioId],
    );
    expect(total).toBe(2);
  });

  it('un pronunciamiento inválido (CONVALIDADO) viola el CHECK', async () => {
    await expect(
      insertarInforme(hitoAvanceId, 'avance-1', 'CONVALIDADO'),
    ).rejects.toMatchObject({
      code: '23514',
      constraint: 'ck_ie_pronunciamiento',
    });
  });

  it('acepta los tres pronunciamientos válidos', async () => {
    for (const valor of ['APROBADO', 'OBSERVADO', 'CIERRE_DEFINITIVO']) {
      await insertarInforme(hitoAvanceId, `avance-${valor}`, valor);
    }
    const [{ total }] = await ds.query(
      `SELECT count(*)::int AS total FROM seguimiento.informes_entregados
        WHERE agenda_entregable_id = $1`,
      [hitoAvanceId],
    );
    expect(total).toBe(3);
  });

  it('una FK inexistente falla (hito, protocolo y usuario)', async () => {
    await expect(insertarInforme(-1, 'sin-hito')).rejects.toMatchObject({
      code: '23503',
      constraint: 'fk_ie_agenda_entregable',
    });
    await expect(
      ds.query(
        `INSERT INTO seguimiento.informes_entregados
           (agenda_entregable_id, protocolo_id, subido_por, ruta_archivo)
         VALUES ($1, -1, $2, 'x.pdf')`,
        [hitoAvanceId, usuarioId],
      ),
    ).rejects.toMatchObject({ code: '23503', constraint: 'fk_ie_protocolo' });
    await expect(
      ds.query(
        `INSERT INTO seguimiento.informes_entregados
           (agenda_entregable_id, protocolo_id, subido_por, ruta_archivo)
         VALUES ($1, $2, -1, 'x.pdf')`,
        [hitoAvanceId, protocoloId],
      ),
    ).rejects.toMatchObject({ code: '23503', constraint: 'fk_ie_subido_por' });
  });

  it('los 3 tipos de documento de seguimiento existen, una vez cada uno y sin relación con tipos de estudio', async () => {
    const rows = await ds.query(
      `SELECT t.codigo_anexo, t.nombre, t.es_obligatorio, t.es_condicional,
              (SELECT count(*)::int FROM catalogos.tipo_documento_estudio r
                WHERE r.tipo_documento_id = t.id) AS relaciones
         FROM catalogos.tipos_documento t
        WHERE t.codigo_anexo = ANY($1)
        ORDER BY t.codigo_anexo`,
      [CODIGOS],
    );
    expect(rows).toEqual([
      {
        codigo_anexo: 'ANEXO_17',
        nombre: 'Informe periódico de avance',
        es_obligatorio: false,
        es_condicional: false,
        relaciones: 0,
      },
      {
        codigo_anexo: 'ANEXO_18',
        nombre: 'Informe final',
        es_obligatorio: false,
        es_condicional: false,
        relaciones: 0,
      },
      {
        codigo_anexo: 'INFORME_INICIO',
        nombre: 'Informe de inicio de actividades',
        es_obligatorio: false,
        es_condicional: false,
        relaciones: 0,
      },
    ]);
  });

  describe('down() de la migración 2000000000009 (transacción con ROLLBACK)', () => {
    const migration = new CreateInformesEntregados2000000000009();

    it('aborta si informes_entregados tiene filas', async () => {
      const qr = ds.createQueryRunner();
      await qr.connect();
      await qr.startTransaction();
      try {
        await expect(migration.down(qr)).rejects.toThrow(
          /SG06: hay filas en seguimiento.informes_entregados/,
        );
      } finally {
        await qr.rollbackTransaction();
        await qr.release();
      }
    });

    it('aborta si un documento o relación referencia los tipos de documento', async () => {
      const qr = ds.createQueryRunner();
      await qr.connect();
      await qr.startTransaction();
      try {
        await qr.query(`DELETE FROM seguimiento.informes_entregados`);
        await qr.query(
          `INSERT INTO catalogos.tipo_documento_estudio (tipo_documento_id, tipo_estudio_id)
           SELECT id, $1 FROM catalogos.tipos_documento WHERE codigo_anexo = 'ANEXO_17'`,
          [TIPO_IO],
        );
        await expect(migration.down(qr)).rejects.toThrow(
          /SG06: 1 fila\(s\) referencian los tipos de documento/,
        );
      } finally {
        await qr.rollbackTransaction();
        await qr.release();
      }
    });

    it('sin filas ni referencias borra la tabla y los 3 tipos', async () => {
      const qr = ds.createQueryRunner();
      await qr.connect();
      await qr.startTransaction();
      try {
        // TSK-016-SG08c: asignaciones_informe tiene FK RESTRICT hacia informes_entregados.
        await qr.query(`DELETE FROM evaluacion.asignaciones_informe`);
        await qr.query(`DELETE FROM seguimiento.informes_entregados`);
        // TSK-016-SG08a/SG08c: orden real de migration:revert; la 011 y la 010 tienen FK hacia
        // esta tabla.
        await new CreateAsignacionesInforme2000000000011().down(qr);
        await new ConvocatoriaItemTipoInformes2000000000010().down(qr);
        await migration.down(qr);
        const [r] = await qr.query(
          `SELECT to_regclass('seguimiento.informes_entregados') AS tabla,
                  (SELECT count(*)::int FROM catalogos.tipos_documento
                    WHERE codigo_anexo = ANY($1)) AS tipos`,
          [CODIGOS],
        );
        expect(r).toEqual({ tabla: null, tipos: 0 });
      } finally {
        await qr.rollbackTransaction();
        await qr.release();
      }
      const [r2] = await ds.query(
        `SELECT to_regclass('seguimiento.informes_entregados')::text AS tabla`,
      );
      expect(r2.tabla).toBe('seguimiento.informes_entregados');
    });
  });
});
