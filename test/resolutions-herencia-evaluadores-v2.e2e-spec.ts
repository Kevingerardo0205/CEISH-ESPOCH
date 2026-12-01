/**
 * TSK-015-N28-6 (spec-003 RF-14.5, RF-14.13 v1.7.7): evaluadores heredados en la v2.0.
 * N28-6a: copia en estado 5 por las dos rutas (carta Anexo 15 y legacy POST /resolutions tipo 2),
 * omitidos avisados a la Secretaría, copias invisibles y sin envío posible, guardas, alerta de no
 * agendados, convocatoria legacy y rollback.
 * N28-6b (RF-14.12): carta → v2.0 en 5 → recepción completa por finalize y por verify → activación,
 * omitidos al activar, fallo de la activación sin efectos y segunda ejecución sin cambios ni correos.
 * Incluye la recepción completa de la v1, que no activa nada.
 * N28-6c-1 (RF-14.15): registro de la herencia en la copia, en la activación y en el rollback.
 * Requiere la migración 2000000000007.
 * Datos ZZ_TEST_N28_6C_ en ceish_test_db. Residuos = 0. Correo, auditoría y almacenamiento simulados.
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
import { INestApplication } from '@nestjs/common';
import type { Server } from 'http';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { GlobalValidationPipe } from '../src/shared/pipes/validation.pipe';
import { ResponseInterceptor } from '../src/shared/interceptors/response.interceptor';
import { IEmailServicePort } from '../src/modules/notifications/domain/ports/email.service.port';
import { AuditService } from '../src/modules/audit/application/services/audit.service';
import { IStorageService } from '../src/shared/storage/domain/ports/storage.service.port';
import { VersionSubsanacionService } from '../src/modules/resolutions/application/services/version-subsanacion.service';
import { ProtocolOrmEntity } from '../src/modules/protocols/infrastructure/database/protocol.entity.orm';
import type { IMeetingRepositoryPort } from '../src/modules/evaluations/domain/ports/meeting-repository.port';
import { computeReviewDeadline } from '../src/modules/evaluations/domain/services/review-deadline';
import { RequirementsService } from '../src/modules/protocols/application/services/requirements.service';
import { StudyTypeCode } from '../src/modules/protocols/domain/enums/study-type.enum';
import { IInheritedEvaluatorsActivationPort } from '../src/modules/reception/domain/ports/inherited-evaluators-activation.port';
import {
  SP_PLAZO_REVISION_OFICIO,
  SystemParamsService,
} from '../src/modules/sistema/application/services/system-params.service';

const PREFIX = 'ZZ_TEST_N28_6C_';
const EMAIL_DOMAIN = '@e2e-n28-6c.test';
const CONVOCATORIA = 'ZZN286C';
/** Prefijo anterior a N28-6c-1: esta suite ya no limpia esos datos, así que no debe quedar ninguno. */
const PREFIX_ANTERIOR = 'ZZ_TEST_N28_6_';
const EMAIL_DOMAIN_ANTERIOR = '@e2e-n28-6.test';
const CONVOCATORIA_ANTERIOR = 'ZZN286-';
const TIPO_IO = 5;
const EN_CONTROL = 21;
const PDF = Buffer.from('%PDF-1.4\n% contenido de prueba\n%%EOF\n', 'latin1');
const NO_ACTIVA =
  'La asignación todavía no está activa: la versión del protocolo no ha ingresado a evaluación.';

interface Fila {
  id: number;
  evaluador_id: number;
  perfil_id: number | null;
  modalidad_id: number | null;
  estado_id: number;
  fecha_limite: string | null;
  fecha_limite_ts: Date | null;
  fecha_limite_revision: Date | null;
  fecha_confirmacion: Date | null;
  fecha_entrega_real: Date | null;
  informe_evaluacion: string | null;
  recomendacion_id: number | null;
  ruta_informe_pdf: string | null;
  es_asignado_anexo_10: boolean;
}

interface Registro {
  evaluador_id: number;
  asignacion_origen_id: number;
  perfil_id: number | null;
  motivo_omision: string | null;
  momento: string | null;
}

interface Usuario {
  id: number;
  email: string;
  nombre: string;
}

describe('TSK-015-N28-6 — evaluadores heredados en la v2.0 (ceish_test_db)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let hash: string;
  let password: string;
  let secretaria: Usuario;
  let investigador: Usuario;
  let presidenta: Usuario;
  const evaluadores: Record<string, Usuario> = {};
  let perfil1: number;
  let perfil2: number;
  let modalidad: number;
  const tokens: Record<string, string> = {};
  const objetos = new Map<string, Buffer>();

  const sendHtml = jest.fn<Promise<void>, [string, string, string]>();
  const correo = {
    sendHtml,
    sendResolutionEmail: jest.fn(),
    sendCallNotification: jest.fn(),
    sendEvaluatorAssigned: jest.fn(),
    sendPasswordReset: jest.fn(),
    sendWelcomeEmail: jest.fn(),
    sendEmailConfirmation: jest.fn(),
    sendAccountInvitation: jest.fn(),
    sendReceptionIncomplete: jest.fn(),
    sendReceptionComplete: jest.fn(),
    sendRiskDiscrepancyAlert: jest.fn(),
    sendRiskLevelDesignated: jest.fn(),
    notifyPresidentNewProtocol: jest.fn(),
  };

  const api = () => request(app.getHttpServer() as Server);
  const auth = (quien: string) => ({
    Authorization: `Bearer ${tokens[quien]}`,
  });

  async function consulta<T>(sql: string, params?: unknown[]): Promise<T[]> {
    return ds.query<T[]>(sql, params);
  }

  const PROTOCOLOS = `SELECT id FROM public.protocolos WHERE titulo LIKE '${PREFIX}%'`;
  const VERSIONES = `SELECT id FROM public.versiones_protocolo WHERE protocolo_id IN (${PROTOCOLOS})`;
  const USUARIOS = `SELECT id FROM catalogos.usuarios WHERE email_institucional LIKE '%${EMAIL_DOMAIN}'`;

  async function cleanup(): Promise<void> {
    for (const sql of [
      `DELETE FROM resolucion.cartas_firmadas WHERE protocolo_id IN (${PROTOCOLOS})`,
      `DELETE FROM resolucion.resoluciones WHERE protocolo_id IN (${PROTOCOLOS})`,
      `DELETE FROM recepcion.documentos WHERE protocolo_id IN (${PROTOCOLOS})`,
      `DELETE FROM recepcion.recepciones WHERE version_id IN (${VERSIONES})`,
      // La cascada borra las filas de convocatoria_protocolos.
      `DELETE FROM evaluacion.convocatorias WHERE numero_convocatoria LIKE '${CONVOCATORIA}%'
          OR id IN (SELECT convocatoria_id FROM evaluacion.convocatoria_protocolos
                     WHERE protocolo_id IN (${PROTOCOLOS}))`,
      `DELETE FROM sistema.notificaciones WHERE usuario_id IN (${USUARIOS})`,
      `DELETE FROM evaluacion.propuestas_riesgo WHERE asignacion_id IN
         (SELECT id FROM evaluacion.asignaciones_evaluacion WHERE version_id IN (${VERSIONES}))`,
      `DELETE FROM evaluacion.evaluaciones WHERE asignacion_id IN
         (SELECT id FROM evaluacion.asignaciones_evaluacion WHERE version_id IN (${VERSIONES}))`,
      `DELETE FROM evaluacion.asignaciones_evaluacion WHERE version_id IN (${VERSIONES})`,
      `UPDATE public.protocolos SET version_actual_id = NULL WHERE titulo LIKE '${PREFIX}%'`,
      `DELETE FROM public.protocolo_requisitos WHERE protocolo_id IN (${PROTOCOLOS})`,
      `DELETE FROM public.versiones_protocolo WHERE protocolo_id IN (${PROTOCOLOS})`,
      `DELETE FROM public.protocolos WHERE titulo LIKE '${PREFIX}%'`,
      `DELETE FROM catalogos.evaluadores_perfil WHERE usuario_id IN (${USUARIOS})`,
      `DELETE FROM catalogos.usuarios_roles WHERE usuario_id IN (${USUARIOS})`,
      `DELETE FROM catalogos.usuarios WHERE email_institucional LIKE '%${EMAIL_DOMAIN}'`,
      `DELETE FROM catalogos.modalidades_revision WHERE nombre LIKE '${PREFIX}%'`,
    ]) {
      await ds.query(sql);
    }
  }

  async function usuario(clave: string, rol: string): Promise<Usuario> {
    const email = `${clave.toLowerCase()}${EMAIL_DOMAIN}`;
    const nombre = `${PREFIX}${clave}`;
    const [row] = await consulta<{ id: number }>(
      `INSERT INTO catalogos.usuarios
         (cedula, nombres_completos, email_institucional, password_hash, activo, email_verificado)
       VALUES ($1, $2, $3, $4, true, true) RETURNING id`,
      [`ZZN6${clave}`.slice(0, 20), nombre, email, hash],
    );
    await ds.query(
      `INSERT INTO catalogos.usuarios_roles (usuario_id, rol_id)
       SELECT $1, id FROM catalogos.roles WHERE codigo = $2`,
      [row.id, rol],
    );
    return { id: row.id, email, nombre };
  }

  async function evaluador(clave: string, perfiles: number[]): Promise<void> {
    evaluadores[clave] = await usuario(clave, 'EVALUADOR');
    for (const perfil of perfiles) {
      await ds.query(
        `INSERT INTO catalogos.evaluadores_perfil (usuario_id, perfil_id, activo)
         VALUES ($1, $2, true)`,
        [evaluadores[clave].id, perfil],
      );
    }
  }

  async function login(quien: string, u: Usuario): Promise<void> {
    const res = await api()
      .post('/api/auth/login')
      .send({ email: u.email, password });
    const body = res.body as { data?: { access_token?: string } };
    if (res.status !== 201 || !body.data?.access_token) {
      throw new Error(`Login de ${quien} falló con status ${res.status}`);
    }
    tokens[quien] = body.data.access_token;
  }

  /** Protocolo IO con versión 1 en 21 y su recepción en INICIADO (9). */
  async function protocolo(
    nombre: string,
  ): Promise<{ protocoloId: number; v1Id: number }> {
    const [p] = await consulta<{ id: number }>(
      `INSERT INTO public.protocolos (titulo, investigador_principal_id, tipo_estudio_id, estado_id, version)
       VALUES ($1, $2, $3, $4, 1) RETURNING id`,
      [`${PREFIX}${nombre}`, investigador.id, TIPO_IO, EN_CONTROL],
    );
    const [v] = await consulta<{ id: number }>(
      `INSERT INTO public.versiones_protocolo (protocolo_id, numero_version, estado_id)
       VALUES ($1, 1, $2) RETURNING id`,
      [p.id, EN_CONTROL],
    );
    await ds.query(
      `UPDATE public.protocolos SET version_actual_id = $1 WHERE id = $2`,
      [v.id, p.id],
    );
    await ds.query(
      `INSERT INTO recepcion.recepciones (version_id, estado_id, creado_por)
       VALUES ($1, 9, $2)`,
      [v.id, secretaria.id],
    );
    return { protocoloId: p.id, v1Id: v.id };
  }

  /** Asignación de la v1 con plazos y resultado, para comprobar que la copia no los arrastra. */
  async function asignacion(
    versionId: number,
    clave: string,
    estado: number,
    perfil: number | null,
    dictamen?: number,
  ): Promise<number> {
    const [a] = await consulta<{ id: number }>(
      `INSERT INTO evaluacion.asignaciones_evaluacion
         (version_id, evaluador_id, estado_id, perfil_id, modalidad_id, es_asignado_anexo_10,
          fecha_limite, fecha_limite_ts, fecha_limite_revision, fecha_confirmacion,
          fecha_entrega_real, informe_evaluacion, ruta_informe_pdf)
       VALUES ($1, $2, $3, $4, $5, true, CURRENT_DATE, now(), now(), now(), now(), $6, $7)
       RETURNING id`,
      [
        versionId,
        evaluadores[clave].id,
        estado,
        perfil,
        modalidad,
        `${PREFIX}informe`,
        'zz/informe.pdf',
      ],
    );
    if (dictamen) {
      await ds.query(
        `INSERT INTO evaluacion.evaluaciones (asignacion_id, resultado_id) VALUES ($1, $2)`,
        [a.id, dictamen],
      );
    }
    return a.id;
  }

  const filas = (versionId: number): Promise<Fila[]> =>
    consulta<Fila>(
      `SELECT id, evaluador_id, perfil_id, modalidad_id, estado_id,
              fecha_limite::text AS fecha_limite, fecha_limite_ts, fecha_limite_revision,
              fecha_confirmacion, fecha_entrega_real, informe_evaluacion, recomendacion_id,
              ruta_informe_pdf, es_asignado_anexo_10
         FROM evaluacion.asignaciones_evaluacion
        WHERE version_id = $1 ORDER BY evaluador_id, id`,
      [versionId],
    );

  async function version2(protocoloId: number): Promise<number | undefined> {
    const [v] = await consulta<{ id: number }>(
      `SELECT id FROM public.versiones_protocolo WHERE protocolo_id = $1 AND numero_version = 2`,
      [protocoloId],
    );
    return v?.id;
  }

  const historial = (versionId: number): Promise<Registro[]> =>
    consulta<Registro>(
      `SELECT evaluador_id, asignacion_origen_id, perfil_id, motivo_omision, momento
         FROM evaluacion.herencia_evaluadores
        WHERE version_id = $1 ORDER BY evaluador_id`,
      [versionId],
    );

  /**
   * Registro esperado de un evaluador: parte de su asignación en 6 o 7 de `id` mayor en la versión
   * anterior; con motivo, omitido en la copia.
   */
  function registro(
    origen: Fila[],
    clave: string,
    perfil: number | null,
    motivo: string | null = null,
  ): Registro {
    const ids = origen
      .filter(
        (f) =>
          f.evaluador_id === evaluadores[clave].id &&
          [6, 7].includes(f.estado_id),
      )
      .map((f) => f.id);
    return {
      evaluador_id: evaluadores[clave].id,
      asignacion_origen_id: Math.max(...ids),
      perfil_id: perfil,
      motivo_omision: motivo,
      momento: motivo ? 'COPIA' : null,
    };
  }

  function esperarCopia(copia: Fila, perfil: number | null): void {
    expect(copia).toMatchObject({
      estado_id: 5,
      perfil_id: perfil,
      modalidad_id: modalidad,
      fecha_limite: null,
      fecha_limite_ts: null,
      fecha_limite_revision: null,
      fecha_confirmacion: null,
      fecha_entrega_real: null,
      informe_evaluacion: null,
      recomendacion_id: null,
      ruta_informe_pdf: null,
      es_asignado_anexo_10: false,
    });
  }

  /**
   * Convocatoria de la v1 y carta Anexo 15 con una solicitud AGREGAR fuera de `codigosPresentes`:
   * crea la v2.0. Devuelve la respuesta del registro y el tipo de documento solicitado.
   */
  async function registrarCarta(
    protocoloId: number,
    v1Id: number,
    numero: string,
    codigosPresentes: string[] = [],
  ): Promise<{ respuesta: request.Response; tipoDocumentoId: number }> {
    const [conv] = await consulta<{ id: string }>(
      `INSERT INTO evaluacion.convocatorias (numero_convocatoria, fecha_reunion)
       VALUES ($1, now() - interval '10 days') RETURNING id`,
      [`${CONVOCATORIA}-${numero}`],
    );
    const [cp] = await consulta<{ id: string }>(
      `INSERT INTO evaluacion.convocatoria_protocolos
         (convocatoria_id, protocolo_id, version_id, fecha_plazo_normativo, orden)
       VALUES ($1, $2, $3, CURRENT_DATE + 30, 1) RETURNING id`,
      [conv.id, protocoloId, v1Id],
    );
    const [catalogo] = await consulta<{ id: number }>(
      `SELECT id FROM catalogos.tipos_documento
        WHERE eliminado_en IS NULL AND codigo_anexo IS NOT NULL
          AND codigo_anexo NOT IN ('ANEXO_13', 'ANEXO_14', 'ANEXO_15', 'ANEXO_16')
          AND codigo_anexo <> ALL($1::text[])
        ORDER BY id LIMIT 1`,
      [codigosPresentes],
    );
    const url = `/api/resolutions/convocatorias/${conv.id}/protocolos/${cp.id}/cartas`;
    const subida = await api()
      .post(`${url}/upload-url`)
      .set(auth('SEC'))
      .send({});
    expect(subida.status).toBe(201);
    const clave = (subida.body as { data: { claveArchivo: string } }).data
      .claveArchivo;
    objetos.set(clave, PDF);

    for (const mock of Object.values(correo)) mock.mockClear();
    const respuesta = await api()
      .post(url)
      .set(auth('SEC'))
      .send({
        claveArchivo: clave,
        solicitudes: [{ tipo: 'AGREGAR', tipoDocumentoId: catalogo.id }],
      });
    return { respuesta, tipoDocumentoId: catalogo.id };
  }

  const correosA = (email: string) =>
    sendHtml.mock.calls.filter(([destino]) => destino === email);

  /** Ningún método de correo recibió como destinatario a un evaluador de la prueba. */
  function esperarSinCorreoAEvaluadores(): void {
    const emails = Object.values(evaluadores).map((e) => e.email);
    for (const mock of Object.values(correo)) {
      for (const llamada of mock.mock.calls as unknown[][]) {
        expect(emails).not.toContain(llamada[0]);
      }
    }
  }

  beforeAll(async () => {
    const dbName = process.env.DB_NAME || '';
    if (!dbName.includes('test')) {
      throw new Error(
        `ABORT: Solo se permite ceish_test_db. DB recibida: '${dbName}'`,
      );
    }
    for (const mock of Object.values(correo)) {
      mock.mockResolvedValue(undefined);
    }

    const fix: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(IEmailServicePort)
      .useValue(correo)
      .overrideProvider(AuditService)
      .useValue({ createLog: jest.fn().mockResolvedValue(undefined) })
      .overrideProvider(IStorageService)
      .useValue({
        generateUploadUrl: jest.fn((clave: string) =>
          Promise.resolve(`https://upload.test/${clave}`),
        ),
        getDownloadUrl: jest
          .fn()
          .mockResolvedValue('https://download.test/f.pdf'),
        getMetadata: jest.fn((clave: string) =>
          Promise.resolve({
            contentType: 'application/pdf',
            contentLength: objetos.get(clave)?.length ?? 0,
          }),
        ),
        readRange: jest.fn((clave: string, inicio: number, fin: number) =>
          Promise.resolve(
            (objetos.get(clave) ?? PDF).subarray(inicio, fin + 1),
          ),
        ),
        deleteFile: jest.fn().mockResolvedValue(undefined),
        uploadFile: jest.fn().mockResolvedValue(undefined),
      })
      .compile();

    app = fix.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalInterceptors(new ResponseInterceptor()); // igual que main.ts
    app.useGlobalPipes(new GlobalValidationPipe());
    await app.init();

    ds = app.get(DataSource);
    const [{ current_database }] = await consulta<{
      current_database: string;
    }>('SELECT current_database()');
    if (!current_database.includes('test')) {
      throw new Error(`ABORT: DataSource conectado a '${current_database}'.`);
    }

    const [anterior] = await consulta<{ residuos: number }>(
      `SELECT (SELECT count(*) FROM public.protocolos WHERE starts_with(titulo, '${PREFIX_ANTERIOR}'))::int
            + (SELECT count(*) FROM catalogos.usuarios WHERE email_institucional LIKE '%${EMAIL_DOMAIN_ANTERIOR}')::int
            + (SELECT count(*) FROM evaluacion.convocatorias WHERE starts_with(numero_convocatoria, '${CONVOCATORIA_ANTERIOR}'))::int
            + (SELECT count(*) FROM catalogos.modalidades_revision WHERE starts_with(nombre, '${PREFIX_ANTERIOR}'))::int
              AS residuos`,
    );
    if (anterior.residuos !== 0) {
      throw new Error(
        `ABORT: quedan ${anterior.residuos} residuos con el prefijo anterior ${PREFIX_ANTERIOR}.`,
      );
    }

    await cleanup();

    // Contraseña generada en cada ejecución; no se imprime ni se guarda.
    password = `${randomBytes(18).toString('base64url')}Aa1!`;
    hash = await bcrypt.hash(password, 10);
    secretaria = await usuario('SEC', 'SECRETARIA');
    investigador = await usuario('INV', 'INVESTIGADOR');
    presidenta = await usuario('PRE', 'PRESIDENTE');

    const perfiles = await consulta<{ id: number }>(
      `SELECT id FROM catalogos.perfiles_evaluador WHERE activo = true ORDER BY id LIMIT 2`,
    );
    [perfil1, perfil2] = perfiles.map((p) => p.id);
    // El catálogo de modalidades está vacío en ceish_test_db: se crea una de prueba.
    const [m] = await consulta<{ id: number }>(
      `INSERT INTO catalogos.modalidades_revision (nombre) VALUES ($1) RETURNING id`,
      [`${PREFIX}MODALIDAD`],
    );
    modalidad = m.id;

    await evaluador('EVA', [perfil1]);
    await evaluador('EVB', [perfil1, perfil2]);
    await evaluador('EVC', [perfil1]);
    await evaluador('EVD', []);
    await evaluador('EVE', [perfil1]);
    await evaluador('EVF', [perfil1]);
    await evaluador('EVG', [perfil1]);
    await ds.query(
      `UPDATE catalogos.usuarios SET activo = false WHERE id = $1`,
      [evaluadores.EVC.id],
    );

    await login('SEC', secretaria);
    await login('PRE', presidenta);
    await login('EVA', evaluadores.EVA);
    await login('EVD', evaluadores.EVD);
  }, 60_000);

  afterAll(async () => {
    if (ds) {
      // Los ids se capturan antes de limpiar: después ya no hay cómo localizar el registro.
      const versiones = (await consulta<{ id: number }>(VERSIONES)).map(
        (v) => v.id,
      );
      await cleanup();
      const [r] = await consulta<{ residuos: number }>(
        `SELECT (SELECT count(*) FROM public.protocolos WHERE titulo LIKE '${PREFIX}%')::int
              + (SELECT count(*) FROM catalogos.usuarios WHERE email_institucional LIKE '%${EMAIL_DOMAIN}')::int
              + (SELECT count(*) FROM evaluacion.convocatorias WHERE numero_convocatoria LIKE '${CONVOCATORIA}%')::int
              + (SELECT count(*) FROM catalogos.modalidades_revision WHERE nombre LIKE '${PREFIX}%')::int
              + (SELECT count(*) FROM evaluacion.herencia_evaluadores WHERE version_id = ANY($1::int[]))::int
                AS residuos`,
        [versiones],
      );
      if (r.residuos !== 0) {
        throw new Error(`Residuos ${PREFIX}: ${r.residuos}`);
      }
    }
    await app?.close();
  });

  describe('legacy POST /resolutions tipo 2', () => {
    let protocoloId: number;
    let v1Id: number;
    let v2Id: number;
    let v1Antes: Fila[];
    let respuesta: request.Response;
    const copia = async (clave: string): Promise<Fila> => {
      const fila = (await filas(v2Id)).find(
        (f) => f.evaluador_id === evaluadores[clave].id,
      );
      if (!fila) throw new Error(`Sin copia para ${clave}`);
      return fila;
    };
    const cambiarCopia = (id: number, estado: number, anexo10: boolean) =>
      ds.query(
        `UPDATE evaluacion.asignaciones_evaluacion
            SET estado_id = $2, es_asignado_anexo_10 = $3 WHERE id = $1`,
        [id, estado, anexo10],
      );

    beforeAll(async () => {
      ({ protocoloId, v1Id } = await protocolo('legacy'));
      await asignacion(v1Id, 'EVA', 7, perfil1, 2);
      // EVB tiene dos filas vigentes: se copia la de id mayor (perfil 2, estado 6).
      await asignacion(v1Id, 'EVB', 7, perfil1);
      await asignacion(v1Id, 'EVB', 6, perfil2);
      await asignacion(v1Id, 'EVC', 7, perfil1); // usuario inactivo
      await asignacion(v1Id, 'EVD', 7, null); // sin perfil_id
      await asignacion(v1Id, 'EVE', 27, perfil1);
      await asignacion(v1Id, 'EVF', 8, perfil1);
      await asignacion(v1Id, 'EVF', 26, perfil1);
      await asignacion(v1Id, 'EVG', 5, perfil1);
      v1Antes = await filas(v1Id);

      for (const mock of Object.values(correo)) mock.mockClear();
      respuesta = await api()
        .post('/api/resolutions')
        .set(auth('SEC'))
        .send({ protocolId: protocoloId, validityYears: 1 });
      v2Id = (await version2(protocoloId)) as number;
    });

    it('responde 201 sin datos de omitidos en la respuesta', () => {
      expect(respuesta.status).toBe(201);
      expect(JSON.stringify(respuesta.body)).not.toMatch(/omitted|omitidos/i);
    });

    it('copia en estado 5 solo los orígenes 6 y 7 elegibles, sin repetidos, sin plazos y sin Anexo 10', async () => {
      const copias = await filas(v2Id);

      expect(copias.map((f) => f.evaluador_id)).toEqual(
        ['EVA', 'EVB', 'EVD'].map((c) => evaluadores[c].id),
      );
      esperarCopia(copias[0], perfil1);
      esperarCopia(copias[1], perfil2);
      esperarCopia(copias[2], null);
    });

    it('registra cada evaluador de origen: los heredados sin motivo y el omitido en la copia', async () => {
      expect(await historial(v2Id)).toEqual([
        registro(v1Antes, 'EVA', perfil1),
        registro(v1Antes, 'EVB', perfil2),
        registro(v1Antes, 'EVC', perfil1, 'USUARIO_INACTIVO'),
        registro(v1Antes, 'EVD', null),
      ]);
    });

    it('la v1.0 no cambia', async () => {
      expect(await filas(v1Id)).toEqual(v1Antes);
    });

    it('avisa solo a la Secretaría del evaluador omitido, sin correo a ningún evaluador', () => {
      const avisos = correosA(secretaria.email);
      expect(avisos).toHaveLength(1);
      const [, asunto, html] = avisos[0];
      expect(asunto).toContain('evaluadores omitidos');
      expect(html).toContain(evaluadores.EVC.nombre);
      expect(html).toContain('usuario inactivo o eliminado');
      expect(html).toContain('Consulte a la Presidencia');
      for (const clave of ['EVA', 'EVB', 'EVD', 'EVE', 'EVF', 'EVG']) {
        expect(html).not.toContain(evaluadores[clave].nombre);
      }
      esperarSinCorreoAEvaluadores();
    });

    it('las copias no aparecen en my-assignments', async () => {
      const copiaA = await copia('EVA');
      const res = await api()
        .get('/api/evaluations/my-assignments')
        .set(auth('EVA'));

      expect(res.status).toBe(200);
      const lista = (res.body as { data: Array<{ id: number }> }).data;
      expect(lista.map((x) => x.id)).not.toContain(copiaA.id);
    });

    it('my-pending no lista una asignación de Anexo 10 en estado 5 (sí en 6)', async () => {
      const { id } = await copia('EVD');
      const pendientes = async (): Promise<number[]> => {
        const res = await api()
          .get('/api/evaluations/peer-assignments/my-pending')
          .set(auth('EVD'));
        expect(res.status).toBe(200);
        return (res.body as { data: Array<{ id: number }> }).data.map(
          (x) => x.id,
        );
      };
      try {
        await cambiarCopia(id, 6, true);
        expect(await pendientes()).toContain(id);
        await cambiarCopia(id, 5, true);
        expect(await pendientes()).not.toContain(id);
      } finally {
        await cambiarCopia(id, 5, false);
      }
    });

    it('submit (borrador y envío) sobre una copia responde 409 y no cambia nada', async () => {
      const antes = await copia('EVA');
      for (const isDraft of [true, false]) {
        const res = await api()
          .post('/api/evaluations/submit')
          .set(auth('EVA'))
          .send({ assignmentId: antes.id, result: 1, isDraft });

        expect(res.status).toBe(409);
        expect((res.body as { message: string }).message).toBe(NO_ACTIVA);
      }
      expect(await copia('EVA')).toEqual(antes);
      const [n] = await consulta<{ c: number }>(
        `SELECT count(*)::int AS c FROM evaluacion.evaluaciones WHERE asignacion_id = $1`,
        [antes.id],
      );
      expect(n.c).toBe(0);
    });

    it('submit-risk sobre una copia responde 409 y no registra la propuesta', async () => {
      const { id } = await copia('EVD');
      try {
        await cambiarCopia(id, 5, true);
        const res = await api()
          .post(`/api/evaluations/peer-assignments/${id}/submit-risk`)
          .set(auth('EVD'))
          .send({ riskLevelId: 1 });

        expect(res.status).toBe(409);
        expect((res.body as { message: string }).message).toBe(NO_ACTIVA);
        const [n] = await consulta<{ c: number }>(
          `SELECT count(*)::int AS c FROM evaluacion.propuestas_riesgo WHERE asignacion_id = $1`,
          [id],
        );
        expect(n.c).toBe(0);
      } finally {
        await cambiarCopia(id, 5, false);
      }
    });

    it('reassign sobre una copia responde 409 y no crea otra asignación', async () => {
      const antes = await filas(v2Id);
      const { id } = await copia('EVA');
      const res = await api()
        .post('/api/evaluations/reassign')
        .set(auth('PRE'))
        .send({
          currentAssignmentId: id,
          replacementEvaluatorId: evaluadores.EVE.id,
          replacementEvaluatorProfile: 'JURIDICO',
          reason: 'VENCIMIENTO',
          reasonDescription: `${PREFIX}motivo`,
        });

      expect(res.status).toBe(409);
      expect((res.body as { message: string }).message).toBe(NO_ACTIVA);
      expect(await filas(v2Id)).toEqual(antes);
    });

    it('agendar la v2.0 antes de activar responde 409', async () => {
      const res = await api()
        .post('/api/evaluations/meetings')
        .set(auth('SEC'))
        .send({
          sessionType: 'ORDINARIA',
          meetingDate: '2027-03-10T14:00:00.000Z',
          evalSubmissionDeadline: '2027-03-20T22:00:00.000Z',
          protocolVersionIds: [v2Id],
        });

      expect(res.status).toBe(409);
      expect((res.body as { message: string }).message).toContain(
        'no tiene fecha límite del plazo de evaluación',
      );
      const [n] = await consulta<{ c: number }>(
        `SELECT count(*)::int AS c FROM evaluacion.convocatoria_protocolos WHERE version_id = $1`,
        [v2Id],
      );
      expect(n.c).toBe(0);
    });

    it('la alerta de no agendados solo recibe fecha de recepción con la recepción en 10', async () => {
      const repo = app.get<IMeetingRepositoryPort>('IMeetingRepositoryPort', {
        strict: false,
      });
      const conRecepcionEn = async (estado: number) => {
        await ds.query(
          `UPDATE recepcion.recepciones SET estado_id = $2, fecha_recepcion = now()
            WHERE version_id = $1`,
          [v2Id, estado],
        );
        const lista = await repo.findAssignedVersionsWithoutScheduledMeeting();
        const fila = lista.find((x) => x.versionId === v2Id);
        expect(fila).toBeDefined();
        return fila?.receptionDate;
      };
      try {
        expect(await conRecepcionEn(9)).toBeUndefined();
        expect(await conRecepcionEn(11)).toBeUndefined();
        expect(await conRecepcionEn(10)).toBeInstanceOf(Date);
      } finally {
        await ds.query(
          `UPDATE recepcion.recepciones SET estado_id = 9 WHERE version_id = $1`,
          [v2Id],
        );
      }
    });

    it('la convocatoria legacy pone fecha límite solo en la asignación en 6', async () => {
      const enSeis = await copia('EVB');
      await cambiarCopia(enSeis.id, 6, false);
      try {
        const res = await api()
          .post('/api/evaluations/calls')
          .set(auth('SEC'))
          .send({
            callNumber: `${CONVOCATORIA}-L1`,
            date: '2027-05-10',
            sessionType: 'ORDINARIA',
            protocolIds: [protocoloId],
          });

        expect(res.status).toBe(201);
        const despues = await filas(v2Id);
        expect(
          despues.map((f) => [f.estado_id, f.fecha_limite !== null]),
        ).toEqual([
          [5, false],
          [6, true],
          [5, false],
        ]);
      } finally {
        await ds.query(
          `UPDATE evaluacion.asignaciones_evaluacion
              SET estado_id = 5, fecha_limite = NULL WHERE id = $1`,
          [enSeis.id],
        );
      }
    });
  });

  describe('carta firmada Anexo 15 (POST …/cartas)', () => {
    let protocoloId: number;
    let v1Id: number;
    let respuesta: request.Response;

    beforeAll(async () => {
      ({ protocoloId, v1Id } = await protocolo('carta'));
      await asignacion(v1Id, 'EVA', 7, perfil1, 1);
      await asignacion(v1Id, 'EVB', 7, perfil2, 2);
      await asignacion(v1Id, 'EVD', 7, null, 1);
      // Usuario inactivo. La ruta de carta exige dictamen de toda asignación vigente.
      await asignacion(v1Id, 'EVC', 7, perfil1, 1);
      ({ respuesta } = await registrarCarta(protocoloId, v1Id, 'C1'));
    });

    it('crea la v2.0 con las copias en 5 y omite al evaluador inactivo', async () => {
      expect(respuesta.status).toBe(201);
      expect(JSON.stringify(respuesta.body)).not.toMatch(/omitted|omitidos/i);
      const v2Id = (await version2(protocoloId)) as number;
      const copias = await filas(v2Id);

      expect(copias.map((f) => f.evaluador_id)).toEqual(
        ['EVA', 'EVB', 'EVD'].map((c) => evaluadores[c].id),
      );
      esperarCopia(copias[0], perfil1);
      esperarCopia(copias[1], perfil2);
      esperarCopia(copias[2], null);
    });

    it('registra los cuatro orígenes, con el motivo del omitido', async () => {
      const origen = await filas(v1Id);
      const v2Id = (await version2(protocoloId)) as number;

      expect(await historial(v2Id)).toEqual([
        registro(origen, 'EVA', perfil1),
        registro(origen, 'EVB', perfil2),
        registro(origen, 'EVC', perfil1, 'USUARIO_INACTIVO'),
        registro(origen, 'EVD', null),
      ]);
    });

    it('avisa a la Secretaría después del registro, sin correo a ningún evaluador', () => {
      const avisos = correosA(secretaria.email);
      expect(avisos).toHaveLength(1);
      expect(avisos[0][2]).toContain(evaluadores.EVC.nombre);
      esperarSinCorreoAEvaluadores();
    });
  });

  type Via = 'finalize' | 'verify';

  const completarRecepcion = (via: Via, protocoloId: number) =>
    via === 'finalize'
      ? api()
          .post(`/api/reception/protocol/${protocoloId}/finalize`)
          .set(auth('SEC'))
          .send({})
      : api()
          .patch(`/api/reception/protocol/${protocoloId}/verify`)
          .set(auth('SEC'))
          .send({ isComplete: true });

  const ESTADO_HTTP: Record<Via, number> = { finalize: 201, verify: 200 };

  describe.each<[Via, string, string, string]>([
    ['finalize', 'EVF', 'usuario inactivo o eliminado', 'USUARIO_INACTIVO'],
    ['verify', 'EVG', 'perfil de evaluación inactivo', 'PERFIL_INACTIVO'],
  ])(
    'ciclo: carta Anexo 15 → v2.0 → recepción completa por %s → activación (N28-6b)',
    (via, omitido, motivo, motivoRegistrado) => {
      const codigo = `${CONVOCATORIA}-${via}`;
      const elegibles = ['EVA', 'EVB', 'EVD'];
      /** Solo el ciclo de verify tiene la v2.0 en una convocatoria vigente. */
      const ENTREGA = new Date('2027-01-15T22:00:00.000Z');
      let protocoloId: number;
      let v2Id: number;
      let plazo: number;
      let copias: Fila[];
      let recepcionTrasFallo: number;
      let filasTrasFallo: Fila[];
      let respuestaFallo: request.Response;
      let correosTrasFallo: number;
      let antesDeActivar: string;
      let ahoraBase: Date;
      let respuesta: request.Response;
      let activadas: Fila[];
      let correos: Array<[string, string, string]>;
      let historialCopia: Registro[];
      let historialTrasFallo: Registro[];
      let historialActivado: Registro[];
      /** Estado de la recepción, leído por otra conexión, mientras sale el aviso de omitidos. */
      let recepcionAlAvisar: number[];

      const estadoRecepcion = async (): Promise<number> => {
        const [r] = await consulta<{ estado_id: number }>(
          `SELECT estado_id FROM recepcion.recepciones WHERE version_id = $1`,
          [v2Id],
        );
        return r.estado_id;
      };
      const fechas = () =>
        consulta<{ id: number; fecha_asignacion: string; reciente: boolean }>(
          `SELECT id, fecha_asignacion::text AS fecha_asignacion,
                  (fecha_asignacion >= $2::timestamp
                    AND fecha_asignacion <= LOCALTIMESTAMP) AS reciente
             FROM evaluacion.asignaciones_evaluacion
            WHERE version_id = $1 ORDER BY id`,
          [v2Id, antesDeActivar],
        );
      const fila = (lista: Fila[], clave: string): Fila => {
        const f = lista.find((x) => x.evaluador_id === evaluadores[clave].id);
        if (!f) throw new Error(`Sin fila para ${clave}`);
        return f;
      };
      const cambiarElegibilidad = async (elegible: boolean): Promise<void> => {
        await ds.query(
          via === 'finalize'
            ? `UPDATE catalogos.usuarios SET activo = $2 WHERE id = $1`
            : `UPDATE catalogos.evaluadores_perfil SET activo = $2 WHERE usuario_id = $1`,
          [evaluadores[omitido].id, elegible],
        );
      };

      beforeAll(async () => {
        const creado = await protocolo(`ciclo-${via}`);
        protocoloId = creado.protocoloId;
        // Una versión 2 real ya tiene código: lo generó la recepción de la v1.
        await ds.query(
          `UPDATE public.protocolos SET codigo_ceish = $2 WHERE id = $1`,
          [protocoloId, codigo],
        );
        // Requisitos obligatorios aprobados en la v1: la v2.0 los hereda aprobados.
        const requeridos = await app
          .get(RequirementsService, { strict: false })
          .calcularRequeridos(StudyTypeCode.IO, {});
        for (const req of requeridos) {
          await ds.query(
            `INSERT INTO public.protocolo_requisitos
               (protocolo_id, version_id, codigo_requisito, nombre_requisito, estado, numero_paginas)
             VALUES ($1, $2, $3, $4, 'APROBADO', 1)`,
            [protocoloId, creado.v1Id, req.code, req.name],
          );
        }
        await asignacion(creado.v1Id, 'EVA', 7, perfil1, 1);
        await asignacion(creado.v1Id, 'EVB', 7, perfil2, 2);
        await asignacion(creado.v1Id, 'EVD', 7, null, 1);
        await asignacion(creado.v1Id, omitido, 7, perfil1, 1);

        const carta = await registrarCarta(
          protocoloId,
          creado.v1Id,
          `A-${via}`,
          requeridos.map((r) => r.code),
        );
        expect(carta.respuesta.status).toBe(201);
        v2Id = (await version2(protocoloId)) as number;
        copias = await filas(v2Id);
        historialCopia = await historial(v2Id);

        // El requisito solicitado por la carta recibe su documento ya validado.
        await ds.query(
          `INSERT INTO recepcion.documentos
             (protocolo_id, version_id, requisito_id, tipo_documento_id, nombre_archivo, ruta,
              numero_hojas, validado_secretaria, subido_por)
           SELECT protocolo_id, version_id, id, $3, 'zz.pdf', 'zz/solicitado.pdf', 1, true, $4
             FROM public.protocolo_requisitos
            WHERE protocolo_id = $1 AND version_id = $2 AND solicitud_tipo = 'AGREGAR'`,
          [protocoloId, v2Id, carta.tipoDocumentoId, investigador.id],
        );
        if (via === 'verify') {
          const [conv] = await consulta<{ id: string }>(
            `INSERT INTO evaluacion.convocatorias
               (numero_convocatoria, fecha_reunion, fecha_entrega_evaluacion, estado)
             VALUES ($1, now() + interval '10 days', $2, 'PROGRAMADA') RETURNING id`,
            [`${CONVOCATORIA}-V2`, ENTREGA],
          );
          await ds.query(
            `INSERT INTO evaluacion.convocatoria_protocolos
               (convocatoria_id, protocolo_id, version_id, fecha_plazo_normativo, orden)
             VALUES ($1, $2, $3, CURRENT_DATE + 30, 1)`,
            [conv.id, protocoloId, v2Id],
          );
        }
        // Deja de ser elegible entre la copia y la activación.
        await cambiarElegibilidad(false);

        const params = app.get(SystemParamsService, { strict: false });
        plazo = params.get(SP_PLAZO_REVISION_OFICIO);

        // 1) La activación falla dentro de la transacción.
        const original = params.get.bind(params) as SystemParamsService['get'];
        const fallo = jest.spyOn(params, 'get').mockImplementation((clave) => {
          if (clave === SP_PLAZO_REVISION_OFICIO) {
            throw new Error('fallo de activación de prueba');
          }
          return original(clave);
        });
        for (const mock of Object.values(correo)) mock.mockClear();
        try {
          respuestaFallo = await completarRecepcion(via, protocoloId);
        } finally {
          fallo.mockRestore();
        }
        recepcionTrasFallo = await estadoRecepcion();
        filasTrasFallo = await filas(v2Id);
        historialTrasFallo = await historial(v2Id);
        correosTrasFallo = Object.values(correo).reduce(
          (total, mock) => total + mock.mock.calls.length,
          0,
        );

        // 2) La activación real.
        const [reloj] = await consulta<{ local: string; ahora: Date }>(
          'SELECT LOCALTIMESTAMP::text AS local, now() AS ahora',
        );
        antesDeActivar = reloj.local;
        ahoraBase = reloj.ahora;
        for (const mock of Object.values(correo)) mock.mockClear();
        recepcionAlAvisar = [];
        // El aviso a la Secretaría se espera: antes del commit, otra conexión aún vería 9.
        sendHtml.mockImplementation(async (_destino, asunto) => {
          if (asunto.includes('evaluadores omitidos')) {
            recepcionAlAvisar.push(await estadoRecepcion());
          }
        });
        try {
          respuesta = await completarRecepcion(via, protocoloId);
        } finally {
          sendHtml.mockResolvedValue(undefined);
        }
        activadas = await filas(v2Id);
        historialActivado = await historial(v2Id);
        correos = [...sendHtml.mock.calls];
      }, 120_000);

      afterAll(async () => {
        await cambiarElegibilidad(true);
      });

      it('antes de completar la recepción las cuatro copias están en 5', () => {
        expect(copias).toHaveLength(4);
        for (const copia of copias) expect(copia.estado_id).toBe(5);
      });

      it('si la activación falla, la recepción no queda en 10, las copias siguen en 5 y no hay correos', () => {
        expect(respuestaFallo.status).toBe(500);
        expect(recepcionTrasFallo).toBe(9);
        expect(filasTrasFallo).toEqual(copias);
        expect(correosTrasFallo).toBe(0);
      });

      it('el registro de la copia no tiene omitidos y el fallo de la activación no lo cambia', () => {
        expect(historialCopia).toHaveLength(4);
        for (const fila of historialCopia) {
          expect(fila).toMatchObject({ motivo_omision: null, momento: null });
        }
        // El motivo se escribe antes del punto de fallo: debe revertirse con la transacción.
        expect(historialTrasFallo).toEqual(historialCopia);
      });

      it('la activación marca solo al archivado con su motivo y momento ACTIVACION', () => {
        expect(historialActivado).toEqual(
          historialCopia.map((fila) =>
            fila.evaluador_id === evaluadores[omitido].id
              ? {
                  ...fila,
                  motivo_omision: motivoRegistrado,
                  momento: 'ACTIVACION',
                }
              : fila,
          ),
        );
      });

      it('completa la recepción y no cambia el estado del protocolo', async () => {
        expect(respuesta.status).toBe(ESTADO_HTTP[via]);
        expect(await estadoRecepcion()).toBe(10);
        const [p] = await consulta<{ estado_id: number; codigo_ceish: string }>(
          `SELECT estado_id, codigo_ceish FROM public.protocolos WHERE id = $1`,
          [protocoloId],
        );
        expect(p).toEqual({ estado_id: EN_CONTROL, codigo_ceish: codigo });
      });

      it('las copias elegibles pasan a 6 con fecha de asignación y el plazo de la v1', async () => {
        const esperado = computeReviewDeadline(ahoraBase, plazo);
        for (const clave of elegibles) {
          const activada = fila(activadas, clave);
          expect(activada.estado_id).toBe(6);
          expect(activada.fecha_limite_revision).toEqual(esperado);
          expect(activada.fecha_limite).toBe(
            via === 'verify' ? '2027-01-15' : null,
          );
          expect(activada.fecha_limite_ts).toEqual(
            via === 'verify' ? ENTREGA : null,
          );
          expect(activada.es_asignado_anexo_10).toBe(false);
        }
        const ids = elegibles.map((c) => fila(activadas, c).id);
        const recientes = (await fechas()).filter((f) => ids.includes(f.id));
        expect(recientes.map((f) => f.reciente)).toEqual([true, true, true]);
      });

      it('cada evaluador activado recibe un solo correo de asignación', () => {
        for (const clave of elegibles) {
          const enviados = correos.filter(
            ([destino]) => destino === evaluadores[clave].email,
          );
          expect(enviados).toHaveLength(1);
          const [, asunto, html] = enviados[0];
          expect(asunto).toBe(`Asignación de Evaluación Ética - ${codigo}`);
          expect(html).toContain(
            `/dashboard/evaluations/evaluate/${fila(activadas, clave).id}`,
          );
          expect(html).not.toContain('undefined');
          // EVD no tiene perfil_id (spec v1.7.9): sin la frase del perfil.
          expect(html.includes('bajo el perfil de')).toBe(clave !== 'EVD');
        }
      });

      it('el que dejó de ser elegible queda en 8, sin correo, y se avisa a la Secretaría', () => {
        const archivada = fila(activadas, omitido);
        expect(archivada.estado_id).toBe(8);
        expect(archivada.fecha_limite_revision).toBeNull();
        const destinos = correos.map(([destino]) => destino);
        expect(destinos).not.toContain(evaluadores[omitido].email);
        const avisos = correos.filter(([d]) => d === secretaria.email);
        expect(avisos).toHaveLength(1);
        expect(avisos[0][1]).toContain('evaluadores omitidos');
        expect(avisos[0][2]).toContain(evaluadores[omitido].nombre);
        expect(avisos[0][2]).toContain(motivo);
        // Solo hay correos de asignación a los activados; el resto es el aviso a la Secretaría,
        // que llega a cada cuenta con ese rol.
        const deAsignacion = correos.filter(
          ([, asunto]) => !asunto.includes('evaluadores omitidos'),
        );
        expect(deAsignacion.map(([destino]) => destino).sort()).toEqual(
          elegibles.map((c) => evaluadores[c].email).sort(),
        );
      });

      it('los avisos salen con la activación ya confirmada en la base', () => {
        expect(recepcionAlAvisar.length).toBeGreaterThan(0);
        expect([...new Set(recepcionAlAvisar)]).toEqual([10]);
      });

      it('la asignación activada ya aparece en my-assignments', async () => {
        const res = await api()
          .get('/api/evaluations/my-assignments')
          .set(auth('EVA'));

        expect(res.status).toBe(200);
        const lista = (res.body as { data: Array<{ id: number }> }).data;
        expect(lista.map((x) => x.id)).toContain(fila(activadas, 'EVA').id);
      });

      it('repetir la recepción completa por las dos vías no cambia asignaciones ni envía correos de evaluación', async () => {
        const antes = await fechas();
        sendHtml.mockClear();
        for (const otra of ['finalize', 'verify'] as const) {
          const res = await completarRecepcion(otra, protocoloId);
          expect(res.status).toBe(ESTADO_HTTP[otra]);
        }

        expect(await filas(v2Id)).toEqual(activadas);
        expect(await historial(v2Id)).toEqual(historialActivado);
        expect(await fechas()).toEqual(antes);
        expect(sendHtml).not.toHaveBeenCalled();
        // Dos recepciones completas seguidas, una con constancia en PDF: supera los 30 s por defecto.
      }, 120_000);
    },
  );

  // N28-6b guarda la recepción antes que el protocolo también en la v1.
  it.each<[Via]>([['finalize'], ['verify']])(
    'recepción completa de la v1 por %s: queda en 10, guarda el código CEISH y no hay correos de evaluación',
    async (via) => {
      const { protocoloId, v1Id } = await protocolo(`v1-${via}`);
      const requeridos = await app
        .get(RequirementsService, { strict: false })
        .calcularRequeridos(StudyTypeCode.IO, {});
      for (const req of requeridos) {
        await ds.query(
          `INSERT INTO public.protocolo_requisitos
             (protocolo_id, version_id, codigo_requisito, nombre_requisito, estado, numero_paginas)
           VALUES ($1, $2, $3, $4, 'APROBADO', 1)`,
          [protocoloId, v1Id, req.code, req.name],
        );
      }
      for (const mock of Object.values(correo)) mock.mockClear();

      const res = await completarRecepcion(via, protocoloId);

      expect(res.status).toBe(ESTADO_HTTP[via]);
      const [fila] = await consulta<{
        recepcion: number;
        estado_id: number;
        codigo_ceish: string | null;
      }>(
        `SELECT r.estado_id AS recepcion, p.estado_id, p.codigo_ceish
           FROM public.protocolos p
           JOIN recepcion.recepciones r ON r.version_id = p.version_actual_id
          WHERE p.id = $1`,
        [protocoloId],
      );
      expect(fila.recepcion).toBe(10);
      expect(fila.estado_id).toBe(EN_CONTROL);
      expect(fila.codigo_ceish).toEqual(expect.any(String));
      expect(await historial(v1Id)).toEqual([]);
      expect(sendHtml).not.toHaveBeenCalled();
    },
    120_000,
  );

  describe('registro de un omitido en la copia que se archiva al activar (N28-6c-1)', () => {
    it('conserva el motivo y el momento de la copia', async () => {
      const { protocoloId, v1Id } = await protocolo('registro');
      await asignacion(v1Id, 'EVA', 7, perfil1);
      await asignacion(v1Id, 'EVC', 7, perfil1); // usuario inactivo
      const orm = await ds
        .getRepository(ProtocolOrmEntity)
        .findOneByOrFail({ id: protocoloId });
      const servicio = app.get(VersionSubsanacionService, { strict: false });
      await ds.transaction(async (manager) => {
        await servicio.crearSiguiente(manager, {
          protocolId: protocoloId,
          protocolOrm: orm,
          versionNumber: 1,
          userId: secretaria.id,
        });
      });
      const v2Id = (await version2(protocoloId)) as number;
      const origen = await filas(v1Id);
      const trasCopia = await historial(v2Id);
      expect(trasCopia).toEqual([
        registro(origen, 'EVA', perfil1),
        registro(origen, 'EVC', perfil1, 'USUARIO_INACTIVO'),
      ]);
      // Fila en 5 para el omitido, como la dejará una reposición anterior a la activación (RF-14.15).
      await ds.query(
        `INSERT INTO evaluacion.asignaciones_evaluacion
           (version_id, evaluador_id, estado_id, perfil_id)
         VALUES ($1, $2, 5, $3)`,
        [v2Id, evaluadores.EVC.id, perfil1],
      );

      const activacion = app.get(IInheritedEvaluatorsActivationPort, {
        strict: false,
      });
      await ds.transaction(async (manager) => {
        await activacion.activate(manager, {
          protocolId: protocoloId,
          versionId: v2Id,
        });
      });

      expect(
        (await filas(v2Id)).map((f) => [f.evaluador_id, f.estado_id]),
      ).toEqual([
        [evaluadores.EVA.id, 6],
        [evaluadores.EVC.id, 8],
      ]);
      expect(await historial(v2Id)).toEqual(trasCopia);
    });
  });

  describe('rollback de la transacción que crea la versión', () => {
    it('no deja filas copiadas ni avisa', async () => {
      const { protocoloId, v1Id } = await protocolo('rollback');
      await asignacion(v1Id, 'EVA', 7, perfil1);
      await asignacion(v1Id, 'EVC', 7, perfil1);
      const orm = await ds
        .getRepository(ProtocolOrmEntity)
        .findOneByOrFail({ id: protocoloId });
      const servicio = app.get(VersionSubsanacionService, { strict: false });
      const totalDeEva = async (): Promise<number> => {
        const [r] = await consulta<{ c: number }>(
          `SELECT count(*)::int AS c FROM evaluacion.asignaciones_evaluacion
            WHERE evaluador_id = $1`,
          [evaluadores.EVA.id],
        );
        return r.c;
      };
      const antes = await totalDeEva();
      for (const mock of Object.values(correo)) mock.mockClear();
      let dentro = 0;
      let registradosDentro = 0;

      await expect(
        ds.transaction(async (manager) => {
          await servicio.crearSiguiente(manager, {
            protocolId: protocoloId,
            protocolOrm: orm,
            versionNumber: 1,
            userId: secretaria.id,
          });
          const [n] = await manager.query<Array<{ c: number }>>(
            `SELECT count(*)::int AS c FROM evaluacion.asignaciones_evaluacion a
               JOIN public.versiones_protocolo v ON v.id = a.version_id
              WHERE v.protocolo_id = $1 AND v.numero_version = 2`,
            [protocoloId],
          );
          dentro = n.c;
          const [h] = await manager.query<Array<{ c: number }>>(
            `SELECT count(*)::int AS c FROM evaluacion.herencia_evaluadores h
               JOIN public.versiones_protocolo v ON v.id = h.version_id
              WHERE v.protocolo_id = $1 AND v.numero_version = 2`,
            [protocoloId],
          );
          registradosDentro = h.c;
          throw new Error('rollback de prueba');
        }),
      ).rejects.toThrow('rollback de prueba');

      expect(dentro).toBe(1);
      expect(registradosDentro).toBe(2);
      const [quedan] = await consulta<{ c: number }>(
        `SELECT count(*)::int AS c FROM evaluacion.herencia_evaluadores
          WHERE asignacion_origen_id IN
            (SELECT id FROM evaluacion.asignaciones_evaluacion WHERE version_id = $1)`,
        [v1Id],
      );
      expect(quedan.c).toBe(0);
      expect(await version2(protocoloId)).toBeUndefined();
      expect(await totalDeEva()).toBe(antes);
      expect(sendHtml).not.toHaveBeenCalled();
    });
  });
});
