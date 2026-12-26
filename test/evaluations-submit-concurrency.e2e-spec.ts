/**
 * TSK-015-DT36 (spec-003 RF-14.19): envío del dictamen y reasignación simultáneos sobre la misma
 * asignación. Login y llamadas HTTP reales contra ceish_test_db; correo, almacenamiento y generadores
 * del Anexo 9 simulados.
 *
 * El orden no depende del azar: `enOrden` retiene la fila de la asignación con FOR UPDATE desde otra
 * conexión, lanza las peticiones una a una, espera a que cada una quede detenida y suelta la fila.
 * Así todas pasan la comprobación previa con la asignación todavía en ASIGNADO.
 *
 * Datos ZZ_TEST_DT36_. Residuos = 0.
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

import { randomBytes, randomUUID } from 'crypto';
import type { Server } from 'http';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { AddUniqueEvaluacionesAsignacion2000000000029 } from '../src/migrations/2000000000029-AddUniqueEvaluacionesAsignacion';
import { AuditService } from '../src/modules/audit/application/services/audit.service';
import { DocxGeneratorService } from '../src/shared/utils/docx-generator.service';
import { PdfGeneratorService } from '../src/shared/utils/pdf-generator.service';
import { IEmailServicePort } from '../src/modules/notifications/domain/ports/email.service.port';
import { HttpExceptionFilter } from '../src/shared/filters/http-exception.filter';
import { GlobalValidationPipe } from '../src/shared/pipes/validation.pipe';
import { IStorageService } from '../src/shared/storage/domain/ports/storage.service.port';

const PREFIX = 'ZZ_TEST_DT36_';
const DOMINIO = '@e2e-dt36.test';
const EN_EVALUACION = 13;
const EVALUADO = 14;
const [SUGERIDO, ASIGNADO, COMPLETADO, REASIGNADO_COI] = [5, 6, 7, 27];
const YA_ENVIADA = 'Esta evaluación ya ha sido enviada anteriormente.';
const NO_VIGENTE = 'La asignación no está vigente.';
const NO_REASIGNABLE =
  'No se puede reasignar una evaluación que ya fue enviada.';

type Rol = 'SECRETARIA' | 'EVALUADOR' | 'INV';
type Clave = 'SEC' | 'E1' | 'E2' | 'E3' | 'INV';
type Peticion = () => Promise<request.Response>;
interface Evaluacion {
  id: number;
  observaciones: string;
  ruta_informe_pdf: string | null;
  ruta_pdf: string | null;
}

describe('TSK-015-DT36 — dictamen y reasignación simultáneos (ceish_test_db)', () => {
  let app: INestApplication;
  let ds: DataSource;
  const usuarios = {} as Record<Clave, number>;
  const tokens = {} as Record<Clave, string>;
  const correoEnviado = jest.fn().mockResolvedValue(undefined);
  const subir = jest.fn().mockResolvedValue(undefined);
  let contador = 0;

  const sql = <T>(texto: string, params?: unknown[]): Promise<T[]> =>
    ds.query<T[]>(texto, params);

  const PROTOCOLOS = `(SELECT id FROM public.protocolos WHERE starts_with(titulo, '${PREFIX}'))`;
  const VERSIONES = `(SELECT id FROM public.versiones_protocolo WHERE protocolo_id IN ${PROTOCOLOS})`;
  const ASIGNACIONES = `(SELECT id FROM evaluacion.asignaciones_evaluacion WHERE version_id IN ${VERSIONES})`;
  const USUARIOS = `(SELECT id FROM catalogos.usuarios WHERE email_institucional LIKE '%${DOMINIO}')`;

  async function limpiar(): Promise<void> {
    for (const texto of [
      `DELETE FROM sistema.notificaciones WHERE usuario_id IN ${USUARIOS} OR protocolo_id IN ${PROTOCOLOS}`,
      `DELETE FROM sistema.audit_log WHERE usuario_id IN ${USUARIOS}`,
      `DELETE FROM evaluacion.evaluaciones WHERE asignacion_id IN ${ASIGNACIONES}`,
      `DELETE FROM evaluacion.asignacion_historial WHERE asignacion_anterior_id IN ${ASIGNACIONES}`,
      `DELETE FROM evaluacion.asignaciones_evaluacion WHERE version_id IN ${VERSIONES}`,
      `UPDATE public.protocolos SET version_actual_id = NULL WHERE id IN ${PROTOCOLOS}`,
      `DELETE FROM public.versiones_protocolo WHERE protocolo_id IN ${PROTOCOLOS}`,
      `DELETE FROM public.protocolos WHERE starts_with(titulo, '${PREFIX}')`,
      `DELETE FROM catalogos.evaluadores_perfil WHERE usuario_id IN ${USUARIOS}`,
      `DELETE FROM catalogos.usuarios_roles WHERE usuario_id IN ${USUARIOS}`,
      `DELETE FROM catalogos.usuarios WHERE email_institucional LIKE '%${DOMINIO}'`,
    ]) {
      await sql(texto);
    }
  }

  /** Doble con cualquier método; Nest no lo toma por promesa ni por ganchos de ciclo de vida. */
  const doble = (metodos: Record<string, unknown>): object =>
    new Proxy(metodos, {
      get: (objeto, clave) =>
        typeof clave === 'symbol' ||
        clave === 'then' ||
        /^(on|before)[A-Z]/.test(clave)
          ? undefined
          : (objeto[clave] ?? (() => Promise.resolve(undefined))),
    });

  beforeAll(async () => {
    const modulo = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(IEmailServicePort)
      .useValue(doble({ sendEvaluationSubmitted: correoEnviado }))
      .overrideProvider(IStorageService)
      .useValue(doble({ uploadFile: subir }))
      .overrideProvider(PdfGeneratorService)
      .useValue(
        doble({
          generateAnnex9Report: () => Promise.resolve(Buffer.from('pdf')),
        }),
      )
      .overrideProvider(DocxGeneratorService)
      .useValue(
        doble({
          generateAnnex9Docx: () => Promise.resolve(Buffer.from('docx')),
        }),
      )
      .overrideProvider(AuditService)
      .useValue(doble({}))
      .overrideGuard(ThrottlerGuard)
      .useValue({ canActivate: () => true })
      .compile();
    app = modulo.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(new GlobalValidationPipe());
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();
    // Un solo servidor escuchando: supertest no abre ni cierra uno por petición.
    await app.listen(0);
    ds = app.get(DataSource);
    const [{ base }] = await sql<{ base: string }>(
      `SELECT current_database() AS base`,
    );
    if (!base.includes('test')) throw new Error(`Base no permitida: ${base}`);

    await limpiar();
    const clave = `Aa1!${randomBytes(12).toString('hex')}`;
    const hash = await bcrypt.hash(clave, 10);
    const alta: Array<[Clave, Rol]> = [
      ['SEC', 'SECRETARIA'],
      ['E1', 'EVALUADOR'],
      ['E2', 'EVALUADOR'],
      ['E3', 'EVALUADOR'],
      ['INV', 'INV'],
    ];
    for (const [quien, rol] of alta) {
      const email = `${quien.toLowerCase()}${DOMINIO}`;
      const [{ id }] = await sql<{ id: number }>(
        `INSERT INTO catalogos.usuarios
           (cedula, nombres_completos, email_institucional, password_hash, activo, email_verificado)
         VALUES ($1, $2, $3, $4, true, true) RETURNING id`,
        [`ZZD36${quien}`, `${PREFIX}${quien}`, email, hash],
      );
      usuarios[quien] = id;
      await sql(
        `INSERT INTO catalogos.usuarios_roles (usuario_id, rol_id)
         SELECT $1, id FROM catalogos.roles WHERE codigo = $2`,
        [id, rol],
      );
      if (rol === 'EVALUADOR') {
        await sql(
          `INSERT INTO catalogos.evaluadores_perfil (usuario_id, perfil_id) VALUES ($1, 8)`,
          [id],
        );
      }
      const res = await request(app.getHttpServer() as Server)
        .post('/api/auth/login')
        .send({ email, password: clave });
      const token = (res.body as { access_token?: string }).access_token;
      if (!token) throw new Error(`Login de ${quien}: ${res.status}`);
      tokens[quien] = token;
    }
  }, 120_000);

  afterAll(async () => {
    if (ds?.isInitialized) await limpiar();
    await app?.close();
  }, 60_000);

  beforeEach(() => {
    correoEnviado.mockClear();
    subir.mockReset().mockResolvedValue(undefined);
  });

  async function protocolo(
    tipoRevision: 'PLENO' | 'EXPEDITA' = 'PLENO',
  ): Promise<{ id: number; versionId: number }> {
    contador += 1;
    const [{ id }] = await sql<{ id: number }>(
      `INSERT INTO public.protocolos
         (titulo, investigador_principal_id, tipo_estudio_id, version, codigo_ceish,
          sometimiento_tiempos_aceptado, estado_id, nivel_riesgo_confirmado, tipo_revision)
       VALUES ($1, $2, (SELECT id FROM catalogos.tipos_estudio ORDER BY id LIMIT 1), 1, $3,
               true, $4, true, $5)
       RETURNING id`,
      [
        `${PREFIX}${contador}`,
        usuarios.INV,
        `ZZDT36-${contador}`,
        EN_EVALUACION,
        tipoRevision,
      ],
    );
    const [version] = await sql<{ id: number }>(
      `INSERT INTO public.versiones_protocolo (protocolo_id, numero_version) VALUES ($1, 1) RETURNING id`,
      [id],
    );
    await sql(
      `UPDATE public.protocolos SET version_actual_id = $1 WHERE id = $2`,
      [version.id, id],
    );
    return { id, versionId: version.id };
  }

  async function asignar(
    versionId: number,
    quien: Clave = 'E1',
  ): Promise<number> {
    const [{ id }] = await sql<{ id: number }>(
      `INSERT INTO evaluacion.asignaciones_evaluacion (version_id, evaluador_id, estado_id, perfil_id)
       VALUES ($1, $2, $3, 8) RETURNING id`,
      [versionId, usuarios[quien], ASIGNADO],
    );
    return id;
  }

  const post = (
    ruta: string,
    quien: Clave,
    cuerpo: object,
  ): Promise<request.Response> =>
    request(app.getHttpServer() as Server)
      .post(`/api${ruta}`)
      .set('Authorization', `Bearer ${tokens[quien]}`)
      .send(cuerpo)
      .then((res) => res);

  const aspecto = (itemCodigo: string): object => ({
    resultado: 'APROBADO',
    items: [{ itemCodigo, estado: 'C', observaciones: 'OK' }],
  });

  const dictamen =
    (
      asignacionId: number,
      protocoloId: number,
      texto: string,
      opciones: { borrador?: boolean; anexo9?: boolean; quien?: Clave } = {},
    ): Peticion =>
    () =>
      post('/evaluations/submit', opciones.quien ?? 'E1', {
        assignmentId: asignacionId,
        result: 1,
        observations: texto,
        isDraft: opciones.borrador ?? false,
        reportPath: opciones.borrador
          ? 'draft'
          : `protocols/${protocoloId}/docEvaluacion/${randomUUID()}.pdf`,
        ...(opciones.anexo9
          ? {
              annex9: {
                etica: aspecto('ET-1'),
                metodologia: aspecto('MET-1'),
                juridica: aspecto('JUR-1'),
              },
            }
          : { annex10: { resultado: 'APROBADO' } }),
      });

  const reasignacion =
    (asignacionId: number, reemplazo: Clave): Peticion =>
    () =>
      post('/evaluations/reassign', 'SEC', {
        currentAssignmentId: asignacionId,
        replacementEvaluatorId: usuarios[reemplazo],
        replacementEvaluatorProfile: 'JURIDICO',
        reason: 'CONFLICTO_INTERES',
        reasonDescription: `${PREFIX}motivo`,
      });

  /**
   * Lanza las peticiones en orden con las filas retenidas. Cada una queda en la cola del bloqueo antes
   * de lanzar la siguiente; al soltar las filas, PostgreSQL las atiende en ese orden.
   */
  async function enOrden(
    asignacionIds: number[],
    peticiones: Peticion[],
  ): Promise<request.Response[]> {
    const retiene = ds.createQueryRunner();
    await retiene.connect();
    await retiene.startTransaction();
    const enCurso: Array<Promise<request.Response>> = [];
    try {
      await retiene.query(
        `SELECT id FROM evaluacion.asignaciones_evaluacion WHERE id = ANY($1) FOR UPDATE`,
        [asignacionIds],
      );
      for (const peticion of peticiones) {
        enCurso.push(peticion());
        await esperarDetenidas(enCurso.length);
      }
    } finally {
      await retiene.rollbackTransaction();
      await retiene.release();
    }
    return Promise.all(enCurso);
  }

  async function esperarDetenidas(cuantas: number): Promise<void> {
    const limite = Date.now() + 10_000;
    for (;;) {
      const [{ total }] = await sql<{ total: number }>(
        `SELECT count(*)::int AS total FROM pg_stat_activity
          WHERE datname = current_database() AND wait_event_type = 'Lock'`,
      );
      if (total >= cuantas) return;
      if (Date.now() > limite) {
        throw new Error(`Detenidas: ${total}; se esperaban ${cuantas}.`);
      }
      await new Promise((r) => setTimeout(r, 10));
    }
  }

  const resumen = (respuestas: request.Response[]): Array<[number, string?]> =>
    respuestas.map((r) =>
      r.status < 300
        ? [r.status]
        : [
            r.status,
            (r.body as { error?: { message?: string } }).error?.message,
          ],
    );

  const evaluaciones = (asignacionId: number): Promise<Evaluacion[]> =>
    sql<Evaluacion>(
      `SELECT id, observaciones, ruta_informe_pdf, ruta_pdf
         FROM evaluacion.evaluaciones WHERE asignacion_id = $1 ORDER BY id`,
      [asignacionId],
    );

  async function estado(asignacionId: number): Promise<number> {
    const [fila] = await sql<{ estado_id: number }>(
      `SELECT estado_id FROM evaluacion.asignaciones_evaluacion WHERE id = $1`,
      [asignacionId],
    );
    return fila.estado_id;
  }

  async function activos(versionId: number): Promise<number[]> {
    const filas = await sql<{ evaluador_id: number }>(
      `SELECT evaluador_id FROM evaluacion.asignaciones_evaluacion
        WHERE version_id = $1 AND estado_id = ANY($2) ORDER BY id`,
      [versionId, [SUGERIDO, ASIGNADO, COMPLETADO]],
    );
    return filas.map((f) => f.evaluador_id);
  }

  describe('dictamen', () => {
    it('dos envíos definitivos: 201 y 400, una evaluación con el texto del primero y un solo correo', async () => {
      const p = await protocolo();
      const a = await asignar(p.versionId);
      const res = await enOrden(
        [a],
        [dictamen(a, p.id, 'primero'), dictamen(a, p.id, 'segundo')],
      );
      expect(resumen(res)).toEqual([[201], [400, YA_ENVIADA]]);
      expect((await evaluaciones(a)).map((e) => e.observaciones)).toEqual([
        'primero',
      ]);
      expect(await estado(a)).toBe(COMPLETADO);
      expect(correoEnviado).toHaveBeenCalledTimes(1);
    });

    it('dos borradores: 201 y 201, una sola evaluación con el texto del último y la asignación en 6', async () => {
      const p = await protocolo();
      const a = await asignar(p.versionId);
      const res = await enOrden(
        [a],
        [
          dictamen(a, p.id, 'borrador 1', { borrador: true }),
          dictamen(a, p.id, 'borrador 2', { borrador: true }),
        ],
      );
      expect(resumen(res)).toEqual([[201], [201]]);
      expect((await evaluaciones(a)).map((e) => e.observaciones)).toEqual([
        'borrador 2',
      ]);
      expect(await estado(a)).toBe(ASIGNADO);
      expect(correoEnviado).not.toHaveBeenCalled();
    });

    it('un borrador que llega después del envío: 400 y el dictamen entregado no cambia', async () => {
      const p = await protocolo();
      const a = await asignar(p.versionId);
      expect(
        (await dictamen(a, p.id, 'previo', { borrador: true })()).status,
      ).toBe(201);
      const res = await enOrden(
        [a],
        [
          dictamen(a, p.id, 'definitivo'),
          dictamen(a, p.id, 'tardío', { borrador: true }),
        ],
      );
      expect(resumen(res)).toEqual([[201], [400, YA_ENVIADA]]);
      const filas = await evaluaciones(a);
      expect(filas).toHaveLength(1);
      expect(filas[0].observaciones).toBe('definitivo');
      expect(filas[0].ruta_informe_pdf).toMatch(/docEvaluacion/);
      expect(await estado(a)).toBe(COMPLETADO);
    });

    it('un envío que llega después de un borrador: 201 los dos y queda el envío', async () => {
      const p = await protocolo();
      const a = await asignar(p.versionId);
      const res = await enOrden(
        [a],
        [
          dictamen(a, p.id, 'borrador', { borrador: true }),
          dictamen(a, p.id, 'definitivo'),
        ],
      );
      expect(resumen(res)).toEqual([[201], [201]]);
      expect((await evaluaciones(a)).map((e) => e.observaciones)).toEqual([
        'definitivo',
      ]);
      expect(await estado(a)).toBe(COMPLETADO);
    });

    it('Anexo 9 enviado dos veces: 201 y 400, un solo juego de ítems', async () => {
      const p = await protocolo('EXPEDITA');
      const a = await asignar(p.versionId);
      const res = await enOrden(
        [a],
        [
          dictamen(a, p.id, 'primero', { anexo9: true }),
          dictamen(a, p.id, 'segundo', { anexo9: true }),
        ],
      );
      expect(resumen(res)).toEqual([[201], [400, YA_ENVIADA]]);
      const items = await sql<{ item_codigo: string }>(
        `SELECT d.item_codigo FROM evaluacion.evaluacion_respuestas_detalles d
           JOIN evaluacion.evaluaciones e ON e.id = d.evaluacion_id
          WHERE e.asignacion_id = $1 ORDER BY 1`,
        [a],
      );
      expect(items.map((i) => i.item_codigo)).toEqual([
        'ET-1',
        'JUR-1',
        'MET-1',
      ]);
    });

    it('los archivos de un borrador que terminan de subir después del envío no reemplazan los del dictamen', async () => {
      const p = await protocolo('EXPEDITA');
      const a = await asignar(p.versionId);
      let soltar: () => void = () => undefined;
      const retenida = new Promise<void>((r) => (soltar = r));
      let avisar: () => void = () => undefined;
      const subiendo = new Promise<void>((r) => (avisar = r));
      subir.mockImplementationOnce(() => {
        avisar();
        return retenida;
      });
      const borrador = dictamen(a, p.id, 'borrador', {
        borrador: true,
        anexo9: true,
      })();
      await subiendo;
      const envio = await dictamen(a, p.id, 'definitivo', { anexo9: true })();
      const [antes] = await evaluaciones(a);
      soltar();
      expect(resumen([await borrador, envio])).toEqual([[201], [201]]);
      expect(antes.ruta_pdf).toMatch(/^evaluations\/anexo9\//);
      expect(await evaluaciones(a)).toEqual([antes]);
      expect(antes.observaciones).toBe('definitivo');
      expect(await estado(a)).toBe(COMPLETADO);
    });

    it('los dos últimos evaluadores envían a la vez: el protocolo pasa a EVALUADO (5 intentos)', async () => {
      for (let intento = 0; intento < 5; intento += 1) {
        const p = await protocolo();
        const a1 = await asignar(p.versionId, 'E1');
        const a2 = await asignar(p.versionId, 'E2');
        const res = await enOrden(
          [a1, a2],
          [
            dictamen(a1, p.id, 'uno', { quien: 'E1' }),
            dictamen(a2, p.id, 'dos', { quien: 'E2' }),
          ],
        );
        expect(resumen(res)).toEqual([[201], [201]]);
        const [fila] = await sql<{ estado_id: number }>(
          `SELECT estado_id FROM public.protocolos WHERE id = $1`,
          [p.id],
        );
        expect(fila.estado_id).toBe(EVALUADO);
      }
    });
  });

  describe('reasignación', () => {
    it.each<[string, Clave]>([
      ['con el mismo reemplazo', 'E2'],
      ['con reemplazos distintos', 'E3'],
    ])(
      'dos reasignaciones %s: 201 y 409, un solo evaluador activo y un registro en el historial',
      async (_caso, segundo) => {
        const p = await protocolo();
        const a = await asignar(p.versionId);
        const res = await enOrden(
          [a],
          [reasignacion(a, 'E2'), reasignacion(a, segundo)],
        );
        expect(resumen(res)).toEqual([[201], [409, NO_VIGENTE]]);
        expect(await activos(p.versionId)).toEqual([usuarios.E2]);
        expect(await estado(a)).toBe(REASIGNADO_COI);
        const [{ total }] = await sql<{ total: number }>(
          `SELECT count(*)::int AS total FROM evaluacion.asignacion_historial WHERE asignacion_anterior_id = $1`,
          [a],
        );
        expect(total).toBe(1);
      },
    );

    it('envío y luego reasignación: 409 a la reasignación; el dictamen queda y no entra otro evaluador', async () => {
      const p = await protocolo();
      const a = await asignar(p.versionId);
      const res = await enOrden(
        [a],
        [dictamen(a, p.id, 'definitivo'), reasignacion(a, 'E2')],
      );
      expect(resumen(res)).toEqual([[201], [409, NO_REASIGNABLE]]);
      expect(await activos(p.versionId)).toEqual([usuarios.E1]);
      expect(await estado(a)).toBe(COMPLETADO);
      expect(await evaluaciones(a)).toHaveLength(1);
    });

    it.each([
      ['envío', false],
      ['borrador', true],
    ])(
      'reasignación y luego %s: 409 al evaluador saliente, sin evaluación ni correo',
      async (_caso, borrador) => {
        const p = await protocolo();
        const a = await asignar(p.versionId);
        const res = await enOrden(
          [a],
          [reasignacion(a, 'E2'), dictamen(a, p.id, 'tarde', { borrador })],
        );
        expect(resumen(res)).toEqual([[201], [409, NO_VIGENTE]]);
        expect(await activos(p.versionId)).toEqual([usuarios.E2]);
        expect(await estado(a)).toBe(REASIGNADO_COI);
        expect(await evaluaciones(a)).toEqual([]);
        expect(correoEnviado).not.toHaveBeenCalled();
      },
    );
  });

  describe('UNIQUE (asignacion_id)', () => {
    const insertar = `INSERT INTO evaluacion.evaluaciones (asignacion_id, resultado_id) VALUES ($1, 1)`;

    it('la base rechaza una segunda evaluación de la misma asignación', async () => {
      const p = await protocolo();
      const a = await asignar(p.versionId);
      await sql(insertar, [a]);
      await expect(sql(insertar, [a])).rejects.toMatchObject({
        code: '23505',
        constraint: 'uq_evaluaciones_asignacion',
      });
    });

    it('la migración se detiene y nombra la asignación si hay duplicados (todo en una transacción revertida)', async () => {
      const p = await protocolo();
      const a = await asignar(p.versionId);
      const migracion = new AddUniqueEvaluacionesAsignacion2000000000029();
      const qr = ds.createQueryRunner();
      await qr.connect();
      await qr.startTransaction();
      try {
        await migracion.down(qr);
        await qr.query(insertar, [a]);
        await qr.query(insertar, [a]);
        await expect(migracion.up(qr)).rejects.toThrow(
          `ABORTAR: 1 asignaciones tienen más de una evaluación. Resolver manualmente antes de aplicar esta migración: asignacion_id=${a} (2)`,
        );
      } finally {
        await qr.rollbackTransaction();
        await qr.release();
      }
      const [{ total }] = await sql<{ total: number }>(
        `SELECT count(*)::int AS total FROM pg_constraint WHERE conname = 'uq_evaluaciones_asignacion'`,
      );
      expect(total).toBe(1);
    });
  });
});
