/* eslint-disable @typescript-eslint/require-await, @typescript-eslint/unbound-method */
import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { Permission } from '../../../../shared/enums/permission.enum';
import { IEmailServicePort } from '../../../notifications/domain/ports/email.service.port';
import { PronunciamientoSolicitudRenovacion } from '../dtos/process-renewal-verdict.dto';
import { EstadoSolicitudRenovacion } from '../../domain/solicitud-renovacion.enums';
import { GenerateScheduleUseCase } from './generate-schedule.use-case';
import {
  ACCION_RENEWAL_VERDICT_RECORDED,
  MENSAJE_SIN_PERMISO_PLENO,
  MENSAJE_SOLICITUD_NO_ENCONTRADA,
  MENSAJE_SOLICITUD_NO_EN_PLENO,
  ProcessRenewalVerdictUseCase,
} from './process-renewal-verdict.use-case';

/**
 * TSK-016-SG14 — spec-003 RF-16.3 (v1.7.54). La E2E en test/follow-up-renewal.e2e-spec.ts cubre el
 * flujo feliz contra la base real; aquí se cubren los caminos que necesitan reloj fijo o doubles
 * (fallo del correo, pronunciamiento repetido, estado inválido, sin permiso).
 */
describe('ProcessRenewalVerdictUseCase (TSK-016-SG14)', () => {
  const ahora = new Date('2026-12-23T10:00:00-05:00');

  function armar(opciones?: {
    solicitud?: {
      id?: string;
      protocolo_id?: number;
      version_id?: number;
      estado?: EstadoSolicitudRenovacion;
      fecha_vencimiento_aprobacion?: string;
    };
    emailFalla?: boolean;
    emailDisponible?: boolean;
  }) {
    const solicitud = {
      id: opciones?.solicitud?.id ?? '77',
      protocolo_id: opciones?.solicitud?.protocolo_id ?? 3,
      version_id: opciones?.solicitud?.version_id ?? 9,
      estado: opciones?.solicitud?.estado ?? EstadoSolicitudRenovacion.EN_PLENO,
      fecha_vencimiento_aprobacion:
        opciones?.solicitud?.fecha_vencimiento_aprobacion ?? '2028-01-15',
    };
    const consultas: string[] = [];
    const updates: Array<{ sql: string; params: unknown[] }> = [];
    const qr = {
      connect: jest.fn().mockResolvedValue(undefined),
      startTransaction: jest.fn().mockResolvedValue(undefined),
      commitTransaction: jest.fn().mockResolvedValue(undefined),
      rollbackTransaction: jest.fn().mockResolvedValue(undefined),
      release: jest.fn().mockResolvedValue(undefined),
      query: jest.fn(async (sql: string, params: unknown[]) => {
        consultas.push(sql);
        if (sql.includes('FROM seguimiento.solicitudes_renovacion')) {
          return [solicitud];
        }
        if (sql.includes('FROM resolucion.resoluciones')) {
          return [
            {
              id: 101,
              tipo_resolucion_id: 2,
              duracion_proyecto_meses: 24,
              periodo_seguimiento_dias: 180,
            },
          ];
        }
        if (sql.includes('INSERT INTO resolucion.resoluciones')) {
          updates.push({ sql, params });
          return [{ id: 202 }];
        }
        if (sql.includes('UPDATE seguimiento.solicitudes_renovacion')) {
          updates.push({ sql, params });
          return [{ fecha_pronunciamiento: ahora }];
        }
        return [];
      }),
    };

    const dataSource = {
      createQueryRunner: () => qr,
      query: jest.fn(async () => {
        if (opciones?.emailDisponible === false) {
          return [
            {
              codigo_ceish: 'CEISH-TEST',
              nombres_completos: 'ZZ_TEST <Persona>',
              email_institucional: null,
            },
          ];
        }
        return [
          {
            codigo_ceish: 'CEISH-TEST',
            nombres_completos: 'ZZ_TEST <Persona>',
            email_institucional: 'ip@e2e-sg14.test',
          },
        ];
      }),
    } as unknown as DataSource;

    const generateSchedule = {
      execute: jest.fn(async () => ({
        status: 'CREATED',
        approvalExpiryDate: '2029-01-15',
        milestones: 2,
      })),
    } as unknown as GenerateScheduleUseCase;

    const email = {
      sendHtml: jest.fn(async () => {
        if (opciones?.emailFalla) throw new Error('smtp caído');
      }),
      sendPlain: jest.fn(),
    } as unknown as IEmailServicePort;

    const audit = {
      createLog: jest.fn(async () => undefined),
    } as unknown as {
      createLog: jest.Mock;
    } & { createLog: (args: unknown) => Promise<void> };

    const useCase = new ProcessRenewalVerdictUseCase(
      dataSource,
      generateSchedule,
      email,
      audit as unknown as never,
    );
    return { useCase, qr, dataSource, generateSchedule, email, audit, updates };
  }

  it('SG14-V-01: aprobado inserta nueva resolución, genera agenda y marca APROBADA', async () => {
    const h = armar();
    const resultado = await h.useCase.execute(
      3,
      {
        pronunciamiento: PronunciamientoSolicitudRenovacion.APROBADO,
      },
      { id: 42, permissions: [Permission.PLENO_RESULTADO_REGISTRAR] },
    );
    expect(resultado.estado).toBe(EstadoSolicitudRenovacion.APROBADA);
    expect(resultado.nuevaResolucionId).toBe(202);
    expect(resultado.nuevaFechaVencimientoAprobacion).toBe('2029-01-15');
    expect(h.generateSchedule.execute).toHaveBeenCalledWith(h.qr, {
      protocolId: 3,
      versionId: 9,
      resolutionId: 202,
      renewal: { aprobacionEfectiva: '2028-01-15', vigenciaAnios: 1 },
    });
    const insert = h.updates.find((u) =>
      u.sql.includes('INSERT INTO resolucion.resoluciones'),
    )!;
    expect(insert.params).toEqual([3, 9, 2, 1, 180, 24]);
    expect(h.qr.commitTransaction).toHaveBeenCalled();
    expect(h.email.sendHtml).toHaveBeenCalled();
    expect(h.audit.createLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: ACCION_RENEWAL_VERDICT_RECORDED }),
    );
  });

  it('SG14-V-02: rechazado con motivo marca RECHAZADA y no toca resoluciones ni agenda', async () => {
    const h = armar();
    const resultado = await h.useCase.execute(
      3,
      {
        pronunciamiento: PronunciamientoSolicitudRenovacion.RECHAZADO,
        motivo: '   No cumple con los informes de avance.   ',
      },
      { id: 42, permissions: [Permission.PLENO_RESULTADO_REGISTRAR] },
    );
    expect(resultado.estado).toBe(EstadoSolicitudRenovacion.RECHAZADA);
    expect(resultado.pronunciamientoMotivo).toBe(
      'No cumple con los informes de avance.',
    );
    expect(resultado.nuevaResolucionId).toBeUndefined();
    expect(h.generateSchedule.execute).not.toHaveBeenCalled();
    // No se insertó una nueva resolución.
    expect(
      h.updates.find((u) =>
        u.sql.includes('INSERT INTO resolucion.resoluciones'),
      ),
    ).toBeUndefined();
  });

  it('SG14-V-03: rechazado sin motivo → 409 (defensa en profundidad del DTO)', async () => {
    const h = armar();
    await expect(
      h.useCase.execute(
        3,
        {
          pronunciamiento: PronunciamientoSolicitudRenovacion.RECHAZADO,
          motivo: '   ',
        },
        { id: 42, permissions: [Permission.PLENO_RESULTADO_REGISTRAR] },
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    // No hubo transacción.
    expect(h.qr.startTransaction).not.toHaveBeenCalled();
  });

  it('SG14-V-04: pronunciamiento repetido (solicitud APROBADA) → 409', async () => {
    const h = armar({
      solicitud: { estado: EstadoSolicitudRenovacion.APROBADA },
    });
    await expect(
      h.useCase.execute(
        3,
        { pronunciamiento: PronunciamientoSolicitudRenovacion.APROBADO },
        { id: 42, permissions: [Permission.PLENO_RESULTADO_REGISTRAR] },
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(h.qr.rollbackTransaction).toHaveBeenCalled();
  });

  it('SG14-V-05: estado SOLICITADA (no EN_PLENO aún) → 409 sin modificar nada', async () => {
    const h = armar({
      solicitud: { estado: EstadoSolicitudRenovacion.SOLICITADA },
    });
    await expect(
      h.useCase.execute(
        3,
        { pronunciamiento: PronunciamientoSolicitudRenovacion.APROBADO },
        { id: 42, permissions: [Permission.PLENO_RESULTADO_REGISTRAR] },
      ),
    ).rejects.toMatchObject({
      message: MENSAJE_SOLICITUD_NO_EN_PLENO,
    });
    expect(h.generateSchedule.execute).not.toHaveBeenCalled();
  });

  it('SG14-V-06: sin solicitud → 404', async () => {
    const h = armar();
    // Sobrescribe para devolver vacío.
    (h.qr.query as jest.Mock).mockImplementation(async (sql: string) => {
      if (sql.includes('FROM seguimiento.solicitudes_renovacion')) return [];
      return [];
    });
    await expect(
      h.useCase.execute(
        3,
        { pronunciamiento: PronunciamientoSolicitudRenovacion.APROBADO },
        { id: 42, permissions: [Permission.PLENO_RESULTADO_REGISTRAR] },
      ),
    ).rejects.toMatchObject({
      message: MENSAJE_SOLICITUD_NO_ENCONTRADA,
    });
    expect(h.generateSchedule.execute).not.toHaveBeenCalled();
  });

  it('SG14-V-07: sin permiso PLENO_RESULTADO_REGISTRAR → 403 sin tocar la base', async () => {
    const h = armar();
    await expect(
      h.useCase.execute(
        3,
        { pronunciamiento: PronunciamientoSolicitudRenovacion.APROBADO },
        { id: 42, permissions: [] },
      ),
    ).rejects.toMatchObject({
      message: MENSAJE_SIN_PERMISO_PLENO,
    });
    expect(h.qr.query).not.toHaveBeenCalled();
  });

  it('SG14-V-08: correo del investigador falla tras commit → el pronunciamiento queda', async () => {
    const h = armar({ emailFalla: true });
    const resultado = await h.useCase.execute(
      3,
      { pronunciamiento: PronunciamientoSolicitudRenovacion.APROBADO },
      { id: 42, permissions: [Permission.PLENO_RESULTADO_REGISTRAR] },
    );
    expect(resultado.estado).toBe(EstadoSolicitudRenovacion.APROBADA);
    expect(h.qr.commitTransaction).toHaveBeenCalled();
    expect(h.qr.rollbackTransaction).not.toHaveBeenCalled();
    expect(h.audit.createLog).toHaveBeenCalled();
  });

  it('SG14-V-09: aprobación verifica permiso y lanza 403 cuando el usuario no es Secretaría', async () => {
    const h = armar();
    await expect(
      h.useCase.execute(
        3,
        { pronunciamiento: PronunciamientoSolicitudRenovacion.APROBADO },
        { id: 42, permissions: [Permission.SEGUIMIENTO_RENOVACIONES] },
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('SG14-V-10: sin correo del investigador no llama al servicio pero no revierte', async () => {
    const h = armar({ emailDisponible: false });
    const resultado = await h.useCase.execute(
      3,
      { pronunciamiento: PronunciamientoSolicitudRenovacion.APROBADO },
      { id: 42, permissions: [Permission.PLENO_RESULTADO_REGISTRAR] },
    );
    expect(resultado.estado).toBe(EstadoSolicitudRenovacion.APROBADA);
    expect(h.email.sendHtml).not.toHaveBeenCalled();
  });

  it('SG14-V-11: solicitud sin resolución original encontrada no bloquea (la cadena puede continuar)', async () => {
    // Si la resolución original no se encuentra (migración antigua), el use case sigue y pasa NULL
    // en tipo_resolucion_id/periodo/duración; la agenda aún se genera con los defaults del compute.
    const h = armar();
    (h.qr.query as jest.Mock).mockImplementation(async (sql: string) => {
      if (sql.includes('FROM seguimiento.solicitudes_renovacion')) {
        return [
          {
            id: '77',
            protocolo_id: 3,
            version_id: 9,
            estado: EstadoSolicitudRenovacion.EN_PLENO,
            fecha_vencimiento_aprobacion: '2028-01-15',
          },
        ];
      }
      if (sql.includes('FROM resolucion.resoluciones')) {
        return [];
      }
      if (sql.includes('INSERT INTO resolucion.resoluciones'))
        return [{ id: 202 }];
      if (sql.includes('UPDATE seguimiento.solicitudes_renovacion')) {
        return [{ fecha_pronunciamiento: ahora }];
      }
      return [];
    });
    const resultado = await h.useCase.execute(
      3,
      { pronunciamiento: PronunciamientoSolicitudRenovacion.APROBADO },
      { id: 42, permissions: [Permission.PLENO_RESULTADO_REGISTRAR] },
    );
    expect(resultado.estado).toBe(EstadoSolicitudRenovacion.APROBADA);
  });

  describe('TSK-016-SG14b (v1.7.57, decisión 138): veredicto APLAZADO', () => {
    const lector = {
      id: 42,
      permissions: [Permission.PLENO_RESULTADO_REGISTRAR],
    };

    it('SG14b-V-12: APLAZADO con motivo marca APLAZADA con pronunciada_por y motivo, sin resolución ni agenda, y avisa al IP', async () => {
      const h = armar();
      const resultado = await h.useCase.execute(
        3,
        {
          pronunciamiento: PronunciamientoSolicitudRenovacion.APLAZADO,
          motivo: '  Falta el informe del monitor.  ',
        },
        lector,
      );

      expect(resultado.estado).toBe(EstadoSolicitudRenovacion.APLAZADA);
      expect(resultado.pronunciamiento).toBe(
        PronunciamientoSolicitudRenovacion.APLAZADO,
      );
      expect(resultado.pronunciamientoMotivo).toBe(
        'Falta el informe del monitor.',
      );
      expect(resultado.nuevaResolucionId).toBeUndefined();
      expect(h.generateSchedule.execute).not.toHaveBeenCalled();
      expect(
        h.updates.find((u) =>
          u.sql.includes('INSERT INTO resolucion.resoluciones'),
        ),
      ).toBeUndefined();
      const update = h.updates.find((u) =>
        u.sql.includes('UPDATE seguimiento.solicitudes_renovacion'),
      )!;
      expect(update.params).toEqual([
        '77',
        EstadoSolicitudRenovacion.APLAZADA,
        42,
        'Falta el informe del monitor.',
      ]);
      expect(h.qr.commitTransaction).toHaveBeenCalled();
      expect(h.email.sendHtml).toHaveBeenCalledWith(
        'ip@e2e-sg14.test',
        expect.any(String),
        expect.stringContaining('<b>Pronunciamiento:</b> Aplazado'),
      );
      expect(h.audit.createLog).toHaveBeenCalledWith(
        expect.objectContaining({
          action: ACCION_RENEWAL_VERDICT_RECORDED,
          newData: expect.objectContaining({
            estado: EstadoSolicitudRenovacion.APLAZADA,
            pronunciamiento: PronunciamientoSolicitudRenovacion.APLAZADO,
          }) as unknown,
        }),
      );
    });

    it('SG14b-V-13: APLAZADO sin motivo → 409 con su propio mensaje, sin transacción', async () => {
      const h = armar();
      await expect(
        h.useCase.execute(
          3,
          {
            pronunciamiento: PronunciamientoSolicitudRenovacion.APLAZADO,
            motivo: '  ',
          },
          lector,
        ),
      ).rejects.toMatchObject({
        message:
          'El motivo es obligatorio cuando el pronunciamiento es APLAZADO.',
      });
      expect(h.qr.startTransaction).not.toHaveBeenCalled();
    });

    it('SG14b-V-14: RECHAZADO sin motivo conserva su mensaje de siempre', async () => {
      const h = armar();
      await expect(
        h.useCase.execute(
          3,
          { pronunciamiento: PronunciamientoSolicitudRenovacion.RECHAZADO },
          lector,
        ),
      ).rejects.toMatchObject({
        message:
          'El motivo es obligatorio cuando el pronunciamiento es RECHAZADO.',
      });
    });

    it('SG14b-V-15: la búsqueda incluye APLAZADA; un PATCH sobre una solicitud APLAZADA → 409 no está en el pleno', async () => {
      const h = armar({
        solicitud: { estado: EstadoSolicitudRenovacion.APLAZADA },
      });
      await expect(
        h.useCase.execute(
          3,
          { pronunciamiento: PronunciamientoSolicitudRenovacion.APROBADO },
          lector,
        ),
      ).rejects.toMatchObject({ message: MENSAJE_SOLICITUD_NO_EN_PLENO });
      const [, params] = (h.qr.query as jest.Mock).mock.calls.find(
        ([sql]: [string]) =>
          sql.includes('FROM seguimiento.solicitudes_renovacion'),
      ) as [string, unknown[]];
      expect(params[1]).toContain(EstadoSolicitudRenovacion.APLAZADA);
      expect(h.generateSchedule.execute).not.toHaveBeenCalled();
    });
  });
});

// Evita el aviso de referencia cruzada con NotFoundException al re-exportar.
void NotFoundException;
