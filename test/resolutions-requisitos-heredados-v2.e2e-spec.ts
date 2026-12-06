/**
 * TSK-015-N28-5 (spec-003 RF-14.7 v1.7.5): requisitos heredados como fila espejo en la v2.0.
 * Casos:
 *  - la v2.0 recibe un documento espejo (misma clave de almacenamiento) solo para APROBADO sin solicitud;
 *    el origen es el de id mayor entre los de la v1.0 con la misma clave;
 *  - CORREGIR, AGREGAR, APROBADO sin documento y NO_PRESENTADO no reciben documento copiado;
 *  - la v1.0 no cambia;
 *  - checklist con esReferencia solo en espejos con documento;
 *  - subida, cambio de estado y validación sobre el espejo → 409; sobre solicitado o NO_PRESENTADO → permitido;
 *  - RF-14.8: finalizar bloquea mientras haya solicitudes sin documento;
 *  - la descarga por la clave copiada sigue permitida para el protocolo.
 * Datos ZZ_TEST_N28_5_ (solo ceish_test_db). Residuos = 0.
 */

jest.mock('../src/shared/middleware/dos-defense.config', () => {
  const actual = jest.requireActual<
    typeof import('../src/shared/middleware/dos-defense.config')
  >('../src/shared/middleware/dos-defense.config');
  return {
    ...actual,
    DOS_DEFENSE_CONFIG: {
      ...actual.DOS_DEFENSE_CONFIG,
      MAX_PETICIONES: 10_000,
      MAX_PETICIONES_AUTH: 10_000,
      MAX_PETICIONES_MEDIA: 10_000,
      MAX_INFRACCIONES: 10_000,
      DURACION_BLOQUEO_MS: 0,
    },
  };
});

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
import { ConflictException, INestApplication } from '@nestjs/common';
import type { Server } from 'http';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { GlobalValidationPipe } from '../src/shared/pipes/validation.pipe';
import { ResponseInterceptor } from '../src/shared/interceptors/response.interceptor';
import { IEmailServicePort } from '../src/modules/notifications/domain/ports/email.service.port';
import { AuditService } from '../src/modules/audit/application/services/audit.service';
import { IStorageService } from '../src/shared/storage/domain/ports/storage.service.port';
import {
  SolicitudResuelta,
  VersionSubsanacionService,
} from '../src/modules/resolutions/application/services/version-subsanacion.service';
import { ReceptionService } from '../src/modules/reception/application/services/reception.service';
import { RequirementsService } from '../src/modules/protocols/application/services/requirements.service';
import { ProtocolOrmEntity } from '../src/modules/protocols/infrastructure/database/protocol.entity.orm';
import { StudyTypeCode } from '../src/modules/protocols/domain/enums/study-type.enum';
import { Permission } from '../src/shared/enums/permission.enum';
import { StorageKeyAccessPolicy } from '../src/modules/storage-access/application/storage-key-access.policy';

const PREFIX = 'ZZ_TEST_N28_5_';
const EMAIL_DOMAIN = '@e2e-n28-5.test';
const TIPO_ESTUDIO_IO = 5;
const ESTADO_EN_CONTROL = 21;
const CODIGO_AGREGADO = `${PREFIX}AGREGADO`;

type Fila = { id: number; codigo_requisito: string; estado: string };
type DocumentoV1 = { id: number; ruta: string; version_id: number | null };
type Espejo = {
  id: number;
  requisito_id: number;
  ruta: string;
  version_id: number;
  nombre_archivo: string;
  numero_hojas: number;
  hash_checksum: string;
  tamano_bytes: string;
  es_confidencial: boolean;
  validado_secretaria: boolean;
  subido_por: number;
};

describe('TSK-015-N28-5 — requisitos heredados como fila espejo en la v2.0 (ceish_test_db)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let snapshot: VersionSubsanacionService;
  let recepcion: ReceptionService;
  let politicaAcceso: StorageKeyAccessPolicy;
  let investigadorId: number;
  // Códigos obligatorios para IO según el catálogo (mismos flags que el protocolo de prueba).
  let requeridos: Array<{ code: string; name: string }> = [];

  const api = () => request(app.getHttpServer() as Server);

  /** Consulta tipada: el DataSource devuelve `any`; el tipo lo fija quien llama. */
  async function consulta<T>(sql: string, params?: unknown[]): Promise<T> {
    return ds.query<T>(sql, params);
  }

  async function cleanup(): Promise<void> {
    const protocolos = `SELECT id FROM public.protocolos WHERE titulo LIKE '${PREFIX}%'`;
    await ds.query(
      `DELETE FROM recepcion.validaciones_documento WHERE documento_id IN
         (SELECT id FROM recepcion.documentos WHERE protocolo_id IN (${protocolos}))`,
    );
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
    const [r] = await consulta<Array<{ c: number }>>(
      `SELECT (SELECT count(*)::int FROM public.protocolos WHERE titulo LIKE $1)
            + (SELECT count(*)::int FROM catalogos.usuarios WHERE email_institucional LIKE $2) AS c`,
      [`${PREFIX}%`, `%${EMAIL_DOMAIN}`],
    );
    return r.c;
  }

  /**
   * Protocolo con v1 y checklist de la v1. Estados por posición en `requeridos`:
   * 0 APROBADO con dos documentos (el de id mayor, sin version_id, es el origen del espejo),
   * 1 APROBADO sin documento, 2 RECHAZADO con documento, 3 APROBADO con documento (se solicita CORREGIR),
   * el resto NO_PRESENTADO.
   */
  async function crearProtocoloV1(): Promise<{
    protocoloId: number;
    v1Id: number;
  }> {
    const [p] = await consulta<Array<{ id: number }>>(
      `INSERT INTO public.protocolos (titulo, investigador_principal_id, tipo_estudio_id, estado_id, version)
       VALUES ($1, $2, $3, $4, 1) RETURNING id`,
      [`${PREFIX}ESP`, investigadorId, TIPO_ESTUDIO_IO, ESTADO_EN_CONTROL],
    );
    const [v] = await consulta<Array<{ id: number }>>(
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
    const estados = ['APROBADO', 'APROBADO', 'RECHAZADO', 'APROBADO'];
    for (let i = 0; i < requeridos.length; i++) {
      await ds.query(
        `INSERT INTO public.protocolo_requisitos
           (protocolo_id, version_id, codigo_requisito, nombre_requisito, estado)
         VALUES ($1, $2, $3, $4, $5)`,
        [
          p.id,
          v.id,
          requeridos[i].code,
          requeridos[i].name,
          i < estados.length ? estados[i] : 'NO_PRESENTADO',
        ],
      );
    }
    return { protocoloId: p.id, v1Id: v.id };
  }

  async function insertarDocumento(
    protocoloId: number,
    versionId: number | null,
    requisitoId: number,
    ruta: string,
    validado: boolean,
  ): Promise<number> {
    const [d] = await consulta<Array<{ id: number }>>(
      `INSERT INTO recepcion.documentos
         (protocolo_id, version_id, requisito_id, nombre_archivo, ruta, numero_hojas,
          hash_checksum, "tamaño_bytes", es_confidencial, validado_secretaria, subido_por)
       VALUES ($1, $2, $3, $4, $5, 2, $6, 1234, true, $7, $8) RETURNING id`,
      [
        protocoloId,
        versionId,
        requisitoId,
        `${PREFIX}doc.pdf`,
        ruta,
        'a'.repeat(64),
        validado,
        investigadorId,
      ],
    );
    return d.id;
  }

  async function filas(versionId: number): Promise<Fila[]> {
    return consulta<Fila[]>(
      `SELECT id, codigo_requisito, estado FROM public.protocolo_requisitos
        WHERE version_id = $1 ORDER BY id`,
      [versionId],
    );
  }

  async function crearSubsanacion(
    protocoloId: number,
    solicitudes: SolicitudResuelta[],
  ): Promise<number> {
    const protocolo = await ds
      .getRepository(ProtocolOrmEntity)
      .findOneByOrFail({ id: protocoloId });
    await ds.transaction((manager) =>
      snapshot.crearSiguiente(manager, {
        protocolId: protocoloId,
        protocolOrm: protocolo,
        versionNumber: 1,
        userId: investigadorId,
        solicitudes,
      }),
    );
    const [v2] = await consulta<Array<{ id: number }>>(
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
    const [{ current_database }] = await consulta<
      Array<{ current_database: string }>
    >('SELECT current_database()');
    if (!String(current_database).includes('test')) {
      throw new Error(`ABORT: DataSource conectado a '${current_database}'.`);
    }
    snapshot = app.get(VersionSubsanacionService);
    recepcion = app.get(ReceptionService);
    politicaAcceso = app.get(StorageKeyAccessPolicy);

    await cleanup();

    const password = `${randomBytes(18).toString('base64url')}Aa1!`;
    const hash = await bcrypt.hash(password, 10);
    const [u] = await consulta<Array<{ id: number }>>(
      `INSERT INTO catalogos.usuarios
         (cedula, nombres_completos, email_institucional, password_hash, activo, email_verificado)
       VALUES ($1, $2, $3, $4, true, true) RETURNING id`,
      ['ZZN5INV1', `${PREFIX}INVESTIGADOR`, `inv${EMAIL_DOMAIN}`, hash],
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
    if (login.status !== 201) {
      throw new Error(`Login de INVESTIGADOR falló con status ${login.status}`);
    }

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
    if (requeridos.length < 4) {
      throw new Error(
        'El catálogo devuelve menos de 4 requisitos obligatorios para IO',
      );
    }
  });

  afterAll(async () => {
    if (!ds) return;
    await cleanup();
    const residuos = await contarResiduos();
    if (residuos !== 0) {
      throw new Error(`Residuos ZZ_TEST_N28_5_: ${residuos}`);
    }
    if (app) await app.close();
  });

  describe('crearSiguiente con documentos en la v1.0 y solicitud CORREGIR', () => {
    let protocoloId: number;
    let v1Id: number;
    let v2Id: number;
    let v1FilasAntes: Fila[];
    let v1DocsAntes: DocumentoV1[];
    let docOrigenMayor: number;
    let v2RequisitoIds: Record<string, number>;

    beforeAll(async () => {
      const p = await crearProtocoloV1();
      protocoloId = p.protocoloId;
      v1Id = p.v1Id;
      const f1 = await filas(v1Id);
      // Dos documentos para el requisito 0: el de id mayor (sin version_id) es el origen del espejo.
      await insertarDocumento(
        protocoloId,
        v1Id,
        f1[0].id,
        'protocols/ZZ/menor.pdf',
        true,
      );
      docOrigenMayor = await insertarDocumento(
        protocoloId,
        null,
        f1[0].id,
        'protocols/ZZ/mayor.pdf',
        true,
      );
      await insertarDocumento(
        protocoloId,
        v1Id,
        f1[2].id,
        'protocols/ZZ/rechazado.pdf',
        true,
      );
      await insertarDocumento(
        protocoloId,
        v1Id,
        f1[3].id,
        'protocols/ZZ/corregir.pdf',
        true,
      );
      v1FilasAntes = await filas(v1Id);
      v1DocsAntes = await consulta<DocumentoV1[]>(
        `SELECT id, ruta, version_id FROM recepcion.documentos
          WHERE protocolo_id = $1 ORDER BY id`,
        [protocoloId],
      );

      v2Id = await crearSubsanacion(protocoloId, [
        { tipo: 'CORREGIR', clave: requeridos[3].code },
        {
          tipo: 'AGREGAR',
          codigo: CODIGO_AGREGADO,
          nombre: `${PREFIX}AGREGADO`,
        },
      ]);

      const f2 = await filas(v2Id);
      v2RequisitoIds = Object.fromEntries(
        f2.map((f) => [f.codigo_requisito, f.id]),
      );
    });

    it('la v2.0 recibe un espejo del APROBADO con el documento de id mayor (misma clave de almacenamiento)', async () => {
      const [espejo] = await consulta<Espejo[]>(
        `SELECT id, requisito_id, ruta, version_id, nombre_archivo, numero_hojas,
                hash_checksum, "tamaño_bytes" AS tamano_bytes, es_confidencial,
                validado_secretaria, subido_por
           FROM recepcion.documentos
          WHERE protocolo_id = $1 AND version_id = $2 AND requisito_id = $3`,
        [protocoloId, v2Id, v2RequisitoIds[requeridos[0].code]],
      );

      expect(espejo).toBeDefined();
      expect(espejo.id).not.toBe(docOrigenMayor);
      expect(espejo.ruta).toBe('protocols/ZZ/mayor.pdf');
      expect(espejo.nombre_archivo).toBe(`${PREFIX}doc.pdf`);
      expect(espejo.numero_hojas).toBe(2);
      expect(espejo.hash_checksum).toBe('a'.repeat(64));
      expect(String(espejo.tamano_bytes)).toBe('1234');
      expect(espejo.es_confidencial).toBe(true);
      expect(espejo.validado_secretaria).toBe(true);
      expect(espejo.subido_por).toBe(investigadorId);
    });

    it('CORREGIR, AGREGAR, APROBADO sin documento y NO_PRESENTADO no reciben documento copiado', async () => {
      const docsV2 = await consulta<Array<{ requisito_id: number }>>(
        `SELECT requisito_id FROM recepcion.documentos
          WHERE protocolo_id = $1 AND version_id = $2`,
        [protocoloId, v2Id],
      );
      expect(docsV2.map((d) => d.requisito_id)).toEqual([
        v2RequisitoIds[requeridos[0].code],
      ]);
    });

    it('la v1.0 no cambia: mismas filas, estados y documentos', async () => {
      expect(await filas(v1Id)).toEqual(v1FilasAntes);
      const despues = await consulta<DocumentoV1[]>(
        `SELECT id, ruta, version_id FROM recepcion.documentos
          WHERE protocolo_id = $1 ORDER BY id`,
        [protocoloId],
      );
      const idsV1 = new Set(v1DocsAntes.map((d) => d.id));
      expect(despues.filter((d) => idsV1.has(d.id))).toEqual(v1DocsAntes);
    });

    it('la fila CORREGIR queda NO_PRESENTADO con solicitud y sin documento', async () => {
      const [fila] = await consulta<
        Array<{ estado: string; solicitud_tipo: string }>
      >(
        `SELECT estado, solicitud_tipo FROM public.protocolo_requisitos WHERE id = $1`,
        [v2RequisitoIds[requeridos[3].code]],
      );
      expect(fila.estado).toBe('NO_PRESENTADO');
      expect(fila.solicitud_tipo).toBe('CORREGIR');
    });

    it('getValidationDetail marca esReferencia solo en el espejo con documento', async () => {
      const detalle = await recepcion.getValidationDetail(
        protocoloId,
        investigadorId,
        [Permission.RECEPTION_VIEW],
      );
      const porId = new Map(detalle.checklist.map((r) => [r.id, r]));

      expect(porId.get(v2RequisitoIds[requeridos[0].code])?.esReferencia).toBe(
        true,
      );
      expect(porId.get(v2RequisitoIds[requeridos[1].code])?.esReferencia).toBe(
        false,
      );
      expect(porId.get(v2RequisitoIds[requeridos[3].code])?.esReferencia).toBe(
        false,
      );
    });

    it('descarga por la clave copiada: la política permite leer el espejo al investigador del protocolo', async () => {
      const [espejo] = await consulta<Array<{ id: number }>>(
        `SELECT id FROM recepcion.documentos
          WHERE protocolo_id = $1 AND version_id = $2`,
        [protocoloId, v2Id],
      );
      await expect(
        politicaAcceso.assertCanReadDocument(espejo.id, {
          id: investigadorId,
          permissions: [],
        }),
      ).resolves.toBeUndefined();
    });

    it('el espejo con documento: subida, cambio de estado y validación responden 409', async () => {
      const [espejo] = await consulta<Array<{ id: number }>>(
        `SELECT id FROM recepcion.documentos WHERE protocolo_id = $1 AND version_id = $2`,
        [protocoloId, v2Id],
      );
      const requisitoEspejo = v2RequisitoIds[requeridos[0].code];

      await expect(
        recepcion.uploadDocument(
          {
            protocolId: protocoloId,
            requirementId: requisitoEspejo,
            fileName: `${PREFIX}nuevo.pdf`,
            path: `protocols/${protocoloId}/v2/requirements/${requisitoEspejo}/nuevo.pdf`,
            pageCount: 1,
            sizeBytes: 10,
          } as never,
          investigadorId,
        ),
      ).rejects.toThrow(ConflictException);

      await expect(
        recepcion.updateRequirementStatus(
          protocoloId,
          requisitoEspejo,
          'RECHAZADO' as never,
        ),
      ).rejects.toThrow(ConflictException);
      const [fila] = await consulta<Array<{ estado: string }>>(
        `SELECT estado FROM public.protocolo_requisitos WHERE id = $1`,
        [requisitoEspejo],
      );
      expect(fila.estado).toBe('APROBADO');

      await expect(
        recepcion.validateDocument(espejo.id, investigadorId, 1),
      ).rejects.toThrow(ConflictException);
      const [validaciones] = await consulta<Array<{ c: number }>>(
        `SELECT count(*)::int AS c FROM recepcion.validaciones_documento WHERE documento_id = $1`,
        [espejo.id],
      );
      expect(validaciones.c).toBe(0);
    });

    it('el espejo sin documento (APROBADO sin archivo) también responde 409 al subir', async () => {
      await expect(
        recepcion.uploadDocument(
          {
            protocolId: protocoloId,
            requirementId: v2RequisitoIds[requeridos[1].code],
            fileName: `${PREFIX}nuevo.pdf`,
            path: `protocols/${protocoloId}/v2/requirements/${v2RequisitoIds[requeridos[1].code]}/nuevo.pdf`,
            pageCount: 1,
            sizeBytes: 10,
          } as never,
          investigadorId,
        ),
      ).rejects.toThrow(
        'no admite subida ni cambios en esta versión del protocolo',
      );
    });

    it('RF-14.8: finalizar sigue bloqueado mientras haya solicitudes sin documento', async () => {
      const error = await recepcion.finalizarRevision(protocoloId).then(
        () => null,
        (e: Error) => e,
      );
      expect(error?.message ?? '').toContain(
        'Hay requisitos solicitados por la Secretaría sin documento en la versión vigente',
      );
      expect(error?.message ?? '').toContain(`${PREFIX}AGREGADO`);
    });

    it('solicitados y NO_PRESENTADO sin solicitud sí admiten subida; con la solicitud cubierta, RF-14.8 deja de bloquear', async () => {
      const corregir = await recepcion.uploadDocument(
        {
          protocolId: protocoloId,
          requirementId: v2RequisitoIds[requeridos[3].code],
          fileName: `${PREFIX}corregido.pdf`,
          path: `protocols/${protocoloId}/v2/requirements/${v2RequisitoIds[requeridos[3].code]}/corregido.pdf`,
          pageCount: 1,
          sizeBytes: 10,
        } as never,
        investigadorId,
      );
      expect(corregir.versionId).toBe(v2Id);

      const agregado = await recepcion.uploadDocument(
        {
          protocolId: protocoloId,
          requirementId: v2RequisitoIds[CODIGO_AGREGADO],
          fileName: `${PREFIX}agregado.pdf`,
          path: `protocols/${protocoloId}/v2/requirements/${v2RequisitoIds[CODIGO_AGREGADO]}/agregado.pdf`,
          pageCount: 1,
          sizeBytes: 10,
        } as never,
        investigadorId,
      );
      expect(agregado.versionId).toBe(v2Id);

      const noPresentado = await recepcion.uploadDocument(
        {
          protocolId: protocoloId,
          requirementId: v2RequisitoIds[requeridos[2].code],
          fileName: `${PREFIX}rechazado.pdf`,
          path: `protocols/${protocoloId}/v2/requirements/${v2RequisitoIds[requeridos[2].code]}/rechazado.pdf`,
          pageCount: 1,
          sizeBytes: 10,
        } as never,
        investigadorId,
      );
      expect(noPresentado.versionId).toBe(v2Id);

      const [fila] = await consulta<Array<{ estado: string }>>(
        `SELECT estado FROM public.protocolo_requisitos WHERE id = $1`,
        [v2RequisitoIds[requeridos[3].code]],
      );
      expect(fila.estado).toBe('PRESENTADO');

      const error = await recepcion.finalizarRevision(protocoloId).then(
        () => null,
        (e: Error) => e,
      );
      expect(error?.message ?? '').not.toContain(
        'sin documento en la versión vigente',
      );
    });

    it('uploadDocument por código sobre el espejo responde 409 y no guarda (TSK-015-N28-5)', async () => {
      await expect(
        recepcion.uploadDocument(
          {
            protocolId: protocoloId,
            requirementCode: requeridos[0].code,
            fileName: `${PREFIX}por-codigo.pdf`,
            path: `protocols/${protocoloId}/v2/requirements/${v2RequisitoIds[requeridos[0].code]}/por-codigo.pdf`,
            pageCount: 1,
            sizeBytes: 10,
          } as never,
          investigadorId,
        ),
      ).rejects.toThrow(
        'no admite subida ni cambios en esta versión del protocolo',
      );

      const [n] = await consulta<Array<{ c: number }>>(
        `SELECT count(*)::int AS c FROM recepcion.documentos
          WHERE protocolo_id = $1 AND nombre_archivo = $2`,
        [protocoloId, `${PREFIX}por-codigo.pdf`],
      );
      expect(n.c).toBe(0);
    });

    it('una fila solicitada que llega a APROBADO no admite nueva subida en la v2 (409, TSK-015-N28-5)', async () => {
      const requisito = v2RequisitoIds[requeridos[3].code];
      const [doc] = await consulta<Array<{ id: number }>>(
        `SELECT id FROM recepcion.documentos
          WHERE requisito_id = $1 AND version_id = $2 ORDER BY id DESC LIMIT 1`,
        [requisito, v2Id],
      );
      // Validación real del documento (APROBADO = 1): la fila pasa a APROBADO.
      await recepcion.validateDocument(doc.id, investigadorId, 1);
      const [fila] = await consulta<Array<{ estado: string }>>(
        `SELECT estado FROM public.protocolo_requisitos WHERE id = $1`,
        [requisito],
      );
      expect(fila.estado).toBe('APROBADO');

      await expect(
        recepcion.uploadDocument(
          {
            protocolId: protocoloId,
            requirementId: requisito,
            fileName: `${PREFIX}tras-aprobar.pdf`,
            path: `protocols/${protocoloId}/v2/requirements/${requisito}/tras-aprobar.pdf`,
            pageCount: 1,
            sizeBytes: 10,
          } as never,
          investigadorId,
        ),
      ).rejects.toThrow(
        'ya fue aprobado en esta versión del protocolo y no admite una nueva subida.',
      );

      const [n] = await consulta<Array<{ c: number }>>(
        `SELECT count(*)::int AS c FROM recepcion.documentos
          WHERE protocolo_id = $1 AND nombre_archivo = $2`,
        [protocoloId, `${PREFIX}tras-aprobar.pdf`],
      );
      expect(n.c).toBe(0);
    });

    it('la v1.0 sigue sin cambios tras las subidas de la v2.0', async () => {
      expect(await filas(v1Id)).toEqual(v1FilasAntes);
    });
  });
});
