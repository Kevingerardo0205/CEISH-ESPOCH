/* eslint-disable @typescript-eslint/require-await, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call, @typescript-eslint/unbound-method */
import { ConfigService } from '@nestjs/config';
import { AuditService } from '../../../audit/application/services/audit.service';
import { IEmailServicePort } from '../../../notifications/domain/ports/email.service.port';
import {
  ACCION_FALLO_CORREO_PRORROGA,
  ACCION_FALLO_CORREO_VENCIDO_SIN_RENOVACION,
  ACCION_FALLO_CORREO_VENCIMIENTO,
  ACCION_PROTOCOLO_VENCIDO_SIN_RENOVACION,
  DeliverableExpirationService,
} from './deliverable-expiration.service';
import { MIN_DURACION_RENOVACION_MESES } from '../../domain/renewal-alert-rules';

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

  describe('TSK-016-SG14 — expireProtocolsWithoutRenewal (RF-16.4)', () => {
    interface ProtocoloFalso {
      id: number;
      estado_id: number;
      /** fecha_vencimiento_aprobacion de la resolución vigente. */
      vencimiento: string;
      /** fecha_vencimiento_aprobacion de una solicitud APROBADA, si la hay. */
      renovacionAprobadaPara?: string;
      /** duracion_proyecto_meses de la resolución vigente; por defecto 24 (protocolo largo). */
      duracion?: number | null;
    }

    /**
     * Base en memoria: aplica cada condición del UPDATE solo si está en el SQL, para que quitar un
     * filtro del servicio cambie el resultado de la prueba.
     */
    function baseFalsa(protocolos: ProtocoloFalso[]) {
      const sqls: string[] = [];
      dataSource.transaction.mockImplementation(async (cb) =>
        cb({
          query: jest.fn(async (sql: string, params: unknown[]) => {
            sqls.push(sql);
            const [hoy, estadoVencido, estadoSolicitud, duracionMinima] =
              params as [string, number, string, number];
            const filtraEstado = sql.includes(
              'p.estado_id IS DISTINCT FROM $2',
            );
            const filtraRenovacion =
              sql.includes('NOT EXISTS') && sql.includes('sr.estado = $3');
            const filtraDuracion = sql.includes(
              'vig.duracion_proyecto_meses > $4',
            );
            // En SQL, NULL > 12 no es verdadero: la duración NULL queda fuera.
            const duracionDe = (p: ProtocoloFalso) =>
              p.duracion === undefined ? 24 : p.duracion;
            const cambiados = protocolos.filter(
              (p) =>
                p.vencimiento < hoy &&
                (!filtraDuracion ||
                  (duracionDe(p) !== null &&
                    (duracionDe(p) as number) > duracionMinima)) &&
                (!filtraEstado || p.estado_id !== estadoVencido) &&
                (!filtraRenovacion ||
                  !(
                    estadoSolicitud === 'APROBADA' &&
                    p.renovacionAprobadaPara === p.vencimiento
                  )),
            );
            for (const p of cambiados) p.estado_id = estadoVencido;
            return [
              cambiados.map((p) => ({
                id: p.id,
                codigo_ceish: `ZZ-TEST-${p.id}`,
                fecha_vencimiento_aprobacion: p.vencimiento,
                nombres_completos: 'ZZ_TEST Investigador',
                email_institucional: `ip${p.id}@e2e-sg14.test`,
              })),
              cambiados.length,
            ];
          }),
        }),
      );
      return sqls;
    }

    const auditadosVencidos = () =>
      audit.createLog.mock.calls.filter(
        ([log]) => log.action === ACCION_PROTOCOLO_VENCIDO_SIN_RENOVACION,
      );

    it('SG14-X-01: vencimiento del día anterior sin solicitud APROBADA → pasa a 22, correo al IP y auditoría', async () => {
      const protocolos: ProtocoloFalso[] = [
        { id: 1, estado_id: 17, vencimiento: '2026-12-17' },
      ];
      const sqls = baseFalsa(protocolos);

      const r = await service.expireProtocolsWithoutRenewal(
        new Date('2026-12-18T13:00:00.000Z'),
      );

      expect(r).toEqual({
        fechaReferencia: '2026-12-18',
        protocolosVencidos: 1,
        correosEnviados: 1,
        correosFallidos: 0,
      });
      expect(protocolos[0].estado_id).toBe(22);
      expect(sqls[0]).toContain('vig.fecha_vencimiento_aprobacion < $1::date');
      expect(email.sendHtml).toHaveBeenCalledWith(
        'ip1@e2e-sg14.test',
        expect.stringContaining('Aprobación vencida sin renovación'),
        expect.stringContaining('ZZ-TEST-1'),
      );
      expect(auditadosVencidos()).toHaveLength(1);
      expect(audit.createLog).toHaveBeenCalledWith(
        expect.objectContaining({
          action: ACCION_PROTOCOLO_VENCIDO_SIN_RENOVACION,
          table: 'protocolos',
          recordId: 1,
        }),
      );
    });

    it('SG14-X-02: con solicitud APROBADA para esa fecha de vencimiento → no se toca', async () => {
      const protocolos: ProtocoloFalso[] = [
        {
          id: 2,
          estado_id: 17,
          vencimiento: '2026-12-17',
          renovacionAprobadaPara: '2026-12-17',
        },
      ];
      baseFalsa(protocolos);

      const r = await service.expireProtocolsWithoutRenewal(
        new Date('2026-12-18T13:00:00.000Z'),
      );

      expect(r.protocolosVencidos).toBe(0);
      expect(protocolos[0].estado_id).toBe(17);
      expect(email.sendHtml).not.toHaveBeenCalled();
      expect(auditadosVencidos()).toHaveLength(0);
    });

    it('SG14-X-03: vence hoy (no antes de hoy) → no se toca', async () => {
      const protocolos: ProtocoloFalso[] = [
        { id: 3, estado_id: 17, vencimiento: '2026-12-18' },
      ];
      baseFalsa(protocolos);

      const r = await service.expireProtocolsWithoutRenewal(
        new Date('2026-12-18T13:00:00.000Z'),
      );

      expect(r.protocolosVencidos).toBe(0);
      expect(protocolos[0].estado_id).toBe(17);
    });

    it('SG14-X-04: idempotente — ya en 22 (o segunda corrida) no re-notifica ni re-audita', async () => {
      const protocolos: ProtocoloFalso[] = [
        { id: 4, estado_id: 22, vencimiento: '2026-12-10' },
        { id: 5, estado_id: 17, vencimiento: '2026-12-10' },
      ];
      baseFalsa(protocolos);
      const ahora = new Date('2026-12-18T13:00:00.000Z');

      const r1 = await service.expireProtocolsWithoutRenewal(ahora);
      const r2 = await service.expireProtocolsWithoutRenewal(ahora);

      expect(r1.protocolosVencidos).toBe(1);
      expect(r2.protocolosVencidos).toBe(0);
      expect(email.sendHtml).toHaveBeenCalledTimes(1);
      expect(email.sendHtml).toHaveBeenCalledWith(
        'ip5@e2e-sg14.test',
        expect.any(String),
        expect.any(String),
      );
      expect(auditadosVencidos()).toHaveLength(1);
    });

    it('SG14-X-05: si falla el correo audita PROTOCOL_EXPIRED_NO_RENEWAL_EMAIL_FAILED sin reintento', async () => {
      baseFalsa([{ id: 6, estado_id: 17, vencimiento: '2026-12-17' }]);
      email.sendHtml.mockRejectedValueOnce(new Error('SMTP timeout'));

      const r = await service.expireProtocolsWithoutRenewal(
        new Date('2026-12-18T13:00:00.000Z'),
      );

      expect(r.correosEnviados).toBe(0);
      expect(r.correosFallidos).toBe(1);
      expect(email.sendHtml).toHaveBeenCalledTimes(1);
      expect(audit.createLog).toHaveBeenCalledWith(
        expect.objectContaining({
          action: ACCION_FALLO_CORREO_VENCIDO_SIN_RENOVACION,
          table: 'protocolos',
          recordId: 6,
        }),
      );
      expect(auditadosVencidos()).toHaveLength(1);
    });

    it('SG14-X-06: runDailyCheck corre el vencimiento de protocolos aunque falle el de hitos', async () => {
      const protocolos: ProtocoloFalso[] = [
        { id: 7, estado_id: 17, vencimiento: '2026-12-17' },
      ];
      jest
        .spyOn(service, 'checkAndExpire')
        .mockRejectedValueOnce(new Error('fallo de hitos'));
      baseFalsa(protocolos);
      dataSource.query.mockResolvedValueOnce([
        { ahora: new Date('2026-12-18T13:00:00.000Z') },
      ]);

      await service.runDailyCheck();

      expect(protocolos[0].estado_id).toBe(22);
    });

    it('SG14-X-07 (v1.7.55): duración 12, 6 o NULL vencida sin renovación → no pasa a 22, sin correo ni auditoría', async () => {
      const protocolos: ProtocoloFalso[] = [
        { id: 8, estado_id: 17, vencimiento: '2026-12-17', duracion: 12 },
        { id: 9, estado_id: 17, vencimiento: '2026-12-10', duracion: 6 },
        { id: 10, estado_id: 17, vencimiento: '2026-12-17', duracion: null },
      ];
      const sqls = baseFalsa(protocolos);

      const r = await service.expireProtocolsWithoutRenewal(
        new Date('2026-12-18T13:00:00.000Z'),
      );

      expect(r.protocolosVencidos).toBe(0);
      expect(protocolos.map((p) => p.estado_id)).toEqual([17, 17, 17]);
      expect(email.sendHtml).not.toHaveBeenCalled();
      expect(auditadosVencidos()).toHaveLength(0);
      // El filtro está dentro del UPDATE … FROM y usa la constante de SG13.
      expect(sqls[0]).toContain('vig.duracion_proyecto_meses > $4');
      expect(MIN_DURACION_RENOVACION_MESES).toBe(12);
    });

    it('SG14-X-08 (v1.7.55): duración 13 (límite superior a 12) sí pasa a 22; la de 12 no', async () => {
      const protocolos: ProtocoloFalso[] = [
        { id: 11, estado_id: 17, vencimiento: '2026-12-17', duracion: 13 },
        { id: 12, estado_id: 17, vencimiento: '2026-12-17', duracion: 12 },
      ];
      baseFalsa(protocolos);

      const r = await service.expireProtocolsWithoutRenewal(
        new Date('2026-12-18T13:00:00.000Z'),
      );

      expect(r.protocolosVencidos).toBe(1);
      expect(protocolos.map((p) => p.estado_id)).toEqual([22, 17]);
      expect(auditadosVencidos()).toHaveLength(1);
    });
  });
});
