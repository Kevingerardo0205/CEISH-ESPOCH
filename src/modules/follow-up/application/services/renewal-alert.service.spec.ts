import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { AuditService } from '../../../audit/application/services/audit.service';
import { IEmailServicePort } from '../../../notifications/domain/ports/email.service.port';
import {
  SP_ALERTA_RENOVACION_OFFSET_1,
  SP_ALERTA_RENOVACION_OFFSET_2,
  SP_ALERTA_RENOVACION_OFFSET_3,
  SystemParamsService,
} from '../../../sistema/application/services/system-params.service';
import {
  ACCION_FALLO_ALERTA_RENOVACION,
  RenewalAlertService,
} from './renewal-alert.service';

describe('RenewalAlertService', () => {
  let service: RenewalAlertService;
  let dataSource: { query: jest.Mock };
  let systemParams: { get: jest.Mock };
  let email: jest.Mocked<Pick<IEmailServicePort, 'sendHtml'>>;
  let audit: { createLog: jest.Mock };
  let config: { get: jest.Mock };

  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-12-31T13:00:00Z')); // 08:00 America/Guayaquil

    dataSource = { query: jest.fn() };
    systemParams = {
      get: jest.fn((key: string) => {
        if (key === SP_ALERTA_RENOVACION_OFFSET_1) return 60;
        if (key === SP_ALERTA_RENOVACION_OFFSET_2) return 30;
        if (key === SP_ALERTA_RENOVACION_OFFSET_3) return 7;
        return 0;
      }),
    };
    email = { sendHtml: jest.fn().mockResolvedValue(undefined) };
    audit = { createLog: jest.fn().mockResolvedValue(undefined) };
    config = { get: jest.fn().mockReturnValue('https://ceish.espoch.edu.ec') };

    service = new RenewalAlertService(
      dataSource as unknown as DataSource,
      systemParams as unknown as SystemParamsService,
      email as unknown as IEmailServicePort,
      audit as unknown as AuditService,
      config as unknown as ConfigService,
    );
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('envía alerta solo al investigador principal para protocolo con duracion_proyecto_meses > 12', async () => {
    dataSource.query
      .mockResolvedValueOnce([
        {
          protocolo_id: 101,
          duracion_proyecto_meses: 14,
          fecha_vencimiento_aprobacion: '2027-03-01', // 60 días desde 2026-12-31
          codigo_ceish: 'CEISH-2026-101',
          nombres_completos: 'Dra. Ana Pérez',
          email_institucional: 'ana@espoch.edu.ec',
          enviados: [],
        },
      ])
      .mockResolvedValueOnce([{ offset_dias: 60 }]);

    const res = await service.checkAndNotify(new Date());

    expect(res).toEqual({
      fechaReferencia: '2026-12-31',
      protocolosRevisados: 1,
      avisosEnviados: 1,
      avisosFallidos: 0,
    });
    expect(email.sendHtml).toHaveBeenCalledTimes(1);
    expect(email.sendHtml).toHaveBeenCalledWith(
      'ana@espoch.edu.ec',
      expect.stringContaining('CEISH-2026-101'),
      expect.any(String),
    );
  });

  it('no envía alerta si duracion_proyecto_meses <= 12 o NULL', async () => {
    dataSource.query.mockResolvedValueOnce([
      {
        protocolo_id: 102,
        duracion_proyecto_meses: 12,
        fecha_vencimiento_aprobacion: '2027-03-01',
        codigo_ceish: 'CEISH-2026-102',
        nombres_completos: 'Dr. Luis',
        email_institucional: 'luis@espoch.edu.ec',
        enviados: [],
      },
      {
        protocolo_id: 103,
        duracion_proyecto_meses: null,
        fecha_vencimiento_aprobacion: '2027-03-01',
        codigo_ceish: 'CEISH-2026-103',
        nombres_completos: 'Dr. Juan',
        email_institucional: 'juan@espoch.edu.ec',
        enviados: [],
      },
    ]);

    const res = await service.checkAndNotify(new Date());

    expect(res.avisosEnviados).toBe(0);
    expect(email.sendHtml).not.toHaveBeenCalled();
  });

  it('no duplica el correo en una segunda ejecución el mismo día (ON CONFLICT DO NOTHING)', async () => {
    dataSource.query
      .mockResolvedValueOnce([
        {
          protocolo_id: 101,
          duracion_proyecto_meses: 14,
          fecha_vencimiento_aprobacion: '2027-03-01',
          codigo_ceish: 'CEISH-2026-101',
          nombres_completos: 'Dra. Ana Pérez',
          email_institucional: 'ana@espoch.edu.ec',
          enviados: [],
        },
      ])
      .mockResolvedValueOnce([]); // INSERT ON CONFLICT DO NOTHING no insertó filas

    const res = await service.checkAndNotify(new Date());

    expect(res.avisosEnviados).toBe(0);
    expect(email.sendHtml).not.toHaveBeenCalled();
  });

  it('registra en auditoría sin reintento cuando falla el envío de correo', async () => {
    dataSource.query
      .mockResolvedValueOnce([
        {
          protocolo_id: 101,
          duracion_proyecto_meses: 14,
          fecha_vencimiento_aprobacion: '2027-01-30', // 30 días desde 2026-12-31
          codigo_ceish: 'CEISH-2026-101',
          nombres_completos: 'Dra. Ana Pérez',
          email_institucional: 'ana@espoch.edu.ec',
          enviados: [60],
        },
      ])
      .mockResolvedValueOnce([{ offset_dias: 30 }]);

    email.sendHtml.mockRejectedValueOnce(new Error('SMTP timeout'));

    const res = await service.checkAndNotify(new Date());

    expect(res.avisosEnviados).toBe(0);
    expect(res.avisosFallidos).toBe(1);
    expect(email.sendHtml).toHaveBeenCalledTimes(1);
    expect(audit.createLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: ACCION_FALLO_ALERTA_RENOVACION,
        table: 'protocolos',
        recordId: 101,
      }),
    );
  });
});
