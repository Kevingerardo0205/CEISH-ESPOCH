import { Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { IEmailServicePort } from '../../../notifications/domain/ports/email.service.port';
import {
  SP_AVISO_HITO_SEGUIMIENTO_OFFSET_1,
  SP_AVISO_HITO_SEGUIMIENTO_OFFSET_2,
  SP_PLAZO_OBSERVACIONES_SEGUIMIENTO,
  SystemParamsService,
} from '../../../sistema/application/services/system-params.service';
import { PronunciamientoInformeSeguimiento } from '../../domain/agenda-entregable.enums';
import { RecordDeliverableVerdictUseCase } from './record-deliverable-verdict.use-case';

/**
 * TSK-016-SG09 — spec-003 RF-15.3 (v1.7.44). Lo que la E2E no puede fijar: el instante de la base
 * (día de America/Guayaquil distinto del día UTC) y el fallo del correo. El resto, en
 * test/follow-up-pronunciamiento-informe.e2e-spec.ts.
 */
describe('RecordDeliverableVerdictUseCase (TSK-016-SG09)', () => {
  const informe = {
    id: 7,
    protocolo_id: 3,
    agenda_entregable_id: 5,
    pronunciamiento: null,
  };

  function armar(ahora: Date, plazo: number, umbrales = [15, 1]) {
    const fechasHito: Array<string | null> = [];
    const avisosBorrados: unknown[] = [];
    const avisosInsertados: unknown[] = [];
    const qr = {
      connect: jest.fn().mockResolvedValue(undefined),
      startTransaction: jest.fn().mockResolvedValue(undefined),
      commitTransaction: jest.fn().mockResolvedValue(undefined),
      rollbackTransaction: jest.fn().mockResolvedValue(undefined),
      release: jest.fn().mockResolvedValue(undefined),
      query: jest.fn((sql: string, params: unknown[]) => {
        if (sql.includes('FOR UPDATE')) return Promise.resolve([informe]);
        if (sql.includes('UPDATE seguimiento.informes_entregados')) {
          return Promise.resolve([
            [{ fecha_pronunciamiento: ahora, ahora }],
            1,
          ]);
        }
        if (sql.includes('DELETE FROM seguimiento.alertas_hitos_enviadas')) {
          avisosBorrados.push(params[0]);
          return Promise.resolve([[], 0]);
        }
        if (sql.includes('INSERT INTO seguimiento.alertas_hitos_enviadas')) {
          avisosInsertados.push(params);
          return Promise.resolve([]);
        }
        fechasHito.push(params[2] as string | null);
        return Promise.resolve([
          [
            {
              tipo_hito: 'INFORME_INICIO',
              numero_secuencia: 1,
              estado: params[1],
              fecha_vencimiento: params[2] ?? '2026-12-01',
            },
          ],
          1,
        ]);
      }),
    };
    const dataSource = {
      createQueryRunner: () => qr,
      query: jest.fn((sql: string) => {
        if (sql.includes('FROM evaluacion.convocatorias')) {
          return Promise.resolve([
            { estado: 'PROGRAMADA', fecha_reunion: ahora, ahora },
          ]);
        }
        if (sql.includes('FROM evaluacion.convocatoria_protocolos')) {
          return Promise.resolve([informe]);
        }
        return Promise.resolve([
          {
            codigo_ceish: 'CEISH-TEST',
            nombres_completos: 'ZZ_TEST <Persona>',
            email_institucional: 'zz@e2e.test',
          },
        ]);
      }),
    };
    const parametros: Record<string, number> = {
      [SP_PLAZO_OBSERVACIONES_SEGUIMIENTO]: plazo,
      [SP_AVISO_HITO_SEGUIMIENTO_OFFSET_1]: umbrales[0],
      [SP_AVISO_HITO_SEGUIMIENTO_OFFSET_2]: umbrales[1],
    };
    const get = jest.fn((clave: string) => parametros[clave]);
    const sendHtml = jest.fn().mockResolvedValue(undefined);
    const useCase = new RecordDeliverableVerdictUseCase(
      dataSource as unknown as DataSource,
      { get } as unknown as SystemParamsService,
      { sendHtml } as unknown as IEmailServicePort,
    );
    return {
      useCase,
      qr,
      fechasHito,
      avisosBorrados,
      avisosInsertados,
      get,
      sendHtml,
    };
  }

  it('SG10: OBSERVADO borra los avisos previos del hito dentro de la transacción', async () => {
    const { useCase, qr, avisosBorrados } = armar(new Date(), 30);

    await useCase.execute('c', 'cp', {
      pronunciamiento: PronunciamientoInformeSeguimiento.OBSERVADO,
    });

    expect(avisosBorrados).toEqual([informe.agenda_entregable_id]);
    const borrado = qr.query.mock.calls.findIndex(([sql]) =>
      sql.includes('DELETE FROM seguimiento.alertas_hitos_enviadas'),
    );
    expect(qr.query.mock.invocationCallOrder[borrado]).toBeLessThan(
      qr.commitTransaction.mock.invocationCallOrder[0],
    );
  });

  it.each([
    PronunciamientoInformeSeguimiento.APROBADO,
    PronunciamientoInformeSeguimiento.CIERRE_DEFINITIVO,
  ])('SG10: %s no borra avisos', async (pronunciamiento) => {
    const { useCase, avisosBorrados } = armar(new Date(), 30);

    await useCase.execute('c', 'cp', { pronunciamiento });

    expect(avisosBorrados).toEqual([]);
  });

  it.each([
    // Jueves 17/12/2026 21:00 en Ecuador; en UTC ya es viernes 18: se cuenta desde el 17.
    ['2026-12-18T02:00:00.000Z', 15, '2027-01-01'],
    // Viernes 18/12/2026 10:00 en Ecuador: el sábado cuenta.
    ['2026-12-18T15:00:00.000Z', 1, '2026-12-19'],
    // Viernes + 15: cuentan los fines de semana y los feriados, y pasa el fin de año.
    ['2026-12-18T15:00:00.000Z', 15, '2027-01-02'],
  ])(
    'OBSERVADO en %s con plazo %i → fecha límite %s',
    async (instante, plazo, esperada) => {
      const { useCase, fechasHito, get } = armar(new Date(instante), plazo);

      const res = await useCase.execute('c', 'cp', {
        pronunciamiento: PronunciamientoInformeSeguimiento.OBSERVADO,
      });

      expect(get).toHaveBeenCalledWith(SP_PLAZO_OBSERVACIONES_SEGUIMIENTO);
      expect(fechasHito).toEqual([esperada]);
      expect(res.fechaVencimiento).toBe(esperada);
    },
  );

  it.each([
    [15, [15, 1], [15]],
    [20, [15, 1], []],
    [1, [15, 1], [15, 1]],
    // Los umbrales salen de los parámetros.
    [8, [10, 2], [10]],
    [15, [10, 2], []],
  ])(
    'SG09d: plazo %i con umbrales %j → avisos registrados %j, tras el borrado y antes del commit',
    async (plazo, umbrales, registrados) => {
      const { useCase, qr, avisosInsertados } = armar(
        new Date('2026-12-18T02:00:00.000Z'),
        plazo,
        umbrales,
      );

      await useCase.execute('c', 'cp', {
        pronunciamiento: PronunciamientoInformeSeguimiento.OBSERVADO,
      });

      expect(avisosInsertados).toEqual(
        registrados.length ? [[informe.agenda_entregable_id, registrados]] : [],
      );
      if (!registrados.length) return;
      const orden = (texto: string) =>
        qr.query.mock.invocationCallOrder[
          qr.query.mock.calls.findIndex(([sql]) => sql.includes(texto))
        ];
      const insercion = orden('INSERT INTO seguimiento.alertas_hitos_enviadas');
      expect(insercion).toBeGreaterThan(
        orden('DELETE FROM seguimiento.alertas_hitos_enviadas'),
      );
      expect(insercion).toBeLessThan(
        qr.commitTransaction.mock.invocationCallOrder[0],
      );
    },
  );

  it.each([
    PronunciamientoInformeSeguimiento.APROBADO,
    PronunciamientoInformeSeguimiento.CIERRE_DEFINITIVO,
  ])('SG09d: %s no registra avisos', async (pronunciamiento) => {
    const { useCase, avisosInsertados } = armar(new Date(), 1);

    await useCase.execute('c', 'cp', { pronunciamiento });

    expect(avisosInsertados).toEqual([]);
  });

  it.each([
    PronunciamientoInformeSeguimiento.APROBADO,
    PronunciamientoInformeSeguimiento.CIERRE_DEFINITIVO,
  ])('%s no cambia la fecha límite del hito', async (pronunciamiento) => {
    const { useCase, fechasHito } = armar(new Date(), 30);

    await useCase.execute('c', 'cp', { pronunciamiento });

    expect(fechasHito).toEqual([null]);
  });

  it('el correo escapa el texto libre y sale después del commit', async () => {
    const { useCase, qr, sendHtml } = armar(new Date(), 30);

    await useCase.execute('c', 'cp', {
      pronunciamiento: PronunciamientoInformeSeguimiento.OBSERVADO,
      observaciones: 'Falta <b>firma</b>',
    });

    const [destino, asunto, html] = sendHtml.mock.calls[0] as string[];
    expect(destino).toBe('zz@e2e.test');
    expect(asunto).toBe(
      'CEISH: Pronunciamiento sobre Informe de inicio de actividades — Protocolo CEISH-TEST',
    );
    expect(html).toContain('Falta &lt;b&gt;firma&lt;/b&gt;');
    expect(html).toContain('ZZ_TEST &lt;Persona&gt;');
    expect(sendHtml.mock.invocationCallOrder[0]).toBeGreaterThan(
      qr.commitTransaction.mock.invocationCallOrder[0],
    );
  });

  it('si el correo falla, el pronunciamiento se mantiene y la llamada no falla', async () => {
    const errorSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation();
    const { useCase, qr, sendHtml } = armar(new Date(), 30);
    sendHtml.mockRejectedValue(new Error('SMTP caído'));

    const res = await useCase.execute('c', 'cp', {
      pronunciamiento: PronunciamientoInformeSeguimiento.APROBADO,
    });

    expect(res.pronunciamiento).toBe('APROBADO');
    expect(qr.commitTransaction).toHaveBeenCalledTimes(1);
    expect(qr.rollbackTransaction).not.toHaveBeenCalled();
    expect(errorSpy).toHaveBeenCalledTimes(1);
    errorSpy.mockRestore();
  });
});
