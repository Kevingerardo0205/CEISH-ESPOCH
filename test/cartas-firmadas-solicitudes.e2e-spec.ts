/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument */

/**
 * TSK-015-N28-4 (spec-003 RF-14.3, RF-14.4, RF-14.8; v1.7.4): solicitudes de M2 en POST …/cartas,
 * listbox GET …/cartas/solicitudes-opciones y guarda de submit y de finalizar.
 * Datos ZZ_TEST_N28_4_ en ceish_test_db. Residuos = 0. Almacenamiento simulado en memoria.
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
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { GlobalValidationPipe } from '../src/shared/pipes/validation.pipe';
import { ResponseInterceptor } from '../src/shared/interceptors/response.interceptor';
import { IEmailServicePort } from '../src/modules/notifications/domain/ports/email.service.port';
import { AuditService } from '../src/modules/audit/application/services/audit.service';
import { IStorageService } from '../src/shared/storage/domain/ports/storage.service.port';

const PREFIX = 'ZZ_TEST_N28_4_';
const EMAIL_DOMAIN = '@e2e-n28-4.test';
const TIPO_IO = 5;
const ESTADO_EN_CONTROL = 21;
const PDF = Buffer.from('%PDF-1.4\n% contenido de prueba\n%%EOF\n', 'latin1');
const ANEXOS_CARTA = ['ANEXO_13', 'ANEXO_14', 'ANEXO_15', 'ANEXO_16'];

interface Objeto {
  contentType: string;
  bytes: Buffer;
}

interface FilaRequisito {
  id: number;
  codigo_requisito: string;
  nombre_requisito: string;
  estado: string;
  numero_paginas: number;
  observaciones: string | null;
  solicitud_tipo: string | null;
  solicitud_origen: string | null;
  solicitado_por: number | null;
  solicitado_en: Date | null;
}

describe('TSK-015-N28-4 — solicitudes de M2 y guarda RF-14.8 (ceish_test_db)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let secretariaToken: string;
  let investigadorToken: string;
  let secretariaId: number;
  let investigadorId: number;
  let convocatoriaId: string;
  let protocoloCond: number;
  let cpCond: string;
  let protocoloDef: number;
  let cpDef: string;
  let protocoloDup: number;
  let cpDup: string;
  let idCatalogoAgregar: number;
  let codigoCatalogoAgregar: string;
  const objetos = new Map<string, Objeto>();

  const api = () => request(app.getHttpServer());
  const url = (cp: string) =>
    `/api/resolutions/convocatorias/${convocatoriaId}/protocolos/${cp}/cartas`;
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  async function cleanup(): Promise<void> {
    const protocolos = `SELECT id FROM public.protocolos WHERE titulo LIKE '${PREFIX}%'`;
    // TSK-016-SG03: agenda de seguimiento (FK a protocolos) de la carta aprobada.
    await ds.query(
      `DELETE FROM seguimiento.agenda_entregables WHERE protocolo_id IN (${protocolos})`,
    );
    await ds.query(
      `DELETE FROM resolucion.cartas_firmadas WHERE convocatoria_protocolo_id IN
         (SELECT cp.id FROM evaluacion.convocatoria_protocolos cp WHERE cp.protocolo_id IN (${protocolos}))`,
    );
    await ds.query(
      `DELETE FROM resolucion.resoluciones WHERE protocolo_id IN (${protocolos})`,
    );
    await ds.query(
      `DELETE FROM recepcion.documentos WHERE protocolo_id IN (${protocolos})`,
    );
    await ds.query(
      `DELETE FROM recepcion.recepciones WHERE version_id IN
         (SELECT id FROM public.versiones_protocolo WHERE protocolo_id IN (${protocolos}))`,
    );
    await ds.query(
      `DELETE FROM evaluacion.convocatoria_protocolos WHERE protocolo_id IN (${protocolos})`,
    );
    await ds.query(
      `DELETE FROM evaluacion.evaluaciones WHERE asignacion_id IN
         (SELECT a.id FROM evaluacion.asignaciones_evaluacion a
            JOIN public.versiones_protocolo v ON v.id = a.version_id
           WHERE v.protocolo_id IN (${protocolos}))`,
    );
    await ds.query(
      `DELETE FROM evaluacion.asignaciones_evaluacion WHERE version_id IN
         (SELECT id FROM public.versiones_protocolo WHERE protocolo_id IN (${protocolos}))`,
    );
    await ds.query(
      `UPDATE public.protocolos SET version_actual_id = NULL WHERE titulo LIKE '${PREFIX}%'`,
    );
    await ds.query(
      `DELETE FROM public.protocolo_requisitos WHERE protocolo_id IN (${protocolos})`,
    );
    await ds.query(
      `DELETE FROM public.versiones_protocolo WHERE protocolo_id IN (${protocolos})`,
    );
    await ds.query(
      `DELETE FROM public.protocolos WHERE titulo LIKE '${PREFIX}%'`,
    );
    await ds.query(
      `DELETE FROM evaluacion.convocatorias WHERE numero_convocatoria LIKE $1`,
      ['ZZN4%'],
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

  /** Protocolo con su versión 1 vigente y recepción de la versión 1 en INICIADO (9). */
  async function protocolo(nombre: string): Promise<number> {
    const [p] = await ds.query(
      `INSERT INTO public.protocolos (titulo, investigador_principal_id, tipo_estudio_id, estado_id, version,
         nivel_riesgo_confirmado)
       VALUES ($1, $2, $3, $4, 1, true) RETURNING id`,
      [`${PREFIX}${nombre}`, investigadorId, TIPO_IO, ESTADO_EN_CONTROL],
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
    return p.id;
  }

  /** Checklist de la v1: dos requisitos con estado distinto y uno NO_APLICA. */
  async function sembrarChecklistV1(protocoloId: number): Promise<void> {
    const [{ version_actual_id: versionId }] = await ds.query(
      `SELECT version_actual_id FROM public.protocolos WHERE id = $1`,
      [protocoloId],
    );
    const filas: Array<[string, string, string, number, string | null]> = [
      ['ZZ_A', 'APROBADO', 'Requisito A', 3, 'obs A'],
      ['ZZ_B', 'PRESENTADO', 'Requisito B', 2, 'obs B'],
      ['ZZ_C', 'NO_APLICA', 'Requisito C', 0, null],
    ];
    for (const [codigo, estado, nombre, paginas, obs] of filas) {
      await ds.query(
        `INSERT INTO public.protocolo_requisitos
           (protocolo_id, version_id, codigo_requisito, nombre_requisito, estado, numero_paginas, observaciones)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          protocoloId,
          versionId,
          codigo,
          `${PREFIX}${nombre}`,
          estado,
          paginas,
          obs,
        ],
      );
    }
  }

  /** Dictámenes sembrados según el resultado del pleno (RF-17.1: se calcula, no se registra). */
  const DICTAMENES: Record<string, number[]> = {
    APROBADO_DEFINITIVO: [1, 1, 1],
    APROBADO_CON_CONDICION: [1, 2, 1],
  };

  async function convocatoriaProtocolo(
    protocoloIdParam: number,
    resultado: string,
    orden: number,
  ): Promise<string> {
    const [vid] = await ds.query(
      `SELECT version_actual_id FROM public.protocolos WHERE id = $1`,
      [protocoloIdParam],
    );
    const [cp] = await ds.query(
      `INSERT INTO evaluacion.convocatoria_protocolos
         (convocatoria_id, protocolo_id, version_id, fecha_plazo_normativo, orden)
       VALUES ($1, $2, $3, CURRENT_DATE + 30, $4) RETURNING id`,
      [convocatoriaId, protocoloIdParam, vid.version_actual_id, orden],
    );
    for (const resultadoId of DICTAMENES[resultado]) {
      const [asignacion] = await ds.query(
        `INSERT INTO evaluacion.asignaciones_evaluacion (version_id, evaluador_id, estado_id)
         VALUES ($1, $2, 7) RETURNING id`,
        [vid.version_actual_id, investigadorId],
      );
      await ds.query(
        `INSERT INTO evaluacion.evaluaciones (asignacion_id, resultado_id) VALUES ($1, $2)`,
        [asignacion.id, resultadoId],
      );
    }
    return cp.id;
  }

  async function filasDeVersion(versionId: number): Promise<FilaRequisito[]> {
    return ds.query(
      `SELECT id, codigo_requisito, nombre_requisito, estado, numero_paginas, observaciones,
              solicitud_tipo, solicitud_origen, solicitado_por, solicitado_en
         FROM public.protocolo_requisitos
        WHERE version_id = $1 AND eliminado_en IS NULL
        ORDER BY codigo_requisito`,
      [versionId],
    );
  }

  async function versionNumero(
    protocoloId: number,
    numero: number,
  ): Promise<number | null> {
    const [v] = await ds.query(
      `SELECT id FROM public.versiones_protocolo WHERE protocolo_id = $1 AND numero_version = $2`,
      [protocoloId, numero],
    );
    return v ? (v.id as number) : null;
  }

  async function cartasDe(cp: string): Promise<number> {
    const [r] = await ds.query(
      `SELECT count(*)::int AS c FROM resolucion.cartas_firmadas WHERE convocatoria_protocolo_id = $1`,
      [cp],
    );
    return r.c as number;
  }

  /** upload-url + subida simulada + registro; devuelve la respuesta del registro. */
  async function registrarCarta(cp: string, cuerpo: Record<string, unknown>) {
    const up = await api()
      .post(`${url(cp)}/upload-url`)
      .set(auth(secretariaToken))
      .send({});
    expect(up.status).toBe(201);
    const clave = up.body.data.claveArchivo as string;
    objetos.set(clave, { contentType: 'application/pdf', bytes: PDF });
    return api()
      .post(url(cp))
      .set(auth(secretariaToken))
      .send({ claveArchivo: clave, ...cuerpo });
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
        sendReceptionIncomplete: jest.fn().mockResolvedValue(undefined),
        sendReceptionComplete: jest.fn().mockResolvedValue(undefined),
        notifyPresidentNewProtocol: jest.fn().mockResolvedValue(undefined),
      })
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
        getMetadata: jest.fn((clave: string) => {
          const o = objetos.get(clave);
          if (!o) return Promise.reject(new Error('NoSuchKey'));
          return Promise.resolve({
            contentType: o.contentType,
            contentLength: o.bytes.length,
          });
        }),
        readRange: jest.fn((clave: string, start: number, end: number) => {
          const o = objetos.get(clave);
          if (!o) return Promise.reject(new Error('NoSuchKey'));
          return Promise.resolve(o.bytes.subarray(start, end + 1));
        }),
        deleteFile: jest.fn((clave: string) => {
          objetos.delete(clave);
          return Promise.resolve();
        }),
        uploadFile: jest.fn().mockResolvedValue(undefined),
      })
      .compile();

    app = fix.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalInterceptors(new ResponseInterceptor());
    app.useGlobalPipes(new GlobalValidationPipe());
    await app.init();

    ds = app.get(DataSource);
    const [{ current_database }] = await ds.query('SELECT current_database()');
    if (!String(current_database).includes('test')) {
      throw new Error(`ABORT: DataSource conectado a '${current_database}'.`);
    }

    await cleanup();

    // Contraseña generada en cada ejecución; no se imprime ni se guarda.
    const password = `${randomBytes(18).toString('base64url')}Aa1!`;
    const hash = await bcrypt.hash(password, 10);
    const crearUsuario = async (key: string, cedula: string, rol: string) => {
      const [row] = await ds.query(
        `INSERT INTO catalogos.usuarios
           (cedula, nombres_completos, email_institucional, password_hash, activo, email_verificado)
         VALUES ($1, $2, $3, $4, true, true) RETURNING id`,
        [
          cedula,
          `${PREFIX}${key}`,
          `${key.toLowerCase()}${EMAIL_DOMAIN}`,
          hash,
        ],
      );
      await ds.query(
        `INSERT INTO catalogos.usuarios_roles (usuario_id, rol_id)
         SELECT $1, id FROM catalogos.roles WHERE codigo = $2`,
        [row.id, rol],
      );
      return row.id as number;
    };
    secretariaId = await crearUsuario('SECRETARIA', 'ZZN4SEC', 'SECRETARIA');
    investigadorId = await crearUsuario(
      'INVESTIGADOR',
      'ZZN4INV',
      'INVESTIGADOR',
    );

    const login = async (key: string) => {
      const res = await api()
        .post('/api/auth/login')
        .send({ email: `${key.toLowerCase()}${EMAIL_DOMAIN}`, password });
      const token: unknown = res.body?.data?.access_token;
      if (res.status !== 201 || typeof token !== 'string') {
        throw new Error(`Login de ${key} falló con status ${res.status}`);
      }
      return token;
    };
    secretariaToken = await login('SECRETARIA');
    investigadorToken = await login('INVESTIGADOR');

    const [conv] = await ds.query(
      `INSERT INTO evaluacion.convocatorias (numero_convocatoria, fecha_reunion)
       VALUES ($1, now() - interval '10 days') RETURNING id`,
      [`ZZN4${randomBytes(4).toString('hex')}`],
    );
    convocatoriaId = conv.id;

    // Catálogo para AGREGAR: un tipo activo, con código, que no sea anexo de carta.
    const [catalogo] = await ds.query(
      `SELECT id, codigo_anexo FROM catalogos.tipos_documento
        WHERE eliminado_en IS NULL AND codigo_anexo IS NOT NULL
          AND codigo_anexo NOT IN ('ANEXO_13', 'ANEXO_14', 'ANEXO_15', 'ANEXO_16')
        ORDER BY id LIMIT 1`,
    );
    idCatalogoAgregar = catalogo.id as number;
    codigoCatalogoAgregar = catalogo.codigo_anexo as string;

    protocoloCond = await protocolo('cond');
    await sembrarChecklistV1(protocoloCond);
    cpCond = await convocatoriaProtocolo(
      protocoloCond,
      'APROBADO_CON_CONDICION',
      1,
    );

    protocoloDef = await protocolo('def');
    await sembrarChecklistV1(protocoloDef);
    cpDef = await convocatoriaProtocolo(protocoloDef, 'APROBADO_DEFINITIVO', 2);

    // Caso de AGREGAR duplicado: la v1 ya tiene el código del catálogo.
    protocoloDup = await protocolo('dup');
    const [vDup] = await ds.query(
      `SELECT version_actual_id FROM public.protocolos WHERE id = $1`,
      [protocoloDup],
    );
    await ds.query(
      `INSERT INTO public.protocolo_requisitos
         (protocolo_id, version_id, codigo_requisito, nombre_requisito, estado, numero_paginas)
       VALUES ($1, $2, $3, $4, 'APROBADO', 1)`,
      [
        protocoloDup,
        vDup.version_actual_id,
        codigoCatalogoAgregar,
        `${PREFIX}Duplicado`,
      ],
    );
    cpDup = await convocatoriaProtocolo(
      protocoloDup,
      'APROBADO_CON_CONDICION',
      3,
    );
  });

  afterAll(async () => {
    if (ds) {
      await cleanup();
      const [r] = await ds.query(
        `SELECT (SELECT count(*)::int FROM public.protocolos WHERE titulo LIKE $1) AS protocolos,
                (SELECT count(*)::int FROM catalogos.usuarios WHERE email_institucional LIKE $2) AS usuarios,
                (SELECT count(*)::int FROM evaluacion.convocatorias WHERE numero_convocatoria LIKE 'ZZN4%') AS convocatorias`,
        [`${PREFIX}%`, `%${EMAIL_DOMAIN}`],
      );
      if (r.protocolos !== 0 || r.usuarios !== 0 || r.convocatorias !== 0) {
        throw new Error(`Residuos tras la prueba: ${JSON.stringify(r)}`);
      }
    }
    await app?.close();
  });

  describe('listbox de solicitudes (RF-14.3)', () => {
    it('403 para INVESTIGADOR (solo RESOLUCION_CREAR)', async () => {
      const res = await api()
        .get(`${url(cpCond)}/solicitudes-opciones`)
        .set(auth(investigadorToken));
      expect(res.status).toBe(403);
    });

    it('CORREGIR son las filas de la versión evaluada; AGREGAR excluye anexos de carta y claves presentes', async () => {
      const res = await api()
        .get(`${url(cpCond)}/solicitudes-opciones`)
        .set(auth(secretariaToken));
      expect(res.status).toBe(200);
      const datos = res.body.data;
      const codigosCorregir = (datos.corregir as Array<{ codigo: string }>).map(
        (o) => o.codigo,
      );
      expect(codigosCorregir).toEqual(
        expect.arrayContaining(['ZZ_A', 'ZZ_B', 'ZZ_C']),
      );
      const codigosAgregar = (datos.agregar as Array<{ codigo: string }>).map(
        (o) => o.codigo,
      );
      for (const anexo of ANEXOS_CARTA)
        expect(codigosAgregar).not.toContain(anexo);
      expect(codigosAgregar).not.toContain('ZZ_A');
      const excluidos = datos.excluidos as Array<{
        codigo: string;
        motivo: string;
      }>;
      for (const anexo of ANEXOS_CARTA) {
        expect(excluidos).toContainEqual({
          codigo: anexo,
          motivo: 'ANEXO_CARTA',
        });
      }
      // Cifras reales del catálogo, para el informe: anexos de carta excluidos y total activo.
      const [c] = await ds.query(
        `SELECT count(*) FILTER (WHERE codigo_anexo IN ('ANEXO_13','ANEXO_14','ANEXO_15','ANEXO_16'))::int AS anexos,
                count(*)::int AS activos
           FROM catalogos.tipos_documento WHERE eliminado_en IS NULL`,
      );
      console.log(
        `listbox: catálogo activo ${c.activos}, anexos de carta excluidos ${excluidos.filter((e) => e.motivo === 'ANEXO_CARTA').length} (en BD ${c.anexos})`,
      );
    });
  });

  describe('M2: validación de solicitudes en POST cartas (RF-14.3)', () => {
    it('resultado distinto de APROBADO_CON_CONDICION con solicitudes → 409; no hay carta ni v2.0', async () => {
      const res = await registrarCarta(cpDef, {
        solicitudes: [{ tipo: 'AGREGAR', tipoDocumentoId: idCatalogoAgregar }],
      });
      expect(res.status).toBe(409);
      expect(await cartasDe(cpDef)).toBe(0);
      expect(await versionNumero(protocoloDef, 2)).toBeNull();
    });

    it('APROBADO_CON_CONDICION sin solicitudes → 409; no hay carta ni v2.0', async () => {
      const res = await registrarCarta(cpCond, {});
      expect(res.status).toBe(409);
      expect(await cartasDe(cpCond)).toBe(0);
      expect(await versionNumero(protocoloCond, 2)).toBeNull();
    });

    it('AGREGAR de un documento que ya está en la versión → 409; no hay carta', async () => {
      const [dup] = await ds.query(
        `SELECT id FROM catalogos.tipos_documento WHERE codigo_anexo = $1 AND eliminado_en IS NULL`,
        [codigoCatalogoAgregar],
      );
      const res = await registrarCarta(cpDup, {
        solicitudes: [{ tipo: 'AGREGAR', tipoDocumentoId: dup.id }],
      });
      expect(res.status).toBe(409);
      expect(await cartasDe(cpDup)).toBe(0);
      expect(await versionNumero(protocoloDup, 2)).toBeNull();
    });
  });

  describe('M2 válido: carta y v2.0 con solicitudes (RF-14.4)', () => {
    let filasV1Antes: FilaRequisito[];
    let idZZA: number;

    beforeAll(async () => {
      const v1 = (await versionNumero(protocoloCond, 1)) as number;
      filasV1Antes = await filasDeVersion(v1);
      idZZA = filasV1Antes.find((f) => f.codigo_requisito === 'ZZ_A')!.id;
    });

    it('201: CORREGIR ZZ_A y AGREGAR del catálogo; la carta queda registrada', async () => {
      const res = await registrarCarta(cpCond, {
        solicitudes: [
          { tipo: 'CORREGIR', requisitoId: idZZA },
          { tipo: 'AGREGAR', tipoDocumentoId: idCatalogoAgregar },
        ],
      });
      expect(res.status).toBe(201);
      expect(await cartasDe(cpCond)).toBe(1);
    });

    it('la v1.0 no cambia: mismos ids, estados, observaciones y páginas', async () => {
      const v1 = (await versionNumero(protocoloCond, 1)) as number;
      const despues = await filasDeVersion(v1);
      expect(despues).toEqual(
        filasV1Antes.map((f) => ({
          ...f,
          solicitud_tipo: null,
          solicitud_origen: null,
          solicitado_por: null,
          solicitado_en: null,
        })),
      );
    });

    it('la v2.0 recibe las filas con sus solicitudes: CORREGIR reabierta, AGREGAR nueva, resto del snapshot', async () => {
      const v2 = (await versionNumero(protocoloCond, 2)) as number;
      const filas = await filasDeVersion(v2);
      const porCodigo = new Map(filas.map((f) => [f.codigo_requisito, f]));

      const a = porCodigo.get('ZZ_A')!;
      expect(a.estado).toBe('NO_PRESENTADO');
      expect(a.observaciones).toBeNull();
      expect(a.numero_paginas).toBe(0);
      expect(a.solicitud_tipo).toBe('CORREGIR');
      expect(a.solicitud_origen).toBe('CARTA');
      expect(a.solicitado_por).toBe(secretariaId);
      expect(a.solicitado_en).not.toBeNull();

      const nuevo = porCodigo.get(codigoCatalogoAgregar)!;
      expect(nuevo.estado).toBe('NO_PRESENTADO');
      expect(nuevo.solicitud_tipo).toBe('AGREGAR');
      expect(nuevo.solicitud_origen).toBe('CARTA');
      expect(nuevo.solicitado_por).toBe(secretariaId);

      // Sin solicitud: APROBADO y NO_APLICA se conservan; PRESENTADO pasa a NO_PRESENTADO.
      expect(porCodigo.get('ZZ_C')!.estado).toBe('NO_APLICA');
      expect(porCodigo.get('ZZ_C')!.solicitud_tipo).toBeNull();
      expect(porCodigo.get('ZZ_B')!.estado).toBe('NO_PRESENTADO');
      expect(porCodigo.get('ZZ_B')!.solicitud_tipo).toBeNull();
    });

    it('la v2.0 es la versión vigente con recepción en INICIADO (9)', async () => {
      const [p] = await ds.query(
        `SELECT p.version_actual_id, r.estado_id
           FROM public.protocolos p
           JOIN recepcion.recepciones r ON r.version_id = p.version_actual_id
          WHERE p.id = $1`,
        [protocoloCond],
      );
      expect(p.version_actual_id).toBe(await versionNumero(protocoloCond, 2));
      expect(p.estado_id).toBe(9);
    });
  });

  describe('guarda RF-14.8: submit y finalizar con solicitudes sin documento (TSK-015-N28-4)', () => {
    it('finalizar responde 409 con los nombres pendientes', async () => {
      const res = await api()
        .post(`/api/reception/protocol/${protocoloCond}/finalize`)
        .set(auth(secretariaToken))
        .send({});
      expect(res.status).toBe(409);
      expect(JSON.stringify(res.body)).toContain(
        'Hay requisitos solicitados por la Secretaría sin documento en la versión vigente',
      );
      expect(JSON.stringify(res.body)).toContain(`${PREFIX}Requisito A`);
    });

    it('submit responde 409 con los nombres pendientes', async () => {
      const res = await api()
        .post(`/api/protocols/${protocoloCond}/submit`)
        .set(auth(investigadorToken))
        .send({});
      expect(res.status).toBe(409);
      expect(JSON.stringify(res.body)).toContain(`${PREFIX}Requisito A`);
    });

    it('con un documento de la versión vigente por cada solicitud, el submit pasa a revisión', async () => {
      const v2 = (await versionNumero(protocoloCond, 2)) as number;
      const filas = await filasDeVersion(v2);
      for (const f of filas.filter((x) => x.solicitud_tipo !== null)) {
        await ds.query(
          `INSERT INTO recepcion.documentos
             (protocolo_id, version_id, requisito_id, ruta, nombre_archivo, es_confidencial, validado_secretaria, creado_en)
           VALUES ($1, $2, $3, $4, $5, true, false, now())`,
          [
            protocoloCond,
            v2,
            f.id,
            `zz/${PREFIX}${f.id}.pdf`,
            `${PREFIX}${f.id}.pdf`,
          ],
        );
      }
      const res = await api()
        .post(`/api/protocols/${protocoloCond}/submit`)
        .set(auth(investigadorToken))
        .send({});
      expect(res.status).toBe(201);
    });

    it('finalizar ya no responde 409 de la guarda (queda el control de documentos sin validar)', async () => {
      const res = await api()
        .post(`/api/reception/protocol/${protocoloCond}/finalize`)
        .set(auth(secretariaToken))
        .send({});
      expect(JSON.stringify(res.body)).not.toContain(
        'solicitados por la Secretaría sin documento',
      );
    });
  });
});
