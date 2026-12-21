/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-explicit-any */

/**
 * TSK-016-SG11 (spec-003 RF-15.5 v1.7.52, decisiones 121 a 123):
 * Vencimiento automático de hitos (PENDIENTE/OBSERVADO -> VENCIDO), prórrogas (máx 3) y avisos MITAD/24H.
 * Datos: prefijo ZZ_TEST_SG11_, dominio @e2e-sg11.test, año lectivo 2095. Solo ceish_test_db.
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

import { randomBytes, randomUUID } from 'crypto';
import * as bcrypt from 'bcrypt';
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource, QueryRunner } from 'typeorm';
import { AppModule } from '../src/app.module';
import { GlobalValidationPipe } from '../src/shared/pipes/validation.pipe';
import { ResponseInterceptor } from '../src/shared/interceptors/response.interceptor';
import { IEmailServicePort } from '../src/modules/notifications/domain/ports/email.service.port';
import { AuditService } from '../src/modules/audit/application/services/audit.service';
import { PdfGeneratorService } from '../src/shared/utils/pdf-generator.service';
import { IStorageService } from '../src/shared/storage/domain/ports/storage.service.port';
import { DeliverableExpirationService } from '../src/modules/follow-up/application/services/deliverable-expiration.service';
import { CreateProrrogasHito2000000000019 } from '../src/migrations/2000000000019-CreateProrrogasHito';

const PREFIX = 'ZZ_TEST_SG11_';
const EMAIL_DOMAIN = '@e2e-sg11.test';
const TIPO_IO = 5;
const ESTADO_APROBADO = 17;

describe('Follow-up Vencimiento y Prórroga (TSK-016-SG11, E2E)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let expirationService: DeliverableExpirationService;
  const sentEmails: Array<{ to: string; subject: string; html: string }> = [];
  const auditLogs: Array<Record<string, unknown>> = [];

  let secUserId: number;
  let ipUserId: number;
  let secToken: string;
  let ipToken: string;
  let protocoloId: number;
  let hitoPendienteVencidoId: number;
  let hitoObservadoVencidoId: number;
  let hitoVigenteId: number;

  const password = 'TestPassword123!';

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(IEmailServicePort)
      .useValue({
        sendHtml: jest
          .fn()
          .mockImplementation((to: string, subject: string, html: string) => {
            sentEmails.push({ to, subject, html });
            return Promise.resolve();
          }),
      })
      .overrideProvider(AuditService)
      .useValue({
        createLog: jest.fn().mockImplementation((entry: any) => {
          auditLogs.push(entry);
          return Promise.resolve();
        }),
      })
      .overrideProvider(PdfGeneratorService)
      .useValue({
        generatePdf: jest.fn().mockResolvedValue(Buffer.from('PDF')),
      })
      .overrideProvider(IStorageService)
      .useValue({
        getUploadPresignedUrl: jest.fn(),
        getDownloadPresignedUrl: jest.fn(),
        headObject: jest.fn(),
        getObjectRange: jest.fn(),
        deleteObject: jest.fn(),
      })
      .compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(new GlobalValidationPipe());
    app.useGlobalInterceptors(new ResponseInterceptor());
    await app.init();

    dataSource = app.get(DataSource);
    expirationService = app.get(DeliverableExpirationService);

    // Asegurar tabla de migración 019 en ceish_test_db
    const [{ exists }] = await dataSource.query(
      `SELECT to_regclass('seguimiento.prorrogas_hito') IS NOT NULL AS exists`,
    );
    if (!exists) {
      const qr: QueryRunner = dataSource.createQueryRunner();
      await qr.connect();
      try {
        await new CreateProrrogasHito2000000000019().up(qr);
      } finally {
        await qr.release();
      }
    }

    const hash = await bcrypt.hash(password, 10);
    const secEmail = `${PREFIX}sec_${randomBytes(3).toString('hex')}${EMAIL_DOMAIN}`;
    const ipEmail = `${PREFIX}ip_${randomBytes(3).toString('hex')}${EMAIL_DOMAIN}`;

    [{ id: secUserId }] = await dataSource.query(
      `INSERT INTO catalogos.usuarios (cedula, nombres_completos, email_institucional, password_hash, activo, email_verificado)
       VALUES ($1, $2, $3, $4, true, true) RETURNING id`,
      [
        `ZZ11S${randomBytes(2).toString('hex')}`,
        `${PREFIX}Secretaria`,
        secEmail,
        hash,
      ],
    );
    await dataSource.query(
      `INSERT INTO catalogos.usuarios_roles (usuario_id, rol_id)
       SELECT $1, id FROM catalogos.roles WHERE codigo = 'SECRETARIA'`,
      [secUserId],
    );

    [{ id: ipUserId }] = await dataSource.query(
      `INSERT INTO catalogos.usuarios (cedula, nombres_completos, email_institucional, password_hash, activo, email_verificado)
       VALUES ($1, $2, $3, $4, true, true) RETURNING id`,
      [
        `ZZ11I${randomBytes(2).toString('hex')}`,
        `${PREFIX}Investigador`,
        ipEmail,
        hash,
      ],
    );
    await dataSource.query(
      `INSERT INTO catalogos.usuarios_roles (usuario_id, rol_id)
       SELECT $1, id FROM catalogos.roles WHERE codigo = 'INV'`,
      [ipUserId],
    );

    const loginSec = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: secEmail, password })
      .expect(201);
    secToken =
      loginSec.body.data.accessToken ?? loginSec.body.data.access_token;
    expect(typeof secToken).toBe('string');

    const loginIp = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: ipEmail, password })
      .expect(201);
    ipToken = loginIp.body.data.accessToken ?? loginIp.body.data.access_token;
    expect(typeof ipToken).toBe('string');

    [{ id: protocoloId }] = await dataSource.query(
      `INSERT INTO public.protocolos (codigo_ceish, titulo, investigador_principal_id, tipo_estudio_id, estado_id)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [
        `${PREFIX}${randomUUID().slice(0, 8)}`,
        `${PREFIX}Protocolo SG11`,
        ipUserId,
        TIPO_IO,
        ESTADO_APROBADO,
      ],
    );

    [{ id: hitoPendienteVencidoId }] = await dataSource.query(
      `INSERT INTO seguimiento.agenda_entregables (protocolo_id, tipo_hito, numero_secuencia, fecha_vencimiento, estado)
       VALUES ($1, 'INFORME_INICIO', 1, '2095-06-10', 'PENDIENTE') RETURNING id`,
      [protocoloId],
    );
    [{ id: hitoObservadoVencidoId }] = await dataSource.query(
      `INSERT INTO seguimiento.agenda_entregables (protocolo_id, tipo_hito, numero_secuencia, fecha_vencimiento, estado)
       VALUES ($1, 'INFORME_AVANCE', 2, '2095-06-10', 'OBSERVADO') RETURNING id`,
      [protocoloId],
    );
    [{ id: hitoVigenteId }] = await dataSource.query(
      `INSERT INTO seguimiento.agenda_entregables (protocolo_id, tipo_hito, numero_secuencia, fecha_vencimiento, estado)
       VALUES ($1, 'INFORME_FINAL', 1, '2095-08-01', 'PENDIENTE') RETURNING id`,
      [protocoloId],
    );
  });

  afterAll(async () => {
    if (dataSource?.isInitialized) {
      await dataSource.query(
        `DELETE FROM seguimiento.agenda_entregables WHERE protocolo_id = $1`,
        [protocoloId],
      );
      await dataSource.query(`DELETE FROM public.protocolos WHERE id = $1`, [
        protocoloId,
      ]);
      await dataSource.query(
        `DELETE FROM catalogos.usuarios WHERE id IN ($1, $2)`,
        [secUserId, ipUserId],
      );
    }
    if (app) {
      await app.close();
    }
  });

  it('vence PENDIENTE y OBSERVADO y es idempotente', async () => {
    sentEmails.length = 0;
    const r1 = await expirationService.checkAndExpire(
      new Date('2095-06-12T13:00:00.000Z'),
    );
    expect(r1.hitosVencidos).toBeGreaterThanOrEqual(2);

    const rows = await dataSource.query(
      `SELECT id, estado FROM seguimiento.agenda_entregables WHERE id IN ($1, $2, $3) ORDER BY id`,
      [hitoPendienteVencidoId, hitoObservadoVencidoId, hitoVigenteId],
    );
    expect(rows.find((r: any) => r.id === hitoPendienteVencidoId).estado).toBe(
      'VENCIDO',
    );
    expect(rows.find((r: any) => r.id === hitoObservadoVencidoId).estado).toBe(
      'VENCIDO',
    );
    expect(rows.find((r: any) => r.id === hitoVigenteId).estado).toBe(
      'PENDIENTE',
    );

    const emailsCountAfterFirst = sentEmails.length;
    const r2 = await expirationService.checkAndExpire(
      new Date('2095-06-12T13:00:00.000Z'),
    );
    expect(r2.hitosVencidos).toBe(0);
    expect(sentEmails.length).toBe(emailsCountAfterFirst);
  });

  it('prórroga: 403 si no es SECRETARIA, 409 si no está vencido, 1..3 OK, 4ta -> 409', async () => {
    await request(app.getHttpServer())
      .post(
        `/api/follow-up/protocols/${protocoloId}/deliverables/${hitoPendienteVencidoId}/prorroga`,
      )
      .set('Authorization', `Bearer ${ipToken}`)
      .send({})
      .expect(403);

    await request(app.getHttpServer())
      .post(
        `/api/follow-up/protocols/${protocoloId}/deliverables/${hitoVigenteId}/prorroga`,
      )
      .set('Authorization', `Bearer ${secToken}`)
      .send({})
      .expect(409);

    // 1ra prórroga (por defecto 15 días)
    const p1 = await request(app.getHttpServer())
      .post(
        `/api/follow-up/protocols/${protocoloId}/deliverables/${hitoPendienteVencidoId}/prorroga`,
      )
      .set('Authorization', `Bearer ${secToken}`)
      .send({ motivo: 'Primera prórroga' })
      .expect(201);
    expect(p1.body.data.numeroProrroga).toBe(1);
    expect(p1.body.data.diasOtorgados).toBe(15);
    expect(p1.body.data.estadoHito).toBe('PENDIENTE');
    const [hitoTrasP1] = await dataSource.query(
      `SELECT estado FROM seguimiento.agenda_entregables WHERE id = $1`,
      [hitoPendienteVencidoId],
    );
    expect(hitoTrasP1.estado).toBe('PENDIENTE');

    // Simular que vuelve a vencer para 2da y 3ra prórroga
    for (const num of [2, 3]) {
      await dataSource.query(
        `UPDATE seguimiento.agenda_entregables SET estado = 'VENCIDO' WHERE id = $1`,
        [hitoPendienteVencidoId],
      );
      const p = await request(app.getHttpServer())
        .post(
          `/api/follow-up/protocols/${protocoloId}/deliverables/${hitoPendienteVencidoId}/prorroga`,
        )
        .set('Authorization', `Bearer ${secToken}`)
        .send({ dias: 10 })
        .expect(201);
      expect(p.body.data.numeroProrroga).toBe(num);
    }

    // 4ta prórroga -> 409
    await dataSource.query(
      `UPDATE seguimiento.agenda_entregables SET estado = 'VENCIDO' WHERE id = $1`,
      [hitoPendienteVencidoId],
    );
    await request(app.getHttpServer())
      .post(
        `/api/follow-up/protocols/${protocoloId}/deliverables/${hitoPendienteVencidoId}/prorroga`,
      )
      .set('Authorization', `Bearer ${secToken}`)
      .send({})
      .expect(409);
  });

  it('dos corridas simultáneas de checkAndExpire() en MITAD envían 1 solo aviso (ON CONFLICT DO NOTHING)', async () => {
    await dataSource.query(
      `UPDATE seguimiento.agenda_entregables SET estado = 'PENDIENTE' WHERE id = $1`,
      [hitoPendienteVencidoId],
    );
    const [prorroga] = await dataSource.query(
      `SELECT id, to_char(fecha_fin, 'YYYY-MM-DD') AS fecha_fin
         FROM seguimiento.prorrogas_hito
        WHERE agenda_entregable_id = $1
        ORDER BY id DESC
        LIMIT 1`,
      [hitoPendienteVencidoId],
    );
    await dataSource.query(
      `DELETE FROM seguimiento.prorrogas_hito
        WHERE agenda_entregable_id = $1 AND id <> $2`,
      [hitoPendienteVencidoId, prorroga.id],
    );
    const fechaMitad = new Date(`${prorroga.fecha_fin}T13:00:00.000Z`);
    fechaMitad.setUTCDate(fechaMitad.getUTCDate() - 5);

    const beforeEmails = sentEmails.length;
    const [r1, r2] = await Promise.all([
      expirationService.checkAndExpire(fechaMitad),
      expirationService.checkAndExpire(fechaMitad),
    ]);

    expect(r1.avisosProrrogaEnviados + r2.avisosProrrogaEnviados).toBe(1);
    expect(sentEmails.length - beforeEmails).toBe(1);
  });
});
