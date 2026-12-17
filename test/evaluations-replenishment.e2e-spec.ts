/**
 * TSK-015-N28-6c-2 (spec-003 RF-14.12 y RF-14.15 v1.7.17): reposición y declaración de grupo
 * completo en una versión posterior a la primera sin activar: roles, rechazos sin escrituras, cupo
 * extra, composición y archivado, correos, auditoría, v3 con una fila más que el tope, rollback y
 * concurrencia reteniendo la fila del protocolo o de la recepción desde otra conexión.
 * Requiere la migración 2000000000007.
 * TSK-015-N28-6c-3 (bloque final): 409 de las rutas de asignación, piso y composición de createMeeting,
 * lista pending-replenishment y alerta de no agendados con la v2 en espera.
 * Datos ZZ_TEST_N28_6C2_ en ceish_test_db. Residuos = 0. Correo y almacenamiento simulados; la
 * auditoría es la real.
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
import type { IncomingMessage, Server, ServerResponse } from 'http';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { GlobalValidationPipe } from '../src/shared/pipes/validation.pipe';
import { ResponseInterceptor } from '../src/shared/interceptors/response.interceptor';
import { IEmailServicePort } from '../src/modules/notifications/domain/ports/email.service.port';
import { IStorageService } from '../src/shared/storage/domain/ports/storage.service.port';
import { VersionSubsanacionService } from '../src/modules/resolutions/application/services/version-subsanacion.service';
import { ProtocolOrmEntity } from '../src/modules/protocols/infrastructure/database/protocol.entity.orm';
import { AuditService } from '../src/modules/audit/application/services/audit.service';
import { RequirementsService } from '../src/modules/protocols/application/services/requirements.service';
import { StudyTypeCode } from '../src/modules/protocols/domain/enums/study-type.enum';
import { UnscheduledProtocolsAlertService } from '../src/modules/evaluations/application/services/unscheduled-protocols-alert.service';
import { EvaluationTypeOrmRepository } from '../src/modules/evaluations/infrastructure/repositories/evaluation.typeorm.repository';
import {
  EvaluatorProfile,
  toEvaluatorProfile,
} from '../src/shared/enums/evaluator-enums';
import {
  SP_PLAZO_REVISION_OFICIO,
  SystemParamsService,
} from '../src/modules/sistema/application/services/system-params.service';

const PREFIX = 'ZZ_TEST_N28_6C2_';
const EMAIL_DOMAIN = '@e2e-n28-6c2.test';
const CONVOCATORIA = 'ZZN6C2';
const TIPO_IO = 5;
const EN_CONTROL = 21;
const INICIADO = 9;
const COMPLETO = 10;
const PDF = Buffer.from('%PDF-1.4\n% contenido de prueba\n%%EOF\n', 'latin1');
const ETAPA = 'Falta completar evaluadores';

const YA_ACTIVADA =
  'La versión ya está activada y no admite reposición ni declaración.';
const FALTA_SC =
  'La asignación debe incluir al menos un evaluador de Sociedad civil.';
const SOLO_SC =
  'Con el máximo alcanzado solo se admite una persona de Sociedad civil.';
const SOLO_NO_SC =
  'Con el máximo alcanzado solo se admite una persona que no sea de Sociedad civil.';
const MAXIMO_2 = 'El grupo ya alcanzó el máximo de 2 evaluadores.';
const ESPERA_RECEPCION =
  'Grupo completo; se activará cuando la recepción esté completa.';

interface Fila {
  id: number;
  version_id: number;
  evaluador_id: number;
  perfil_id: number | null;
  modalidad_id: number | null;
  estado_id: number;
  fecha_limite: string | null;
  fecha_limite_ts: Date | null;
  fecha_limite_revision: Date | null;
  es_asignado_anexo_10: boolean;
  asignado_por: number | null;
}

interface Registro {
  evaluador_id: number;
  motivo_omision: string | null;
  momento: string | null;
}

interface Auditoria {
  accion: string;
  registro_id: number | null;
  datos_nuevos: Record<string, unknown>;
}

interface Usuario {
  id: number;
  email: string;
  nombre: string;
}

interface Estado {
  stage: string | null;
  missingComposition: string | null;
  activated: boolean;
  scheduled: boolean;
  goal: number;
  required: number;
  floor: number;
  cap: number;
  countByStatus: Record<string, number>;
  omitted: Array<{ evaluatorId: number; reason: string; stage: string }>;
  candidates: Array<{ evaluatorId: number; exclusionReason: string | null }>;
  assignments: Array<{ evaluatorId: number; statusId: number }>;
}

describe('TSK-015-N28-6c-2 — reposición de evaluadores (ceish_test_db)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let hash: string;
  let password: string;
  let secretaria: Usuario;
  let investigador: Usuario;
  let presidenta: Usuario;
  const evaluadores: Record<string, Usuario> = {};
  /** Perfil con el que se crea y se repone cada persona. */
  const perfiles: Record<string, { id: number; enum: EvaluatorProfile }> = {};
  const tokens: Record<string, string> = {};
  let requisitos: Array<{ code: string; name: string }>;
  /** Auditorías lanzadas: el interceptor no las espera antes de responder. */
  const auditorias: Array<Promise<unknown>> = [];
  /** Respuestas abiertas: una prueba que vence puede dejar su petición en curso. */
  const enCurso = new Set<ServerResponse>();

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
    sendUnscheduledProtocolsAlert: jest.fn(),
  };

  const api = () => request(app.getHttpServer() as Server);
  const auth = (quien: string) => ({
    Authorization: `Bearer ${tokens[quien]}`,
  });

  async function consulta<T>(sql: string, params?: unknown[]): Promise<T[]> {
    return ds.query<T[]>(sql, params);
  }

  const PROTOCOLOS = `SELECT id FROM public.protocolos WHERE starts_with(titulo, '${PREFIX}')`;
  const VERSIONES = `SELECT id FROM public.versiones_protocolo WHERE protocolo_id IN (${PROTOCOLOS})`;
  const USUARIOS = `SELECT id FROM catalogos.usuarios WHERE email_institucional LIKE '%${EMAIL_DOMAIN}'`;

  async function cleanup(): Promise<void> {
    for (const sql of [
      `DELETE FROM recepcion.documentos WHERE protocolo_id IN (${PROTOCOLOS})`,
      `DELETE FROM recepcion.recepciones WHERE version_id IN (${VERSIONES})`,
      // 6c-3: una convocatoria creada por createMeeting (con otra numeración) se localiza por sus versiones.
      `DELETE FROM evaluacion.convocatorias WHERE id IN (SELECT convocatoria_id FROM evaluacion.convocatoria_protocolos WHERE version_id IN (${VERSIONES}))`,
      // La cascada borra las filas de convocatoria_protocolos.
      `DELETE FROM evaluacion.convocatorias WHERE starts_with(numero_convocatoria, '${CONVOCATORIA}')`,
      `DELETE FROM sistema.notificaciones WHERE usuario_id IN (${USUARIOS})`,
      `DELETE FROM sistema.audit_log WHERE usuario_id IN (${USUARIOS})`,
      `DELETE FROM evaluacion.asignaciones_evaluacion WHERE version_id IN (${VERSIONES})`,
      `UPDATE public.protocolos SET version_actual_id = NULL WHERE starts_with(titulo, '${PREFIX}')`,
      `DELETE FROM public.protocolo_investigadores WHERE protocolo_id IN (${PROTOCOLOS})`,
      `DELETE FROM public.protocolo_requisitos WHERE protocolo_id IN (${PROTOCOLOS})`,
      `DELETE FROM public.versiones_protocolo WHERE protocolo_id IN (${PROTOCOLOS})`,
      `DELETE FROM public.protocolos WHERE starts_with(titulo, '${PREFIX}')`,
      `DELETE FROM catalogos.evaluadores_perfil WHERE usuario_id IN (${USUARIOS})`,
      `DELETE FROM catalogos.usuarios_roles WHERE usuario_id IN (${USUARIOS})`,
      `DELETE FROM catalogos.usuarios WHERE email_institucional LIKE '%${EMAIL_DOMAIN}'`,
    ]) {
      await ds.query(sql);
    }
  }

  /**
   * Espera las peticiones abiertas y las auditorías lanzadas. Sin esto, una fila de auditoría puede
   * confirmarse después del DELETE de la limpieza y quedar como residuo.
   */
  async function esperarEscriturasPendientes(): Promise<void> {
    for (let intento = 0; intento < 600 && enCurso.size > 0; intento++) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    await Promise.allSettled(auditorias);
  }

  /** Tablas con filas de esta ejecución; vacío si no quedan residuos. */
  const residuos = (versiones: number[], usuarios: number[]) =>
    consulta<{ tabla: string; filas: number }>(
      `SELECT tabla, filas FROM (
         SELECT 'public.protocolos' AS tabla, count(*)::int AS filas
           FROM public.protocolos WHERE starts_with(titulo, '${PREFIX}')
         UNION ALL
         SELECT 'catalogos.usuarios', count(*)::int
           FROM catalogos.usuarios WHERE email_institucional LIKE '%${EMAIL_DOMAIN}'
         UNION ALL
         SELECT 'evaluacion.convocatorias', count(*)::int
           FROM evaluacion.convocatorias WHERE starts_with(numero_convocatoria, '${CONVOCATORIA}')
         UNION ALL
         SELECT 'evaluacion.convocatoria_protocolos', count(*)::int
           FROM evaluacion.convocatoria_protocolos WHERE version_id = ANY($1::int[])
         UNION ALL
         SELECT 'evaluacion.asignaciones_evaluacion', count(*)::int
           FROM evaluacion.asignaciones_evaluacion WHERE version_id = ANY($1::int[])
         UNION ALL
         SELECT 'evaluacion.herencia_evaluadores', count(*)::int
           FROM evaluacion.herencia_evaluadores WHERE version_id = ANY($1::int[])
         UNION ALL
         SELECT 'sistema.audit_log', count(*)::int
           FROM sistema.audit_log WHERE usuario_id = ANY($2::int[])
       ) AS conteos
       WHERE filas > 0`,
      [versiones, usuarios],
    );

  async function usuario(clave: string, rol: string): Promise<Usuario> {
    const email = `${clave.toLowerCase()}${EMAIL_DOMAIN}`;
    const nombre = `${PREFIX}${clave}`;
    const [row] = await consulta<{ id: number }>(
      `INSERT INTO catalogos.usuarios
         (cedula, nombres_completos, email_institucional, password_hash, activo, email_verificado)
       VALUES ($1, $2, $3, $4, true, true) RETURNING id`,
      [`ZZ62${clave}`.slice(0, 20), nombre, email, hash],
    );
    await ds.query(
      `INSERT INTO catalogos.usuarios_roles (usuario_id, rol_id)
       SELECT $1, id FROM catalogos.roles WHERE codigo = $2`,
      [row.id, rol],
    );
    return { id: row.id, email, nombre };
  }

  async function evaluador(
    clave: string,
    perfil: { id: number; enum: EvaluatorProfile },
  ): Promise<void> {
    evaluadores[clave] = await usuario(clave, 'EVALUADOR');
    perfiles[clave] = perfil;
    await ds.query(
      `INSERT INTO catalogos.evaluadores_perfil (usuario_id, perfil_id, activo)
       VALUES ($1, $2, true)`,
      [evaluadores[clave].id, perfil.id],
    );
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

  const activo = (claves: string[], valor: boolean) =>
    ds.query(
      `UPDATE catalogos.usuarios SET activo = $2 WHERE id = ANY($1::int[])`,
      [claves.map((c) => evaluadores[c].id), valor],
    );

  /** Deja inactivas a esas personas mientras corre el trabajo. */
  async function conInactivos<T>(
    claves: string[],
    trabajo: () => Promise<T>,
  ): Promise<T> {
    await activo(claves, false);
    try {
      return await trabajo();
    } finally {
      await activo(claves, true);
    }
  }

  const codigoDe = (nombre: string) => `${CONVOCATORIA}-${nombre}`;

  /** Protocolo IO con versión 1 completa: un evaluador en 7 por cada clave de `origen`. */
  async function protocolo(
    nombre: string,
    origen: string[],
    principalId = investigador.id,
  ): Promise<{ protocoloId: number; v1Id: number }> {
    const [p] = await consulta<{ id: number }>(
      `INSERT INTO public.protocolos
         (titulo, investigador_principal_id, tipo_estudio_id, estado_id, version, codigo_ceish)
       VALUES ($1, $2, $3, $4, 1, $5) RETURNING id`,
      [
        `${PREFIX}${nombre}`,
        principalId,
        TIPO_IO,
        EN_CONTROL,
        codigoDe(nombre),
      ],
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
       VALUES ($1, $2, $3)`,
      [v.id, COMPLETO, secretaria.id],
    );
    // Requisitos obligatorios aprobados: las versiones siguientes los heredan aprobados.
    for (const req of requisitos) {
      await ds.query(
        `INSERT INTO public.protocolo_requisitos
           (protocolo_id, version_id, codigo_requisito, nombre_requisito, estado, numero_paginas)
         VALUES ($1, $2, $3, $4, 'APROBADO', 1)`,
        [p.id, v.id, req.code, req.name],
      );
    }
    for (const clave of origen) {
      await asignacion(v.id, clave, 7);
    }
    return { protocoloId: p.id, v1Id: v.id };
  }

  async function asignacion(
    versionId: number,
    clave: string,
    estado: number,
  ): Promise<void> {
    await ds.query(
      `INSERT INTO evaluacion.asignaciones_evaluacion
         (version_id, evaluador_id, estado_id, perfil_id, es_asignado_anexo_10)
       VALUES ($1, $2, $3, $4, false)`,
      [versionId, evaluadores[clave].id, estado, perfiles[clave].id],
    );
  }

  /** Crea la versión siguiente con la copia real de los evaluadores (N28-6a) y devuelve su id. */
  async function siguienteVersion(protocoloId: number): Promise<number> {
    const orm = await ds
      .getRepository(ProtocolOrmEntity)
      .findOneByOrFail({ id: protocoloId });
    const [actual] = await consulta<{ numero_version: number }>(
      `SELECT numero_version FROM public.versiones_protocolo WHERE id = $1`,
      [orm.versionActualId],
    );
    const servicio = app.get(VersionSubsanacionService, { strict: false });
    await ds.transaction(async (manager) => {
      await servicio.crearSiguiente(manager, {
        protocolId: protocoloId,
        protocolOrm: orm,
        versionNumber: actual.numero_version,
        userId: secretaria.id,
      });
    });
    const [p] = await consulta<{ version_actual_id: number }>(
      `SELECT version_actual_id FROM public.protocolos WHERE id = $1`,
      [protocoloId],
    );
    return p.version_actual_id;
  }

  /** Protocolo con su versión 2 en la recepción indicada. */
  async function enVersion2(
    nombre: string,
    origen: string[],
    recepcion = INICIADO,
  ): Promise<{ protocoloId: number; v1Id: number; v2Id: number }> {
    const base = await protocolo(nombre, origen);
    const v2Id = await siguienteVersion(base.protocoloId);
    await ponerRecepcion(v2Id, recepcion);
    return { ...base, v2Id };
  }

  const ponerRecepcion = (versionId: number, estado: number) =>
    ds.query(
      `UPDATE recepcion.recepciones SET estado_id = $2 WHERE version_id = $1`,
      [versionId, estado],
    );

  const filas = (versionId: number): Promise<Fila[]> =>
    consulta<Fila>(
      `SELECT id, version_id, evaluador_id, perfil_id, modalidad_id, estado_id,
              fecha_limite::text AS fecha_limite, fecha_limite_ts, fecha_limite_revision,
              es_asignado_anexo_10, asignado_por
         FROM evaluacion.asignaciones_evaluacion
        WHERE version_id = $1 ORDER BY id`,
      [versionId],
    );

  /** Pares [clave, estado] de la versión, en orden de creación. */
  async function estados(versionId: number): Promise<Array<[string, number]>> {
    return (await filas(versionId)).map((f) => {
      const [clave] = Object.entries(evaluadores).find(
        ([, u]) => u.id === f.evaluador_id,
      ) as [string, Usuario];
      return [clave, f.estado_id];
    });
  }

  const registro = (versionId: number): Promise<Registro[]> =>
    consulta<Registro>(
      `SELECT evaluador_id, motivo_omision, momento
         FROM evaluacion.herencia_evaluadores
        WHERE version_id = $1 ORDER BY id`,
      [versionId],
    );

  async function estadoRecepcion(versionId: number): Promise<number> {
    const [r] = await consulta<{ estado_id: number }>(
      `SELECT estado_id FROM recepcion.recepciones WHERE version_id = $1`,
      [versionId],
    );
    return r.estado_id;
  }

  const auditoria = (protocoloId: number): Promise<Auditoria[]> =>
    consulta<Auditoria>(
      `SELECT accion, registro_id, datos_nuevos
         FROM sistema.audit_log
        WHERE usuario_id = $1 AND datos_nuevos ->> 'protocolId' = $2
          AND accion IN ('EVALUATOR_REPLENISHMENT', 'EVALUATOR_GROUP_DECLARED')
        ORDER BY accion`,
      [presidenta.id, String(protocoloId)],
    );

  /** El interceptor escribe después de responder: se espera a que llegue la fila. */
  async function esperarAuditoria(
    protocoloId: number,
    cuantas: number,
  ): Promise<Auditoria[]> {
    let filasAuditadas = await auditoria(protocoloId);
    for (let i = 0; i < 100 && filasAuditadas.length < cuantas; i++) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      filasAuditadas = await auditoria(protocoloId);
    }
    return filasAuditadas;
  }

  /** Todo lo que una petición rechazada no debe cambiar. */
  async function foto(protocoloId: number) {
    const deLasVersiones = `(SELECT id FROM public.versiones_protocolo WHERE protocolo_id = $1)`;
    return {
      filas: await consulta(
        `SELECT * FROM evaluacion.asignaciones_evaluacion
          WHERE version_id IN ${deLasVersiones} ORDER BY id`,
        [protocoloId],
      ),
      registro: await consulta(
        `SELECT * FROM evaluacion.herencia_evaluadores
          WHERE version_id IN ${deLasVersiones} ORDER BY id`,
        [protocoloId],
      ),
      recepciones: await consulta(
        `SELECT version_id, estado_id FROM recepcion.recepciones
          WHERE version_id IN ${deLasVersiones} ORDER BY version_id`,
        [protocoloId],
      ),
      auditoria: await auditoria(protocoloId),
    };
  }

  const url = (protocoloId: number) =>
    `/api/evaluations/protocols/${protocoloId}/replenishment`;
  const enviar = (protocoloId: number, cuerpo: object, quien = 'PRE') =>
    api().post(url(protocoloId)).set(auth(quien)).send(cuerpo);
  const persona = (clave: string, extra: object = {}) => ({
    evaluatorId: evaluadores[clave].id,
    profile: perfiles[clave].enum,
    ...extra,
  });
  const reponer = (protocoloId: number, clave: string) =>
    enviar(protocoloId, persona(clave));
  const declarar = (protocoloId: number, reason = 'Sin más personas') =>
    enviar(protocoloId, { declareComplete: true, reason });
  const finalizar = (protocoloId: number) =>
    api()
      .post(`/api/reception/protocol/${protocoloId}/finalize`)
      .set(auth('SEC'))
      .send({});

  const datos = <T>(res: request.Response): T => (res.body as { data: T }).data;
  const mensaje = (res: request.Response): string =>
    (res.body as { message: string }).message;

  async function estado(protocoloId: number): Promise<Estado> {
    const res = await api().get(url(protocoloId)).set(auth('PRE'));
    expect(res.status).toBe(200);
    return datos<Estado>(res);
  }

  async function esperarRechazo(
    protocoloId: number,
    peticion: () => request.Test,
    status: number,
    texto: string,
  ): Promise<void> {
    const antes = await foto(protocoloId);
    sendHtml.mockClear();

    const res = await peticion();

    expect([res.status, mensaje(res)]).toEqual([status, texto]);
    expect(await foto(protocoloId)).toEqual(antes);
    expect(sendHtml).not.toHaveBeenCalled();
  }

  const asuntoAsignacion = (nombre: string) =>
    `Asignación de Evaluación Ética - ${codigoDe(nombre)}`;
  const asuntoPresidencia = (nombre: string) =>
    `CEISH: falta completar evaluadores del protocolo ${codigoDe(nombre)}`;
  const avisosPresidencia = (nombre: string) =>
    sendHtml.mock.calls.filter(
      ([destino, asunto]) =>
        destino === presidenta.email && asunto === asuntoPresidencia(nombre),
    );
  const avisosOmitidos = () =>
    sendHtml.mock.calls.filter(
      ([destino, asunto]) =>
        destino === secretaria.email && asunto.includes('evaluadores omitidos'),
    );

  /** Cada persona activada recibe un solo correo de asignación y ningún otro evaluador recibe nada. */
  function esperarAsignaciones(nombre: string, claves: string[]): void {
    const emails = new Set(Object.values(evaluadores).map((e) => e.email));
    const aEvaluadores = sendHtml.mock.calls
      .filter(([destino]) => emails.has(destino))
      .map(([destino, asunto]) => [destino, asunto])
      .sort();
    expect(aEvaluadores).toEqual(
      claves
        .map((c) => [evaluadores[c].email, asuntoAsignacion(nombre)])
        .sort(),
    );
  }

  function esperarActivadas(lista: Fila[]): void {
    for (const fila of lista) {
      expect(fila.estado_id).toBe(6);
      expect(fila.fecha_limite_revision).toBeInstanceOf(Date);
      expect(fila.es_asignado_anexo_10).toBe(false);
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
      .overrideProvider(IStorageService)
      .useValue({
        generateUploadUrl: jest.fn((clave: string) =>
          Promise.resolve(`https://upload.test/${clave}`),
        ),
        getDownloadUrl: jest
          .fn()
          .mockResolvedValue('https://download.test/f.pdf'),
        getMetadata: jest.fn().mockResolvedValue({
          contentType: 'application/pdf',
          contentLength: PDF.length,
        }),
        readRange: jest.fn().mockResolvedValue(PDF),
        deleteFile: jest.fn().mockResolvedValue(undefined),
        uploadFile: jest.fn().mockResolvedValue(undefined),
      })
      .compile();

    app = fix.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalInterceptors(new ResponseInterceptor()); // igual que main.ts
    app.useGlobalPipes(new GlobalValidationPipe());
    // Escuchando: las peticiones simultáneas comparten el mismo servidor.
    await app.listen(0);
    (app.getHttpServer() as Server).on(
      'request',
      (_req: IncomingMessage, res: ServerResponse) => {
        enCurso.add(res);
        res.once('close', () => enCurso.delete(res));
      },
    );
    const auditoriaReal = app.get(AuditService, { strict: false });
    const crear = auditoriaReal.createLog.bind(
      auditoriaReal,
    ) as AuditService['createLog'];
    jest.spyOn(auditoriaReal, 'createLog').mockImplementation((datos) => {
      const escritura = crear(datos);
      auditorias.push(escritura);
      return escritura;
    });

    ds = app.get(DataSource);
    const [{ current_database }] = await consulta<{
      current_database: string;
    }>('SELECT current_database()');
    if (!current_database.includes('test')) {
      throw new Error(`ABORT: DataSource conectado a '${current_database}'.`);
    }

    await cleanup();

    requisitos = await app
      .get(RequirementsService, { strict: false })
      .calcularRequeridos(StudyTypeCode.IO, {});

    // Contraseña generada en cada ejecución; no se imprime ni se guarda.
    password = `${randomBytes(18).toString('base64url')}Aa1!`;
    hash = await bcrypt.hash(password, 10);
    secretaria = await usuario('SEC', 'SECRETARIA');
    investigador = await usuario('INV', 'INVESTIGADOR');
    presidenta = await usuario('PRE', 'PRESIDENTE');

    const catalogo = (
      await consulta<{ id: number; nombre: string }>(
        `SELECT id, nombre FROM catalogos.perfiles_evaluador WHERE activo = true ORDER BY id`,
      )
    ).flatMap((p) => {
      const tipo = toEvaluatorProfile(p.nombre);
      return tipo ? [{ id: p.id, enum: tipo }] : [];
    });
    const sociedad = catalogo.find(
      (p) => p.enum === EvaluatorProfile.SOCIEDAD_CIVIL,
    );
    const [uno, dos] = catalogo.filter(
      (p) => p.enum !== EvaluatorProfile.SOCIEDAD_CIVIL,
    );
    if (!sociedad || !uno || !dos) {
      throw new Error(
        'ABORT: el catálogo necesita Sociedad civil y dos perfiles que no lo sean.',
      );
    }

    // J y M no son de Sociedad civil; S sí. INA e INS se desactivan en algunos casos.
    for (const clave of ['J1', 'J2', 'J3', 'INA', 'COI', 'EQUIPO', 'PI']) {
      await evaluador(clave, uno);
    }
    await evaluador('M1', dos);
    for (const clave of ['S1', 'S2', 'S3', 'INS']) {
      await evaluador(clave, sociedad);
    }

    await login('SEC', secretaria);
    await login('PRE', presidenta);
    await login('INV', investigador);
    await login('J1', evaluadores.J1);
  }, 180_000);

  afterAll(async () => {
    try {
      if (ds) {
        await esperarEscriturasPendientes();
        // Los ids se capturan antes de limpiar: después ya no hay cómo localizar las filas.
        const versiones = (await consulta<{ id: number }>(VERSIONES)).map(
          (v) => v.id,
        );
        const usuarios = (await consulta<{ id: number }>(USUARIOS)).map(
          (u) => u.id,
        );
        await cleanup();
        const quedan = await residuos(versiones, usuarios);
        if (quedan.length > 0) {
          throw new Error(
            `Residuos ${PREFIX}: ${quedan.map((r) => `${r.tabla}=${r.filas}`).join(', ')}`,
          );
        }
      }
    } finally {
      // También si hay residuos o falla la limpieza: la aplicación no debe quedar abierta.
      await app?.close();
    }
  }, 120_000);

  describe('roles', () => {
    let protocoloId: number;

    beforeAll(async () => {
      ({ protocoloId } = await enVersion2('roles', ['J1', 'J2']));
    }, 60_000);

    it.each(['SEC', 'J1', 'INV'])(
      'POST con %s responde 403 y no escribe',
      async (quien) => {
        const antes = await foto(protocoloId);

        const res = await enviar(protocoloId, persona('S1'), quien);

        expect(res.status).toBe(403);
        expect(await foto(protocoloId)).toEqual(antes);
      },
    );

    it('sin token, POST y GET responden 401', async () => {
      const post = await api().post(url(protocoloId)).send(persona('S1'));
      const get = await api().get(url(protocoloId));

      expect([post.status, get.status]).toEqual([401, 401]);
    });

    it.each<[string, number]>([
      ['SEC', 200],
      ['PRE', 200],
      ['J1', 403],
      ['INV', 403],
    ])('GET con %s responde %i', async (quien, status) => {
      const res = await api().get(url(protocoloId)).set(auth(quien));

      expect(res.status).toBe(status);
    });
  });

  describe('rechazos sin escrituras', () => {
    it('forma de la petición: 400', async () => {
      const { protocoloId } = await enVersion2('forma', ['J1', 'J2']);
      await esperarRechazo(
        protocoloId,
        () =>
          enviar(
            protocoloId,
            persona('S1', { declareComplete: true, reason: 'x' }),
          ),
        400,
        'Envíe una persona o la declaración de grupo completo, no ambas.',
      );
      for (const cuerpo of [
        {},
        { evaluatorId: evaluadores.S1.id, profile: 'OTRO' },
        { declareComplete: true, reason: '   ' },
        { declareComplete: false, reason: 'x' },
      ]) {
        const antes = await foto(protocoloId);
        const res = await enviar(protocoloId, cuerpo);

        expect(res.status).toBe(400);
        expect(await foto(protocoloId)).toEqual(antes);
      }
    }, 60_000);

    it('protocolo inexistente: 404 en POST y GET', async () => {
      const post = await reponer(999_999_999, 'S1');
      const get = await api().get(url(999_999_999)).set(auth('PRE'));

      expect([post.status, mensaje(post)]).toEqual([
        404,
        'El protocolo no existe.',
      ]);
      expect(get.status).toBe(404);
    });

    it('versión indicada que no es la vigente y versión 1', async () => {
      const dos = await enVersion2('version', ['J1', 'J2']);
      await esperarRechazo(
        dos.protocoloId,
        () => enviar(dos.protocoloId, persona('S1', { versionId: dos.v1Id })),
        400,
        'La versión indicada no es la versión activa del protocolo.',
      );

      const { protocoloId } = await protocolo('primera', ['J1', 'J2']);
      await esperarRechazo(
        protocoloId,
        () => reponer(protocoloId, 'S1'),
        409,
        'La reposición solo aplica a una versión posterior a la primera.',
      );
      expect(await estado(protocoloId)).toMatchObject({
        stage: null,
        missingComposition: null,
      });
    }, 60_000);

    it('versión activada: 409', async () => {
      const { protocoloId, v2Id } = await enVersion2('activada', ['J1', 'S1']);
      await ds.query(
        `UPDATE evaluacion.asignaciones_evaluacion SET estado_id = 6 WHERE version_id = $1`,
        [v2Id],
      );

      for (const peticion of [
        () => reponer(protocoloId, 'S2'),
        () => declarar(protocoloId),
      ]) {
        await esperarRechazo(protocoloId, peticion, 409, YA_ACTIVADA);
      }
    }, 60_000);

    it('versión en una convocatoria: 409, y el estado la marca agendada', async () => {
      const { protocoloId, v2Id } = await enVersion2('agendada', ['J1']);
      const [conv] = await consulta<{ id: string }>(
        `INSERT INTO evaluacion.convocatorias (numero_convocatoria, fecha_reunion, estado)
         VALUES ($1, now() + interval '10 days', 'PROGRAMADA') RETURNING id`,
        [`${CONVOCATORIA}-A1`],
      );
      await ds.query(
        `INSERT INTO evaluacion.convocatoria_protocolos
           (convocatoria_id, protocolo_id, version_id, fecha_plazo_normativo, orden)
         VALUES ($1, $2, $3, CURRENT_DATE + 30, 1)`,
        [conv.id, protocoloId, v2Id],
      );

      await esperarRechazo(
        protocoloId,
        () => reponer(protocoloId, 'S1'),
        409,
        'La versión ya está en una convocatoria y no admite reposición ni declaración.',
      );
      expect((await estado(protocoloId)).scheduled).toBe(true);
    }, 60_000);

    it('persona no elegible: 400', async () => {
      const { protocoloId } = await enVersion2('elegible', ['J1', 'J2']);

      await esperarRechazo(
        protocoloId,
        () =>
          enviar(protocoloId, {
            evaluatorId: 999_999_999,
            profile: EvaluatorProfile.SOCIEDAD_CIVIL,
          }),
        400,
        'El evaluador con ID 999999999 no existe.',
      );
      await conInactivos(['INS'], () =>
        esperarRechazo(
          protocoloId,
          () => reponer(protocoloId, 'INS'),
          400,
          `El evaluador con ID ${evaluadores.INS.id} no está activo.`,
        ),
      );
      await esperarRechazo(
        protocoloId,
        () =>
          enviar(protocoloId, {
            evaluatorId: evaluadores.J3.id,
            profile: EvaluatorProfile.SOCIEDAD_CIVIL,
          }),
        400,
        `El evaluador con ID ${evaluadores.J3.id} no tiene activo el perfil SOCIEDAD_CIVIL.`,
      );
    }, 60_000);

    it('exclusiones: ya asignado, conflicto de interés, equipo e investigador principal', async () => {
      const base = await protocolo(
        'exclusion',
        ['J1', 'J2'],
        evaluadores.PI.id,
      );
      await asignacion(base.v1Id, 'COI', 27);
      await ds.query(
        `INSERT INTO public.protocolo_investigadores
           (nombre_completo, identificacion, cargo, institucion, email, telefono,
            formacion_academica, rol, protocolo_id, usuario_id)
         VALUES ($1, 'ZZ620000', 'Docente', 'ZZ', $2, '0000000000', 'ZZ',
                 'CO_INVESTIGADOR', $3, $4)`,
        [
          evaluadores.EQUIPO.nombre,
          evaluadores.EQUIPO.email,
          base.protocoloId,
          evaluadores.EQUIPO.id,
        ],
      );
      await siguienteVersion(base.protocoloId);
      const { protocoloId } = base;
      const equipo =
        'La persona forma parte del equipo investigador del protocolo.';

      for (const [clave, texto] of [
        ['J1', 'La persona ya está asignada en esta versión.'],
        [
          'COI',
          'La persona tiene una reasignación por conflicto de interés en este protocolo.',
        ],
        ['EQUIPO', equipo],
        ['PI', equipo],
      ]) {
        await esperarRechazo(
          protocoloId,
          () => reponer(protocoloId, clave),
          409,
          texto,
        );
      }
      const { candidates } = await estado(protocoloId);
      const motivo = (clave: string) =>
        candidates.find((c) => c.evaluatorId === evaluadores[clave].id)
          ?.exclusionReason;
      expect(['J1', 'COI', 'EQUIPO', 'PI', 'S1'].map(motivo)).toEqual([
        'YA_ASIGNADO',
        'CONFLICTO_INTERES',
        'EQUIPO_INVESTIGADOR',
        'EQUIPO_INVESTIGADOR',
        null,
      ]);
    }, 60_000);

    it('tope alcanzado con los dos tipos: 409', async () => {
      const { protocoloId } = await enVersion2('tope', ['J1', 'S1']);

      await esperarRechazo(
        protocoloId,
        () => reponer(protocoloId, 'S2'),
        409,
        MAXIMO_2,
      );
    }, 60_000);

    it('declaración: recepción incompleta, menos de 2, composición y requerido alcanzado', async () => {
      const sinRecepcion = await enVersion2('dec-recepcion', ['J1', 'S1']);
      const pocos = await enVersion2('dec-pocos', ['J1'], COMPLETO);
      const sinSc = await enVersion2('dec-sc', ['J1', 'J2'], COMPLETO);
      const alcanzado = await enVersion2('dec-meta', ['J1', 'S1'], COMPLETO);

      for (const [caso, texto] of [
        [
          sinRecepcion,
          'La recepción de la versión activa del protocolo no está completa.',
        ],
        [pocos, 'Se necesitan al menos 2 evaluadores elegibles.'],
        [sinSc, FALTA_SC],
        [
          alcanzado,
          'El grupo ya alcanza lo requerido (2); no corresponde la declaración.',
        ],
      ] as const) {
        await esperarRechazo(
          caso.protocoloId,
          () => declarar(caso.protocoloId),
          409,
          texto,
        );
      }
    }, 120_000);

    it('un rechazo de la declaración revierte también el archivado del no elegible', async () => {
      const { protocoloId, v2Id } = await enVersion2(
        'dec-revierte',
        ['J1', 'INA', 'J2'],
        COMPLETO,
      );

      await conInactivos(['INA'], () =>
        esperarRechazo(protocoloId, () => declarar(protocoloId), 409, FALTA_SC),
      );
      expect(await estados(v2Id)).toEqual([
        ['J1', 5],
        ['INA', 5],
        ['J2', 5],
      ]);
    }, 60_000);
  });

  describe('cupo extra con el máximo alcanzado y sin un tipo', () => {
    it.each<[string, string[], string, string, string]>([
      ['extra-sc', ['J1', 'M1'], 'J2', SOLO_SC, 'S1'],
      ['extra-no-sc', ['S1', 'S2'], 'S3', SOLO_NO_SC, 'J1'],
    ])(
      '%s: solo entra quien aporta el tipo que falta y activa las tres',
      async (nombre, origen, rechazada, texto, admitida) => {
        const { protocoloId, v2Id } = await enVersion2(
          nombre,
          origen,
          COMPLETO,
        );
        await esperarRechazo(
          protocoloId,
          () => reponer(protocoloId, rechazada),
          409,
          texto,
        );

        const res = await reponer(protocoloId, admitida);

        expect(res.status).toBe(201);
        expect(datos(res)).toMatchObject({
          statusId: 6,
          activated: true,
          activeCount: 3,
          goal: 2,
          required: 2,
          warnings: [],
        });
        const activadas = await filas(v2Id);
        expect(activadas).toHaveLength(3);
        esperarActivadas(activadas);
        esperarAsignaciones(nombre, [...origen, admitida]);
      },
      90_000,
    );
  });

  describe('composición, archivado, correos y auditoría', () => {
    const NOMBRE = 'composicion';
    let protocoloId: number;
    let v2Id: number;
    let recepcion: request.Response;
    let correosRecepcion: Array<[string, string, string]>;

    beforeAll(async () => {
      ({ protocoloId, v2Id } = await enVersion2(NOMBRE, ['J1', 'S1', 'J2']));
      // S1 deja de ser elegible entre la copia y la recepción.
      await activo(['S1'], false);
      sendHtml.mockClear();
      recepcion = await finalizar(protocoloId);
      correosRecepcion = [...sendHtml.mock.calls];
    }, 120_000);

    afterAll(async () => {
      await activo(['S1'], true);
    });

    it('la recepción archiva al no elegible, deja el grupo en 5 y avisa a la Presidencia y a la Secretaría', async () => {
      expect(recepcion.status).toBe(201);
      expect(await estadoRecepcion(v2Id)).toBe(COMPLETO);
      expect(await estados(v2Id)).toEqual([
        ['J1', 5],
        ['S1', 8],
        ['J2', 5],
      ]);
      const aviso = correosRecepcion.filter(
        ([destino, asunto]) =>
          destino === presidenta.email && asunto === asuntoPresidencia(NOMBRE),
      );
      expect(aviso).toHaveLength(1);
      expect(aviso[0][2]).toContain(
        'falta completar evaluadores (2 de 3) · falta Sociedad civil',
      );
      expect(
        correosRecepcion.filter(
          ([destino, asunto]) =>
            destino === secretaria.email &&
            asunto.includes('evaluadores omitidos'),
        ),
      ).toHaveLength(1);
      const emails = Object.values(evaluadores).map((e) => e.email);
      for (const [destino] of correosRecepcion) {
        expect(emails).not.toContain(destino);
      }
    });

    it('el estado muestra la etapa, lo que falta, los conteos, el omitido y los candidatos', async () => {
      const actual = await estado(protocoloId);

      expect(actual).toMatchObject({
        stage: ETAPA,
        missingComposition: 'SOCIEDAD_CIVIL',
        activated: false,
        scheduled: false,
        goal: 3,
        required: 3,
        floor: 2,
        cap: 3,
        countByStatus: { '5': 2, '6': 0, '7': 0, '8': 1, '26': 0, '27': 0 },
      });
      expect(actual.omitted).toEqual([
        expect.objectContaining({
          evaluatorId: evaluadores.S1.id,
          reason: 'USUARIO_INACTIVO',
          stage: 'ACTIVACION',
        }),
      ]);
      expect(actual.assignments.map((a) => a.evaluatorId)).toEqual(
        expect.arrayContaining([evaluadores.J1.id, evaluadores.J2.id]),
      );
      const motivo = (clave: string) =>
        actual.candidates.find((c) => c.evaluatorId === evaluadores[clave].id)
          ?.exclusionReason;
      expect(['J1', 'S1', 'S2'].map(motivo)).toEqual([
        'YA_ASIGNADO',
        'USUARIO_INACTIVO',
        null,
      ]);
    });

    it('el último cupo no admite dejar el grupo sin Sociedad civil', async () => {
      await esperarRechazo(
        protocoloId,
        () => reponer(protocoloId, 'J3'),
        409,
        FALTA_SC,
      );
    });

    it('la reposición que completa activa a todos, con un correo por persona y su auditoría', async () => {
      sendHtml.mockClear();

      const res = await reponer(protocoloId, 'S2');

      expect(res.status).toBe(201);
      expect(datos(res)).toMatchObject({
        protocolId: protocoloId,
        versionId: v2Id,
        versionNumber: 2,
        evaluatorId: evaluadores.S2.id,
        profile: EvaluatorProfile.SOCIEDAD_CIVIL,
        statusId: 6,
        activated: true,
        activeCount: 3,
        goal: 3,
        required: 3,
        warnings: [],
      });
      const todas = await filas(v2Id);
      const activadas = todas.filter((f) => f.estado_id !== 8);
      expect(activadas).toHaveLength(3);
      esperarActivadas(activadas);
      expect(todas.at(-1)).toMatchObject({
        evaluador_id: evaluadores.S2.id,
        perfil_id: perfiles.S2.id,
        modalidad_id: null,
        asignado_por: presidenta.id,
      });
      esperarAsignaciones(NOMBRE, ['J1', 'J2', 'S2']);
      expect(avisosPresidencia(NOMBRE)).toHaveLength(0);

      const [fila, ...otras] = await esperarAuditoria(protocoloId, 1);
      expect(otras).toEqual([]);
      expect(fila).toEqual({
        accion: 'EVALUATOR_REPLENISHMENT',
        registro_id: null,
        datos_nuevos: {
          protocolId: protocoloId,
          versionId: v2Id,
          evaluatorId: evaluadores.S2.id,
          profile: EvaluatorProfile.SOCIEDAD_CIVIL,
          activeCount: 3,
        },
      });
      expect(await estado(protocoloId)).toMatchObject({
        activated: true,
        stage: null,
        missingComposition: null,
      });
    }, 60_000);
  });

  // Fuera del bloque anterior, que deja inactivo a S1: debe estar activo cuando la v2 copia a los
  // evaluadores, para que su fila exista en 5 y deje de ser elegible después.
  describe('archivado desde la reposición', () => {
    it('con la recepción puesta en 10 sin activar, la reposición es la que archiva y activa', async () => {
      const nombre = 'archiva';
      const otro = await enVersion2(nombre, ['J1', 'J2', 'S1'], COMPLETO);
      expect(await estados(otro.v2Id)).toEqual([
        ['J1', 5],
        ['J2', 5],
        ['S1', 5],
      ]);

      await conInactivos(['S1'], async () => {
        // La fila en 5 del no elegible sigue en el conteo y en la lista, pero no cubre su tipo.
        const antes = await estado(otro.protocoloId);
        expect(antes).toMatchObject({
          stage: ETAPA,
          missingComposition: 'SOCIEDAD_CIVIL',
          countByStatus: { '5': 3, '6': 0, '7': 0, '8': 0, '26': 0, '27': 0 },
        });
        expect(antes.assignments).toHaveLength(3);
        expect(antes.assignments).toContainEqual(
          expect.objectContaining({
            evaluatorId: evaluadores.S1.id,
            statusId: 5,
          }),
        );
        sendHtml.mockClear();

        const res = await reponer(otro.protocoloId, 'S2');

        expect(res.status).toBe(201);
        expect(datos(res)).toMatchObject({ activated: true, activeCount: 3 });
      });
      expect(await estados(otro.v2Id)).toEqual([
        ['J1', 6],
        ['J2', 6],
        ['S1', 8],
        ['S2', 6],
      ]);
      expect(await registro(otro.v2Id)).toContainEqual({
        evaluador_id: evaluadores.S1.id,
        motivo_omision: 'USUARIO_INACTIVO',
        momento: 'ACTIVACION',
      });
      expect(avisosOmitidos()).toHaveLength(1);
      esperarAsignaciones(nombre, ['J1', 'J2', 'S2']);
    }, 90_000);
  });

  describe('grupo completo en espera de la recepción', () => {
    const NOMBRE = 'espera';

    it('la reposición deja todo en 5 sin fechas ni correos y la recepción activa', async () => {
      const { protocoloId, v2Id } = await conInactivos(['INS'], () =>
        enVersion2(NOMBRE, ['J1', 'INS']),
      );
      sendHtml.mockClear();

      const res = await reponer(protocoloId, 'S1');

      expect(res.status).toBe(201);
      expect(datos(res)).toMatchObject({
        statusId: 5,
        activated: false,
        activeCount: 2,
        goal: 2,
        required: 2,
        warnings: [ESPERA_RECEPCION],
      });
      for (const fila of await filas(v2Id)) {
        expect(fila).toMatchObject({
          estado_id: 5,
          fecha_limite: null,
          fecha_limite_ts: null,
          fecha_limite_revision: null,
          es_asignado_anexo_10: false,
        });
      }
      expect(sendHtml).not.toHaveBeenCalled();
      expect(await esperarAuditoria(protocoloId, 1)).toHaveLength(1);
      expect(await estado(protocoloId)).toMatchObject({
        stage: null,
        missingComposition: null,
      });

      expect((await finalizar(protocoloId)).status).toBe(201);

      esperarActivadas(await filas(v2Id));
      esperarAsignaciones(NOMBRE, ['J1', 'S1']);
      expect(avisosPresidencia(NOMBRE)).toHaveLength(0);
    }, 120_000);

    it('una reposición que no completa avisa en la respuesta lo que falta, sin correos', async () => {
      const { protocoloId, v2Id } = await enVersion2(
        'parcial',
        ['J1', 'J2', 'M1', 'S1'],
        COMPLETO,
      );
      await ds.query(
        `DELETE FROM evaluacion.asignaciones_evaluacion
          WHERE version_id = $1 AND evaluador_id = ANY($2::int[])`,
        [v2Id, ['J2', 'M1', 'S1'].map((c) => evaluadores[c].id)],
      );
      sendHtml.mockClear();

      const res = await reponer(protocoloId, 'J3');

      expect(res.status).toBe(201);
      expect(datos(res)).toMatchObject({
        statusId: 5,
        activated: false,
        activeCount: 2,
        goal: 4,
        warnings: [
          'falta completar evaluadores (2 de 4) · falta Sociedad civil',
        ],
      });
      expect(sendHtml).not.toHaveBeenCalled();
    }, 60_000);
  });

  describe('declaración «continuar con 2 o más»', () => {
    const NOMBRE = 'declaracion';

    it('activa por debajo de la meta, audita con el motivo y no se repite', async () => {
      const { protocoloId, v2Id } = await enVersion2(NOMBRE, [
        'J1',
        'S1',
        'J2',
      ]);

      await conInactivos(['J2'], async () => {
        expect((await finalizar(protocoloId)).status).toBe(201);
        sendHtml.mockClear();

        const res = await declarar(protocoloId, '  Sin más personas  ');

        expect(res.status).toBe(201);
        expect(datos(res)).toEqual({
          protocolId: protocoloId,
          versionId: v2Id,
          versionNumber: 2,
          declaredComplete: true,
          activated: true,
          activeCount: 2,
          goal: 3,
          required: 3,
          warnings: [],
        });
      });
      expect(await estados(v2Id)).toEqual([
        ['J1', 6],
        ['S1', 6],
        ['J2', 8],
      ]);
      esperarAsignaciones(NOMBRE, ['J1', 'S1']);
      expect(avisosPresidencia(NOMBRE)).toHaveLength(0);

      const auditadas = await esperarAuditoria(protocoloId, 2);
      expect(auditadas).toEqual([
        {
          accion: 'EVALUATOR_GROUP_DECLARED',
          registro_id: protocoloId,
          datos_nuevos: {
            protocolId: protocoloId,
            versionId: v2Id,
            versionNumber: 2,
            reason: 'Sin más personas',
            activeCount: 2,
            goal: 3,
            required: 3,
          },
        },
        {
          accion: 'EVALUATOR_REPLENISHMENT',
          registro_id: null,
          datos_nuevos: {
            protocolId: protocoloId,
            versionId: v2Id,
            reason: '  Sin más personas  ',
            activeCount: 2,
          },
        },
      ]);

      await esperarRechazo(
        protocoloId,
        () => declarar(protocoloId),
        409,
        YA_ACTIVADA,
      );
    }, 120_000);
  });

  describe('versión 3 con una fila más que el tope', () => {
    /** v2 activada con tres personas por el cupo extra; la v3 las hereda con la meta en 2. */
    async function enVersion3(nombre: string) {
      const base = await enVersion2(nombre, ['J1', 'J2'], COMPLETO);
      expect((await reponer(base.protocoloId, 'S1')).status).toBe(201);
      await esperarAuditoria(base.protocoloId, 1);
      const v3Id = await siguienteVersion(base.protocoloId);
      return { protocoloId: base.protocoloId, v3Id };
    }

    it('con todas elegibles la recepción activa las tres', async () => {
      const nombre = 'v3-completa';
      const { protocoloId, v3Id } = await enVersion3(nombre);
      expect(await estado(protocoloId)).toMatchObject({
        goal: 2,
        required: 2,
        cap: 2,
        countByStatus: expect.objectContaining({ '5': 3 }) as unknown,
      });
      sendHtml.mockClear();

      expect((await finalizar(protocoloId)).status).toBe(201);

      const activadas = await filas(v3Id);
      expect(activadas).toHaveLength(3);
      esperarActivadas(activadas);
      esperarAsignaciones(nombre, ['J1', 'J2', 'S1']);
      expect(avisosPresidencia(nombre)).toHaveLength(0);
    }, 120_000);

    it('sin Sociedad civil admite el cupo extra solo de ese tipo', async () => {
      const { protocoloId, v3Id } = await enVersion3('v3-extra');

      await conInactivos(['S1'], async () => {
        expect(await estado(protocoloId)).toMatchObject({
          stage: null,
          missingComposition: 'SOCIEDAD_CIVIL',
        });
        await ponerRecepcion(v3Id, COMPLETO);
        await esperarRechazo(
          protocoloId,
          () => reponer(protocoloId, 'J3'),
          409,
          SOLO_SC,
        );

        const res = await reponer(protocoloId, 'S2');

        expect(res.status).toBe(201);
        expect(datos(res)).toMatchObject({
          activated: true,
          activeCount: 3,
          goal: 2,
        });
      });
      expect(await estados(v3Id)).toEqual([
        ['J1', 6],
        ['J2', 6],
        ['S1', 8],
        ['S2', 6],
      ]);
    }, 120_000);
  });

  describe('rollback', () => {
    it('si la activación falla desde la reposición, no queda la fila ni el archivado', async () => {
      const { protocoloId, v2Id } = await enVersion2(
        'rollback',
        ['J1', 'INA'],
        COMPLETO,
      );
      const params = app.get(SystemParamsService, { strict: false });
      const original = params.get.bind(params) as SystemParamsService['get'];

      await conInactivos(['INA'], async () => {
        const antes = await foto(protocoloId);
        const fallo = jest.spyOn(params, 'get').mockImplementation((clave) => {
          if (clave === SP_PLAZO_REVISION_OFICIO) {
            throw new Error('fallo de activación de prueba');
          }
          return original(clave);
        });
        sendHtml.mockClear();
        try {
          expect((await reponer(protocoloId, 'S1')).status).toBe(500);
        } finally {
          fallo.mockRestore();
        }
        expect(await foto(protocoloId)).toEqual(antes);
        expect(sendHtml).not.toHaveBeenCalled();

        // Nada queda bloqueado: el reintento funciona.
        expect((await reponer(protocoloId, 'S1')).status).toBe(201);
      });
      expect(await estados(v2Id)).toEqual([
        ['J1', 6],
        ['INA', 8],
        ['S1', 6],
      ]);
    }, 90_000);

    it('si la auditoría de la declaración falla, nada se activa', async () => {
      const { protocoloId } = await enVersion2(
        'rollback-dec',
        ['J1', 'S1', 'INA'],
        COMPLETO,
      );

      await conInactivos(['INA'], async () => {
        const antes = await foto(protocoloId);
        const fallo = jest
          .spyOn(EvaluationTypeOrmRepository.prototype, 'saveAuditEntry')
          .mockRejectedValueOnce(new Error('fallo de auditoría de prueba'));
        sendHtml.mockClear();
        try {
          expect((await declarar(protocoloId)).status).toBe(500);
          expect(fallo).toHaveBeenCalledTimes(1);
        } finally {
          fallo.mockRestore();
        }
        expect(await foto(protocoloId)).toEqual(antes);
        expect(sendHtml).not.toHaveBeenCalled();
      });
    }, 90_000);
  });

  describe('concurrencia con la fila retenida desde otra conexión', () => {
    async function esperarBloqueadas(cuantas: number): Promise<void> {
      for (let intento = 0; intento < 300; intento++) {
        const [r] = await consulta<{ n: number }>(
          `SELECT count(*)::int AS n FROM pg_stat_activity
            WHERE datname = current_database() AND wait_event_type = 'Lock'`,
        );
        if (r.n >= cuantas) return;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      throw new Error(`No hay ${cuantas} peticiones esperando el bloqueo.`);
    }

    /**
     * Retiene una fila, lanza las peticiones una a una (cada una debe quedar esperando) y la suelta:
     * PostgreSQL las atiende en el orden en que llegaron.
     */
    async function conFilaRetenida(
      sql: string,
      id: number,
      peticiones: Array<() => request.Test>,
    ): Promise<request.Response[]> {
      const holder = ds.createQueryRunner();
      const pendientes: Array<Promise<request.Response>> = [];
      await holder.connect();
      try {
        await holder.startTransaction();
        await holder.query(sql, [id]);
        for (const peticion of peticiones) {
          pendientes.push(peticion().then((r) => r));
          await esperarBloqueadas(pendientes.length);
        }
        await holder.commitTransaction();
        return await Promise.all(pendientes);
      } finally {
        if (holder.isTransactionActive) await holder.rollbackTransaction();
        await Promise.allSettled(pendientes);
        await holder.release();
      }
    }

    const PROTOCOLO_RETENIDO = `SELECT id FROM public.protocolos WHERE id = $1 FOR UPDATE`;
    const RECEPCION_RETENIDA = `SELECT id FROM recepcion.recepciones WHERE version_id = $1 FOR UPDATE`;

    it('dos reposiciones por el último cupo: entra una y la otra encuentra el máximo', async () => {
      const { protocoloId, v2Id } = await conInactivos(['INS'], () =>
        enVersion2('cupo', ['J1', 'INS']),
      );

      const respuestas = await conFilaRetenida(
        PROTOCOLO_RETENIDO,
        protocoloId,
        [() => reponer(protocoloId, 'S1'), () => reponer(protocoloId, 'S2')],
      );

      expect(respuestas.map((r) => r.status).sort()).toEqual([201, 409]);
      const rechazada = respuestas.find((r) => r.status === 409);
      expect(rechazada && mensaje(rechazada)).toBe(MAXIMO_2);
      expect(await filas(v2Id)).toHaveLength(2);
    }, 90_000);

    it.each(['reposicion', 'recepcion'])(
      'reposición y recepción completa a la vez, primero %s: se activa una sola vez',
      async (primero) => {
        const nombre = `carrera-${primero}`;
        const { protocoloId, v2Id } = await conInactivos(['INS'], () =>
          enVersion2(nombre, ['J1', 'INS']),
        );
        const reposicion = () => reponer(protocoloId, 'S1');
        const recepcion = () => finalizar(protocoloId);
        sendHtml.mockClear();

        const respuestas = await conFilaRetenida(
          RECEPCION_RETENIDA,
          v2Id,
          primero === 'reposicion'
            ? [reposicion, recepcion]
            : [recepcion, reposicion],
        );

        expect(respuestas.map((r) => r.status)).toEqual([201, 201]);
        const deLaReposicion = respuestas[primero === 'reposicion' ? 0 : 1];
        expect(datos(deLaReposicion)).toMatchObject({
          activated: primero === 'recepcion',
        });
        expect(await estadoRecepcion(v2Id)).toBe(COMPLETO);
        const activadas = await filas(v2Id);
        expect(activadas).toHaveLength(2);
        esperarActivadas(activadas);
        esperarAsignaciones(nombre, ['J1', 'S1']);
        expect(avisosPresidencia(nombre)).toHaveLength(
          primero === 'recepcion' ? 1 : 0,
        );
      },
      120_000,
    );

    it('dos recepciones completas a la vez con el grupo incompleto avisan una sola vez', async () => {
      const nombre = 'doble-recepcion';
      const { protocoloId, v2Id } = await conInactivos(['INS'], () =>
        enVersion2(nombre, ['J1', 'INS']),
      );
      sendHtml.mockClear();

      const respuestas = await conFilaRetenida(RECEPCION_RETENIDA, v2Id, [
        () => finalizar(protocoloId),
        () => finalizar(protocoloId),
      ]);

      // TSK-015-DT01 (RF-14.18): la segunda espera el bloqueo y ve la recepción cerrada (409).
      expect(respuestas.map((r) => r.status).sort()).toEqual([201, 409]);
      expect(await estados(v2Id)).toEqual([['J1', 5]]);
      expect(avisosPresidencia(nombre)).toHaveLength(1);
    }, 120_000);
  });

  describe('TSK-015-N28-6c-3 — rutas de asignación, createMeeting, lista y alerta', () => {
    const REPONER =
      'El protocolo está en una versión posterior a la primera; los evaluadores no se asignan por esta ruta. Use la reposición de evaluadores (POST /evaluations/protocols/:protocolId/replenishment).';
    const URL_LISTA = '/api/evaluations/protocols/pending-replenishment';
    const SIN_PERFIL = null;

    const tipoRevision = async (
      protocoloId: number,
    ): Promise<string | null> => {
      const [p] = await consulta<{ tipo_revision: string | null }>(
        `SELECT tipo_revision FROM public.protocolos WHERE id = $1`,
        [protocoloId],
      );
      return p.tipo_revision;
    };

    /** Recepción completa y términos aceptados: lo único que antes frenaba la asignación. */
    async function listoParaAsignar(
      protocoloId: number,
      versionId: number,
    ): Promise<void> {
      await ponerRecepcion(versionId, COMPLETO);
      await ds.query(
        `UPDATE public.protocolos
            SET sometimiento_tiempos_aceptado = true, tipo_revision = 'EXPEDITA'
          WHERE id = $1`,
        [protocoloId],
      );
    }

    const cuerpoAsignar = (protocoloId: number) => ({
      protocolId: protocoloId,
      reviewType: 'PLENO',
      evaluators: [persona('S1'), persona('J3')],
    });
    const asignarPorRuta = (
      ruta: 'assign' | 'assign-peer-evaluators',
      id: number,
    ) =>
      ruta === 'assign'
        ? api()
            .post('/api/evaluations/assign')
            .set(auth('PRE'))
            .send(cuerpoAsignar(id))
        : api()
            .post(`/api/evaluations/protocols/${id}/assign-peer-evaluators`)
            .set(auth('PRE'))
            .send(cuerpoAsignar(id));

    describe('rutas de asignación en versión mayor que 1', () => {
      it.each([
        ['assign', 'sin filas'],
        ['assign-peer-evaluators', 'sin filas'],
        ['assign', 'con filas en 5'],
        ['assign-peer-evaluators', 'con filas en 5'],
      ] as const)(
        'POST %s sobre una v2 %s: 409, sin escribir filas ni tipo_revision',
        async (ruta, caso) => {
          const nombre = `asig-${ruta}-${caso}`.replace(/ /g, '-');
          const { protocoloId, v2Id } = await enVersion2(nombre, ['J1', 'J2']);
          if (caso === 'sin filas') {
            await ds.query(
              `DELETE FROM evaluacion.asignaciones_evaluacion WHERE version_id = $1`,
              [v2Id],
            );
          }
          await listoParaAsignar(protocoloId, v2Id);
          const antes = await foto(protocoloId);
          sendHtml.mockClear();

          const res = await asignarPorRuta(ruta, protocoloId);

          expect([res.status, mensaje(res)]).toEqual([409, REPONER]);
          expect(await foto(protocoloId)).toEqual(antes);
          expect(await tipoRevision(protocoloId)).toBe('EXPEDITA');
          expect(sendHtml).not.toHaveBeenCalled();
        },
        60_000,
      );

      it.each(['assign', 'assign-peer-evaluators'] as const)(
        'POST %s sobre la versión 1 sigue asignando (6c-3 no cambia la v1)',
        async (ruta) => {
          const { protocoloId, v1Id } = await protocolo(`asig-v1-${ruta}`, []);
          await listoParaAsignar(protocoloId, v1Id);
          // Sin filas previas: la v1 de este caso nunca tuvo evaluadores.

          const res = await asignarPorRuta(ruta, protocoloId);

          expect(res.status).toBe(201);
          expect([...(await estados(v1Id))].sort()).toEqual([
            ['J3', 6],
            ['S1', 6],
          ]);
          expect(await tipoRevision(protocoloId)).toBe('PLENO');
        },
        60_000,
      );
    });

    describe('createMeeting: piso de 2 y composición', () => {
      const AGENDA = {
        sessionType: 'ORDINARIA',
        meetingDate: '2027-03-15T14:00:00.000Z',
      };
      const agendar = (versiones: number[]) =>
        api()
          .post('/api/evaluations/meetings')
          .set(auth('SEC'))
          .send({ ...AGENDA, protocolVersionIds: versiones });

      const VENCIDA = () => new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
      const VIGENTE = () => new Date(Date.now() + 5 * 24 * 60 * 60 * 1000);

      /**
       * v2 con exactamente esas filas, todas con `fecha_limite_revision` (vencida o vigente): así
       * el 409 de plazo no interviene y se prueba el piso. `null` en el perfil = fila sin perfil.
       */
      async function conFilas(
        nombre: string,
        lista: Array<[string, number, boolean]>,
        plazo: Date = VENCIDA(),
      ): Promise<{ protocoloId: number; v2Id: number }> {
        const { protocoloId, v2Id } = await enVersion2(nombre, ['J1', 'J2']);
        await ds.query(
          `DELETE FROM evaluacion.asignaciones_evaluacion WHERE version_id = $1`,
          [v2Id],
        );
        for (const [clave, estado, conPerfil] of lista) {
          await ds.query(
            `INSERT INTO evaluacion.asignaciones_evaluacion
               (version_id, evaluador_id, estado_id, perfil_id, es_asignado_anexo_10,
                fecha_limite_revision)
             VALUES ($1, $2, $3, $4, false, $5)`,
            [
              v2Id,
              evaluadores[clave].id,
              estado,
              conPerfil ? perfiles[clave].id : SIN_PERFIL,
              plazo,
            ],
          );
        }
        return { protocoloId, v2Id };
      }

      const lineaPiso = (nombre: string, k: number) =>
        `El protocolo ${codigoDe(nombre)} (versión 2) tiene ${k} evaluador(es) con asignación vigente; se requieren al menos 2 para agendarlo.`;
      const lineaComposicion = (nombre: string, falta: string) =>
        `El protocolo ${codigoDe(nombre)} (versión 2) no cumple la composición de evaluadores: ${falta}.`;
      const SC = 'falta Sociedad civil';
      const NO_SC = 'falta una persona que no sea de Sociedad civil';

      async function esperarRechazoAgenda(
        protocoloId: number,
        versiones: number[],
        texto: string,
      ): Promise<void> {
        const antes = await foto(protocoloId);
        const res = await agendar(versiones);
        expect([res.status, mensaje(res)]).toEqual([
          409,
          `GRUPO_EVALUADORES_INCOMPLETO: ${texto}`,
        ]);
        expect(await foto(protocoloId)).toEqual(antes);
        const [{ n }] = await consulta<{ n: number }>(
          `SELECT count(*)::int AS n FROM evaluacion.convocatoria_protocolos
            WHERE version_id = ANY($1::int[])`,
          [versiones],
        );
        expect(n).toBe(0);
      }

      it('1 fila en 6 de Sociedad civil: piso y falta quien no lo sea', async () => {
        const nombre = 'piso-1-sc';
        const { protocoloId, v2Id } = await conFilas(nombre, [['S1', 6, true]]);

        await esperarRechazoAgenda(
          protocoloId,
          [v2Id],
          `${lineaPiso(nombre, 1)} ${lineaComposicion(nombre, NO_SC)}`,
        );
      }, 60_000);

      it('1 fila en 6 que no es de Sociedad civil: piso y falta Sociedad civil', async () => {
        const nombre = 'piso-1-j';
        const { protocoloId, v2Id } = await conFilas(nombre, [['J1', 6, true]]);

        await esperarRechazoAgenda(
          protocoloId,
          [v2Id],
          `${lineaPiso(nombre, 1)} ${lineaComposicion(nombre, SC)}`,
        );
      }, 60_000);

      it('las filas en 5 no cuentan: 0 en 6/7 con 2 en 5 (plazo vencido) → piso con 0', async () => {
        const nombre = 'piso-solo-5';
        const { protocoloId, v2Id } = await conFilas(nombre, [
          ['J1', 5, true],
          ['S1', 5, true],
        ]);

        await esperarRechazoAgenda(
          protocoloId,
          [v2Id],
          `${lineaPiso(nombre, 0)} ${lineaComposicion(nombre, SC)}`,
        );
      }, 60_000);

      it('1 en 6 y 1 en 5: cuenta 1 (el 5 no suma)', async () => {
        const nombre = 'piso-6-y-5';
        const { protocoloId, v2Id } = await conFilas(nombre, [
          ['S1', 6, true],
          ['J1', 5, true],
        ]);

        await esperarRechazoAgenda(
          protocoloId,
          [v2Id],
          `${lineaPiso(nombre, 1)} ${lineaComposicion(nombre, NO_SC)}`,
        );
      }, 60_000);

      it('2 filas en 6 y 7 sin Sociedad civil: solo composición', async () => {
        const nombre = 'comp-sin-sc';
        const { protocoloId, v2Id } = await conFilas(nombre, [
          ['J1', 6, true],
          ['J2', 7, true],
        ]);

        await esperarRechazoAgenda(
          protocoloId,
          [v2Id],
          lineaComposicion(nombre, SC),
        );
      }, 60_000);

      it('una fila sin perfil cuenta como persona y no como Sociedad civil', async () => {
        const nombre = 'comp-sin-perfil';
        const { protocoloId, v2Id } = await conFilas(nombre, [
          ['J1', 6, true],
          ['J2', 6, false],
        ]);

        await esperarRechazoAgenda(
          protocoloId,
          [v2Id],
          lineaComposicion(nombre, SC),
        );
      }, 60_000);

      it('el plazo va primero: con el plazo vigente responde el 409 de plazo, no el del piso', async () => {
        const { protocoloId, v2Id } = await conFilas(
          'plazo-primero',
          [['J1', 6, true]],
          VIGENTE(),
        );
        const antes = await foto(protocoloId);

        const res = await agendar([v2Id]);

        expect(res.status).toBe(409);
        expect(mensaje(res)).toMatch(/^PLAZO_EVALUACION_NO_VENCIDO: /);
        expect(mensaje(res)).not.toContain('GRUPO_EVALUADORES_INCOMPLETO');
        expect(await foto(protocoloId)).toEqual(antes);
      }, 60_000);

      it('una línea por versión; la versión 1 con 1 sola fila no entra en el 409 (el piso no la alcanza)', async () => {
        const v2 = 'lineas-v2';
        const otra = 'lineas-v2b';
        const { protocoloId, v2Id } = await conFilas(v2, [['J1', 6, true]]);
        const segunda = await conFilas(otra, [
          ['S2', 6, true],
          ['S3', 7, true],
        ]);
        // Versión 1 con 1 fila en 7 y el plazo vencido: no cumpliría el piso si se le aplicara.
        const v1 = await protocolo('lineas-v1', ['J3']);
        await ds.query(
          `UPDATE evaluacion.asignaciones_evaluacion
              SET fecha_limite_revision = $2 WHERE version_id = $1`,
          [v1.v1Id, VENCIDA()],
        );

        const res = await agendar([v1.v1Id, v2Id, segunda.v2Id]);

        expect([res.status, mensaje(res).split('\n')]).toEqual([
          409,
          [
            `GRUPO_EVALUADORES_INCOMPLETO: ${lineaPiso(v2, 1)} ${lineaComposicion(v2, SC)}`,
            lineaComposicion(otra, NO_SC),
          ],
        ]);
        expect((await estados(v1.v1Id)).length).toBe(1);
        expect(await foto(protocoloId)).toBeDefined();
      }, 90_000);
    });

    describe('GET pending-replenishment y alerta de no agendados', () => {
      type FilaLista = {
        protocolId: number;
        protocolCode: string | null;
        versionId: number;
        versionNumber: number;
        stage: string | null;
        missingComposition: string | null;
        activeCount: number;
        goal: number;
        required: number;
      };
      const pedirLista = (quien: string) =>
        api().get(URL_LISTA).set(auth(quien));
      const listaDe = async (quien = 'PRE'): Promise<FilaLista[]> => {
        const res = await pedirLista(quien);
        expect(res.status).toBe(200);
        return datos<FilaLista[]>(res);
      };
      const fila = async (protocoloId: number) =>
        (await listaDe()).find((f) => f.protocolId === protocoloId);

      it.each([
        ['PRE', 200],
        ['SEC', 200],
        ['INV', 403],
        ['J1', 403],
      ])('con %s responde %i', async (quien, status) => {
        expect((await pedirLista(quien)).status).toBe(status);
      });

      it('sin token responde 401', async () => {
        expect((await api().get(URL_LISTA)).status).toBe(401);
      });

      it('la ruta no la captura protocols/:protocolId/...: devuelve un arreglo', async () => {
        const res = await pedirLista('PRE');

        expect(res.status).toBe(200);
        expect(Array.isArray(datos<unknown>(res))).toBe(true);
      });

      it('una v2 con filas en 5 y la recepción fuera de 10 aparece con stage nulo', async () => {
        const { protocoloId, v2Id } = await enVersion2('lista-filas', [
          'J1',
          'J2',
        ]);

        expect(await fila(protocoloId)).toEqual({
          protocolId: protocoloId,
          protocolCode: codigoDe('lista-filas'),
          versionId: v2Id,
          versionNumber: 2,
          stage: null,
          missingComposition: 'SOCIEDAD_CIVIL',
          activeCount: 2,
          goal: 2,
          required: 2,
        });
      }, 60_000);

      it('con la recepción en 10 trae la etapa y coincide con el GET de estado', async () => {
        const { protocoloId, v2Id } = await enVersion2('lista-etapa', [
          'J1',
          'J2',
        ]);
        await ponerRecepcion(v2Id, COMPLETO);

        const enLista = await fila(protocoloId);
        const detalle = await estado(protocoloId);

        expect(enLista?.stage).toBe(ETAPA);
        expect(enLista).toMatchObject({
          stage: detalle.stage,
          missingComposition: detalle.missingComposition,
          goal: detalle.goal,
          required: detalle.required,
        });
      }, 60_000);

      it('una v2 sin filas (todos omitidos) aparece con activeCount 0', async () => {
        const { protocoloId } = await conInactivos(['INA', 'INS'], () =>
          enVersion2('lista-sin-filas', ['INA', 'INS']),
        );

        expect(await fila(protocoloId)).toMatchObject({
          versionNumber: 2,
          activeCount: 0,
          goal: 2,
          required: 2,
          missingComposition: 'SOCIEDAD_CIVIL',
        });
      }, 60_000);

      it('deja de aparecer al activarse (fila en 6), al agendarse y no aparece la v1', async () => {
        const activada = await enVersion2('lista-activada', ['J1', 'S1']);
        expect(await fila(activada.protocoloId)).toBeDefined();
        await ds.query(
          `UPDATE evaluacion.asignaciones_evaluacion SET estado_id = 6 WHERE version_id = $1`,
          [activada.v2Id],
        );
        expect(await fila(activada.protocoloId)).toBeUndefined();

        const agendada = await enVersion2('lista-agendada', ['J1', 'S1']);
        expect(await fila(agendada.protocoloId)).toBeDefined();
        const [conv] = await consulta<{ id: string }>(
          `INSERT INTO evaluacion.convocatorias (numero_convocatoria, fecha_reunion, estado)
           VALUES ($1, now() + interval '10 days', 'PROGRAMADA') RETURNING id`,
          [`${CONVOCATORIA}-L1`],
        );
        await ds.query(
          `INSERT INTO evaluacion.convocatoria_protocolos
             (convocatoria_id, protocolo_id, version_id, fecha_plazo_normativo, orden)
           VALUES ($1, $2, $3, CURRENT_DATE + 30, 1)`,
          [conv.id, agendada.protocoloId, agendada.v2Id],
        );
        expect(await fila(agendada.protocoloId)).toBeUndefined();

        const v1 = await protocolo('lista-v1', ['J1', 'S1']);
        expect(await fila(v1.protocoloId)).toBeUndefined();
      }, 90_000);

      it('la alerta de no agendados incluye la v2 en espera con la recepción en 10 (con y sin filas) y excluye el resto', async () => {
        const sinFilas = await conInactivos(['INA', 'INS'], () =>
          enVersion2('alerta-sin-filas', ['INA', 'INS']),
        );
        await ponerRecepcion(sinFilas.v2Id, COMPLETO);
        const conFilas2 = await enVersion2('alerta-con-filas', ['J1', 'J2']);
        await ponerRecepcion(conFilas2.v2Id, COMPLETO);
        const recepcionNo10 = await enVersion2('alerta-recepcion-9', [
          'J1',
          'J2',
        ]);
        const activada = await enVersion2('alerta-activada', ['J1', 'S1']);
        await ponerRecepcion(activada.v2Id, COMPLETO);
        await ds.query(
          `UPDATE evaluacion.asignaciones_evaluacion
              SET estado_id = 6, fecha_limite_revision = now() + interval '5 days'
            WHERE version_id = $1`,
          [activada.v2Id],
        );
        correo.sendUnscheduledProtocolsAlert.mockClear();

        await app
          .get(UnscheduledProtocolsAlertService, { strict: false })
          .checkAndNotify(new Date());

        const avisadas = correo.sendUnscheduledProtocolsAlert.mock.calls
          .filter(([destino]) => destino === presidenta.email)
          .flatMap(
            ([, , lista]) => lista as Array<{ code: string; reason: string }>,
          );
        const porCodigo = (nombre: string) =>
          avisadas.find((a) => a.code === codigoDe(nombre));
        expect(porCodigo('alerta-sin-filas')?.reason).toBe(
          'falta completar evaluadores (0 de 2) · falta Sociedad civil',
        );
        expect(porCodigo('alerta-con-filas')?.reason).toBe(
          'falta completar evaluadores (2 de 2) · falta Sociedad civil',
        );
        expect(porCodigo('alerta-recepcion-9')).toBeUndefined();
        expect(porCodigo('alerta-activada')).toBeUndefined();
        expect(recepcionNo10.protocoloId).toBeGreaterThan(0);
      }, 120_000);
    });
  });
});
