/**
 * TSK-015-N30 (spec-003; spec-001 RF-02 y RF-19; spec-002 RF-12): ciclo completo de la v1 con
 * llamadas HTTP reales, desde el registro del protocolo hasta la carta final.
 *
 * Parte A (camino feliz): registro de un protocolo de tesis con un co-investigador (la recepción se
 * inicia sola) → subida y envío → rechazo de un documento (M1) → corrección → validación y
 * recepción completa (10) → aceptación de tiempos → asignación por la Presidencia con Sociedad civil
 * y plazo → propuestas de riesgo con designación automática → plazo vencido (SQL) → createMeeting →
 * dictámenes → EVALUADO → carta «aprobado» sin v2. Variantes: discrepancia de riesgo con designación
 * en pleno, y carta «aprobado con condición» que crea la v2 (su ciclo lo cubre N28-8).
 *
 * Parte B (N30 adversarial): conflicto de interés, composición, orden incorrecto, repetición,
 * concurrencia, permisos, datos límite y rutas viejas. Un bug se documenta con `it.failing`
 * (comportamiento correcto esperado) y su id DT en `specs/003-flujo-mvp/deuda-tecnica.md`; lo que
 * está por decidir, con `it.todo` y una prueba que fija el comportamiento actual. No se corrige
 * código en esta tarea.
 *
 * El paso del tiempo se simula con SQL, como en N28-8: el plazo de evaluación vencido
 * (`fecha_limite_revision`) y la reunión realizada (`fecha_reunion`).
 *
 * Datos ZZ_TEST_N30_ en ceish_test_db. Residuos = 0. Correo, auditoría (AuditService),
 * almacenamiento y PDF de la agenda simulados, igual que en N28-8; además, el PDF de la constancia
 * de recepción. Las filas de auditoría que el servicio de evaluaciones escribe directamente se
 * borran en la limpieza.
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
import { PdfGeneratorService } from '../src/shared/utils/pdf-generator.service';
import { computeReviewDeadline } from '../src/modules/evaluations/domain/services/review-deadline';
import {
  EvaluatorProfile,
  toEvaluatorProfile,
} from '../src/shared/enums/evaluator-enums';
import {
  SP_PLAZO_REVISION_OFICIO,
  SystemParamsService,
} from '../src/modules/sistema/application/services/system-params.service';

const PREFIX = 'ZZ_TEST_N30_';
const EMAIL_DOMAIN = '@e2e-n30.test';
const CONVOCATORIA = 'ZZN30';
const NIVEL_INACTIVO = 'ZZN30_INACTIVO';
const EN_EVALUACION = 13;
const EVALUADO = 14;
const DISCREPANCIA = 16;
const APROBADO = 17;
const PDF = Buffer.from('%PDF-1.4\n% contenido de prueba\n%%EOF\n', 'latin1');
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
  es_asignado_anexo_10: boolean;
}

interface Requisito {
  id: number;
  codigo_requisito: string;
  estado: string;
  observaciones: string | null;
}

interface FilaProtocolo {
  estado_id: number | null;
  version_actual_id: number | null;
  nivel_riesgo_id: number | null;
  nivel_riesgo_confirmado: boolean | null;
}

type Etapa =
  | 'creado'
  | 'enviado'
  | 'completo'
  | 'aceptado'
  | 'asignado'
  | 'riesgo'
  | 'agendado'
  | 'evaluado';
const ORDEN_ETAPAS: Etapa[] = [
  'creado',
  'enviado',
  'completo',
  'aceptado',
  'asignado',
  'riesgo',
  'agendado',
  'evaluado',
];

interface OpcionesCiclo {
  /** Claves de los evaluadores asignados (por defecto EVA, EVB y EVS). */
  grupo?: string[];
  /** Usuario registrado como co-investigador en POST /protocols. */
  coInvestigador?: Usuario;
  /** consenso: EVA y EVB proponen el mismo nivel; discrepancia: niveles distintos. */
  riesgo?: 'consenso' | 'discrepancia';
  /** Dictamen de cada evaluador del grupo, en orden (1 aprobado, 2 con condición, 3 no aprobado). */
  dictamenes?: number[];
}

interface CicloV1 {
  protocoloId: number;
  v1Id: number;
  documentos: number[];
  convocatoriaId?: string;
}

describe('TSK-015-N30 — ciclo completo de la v1 (ceish_test_db)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let hash: string;
  let password: string;
  let secretaria: Usuario;
  let presidenta: Usuario;
  let investigador: Usuario;
  let investigador2: Usuario;
  const evaluadores: Record<string, Usuario> = {};
  /** Perfil de cada evaluador, con su valor de enumeración para la asignación. */
  const perfilDe: Record<string, { id: number; valor: EvaluatorProfile }> = {};
  let perfil1: { id: number; valor: EvaluatorProfile };
  let perfil2: { id: number; valor: EvaluatorProfile };
  let perfilSc: { id: number; valor: EvaluatorProfile };
  let tipoIo: number;
  let nivel1: number;
  let nivel2: number;
  let nivelInactivo: number;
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
  const es4xx = (res: request.Response): boolean =>
    res.status >= 400 && res.status < 500;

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
      // El servicio de evaluaciones escribe la auditoría del riesgo sin pasar por AuditService.
      `DELETE FROM sistema.audit_log WHERE usuario_id IN (${USUARIOS})`,
      `DELETE FROM sistema.audit_log
        WHERE tabla IN ('public.protocolos', 'evaluacion.propuestas_riesgo')
          AND registro_id::text IN (SELECT id::text FROM (${PROTOCOLOS}) p)`,
      `DELETE FROM evaluacion.propuestas_riesgo WHERE asignacion_id IN (${ASIGNACIONES})`,
      `DELETE FROM evaluacion.evaluacion_criterio WHERE evaluacion_id IN (${EVALUACIONES})`,
      `DELETE FROM evaluacion.evaluacion_respuestas_detalles WHERE evaluacion_id IN (${EVALUACIONES})`,
      `DELETE FROM evaluacion.evaluaciones WHERE asignacion_id IN (${ASIGNACIONES})`,
      `DELETE FROM evaluacion.herencia_evaluadores WHERE version_id IN (${VERSIONES})`,
      `DELETE FROM evaluacion.asignacion_historial
        WHERE asignacion_anterior_id IN (${ASIGNACIONES}) OR asignacion_nueva_id IN (${ASIGNACIONES})`,
      `DELETE FROM evaluacion.asignaciones_evaluacion WHERE version_id IN (${VERSIONES})`,
      `DELETE FROM public.protocolo_investigadores WHERE protocolo_id IN (${PROTOCOLOS})`,
      `DELETE FROM public.protocolo_instituciones WHERE protocolo_id IN (${PROTOCOLOS})`,
      `UPDATE public.protocolos SET version_actual_id = NULL WHERE starts_with(titulo, '${PREFIX}')`,
      `DELETE FROM public.protocolo_requisitos WHERE protocolo_id IN (${PROTOCOLOS})`,
      `DELETE FROM public.versiones_protocolo WHERE protocolo_id IN (${PROTOCOLOS})`,
      `DELETE FROM public.protocolos WHERE starts_with(titulo, '${PREFIX}')`,
      `DELETE FROM catalogos.niveles_riesgo WHERE codigo = '${NIVEL_INACTIVO}'`,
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
            + (SELECT count(*) FROM catalogos.niveles_riesgo WHERE codigo = '${NIVEL_INACTIVO}')::int
            + (SELECT count(*) FROM evaluacion.convocatorias WHERE starts_with(numero_convocatoria, '${CONVOCATORIA}'))::int
            + (SELECT count(*) FROM evaluacion.convocatoria_protocolos
                WHERE protocolo_id = ANY($1::int[]) OR version_id = ANY($2::int[]))::int
            + (SELECT count(*) FROM evaluacion.asignaciones_evaluacion WHERE version_id = ANY($2::int[]))::int
            + (SELECT count(*) FROM recepcion.documentos WHERE protocolo_id = ANY($1::int[]))::int
            + (SELECT count(*) FROM recepcion.recepciones WHERE version_id = ANY($2::int[]))::int
            + (SELECT count(*) FROM public.protocolo_requisitos WHERE protocolo_id = ANY($1::int[]))::int
            + (SELECT count(*) FROM public.protocolo_investigadores WHERE protocolo_id = ANY($1::int[]))::int
            + (SELECT count(*) FROM resolucion.cartas_firmadas WHERE protocolo_id = ANY($1::int[]))::int
            + (SELECT count(*) FROM resolucion.resoluciones WHERE protocolo_id = ANY($1::int[]))::int
            + (SELECT count(*) FROM sistema.audit_log
                WHERE tabla IN ('public.protocolos', 'evaluacion.propuestas_riesgo')
                  AND registro_id::text = ANY($1::int[]::text[]))::int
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
      [`ZZN30${clave}`.slice(0, 20), nombre, email, hash],
    );
    await agregarRol(row.id, rol);
    return { id: row.id, email, nombre };
  }

  const agregarRol = (usuarioId: number, rol: string) =>
    ds.query(
      `INSERT INTO catalogos.usuarios_roles (usuario_id, rol_id)
       SELECT $1, id FROM catalogos.roles WHERE codigo = $2`,
      [usuarioId, rol],
    );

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

  /** Tipo de documento del catálogo que no es anexo de carta (para la solicitud M2). */
  async function tipoDocumentoLibre(protocoloId: number): Promise<number> {
    const [fila] = await consulta<{ id: number }>(
      `SELECT id FROM catalogos.tipos_documento
        WHERE eliminado_en IS NULL AND codigo_anexo IS NOT NULL
          AND codigo_anexo <> ALL($1::text[])
          AND codigo_anexo NOT IN (SELECT codigo_requisito FROM public.protocolo_requisitos
                                    WHERE protocolo_id = $2)
        ORDER BY id LIMIT 1`,
      [ANEXOS_CARTA, protocoloId],
    );
    if (!fila) throw new Error('ABORT: catálogo sin tipo de documento libre.');
    return fila.id;
  }

  // ─── Lecturas ────────────────────────────────────────────────────────────────────────────────

  async function versionV1(protocoloId: number): Promise<number> {
    const [v] = await consulta<{ id: number }>(
      `SELECT id FROM public.versiones_protocolo WHERE protocolo_id = $1 AND numero_version = 1`,
      [protocoloId],
    );
    return v.id;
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
      `SELECT id, evaluador_id, estado_id, fecha_limite_revision, es_asignado_anexo_10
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
      `SELECT id, codigo_requisito, estado::text AS estado, observaciones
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

  async function protocoloFila(protocoloId: number): Promise<FilaProtocolo> {
    const [p] = await consulta<FilaProtocolo>(
      `SELECT estado_id, version_actual_id, nivel_riesgo_id, nivel_riesgo_confirmado
         FROM public.protocolos WHERE id = $1`,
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

  async function contarPropuestas(asignacionId: number): Promise<number> {
    const [r] = await consulta<{ c: number }>(
      `SELECT count(*)::int AS c FROM evaluacion.propuestas_riesgo WHERE asignacion_id = $1`,
      [asignacionId],
    );
    return r.c;
  }

  async function convocatoriasDe(versionId: number): Promise<number> {
    const [r] = await consulta<{ c: number }>(
      `SELECT count(*)::int AS c FROM evaluacion.convocatoria_protocolos WHERE version_id = $1`,
      [versionId],
    );
    return r.c;
  }

  async function auditoria(
    protocoloId: number,
    accion: string,
  ): Promise<number> {
    const [r] = await consulta<{ c: number }>(
      `SELECT count(*)::int AS c FROM sistema.audit_log
        WHERE accion = $2 AND registro_id::text = $1::text`,
      [protocoloId, accion],
    );
    return r.c;
  }

  async function resoluciones(protocoloId: number): Promise<number> {
    const [r] = await consulta<{ c: number }>(
      `SELECT count(*)::int AS c FROM resolucion.resoluciones WHERE protocolo_id = $1`,
      [protocoloId],
    );
    return r.c;
  }

  // ─── Acciones HTTP ───────────────────────────────────────────────────────────────────────────

  const tituloDe = (nombre: string): string =>
    `${PREFIX}${nombre} estudio de prueba del ciclo de la versión 1`;

  function cuerpoProtocolo(
    nombre: string,
    opciones: { tesis?: boolean; coInvestigador?: Usuario } = {},
  ): Record<string, unknown> {
    const investigators = opciones.coInvestigador
      ? [
          {
            fullName: opciones.coInvestigador.nombre,
            identification: `ZZN30-${opciones.coInvestigador.id}`,
            position: 'Docente',
            institution: 'Institución de prueba',
            email: opciones.coInvestigador.email,
            phone: '0000000000',
            education: 'Maestría',
            role: 'CO_INVESTIGADOR',
            userId: opciones.coInvestigador.id,
          },
        ]
      : [];
    return {
      title: tituloDe(nombre),
      studyTypeId: tipoIo,
      isThesis: opciones.tesis ?? false,
      isAffidavitAccepted: true,
      investigators,
      institutions: [],
    };
  }

  const registrar = (cuerpo: Record<string, unknown>, quien = 'INV') =>
    api().post('/api/protocols').set(auth(quien)).send(cuerpo);

  async function protocoloPorTitulo(nombre: string): Promise<number[]> {
    return (
      await consulta<{ id: number }>(
        `SELECT id FROM public.protocolos WHERE titulo = $1 ORDER BY id`,
        [tituloDe(nombre)],
      )
    ).map((p) => p.id);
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
        path: `protocols/${protocoloId}/requirements/${randomUUID()}/documento.pdf`,
        pageCount: 2,
        ...cuerpo,
      });

  const enviar = (protocoloId: number, quien = 'INV') =>
    api()
      .post(`/api/protocols/${protocoloId}/submit`)
      .set(auth(quien))
      .send({});

  const validar = (
    documentoId: number,
    quien = 'SEC',
    statusId = 1,
    observations?: string,
  ) =>
    api()
      .post(`/api/reception/document/${documentoId}/validate`)
      .set(auth(quien))
      .send({ statusId, pageCount: 2, observations });

  const finalizar = (protocoloId: number, quien = 'SEC') =>
    api()
      .post(`/api/reception/protocol/${protocoloId}/finalize`)
      .set(auth(quien))
      .send({});

  const aceptarTiempos = (protocoloId: number, quien = 'INV') =>
    api()
      .post(`/api/protocols/${protocoloId}/accept-timeline`)
      .set(auth(quien))
      .send({});

  const evaluadoresDe = (claves: string[], perfiles?: EvaluatorProfile[]) =>
    claves.map((clave, i) => ({
      evaluatorId: evaluadores[clave].id,
      profile: perfiles?.[i] ?? perfilDe[clave].valor,
    }));

  const asignar = (
    protocoloId: number,
    evaluators: Array<{ evaluatorId: number; profile: EvaluatorProfile }>,
    quien = 'PRE',
    extra: Record<string, unknown> = {},
  ) =>
    api()
      .post('/api/evaluations/assign')
      .set(auth(quien))
      .send({
        protocolId: protocoloId,
        reviewType: 'PLENO',
        evaluators,
        ...extra,
      });

  const asignarLegacy = (
    protocoloId: number,
    evaluators: Array<{ evaluatorId: number; profile: EvaluatorProfile }>,
    quien = 'PRE',
  ) =>
    api()
      .post(`/api/evaluations/protocols/${protocoloId}/assign-peer-evaluators`)
      .set(auth(quien))
      .send({ reviewType: 'PLENO', evaluators });

  const proponerRiesgo = (
    quien: string,
    asignacionId: number,
    protocoloId: number,
    riskLevelId: number,
  ) =>
    api()
      .post(`/api/evaluations/peer-assignments/${asignacionId}/submit-risk`)
      .set(auth(quien))
      .send({
        riskLevelId,
        observations: `${PREFIX}propuesta`,
        reportPath: `protocols/${protocoloId}/docEvaluacion/${randomUUID()}.pdf`,
      });

  const designarPleno = (
    protocoloId: number,
    riskLevelId: number,
    meetingId: string,
    quien = 'SEC',
  ) =>
    api()
      .patch(`/api/evaluations/protocols/${protocoloId}/risk-level`)
      .set(auth(quien))
      .send({ riskLevelId, meetingId });

  /** Fecha de reunión futura distinta en cada llamada (createMeeting exige reunión futura). */
  let diasReunion = 40;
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

  const dictaminar = (
    quien: string,
    asignacionId: number,
    protocoloId: number,
    resultado = 1,
  ) =>
    api()
      .post('/api/evaluations/submit')
      .set(auth(quien))
      .send({
        assignmentId: asignacionId,
        result: resultado,
        observations: `${PREFIX}dictamen`,
        reportPath: `protocols/${protocoloId}/docEvaluacion/${randomUUID()}.pdf`,
        annex10: { resultado: 'APROBADO' },
      });

  /** Simula el paso del tiempo: el plazo de evaluación de las filas activas ya venció. */
  const vencerPlazo = (versionId: number) =>
    ds.query(
      `UPDATE evaluacion.asignaciones_evaluacion
          SET fecha_limite_revision = now() - interval '2 days'
        WHERE version_id = $1 AND estado_id IN (6, 7)`,
      [versionId],
    );

  /** Simula que la reunión de la convocatoria ya se realizó. */
  const realizarReunion = (convocatoriaId: string) =>
    ds.query(
      `UPDATE evaluacion.convocatorias SET fecha_reunion = now() - interval '1 hour' WHERE id = $1`,
      [convocatoriaId],
    );

  async function filaConvocatoria(
    versionId: number,
  ): Promise<{ id: string; convocatoria_id: string }> {
    const [cp] = await consulta<{ id: string; convocatoria_id: string }>(
      `SELECT id, convocatoria_id FROM evaluacion.convocatoria_protocolos
        WHERE version_id = $1 ORDER BY creado_en DESC NULLS LAST LIMIT 1`,
      [versionId],
    );
    return cp;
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

  /** Sube un documento por cada fila del checklist de la v1; el primero, el co-investigador si hay. */
  async function subirChecklist(
    protocoloId: number,
    v1Id: number,
    quienes: string[] = ['INV'],
  ): Promise<number[]> {
    const ids: number[] = [];
    for (const [i, fila] of (await requisitos(v1Id)).entries()) {
      const res = await subir(quienes[i % quienes.length], protocoloId, {
        requirementId: fila.id,
      });
      esperarEstado(res, 201);
      ids.push(datos<{ id: number }>(res).id);
    }
    return ids;
  }

  /**
   * Lleva un protocolo nuevo hasta la etapa pedida, todo por HTTP: registro → subida y envío →
   * validación y recepción completa → aceptación de tiempos → asignación → propuestas de riesgo →
   * plazo vencido y createMeeting → dictámenes.
   */
  async function cicloV1Hasta(
    nombre: string,
    etapa: Etapa,
    opciones: OpcionesCiclo = {},
  ): Promise<CicloV1> {
    contador++;
    const nombreUnico = `${nombre}-${contador}`;
    const grupo = opciones.grupo ?? ['EVA', 'EVB', 'EVS'];
    const hasta = ORDEN_ETAPAS.indexOf(etapa);
    esperarEstado(
      await registrar(
        cuerpoProtocolo(nombreUnico, {
          coInvestigador: opciones.coInvestigador,
        }),
      ),
      201,
    );
    const [protocoloId] = await protocoloPorTitulo(nombreUnico);
    const v1Id = await versionV1(protocoloId);
    const ciclo: CicloV1 = { protocoloId, v1Id, documentos: [] };
    if (hasta >= ORDEN_ETAPAS.indexOf('enviado')) {
      ciclo.documentos = await subirChecklist(protocoloId, v1Id);
      esperarEstado(await enviar(protocoloId), 201);
    }
    if (hasta >= ORDEN_ETAPAS.indexOf('completo')) {
      for (const documentoId of ciclo.documentos) {
        esperarEstado(await validar(documentoId), 201);
      }
      esperarEstado(await finalizar(protocoloId), 201);
    }
    if (hasta >= ORDEN_ETAPAS.indexOf('aceptado')) {
      esperarEstado(await aceptarTiempos(protocoloId), 201);
    }
    if (hasta >= ORDEN_ETAPAS.indexOf('asignado')) {
      esperarEstado(await asignar(protocoloId, evaluadoresDe(grupo)), 201);
    }
    if (hasta >= ORDEN_ETAPAS.indexOf('riesgo') && opciones.riesgo) {
      const pares = grupo.filter(
        (clave) => perfilDe[clave].valor !== EvaluatorProfile.SOCIEDAD_CIVIL,
      );
      for (const [i, clave] of pares.entries()) {
        const nivel =
          opciones.riesgo === 'discrepancia' && i === pares.length - 1
            ? nivel2
            : nivel1;
        const { id } = await asignacionDe(v1Id, clave);
        esperarEstado(await proponerRiesgo(clave, id, protocoloId, nivel), 201);
      }
    }
    if (hasta >= ORDEN_ETAPAS.indexOf('agendado')) {
      await vencerPlazo(v1Id);
      const res = await agendar([v1Id]);
      esperarEstado(res, 201);
      ciclo.convocatoriaId = (await filaConvocatoria(v1Id)).convocatoria_id;
    }
    if (hasta >= ORDEN_ETAPAS.indexOf('evaluado')) {
      for (const [i, clave] of grupo.entries()) {
        const { id } = await asignacionDe(v1Id, clave);
        esperarEstado(
          await dictaminar(
            clave,
            id,
            protocoloId,
            opciones.dictamenes?.[i] ?? 1,
          ),
          201,
        );
      }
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
    // La constancia de recepción se genera con pdfmake (unos 12 s y recursos externos): se simula.
    jest
      .spyOn(PdfGeneratorService.prototype, 'generateReceptionCertificate')
      .mockResolvedValue(PDF);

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

    const [io] = await consulta<{ id: number }>(
      `SELECT id FROM catalogos.tipos_estudio WHERE codigo = 'IO'`,
    );
    if (!io) throw new Error('ABORT: catálogo sin tipo de estudio IO.');
    tipoIo = io.id;

    const niveles = await consulta<{ id: number }>(
      `SELECT id FROM catalogos.niveles_riesgo WHERE activo = true ORDER BY id`,
    );
    if (niveles.length < 2) {
      throw new Error(
        'ABORT: el catálogo necesita dos niveles de riesgo activos.',
      );
    }
    [{ id: nivel1 }, { id: nivel2 }] = niveles;
    const [inactivo] = await consulta<{ id: number }>(
      `INSERT INTO catalogos.niveles_riesgo (codigo, nombre, tipo_revision, activo)
       VALUES ($1, $2, 'PLENO', false) RETURNING id`,
      [NIVEL_INACTIVO, `${PREFIX}nivel inactivo`],
    );
    nivelInactivo = inactivo.id;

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

    await evaluador('EVA', perfil1);
    await evaluador('EVB', perfil2);
    await evaluador('EVS', perfilSc);
    await evaluador('EVT', perfilSc); // segunda Sociedad civil
    await evaluador('EVO', perfil1); // evaluador ajeno a los protocolos
    await evaluador('EVI', perfil2); // se desactiva en una prueba
    // Co-investigador que además es evaluador (conflicto de interés crítico).
    await evaluador('COI', perfil1);
    await agregarRol(evaluadores.COI.id, 'INVESTIGADOR');

    await login('SEC', secretaria);
    await login('PRE', presidenta);
    await login('INV', investigador);
    await login('INV2', investigador2);
    for (const clave of ['EVA', 'EVB', 'EVS', 'EVO', 'COI']) {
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
      // Los avisos fire-and-forget de createMeeting y del riesgo no deben escribir después de la limpieza.
      await new Promise((resolve) => setTimeout(resolve, 500));
      await cleanup();
      const residuos = await contarResiduos(protocolos, versiones);
      if (residuos !== 0) {
        throw new Error(`Residuos ${PREFIX}: ${residuos}`);
      }
    }
    await app?.close();
    jest.restoreAllMocks();
  });

  // ───────────────────────────────────────────────────────────────────────────────────────────
  // Parte A — camino feliz
  // ───────────────────────────────────────────────────────────────────────────────────────────

  describe('Parte A — camino feliz: registro → recepción con M1 → asignación → riesgo → reunión → dictámenes → carta', () => {
    let protocoloId: number;
    let v1Id: number;
    let documentos: number[] = [];
    let rechazado: Requisito;
    let ahoraBase: Date;
    let plazo: number;
    let convocatoriaId: string;

    it('1. el investigador registra un protocolo de tesis con un co-investigador y la recepción se inicia sola', async () => {
      const res = await registrar(
        cuerpoProtocolo('feliz', {
          tesis: true,
          coInvestigador: evaluadores.COI,
        }),
      );
      expect(res.status).toBe(201);
      [protocoloId] = await protocoloPorTitulo('feliz');
      v1Id = await versionV1(protocoloId);

      expect((await protocoloFila(protocoloId)).version_actual_id).toBe(v1Id);
      expect(await estadoRecepcion(v1Id)).toBe(9);
      const codigos = (await requisitos(v1Id)).map((r) => r.codigo_requisito);
      expect(codigos).toEqual(
        expect.arrayContaining(['TESIS_ANTIPLAGIO', 'TESIS_OFICIO_TUTOR']),
      );
      expect(
        (await requisitos(v1Id)).every((r) => r.estado === 'NO_PRESENTADO'),
      ).toBe(true);
      const equipo = await consulta<{ usuario_id: number; rol: string }>(
        `SELECT usuario_id, rol::text AS rol FROM public.protocolo_investigadores
          WHERE protocolo_id = $1 ORDER BY usuario_id`,
        [protocoloId],
      );
      expect(equipo).toEqual(
        expect.arrayContaining([
          { usuario_id: investigador.id, rol: 'PRINCIPAL' },
          { usuario_id: evaluadores.COI.id, rol: 'CO_INVESTIGADOR' },
        ]),
      );
    });

    it('2. el investigador principal sube los documentos de la v1 y envía (recepción en 15)', async () => {
      documentos = await subirChecklist(protocoloId, v1Id);
      expect(documentos.length).toBeGreaterThan(2);
      expect(
        (await requisitos(v1Id)).every((r) => r.estado === 'PRESENTADO'),
      ).toBe(true);

      const envio = await enviar(protocoloId);
      expect(envio.status).toBe(201);
      expect(await estadoRecepcion(v1Id)).toBe(15);
    });

    it('3. M1: la Secretaría rechaza un documento y finaliza; la recepción queda incompleta (11) y se avisa al investigador', async () => {
      const [primero, ...resto] = documentos;
      const rechazo = await validar(
        primero,
        'SEC',
        2,
        `${PREFIX}corregir el documento`,
      );
      expect(rechazo.status).toBe(201);
      for (const documentoId of resto) {
        esperarEstado(await validar(documentoId), 201);
      }
      [rechazado] = (await requisitos(v1Id)).filter(
        (r) => r.estado === 'RECHAZADO',
      );
      expect(rechazado.observaciones).toBe(`${PREFIX}corregir el documento`);

      limpiarCorreos();
      const res = await finalizar(protocoloId);
      expect(res.status).toBe(201);
      expect(datos<{ status: string }>(res).status).toBe('INCOMPLETO');
      expect(await estadoRecepcion(v1Id)).toBe(11);
      expect(correo.sendReceptionIncomplete).toHaveBeenCalledTimes(1);
      expect(correo.sendReceptionComplete).not.toHaveBeenCalled();
    }, 60_000);

    it('4. el investigador corrige el documento rechazado y reenvía desde 11', async () => {
      const res = await subir('INV', protocoloId, {
        requirementId: rechazado.id,
      });
      expect(res.status).toBe(201);
      documentos.push(datos<{ id: number }>(res).id);
      expect(
        (await requisitos(v1Id)).find((r) => r.id === rechazado.id)?.estado,
      ).toBe('PRESENTADO');
      const envio = await enviar(protocoloId);
      expect(envio.status).toBe(201);
      expect(await estadoRecepcion(v1Id)).toBe(15);
    });

    it('5. la Secretaría valida el corregido, consulta el detalle y finaliza: la recepción queda en 10 con código CEISH', async () => {
      esperarEstado(await validar(documentos[documentos.length - 1]), 201);
      expect(
        (await requisitos(v1Id)).every((r) => r.estado === 'APROBADO'),
      ).toBe(true);
      const detalle = await api()
        .get(`/api/reception/protocol/${protocoloId}/validation-detail`)
        .set(auth('SEC'));
      expect(detalle.status).toBe(200);

      limpiarCorreos();
      const res = await finalizar(protocoloId);
      expect(res.status).toBe(201);
      expect(datos<{ status: string }>(res).status).toBe('COMPLETO');
      expect(await estadoRecepcion(v1Id)).toBe(10);
      expect(correo.sendReceptionComplete).toHaveBeenCalledTimes(1);
      const [p] = await consulta<{ codigo_ceish: string | null }>(
        `SELECT codigo_ceish FROM public.protocolos WHERE id = $1`,
        [protocoloId],
      );
      expect(p.codigo_ceish).toEqual(expect.any(String));
      expect(await totalVersiones(protocoloId)).toBe(1);
    }, 60_000);

    it('6. el investigador acepta los tiempos y la Presidenta asigna evaluadores con Sociedad civil: quedan en 6 con plazo y Anexo 10 salvo Sociedad civil', async () => {
      expect((await aceptarTiempos(protocoloId)).status).toBe(201);
      plazo = app
        .get(SystemParamsService, { strict: false })
        .get(SP_PLAZO_REVISION_OFICIO);
      limpiarCorreos();
      const res = await asignar(
        protocoloId,
        evaluadoresDe(['EVA', 'EVB', 'EVS']),
      );
      expect(res.status).toBe(201);
      const filas = await asignaciones(v1Id);
      expect(filas).toHaveLength(3);
      const [{ fecha }] = await consulta<{ fecha: Date }>(
        `SELECT fecha_asignacion AS fecha FROM evaluacion.asignaciones_evaluacion
          WHERE version_id = $1 LIMIT 1`,
        [v1Id],
      );
      ahoraBase = fecha;
      const esperado = computeReviewDeadline(ahoraBase, plazo);
      for (const fila of filas) {
        expect(fila.estado_id).toBe(6);
        expect(fila.fecha_limite_revision).toEqual(esperado);
        expect(fila.es_asignado_anexo_10).toBe(
          fila.evaluador_id !== evaluadores.EVS.id,
        );
      }
      // El oficio sale después del commit (fire-and-forget).
      await new Promise((resolve) => setTimeout(resolve, 300));
      for (const clave of ['EVA', 'EVB', 'EVS']) {
        expect(
          correosA(evaluadores[clave].email).length,
        ).toBeGreaterThanOrEqual(1);
      }
    }, 60_000);

    it('7. los dos pares de Anexo 10 proponen el mismo nivel: el riesgo queda designado y el protocolo en evaluación (13)', async () => {
      const { id: a } = await asignacionDe(v1Id, 'EVA');
      const { id: b } = await asignacionDe(v1Id, 'EVB');
      const primera = await proponerRiesgo('EVA', a, protocoloId, nivel1);
      expect(primera.status).toBe(201);
      expect(
        (await protocoloFila(protocoloId)).nivel_riesgo_confirmado,
      ).not.toBe(true);
      const segunda = await proponerRiesgo('EVB', b, protocoloId, nivel1);
      expect(segunda.status).toBe(201);
      expect(await protocoloFila(protocoloId)).toMatchObject({
        estado_id: EN_EVALUACION,
        nivel_riesgo_id: nivel1,
        nivel_riesgo_confirmado: true,
      });
      expect(await auditoria(protocoloId, 'RISK_LEVEL_AUTO_DESIGNATED')).toBe(
        1,
      );
    });

    it('8. vence el plazo y createMeeting agenda la v1', async () => {
      await vencerPlazo(v1Id);
      const res = await agendar([v1Id]);
      esperarEstado(res, 201);
      convocatoriaId = (await filaConvocatoria(v1Id)).convocatoria_id;
      expect(await convocatoriasDe(v1Id)).toBe(1);
    }, 60_000);

    it('9. dictámenes: el protocolo pasa a EVALUADO (14) solo con el último', async () => {
      for (const [i, clave] of ['EVA', 'EVB', 'EVS'].entries()) {
        const { id } = await asignacionDe(v1Id, clave);
        const res = await dictaminar(clave, id, protocoloId);
        expect(res.status).toBe(201);
        expect((await protocoloFila(protocoloId)).estado_id).toBe(
          i < 2 ? EN_EVALUACION : EVALUADO,
        );
      }
      expect(await estadosPorClave(v1Id)).toEqual([
        ['EVA', 7],
        ['EVB', 7],
        ['EVS', 7],
      ]);
      const completitud = await api()
        .get(`/api/evaluations/completion-status/${protocoloId}`)
        .set(auth('SEC'));
      expect(
        datos<{ isCompletion100Percent: boolean }>(completitud),
      ).toMatchObject({ isCompletion100Percent: true });
    }, 60_000);

    it('10. con la reunión realizada, la carta «aprobado» (Anexo 13) aprueba la v1 sin crear otra versión', async () => {
      const cp = await filaConvocatoria(v1Id);
      expect(cp.convocatoria_id).toBe(convocatoriaId);
      await realizarReunion(convocatoriaId);
      const { subida, clave } = await prepararCarta(convocatoriaId, cp.id);
      esperarEstado(subida, 201);
      expect(datos<{ anexoCodigo: string }>(subida).anexoCodigo).toBe(
        'ANEXO_13',
      );
      const res = await registrarCarta(convocatoriaId, cp.id, {
        claveArchivo: clave,
      });
      expect(res.status).toBe(201);
      expect(datos<{ resultado: string }>(res).resultado).toBe(
        'APROBADO_DEFINITIVO',
      );
      expect(await totalVersiones(protocoloId)).toBe(1);
      expect(await protocoloFila(protocoloId)).toMatchObject({
        estado_id: APROBADO,
        version_actual_id: v1Id,
      });
    }, 60_000);
  });

  describe('Parte A — variante: discrepancia de riesgo → DISCREPANCIA_RIESGO → designación en pleno', () => {
    let c: CicloV1;

    beforeAll(async () => {
      c = await cicloV1Hasta('discrepancia', 'agendado', {
        riesgo: 'discrepancia',
      });
    }, 120_000);

    it('las propuestas distintas dejan el protocolo en DISCREPANCIA_RIESGO (16), sin riesgo designado, y avisan a la Secretaría', async () => {
      expect(await protocoloFila(c.protocoloId)).toMatchObject({
        estado_id: DISCREPANCIA,
        nivel_riesgo_confirmado: false,
      });
      expect(await auditoria(c.protocoloId, 'RISK_LEVEL_DISCREPANCY')).toBe(1);
      const [vigentes] = await consulta<{ c: number }>(
        `SELECT count(*)::int AS c FROM evaluacion.propuestas_riesgo
          WHERE es_vigente = true AND asignacion_id IN
            (SELECT id FROM evaluacion.asignaciones_evaluacion WHERE version_id = $1)`,
        [c.v1Id],
      );
      expect(vigentes.c).toBe(0);
    });

    it('antes del día de la reunión la designación en pleno responde 409', async () => {
      const res = await designarPleno(
        c.protocoloId,
        nivel2,
        c.convocatoriaId as string,
      );
      expect(res.status).toBe(409);
      expect((await protocoloFila(c.protocoloId)).estado_id).toBe(DISCREPANCIA);
    });

    it('con la reunión realizada, la Secretaría designa el nivel en pleno: riesgo designado y protocolo en evaluación', async () => {
      await realizarReunion(c.convocatoriaId as string);
      const res = await designarPleno(
        c.protocoloId,
        nivel2,
        c.convocatoriaId as string,
      );
      expect(res.status).toBe(200);
      expect(await protocoloFila(c.protocoloId)).toMatchObject({
        estado_id: EN_EVALUACION,
        nivel_riesgo_id: nivel2,
        nivel_riesgo_confirmado: true,
      });
      expect(
        await auditoria(c.protocoloId, 'RISK_LEVEL_PLENO_DESIGNATED'),
      ).toBe(1);
    });
  });

  describe('Parte A — variante: carta «aprobado con condición» crea la v2', () => {
    it('un dictamen con condición da APROBADO_CON_CONDICION y la carta crea la v2 (su ciclo lo cubre N28-8)', async () => {
      const c = await cicloV1Hasta('condicion', 'evaluado', {
        riesgo: 'consenso',
        dictamenes: [2, 1, 1],
      });
      expect((await protocoloFila(c.protocoloId)).estado_id).toBe(EVALUADO);
      await realizarReunion(c.convocatoriaId as string);
      const cp = await filaConvocatoria(c.v1Id);
      const { subida, clave } = await prepararCarta(
        c.convocatoriaId as string,
        cp.id,
      );
      esperarEstado(subida, 201);
      expect(datos<{ anexoCodigo: string }>(subida).anexoCodigo).toBe(
        'ANEXO_15',
      );
      const res = await registrarCarta(c.convocatoriaId as string, cp.id, {
        claveArchivo: clave,
        solicitudes: [
          {
            tipo: 'AGREGAR',
            tipoDocumentoId: await tipoDocumentoLibre(c.protocoloId),
          },
        ],
      });
      expect(res.status).toBe(201);
      expect(datos<{ resultado: string }>(res).resultado).toBe(
        'APROBADO_CON_CONDICION',
      );
      expect(await totalVersiones(c.protocoloId)).toBe(2);
      const [v2] = await consulta<{ id: number }>(
        `SELECT id FROM public.versiones_protocolo WHERE protocolo_id = $1 AND numero_version = 2`,
        [c.protocoloId],
      );
      expect((await protocoloFila(c.protocoloId)).version_actual_id).toBe(
        v2.id,
      );
      expect(await estadoRecepcion(v2.id)).toBe(9);
    }, 180_000);
  });

  // ───────────────────────────────────────────────────────────────────────────────────────────
  // Parte B — N30 adversarial
  // ───────────────────────────────────────────────────────────────────────────────────────────

  describe('N30 adversarial', () => {
    describe('conflicto de interés', () => {
      // TSK-015-DT14 (RF-14.16): antes `it.failing` (201 y 2 asignaciones).
      it('DT-14: asignar como evaluador al co-investigador del mismo protocolo responde 409 sin crear asignaciones', async () => {
        const c = await cicloV1Hasta('coi', 'aceptado', {
          coInvestigador: evaluadores.COI,
        });
        const res = await asignar(c.protocoloId, evaluadoresDe(['COI', 'EVS']));
        expect({
          estado: res.status,
          mensaje: mensaje(res),
          asignaciones: (await asignaciones(c.v1Id)).length,
        }).toEqual({
          estado: 409,
          mensaje: `El evaluador con ID ${evaluadores.COI.id} forma parte del equipo investigador del protocolo.`,
          asignaciones: 0,
        });
      }, 120_000);

      it('DT-14: la vía vieja assign-peer-evaluators también responde 409 sin crear asignaciones', async () => {
        const c = await cicloV1Hasta('coi-legacy', 'aceptado', {
          coInvestigador: evaluadores.COI,
        });
        const res = await asignarLegacy(
          c.protocoloId,
          evaluadoresDe(['COI', 'EVS']),
        );
        expect({
          estado: res.status,
          mensaje: mensaje(res),
          asignaciones: (await asignaciones(c.v1Id)).length,
        }).toEqual({
          estado: 409,
          mensaje: `El evaluador con ID ${evaluadores.COI.id} forma parte del equipo investigador del protocolo.`,
          asignaciones: 0,
        });
      }, 120_000);

      // TSK-015-DT20 (RF-14.16): la reasignación aplica la misma regla al reemplazante.
      const reasignarA = async (
        nombre: string,
        reemplazanteId: number,
        opciones: OpcionesCiclo = {},
      ) => {
        const c = await cicloV1Hasta(nombre, 'asignado', opciones);
        const antes = await asignaciones(c.v1Id);
        const saliente = antes.find(
          (a) => a.evaluador_id === evaluadores.EVA.id,
        );
        if (!saliente) throw new Error('Sin la asignación de EVA');
        const res = await api()
          .post('/api/evaluations/reassign')
          .set(auth('SEC'))
          .send({
            currentAssignmentId: saliente.id,
            replacementEvaluatorId: reemplazanteId,
            replacementEvaluatorProfile: perfilDe.EVA.valor,
            reason: 'CONFLICTO_INTERES',
            reasonDescription: `${PREFIX}DT-20`,
          });
        const [historial] = await consulta<{ n: number }>(
          `SELECT count(*)::int AS n FROM evaluacion.asignacion_historial
            WHERE asignacion_anterior_id = $1`,
          [saliente.id],
        );
        return {
          estado: res.status,
          mensaje: mensaje(res),
          asignacionesSinCambio:
            JSON.stringify(await asignaciones(c.v1Id)) ===
            JSON.stringify(antes),
          historial: historial.n,
        };
      };

      it('DT-20: reasignar proponiendo al co-investigador del mismo protocolo responde 409 sin asignación nueva ni historial', async () => {
        expect(
          await reasignarA('reasig-coi', evaluadores.COI.id, {
            coInvestigador: evaluadores.COI,
          }),
        ).toEqual({
          estado: 409,
          mensaje: `El evaluador con ID ${evaluadores.COI.id} forma parte del equipo investigador del protocolo.`,
          asignacionesSinCambio: true,
          historial: 0,
        });
      }, 120_000);

      it('DT-20: reasignar proponiendo al investigador principal responde 409 sin asignación nueva ni historial', async () => {
        expect(await reasignarA('reasig-ip', investigador.id)).toEqual({
          estado: 409,
          mensaje: `El evaluador con ID ${investigador.id} forma parte del equipo investigador del protocolo.`,
          asignacionesSinCambio: true,
          historial: 0,
        });
      }, 120_000);
    });

    describe('composición', () => {
      let c: CicloV1;

      beforeAll(async () => {
        c = await cicloV1Hasta('composicion', 'aceptado');
      }, 120_000);

      it('solo Sociedad civil, sin Sociedad civil, un solo evaluador o repetidos: 400 y sin asignaciones', async () => {
        const casos = [
          evaluadoresDe(['EVS', 'EVT']),
          evaluadoresDe(['EVA', 'EVB']),
          evaluadoresDe(['EVS']),
          [...evaluadoresDe(['EVA']), ...evaluadoresDe(['EVA', 'EVS'])],
        ];
        const estados: number[] = [];
        for (const evaluators of casos) {
          estados.push((await asignar(c.protocoloId, evaluators)).status);
        }
        expect(estados).toEqual([400, 400, 400, 400]);
        expect(await asignaciones(c.v1Id)).toHaveLength(0);
      });

      it('la vía vieja assign-peer-evaluators aplica las mismas reglas de composición (400)', async () => {
        const estados: number[] = [];
        for (const evaluators of [
          evaluadoresDe(['EVS', 'EVT']),
          evaluadoresDe(['EVA', 'EVB']),
          evaluadoresDe(['EVS']),
          [...evaluadoresDe(['EVA']), ...evaluadoresDe(['EVA', 'EVS'])],
        ]) {
          estados.push((await asignarLegacy(c.protocoloId, evaluators)).status);
        }
        expect(estados).toEqual([400, 400, 400, 400]);
        expect(await asignaciones(c.v1Id)).toHaveLength(0);
      });
    });

    describe('orden incorrecto', () => {
      it('enviar sin documentos se acepta (RF-02.3: el envío no exige documentos) y la Secretaría lo devuelve incompleto (11)', async () => {
        const c = await cicloV1Hasta('sin-documentos', 'creado');
        expect((await enviar(c.protocoloId)).status).toBe(201);
        expect(await estadoRecepcion(c.v1Id)).toBe(15);
        const res = await finalizar(c.protocoloId);
        expect(res.status).toBe(201);
        expect(await estadoRecepcion(c.v1Id)).toBe(11);
      }, 120_000);

      it('asignar antes de finalizar la recepción responde 409 sin asignaciones', async () => {
        const c = await cicloV1Hasta('asignar-sin-recepcion', 'enviado');
        const res = await asignar(c.protocoloId, evaluadoresDe(['EVA', 'EVS']));
        expect([res.status, mensaje(res)]).toEqual([
          409,
          'La recepción de la versión activa del protocolo no está completa.',
        ]);
        expect(await asignaciones(c.v1Id)).toHaveLength(0);
      }, 120_000);

      it('asignar sin la aceptación de tiempos del investigador responde 409', async () => {
        const c = await cicloV1Hasta('asignar-sin-tiempos', 'completo');
        const res = await asignar(c.protocoloId, evaluadoresDe(['EVA', 'EVS']));
        expect([res.status, mensaje(res)]).toEqual([
          409,
          'El investigador aún no ha aceptado el sometimiento a los tiempos del CEISH.',
        ]);
        expect(await asignaciones(c.v1Id)).toHaveLength(0);
      }, 120_000);

      it('un evaluador no asignado al protocolo no propone riesgo sobre una asignación ajena (400) y no se guarda propuesta', async () => {
        const c = await cicloV1Hasta('riesgo-ajeno', 'asignado');
        const { id } = await asignacionDe(c.v1Id, 'EVA');
        const res = await proponerRiesgo('EVO', id, c.protocoloId, nivel1);
        expect(res.status).toBe(400);
        expect(await contarPropuestas(id)).toBe(0);
      }, 120_000);

      it('designar en pleno sin discrepancia responde 409 y no cambia el riesgo', async () => {
        const c = await cicloV1Hasta('pleno-sin-discrepancia', 'agendado', {
          riesgo: 'consenso',
        });
        await realizarReunion(c.convocatoriaId as string);
        const res = await designarPleno(
          c.protocoloId,
          nivel2,
          c.convocatoriaId as string,
        );
        expect([res.status, mensaje(res)]).toEqual([
          409,
          'El protocolo no está en estado de discrepancia de riesgo.',
        ]);
        expect((await protocoloFila(c.protocoloId)).nivel_riesgo_id).toBe(
          nivel1,
        );
      }, 120_000);

      it('agendar una v1 sin asignaciones responde 409 y no crea convocatoria', async () => {
        const c = await cicloV1Hasta('agendar-sin-asignar', 'aceptado');
        const res = await agendar([c.v1Id]);
        expect([res.status, mensaje(res)]).toEqual([
          409,
          expect.stringContaining('PLAZO_EVALUACION_NO_VENCIDO'),
        ]);
        expect(await convocatoriasDe(c.v1Id)).toBe(0);
      }, 120_000);

      it('agendar con el plazo de evaluación vigente responde 409', async () => {
        const c = await cicloV1Hasta('agendar-plazo', 'asignado');
        const res = await agendar([c.v1Id]);
        expect([res.status, mensaje(res)]).toEqual([
          409,
          expect.stringContaining('PLAZO_EVALUACION_NO_VENCIDO'),
        ]);
        expect(await convocatoriasDe(c.v1Id)).toBe(0);
      }, 120_000);

      it('agendar sin riesgo designado, con el plazo vencido, se acepta (comportamiento actual: la discrepancia se decide en la sesión)', async () => {
        const c = await cicloV1Hasta('agendar-sin-riesgo', 'asignado');
        await vencerPlazo(c.v1Id);
        const res = await agendar([c.v1Id]);
        expect(res.status).toBe(201);
        expect(await convocatoriasDe(c.v1Id)).toBe(1);
      }, 120_000);

      it('dictaminar una asignación inexistente responde 404 y no crea evaluación', async () => {
        const res = await dictaminar('EVA', 2_000_000_000, 0);
        expect(res.status).toBe(404);
      });

      it('la carta antes de EVALUADO (dictámenes pendientes) responde 409 y no crea carta', async () => {
        const c = await cicloV1Hasta('carta-pendiente', 'agendado', {
          riesgo: 'consenso',
        });
        await realizarReunion(c.convocatoriaId as string);
        const cp = await filaConvocatoria(c.v1Id);
        const { subida } = await prepararCarta(
          c.convocatoriaId as string,
          cp.id,
        );
        const res = await registrarCarta(c.convocatoriaId as string, cp.id, {
          claveArchivo: `protocols/${c.protocoloId}/resolutions/${cp.id}/v1/${randomUUID()}.pdf`,
        });
        expect([subida.status, res.status]).toEqual([409, 409]);
        expect(mensaje(res)).toBe(
          'El resultado del pleno aún no está disponible: hay evaluaciones pendientes de dictamen.',
        );
        const [cartas] = await consulta<{ c: number }>(
          `SELECT count(*)::int AS c FROM resolucion.cartas_firmadas WHERE protocolo_id = $1`,
          [c.protocoloId],
        );
        expect(cartas.c).toBe(0);
      }, 120_000);

      it('DT-15: sin nivel de riesgo designado, el último dictamen no pasa el protocolo a EVALUADO (RF-12.4)', async () => {
        const c = await cicloV1Hasta('evaluado-sin-riesgo', 'evaluado');
        const fila = await protocoloFila(c.protocoloId);
        expect(fila).toMatchObject({ nivel_riesgo_confirmado: false });
        expect(fila.estado_id).not.toBe(EVALUADO);
        // El último dictamen se guardó igual (201 en cicloV1Hasta).
        for (const clave of ['EVA', 'EVB', 'EVS']) {
          const { id } = await asignacionDe(c.v1Id, clave);
          expect(await contarEvaluaciones(id)).toBe(1);
        }
      }, 120_000);

      it('DT-15: sin nivel de riesgo designado no se registra la carta final (RF-12.4)', async () => {
        const c = await cicloV1Hasta('carta-sin-riesgo', 'evaluado');
        await realizarReunion(c.convocatoriaId as string);
        const cp = await filaConvocatoria(c.v1Id);
        const { subida } = await prepararCarta(
          c.convocatoriaId as string,
          cp.id,
        );
        const res = await registrarCarta(c.convocatoriaId as string, cp.id, {
          claveArchivo: `protocols/${c.protocoloId}/resolutions/${cp.id}/v1/${randomUUID()}.pdf`,
        });
        const SIN_RIESGO =
          'No se puede registrar la carta: el nivel de riesgo aún no ha sido designado.';
        expect([subida.status, res.status]).toEqual([409, 409]);
        expect([mensaje(subida), mensaje(res)]).toEqual([
          SIN_RIESGO,
          SIN_RIESGO,
        ]);
        expect((await protocoloFila(c.protocoloId)).estado_id).not.toBe(
          APROBADO,
        );
        const [cartas] = await consulta<{ c: number }>(
          `SELECT count(*)::int AS c FROM resolucion.cartas_firmadas WHERE protocolo_id = $1`,
          [c.protocoloId],
        );
        expect(cartas.c).toBe(0);
      }, 120_000);

      it('DT-15 / DT-23: con dictámenes ya completos, el consenso tardío pasa el protocolo a EVALUADO (14); recalculate-status es idempotente', async () => {
        // Dictámenes antes del riesgo (RF-12.2g lo permite): sin riesgo el protocolo no llega a 14.
        const c = await cicloV1Hasta('retroceso-14-13', 'evaluado');
        const antes = await protocoloFila(c.protocoloId);
        expect(antes.nivel_riesgo_confirmado).toBe(false);
        expect(antes.estado_id).not.toBe(EVALUADO);

        // DT-23 (RF-14.17 v1.7.25): el consenso tardío detecta dictámenes ya completos y
        // pasa el protocolo directamente a EVALUADO (14) en la misma transacción.
        for (const clave of ['EVA', 'EVB']) {
          const { id } = await asignacionDe(c.v1Id, clave);
          esperarEstado(
            await proponerRiesgo(clave, id, c.protocoloId, nivel1),
            201,
          );
        }
        expect(await protocoloFila(c.protocoloId)).toMatchObject({
          nivel_riesgo_confirmado: true,
          estado_id: EVALUADO,
        });

        // recalculate-status es idempotente: el protocolo ya está en 14 y vuelve a escribirlo...
        const rec = await api()
          .patch(
            `/api/evaluations/protocols/${c.protocoloId}/recalculate-status`,
          )
          .set(auth('PRE'))
          .send({});
        expect(datos<{ advanced: boolean }>(rec).advanced).toBe(true);
        expect((await protocoloFila(c.protocoloId)).estado_id).toBe(EVALUADO);

        // ...y desde 14 otra propuesta responde 409 sin escribir (N28-6g): no vuelve a 13.
        const { id } = await asignacionDe(c.v1Id, 'EVA');
        const res = await proponerRiesgo('EVA', id, c.protocoloId, nivel2);
        expect(res.status).toBe(409);
        expect(await protocoloFila(c.protocoloId)).toMatchObject({
          estado_id: EVALUADO,
          nivel_riesgo_id: nivel1,
        });
      }, 120_000);

      it('DT-23 E2E-01: con dictámenes ya completos, el consenso de riesgo pasa el protocolo a EVALUADO (14)', async () => {
        // Protocolo con dictámenes enviados pero sin riesgo designado aún
        const c = await cicloV1Hasta('dt23-consenso', 'evaluado');
        const antes = await protocoloFila(c.protocoloId);
        expect(antes.nivel_riesgo_confirmado).toBe(false);
        expect(antes.estado_id).not.toBe(EVALUADO);

        // Ambos evaluadores proponen el mismo nivel de riesgo (consenso)
        for (const clave of ['EVA', 'EVB']) {
          const { id } = await asignacionDe(c.v1Id, clave);
          esperarEstado(
            await proponerRiesgo(clave, id, c.protocoloId, nivel1),
            201,
          );
        }

        // DT-23: el consenso pasa directamente a EVALUADO sin recalculate-status
        expect(await protocoloFila(c.protocoloId)).toMatchObject({
          nivel_riesgo_confirmado: true,
          estado_id: EVALUADO,
        });
      }, 120_000);

      it('DT-23 E2E-02: con dictámenes ya completos, la designación en pleno pasa el protocolo a EVALUADO (14)', async () => {
        // Llegar a discrepancia de riesgo (dos propuestas distintas)
        const c = await cicloV1Hasta('dt23-pleno', 'evaluado');
        const antes = await protocoloFila(c.protocoloId);
        expect(antes.nivel_riesgo_confirmado).toBe(false);
        expect(antes.estado_id).not.toBe(EVALUADO);

        // Crear discrepancia: EVA propone nivel1, EVB propone nivel2
        const { id: idA } = await asignacionDe(c.v1Id, 'EVA');
        esperarEstado(
          await proponerRiesgo('EVA', idA, c.protocoloId, nivel1),
          201,
        );
        const { id: idB } = await asignacionDe(c.v1Id, 'EVB');
        esperarEstado(
          await proponerRiesgo('EVB', idB, c.protocoloId, nivel2),
          201,
        );
        // El protocolo queda en DISCREPANCIA (16)
        expect((await protocoloFila(c.protocoloId)).estado_id).toBe(
          DISCREPANCIA,
        );

        // Marcar la reunión como pasada y designar en pleno
        await realizarReunion(c.convocatoriaId as string);
        const res = await designarPleno(
          c.protocoloId,
          nivel1,
          c.convocatoriaId as string,
        );
        expect(res.status).toBe(200);

        // DT-23: la designación en pleno pasa directamente a EVALUADO sin recalculate-status
        expect(await protocoloFila(c.protocoloId)).toMatchObject({
          nivel_riesgo_confirmado: true,
          estado_id: EVALUADO,
        });
      }, 120_000);
    });

    describe('repetición e idempotencia', () => {
      it('registrar el mismo protocolo dos veces crea dos protocolos (comportamiento actual)', async () => {
        const cuerpo = cuerpoProtocolo('duplicado');
        expect((await registrar(cuerpo)).status).toBe(201);
        expect((await registrar(cuerpo)).status).toBe(201);
        expect(await protocoloPorTitulo('duplicado')).toHaveLength(2);
      });

      it.todo(
        'DT-16: a decidir si POST /protocols debe rechazar un segundo registro idéntico (mismo investigador y título) o advertirlo',
      );

      it('proponer riesgo dos veces por la misma asignación: la segunda responde 400 y hay una sola propuesta', async () => {
        const c = await cicloV1Hasta('rep-riesgo', 'asignado');
        const { id } = await asignacionDe(c.v1Id, 'EVA');
        expect(
          (await proponerRiesgo('EVA', id, c.protocoloId, nivel1)).status,
        ).toBe(201);
        const segunda = await proponerRiesgo('EVA', id, c.protocoloId, nivel2);
        expect([segunda.status, mensaje(segunda)]).toEqual([
          400,
          'Esta asignación ya ha sido evaluada y enviada para la ronda actual.',
        ]);
        expect(await contarPropuestas(id)).toBe(1);
      }, 120_000);

      it('con el riesgo ya designado, otra propuesta responde 409 y no cambia el nivel (N28-6g)', async () => {
        const c = await cicloV1Hasta('rep-riesgo-designado', 'riesgo', {
          riesgo: 'consenso',
        });
        const { id } = await asignacionDe(c.v1Id, 'EVA');
        const res = await proponerRiesgo('EVA', id, c.protocoloId, nivel2);
        expect(res.status).toBe(409);
        expect((await protocoloFila(c.protocoloId)).nivel_riesgo_id).toBe(
          nivel1,
        );
      }, 120_000);

      it('asignar dos veces: la segunda responde 409 y quedan las asignaciones de la primera', async () => {
        const c = await cicloV1Hasta('rep-asignar', 'asignado');
        const res = await asignar(c.protocoloId, evaluadoresDe(['EVO', 'EVT']));
        expect([res.status, mensaje(res)]).toEqual([
          409,
          'La versión activa del protocolo ya tiene evaluadores asignados.',
        ]);
        expect((await estadosPorClave(c.v1Id)).map(([k]) => k)).toEqual([
          'EVA',
          'EVB',
          'EVS',
        ]);
      }, 120_000);

      it('aceptar los tiempos dos veces: la segunda responde 400', async () => {
        const c = await cicloV1Hasta('rep-tiempos', 'aceptado');
        expect((await aceptarTiempos(c.protocoloId)).status).toBe(400);
      }, 120_000);
    });

    describe('concurrencia', () => {
      it('dos asignaciones simultáneas: entra una sola y hay un solo grupo', async () => {
        const c = await cicloV1Hasta('conc-asignar', 'aceptado');
        const respuestas = await Promise.all([
          asignar(c.protocoloId, evaluadoresDe(['EVA', 'EVS'])),
          asignar(c.protocoloId, evaluadoresDe(['EVB', 'EVT'])),
        ]);
        expect(respuestas.map((r) => r.status).sort()).toEqual([201, 409]);
        expect(await asignaciones(c.v1Id)).toHaveLength(2);
      }, 120_000);

      it('dos propuestas simultáneas del último par: una sola propuesta y una sola designación automática', async () => {
        const c = await cicloV1Hasta('conc-riesgo', 'asignado');
        const { id: a } = await asignacionDe(c.v1Id, 'EVA');
        const { id: b } = await asignacionDe(c.v1Id, 'EVB');
        esperarEstado(
          await proponerRiesgo('EVA', a, c.protocoloId, nivel1),
          201,
        );
        const respuestas = await Promise.all([
          proponerRiesgo('EVB', b, c.protocoloId, nivel1),
          proponerRiesgo('EVB', b, c.protocoloId, nivel1),
        ]);
        const estados = respuestas.map((r) => r.status).sort();
        expect(estados[0]).toBe(201);
        expect([400, 409]).toContain(estados[1]);
        expect(await contarPropuestas(b)).toBe(1);
        expect(
          await auditoria(c.protocoloId, 'RISK_LEVEL_AUTO_DESIGNATED'),
        ).toBe(1);
        expect(
          (await protocoloFila(c.protocoloId)).nivel_riesgo_confirmado,
        ).toBe(true);
      }, 120_000);

      it.failing(
        'DT-17: dos designaciones en pleno simultáneas con niveles distintos: una responde 200 y la otra 409, con una sola designación registrada',
        async () => {
          const c = await cicloV1Hasta('conc-pleno', 'agendado', {
            riesgo: 'discrepancia',
          });
          await realizarReunion(c.convocatoriaId as string);
          const respuestas = await Promise.all([
            designarPleno(c.protocoloId, nivel1, c.convocatoriaId as string),
            designarPleno(c.protocoloId, nivel2, c.convocatoriaId as string),
          ]);
          expect({
            estados: respuestas.map((r) => r.status).sort(),
            designaciones: await auditoria(
              c.protocoloId,
              'RISK_LEVEL_PLENO_DESIGNATED',
            ),
          }).toEqual({ estados: [200, 409], designaciones: 1 });
        },
        120_000,
      );
    });

    describe('permisos', () => {
      let c: CicloV1;

      beforeAll(async () => {
        c = await cicloV1Hasta('permisos', 'creado', {
          coInvestigador: evaluadores.COI,
        });
      }, 120_000);

      it('el co-investigador no envía el protocolo: solo el investigador principal (400)', async () => {
        const res = await enviar(c.protocoloId, 'COI');
        expect([res.status, mensaje(res)]).toEqual([
          400,
          'Solo el investigador principal puede enviar el protocolo para revisión',
        ]);
        expect(await estadoRecepcion(c.v1Id)).toBe(9);
      });

      it('DT-18: el co-investigador tampoco sube documentos (RF-02.10: sin coinvestigadores por ahora); la rama isCoInvestigator del controlador no se alcanza', async () => {
        const [fila] = await requisitos(c.v1Id);
        const res = await subir('COI', c.protocoloId, {
          requirementId: fila.id,
        });
        expect([res.status, mensaje(res)]).toEqual([
          400,
          'No tienes permiso para subir documentos a este protocolo',
        ]);
        const [docs] = await consulta<{ c: number }>(
          `SELECT count(*)::int AS c FROM recepcion.documentos WHERE protocolo_id = $1`,
          [c.protocoloId],
        );
        expect(docs.c).toBe(0);
      });

      it('un investigador ajeno no sube documentos ni envía (4xx)', async () => {
        const [fila] = await requisitos(c.v1Id);
        expect(
          es4xx(await subir('INV2', c.protocoloId, { requirementId: fila.id })),
        ).toBe(true);
        expect(es4xx(await enviar(c.protocoloId, 'INV2'))).toBe(true);
        expect(await estadoRecepcion(c.v1Id)).toBe(9);
      });

      it('el investigador no valida, no finaliza, no asigna ni designa en pleno (403)', async () => {
        const otro = await cicloV1Hasta('permisos-inv', 'enviado');
        expect((await validar(otro.documentos[0], 'INV')).status).toBe(403);
        expect((await finalizar(otro.protocoloId, 'INV')).status).toBe(403);
        expect(
          (
            await asignar(
              otro.protocoloId,
              evaluadoresDe(['EVA', 'EVS']),
              'INV',
            )
          ).status,
        ).toBe(403);
        expect(
          (await designarPleno(otro.protocoloId, nivel1, randomUUID(), 'INV'))
            .status,
        ).toBe(403);
        expect(await estadoRecepcion(otro.v1Id)).toBe(15);
      }, 120_000);

      it('la Secretaría no asigna evaluadores (403): la asignación es de la Presidencia', async () => {
        const otro = await cicloV1Hasta('permisos-sec', 'aceptado');
        const res = await asignar(
          otro.protocoloId,
          evaluadoresDe(['EVA', 'EVS']),
          'SEC',
        );
        expect(res.status).toBe(403);
        expect(await asignaciones(otro.v1Id)).toHaveLength(0);
      }, 120_000);

      it('la Sociedad civil (sin Anexo 10) no propone riesgo (400)', async () => {
        const otro = await cicloV1Hasta('permisos-sc', 'asignado');
        const { id } = await asignacionDe(otro.v1Id, 'EVS');
        const res = await proponerRiesgo('EVS', id, otro.protocoloId, nivel1);
        expect([res.status, mensaje(res)]).toEqual([
          400,
          'Esta asignación no corresponde al Anexo 10 (evaluación de riesgo).',
        ]);
        expect(await contarPropuestas(id)).toBe(0);
      }, 120_000);

      it('la Secretaría y un evaluador ajeno no dictaminan por el asignado: 4xx y sin evaluación', async () => {
        const otro = await cicloV1Hasta('permisos-dictamen', 'asignado');
        const { id } = await asignacionDe(otro.v1Id, 'EVA');
        for (const quien of ['SEC', 'EVO']) {
          expect(es4xx(await dictaminar(quien, id, otro.protocoloId))).toBe(
            true,
          );
        }
        expect(await contarEvaluaciones(id)).toBe(0);
        expect((await asignacionDe(otro.v1Id, 'EVA')).estado_id).toBe(6);
      }, 120_000);
    });

    describe('datos límite', () => {
      it('ids inexistentes: 404 en asignación, propuesta de riesgo, designación en pleno y validación', async () => {
        const asignacion = await asignar(
          2_000_000_001,
          evaluadoresDe(['EVA', 'EVS']),
        );
        const propuesta = await proponerRiesgo('EVA', 2_000_000_001, 0, nivel1);
        const pleno = await designarPleno(2_000_000_001, nivel1, randomUUID());
        const validacion = await validar(2_000_000_001);
        expect([
          asignacion.status,
          propuesta.status,
          pleno.status,
          validacion.status,
        ]).toEqual([404, 404, 404, 404]);
      });

      it('asignar con la versión de otro protocolo responde 400 sin asignaciones', async () => {
        const c = await cicloV1Hasta('limite-version', 'aceptado');
        const otro = await cicloV1Hasta('limite-version-otro', 'creado');
        const res = await asignar(
          c.protocoloId,
          evaluadoresDe(['EVA', 'EVS']),
          'PRE',
          { versionId: otro.v1Id },
        );
        expect([res.status, mensaje(res)]).toEqual([
          400,
          'La versión indicada no es la versión activa del protocolo.',
        ]);
        expect(await asignaciones(c.v1Id)).toHaveLength(0);
      }, 120_000);

      it('evaluador inexistente, inactivo o sin el rol EVALUADOR: 400 sin asignaciones', async () => {
        const c = await cicloV1Hasta('limite-evaluador', 'aceptado');
        const sc = evaluadoresDe(['EVS']);
        const estados: number[] = [];
        estados.push(
          (
            await asignar(c.protocoloId, [
              { evaluatorId: 2_000_000_001, profile: perfil1.valor },
              ...sc,
            ])
          ).status,
        );
        await activarUsuario('EVI', false);
        try {
          estados.push(
            (await asignar(c.protocoloId, [...evaluadoresDe(['EVI']), ...sc]))
              .status,
          );
        } finally {
          await activarUsuario('EVI', true);
        }
        estados.push(
          (
            await asignar(c.protocoloId, [
              { evaluatorId: investigador2.id, profile: perfil1.valor },
              ...sc,
            ])
          ).status,
        );
        // Perfil que la persona no tiene activo.
        estados.push(
          (
            await asignar(c.protocoloId, [
              { evaluatorId: evaluadores.EVA.id, profile: perfil2.valor },
              ...sc,
            ])
          ).status,
        );
        expect(estados).toEqual([400, 400, 400, 400]);
        expect(await asignaciones(c.v1Id)).toHaveLength(0);
      }, 120_000);

      it('nivel de riesgo inexistente o inactivo: 404 en la propuesta y en la designación en pleno, sin cambios', async () => {
        const c = await cicloV1Hasta('limite-nivel', 'agendado', {
          riesgo: 'discrepancia',
        });
        await realizarReunion(c.convocatoriaId as string);
        const { id } = await asignacionDe(c.v1Id, 'EVA');
        const estados: number[] = [];
        for (const nivel of [2_000_000_001, nivelInactivo]) {
          estados.push(
            (await proponerRiesgo('EVA', id, c.protocoloId, nivel)).status,
          );
          estados.push(
            (
              await designarPleno(
                c.protocoloId,
                nivel,
                c.convocatoriaId as string,
              )
            ).status,
          );
        }
        expect(estados).toEqual([404, 404, 404, 404]);
        expect((await protocoloFila(c.protocoloId)).estado_id).toBe(
          DISCREPANCIA,
        );
        // Solo la propuesta de la primera ronda, ya archivada.
        expect(await contarPropuestas(id)).toBe(1);
      }, 120_000);

      it('designar en pleno con la convocatoria de otro protocolo responde 409', async () => {
        const c = await cicloV1Hasta('limite-conv', 'agendado', {
          riesgo: 'discrepancia',
        });
        const otro = await cicloV1Hasta('limite-conv-otro', 'agendado', {
          riesgo: 'discrepancia',
        });
        await realizarReunion(otro.convocatoriaId as string);
        const res = await designarPleno(
          c.protocoloId,
          nivel1,
          otro.convocatoriaId as string,
        );
        expect([res.status, mensaje(res)]).toEqual([
          409,
          'La convocatoria indicada no incluye este protocolo.',
        ]);
        expect((await protocoloFila(c.protocoloId)).estado_id).toBe(
          DISCREPANCIA,
        );
      }, 180_000);

      it('título fuera de rango (menos de 20 caracteres) responde 400 sin protocolo', async () => {
        const res = await registrar({
          ...cuerpoProtocolo('corto'),
          title: `${PREFIX}x`,
        });
        expect(res.status).toBe(400);
        const [r] = await consulta<{ c: number }>(
          `SELECT count(*)::int AS c FROM public.protocolos WHERE titulo = $1`,
          [`${PREFIX}x`],
        );
        expect(r.c).toBe(0);
      });
    });

    describe('rutas viejas', () => {
      it('assign-peer-evaluators sobre un protocolo ya asignado responde 409 sin filas nuevas', async () => {
        const c = await cicloV1Hasta('viejas-assign', 'asignado');
        const res = await asignarLegacy(
          c.protocoloId,
          evaluadoresDe(['EVO', 'EVT']),
        );
        expect(res.status).toBe(409);
        expect(await asignaciones(c.v1Id)).toHaveLength(3);
      }, 120_000);

      it.failing(
        '[deuda registrada createCall] POST /evaluations/calls no agenda una v1 con el plazo de evaluación vigente',
        async () => {
          const c = await cicloV1Hasta('viejas-calls', 'asignado');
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
            convocatorias: await convocatoriasDe(c.v1Id),
          }).toEqual({ rechazada: true, convocatorias: 0 });
        },
        120_000,
      );

      it('POST /resolutions (legacy) sobre una v1 asignada con dictámenes pendientes: 4xx y sin resolución', async () => {
        const c = await cicloV1Hasta('viejas-resolutions', 'asignado');
        const antes = await protocoloFila(c.protocoloId);
        const res = await api()
          .post('/api/resolutions')
          .set(auth('SEC'))
          .send({ protocolId: c.protocoloId, validityYears: 1 });
        expect(es4xx(res)).toBe(true);
        expect(await resoluciones(c.protocoloId)).toBe(0);
        expect(await totalVersiones(c.protocoloId)).toBe(1);
        expect(await protocoloFila(c.protocoloId)).toEqual(antes);
      }, 120_000);
    });
  });
});
