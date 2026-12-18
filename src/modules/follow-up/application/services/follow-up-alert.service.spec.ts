import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { AuditService } from '../../../audit/application/services/audit.service';
import { IEmailServicePort } from '../../../notifications/domain/ports/email.service.port';
import {
  SP_AVISO_HITO_SEGUIMIENTO_OFFSET_1,
  SP_AVISO_HITO_SEGUIMIENTO_OFFSET_2,
  SystemParamsService,
} from '../../../sistema/application/services/system-params.service';
import {
  ACCION_FALLO_AVISO_HITO,
  FollowUpAlertService,
} from './follow-up-alert.service';

/**
 * TSK-016-SG10 — spec-003 RF-ALR / RF-15.1 (v1.7.47, decisiones 86 a 95). Reloj fijo: jueves
 * 17/12/2026 10:00 en Ecuador. La base se simula: la consulta devuelve los hitos dados y el INSERT
 * respeta UNIQUE (agenda_entregable_id, offset_dias).
 */
const AHORA = new Date('2026-12-17T15:00:00.000Z');
const HOY = '2026-12-17';

interface HitoPrueba {
  id?: number;
  estado?: string;
  vence: string;
  enviados?: number[];
  email?: string | null;
}

function sumarDias(fecha: string, dias: number): string {
  const d = new Date(`${fecha}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

function armar(
  hitos: HitoPrueba[],
  umbrales: [number, number] = [15, 1],
  /** Filas que otra ejecución ya insertó y que la consulta no vio. */
  registradasPorOtro: string[] = [],
) {
  const registradas = new Set<string>(registradasPorOtro);
  for (const h of hitos) {
    for (const o of h.enviados ?? []) registradas.add(`${h.id ?? 1}:${o}`);
  }
  const consultas: unknown[][] = [];
  const query = jest.fn((sql: string, params: unknown[] = []) => {
    if (sql.includes('SELECT NOW()')) {
      return Promise.resolve([{ ahora: AHORA }]);
    }
    if (sql.includes('FROM seguimiento.agenda_entregables ae')) {
      consultas.push(params);
      return Promise.resolve(
        hitos.map((h) => ({
          id: h.id ?? 1,
          protocolo_id: 40,
          tipo_hito: 'INFORME_AVANCE',
          numero_secuencia: 2,
          estado: h.estado ?? 'PENDIENTE',
          fecha_vencimiento: h.vence,
          codigo_ceish: 'CEISH-ZZ-1',
          nombres_completos: 'ZZ_TEST <Investigador>',
          email_institucional:
            h.email === undefined ? 'inv@e2e-sg10.test' : h.email,
          enviados: h.enviados ?? [],
        })),
      );
    }
    if (sql.includes('INSERT INTO seguimiento.alertas_hitos_enviadas')) {
      const [hitoId, offsets] = params as [number, number[]];
      const insertadas = offsets.filter((o) => {
        const clave = `${hitoId}:${o}`;
        if (registradas.has(clave)) return false;
        registradas.add(clave);
        return true;
      });
      return Promise.resolve(insertadas.map((o) => ({ offset_dias: o })));
    }
    return Promise.reject(new Error(`SQL inesperado: ${sql}`));
  });
  const get = jest.fn((clave: string) =>
    clave === SP_AVISO_HITO_SEGUIMIENTO_OFFSET_1 ? umbrales[0] : umbrales[1],
  );
  const sendHtml = jest.fn().mockResolvedValue(undefined);
  const createLog = jest.fn().mockResolvedValue(undefined);
  const service = new FollowUpAlertService(
    { query } as unknown as DataSource,
    { get } as unknown as SystemParamsService,
    { sendHtml } as unknown as IEmailServicePort,
    { createLog } as unknown as AuditService,
    {
      get: (_k: string, porDefecto: string) => porDefecto,
    } as unknown as ConfigService,
  );
  const inserts = () =>
    query.mock.calls
      .filter(([sql]) => sql.includes('INSERT INTO'))
      .map(([, params]) => params as [number, number[]]);
  return {
    service,
    query,
    get,
    sendHtml,
    createLog,
    registradas,
    consultas,
    inserts,
  };
}

describe('FollowUpAlertService.checkAndNotify (TSK-016-SG10)', () => {
  // [caso, días que faltan, umbrales ya enviados, umbrales que quedan registrados]
  it.each([
    ['faltan 15 → aviso de 15', 15, [], [15]],
    ['faltan 12 sin aviso → aviso de 15', 12, [], [15]],
    [
      'faltan 1 sin ninguno → solo aviso de 1; se registra también el de 15',
      1,
      [],
      [1, 15],
    ],
    ['faltan 1 con el de 15 enviado → aviso de 1', 1, [15], [1, 15]],
    ['vence hoy (día 0) sin el de 1 → aviso de 1', 0, [15], [1, 15]],
  ])('%s; un solo correo', async (_caso, dias, enviados, registrados) => {
    const t = armar([{ vence: sumarDias(HOY, dias), enviados }]);

    const r = await t.service.checkAndNotify(AHORA);

    expect(t.sendHtml).toHaveBeenCalledTimes(1);
    // Se intenta registrar cada umbral alcanzado; los ya enviados chocan con el UNIQUE.
    expect(t.inserts()).toEqual([[1, registrados]]);
    expect([...t.registradas].sort()).toEqual(
      registrados.map((o) => `1:${o}`).sort(),
    );
    expect(r).toEqual({
      fechaReferencia: HOY,
      hitosRevisados: 1,
      avisosEnviados: 1,
      avisosFallidos: 0,
    });
    const [, asunto, html] = t.sendHtml.mock.calls[0] as string[];
    expect(html).toContain(`<b>Días restantes:</b> ${dias}<`);
    expect(asunto).toContain(dias === 0 ? 'vence hoy' : `vence en ${dias}`);
  });

  it.each([
    ['faltan 16', 16, []],
    ['faltan 12 con el de 15 enviado', 12, [15]],
    ['faltan 1 con los dos enviados', 1, [1, 15]],
    ['fecha pasada (ayer)', -1, []],
  ])('%s → nada', async (_caso, dias, enviados) => {
    const t = armar([{ vence: sumarDias(HOY, dias), enviados }]);

    const r = await t.service.checkAndNotify(AHORA);

    expect(t.sendHtml).not.toHaveBeenCalled();
    expect(t.inserts()).toEqual([]);
    expect(r.avisosEnviados).toBe(0);
  });

  it.each(['PRESENTADO', 'APROBADO', 'CIERRE_DEFINITIVO', 'VENCIDO'])(
    'hito %s → nada, aunque falte 1 día',
    async (estado) => {
      const t = armar([{ estado, vence: sumarDias(HOY, 1) }]);

      await t.service.checkAndNotify(AHORA);

      expect(t.sendHtml).not.toHaveBeenCalled();
      expect(t.inserts()).toEqual([]);
    },
  );

  it('hito OBSERVADO dentro del plazo → aviso', async () => {
    const t = armar([{ estado: 'OBSERVADO', vence: sumarDias(HOY, 15) }]);

    await t.service.checkAndNotify(AHORA);

    expect(t.sendHtml).toHaveBeenCalledTimes(1);
    expect(t.inserts()).toEqual([[1, [15]]]);
  });

  it('usa los parámetros: con 10 y 2, faltan 12 → nada, faltan 10 → aviso de 10, faltan 2 → aviso de 2', async () => {
    const t = armar(
      [
        { id: 1, vence: sumarDias(HOY, 12) },
        { id: 2, vence: sumarDias(HOY, 10) },
        { id: 3, vence: sumarDias(HOY, 2), enviados: [10] },
      ],
      [10, 2],
    );

    await t.service.checkAndNotify(AHORA);

    expect(t.get).toHaveBeenCalledWith(SP_AVISO_HITO_SEGUIMIENTO_OFFSET_1);
    expect(t.get).toHaveBeenCalledWith(SP_AVISO_HITO_SEGUIMIENTO_OFFSET_2);
    expect(t.consultas).toEqual([[HOY, 10]]);
    expect(t.inserts()).toEqual([
      [2, [10]],
      [3, [2, 10]],
    ]);
    expect(t.sendHtml).toHaveBeenCalledTimes(2);
  });

  it('el día es el de America/Guayaquil: a las 21:00 del 17/12 en Ecuador (18/12 en UTC), un hito que vence el 02/01 está a 16 días', async () => {
    const t = armar([{ vence: '2027-01-02' }]);

    const r = await t.service.checkAndNotify(
      new Date('2026-12-18T02:00:00.000Z'),
    );

    expect(r.fechaReferencia).toBe('2026-12-17');
    expect(t.consultas[0][0]).toBe('2026-12-17');
    expect(t.sendHtml).not.toHaveBeenCalled();
  });

  it('sin reloj usa NOW() de la base', async () => {
    const t = armar([{ vence: sumarDias(HOY, 15) }]);

    const r = await t.service.checkAndNotify();

    expect(t.query.mock.calls[0][0]).toContain('SELECT NOW()');
    expect(r.fechaReferencia).toBe(HOY);
    expect(t.sendHtml).toHaveBeenCalledTimes(1);
  });

  it('registra antes de enviar; si otra ejecución ya registró el umbral, no envía', async () => {
    const t = armar([{ vence: sumarDias(HOY, 15) }]);
    await t.service.checkAndNotify(AHORA);
    const insert = t.query.mock.calls.findIndex(([sql]) =>
      sql.includes('INSERT INTO'),
    );
    expect(t.query.mock.invocationCallOrder[insert]).toBeLessThan(
      t.sendHtml.mock.invocationCallOrder[0],
    );

    const otra = armar([{ vence: sumarDias(HOY, 15) }], [15, 1], ['1:15']);
    const r = await otra.service.checkAndNotify(AHORA);
    expect(otra.inserts()).toEqual([[1, [15]]]);
    expect(otra.sendHtml).not.toHaveBeenCalled();
    expect(r.avisosEnviados).toBe(0);
  });

  it('un solo correo, al investigador principal, con código, informe, fecha límite, días restantes y enlace (texto escapado)', async () => {
    const t = armar([{ vence: '2026-12-29' }]);

    await t.service.checkAndNotify(AHORA);

    expect(t.sendHtml).toHaveBeenCalledTimes(1);
    const [destino, asunto, html] = t.sendHtml.mock.calls[0] as string[];
    expect(destino).toBe('inv@e2e-sg10.test');
    expect(asunto).toBe(
      'CEISH: Recordatorio — Informe periódico de avance n.º 2 vence en 12 días — Protocolo CEISH-ZZ-1',
    );
    expect(html).toContain('ZZ_TEST &lt;Investigador&gt;');
    expect(html).toContain('<b>Protocolo:</b> CEISH-ZZ-1');
    expect(html).toContain('<b>Informe:</b> Informe periódico de avance n.º 2');
    expect(html).toContain('<b>Fecha límite:</b> 29/12/2026');
    expect(html).toContain('<b>Días restantes:</b> 12');
    expect(html).toContain(
      'https://localhost:4200/dashboard/protocols/workspace/40/follow-up',
    );
  });

  it('sin correo del investigador → no registra ni envía', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    const t = armar([{ vence: sumarDias(HOY, 1), email: null }]);

    await t.service.checkAndNotify(AHORA);

    expect(t.inserts()).toEqual([]);
    expect(t.sendHtml).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it('si el correo falla: log y auditoría, la fila queda y los demás hitos siguen', async () => {
    const error = jest.spyOn(Logger.prototype, 'error').mockImplementation();
    const t = armar([
      { id: 1, vence: sumarDias(HOY, 1) },
      { id: 2, vence: sumarDias(HOY, 15) },
    ]);
    t.sendHtml.mockRejectedValueOnce(new Error('SMTP caído'));

    const r = await t.service.checkAndNotify(AHORA);

    expect(r).toMatchObject({ avisosEnviados: 1, avisosFallidos: 1 });
    expect(t.registradas.has('1:1')).toBe(true);
    expect(t.sendHtml).toHaveBeenCalledTimes(2);
    expect(error).toHaveBeenCalledTimes(1);
    expect(t.createLog).toHaveBeenCalledWith({
      action: ACCION_FALLO_AVISO_HITO,
      table: 'agenda_entregables',
      recordId: 1,
      protocolCode: 'CEISH-ZZ-1',
      newData: { offsetDias: 1, error: 'Error: SMTP caído' },
    });
    error.mockRestore();
  });
});
