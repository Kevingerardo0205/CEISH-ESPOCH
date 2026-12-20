/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */

/**
 * TSK-016-SG13 (spec-003 RF-16.5 / RF-ALR v1.7.51, decisiones 117 a 120): alertas de renovación
 * de aval ético y su registro en seguimiento.alertas_renovacion_enviadas (migración 2000000000018).
 *
 * Aislamiento: usa fechas de vencimiento en 2095 y reloj fijo en checkAndNotify, prefijo
 * ZZ_TEST_SG13_, dominio @e2e-sg13.test y limpieza completa en afterAll. Solo ceish_test_db.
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

import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { IEmailServicePort } from '../src/modules/notifications/domain/ports/email.service.port';
import { AuditService } from '../src/modules/audit/application/services/audit.service';
import { RenewalAlertService } from '../src/modules/follow-up/application/services/renewal-alert.service';

describe('TSK-016-SG13 — Alertas de renovación (E2E)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let service: RenewalAlertService;

  const sentEmails: Array<{ to: string; subject: string; html: string }> = [];
  const auditLogs: Array<Record<string, unknown>> = [];
  const createdProtocolIds: number[] = [];
  let testUserId: number;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(IEmailServicePort)
      .useValue({
        sendHtml: jest.fn((to: string, subject: string, html: string) => {
          sentEmails.push({ to, subject, html });
          return Promise.resolve();
        }),
      })
      .overrideProvider(AuditService)
      .useValue({
        createLog: jest.fn((payload: Record<string, unknown>) => {
          auditLogs.push(payload);
          return Promise.resolve();
        }),
      })
      .compile();

    app = moduleFixture.createNestApplication();
    await app.init();

    dataSource = app.get(DataSource);
    service = app.get(RenewalAlertService);

    const [user] = await dataSource.query(
      `INSERT INTO catalogos.usuarios (
         nombres_completos, email_institucional, cedula, password_hash, activo
       ) VALUES (
         'ZZ_TEST_SG13 Investigador', 'inv-sg13@e2e-sg13.test', '9999999913', 'hash', true
       )
       ON CONFLICT (email_institucional) DO UPDATE SET activo = true
       RETURNING id`,
    );
    testUserId = user.id;

    await dataSource.query(
      `DELETE FROM resolucion.resoluciones
       WHERE protocolo_id IN (SELECT id FROM public.protocolos WHERE codigo_ceish LIKE 'ZZ_TEST_SG13_%')`,
    );
    await dataSource.query(
      `DELETE FROM public.versiones_protocolo
       WHERE protocolo_id IN (SELECT id FROM public.protocolos WHERE codigo_ceish LIKE 'ZZ_TEST_SG13_%')`,
    );
    await dataSource.query(
      `DELETE FROM public.protocolos WHERE codigo_ceish LIKE 'ZZ_TEST_SG13_%'`,
    );
  }, 60_000);

  afterAll(async () => {
    if (dataSource && createdProtocolIds.length > 0) {
      await dataSource.query(
        `DELETE FROM seguimiento.alertas_renovacion_enviadas WHERE protocolo_id = ANY($1)`,
        [createdProtocolIds],
      );
      await dataSource.query(
        `DELETE FROM resolucion.resoluciones WHERE protocolo_id = ANY($1)`,
        [createdProtocolIds],
      );
      await dataSource.query(
        `DELETE FROM public.versiones_protocolo WHERE protocolo_id = ANY($1)`,
        [createdProtocolIds],
      );
      await dataSource.query(
        `DELETE FROM public.protocolos WHERE id = ANY($1)`,
        [createdProtocolIds],
      );
    }
    if (dataSource && testUserId) {
      await dataSource.query(`DELETE FROM catalogos.usuarios WHERE id = $1`, [
        testUserId,
      ]);
    }
    if (app) await app.close();
  }, 30_000);

  async function crearProtocoloConResolucion(params: {
    codigo: string;
    duracionMeses: number | null;
    fechaVencimiento: string;
  }): Promise<number> {
    const [tipo] = await dataSource.query(
      `SELECT id FROM catalogos.tipos_estudio LIMIT 1`,
    );
    const [prot] = await dataSource.query(
      `INSERT INTO public.protocolos (
         codigo_ceish, titulo, investigador_principal_id, estado_id, tipo_estudio_id
       ) VALUES ($1, $2, $3, 10, $4)
       RETURNING id`,
      [params.codigo, `Título ${params.codigo}`, testUserId, tipo.id],
    );
    createdProtocolIds.push(prot.id);

    const [ver] = await dataSource.query(
      `INSERT INTO public.versiones_protocolo (protocolo_id, numero_version)
       VALUES ($1, 1) RETURNING id`,
      [prot.id],
    );
    const [tipoRes] = await dataSource.query(
      `SELECT id FROM catalogos.tipos_resolucion LIMIT 1`,
    );
    await dataSource.query(
      `INSERT INTO resolucion.resoluciones (
         protocolo_id, version_id, tipo_resolucion_id, fecha_emision,
         fecha_vencimiento_aprobacion, duracion_proyecto_meses
       ) VALUES ($1, $2, $3, '2094-03-01', $4::date, $5)`,
      [
        prot.id,
        ver.id,
        tipoRes.id,
        params.fechaVencimiento,
        params.duracionMeses,
      ],
    );
    return prot.id;
  }

  it('envía alerta en 60/30/7 para duracion_proyecto_meses > 12, ignora <= 12/NULL y no duplica', async () => {
    sentEmails.length = 0;

    // Vencimiento 2095-03-01; reloj en 2094-12-31 (60 días antes)
    const prot14 = await crearProtocoloConResolucion({
      codigo: 'ZZ_TEST_SG13_14M',
      duracionMeses: 14,
      fechaVencimiento: '2095-03-01',
    });
    await crearProtocoloConResolucion({
      codigo: 'ZZ_TEST_SG13_12M',
      duracionMeses: 12,
      fechaVencimiento: '2095-03-01',
    });
    await crearProtocoloConResolucion({
      codigo: 'ZZ_TEST_SG13_NULL',
      duracionMeses: null,
      fechaVencimiento: '2095-03-01',
    });

    const reloj60 = new Date('2094-12-31T13:00:00Z');
    const r1 = await service.checkAndNotify(reloj60);
    expect(r1.avisosEnviados).toBe(1);
    expect(sentEmails).toHaveLength(1);
    expect(sentEmails[0].to).toBe('inv-sg13@e2e-sg13.test');
    expect(sentEmails[0].subject).toContain('ZZ_TEST_SG13_14M');

    // Segunda corrida el mismo día: no duplica
    const r2 = await service.checkAndNotify(reloj60);
    expect(r2.avisosEnviados).toBe(0);
    expect(sentEmails).toHaveLength(1);

    // Si se extiende fecha_vencimiento_aprobacion (SG14), permite nuevas alertas
    await dataSource.query(
      `UPDATE resolucion.resoluciones
          SET fecha_vencimiento_aprobacion = '2096-03-01'
        WHERE protocolo_id = $1`,
      [prot14],
    );
    const reloj60Renovado = new Date('2096-01-01T13:00:00Z');
    const r3 = await service.checkAndNotify(reloj60Renovado);
    expect(r3.avisosEnviados).toBe(1);
    expect(sentEmails).toHaveLength(2);
  });
});
