/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument */

/**
 * TSK-015-N28-3 (spec-003 RF-14.4 v1.7.3): lecturas del checklist por versión vigente.
 * v1 y v2 comparten códigos de requisito a propósito. Casos:
 *  - GET checklist/:id devuelve solo las filas de la v2 tras el snapshot de N28-2.
 *  - finalizarRevision y verificarRequisitos usan el estado de la v2 (RECHAZADO) aunque la v1 esté APROBADO.
 *  - documentos de la v1 y documentos sin version_id no aparecen en la vista de la v2.
 *  - subir o actualizar un requisito de la v1 responde 409 y no cambia la v1.
 *  - protocolo con v2 sin filas: checklist vacío, sin error.
 * Datos ZZ_TEST_N28_3_ (solo ceish_test_db). Residuos = 0.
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
import {
  BadRequestException,
  ConflictException,
  INestApplication,
} from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { GlobalValidationPipe } from '../src/shared/pipes/validation.pipe';
import { ResponseInterceptor } from '../src/shared/interceptors/response.interceptor';
import { IEmailServicePort } from '../src/modules/notifications/domain/ports/email.service.port';
import { AuditService } from '../src/modules/audit/application/services/audit.service';
import { IStorageService } from '../src/shared/storage/domain/ports/storage.service.port';
import { VersionSubsanacionService } from '../src/modules/resolutions/application/services/version-subsanacion.service';
import { ReceptionService } from '../src/modules/reception/application/services/reception.service';
import { RequirementsService } from '../src/modules/protocols/application/services/requirements.service';
import { ProtocolOrmEntity } from '../src/modules/protocols/infrastructure/database/protocol.entity.orm';
import { StudyTypeCode } from '../src/modules/protocols/domain/enums/study-type.enum';
import { Permission } from '../src/shared/enums/permission.enum';

const PREFIX = 'ZZ_TEST_N28_3_';
const EMAIL_DOMAIN = '@e2e-n28-3.test';
const TIPO_ESTUDIO_IO = 5;
const ESTADO_EN_CONTROL = 21;

type Fila = { id: number; codigo_requisito: string; estado: string };

describe('TSK-015-N28-3 — lecturas del checklist por versión vigente (ceish_test_db)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let snapshot: VersionSubsanacionService;
  let recepcion: ReceptionService;
  let investigadorId: number;
  let investigadorToken: string;
  // Códigos obligatorios para IO según el catálogo (mismos flags que el protocolo de prueba).
  let requeridos: Array<{ code: string; name: string }> = [];

  const api = () => request(app.getHttpServer());

  async function cleanup(): Promise<void> {
    const protocolos = `SELECT id FROM public.protocolos WHERE titulo LIKE '${PREFIX}%'`;
    await ds.query(
      `DELETE FROM recepcion.documentos WHERE protocolo_id IN (${protocolos})`,
    );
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
            + (SELECT count(*)::int FROM catalogos.usuarios WHERE email_institucional LIKE $2) AS c`,
      [`${PREFIX}%`, `%${EMAIL_DOMAIN}`],
    );
    return r.c;
  }

  /** Crea un protocolo con v1 y, si se pide, filas de checklist de la v1 (todas APROBADO). */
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
       VALUES ($1, 9, $2)`,
      [v.id, investigadorId],
    );
    if (conChecklist) {
      for (const r of requeridos) {
        await ds.query(
          `INSERT INTO public.protocolo_requisitos
             (protocolo_id, version_id, codigo_requisito, nombre_requisito, estado)
           VALUES ($1, $2, $3, $4, 'APROBADO')`,
          [p.id, v.id, r.code, `${PREFIX}${r.code}`],
        );
      }
    }
    return { protocoloId: p.id, versionId: v.id };
  }

  async function crearSubsanacion(protocoloId: number): Promise<number> {
    const protocolo = await ds
      .getRepository(ProtocolOrmEntity)
      .findOneByOrFail({ id: protocoloId });
    await ds.transaction((manager) =>
      snapshot.crearSiguiente(manager, {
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

  async function filas(versionId: number): Promise<Fila[]> {
    return ds.query(
      `SELECT id, codigo_requisito, estado FROM public.protocolo_requisitos
        WHERE version_id = $1 ORDER BY id`,
      [versionId],
    );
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
        sendReceptionIncomplete: jest.fn().mockResolvedValue(undefined),
        sendReceptionComplete: jest.fn().mockResolvedValue(undefined),
        notifyPresidentNewProtocol: jest.fn().mockResolvedValue(undefined),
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
    app.setGlobalPrefix('api');
    app.useGlobalInterceptors(new ResponseInterceptor()); // igual que main.ts
    app.useGlobalPipes(new GlobalValidationPipe());
    await app.init();

    ds = app.get(DataSource);
    const [{ current_database }] = await ds.query('SELECT current_database()');
    if (!String(current_database).includes('test')) {
      throw new Error(`ABORT: DataSource conectado a '${current_database}'.`);
    }
    snapshot = app.get(VersionSubsanacionService);
    recepcion = app.get(ReceptionService);

    await cleanup();

    const password = `${randomBytes(18).toString('base64url')}Aa1!`;
    const hash = await bcrypt.hash(password, 10);
    const [u] = await ds.query(
      `INSERT INTO catalogos.usuarios
         (cedula, nombres_completos, email_institucional, password_hash, activo, email_verificado)
       VALUES ($1, $2, $3, $4, true, true) RETURNING id`,
      ['ZZN3INV1', `${PREFIX}INVESTIGADOR`, `inv${EMAIL_DOMAIN}`, hash],
    );
    investigadorId = u.id;
    await ds.query(
      `INSERT INTO catalogos.usuarios_roles (usuario_id, rol_id)
       SELECT $1, id FROM catalogos.roles WHERE codigo = 'INVESTIGADOR'`,
      [investigadorId],
    );

    const login = await api()
      .post('/api/auth/login')
      .send({ email: `inv${EMAIL_DOMAIN}`, password });
    const token: unknown = login.body?.data?.access_token;
    if (login.status !== 201 || typeof token !== 'string') {
      throw new Error(`Login de INVESTIGADOR falló con status ${login.status}`);
    }
    investigadorToken = token;

    const calculados = await app
      .get(RequirementsService)
      .calcularRequeridos(StudyTypeCode.IO, {
        muestras: false,
        vulnerable: false,
        multicentrico: false,
        institucionesPublicas: false,
        poblacionIndigena: false,
        tesis: false,
      });
    requeridos = calculados
      .filter((r) => r.isRequired)
      .map((r) => ({ code: r.code, name: r.name }));
    if (requeridos.length === 0) {
      throw new Error(
        'El catálogo no devuelve requisitos obligatorios para IO',
      );
    }
  });

  afterAll(async () => {
    if (!ds) return;
    await cleanup();
    const residuos = await contarResiduos();
    if (residuos !== 0) {
      throw new Error(`Residuos ZZ_TEST_N28_3_: ${residuos}`);
    }
    if (app) await app.close();
  });

  describe('P1: v2 con el mismo código que la v1 (APROBADO en v1, RECHAZADO en v2)', () => {
    let protocoloId: number;
    let v1Ids: number[];
    let v2Ids: number[];
    let v2Id: number;

    beforeAll(async () => {
      const p = await crearProtocolo('P1', true);
      protocoloId = p.protocoloId;
      v1Ids = (await filas(p.versionId)).map((f) => f.id);
      v2Id = await crearSubsanacion(protocoloId);
      // Simula que Secretaría rechaza el primer requisito en la v2.
      await ds.query(
        `UPDATE public.protocolo_requisitos SET estado = 'RECHAZADO'
          WHERE version_id = $1 AND codigo_requisito = $2`,
        [v2Id, requeridos[0].code],
      );
      v2Ids = (await filas(v2Id)).map((f) => f.id);
    });

    it('GET checklist/:id devuelve solo las filas de la v2', async () => {
      const res = await api()
        .get(`/api/protocols/checklist/${protocoloId}`)
        .set('Authorization', `Bearer ${investigadorToken}`);

      expect(res.status).toBe(200);
      const ids = (res.body.data as Array<{ id: number }>).map((r) => r.id);
      expect(ids.sort((a, b) => a - b)).toEqual(
        [...v2Ids].sort((a, b) => a - b),
      );
      expect(ids.some((id) => v1Ids.includes(id))).toBe(false);
    });

    it('getValidationDetail muestra solo las filas de la v2', async () => {
      const detalle = await recepcion.getValidationDetail(
        protocoloId,
        investigadorId,
        [Permission.RECEPTION_VIEW],
      );

      const ids = detalle.checklist.map((r) => r.id);
      expect(ids.sort((a, b) => a - b)).toEqual(
        [...v2Ids].sort((a, b) => a - b),
      );
    });

    it('finalizarRevision usa el estado de la v2: el requisito queda como «requiere corrección»', async () => {
      const resultado = await recepcion.finalizarRevision(protocoloId);

      expect(resultado.status).toBe('INCOMPLETO');
      expect(resultado.missingItems).toContain(
        `- ${requeridos[0].name} requiere corrección (Sin observaciones específicas)`,
      );
    });

    it('verificarRequisitos con el requisito RECHAZADO en la v2 responde 400 aunque la v1 esté APROBADO', async () => {
      // TSK-015-DT01 (RF-14.18): el finalize anterior dejó la recepción de la v2 en INCOMPLETO
      // (cerrada → 409). Se reabre como lo hace el reenvío del investigador (11 → 15).
      await ds.query(
        `UPDATE recepcion.recepciones SET estado_id = 15 WHERE version_id = $1`,
        [v2Id],
      );
      await expect(
        recepcion.verificarRequisitos(protocoloId, true),
      ).rejects.toThrow(BadRequestException);
      await expect(
        recepcion.verificarRequisitos(protocoloId, true),
      ).rejects.toThrow(requeridos[0].name);
    });

    it('la v1 conserva sus estados (APROBADO) tras las lecturas', async () => {
      const [v1] = await ds.query(
        `SELECT id FROM public.versiones_protocolo WHERE protocolo_id = $1 AND numero_version = 1`,
        [protocoloId],
      );
      const estadosV1 = await filas(v1.id);
      expect(estadosV1.every((f) => f.estado === 'APROBADO')).toBe(true);
    });
  });

  describe('P2: documentos según la versión', () => {
    let protocoloId: number;
    let docV2Id: number;

    beforeAll(async () => {
      const p = await crearProtocolo('P2', true);
      protocoloId = p.protocoloId;
      const v2Id = await crearSubsanacion(protocoloId);
      const [reqV1] = await ds.query(
        `SELECT id FROM public.protocolo_requisitos WHERE version_id = $1 LIMIT 1`,
        [p.versionId],
      );
      const [reqV2] = await ds.query(
        `SELECT id FROM public.protocolo_requisitos WHERE version_id = $1 LIMIT 1`,
        [v2Id],
      );
      const insertDoc = async (versionId: number | null, reqId: number) =>
        (
          await ds.query(
            `INSERT INTO recepcion.documentos
               (protocolo_id, version_id, requisito_id, nombre_archivo, ruta, subido_por)
             VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
            [
              protocoloId,
              versionId,
              reqId,
              `${PREFIX}doc.pdf`,
              `protocols/${protocoloId}/doc.pdf`,
              investigadorId,
            ],
          )
        )[0].id as number;
      await insertDoc(p.versionId, reqV1.id); // documento de la v1
      await insertDoc(null, reqV2.id); // documento sin version_id
      docV2Id = await insertDoc(v2Id, reqV2.id); // documento de la v2
    });

    it('la vista de la v2 muestra solo sus documentos; los de la v1 y los sin version_id no aparecen', async () => {
      const documentos = await recepcion.getDocuments(protocoloId);

      expect(documentos.map((d) => d.id)).toEqual([docV2Id]);
    });
  });

  describe('P3: subida y actualización hacia requisitos de la v1', () => {
    let protocoloId: number;
    let v1RequisitoId: number;
    let v2RequisitoId: number;
    let v2Id: number;

    beforeAll(async () => {
      const p = await crearProtocolo('P3', true);
      protocoloId = p.protocoloId;
      v1RequisitoId = (await filas(p.versionId))[0].id;
      v2Id = await crearSubsanacion(protocoloId);
      v2RequisitoId = (await filas(v2Id))[0].id;
      // TSK-015-N28-5: las filas APROBADO sin solicitud de la v2 son espejos (no admiten subida).
      // Para probar la subida aceptada se marca la fila como solicitada (CORREGIR, origen CARTA).
      // Las cuatro columnas de solicitud van juntas (ck_protocolo_requisitos_solicitud_coherencia).
      await ds.query(
        `UPDATE public.protocolo_requisitos
            SET estado = 'NO_PRESENTADO', solicitud_tipo = 'CORREGIR', solicitud_origen = 'CARTA',
                solicitado_por = $2, solicitado_en = now()
          WHERE id = $1`,
        [v2RequisitoId, investigadorId],
      );
    });

    const dto = (requirementId: number) => ({
      protocolId: protocoloId,
      requirementId,
      fileName: `${PREFIX}doc.pdf`,
      path: `protocols/${protocoloId}/requirements/${requirementId}/doc.pdf`,
      pageCount: 1,
      sizeBytes: 10,
    });

    it('uploadDocument con un requisito de la v1 responde 409 en español', async () => {
      await expect(
        recepcion.uploadDocument(dto(v1RequisitoId) as never, investigadorId),
      ).rejects.toThrow(
        new ConflictException(
          'El requisito no pertenece a la versión vigente del protocolo.',
        ),
      );
    });

    it('updateRequirementStatus sobre un requisito de la v1 responde 409 y no cambia la v1', async () => {
      await expect(
        recepcion.updateRequirementStatus(
          protocoloId,
          v1RequisitoId,
          'PRESENTADO' as never,
        ),
      ).rejects.toThrow(ConflictException);
      const [fila] = await ds.query(
        `SELECT estado FROM public.protocolo_requisitos WHERE id = $1`,
        [v1RequisitoId],
      );
      expect(fila.estado).toBe('APROBADO');
    });

    it('uploadDocument con un requisito de la v2 se acepta y el documento queda en la v2', async () => {
      const documento = await recepcion.uploadDocument(
        dto(v2RequisitoId) as never,
        investigadorId,
      );
      const [fila] = await ds.query(
        `SELECT version_id FROM recepcion.documentos WHERE id = $1`,
        [documento.id],
      );
      expect(fila.version_id).toBe(v2Id);
    });

    it('uploadDocument sobre un espejo APROBADO de la v2 responde 409 (TSK-015-N28-5)', async () => {
      const espejo = (await filas(v2Id)).find((f) => f.estado === 'APROBADO');
      expect(espejo).toBeDefined();
      await expect(
        recepcion.uploadDocument(dto(espejo?.id ?? 0) as never, investigadorId),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('P4: la v2 no tiene filas de checklist', () => {
    let protocoloId: number;

    beforeAll(async () => {
      const p = await crearProtocolo('P4', false);
      protocoloId = p.protocoloId;
      await crearSubsanacion(protocoloId);
    });

    it('getValidationDetail devuelve checklist vacío sin error', async () => {
      const detalle = await recepcion.getValidationDetail(
        protocoloId,
        investigadorId,
        [Permission.RECEPTION_VIEW],
      );
      expect(detalle.checklist).toEqual([]);
    });

    it('GET checklist/:id responde 200 con lista vacía', async () => {
      const res = await api()
        .get(`/api/protocols/checklist/${protocoloId}`)
        .set('Authorization', `Bearer ${investigadorToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data).toEqual([]);
    });

    it('finalizarRevision no falla: deja los requisitos como faltantes', async () => {
      const resultado = await recepcion.finalizarRevision(protocoloId);
      expect(resultado.status).toBe('INCOMPLETO');
      expect(resultado.missingItems?.length).toBe(requeridos.length);
    });
  });
});
