/* eslint-disable @typescript-eslint/require-await, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call, @typescript-eslint/unbound-method */
import { ConfigService } from '@nestjs/config';
import { AuditService } from '../../../audit/application/services/audit.service';
import { IEmailServicePort } from '../../../notifications/domain/ports/email.service.port';
import {
  ACCION_FALLO_CORREO_PRORROGA,
  ACCION_FALLO_CORREO_VENCIMIENTO,
  DeliverableExpirationService,
} from './deliverable-expiration.service';

describe('DeliverableExpirationService', () => {
  let service: DeliverableExpirationService;
  let dataSource: { query: jest.Mock; transaction: jest.Mock };
  let email: jest.Mocked<IEmailServicePort>;
  let audit: jest.Mocked<Pick<AuditService, 'createLog'>>;
  let config: jest.Mocked<Pick<ConfigService, 'get'>>;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-12-18T13:00:00.000Z')); // 08:00 America/Guayaquil

    dataSource = {
      query: jest.fn(),
      transaction: jest.fn(),
    };
    email = {
      sendHtml: jest.fn().mockResolvedValue(undefined),
    } as unknown as jest.Mocked<IEmailServicePort>;
    audit = {
      createLog: jest.fn().mockResolvedValue(undefined),
    };
    config = {
      get: jest.fn().mockReturnValue('http://localhost:4200'),
    };

    service = new DeliverableExpirationService(
      dataSource as never,
      email,
      audit as unknown as AuditService,
      config as unknown as ConfigService,
    );
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('vence hitos PENDIENTE y OBSERVADO y notifica a IP y Secretaría', async () => {
    const vencidos = [
      {
        id: 10,
        protocolo_id: 100,
        tipo_hito: 'SEMESTRAL',
        numero_secuencia: 1,
        fecha_vencimiento: '2026-12-17',
        codigo_ceish: 'CEISH-2026-001',
        nombres_completos: 'Dra. Ana Pérez',
        email_institucional: 'ana@espoch.edu.ec',
      },
      {
        id: 11,
        protocolo_id: 101,
        tipo_hito: 'ANUAL',
        numero_secuencia: 1,
        fecha_vencimiento: '2026-12-16',
        codigo_ceish: 'CEISH-2026-002',
        nombres_completos: 'Dr. Luis Gómez',
        email_institucional: 'luis@espoch.edu.ec',
      },
    ];

    dataSource.transaction.mockImplementation(async (cb) =>
      cb({ query: jest.fn().mockResolvedValue(vencidos) }),
    );
    dataSource.query
      .mockResolvedValueOnce([{ email_institucional: 'sec@espoch.edu.ec' }]) // secretaría
      .mockResolvedValueOnce([]); // prórrogas activas

    const res = await service.checkAndExpire(
      new Date('2026-12-18T13:00:00.000Z'),
    );

    expect(res.fechaReferencia).toBe('2026-12-18');
    expect(res.hitosVencidos).toBe(2);
    expect(res.correosEnviados).toBe(4); // 2 IP + 2 Secretaría
    expect(res.correosFallidos).toBe(0);
    expect(email.sendHtml).toHaveBeenCalledTimes(4);
    expect(email.sendHtml).toHaveBeenCalledWith(
      'ana@espoch.edu.ec',
      expect.stringContaining('posible revocatoria'),
      expect.any(String),
    );
    expect(email.sendHtml).toHaveBeenCalledWith(
      'sec@espoch.edu.ec',
      expect.stringContaining('Notificación a Secretaría'),
      expect.any(String),
    );
  });

  it('es idempotente: no re-notifica si no hay hitos PENDIENTE/OBSERVADO vencidos', async () => {
    dataSource.transaction.mockImplementation(async (cb) =>
      cb({ query: jest.fn().mockResolvedValue([]) }),
    );
    dataSource.query.mockResolvedValueOnce([]); // prórrogas activas

    const res = await service.checkAndExpire(
      new Date('2026-12-18T13:00:00.000Z'),
    );

    expect(res.hitosVencidos).toBe(0);
    expect(res.correosEnviados).toBe(0);
    expect(email.sendHtml).not.toHaveBeenCalled();
  });

  it('audita DELIVERABLE_EXPIRED_EMAIL_FAILED sin reintento si falla el correo', async () => {
    const vencidos = [
      {
        id: 10,
        protocolo_id: 100,
        tipo_hito: 'SEMESTRAL',
        numero_secuencia: 1,
        fecha_vencimiento: '2026-12-17',
        codigo_ceish: 'CEISH-2026-001',
        nombres_completos: 'Dra. Ana Pérez',
        email_institucional: 'ana@espoch.edu.ec',
      },
    ];
    dataSource.transaction.mockImplementation(async (cb) =>
      cb({ query: jest.fn().mockResolvedValue(vencidos) }),
    );
    dataSource.query
      .mockResolvedValueOnce([]) // sin correos secretaría
      .mockResolvedValueOnce([]); // prórrogas activas

    email.sendHtml.mockRejectedValueOnce(new Error('SMTP down'));

    const res = await service.checkAndExpire(
      new Date('2026-12-18T13:00:00.000Z'),
    );

    expect(res.correosEnviados).toBe(0);
    expect(res.correosFallidos).toBe(1);
    expect(email.sendHtml).toHaveBeenCalledTimes(1);
    expect(audit.createLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: ACCION_FALLO_CORREO_VENCIMIENTO,
        table: 'agenda_entregable',
        recordId: 10,
      }),
    );
  });

  it('envía aviso MITAD para prórroga activa de 15 días a los 7 días restantes y audita si falla', async () => {
    dataSource.transaction.mockImplementation(async (cb) =>
      cb({ query: jest.fn().mockResolvedValue([]) }),
    );
    dataSource.query
      .mockResolvedValueOnce([
        {
          prorroga_id: 50,
          agenda_entregable_id: 10,
          protocolo_id: 100,
          numero_prorroga: 1,
          dias_otorgados: 15,
          fecha_fin: '2027-01-02',
          tipo_hito: 'SEMESTRAL',
          numero_secuencia: 1,
          codigo_ceish: 'CEISH-2026-001',
          nombres_completos: 'Dra. Ana Pérez',
          email_institucional: 'ana@espoch.edu.ec',
          enviados: [],
        },
      ])
      .mockResolvedValueOnce([{ id: 1 }]); // INSERT ON CONFLICT RETURNING id

    email.sendHtml.mockRejectedValueOnce(new Error('SMTP timeout'));

    // 2026-12-26 -> 7 días antes de 2027-01-02
    const res = await service.checkAndExpire(
      new Date('2026-12-26T13:00:00.000Z'),
    );

    expect(res.avisosProrrogaEnviados).toBe(0);
    expect(res.avisosProrrogaFallidos).toBe(1);
    expect(audit.createLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: ACCION_FALLO_CORREO_PRORROGA,
        table: 'prorroga_hito',
        recordId: 50,
      }),
    );
  });
});
