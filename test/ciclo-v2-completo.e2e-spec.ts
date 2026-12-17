/**
 * TSK-015-N28-8 (spec-003 RF-14 y RF-17): ciclo completo de la v2.0 con llamadas HTTP reales.
 *
 * Parte A (camino feliz): carta «aprobado con condición» con solicitudes M2 → v2.0 (checklist
 * copiado, filas espejo, heredados en 5) → subida del investigador → validación de la Secretaría
 * (POST reception/document/:id/validate) → recepción completa (10) → heredados en 6 con plazo →
 * active-assignments de la v2 → createMeeting → dictámenes → EVALUADO (N28-6h) → carta de la v2.
 * Variante con reposición: un heredado omitido, grupo incompleto, reposición, activación.
 *
 * Parte B (N28-8 adversarial): orden incorrecto, repetición, concurrencia, permisos, datos límite y
 * rutas viejas. Un bug se documenta con `it.failing` (comportamiento correcto esperado) y su id DT en
 * `specs/003-flujo-mvp/deuda-tecnica.md`; lo que está por decidir, con `it.todo` y una prueba que
 * fija el comportamiento actual. No se corrige código en esta tarea.
 *
 * El paso del tiempo se simula con SQL, como en evaluations-replenishment: el plazo de evaluación
 * vencido (`fecha_limite_revision`) y la reunión realizada (`fecha_reunion`).
 *
 * Datos ZZ_TEST_N28_8_ en ceish_test_db. Residuos = 0. Correo, auditoría, almacenamiento y PDF de
 * la agenda simulados.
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

import { randomBytes, randomUUID } from 'crypto';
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
import { computeReviewDeadline } from '../src/modules/evaluations/domain/services/review-deadline';
import { RequirementsService } from '../src/modules/protocols/application/services/requirements.service';
import { StudyTypeCode } from '../src/modules/protocols/domain/enums/study-type.enum';
import { IInheritedEvaluatorsActivationPort } from '../src/modules/reception/domain/ports/inherited-evaluators-activation.port';
import {
  EvaluatorProfile,
  toEvaluatorProfile,
} from '../src/shared/enums/evaluator-enums';
import {
  SP_PLAZO_REVISION_OFICIO,
  SystemParamsService,
} from '../src/modules/sistema/application/services/system-params.service';

const PREFIX = 'ZZ_TEST_N28_8_';
const EMAIL_DOMAIN = '@e2e-n28-8.test';
const CONVOCATORIA = 'ZZN288';
const TIPO_IO = 5;
const EN_CONTROL = 21;
const EVALUADO = 14;
const APROBADO = 17;
const PDF = Buffer.from('%PDF-1.4\n% contenido de prueba\n%%EOF\n', 'latin1');
const NO_ACTIVA =
  'La asignación todavía no está activa: la versión del protocolo no ha ingresado a evaluación.';
const ANEXOS_CARTA = ['ANEXO_13', 'ANEXO_14', 'ANEXO_15', 'ANEXO_16'];
/** Métodos de IEmailServicePort; todos simulados. */
const METODOS_CORREO = [
  'sendPasswordReset',
  'sendWelcomeEmail',
  'sendEmailConfirmation',
  'sendAccountInvitation',
  'sendReceptionIncomplete',
  'sendReceptionComplete',
  'sendResolutionEmail',
  'notifyPresidentNewProtocol',
  'sendEvaluationAssignment',
  'sendEvaluationSubmitted',
  'sendCallNotification',
  'sendUnscheduledProtocolsAlert',
  'sendRiskLevelDesignated',
  'sendRiskDiscrepancyAlert',
  'sendHtml',
] as const;
type MetodoCorreo = (typeof METODOS_CORREO)[number];

interface Usuario {
  id: number;
  email: string;
  nombre: string;
}

interface Asignacion {
  id: number;
  evaluador_id: number;
  estado_id: number;
  fecha_limite_revision: Date | null;
}

interface Requisito {
  id: number;
  codigo_requisito: string;
  nombre_requisito: string;
  estado: string;
  solicitud_tipo: string | null;
  numero_paginas: number;
  observaciones: string | null;
}

type Solicitud =
  | { tipo: 'CORREGIR'; requisitoId: number }
  | { tipo: 'AGREGAR'; tipoDocumentoId: number };

type Etapa = 'v2' | 'subido' | 'enviado' | 'validado' | 'activa';
const ORDEN_ETAPAS: Etapa[] = ['v2', 'subido', 'enviado', 'validado', 'activa'];

interface Ciclo {
  protocoloId: number;
  v1Id: number;
  v2Id: number;
  convocatoriaId: string;
  cpId: string;
  claveCarta: string;
  /** Filas de la v2 con solicitud de la carta. */
  solicitados: number[];
  /** Documentos subidos por el investigador a esas filas. */
  documentos: number[];
}

describe('TSK-015-N28-8 — ciclo completo de la v2.0 (ceish_test_db)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let hash: string;
  let password: string;
  let secretaria: Usuario;
  let presidenta: Usuario;
  let investigador: Usuario;
  let investigador2: Usuario;
  const evaluadores: Record<string, Usuario> = {};
  /** Perfil de cada evaluador, con su valor de enumeración para la reposición. */
  const perfilDe: Record<string, { id: number; valor: EvaluatorProfile }> = {};
  let perfil1: { id: number; valor: EvaluatorProfile };
  let perfil2: { id: number; valor: EvaluatorProfile };
  let perfilSc: { id: number; valor: EvaluatorProfile };
  let requeridos: Array<{ code: string; name: string }>;
  const tokens: Record<string, string> = {};
  const objetos = new Map<string, Buffer>();
  let contador = 0;

  const correo = Object.fromEntries(
    METODOS_CORREO.map((m) => [m, jest.fn()]),
  ) as Record<MetodoCorreo, jest.Mock>;
  const sendHtml = correo.sendHtml;
  const limpiarCorreos = (): void => {
    for (const mock of Object.values(correo)) mock.mockClear();
  };
  const correosA = (email: string): unknown[][] =>
    (sendHtml.mock.calls as unknown[][]).filter(([d]) => d === email);

  const api = () => request(app.getHttpServer() as Server);
  const auth = (quien: string) => ({
    Authorization: `Bearer ${tokens[quien]}`,
  });
  const datos = <T>(res: request.Response): T =>
    ((res.body as { data?: T }).data ?? res.body) as T;
  const mensaje = (res: request.Response): string =>
    JSON.stringify((res.body as { message?: unknown }).message ?? '').replace(
      /^"|"$/g,
      '',
    );

  /** Falla con el cuerpo de la respuesta si el estado HTTP no es el esperado. */
  function esperarEstado(res: request.Response, estado: number): void {
    if (res.status !== estado) {
      throw new Error(
        `Se esperaba ${estado} y llegó ${res.status}: ${JSON.stringify(res.body)}`,
      );
    }
  }

  async function consulta<T>(sql: string, params?: unknown[]): Promise<T[]> {
    return ds.query<T[]>(sql, params);
  }

  const PROTOCOLOS = `SELECT id FROM public.protocolos WHERE starts_with(titulo, '${PREFIX}')`;
  const VERSIONES = `SELECT id FROM public.versiones_protocolo WHERE protocolo_id IN (${PROTOCOLOS})`;
  const ASIGNACIONES = `SELECT id FROM evaluacion.asignaciones_evaluacion WHERE version_id IN (${VERSIONES})`;
  const EVALUACIONES = `SELECT id FROM evaluacion.evaluaciones WHERE asignacion_id IN (${ASIGNACIONES})`;
  const USUARIOS = `SELECT id FROM catalogos.usuarios WHERE email_institucional LIKE '%${EMAIL_DOMAIN}'`;
  const CONVOCATORIAS = `SELECT id FROM evaluacion.convocatorias
     WHERE starts_with(numero_convocatoria, '${CONVOCATORIA}')
        OR id IN (SELECT convocatoria_id FROM evaluacion.convocatoria_protocolos
                   WHERE protocolo_id IN (${PROTOCOLOS}) OR version_id IN (${VERSIONES}))`;

  async function cleanup(): Promise<void> {
    for (const sql of [
      // TSK-016-SG03: agenda de seguimiento (FK a protocolos) de la carta aprobada.
      `DELETE FROM seguimiento.agenda_entregables WHERE protocolo_id IN (${PROTOCOLOS})`,
      `DELETE FROM resolucion.cartas_firmadas WHERE protocolo_id IN (${PROTOCOLOS})`,
      `DELETE FROM resolucion.resoluciones WHERE protocolo_id IN (${PROTOCOLOS})`,
      `DELETE FROM recepcion.validaciones_documento WHERE documento_id IN
         (SELECT id FROM recepcion.documentos WHERE protocolo_id IN (${PROTOCOLOS}))`,
      `DELETE FROM recepcion.documentos WHERE protocolo_id IN (${PROTOCOLOS})`,
      `DELETE FROM recepcion.recepciones WHERE version_id IN (${VERSIONES})`,
      `DELETE FROM evaluacion.actas WHERE sesion_id IN
         (SELECT id FROM evaluacion.sesiones
           WHERE convocatoria_id::text IN (SELECT id::text FROM (${CONVOCATORIAS}) c))`,
      // sesiones.convocatoria_id es texto en la base.
      `DELETE FROM evaluacion.sesiones
        WHERE convocatoria_id::text IN (SELECT id::text FROM (${CONVOCATORIAS}) c)`,
      // La cascada borra las filas de convocatoria_protocolos.
      `DELETE FROM evaluacion.convocatorias WHERE id IN (${CONVOCATORIAS})`,
      `DELETE FROM sistema.notificaciones WHERE usuario_id IN (${USUARIOS})`,
      `DELETE FROM evaluacion.propuestas_riesgo WHERE asignacion_id IN (${ASIGNACIONES})`,
      `DELETE FROM evaluacion.evaluacion_criterio WHERE evaluacion_id IN (${EVALUACIONES})`,
      `DELETE FROM evaluacion.evaluacion_respuestas_detalles WHERE evaluacion_id IN (${EVALUACIONES})`,
      `DELETE FROM evaluacion.evaluaciones WHERE asignacion_id IN (${ASIGNACIONES})`,
      `DELETE FROM evaluacion.herencia_evaluadores WHERE version_id IN (${VERSIONES})`,
      `DELETE FROM evaluacion.asignaciones_evaluacion WHERE version_id IN (${VERSIONES})`,
      `UPDATE public.protocolos SET version_actual_id = NULL WHERE starts_with(titulo, '${PREFIX}')`,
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

  /** Filas de esta ejecución que siguen en la base; 0 si la limpieza fue completa. */
  async function contarResiduos(
    protocolos: number[],
    versiones: number[],
  ): Promise<number> {
    const [r] = await consulta<{ residuos: number }>(
      `SELECT (SELECT count(*) FROM public.protocolos WHERE starts_with(titulo, '${PREFIX}'))::int
            + (SELECT count(*) FROM public.protocolos WHERE id = ANY($1::int[]))::int
            + (SELECT count(*) FROM public.versiones_protocolo WHERE id = ANY($2::int[]))::int
            + (SELECT count(*) FROM catalogos.usuarios WHERE email_institucional LIKE '%${EMAIL_DOMAIN}')::int
            + (SELECT count(*) FROM evaluacion.convocatorias WHERE starts_with(numero_convocatoria, '${CONVOCATORIA}'))::int
            + (SELECT count(*) FROM evaluacion.convocatoria_protocolos
                WHERE protocolo_id = ANY($1::int[]) OR version_id = ANY($2::int[]))::int
            + (SELECT count(*) FROM evaluacion.asignaciones_evaluacion WHERE version_id = ANY($2::int[]))::int
            + (SELECT count(*) FROM evaluacion.herencia_evaluadores WHERE version_id = ANY($2::int[]))::int
            + (SELECT count(*) FROM recepcion.documentos WHERE protocolo_id = ANY($1::int[]))::int
            + (SELECT count(*) FROM recepcion.recepciones WHERE version_id = ANY($2::int[]))::int
            + (SELECT count(*) FROM public.protocolo_requisitos WHERE protocolo_id = ANY($1::int[]))::int
            + (SELECT count(*) FROM resolucion.cartas_firmadas WHERE protocolo_id = ANY($1::int[]))::int
            + (SELECT count(*) FROM resolucion.resoluciones WHERE protocolo_id = ANY($1::int[]))::int
              AS residuos`,
      [protocolos, versiones],
    );
    return r.residuos;
  }

  async function usuario(clave: string, rol: string): Promise<Usuario> {
    const email = `${clave.toLowerCase()}${EMAIL_DOMAIN}`;
    const nombre = `${PREFIX}${clave}`;
    const [row] = await consulta<{ id: number }>(
      `INSERT INTO catalogos.usuarios
         (cedula, nombres_completos, email_institucional, password_hash, activo, email_verificado)
       VALUES ($1, $2, $3, $4, true, true) RETURNING id`,
      [`ZZN8${clave}`.slice(0, 20), nombre, email, hash],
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
    perfil: { id: number; valor: EvaluatorProfile },
  ): Promise<void> {
    evaluadores[clave] = await usuario(clave, 'EVALUADOR');
    perfilDe[clave] = perfil;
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

  const activarUsuario = (clave: string, activo: boolean) =>
    ds.query(`UPDATE catalogos.usuarios SET activo = $2 WHERE id = $1`, [
      evaluadores[clave].id,
      activo,
    ]);

  /** Protocolo IO con código CEISH, v1 en 21 y su recepción completa (10). */
  async function protocolo(
    nombre: string,
    duenio: Usuario = investigador,
  ): Promise<{ protocoloId: number; v1Id: number }> {
    contador++;
    const [p] = await consulta<{ id: number }>(
      `INSERT INTO public.protocolos
         (titulo, investigador_principal_id, tipo_estudio_id, estado_id, version, codigo_ceish,
          nivel_riesgo_confirmado)
       VALUES ($1, $2, $3, $4, 1, $5, true) RETURNING id`,
      [
        `${PREFIX}${nombre}`,
        duenio.id,
        TIPO_IO,
        EN_CONTROL,
        `${CONVOCATORIA}-${contador}`,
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
      `INSERT INTO recepcion.recepciones (version_id, estado_id, creado_por, fecha_recepcion)
       VALUES ($1, 10, $2, now() - interval '60 days')`,
      [v.id, secretaria.id],
    );
    return { protocoloId: p.id, v1Id: v.id };
  }

  /** Requisitos obligatorios de IO aprobados en la v1; con documentos validados si se pide. */
  async function checklistV1(
    protocoloId: number,
    v1Id: number,
    conDocumentos: boolean,
  ): Promise<void> {
    for (const req of requeridos) {
      const [fila] = await consulta<{ id: number }>(
        `INSERT INTO public.protocolo_requisitos
           (protocolo_id, version_id, codigo_requisito, nombre_requisito, estado, numero_paginas)
         VALUES ($1, $2, $3, $4, 'APROBADO', 1) RETURNING id`,
        [protocoloId, v1Id, req.code, req.name],
      );
      if (conDocumentos) {
        await ds.query(
          `INSERT INTO recepcion.documentos
             (protocolo_id, version_id, requisito_id, nombre_archivo, ruta, numero_hojas,
              validado_secretaria, subido_por)
           VALUES ($1, $2, $3, $4, $5, 1, true, $6)`,
          [
            protocoloId,
            v1Id,
            fila.id,
            `${req.code}.pdf`,
            `protocols/${protocoloId}/v1/${req.code}.pdf`,
            investigador.id,
          ],
        );
      }
    }
  }

  /** Asignación completada de la v1 con su dictamen (1 aprobado, 2 con condición, 3 no aprobado). */
  async function asignacionV1(
    versionId: number,
    clave: string,
    dictamen: number,
  ): Promise<void> {
    const [a] = await consulta<{ id: number }>(
      `INSERT INTO evaluacion.asignaciones_evaluacion
         (version_id, evaluador_id, estado_id, perfil_id, es_asignado_anexo_10,
          fecha_limite_revision, fecha_entrega_real)
       VALUES ($1, $2, 7, $3, false, now() - interval '30 days', now() - interval '20 days')
       RETURNING id`,
      [versionId, evaluadores[clave].id, perfilDe[clave].id],
    );
    await ds.query(
      `INSERT INTO evaluacion.evaluaciones (asignacion_id, resultado_id) VALUES ($1, $2)`,
      [a.id, dictamen],
    );
  }

  /** Tipo de documento del catálogo que no es anexo de carta ni requisito obligatorio de IO. */
  async function tipoDocumentoLibre(): Promise<number> {
    const [fila] = await consulta<{ id: number }>(
      `SELECT id FROM catalogos.tipos_documento
        WHERE eliminado_en IS NULL AND codigo_anexo IS NOT NULL
          AND codigo_anexo <> ALL($1::text[])
          AND codigo_anexo <> ALL($2::text[])
        ORDER BY id LIMIT 1`,
      [ANEXOS_CARTA, requeridos.map((r) => r.code)],
    );
    if (!fila) throw new Error('ABORT: catálogo sin tipo de documento libre.');
    return fila.id;
  }

  /** Convocatoria con reunión ya realizada y el protocolo en su orden del día. */
  async function convocatoriaRealizada(
    protocoloId: number,
    versionId: number,
    numero: string,
  ): Promise<{ convocatoriaId: string; cpId: string }> {
    const [conv] = await consulta<{ id: string }>(
      `INSERT INTO evaluacion.convocatorias (numero_convocatoria, fecha_reunion)
       VALUES ($1, now() - interval '10 days') RETURNING id`,
      [`${CONVOCATORIA}-${numero}`],
    );
    const [cp] = await consulta<{ id: string }>(
      `INSERT INTO evaluacion.convocatoria_protocolos
         (convocatoria_id, protocolo_id, version_id, fecha_plazo_normativo, orden)
       VALUES ($1, $2, $3, CURRENT_DATE + 30, 1) RETURNING id`,
      [conv.id, protocoloId, versionId],
    );
    return { convocatoriaId: conv.id, cpId: cp.id };
  }

  const urlCartas = (convocatoriaId: string, cpId: string) =>
    `/api/resolutions/convocatorias/${convocatoriaId}/protocolos/${cpId}/cartas`;

  /** upload-url y PDF en el almacenamiento simulado; devuelve la clave (o la respuesta si falla). */
  async function prepararCarta(
    convocatoriaId: string,
    cpId: string,
  ): Promise<{ subida: request.Response; clave: string }> {
    const subida = await api()
      .post(`${urlCartas(convocatoriaId, cpId)}/upload-url`)
      .set(auth('SEC'))
      .send({});
    const clave =
      subida.status === 201
        ? datos<{ claveArchivo: string }>(subida).claveArchivo
        : '';
    if (clave) objetos.set(clave, PDF);
    return { subida, clave };
  }

  const registrarCarta = (
    convocatoriaId: string,
    cpId: string,
    cuerpo: Record<string, unknown>,
    quien = 'SEC',
  ) =>
    api().post(urlCartas(convocatoriaId, cpId)).set(auth(quien)).send(cuerpo);

  async function version(
    protocoloId: number,
    numero: number,
  ): Promise<number | undefined> {
    const [v] = await consulta<{ id: number }>(
      `SELECT id FROM public.versiones_protocolo WHERE protocolo_id = $1 AND numero_version = $2`,
      [protocoloId, numero],
    );
    return v?.id;
  }

  async function totalVersiones(protocoloId: number): Promise<number> {
    const [r] = await consulta<{ c: number }>(
      `SELECT count(*)::int AS c FROM public.versiones_protocolo WHERE protocolo_id = $1`,
      [protocoloId],
    );
    return r.c;
  }

  const asignaciones = (versionId: number): Promise<Asignacion[]> =>
    consulta<Asignacion>(
      `SELECT id, evaluador_id, estado_id, fecha_limite_revision
         FROM evaluacion.asignaciones_evaluacion
        WHERE version_id = $1 ORDER BY evaluador_id, id`,
      [versionId],
    );

  const estadosPorClave = async (
    versionId: number,
  ): Promise<Array<[string, number]>> => {
    const porId = new Map(
      Object.entries(evaluadores).map(([k, u]) => [u.id, k]),
    );
    return (await asignaciones(versionId))
      .map((a): [string, number] => [
        porId.get(a.evaluador_id) ?? String(a.evaluador_id),
        a.estado_id,
      ])
      .sort(([a], [b]) => a.localeCompare(b));
  };

  const asignacionDe = async (
    versionId: number,
    clave: string,
  ): Promise<Asignacion> => {
    const fila = (await asignaciones(versionId)).find(
      (a) => a.evaluador_id === evaluadores[clave].id,
    );
    if (!fila) throw new Error(`Sin asignación para ${clave}`);
    return fila;
  };

  const requisitos = (versionId: number): Promise<Requisito[]> =>
    consulta<Requisito>(
      `SELECT id, codigo_requisito, nombre_requisito, estado::text AS estado, solicitud_tipo,
              numero_paginas, observaciones
         FROM public.protocolo_requisitos
        WHERE version_id = $1 AND eliminado_en IS NULL ORDER BY id`,
      [versionId],
    );

  async function estadoRecepcion(versionId: number): Promise<number> {
    const [r] = await consulta<{ estado_id: number }>(
      `SELECT estado_id FROM recepcion.recepciones WHERE version_id = $1`,
      [versionId],
    );
    return r.estado_id;
  }

  async function protocoloFila(
    protocoloId: number,
  ): Promise<{ estado_id: number; version_actual_id: number | null }> {
    const [p] = await consulta<{
      estado_id: number;
      version_actual_id: number | null;
    }>(
      `SELECT estado_id, version_actual_id FROM public.protocolos WHERE id = $1`,
      [protocoloId],
    );
    return p;
  }

  async function contarEvaluaciones(asignacionId: number): Promise<number> {
    const [r] = await consulta<{ c: number }>(
      `SELECT count(*)::int AS c FROM evaluacion.evaluaciones WHERE asignacion_id = $1`,
      [asignacionId],
    );
    return r.c;
  }

  const subir = (
    quien: string,
    protocoloId: number,
    cuerpo: Record<string, unknown>,
  ) =>
    api()
      .post(`/api/protocols/${protocoloId}/upload-document`)
      .set(auth(quien))
      .send({
        fileName: 'documento.pdf',
        // TSK-015-DT03: clave de requisito válida (sin versión: vale con cualquier versión activa).
        path: `protocols/${protocoloId}/requirements/${randomUUID()}/documento.pdf`,
        pageCount: 2,
        ...cuerpo,
      });

  const enviar = (protocoloId: number, quien = 'INV') =>
    api()
      .post(`/api/protocols/${protocoloId}/submit`)
      .set(auth(quien))
      .send({});

  const validar = (documentoId: number, quien = 'SEC', statusId = 1) =>
    api()
      .post(`/api/reception/document/${documentoId}/validate`)
      .set(auth(quien))
      .send({ statusId, pageCount: 2 });

  const finalizar = (protocoloId: number, quien = 'SEC') =>
    api()
      .post(`/api/reception/protocol/${protocoloId}/finalize`)
      .set(auth(quien))
      .send({});

  const reponer = (
    protocoloId: number,
    clave: string,
    quien = 'PRE',
    perfil: EvaluatorProfile = perfilDe[clave].valor,
  ) =>
    api()
      .post(`/api/evaluations/protocols/${protocoloId}/replenishment`)
      .set(auth(quien))
      .send({ evaluatorId: evaluadores[clave].id, profile: perfil });

  /** Fecha de reunión futura distinta en cada llamada (createMeeting exige reunión futura). */
  let diasReunion = 30;
  const agendar = (versiones: number[], quien = 'SEC') =>
    api()
      .post('/api/evaluations/meetings')
      .set(auth(quien))
      .send({
        sessionType: 'ORDINARIA',
        meetingDate: new Date(
          Date.now() + diasReunion++ * 24 * 60 * 60 * 1000,
        ).toISOString(),
        protocolVersionIds: versiones,
      });

  /** TSK-015-DT09: por defecto, clave docEvaluacion del protocolo de la asignación. */
  const dictaminar = async (
    quien: string,
    asignacionId: number,
    resultado = 1,
    reportPath?: string,
  ): Promise<request.Response> => {
    const [fila] = await consulta<{ protocolo_id: number }>(
      `SELECT v.protocolo_id FROM evaluacion.asignaciones_evaluacion a
         JOIN public.versiones_protocolo v ON v.id = a.version_id
        WHERE a.id = $1`,
      [asignacionId],
    );
    return api()
      .post('/api/evaluations/submit')
      .set(auth(quien))
      .send({
        assignmentId: asignacionId,
        result: resultado,
        observations: `${PREFIX}dictamen`,
        reportPath:
          reportPath ??
          `protocols/${fila?.protocolo_id ?? 0}/docEvaluacion/${randomUUID()}.pdf`,
        annex10: { resultado: 'APROBADO' },
      });
  };

  /** Simula el paso del tiempo: el plazo de evaluación de las filas activas ya venció. */
  const vencerPlazo = (versionId: number) =>
    ds.query(
      `UPDATE evaluacion.asignaciones_evaluacion
          SET fecha_limite_revision = now() - interval '2 days'
        WHERE version_id = $1 AND estado_id IN (6, 7)`,
      [versionId],
    );

  async function convocatoriasDe(versionId: number): Promise<number> {
    const [r] = await consulta<{ c: number }>(
      `SELECT count(*)::int AS c FROM evaluacion.convocatoria_protocolos WHERE version_id = $1`,
      [versionId],
    );
    return r.c;
  }

  /**
   * Lleva un protocolo nuevo hasta la etapa pedida por la ruta real: carta con una solicitud AGREGAR
   * (y CORREGIR si se pide) → v2.0 → subida → envío → validación → recepción completa.
   * `inactivos` se desactivan antes de la carta (se omiten en la copia) y se reactivan después.
   */
  async function cicloHasta(
    nombre: string,
    etapa: Etapa,
    opciones: {
      grupo?: string[];
      inactivos?: string[];
      conDocumentosV1?: boolean;
      corregir?: boolean;
      duenio?: Usuario;
    } = {},
  ): Promise<Ciclo> {
    const grupo = opciones.grupo ?? ['EVA', 'EVB', 'EVS'];
    const duenio = opciones.duenio ?? investigador;
    const quienSube = duenio === investigador ? 'INV' : 'INV2';
    const { protocoloId, v1Id } = await protocolo(nombre, duenio);
    await checklistV1(protocoloId, v1Id, opciones.conDocumentosV1 ?? false);
    // El primero con condición y el resto aprobados: resultado APROBADO_CON_CONDICION.
    for (const [i, clave] of grupo.entries()) {
      await asignacionV1(v1Id, clave, i === 0 ? 2 : 1);
    }
    const solicitudes: Solicitud[] = [
      { tipo: 'AGREGAR', tipoDocumentoId: await tipoDocumentoLibre() },
    ];
    if (opciones.corregir) {
      const [primera] = await requisitos(v1Id);
      solicitudes.push({ tipo: 'CORREGIR', requisitoId: primera.id });
    }
    const { convocatoriaId, cpId } = await convocatoriaRealizada(
      protocoloId,
      v1Id,
      `${contador}`,
    );
    for (const clave of opciones.inactivos ?? []) {
      await activarUsuario(clave, false);
    }
    let claveCarta: string;
    try {
      const { subida, clave } = await prepararCarta(convocatoriaId, cpId);
      esperarEstado(subida, 201);
      claveCarta = clave;
      const carta = await registrarCarta(convocatoriaId, cpId, {
        claveArchivo: clave,
        solicitudes,
      });
      esperarEstado(carta, 201);
    } finally {
      for (const clave of opciones.inactivos ?? []) {
        await activarUsuario(clave, true);
      }
    }
    const v2Id = (await version(protocoloId, 2)) as number;
    const solicitados = (await requisitos(v2Id))
      .filter((r) => r.solicitud_tipo !== null)
      .map((r) => r.id);
    const ciclo: Ciclo = {
      protocoloId,
      v1Id,
      v2Id,
      convocatoriaId,
      cpId,
      claveCarta,
      solicitados,
      documentos: [],
    };
    const hasta = ORDEN_ETAPAS.indexOf(etapa);
    if (hasta >= ORDEN_ETAPAS.indexOf('subido')) {
      for (const requisitoId of solicitados) {
        const res = await subir(quienSube, protocoloId, {
          requirementId: requisitoId,
        });
        esperarEstado(res, 201);
        ciclo.documentos.push(datos<{ id: number }>(res).id);
      }
    }
    if (hasta >= ORDEN_ETAPAS.indexOf('enviado')) {
      esperarEstado(await enviar(protocoloId, quienSube), 201);
    }
    if (hasta >= ORDEN_ETAPAS.indexOf('validado')) {
      for (const documentoId of ciclo.documentos) {
        esperarEstado(await validar(documentoId), 201);
      }
    }
    if (hasta >= ORDEN_ETAPAS.indexOf('activa')) {
      esperarEstado(await finalizar(protocoloId), 201);
    }
    return ciclo;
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
        // La URL lleva la clave: así se ve qué objeto entregaría la descarga.
        getDownloadUrl: jest.fn((clave: string) =>
          Promise.resolve(`https://download.test/${clave}`),
        ),
        getMetadata: jest.fn((clave: string) =>
          Promise.resolve({
            contentType: 'application/pdf',
            contentLength: objetos.get(clave)?.length ?? PDF.length,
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
      .overrideProvider('IMeetingPdfGeneratorPort')
      .useValue({
        generateAgendaPdf: jest.fn().mockResolvedValue({
          url: '/api/evaluations/meetings/mock-id/pdf',
          buffer: PDF,
        }),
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

    await cleanup();

    // Contraseña generada en cada ejecución; no se imprime ni se guarda.
    password = `${randomBytes(18).toString('base64url')}Aa1!`;
    hash = await bcrypt.hash(password, 10);
    secretaria = await usuario('SEC', 'SECRETARIA');
    presidenta = await usuario('PRE', 'PRESIDENTE');
    investigador = await usuario('INV', 'INVESTIGADOR');
    investigador2 = await usuario('INV2', 'INVESTIGADOR');

    const perfiles = await consulta<{ id: number; nombre: string }>(
      `SELECT id, nombre FROM catalogos.perfiles_evaluador WHERE activo = true ORDER BY id`,
    );
    const conValor = perfiles
      .map((p) => ({ id: p.id, valor: toEvaluatorProfile(p.nombre) }))
      .filter(
        (p): p is { id: number; valor: EvaluatorProfile } => p.valor !== null,
      );
    const noSc = conValor.filter(
      (p) => p.valor !== EvaluatorProfile.SOCIEDAD_CIVIL,
    );
    const sc = conValor.find(
      (p) => p.valor === EvaluatorProfile.SOCIEDAD_CIVIL,
    );
    if (noSc.length < 2 || !sc) {
      throw new Error(
        'ABORT: el catálogo necesita Sociedad civil y dos perfiles que no lo sean.',
      );
    }
    [perfil1, perfil2] = noSc;
    perfilSc = sc;

    requeridos = await app
      .get(RequirementsService, { strict: false })
      .calcularRequeridos(StudyTypeCode.IO, {});

    await evaluador('EVA', perfil1);
    await evaluador('EVB', perfil2);
    await evaluador('EVS', perfilSc);
    await evaluador('EVX', perfil1); // heredado que se omite (inactivo en la copia)
    await evaluador('EVR', perfil2); // reemplazo
    await evaluador('EVQ', perfil1); // segundo candidato para el último cupo
    await evaluador('EVO', perfil1); // evaluador ajeno a los protocolos
    await evaluador('EVZ', perfil2); // pierde el rol a mitad del ciclo
    await evaluador('EVW', perfil2); // rol con vigencia futura
    await evaluador('EVT', perfilSc); // Sociedad civil ajena al grupo heredado

    await login('SEC', secretaria);
    await login('PRE', presidenta);
    await login('INV', investigador);
    await login('INV2', investigador2);
    for (const clave of ['EVA', 'EVB', 'EVS', 'EVO']) {
      await login(clave, evaluadores[clave]);
    }
  }, 120_000);

  afterAll(async () => {
    if (ds) {
      // Los ids se capturan antes de limpiar: después ya no hay cómo localizarlos.
      const protocolos = (await consulta<{ id: number }>(PROTOCOLOS)).map(
        (p) => p.id,
      );
      const versiones = (await consulta<{ id: number }>(VERSIONES)).map(
        (v) => v.id,
      );
      // Los avisos fire-and-forget de createMeeting no deben escribir después de la limpieza.
      await new Promise((resolve) => setTimeout(resolve, 500));
      await cleanup();
      const residuos = await contarResiduos(protocolos, versiones);
      if (residuos !== 0) {
        throw new Error(`Residuos ${PREFIX}: ${residuos}`);
      }
    }
    await app?.close();
  });

  // ───────────────────────────────────────────────────────────────────────────────────────────
  // Parte A — camino feliz
  // ───────────────────────────────────────────────────────────────────────────────────────────

  describe('Parte A — camino feliz: condición → v2.0 → entrega → validación → evaluación → resolución', () => {
    let protocoloId: number;
    let v1Id: number;
    let v2Id: number;
    let v1Antes: Requisito[];
    let corregida: Requisito;
    let tipoAgregar: number;
    const documentos: number[] = [];
    let ahoraBase: Date;
    let plazo: number;
    let convocatoriaV2: string;

    beforeAll(async () => {
      ({ protocoloId, v1Id } = await protocolo('feliz'));
      await checklistV1(protocoloId, v1Id, true);
      await asignacionV1(v1Id, 'EVA', 2);
      await asignacionV1(v1Id, 'EVB', 1);
      await asignacionV1(v1Id, 'EVS', 1);
      v1Antes = await requisitos(v1Id);
      corregida = v1Antes[0];
      tipoAgregar = await tipoDocumentoLibre();
    }, 60_000);

    it('1. la carta «aprobado con condición» con solicitudes M2 crea la v2.0', async () => {
      const { convocatoriaId, cpId } = await convocatoriaRealizada(
        protocoloId,
        v1Id,
        'FELIZ',
      );
      const { subida, clave } = await prepararCarta(convocatoriaId, cpId);
      expect(subida.status).toBe(201);
      expect(datos<{ anexoCodigo: string }>(subida).anexoCodigo).toBe(
        'ANEXO_15',
      );

      const res = await registrarCarta(convocatoriaId, cpId, {
        claveArchivo: clave,
        solicitudes: [
          { tipo: 'CORREGIR', requisitoId: corregida.id },
          { tipo: 'AGREGAR', tipoDocumentoId: tipoAgregar },
        ],
      });

      expect(res.status).toBe(201);
      expect(datos<{ resultado: string }>(res).resultado).toBe(
        'APROBADO_CON_CONDICION',
      );
      v2Id = (await version(protocoloId, 2)) as number;
      expect(v2Id).toEqual(expect.any(Number));
      expect(await totalVersiones(protocoloId)).toBe(2);
      expect(await protocoloFila(protocoloId)).toEqual({
        estado_id: EN_CONTROL,
        version_actual_id: v2Id,
      });
      expect(await estadoRecepcion(v2Id)).toBe(9);
    });

    it('2a. checklist copiado: la fila a corregir y la nueva quedan por presentar; el resto, aprobado; la v1 no cambia', async () => {
      const v2 = await requisitos(v2Id);
      expect(v2).toHaveLength(v1Antes.length + 1);
      for (const fila of v1Antes) {
        const copia = v2.find(
          (r) => r.codigo_requisito === fila.codigo_requisito,
        );
        expect(copia).toBeDefined();
        if (fila.id === corregida.id) {
          expect(copia).toMatchObject({
            estado: 'NO_PRESENTADO',
            solicitud_tipo: 'CORREGIR',
            numero_paginas: 0,
          });
        } else {
          expect(copia).toMatchObject({
            estado: 'APROBADO',
            solicitud_tipo: null,
            numero_paginas: 1,
          });
        }
      }
      const nuevas = v2.filter((r) => r.solicitud_tipo === 'AGREGAR');
      expect(nuevas).toHaveLength(1);
      expect(nuevas[0].estado).toBe('NO_PRESENTADO');
      expect(await requisitos(v1Id)).toEqual(v1Antes);
    });

    it('2b. filas espejo: un documento por requisito heredado aprobado, con la clave de la v1; ninguno para el que se corrige', async () => {
      const espejo = await consulta<{ codigo: string; ruta: string }>(
        `SELECT r.codigo_requisito AS codigo, d.ruta
           FROM recepcion.documentos d
           JOIN public.protocolo_requisitos r ON r.id = d.requisito_id
          WHERE d.version_id = $1 ORDER BY r.codigo_requisito`,
        [v2Id],
      );
      const esperado = v1Antes
        .filter((r) => r.id !== corregida.id)
        .map((r) => ({
          codigo: r.codigo_requisito,
          ruta: `protocols/${protocoloId}/v1/${r.codigo_requisito}.pdf`,
        }))
        .sort((a, b) => a.codigo.localeCompare(b.codigo));
      expect(espejo).toEqual(esperado);
    });

    it('2c. los tres evaluadores heredados quedan en 5, sin plazo', async () => {
      expect(await estadosPorClave(v2Id)).toEqual([
        ['EVA', 5],
        ['EVB', 5],
        ['EVS', 5],
      ]);
      for (const a of await asignaciones(v2Id)) {
        expect(a.fecha_limite_revision).toBeNull();
      }
    });

    it('3. el investigador sube los documentos solicitados y envía la v2.0', async () => {
      const solicitados = (await requisitos(v2Id)).filter(
        (r) => r.solicitud_tipo !== null,
      );
      expect(solicitados).toHaveLength(2);
      for (const fila of solicitados) {
        const res = await subir('INV', protocoloId, { requirementId: fila.id });
        expect(res.status).toBe(201);
        documentos.push(datos<{ id: number }>(res).id);
      }
      for (const fila of await requisitos(v2Id)) {
        if (fila.solicitud_tipo) expect(fila.estado).toBe('PRESENTADO');
      }
      const envio = await enviar(protocoloId);
      expect(envio.status).toBe(201);
      expect(await estadoRecepcion(v2Id)).toBe(15);
    });

    it('4. la Secretaría valida los documentos y finaliza: la recepción de la v2.0 queda en 10', async () => {
      for (const documentoId of documentos) {
        const res = await validar(documentoId);
        expect(res.status).toBe(201);
      }
      const docs = await consulta<{ validado_secretaria: boolean }>(
        `SELECT validado_secretaria FROM recepcion.documentos WHERE id = ANY($1::int[])`,
        [documentos],
      );
      expect(docs.map((d) => d.validado_secretaria)).toEqual([true, true]);
      for (const fila of await requisitos(v2Id)) {
        expect(fila.estado).toBe('APROBADO');
      }
      const [validaciones] = await consulta<{ c: number }>(
        `SELECT count(*)::int AS c FROM recepcion.validaciones_documento
          WHERE documento_id = ANY($1::int[])`,
        [documentos],
      );
      expect(validaciones.c).toBe(2);

      plazo = app
        .get(SystemParamsService, { strict: false })
        .get(SP_PLAZO_REVISION_OFICIO);
      [{ ahora: ahoraBase }] = await consulta<{ ahora: Date }>(
        'SELECT now() AS ahora',
      );
      limpiarCorreos();
      const res = await finalizar(protocoloId);

      expect(res.status).toBe(201);
      expect(datos<{ status: string }>(res).status).toBe('COMPLETO');
      expect(await estadoRecepcion(v2Id)).toBe(10);
    }, 60_000);

    it('5. los heredados pasan a 6 con el plazo de revisión y active-assignments muestra la v2.0', async () => {
      const esperado = computeReviewDeadline(ahoraBase, plazo);
      const filas = await asignaciones(v2Id);
      expect(filas).toHaveLength(3);
      for (const fila of filas) {
        expect(fila.estado_id).toBe(6);
        expect(fila.fecha_limite_revision).toEqual(esperado);
      }
      for (const clave of ['EVA', 'EVB', 'EVS']) {
        expect(correosA(evaluadores[clave].email)).toHaveLength(1);
      }

      const res = await api()
        .get(`/api/evaluations/protocol/${protocoloId}/active-assignments`)
        .set(auth('SEC'));
      expect(res.status).toBe(200);
      const cuerpo = datos<{
        versionId: number;
        versionNumber: number;
        availableVersions: number[];
        assignments: Array<{ assignmentId: number; status: string }>;
      }>(res);
      expect(cuerpo).toMatchObject({
        versionId: v2Id,
        versionNumber: 2,
        availableVersions: [1, 2],
      });
      expect(cuerpo.assignments.map((a) => a.status)).toEqual([
        'ASSIGNED',
        'ASSIGNED',
        'ASSIGNED',
      ]);
      expect(cuerpo.assignments.map((a) => a.assignmentId).sort()).toEqual(
        filas.map((f) => f.id).sort(),
      );
    });

    it('6. createMeeting agenda la v2.0 cuando vence el plazo de evaluación', async () => {
      await vencerPlazo(v2Id);
      const res = await agendar([v2Id]);
      esperarEstado(res, 201);
      expect(await convocatoriasDe(v2Id)).toBe(1);
    }, 60_000);

    it('7. dictámenes: la v2.0 pasa a EVALUADO (14) solo con el último (N28-6h, sin número fijo)', async () => {
      for (const [i, clave] of ['EVA', 'EVB', 'EVS'].entries()) {
        const { id } = await asignacionDe(v2Id, clave);
        const res = await dictaminar(clave, id);
        expect(res.status).toBe(201);
        expect((await protocoloFila(protocoloId)).estado_id).toBe(
          i < 2 ? EN_CONTROL : EVALUADO,
        );
      }
      expect(await estadosPorClave(v2Id)).toEqual([
        ['EVA', 7],
        ['EVB', 7],
        ['EVS', 7],
      ]);
    }, 60_000);

    it('8. resultado del pleno: el registro manual responde 410; con la reunión realizada, la carta de la v2.0 aprueba sin crear otra versión', async () => {
      const [cp] = await consulta<{ id: string; convocatoria_id: string }>(
        `SELECT id, convocatoria_id FROM evaluacion.convocatoria_protocolos WHERE version_id = $1`,
        [v2Id],
      );
      convocatoriaV2 = cp.convocatoria_id;
      const manual = await api()
        .patch(
          `/api/evaluations/meetings/${convocatoriaV2}/protocolos/${cp.id}/resultado`,
        )
        .set(auth('SEC'))
        .send({ resultado: 'APROBADO' });
      expect(manual.status).toBe(410);

      // Simula que la reunión ya se realizó.
      await ds.query(
        `UPDATE evaluacion.convocatorias SET fecha_reunion = now() - interval '1 hour' WHERE id = $1`,
        [convocatoriaV2],
      );
      const { subida, clave } = await prepararCarta(convocatoriaV2, cp.id);
      esperarEstado(subida, 201);
      expect(datos<{ anexoCodigo: string }>(subida).anexoCodigo).toBe(
        'ANEXO_13',
      );
      const res = await registrarCarta(convocatoriaV2, cp.id, {
        claveArchivo: clave,
      });

      expect(res.status).toBe(201);
      expect(datos<{ resultado: string }>(res).resultado).toBe(
        'APROBADO_DEFINITIVO',
      );
      expect(await totalVersiones(protocoloId)).toBe(2);
      expect(await protocoloFila(protocoloId)).toEqual({
        estado_id: APROBADO,
        version_actual_id: v2Id,
      });
      const [v] = await consulta<{ estado_id: number }>(
        `SELECT estado_id FROM public.versiones_protocolo WHERE id = $1`,
        [v2Id],
      );
      expect(v.estado_id).toBe(APROBADO);
    }, 60_000);
  });

  describe('Parte A — variante con reposición: heredado omitido → grupo incompleto → reposición → activación', () => {
    let ciclo: Ciclo;

    beforeAll(async () => {
      ciclo = await cicloHasta('reposicion', 'validado', {
        grupo: ['EVA', 'EVS', 'EVX'],
        inactivos: ['EVX'],
      });
    }, 120_000);

    it('la copia omite al inactivo: dos heredados en 5 y el registro con su motivo', async () => {
      expect(await estadosPorClave(ciclo.v2Id)).toEqual([
        ['EVA', 5],
        ['EVS', 5],
      ]);
      const [omitido] = await consulta<{ motivo_omision: string | null }>(
        `SELECT motivo_omision FROM evaluacion.herencia_evaluadores
          WHERE version_id = $1 AND evaluador_id = $2`,
        [ciclo.v2Id, evaluadores.EVX.id],
      );
      expect(omitido.motivo_omision).toBe('USUARIO_INACTIVO');
    });

    it('la recepción completa con el grupo incompleto no activa y el estado de reposición lo explica', async () => {
      const res = await finalizar(ciclo.protocoloId);
      expect(res.status).toBe(201);
      expect(await estadoRecepcion(ciclo.v2Id)).toBe(10);
      expect(await estadosPorClave(ciclo.v2Id)).toEqual([
        ['EVA', 5],
        ['EVS', 5],
      ]);
      const estado = await api()
        .get(`/api/evaluations/protocols/${ciclo.protocoloId}/replenishment`)
        .set(auth('PRE'));
      expect(estado.status).toBe(200);
      expect(JSON.stringify(estado.body)).toContain(
        'Falta completar evaluadores',
      );
    }, 60_000);

    it('la reposición completa el grupo y activa a los tres con plazo', async () => {
      const res = await reponer(ciclo.protocoloId, 'EVR');
      expect(res.status).toBe(201);
      expect(datos<Record<string, unknown>>(res)).toMatchObject({
        activated: true,
        activeCount: 3,
      });
      expect(await estadosPorClave(ciclo.v2Id)).toEqual([
        ['EVA', 6],
        ['EVR', 6],
        ['EVS', 6],
      ]);
      for (const a of await asignaciones(ciclo.v2Id)) {
        expect(a.fecha_limite_revision).toBeInstanceOf(Date);
      }
    });
  });

  // ───────────────────────────────────────────────────────────────────────────────────────────
  // Parte B — N28-8 adversarial
  // ───────────────────────────────────────────────────────────────────────────────────────────

  describe('N28-8 adversarial', () => {
    describe('orden incorrecto', () => {
      it('validar un documento que todavía no existe responde 404 y no registra validación', async () => {
        const res = await validar(2_000_000_000);
        expect(res.status).toBe(404);
      });

      it('finalizar con un documento subido sin validar responde 400; la recepción no pasa a 10 y los heredados siguen en 5', async () => {
        const c = await cicloHasta('orden-sin-validar', 'enviado');
        const res = await finalizar(c.protocoloId);
        expect(res.status).toBe(400);
        expect(await estadoRecepcion(c.v2Id)).toBe(15);
        expect((await asignaciones(c.v2Id)).map((a) => a.estado_id)).toEqual([
          5, 5, 5,
        ]);
      }, 120_000);

      it('finalizar sin subir los documentos solicitados responde 409', async () => {
        const c = await cicloHasta('orden-sin-subir', 'v2');
        const res = await finalizar(c.protocoloId);
        expect(res.status).toBe(409);
        expect(await estadoRecepcion(c.v2Id)).toBe(9);
      }, 120_000);

      it('agendar la v2.0 antes de activarla responde 409 y no crea convocatoria', async () => {
        const c = await cicloHasta('orden-agendar', 'validado');
        const res = await agendar([c.v2Id]);
        expect(res.status).toBe(409);
        expect(await convocatoriasDe(c.v2Id)).toBe(0);
      }, 120_000);

      it('agendar la v2.0 activada con el plazo de evaluación vigente responde 409', async () => {
        const c = await cicloHasta('orden-plazo', 'activa');
        const res = await agendar([c.v2Id]);
        expect([res.status, mensaje(res)]).toEqual([
          409,
          expect.stringContaining('PLAZO_EVALUACION_NO_VENCIDO'),
        ]);
        expect(await convocatoriasDe(c.v2Id)).toBe(0);
      }, 120_000);

      it('dictaminar una asignación heredada que sigue en 5 responde 409 sin evaluación', async () => {
        const c = await cicloHasta('orden-dictamen', 'v2');
        const { id } = await asignacionDe(c.v2Id, 'EVA');
        const res = await dictaminar('EVA', id);
        expect([res.status, mensaje(res)]).toEqual([409, NO_ACTIVA]);
        expect(await contarEvaluaciones(id)).toBe(0);
      }, 120_000);

      it('una carta para la v1 en otra convocatoria responde 409 y no crea otra versión', async () => {
        const c = await cicloHasta('orden-otra-conv', 'v2');
        const otra = await convocatoriaRealizada(
          c.protocoloId,
          c.v1Id,
          `${contador}-B`,
        );
        const { subida } = await prepararCarta(otra.convocatoriaId, otra.cpId);
        expect([subida.status, mensaje(subida)]).toEqual([
          409,
          expect.stringContaining('Esta versión ya tiene carta'),
        ]);
        const res = await registrarCarta(otra.convocatoriaId, otra.cpId, {
          claveArchivo: `protocols/${c.protocoloId}/resolutions/${otra.cpId}/v1/${randomUUID()}.pdf`,
          solicitudes: [
            { tipo: 'AGREGAR', tipoDocumentoId: await tipoDocumentoLibre() },
          ],
        });
        expect(res.status).toBe(409);
        expect(await totalVersiones(c.protocoloId)).toBe(2);
      }, 120_000);

      it('POST /resolutions (legacy) sobre un protocolo con la v2.0 en curso no crea otra versión', async () => {
        const c = await cicloHasta('orden-legacy', 'v2');
        const res = await api()
          .post('/api/resolutions')
          .set(auth('SEC'))
          .send({ protocolId: c.protocoloId, validityYears: 1 });
        expect(res.status).toBeGreaterThanOrEqual(400);
        expect(res.status).toBeLessThan(500);
        expect(await totalVersiones(c.protocoloId)).toBe(2);
        expect((await protocoloFila(c.protocoloId)).version_actual_id).toBe(
          c.v2Id,
        );
      }, 120_000);
    });

    describe('repetición e idempotencia', () => {
      it('registrar la misma carta dos veces: la segunda responde 409 y hay una sola v2.0', async () => {
        const c = await cicloHasta('rep-carta', 'v2');
        const res = await registrarCarta(c.convocatoriaId, c.cpId, {
          claveArchivo: c.claveCarta,
          solicitudes: [
            { tipo: 'AGREGAR', tipoDocumentoId: await tipoDocumentoLibre() },
          ],
        });
        expect(res.status).toBe(409);
        expect(await totalVersiones(c.protocoloId)).toBe(2);
      }, 120_000);

      it.failing(
        '[deuda registrada F-1] reemplazar la carta «aprobado con condición» no responde 500 ni crea otra versión',
        async () => {
          const c = await cicloHasta('rep-reemplazo', 'v2');
          const { subida, clave } = await prepararCarta(
            c.convocatoriaId,
            c.cpId,
          );
          expect(subida.status).toBe(201);
          const res = await registrarCarta(c.convocatoriaId, c.cpId, {
            claveArchivo: clave,
            motivoReemplazo: `${PREFIX}reemplazo`,
            solicitudes: [
              { tipo: 'AGREGAR', tipoDocumentoId: await tipoDocumentoLibre() },
            ],
          });
          expect(res.status).toBeLessThan(500);
          expect(await totalVersiones(c.protocoloId)).toBe(2);
        },
        120_000,
      );

      // TSK-015-DT01 (RF-14.18): corregida; el segundo finalize responde 409 sin escribir.
      it('DT-01: finalizar dos veces no reescribe la fecha de recepción de la v2.0 ni reenvía la constancia', async () => {
        const c = await cicloHasta('rep-finalizar', 'activa');
        const leer = async () =>
          (
            await consulta<{ fecha: Date }>(
              `SELECT fecha_recepcion AS fecha FROM recepcion.recepciones WHERE version_id = $1`,
              [c.v2Id],
            )
          )[0].fecha;
        const antes = await leer();
        const filas = await asignaciones(c.v2Id);
        limpiarCorreos();
        const res = await finalizar(c.protocoloId);
        expect(res.status).toBe(409);
        expect(await asignaciones(c.v2Id)).toEqual(filas);
        expect({
          fechaRecepcion: await leer(),
          constanciasReenviadas: correo.sendReceptionComplete.mock.calls.length,
          avisosPresidencia:
            correo.notifyPresidentNewProtocol.mock.calls.length,
        }).toEqual({
          fechaRecepcion: antes,
          constanciasReenviadas: 0,
          avisosPresidencia: 0,
        });
      }, 120_000);

      it('activar dos veces por el puerto de activación no cambia filas ni envía correos', async () => {
        const c = await cicloHasta('rep-activar', 'activa');
        const antes = await asignaciones(c.v2Id);
        limpiarCorreos();
        const activacion = app.get(IInheritedEvaluatorsActivationPort, {
          strict: false,
        });
        const aviso = await ds.transaction((manager) =>
          activacion.activate(manager, {
            protocolId: c.protocoloId,
            versionId: c.v2Id,
            becameComplete: false,
          }),
        );
        await aviso.send();
        expect(await asignaciones(c.v2Id)).toEqual(antes);
        expect(sendHtml).not.toHaveBeenCalled();
      }, 120_000);

      it('enviar el mismo dictamen dos veces: la segunda responde 400 y hay una sola evaluación', async () => {
        const c = await cicloHasta('rep-dictamen', 'activa');
        const { id } = await asignacionDe(c.v2Id, 'EVA');
        expect((await dictaminar('EVA', id)).status).toBe(201);
        const segunda = await dictaminar('EVA', id);
        expect([segunda.status, mensaje(segunda)]).toEqual([
          400,
          'Esta evaluación ya ha sido enviada anteriormente.',
        ]);
        expect(await contarEvaluaciones(id)).toBe(1);
      }, 120_000);
    });

    describe('concurrencia', () => {
      // TSK-015-DT01 (RF-14.18): uno responde 201 y el otro 409 (antes, los dos 201).
      it('dos finalize simultáneos: recepción en 10, cada heredado activado una vez y un correo de asignación por evaluador', async () => {
        const c = await cicloHasta('conc-finalize', 'validado');
        limpiarCorreos();
        const respuestas = await Promise.all([
          finalizar(c.protocoloId),
          finalizar(c.protocoloId),
        ]);
        expect(respuestas.map((r) => r.status).sort()).toEqual([201, 409]);
        expect(await estadoRecepcion(c.v2Id)).toBe(10);
        expect(await estadosPorClave(c.v2Id)).toEqual([
          ['EVA', 6],
          ['EVB', 6],
          ['EVS', 6],
        ]);
        for (const clave of ['EVA', 'EVB', 'EVS']) {
          expect(correosA(evaluadores[clave].email)).toHaveLength(1);
        }
      }, 120_000);

      it('dos reposiciones simultáneas para el último cupo: entra una sola persona y la versión se activa una vez', async () => {
        const c = await cicloHasta('conc-reponer', 'activa', {
          grupo: ['EVA', 'EVS', 'EVX'],
          inactivos: ['EVX'],
        });
        expect(await estadosPorClave(c.v2Id)).toEqual([
          ['EVA', 5],
          ['EVS', 5],
        ]);
        const respuestas = await Promise.all([
          reponer(c.protocoloId, 'EVR'),
          reponer(c.protocoloId, 'EVQ'),
        ]);
        expect(respuestas.map((r) => r.status).sort()).toEqual([201, 409]);
        const estados = await estadosPorClave(c.v2Id);
        expect(estados).toHaveLength(3);
        expect(estados.every(([, e]) => e === 6)).toBe(true);
      }, 120_000);

      it('dos registros simultáneos de la misma carta: uno entra y hay una sola v2.0', async () => {
        const { protocoloId, v1Id } = await protocolo('conc-carta');
        await checklistV1(protocoloId, v1Id, false);
        await asignacionV1(v1Id, 'EVA', 2);
        await asignacionV1(v1Id, 'EVS', 1);
        const { convocatoriaId, cpId } = await convocatoriaRealizada(
          protocoloId,
          v1Id,
          `${contador}`,
        );
        const { clave } = await prepararCarta(convocatoriaId, cpId);
        const cuerpo = {
          claveArchivo: clave,
          solicitudes: [
            { tipo: 'AGREGAR', tipoDocumentoId: await tipoDocumentoLibre() },
          ],
        };
        const respuestas = await Promise.all([
          registrarCarta(convocatoriaId, cpId, cuerpo),
          registrarCarta(convocatoriaId, cpId, cuerpo),
        ]);
        expect(respuestas.map((r) => r.status).sort()).toEqual([201, 409]);
        expect(await totalVersiones(protocoloId)).toBe(2);
        const [cartas] = await consulta<{ c: number }>(
          `SELECT count(*)::int AS c FROM resolucion.cartas_firmadas WHERE protocolo_id = $1`,
          [protocoloId],
        );
        expect(cartas.c).toBe(1);
      }, 120_000);

      it('dos envíos simultáneos del mismo dictamen dejan una sola evaluación (la segunda respuesta varía: 201 o 400)', async () => {
        const c = await cicloHasta('conc-dictamen', 'activa');
        const { id } = await asignacionDe(c.v2Id, 'EVA');
        const respuestas = await Promise.all([
          dictaminar('EVA', id),
          dictaminar('EVA', id),
        ]);
        expect(respuestas.map((r) => r.status)).toContain(201);
        expect(await contarEvaluaciones(id)).toBe(1);
        expect((await asignacionDe(c.v2Id, 'EVA')).estado_id).toBe(7);
      }, 120_000);

      it.todo(
        'DT-06: a decidir si el segundo envío simultáneo del mismo dictamen debe responder siempre 400, como el repetido en serie (hoy a veces responde 201)',
      );
    });

    describe('permisos', () => {
      let c: Ciclo;

      beforeAll(async () => {
        c = await cicloHasta('permisos', 'enviado');
      }, 120_000);

      it('el investigador no valida documentos (403) y el documento sigue sin validar', async () => {
        const res = await validar(c.documentos[0], 'INV');
        expect(res.status).toBe(403);
        const [d] = await consulta<{ validado_secretaria: boolean }>(
          `SELECT validado_secretaria FROM recepcion.documentos WHERE id = $1`,
          [c.documentos[0]],
        );
        expect(d.validado_secretaria).toBe(false);
      });

      it('el investigador no finaliza la recepción, no registra cartas ni agenda (403)', async () => {
        expect((await finalizar(c.protocoloId, 'INV')).status).toBe(403);
        expect(
          (
            await registrarCarta(
              c.convocatoriaId,
              c.cpId,
              { claveArchivo: c.claveCarta },
              'INV',
            )
          ).status,
        ).toBe(403);
        expect((await agendar([c.v2Id], 'INV')).status).toBe(403);
        expect(await estadoRecepcion(c.v2Id)).toBe(15);
      });

      it('un evaluador no repone evaluadores (403)', async () => {
        const res = await reponer(c.protocoloId, 'EVR', 'EVA');
        expect(res.status).toBe(403);
        expect(await asignaciones(c.v2Id)).toHaveLength(3);
      });

      it('un investigador de otro protocolo no sube documentos: 4xx y sin documento nuevo', async () => {
        const antes = await consulta<{ id: number }>(
          `SELECT id FROM recepcion.documentos WHERE protocolo_id = $1`,
          [c.protocoloId],
        );
        const res = await subir('INV2', c.protocoloId, {
          requirementId: c.solicitados[0],
        });
        expect(res.status).toBeGreaterThanOrEqual(400);
        expect(res.status).toBeLessThan(500);
        expect(
          await consulta<{ id: number }>(
            `SELECT id FROM recepcion.documentos WHERE protocolo_id = $1`,
            [c.protocoloId],
          ),
        ).toEqual(antes);
      });

      it('la Secretaría y un evaluador ajeno no dictaminan por el evaluador asignado: 4xx y sin evaluación', async () => {
        const activa = await cicloHasta('permisos-dictamen', 'activa');
        const { id } = await asignacionDe(activa.v2Id, 'EVA');
        for (const quien of ['SEC', 'EVO', 'EVB']) {
          const res = await dictaminar(quien, id);
          expect(res.status).toBeGreaterThanOrEqual(400);
          expect(res.status).toBeLessThan(500);
        }
        expect(await contarEvaluaciones(id)).toBe(0);
        expect((await asignacionDe(activa.v2Id, 'EVA')).estado_id).toBe(6);
      }, 120_000);
    });

    describe('datos límite', () => {
      it('ids inexistentes: 404 en validación, finalize, reposición y carta', async () => {
        expect((await validar(2_000_000_001)).status).toBe(404);
        expect((await finalizar(2_000_000_001)).status).toBe(404);
        const reposicion = await api()
          .post('/api/evaluations/protocols/2000000001/replenishment')
          .set(auth('PRE'))
          .send({
            evaluatorId: evaluadores.EVR.id,
            profile: perfilDe.EVR.valor,
          });
        expect(reposicion.status).toBe(404);
        const carta = await registrarCarta(randomUUID(), randomUUID(), {
          claveArchivo: 'x.pdf',
        });
        expect(carta.status).toBe(404);
      });

      it('subir a un requisito de otro protocolo o de la v1 responde 409 y no cambia nada', async () => {
        const c = await cicloHasta('limite-requisito', 'v2');
        const otro = await cicloHasta('limite-requisito-otro', 'v2');
        const [deV1] = await requisitos(c.v1Id);
        for (const requirementId of [otro.solicitados[0], deV1.id]) {
          const res = await subir('INV', c.protocoloId, { requirementId });
          expect([res.status, mensaje(res)]).toEqual([
            409,
            'El requisito no pertenece a la versión vigente del protocolo.',
          ]);
        }
        expect(await requisitos(c.v1Id)).toEqual(
          expect.arrayContaining([expect.objectContaining({ id: deV1.id })]),
        );
        expect(
          (await requisitos(otro.v2Id)).find(
            (r) => r.id === otro.solicitados[0],
          )?.estado,
        ).toBe('NO_PRESENTADO');
      }, 120_000);

      it('la fila espejo no admite PATCH, subida ni validación de su documento (409)', async () => {
        const c = await cicloHasta('limite-espejo', 'v2', {
          conDocumentosV1: true,
        });
        const espejo = (await requisitos(c.v2Id)).find(
          (r) => r.solicitud_tipo === null && r.estado === 'APROBADO',
        ) as Requisito;
        const [doc] = await consulta<{ id: number }>(
          `SELECT id FROM recepcion.documentos WHERE requisito_id = $1 AND version_id = $2`,
          [espejo.id, c.v2Id],
        );
        const patch = await api()
          .patch(
            `/api/reception/protocol/${c.protocoloId}/requirement/${espejo.id}`,
          )
          .set(auth('SEC'))
          .send({ status: 'RECHAZADO' });
        const subida = await subir('INV', c.protocoloId, {
          requirementId: espejo.id,
        });
        const validacion = await validar(doc.id, 'SEC', 2);
        for (const res of [patch, subida, validacion]) {
          expect(res.status).toBe(409);
        }
        expect(
          (await requisitos(c.v2Id)).find((r) => r.id === espejo.id)?.estado,
        ).toBe('APROBADO');
      }, 120_000);

      it('DT-02: validar en la v2.0 un documento de la v1 no modifica el checklist de la v1', async () => {
        const c = await cicloHasta('limite-doc-v1', 'v2');
        // Requisito de la v1 rechazado, con su documento de la v1.
        const [fila] = await consulta<{ id: number }>(
          `INSERT INTO public.protocolo_requisitos
               (protocolo_id, version_id, codigo_requisito, nombre_requisito, estado, numero_paginas,
                observaciones)
             VALUES ($1, $2, 'ZZ_V1_RECHAZADO', $3, 'RECHAZADO', 1, 'corregir') RETURNING id`,
          [c.protocoloId, c.v1Id, `${PREFIX}rechazado`],
        );
        const [doc] = await consulta<{ id: number }>(
          `INSERT INTO recepcion.documentos
               (protocolo_id, version_id, requisito_id, nombre_archivo, ruta, numero_hojas,
                validado_secretaria, subido_por)
             VALUES ($1, $2, $3, 'v1.pdf', $4, 1, false, $5) RETURNING id`,
          [
            c.protocoloId,
            c.v1Id,
            fila.id,
            `protocols/${c.protocoloId}/v1/rechazado.pdf`,
            investigador.id,
          ],
        );
        const antes = await requisitos(c.v1Id);

        const res = await validar(doc.id, 'SEC', 1);

        const fila1 = (await requisitos(c.v1Id)).find((r) => r.id === fila.id);
        expect({ estado: res.status, requisitoV1: fila1?.estado }).toEqual({
          estado: 409,
          requisitoV1: 'RECHAZADO',
        });
        expect(await requisitos(c.v1Id)).toEqual(antes);
      }, 120_000);

      it('DT-09: un evaluador asignado a dos protocolos no puede enviar el dictamen de uno con la clave del informe del otro', async () => {
        const c = await cicloHasta('limite-informe', 'activa');
        const otro = await cicloHasta('limite-informe-otro', 'activa');
        const { id } = await asignacionDe(c.v2Id, 'EVA');
        // EVA también está asignado al otro protocolo: la clave es «suya», pero de otro protocolo.
        await asignacionDe(otro.v2Id, 'EVA');
        const antes = await asignacionDe(c.v2Id, 'EVA');

        const res = await dictaminar(
          'EVA',
          id,
          1,
          `protocols/${otro.protocoloId}/docEvaluacion/${randomUUID()}.pdf`,
        );

        expect([res.status, mensaje(res)]).toEqual([
          400,
          'La clave del informe no corresponde a este protocolo.',
        ]);
        expect(await contarEvaluaciones(id)).toBe(0);
        expect(await asignacionDe(c.v2Id, 'EVA')).toEqual(antes);
        const [informe] = await consulta<{ ruta_informe_pdf: string | null }>(
          `SELECT ruta_informe_pdf FROM evaluacion.asignaciones_evaluacion WHERE id = $1`,
          [id],
        );
        expect(informe.ruta_informe_pdf).toBeNull();
      }, 120_000);

      it('un evaluador que pierde el rol entre la copia y la activación se archiva y no se activa', async () => {
        const c = await cicloHasta('limite-sin-rol', 'validado', {
          grupo: ['EVA', 'EVZ', 'EVS'],
        });
        const quitar = await consulta<{ rol_id: number }>(
          `SELECT rol_id FROM catalogos.usuarios_roles WHERE usuario_id = $1`,
          [evaluadores.EVZ.id],
        );
        await ds.query(
          `DELETE FROM catalogos.usuarios_roles WHERE usuario_id = $1`,
          [evaluadores.EVZ.id],
        );
        try {
          const res = await finalizar(c.protocoloId);
          expect(res.status).toBe(201);
          expect(await estadosPorClave(c.v2Id)).toEqual([
            ['EVA', 5],
            ['EVS', 5],
            ['EVZ', 8],
          ]);
        } finally {
          for (const { rol_id } of quitar) {
            await ds.query(
              `INSERT INTO catalogos.usuarios_roles (usuario_id, rol_id) VALUES ($1, $2)`,
              [evaluadores.EVZ.id, rol_id],
            );
          }
        }
      }, 120_000);

      it.failing(
        '[deuda registrada hallazgo 10] un evaluador con el rol aún no vigente (fecha_inicio futura) no se activa',
        async () => {
          const c = await cicloHasta('limite-rol-futuro', 'validado', {
            grupo: ['EVA', 'EVW', 'EVS'],
          });
          await ds.query(
            `UPDATE catalogos.usuarios_roles SET fecha_inicio = now() + interval '10 days'
              WHERE usuario_id = $1`,
            [evaluadores.EVW.id],
          );
          try {
            const res = await finalizar(c.protocoloId);
            expect(res.status).toBe(201);
            expect((await asignacionDe(c.v2Id, 'EVW')).estado_id).not.toBe(6);
          } finally {
            await ds.query(
              `UPDATE catalogos.usuarios_roles SET fecha_inicio = now() - interval '1 day'
                WHERE usuario_id = $1`,
              [evaluadores.EVW.id],
            );
          }
        },
        120_000,
      );

      it('protocolo sin versión activa: finalize, subida y reposición responden 4xx, sin 500', async () => {
        const { protocoloId } = await protocolo('limite-sin-version');
        await ds.query(
          `UPDATE public.protocolos SET version_actual_id = NULL WHERE id = $1`,
          [protocoloId],
        );
        const es4xx = (res: request.Response) =>
          res.status >= 400 && res.status < 500;
        expect({
          finalize: es4xx(await finalizar(protocoloId)),
          reposicion: es4xx(await reponer(protocoloId, 'EVR')),
        }).toEqual({ finalize: true, reposicion: true });
      }, 60_000);

      it.failing(
        'DT-05: subir un documento a un protocolo sin versión activa responde 4xx y no deja un documento sin versión',
        async () => {
          const { protocoloId } = await protocolo('limite-sin-version-doc');
          await ds.query(
            `UPDATE public.protocolos SET version_actual_id = NULL WHERE id = $1`,
            [protocoloId],
          );
          const res = await subir('INV', protocoloId, {
            requirementCode: 'ZZ_SIN_VERSION',
          });
          const [docs] = await consulta<{ c: number }>(
            `SELECT count(*)::int AS c FROM recepcion.documentos
              WHERE protocolo_id = $1 AND version_id IS NULL`,
            [protocoloId],
          );
          expect({ estado: res.status, sinVersion: docs.c }).toEqual({
            estado: 409,
            sinVersion: 0,
          });
        },
        60_000,
      );

      it('DT-03: el investigador no puede registrar como documento propio la clave de almacenamiento de otro protocolo', async () => {
        const c = await cicloHasta('limite-clave-ajena', 'v2');
        const ajeno = await protocolo('limite-clave-ajena-b', investigador2);
        const claveAjena = `protocols/${ajeno.protocoloId}/v1/secreto.pdf`;

        const res = await subir('INV', c.protocoloId, {
          requirementId: c.solicitados[0],
          path: claveAjena,
        });

        // Si la subida se acepta, la descarga entrega el objeto del otro protocolo.
        if (res.status === 201) {
          const id = datos<{ id: number }>(res).id;
          const url = await api()
            .get(`/api/reception/document/${id}/download-url`)
            .set(auth('INV'));
          expect(JSON.stringify(url.body)).not.toContain(claveAjena);
        }
        expect(res.status).toBeGreaterThanOrEqual(400);
      }, 120_000);

      it.failing(
        'DT-04: validar con un estado de validación inexistente responde 400 sin cambiar el requisito',
        async () => {
          const c = await cicloHasta('limite-estado-99', 'enviado');
          const res = await validar(c.documentos[0], 'SEC', 99);
          expect({
            estado: res.status,
            requisito: (await requisitos(c.v2Id)).find(
              (r) => r.id === c.solicitados[0],
            )?.estado,
          }).toEqual({ estado: 400, requisito: 'PRESENTADO' });
        },
        120_000,
      );
    });

    describe('rutas viejas', () => {
      it('POST /evaluations/assign sobre la v2.0 responde 409 y remite a la reposición', async () => {
        const c = await cicloHasta('viejas-assign', 'activa');
        const res = await api()
          .post('/api/evaluations/assign')
          .set(auth('PRE'))
          .send({
            protocolId: c.protocoloId,
            reviewType: 'PLENO',
            // Composición válida (Sociedad civil y otra persona) para llegar a la guarda de versión.
            evaluators: [
              { evaluatorId: evaluadores.EVT.id, profile: perfilDe.EVT.valor },
              { evaluatorId: evaluadores.EVO.id, profile: perfilDe.EVO.valor },
            ],
          });
        expect([res.status, mensaje(res)]).toEqual([
          409,
          expect.stringContaining('Use la reposición de evaluadores'),
        ]);
        expect(await asignaciones(c.v2Id)).toHaveLength(3);
      }, 120_000);

      it.failing(
        '[deuda registrada createCall] POST /evaluations/calls no agenda una v2.0 en espera (filas en 5)',
        async () => {
          const c = await cicloHasta('viejas-calls', 'v2');
          const res = await api()
            .post('/api/evaluations/calls')
            .set(auth('SEC'))
            .send({
              callNumber: `${CONVOCATORIA}-CALL-${contador}`,
              date: '2027-06-10',
              sessionType: 'ORDINARIA',
              protocolIds: [c.protocoloId],
            });
          expect({
            rechazada: res.status >= 400,
            convocatorias: await convocatoriasDe(c.v2Id),
          }).toEqual({ rechazada: true, convocatorias: 0 });
        },
        120_000,
      );

      /** Sesión y acta legacy sobre una v2.0 en curso; devuelve los estados de las dos firmas. */
      async function firmarActaLegacy(
        nombre: string,
      ): Promise<{ c: Ciclo; estados: number[] }> {
        const c = await cicloHasta(nombre, 'v2');
        const [conv] = await consulta<{ id: string }>(
          `INSERT INTO evaluacion.convocatorias (numero_convocatoria, fecha_reunion)
           VALUES ($1, now() - interval '1 day') RETURNING id`,
          [`${CONVOCATORIA}-ACTA-${contador}`],
        );
        // La base solo admite 'APROBADO_CON_CONDICION'; calls.service compara con
        // 'APROBADO_CON_CONDICIONES' o '25', que ck_cp_dictamen_resultado rechaza.
        await ds.query(
          `INSERT INTO evaluacion.convocatoria_protocolos
             (convocatoria_id, protocolo_id, version_id, fecha_plazo_normativo, orden,
              dictamen_resultado, dictamen_observaciones)
           VALUES ($1, $2, $3, CURRENT_DATE, 1, 'APROBADO_CON_CONDICION', 'corregir')`,
          [conv.id, c.protocoloId, c.v2Id],
        );
        const columnas = (
          await consulta<{ column_name: string }>(
            `SELECT column_name FROM information_schema.columns
              WHERE table_schema = 'evaluacion' AND table_name = 'sesiones'`,
          )
        ).map((f) => f.column_name);
        const columnaFecha = columnas.includes('date') ? '"date"' : 'fecha';
        const [sesion] = await consulta<{ id: number }>(
          `INSERT INTO evaluacion.sesiones (${columnaFecha}, convocatoria_id)
           VALUES (CURRENT_DATE, $1) RETURNING id`,
          [conv.id],
        );
        const [acta] = await consulta<{ id: number }>(
          `INSERT INTO evaluacion.actas (sesion_id) VALUES ($1) RETURNING id`,
          [sesion.id],
        );
        const estados: number[] = [];
        for (const quien of ['SEC', 'PRE']) {
          const res = await api()
            .post(`/api/evaluations/calls/minutes/${acta.id}/sign`)
            .set(auth(quien))
            .send({});
          estados.push(res.status);
        }
        return { c, estados };
      }

      it('firmar el acta legacy con «aprobado con condición» no crea otra versión sobre la v2.0 (triggerCorrectionFlow no se alcanza: ck_cp_dictamen_resultado)', async () => {
        const { c } = await firmarActaLegacy('viejas-acta');
        expect(await totalVersiones(c.protocoloId)).toBe(2);
        expect((await protocoloFila(c.protocoloId)).version_actual_id).toBe(
          c.v2Id,
        );
      }, 120_000);

      it.failing(
        'DT-08: firmar el acta legacy de una sesión con convocatoria no responde 500',
        async () => {
          const { estados } = await firmarActaLegacy('viejas-acta-500');
          expect(estados.every((e) => e < 500)).toBe(true);
        },
        120_000,
      );
    });

    describe('otros ataques', () => {
      it('reponer una versión ya activada responde 409 sin filas nuevas', async () => {
        const c = await cicloHasta('otros-reponer-activa', 'activa');
        const res = await reponer(c.protocoloId, 'EVO');
        expect([res.status, mensaje(res)]).toEqual([
          409,
          'La versión ya está activada y no admite reposición ni declaración.',
        ]);
        expect(await asignaciones(c.v2Id)).toHaveLength(3);
      }, 120_000);

      it('la misma v2.0 se puede agendar en dos convocatorias (comportamiento actual)', async () => {
        const c = await cicloHasta('otros-doble-agenda', 'activa');
        await vencerPlazo(c.v2Id);
        esperarEstado(await agendar([c.v2Id]), 201);
        esperarEstado(await agendar([c.v2Id]), 201);
        expect(await convocatoriasDe(c.v2Id)).toBe(2);
      }, 120_000);

      it.todo(
        'DT-07: a decidir si createMeeting debe rechazar una versión que ya está en el orden del día de otra convocatoria',
      );
    });
  });
});
