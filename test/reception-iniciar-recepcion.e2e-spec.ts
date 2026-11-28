/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-explicit-any */

/**
 * TSK-015-N28-1 (spec-003 RF-14.11 v1.7.1): iniciarRecepcion en ceish_test_db.
 * (b) Dos llamadas en paralelo → una sola recepción y un solo lote de filas; el perdedor recibe el mismo 409 de hoy.
 * Contrato: una llamada secuencial repetida responde 409 con el mismo mensaje y no crea filas.
 * Datos ZZ_TEST_N28_1_; residuos = 0. Solo ceish_test_db.
 */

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
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { JwtAuthGuard } from '../src/shared/guards/jwt-auth.guard';
import { RolesGuard } from '../src/shared/guards/roles.guard';
import { PermissionsGuard } from '../src/shared/guards/permissions.guard';
import { GlobalValidationPipe } from '../src/shared/pipes/validation.pipe';
import { ResponseInterceptor } from '../src/shared/interceptors/response.interceptor';
import { AuditService } from '../src/modules/audit/application/services/audit.service';

const PREFIX = 'ZZ_TEST_N28_1_';
const CONFLICTO =
  'La recepción ya ha sido iniciada para la versión 1 del protocolo';

describe('iniciarRecepcion — TSK-015-N28-1 (ceish_test_db)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let usuarioId: number;
  // Usuario que el guard inyecta en cada petición; el caso de atomicidad lo cambia por uno inexistente.
  let solicitanteId: number;

  const api = () => request(app.getHttpServer());

  async function crearProtocolo(sufijo: string): Promise<number> {
    const rows = await ds.query(
      `INSERT INTO public.protocolos (titulo, investigador_principal_id)
       VALUES ($1, $2) RETURNING id`,
      [`${PREFIX}${sufijo}`, usuarioId],
    );
    return rows[0].id as number;
  }

  async function recepcionesDelProtocolo(id: number): Promise<number> {
    const rows = await ds.query(
      `SELECT count(*)::int AS n
         FROM recepcion.recepciones r
         JOIN public.versiones_protocolo v ON v.id = r.version_id
        WHERE v.protocolo_id = $1`,
      [id],
    );
    return rows[0].n as number;
  }

  async function filasDelProtocolo(id: number): Promise<{
    n: number;
    claves: number;
    versiones: number;
  }> {
    const rows = await ds.query(
      `SELECT count(*)::int AS n,
              count(DISTINCT (version_id,
                COALESCE(NULLIF(btrim(codigo_requisito), ''), nombre_requisito)))::int AS claves,
              count(DISTINCT version_id)::int AS versiones
         FROM public.protocolo_requisitos
        WHERE protocolo_id = $1`,
      [id],
    );
    return rows[0];
  }

  async function cleanup(): Promise<void> {
    const sub = `(SELECT id FROM public.protocolos WHERE titulo LIKE '${PREFIX}%')`;
    await ds.query(
      `DELETE FROM recepcion.recepciones WHERE version_id IN
         (SELECT id FROM public.versiones_protocolo WHERE protocolo_id IN ${sub})`,
    );
    await ds.query(
      `DELETE FROM public.protocolo_requisitos WHERE protocolo_id IN ${sub}`,
    );
    await ds.query(
      `UPDATE public.protocolos SET version_actual_id = NULL WHERE titulo LIKE '${PREFIX}%'`,
    );
    await ds.query(
      `DELETE FROM public.versiones_protocolo WHERE protocolo_id IN ${sub}`,
    );
    await ds.query(
      `DELETE FROM public.protocolos WHERE titulo LIKE '${PREFIX}%'`,
    );
  }

  beforeAll(async () => {
    const fix: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate: (context: any) => {
          const req = context.switchToHttp().getRequest();
          req.user = {
            id: solicitanteId,
            email: 'e2e-n28-1@ceish.test',
            roles: ['SECRETARIA'],
            permissions: [],
            temporalRoles: [],
          };
          return true;
        },
      })
      .overrideGuard(RolesGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(PermissionsGuard)
      .useValue({ canActivate: () => true })
      .overrideProvider(AuditService)
      .useValue({ createLog: jest.fn().mockResolvedValue(undefined) })
      .compile();

    app = fix.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalInterceptors(new ResponseInterceptor());
    app.useGlobalPipes(new GlobalValidationPipe());
    await app.init();

    ds = app.get(DataSource);
    const usuario = await ds.query(
      'SELECT id FROM catalogos.usuarios ORDER BY id LIMIT 1',
    );
    usuarioId = usuario[0].id as number;
    solicitanteId = usuarioId;
    await cleanup();
  });

  afterAll(async () => {
    if (ds) await cleanup();
    if (app) await app.close();
  });

  it('(b) dos llamadas en paralelo: una recepción, un solo lote de filas y 409 para el perdedor', async () => {
    const id = await crearProtocolo('paralelo');
    const [r1, r2] = await Promise.all([
      api().post(`/api/reception/protocol/${id}/start`),
      api().post(`/api/reception/protocol/${id}/start`),
    ]);

    expect([r1.status, r2.status].sort((a, b) => a - b)).toEqual([201, 409]);
    const perdedora = r1.status === 409 ? r1 : r2;
    expect(JSON.stringify(perdedora.body)).toContain(CONFLICTO);

    expect(await recepcionesDelProtocolo(id)).toBe(1);
    const filas = await filasDelProtocolo(id);
    expect(filas.versiones).toBe(1);
    expect(filas.n).toBeGreaterThan(0);
    expect(filas.n).toBe(filas.claves);

    // Un solo lote: el mismo número de filas que una llamada secuencial sobre otro protocolo.
    const referencia = await crearProtocolo('referencia');
    const ref = await api().post(`/api/reception/protocol/${referencia}/start`);
    expect(ref.status).toBe(201);
    expect(filas.n).toBe((await filasDelProtocolo(referencia)).n);
  });

  it('409 secuencial: una segunda llamada responde 409 con el mismo mensaje y no crea filas', async () => {
    const id = await crearProtocolo('secuencial');
    const primera = await api().post(`/api/reception/protocol/${id}/start`);
    expect(primera.status).toBe(201);
    const antes = await filasDelProtocolo(id);

    const segunda = await api().post(`/api/reception/protocol/${id}/start`);
    expect(segunda.status).toBe(409);
    expect(JSON.stringify(segunda.body)).toContain(CONFLICTO);

    expect(await recepcionesDelProtocolo(id)).toBe(1);
    expect(await filasDelProtocolo(id)).toEqual(antes);
  });

  it('atomicidad: si falla la recepción (FK creado_por) después del checklist, no queda versión, checklist ni versionActualId', async () => {
    const id = await crearProtocolo('atomicidad');
    const versionAntes = await ds.query(
      'SELECT version_actual_id FROM public.protocolos WHERE id = $1',
      [id],
    );

    // Usuario inexistente: la FK recepciones.creado_por rechaza la inserción de la recepción,
    // que es el último paso y viene después de escribir la versión y el checklist.
    solicitanteId = 999999999;
    let respuesta: { status: number };
    try {
      respuesta = await api().post(`/api/reception/protocol/${id}/start`);
    } finally {
      solicitanteId = usuarioId;
    }

    expect(respuesta.status).not.toBe(409);
    expect(respuesta.status).toBeGreaterThanOrEqual(400);

    const versiones = await ds.query(
      'SELECT count(*)::int AS n FROM public.versiones_protocolo WHERE protocolo_id = $1',
      [id],
    );
    expect(versiones[0].n).toBe(0);
    expect(await filasDelProtocolo(id)).toEqual({
      n: 0,
      claves: 0,
      versiones: 0,
    });
    expect(await recepcionesDelProtocolo(id)).toBe(0);
    const versionDespues = await ds.query(
      'SELECT version_actual_id FROM public.protocolos WHERE id = $1',
      [id],
    );
    expect(versionDespues[0].version_actual_id).toEqual(
      versionAntes[0].version_actual_id,
    );
  });
});
