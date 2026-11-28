/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */

/**
 * TSK-015-N28-2 (spec-003 RF-14.4, v1.7.2): snapshot del checklist al crear la v2.0.
 * Llama a VersionSubsanacionService.crearSiguiente dentro de una transacción, como sus llamadores.
 *
 * Fija: la v1 conserva ids, estados, observaciones y páginas; la v2 tiene una fila por cada fila
 * no eliminada de la v1, sin duplicados por clave; APROBADO y NO_APLICA se conservan con sus datos;
 * el resto pasa a NO_PRESENTADO con observaciones NULL y 0 páginas; un protocolo sin checklist
 * no falla; la v2 tiene su recepción en INICIADO (9) y el protocolo apunta a ella.
 *
 * Datos ZZ_TEST_N28_2_ (solo ceish_test_db). Residuos = 0.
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
import * as bcrypt from 'bcrypt';
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { IEmailServicePort } from '../src/modules/notifications/domain/ports/email.service.port';
import { AuditService } from '../src/modules/audit/application/services/audit.service';
import { IStorageService } from '../src/shared/storage/domain/ports/storage.service.port';
import { VersionSubsanacionService } from '../src/modules/resolutions/application/services/version-subsanacion.service';
import { ProtocolOrmEntity } from '../src/modules/protocols/infrastructure/database/protocol.entity.orm';

const PREFIX = 'ZZ_TEST_N28_2_';
const EMAIL_DOMAIN = '@e2e-n28-2.test';
const TIPO_ESTUDIO_IO = 5;
const ESTADO_EN_CONTROL = 21;
const ESTADO_INICIADO = 9;

interface FilaRequisito {
  id: number;
  codigo_requisito: string;
  nombre_requisito: string;
  estado: string;
  numero_paginas: number;
  observaciones: string | null;
}

describe('TSK-015-N28-2 — snapshot de requisitos al crear la v2.0 (ceish_test_db)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let servicio: VersionSubsanacionService;
  let investigadorId: number;

  async function cleanup(): Promise<void> {
    const protocolos = `SELECT id FROM public.protocolos WHERE titulo LIKE '${PREFIX}%'`;
    await ds.query(
      `DELETE FROM recepcion.recepciones WHERE version_id IN
         (SELECT id FROM public.versiones_protocolo WHERE protocolo_id IN (${protocolos}))`,
    );
    await ds.query(
      `DELETE FROM public.protocolo_requisitos WHERE protocolo_id IN (${protocolos})`,
    );
    await ds.query(
      `UPDATE public.protocolos SET version_actual_id = NULL WHERE titulo LIKE '${PREFIX}%'`,
    );
    await ds.query(
      `DELETE FROM public.versiones_protocolo WHERE protocolo_id IN (${protocolos})`,
    );
    await ds.query(
      `DELETE FROM public.protocolos WHERE titulo LIKE '${PREFIX}%'`,
    );
    await ds.query(
      `DELETE FROM catalogos.usuarios_roles WHERE usuario_id IN
         (SELECT id FROM catalogos.usuarios WHERE email_institucional LIKE $1)`,
      [`%${EMAIL_DOMAIN}`],
    );
    await ds.query(
      `DELETE FROM catalogos.usuarios WHERE email_institucional LIKE $1`,
      [`%${EMAIL_DOMAIN}`],
    );
  }

  async function contarResiduos(): Promise<number> {
    const [r] = await ds.query(
      `SELECT (SELECT count(*)::int FROM public.protocolos WHERE titulo LIKE $1)
            + (SELECT count(*)::int FROM catalogos.usuarios WHERE email_institucional LIKE $2)
            + (SELECT count(*)::int FROM public.protocolo_requisitos r
                 JOIN public.protocolos p ON p.id = r.protocolo_id
                WHERE p.titulo LIKE $1) AS c`,
      [`${PREFIX}%`, `%${EMAIL_DOMAIN}`],
    );
    return r.c;
  }

  async function crearProtocolo(
    clave: string,
    conChecklist: boolean,
  ): Promise<{ protocoloId: number; versionId: number }> {
    const [p] = await ds.query(
      `INSERT INTO public.protocolos (titulo, investigador_principal_id, tipo_estudio_id, estado_id, version)
       VALUES ($1, $2, $3, $4, 1) RETURNING id`,
      [`${PREFIX}${clave}`, investigadorId, TIPO_ESTUDIO_IO, ESTADO_EN_CONTROL],
    );
    const [v] = await ds.query(
      `INSERT INTO public.versiones_protocolo (protocolo_id, numero_version, estado_id)
       VALUES ($1, 1, $2) RETURNING id`,
      [p.id, ESTADO_EN_CONTROL],
    );
    await ds.query(
      `UPDATE public.protocolos SET version_actual_id = $1 WHERE id = $2`,
      [v.id, p.id],
    );
    await ds.query(
      `INSERT INTO recepcion.recepciones (version_id, estado_id, creado_por)
       VALUES ($1, $2, $3)`,
      [v.id, ESTADO_INICIADO, investigadorId],
    );
    if (conChecklist) {
      const filas: Array<[string, string, string, number, string | null]> = [
        ['CR_APROBADO', 'APROBADO', 'Aprobado', 3, 'obs aprobado'],
        ['CR_NO_APLICA', 'NO_APLICA', 'No aplica', 0, null],
        ['CR_PRESENTADO', 'PRESENTADO', 'Presentado', 2, 'obs presentado'],
        ['CR_NO_PRESENTADO', 'NO_PRESENTADO', 'No presentado', 0, null],
      ];
      for (const [codigo, estado, nombre, paginas, obs] of filas) {
        await ds.query(
          `INSERT INTO public.protocolo_requisitos
             (protocolo_id, version_id, codigo_requisito, nombre_requisito, estado, numero_paginas, observaciones)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [p.id, v.id, codigo, `${PREFIX}${nombre}`, estado, paginas, obs],
        );
      }
    }
    return { protocoloId: p.id, versionId: v.id };
  }

  async function filasDeVersion(versionId: number): Promise<FilaRequisito[]> {
    return ds.query(
      `SELECT id, codigo_requisito, nombre_requisito, estado, numero_paginas, observaciones
         FROM public.protocolo_requisitos
        WHERE version_id = $1 AND eliminado_en IS NULL
        ORDER BY codigo_requisito`,
      [versionId],
    );
  }

  async function crearSubsanacion(protocoloId: number): Promise<number> {
    const protocolo = await ds
      .getRepository(ProtocolOrmEntity)
      .findOneByOrFail({ id: protocoloId });
    await ds.transaction((manager) =>
      servicio.crearSiguiente(manager, {
        protocolId: protocoloId,
        protocolOrm: protocolo,
        versionNumber: 1,
        userId: investigadorId,
      }),
    );
    const [v2] = await ds.query(
      `SELECT id FROM public.versiones_protocolo WHERE protocolo_id = $1 AND numero_version = 2`,
      [protocoloId],
    );
    return v2.id;
  }

  beforeAll(async () => {
    const dbName = process.env.DB_NAME || '';
    if (!dbName.includes('test')) {
      throw new Error(
        `ABORT: Solo se permite ceish_test_db. DB recibida: '${dbName}'`,
      );
    }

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
        uploadFile: jest.fn().mockResolvedValue(undefined),
        getDownloadUrl: jest.fn().mockResolvedValue('https://test.local/f.pdf'),
        getMetadata: jest.fn().mockResolvedValue({}),
        deleteFile: jest.fn().mockResolvedValue(undefined),
      })
      .compile();

    app = fix.createNestApplication();
    await app.init();

    ds = app.get(DataSource);
    const [{ current_database }] = await ds.query('SELECT current_database()');
    if (!String(current_database).includes('test')) {
      throw new Error(`ABORT: DataSource conectado a '${current_database}'.`);
    }
    servicio = app.get(VersionSubsanacionService);

    await cleanup();
    const hash = await bcrypt.hash(
      `${randomBytes(18).toString('base64url')}Aa1!`,
      10,
    );
    const [u] = await ds.query(
      `INSERT INTO catalogos.usuarios
         (cedula, nombres_completos, email_institucional, password_hash, activo, email_verificado)
       VALUES ($1, $2, $3, $4, true, true) RETURNING id`,
      ['ZZN28INV', `${PREFIX}INVESTIGADOR`, `inv${EMAIL_DOMAIN}`, hash],
    );
    investigadorId = u.id;
  });

  afterAll(async () => {
    if (!ds) return;
    await cleanup();
    const residuos = await contarResiduos();
    if (residuos !== 0) {
      throw new Error(`Residuos ZZ_TEST_N28_2_: ${residuos}`);
    }
    if (app) await app.close();
  });

  it('la v1 conserva ids, estados, observaciones y páginas; la v2 tiene una fila por cada fila de la v1', async () => {
    const { protocoloId, versionId } = await crearProtocolo('A', true);
    const v1Antes = await filasDeVersion(versionId);
    expect(v1Antes).toHaveLength(4);

    const v2Id = await crearSubsanacion(protocoloId);

    expect(await filasDeVersion(versionId)).toEqual(v1Antes);

    const v2 = await filasDeVersion(v2Id);
    expect(v2).toHaveLength(v1Antes.length);
    expect(v2.some((f) => v1Antes.some((a) => a.id === f.id))).toBe(false);

    const porCodigo = Object.fromEntries(
      v2.map((f) => [f.codigo_requisito, f]),
    );
    expect(porCodigo.CR_APROBADO).toMatchObject({
      estado: 'APROBADO',
      numero_paginas: 3,
      observaciones: 'obs aprobado',
    });
    expect(porCodigo.CR_NO_APLICA).toMatchObject({
      estado: 'NO_APLICA',
      numero_paginas: 0,
      observaciones: null,
    });
    expect(porCodigo.CR_PRESENTADO).toMatchObject({
      estado: 'NO_PRESENTADO',
      numero_paginas: 0,
      observaciones: null,
    });
    expect(porCodigo.CR_NO_PRESENTADO).toMatchObject({
      estado: 'NO_PRESENTADO',
      numero_paginas: 0,
      observaciones: null,
    });
  });

  it('no deja duplicados por clave en la v2', async () => {
    const { protocoloId } = await crearProtocolo('B', true);
    const v2Id = await crearSubsanacion(protocoloId);

    const [d] = await ds.query(
      `SELECT count(*)::int AS c FROM (
         SELECT codigo_requisito FROM public.protocolo_requisitos
          WHERE version_id = $1 GROUP BY codigo_requisito HAVING count(*) > 1
       ) x`,
      [v2Id],
    );
    expect(d.c).toBe(0);
  });

  it('la v2 tiene recepción en INICIADO (9) y el protocolo apunta a ella', async () => {
    const { protocoloId } = await crearProtocolo('C', true);
    const v2Id = await crearSubsanacion(protocoloId);

    const [rec] = await ds.query(
      `SELECT estado_id FROM recepcion.recepciones WHERE version_id = $1`,
      [v2Id],
    );
    expect(rec.estado_id).toBe(ESTADO_INICIADO);

    const [p] = await ds.query(
      `SELECT version_actual_id, estado_id FROM public.protocolos WHERE id = $1`,
      [protocoloId],
    );
    expect(p.version_actual_id).toBe(v2Id);
    expect(p.estado_id).toBe(ESTADO_EN_CONTROL);
  });

  it('un protocolo sin checklist no falla y su v2 no tiene filas', async () => {
    const { protocoloId } = await crearProtocolo('D', false);

    const v2Id = await crearSubsanacion(protocoloId);

    expect(v2Id).toBeDefined();
    expect(await filasDeVersion(v2Id)).toEqual([]);
  });
});
