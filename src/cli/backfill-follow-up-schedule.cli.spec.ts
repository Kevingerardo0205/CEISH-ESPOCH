import { DataSource } from 'typeorm';
import { GenerateScheduleUseCase } from '../modules/follow-up/application/use-cases/generate-schedule.use-case';
import { TipoHitoSeguimiento } from '../modules/follow-up/domain/agenda-entregable.enums';
import {
  ApprovedProtocol,
  BackfillFollowUpScheduleCli,
  parseBackfillArgs,
  runBackfillCli,
} from './backfill-follow-up-schedule.cli';

// typeorm-cli.config.ts carga .env: en las pruebas unitarias no se lee.
jest.mock('dotenv', () => ({ config: jest.fn() }));

/** TSK-016-SG03b — spec-003 RF-15.1 v1.7.43: comando de backfill de la agenda. */
describe('TSK-016-SG03b — backfill-follow-up-schedule.cli', () => {
  const HOY = '2027-04-01';

  function montar(protocols: ApprovedProtocol[]) {
    const qr = {
      isTransactionActive: true,
      startTransaction: jest.fn().mockResolvedValue(undefined),
      commitTransaction: jest.fn().mockResolvedValue(undefined),
      rollbackTransaction: jest.fn().mockResolvedValue(undefined),
      release: jest.fn().mockResolvedValue(undefined),
    };
    const generate = {
      preview: jest.fn().mockResolvedValue({
        status: 'PREVIEW',
        approvalExpiryDate: '2028-01-15',
        milestones: [
          {
            tipoHito: TipoHitoSeguimiento.INFORME_INICIO,
            numeroSecuencia: 1,
            fechaVencimiento: '2027-03-31',
          },
          {
            tipoHito: TipoHitoSeguimiento.INFORME_AVANCE,
            numeroSecuencia: 1,
            fechaVencimiento: HOY,
          },
        ],
      }),
      execute: jest.fn().mockResolvedValue({
        status: 'CREATED',
        approvalExpiryDate: '2028-01-15',
        milestones: 2,
      }),
    };
    const lines: string[] = [];
    const cli = new BackfillFollowUpScheduleCli(
      { createQueryRunner: () => qr } as unknown as DataSource,
      generate as unknown as GenerateScheduleUseCase,
      {
        getCurrentDate: () => Promise.resolve(HOY),
        findApprovedProtocols: () => Promise.resolve(protocols),
      },
      (line) => lines.push(line),
    );
    return { cli, generate, qr, lines };
  }

  const uno: ApprovedProtocol = { id: 5, codigo: 'ZZ-001', versionId: 9 };
  const dos: ApprovedProtocol = { id: 6, codigo: 'ZZ-002', versionId: 10 };

  describe('opciones', () => {
    it('sin opciones: simulación con base en la aprobación', () => {
      expect(parseBackfillArgs([])).toEqual({
        apply: false,
        base: 'aprobacion',
      });
    });

    it('--apply y --base=hoy', () => {
      expect(parseBackfillArgs(['--apply', '--base=hoy'])).toEqual({
        apply: true,
        base: 'hoy',
      });
    });

    it.each(['--base=ayer', '--base=', '--base'])(
      '%s → error de --base',
      (arg) => {
        expect(() => parseBackfillArgs([arg])).toThrow(
          'Valor de --base no válido',
        );
      },
    );

    it.each(['--aply', '--apply=false', 'hoy'])(
      '%s → opción desconocida',
      (arg) => {
        expect(() => parseBackfillArgs([arg])).toThrow('Opción desconocida');
      },
    );
  });

  describe('ejecución', () => {
    it('sin opciones usa preview(), no llama a execute() ni abre transacción, y marca los hitos vencidos', async () => {
      const { cli, generate, qr, lines } = montar([uno]);
      const r = await cli.execute(parseBackfillArgs([]));

      expect(r).toEqual({ created: 1, skipped: 0, errors: 0, exitCode: 0 });
      expect(generate.preview).toHaveBeenCalledWith(qr, {
        protocolId: 5,
        versionId: 9,
        baseDate: undefined,
      });
      expect(generate.execute).not.toHaveBeenCalled();
      expect(qr.startTransaction).not.toHaveBeenCalled();
      expect(qr.release).toHaveBeenCalledTimes(1);
      expect(lines).toContain('  INFORME_INICIO #1: 2027-03-31 VENCIDO');
      // El mismo día todavía no está vencido.
      expect(lines).toContain('  INFORME_AVANCE #1: 2027-04-01');
      expect(lines).toContain('Resumen: por crear 1, omitidos 0, errores 0.');
    });

    it('--apply usa execute() con una transacción por protocolo', async () => {
      const { cli, generate, qr } = montar([uno, dos]);
      const r = await cli.execute(parseBackfillArgs(['--apply']));

      expect(r).toEqual({ created: 2, skipped: 0, errors: 0, exitCode: 0 });
      expect(generate.execute).toHaveBeenCalledTimes(2);
      expect(generate.preview).not.toHaveBeenCalled();
      expect(qr.startTransaction).toHaveBeenCalledTimes(2);
      expect(qr.commitTransaction).toHaveBeenCalledTimes(2);
    });

    it('--base=hoy pasa la fecha de la base de datos como baseDate, en simulación y con --apply', async () => {
      const { cli, generate } = montar([uno]);
      await cli.execute(parseBackfillArgs(['--base=hoy']));
      await cli.execute(parseBackfillArgs(['--base=hoy', '--apply']));
      const esperado = expect.objectContaining({ baseDate: HOY }) as unknown;
      expect(generate.preview).toHaveBeenCalledWith(
        expect.anything(),
        esperado,
      );
      expect(generate.execute).toHaveBeenCalledWith(
        expect.anything(),
        esperado,
      );
    });

    it('un error revierte solo ese protocolo, sigue con los demás y devuelve código 1', async () => {
      const { cli, generate, qr, lines } = montar([uno, dos]);
      generate.execute.mockRejectedValueOnce(new Error('sin resolución'));
      const r = await cli.execute(parseBackfillArgs(['--apply']));

      expect(r).toEqual({ created: 1, skipped: 0, errors: 1, exitCode: 1 });
      expect(qr.rollbackTransaction).toHaveBeenCalledTimes(1);
      expect(qr.commitTransaction).toHaveBeenCalledTimes(1);
      expect(lines).toContain('ZZ-001: ERROR: sin resolución');
    });

    it('informa el motivo de cada omitido', async () => {
      const { cli, generate, lines } = montar([uno, dos]);
      generate.preview
        .mockResolvedValueOnce({ status: 'SKIPPED_EXISTING' })
        .mockResolvedValueOnce({ status: 'SKIPPED_EXEMPT' });
      const r = await cli.execute(parseBackfillArgs([]));
      expect(r).toEqual({ created: 0, skipped: 2, errors: 0, exitCode: 0 });
      expect(lines).toContain('ZZ-001: omitido (ya tiene agenda)');
      expect(lines).toContain(
        'ZZ-002: omitido (protocolo exento (EX), sin seguimiento)',
      );
    });

    it('sin versión vigente: error, sin llamar al caso de uso', async () => {
      const { cli, generate } = montar([{ ...uno, versionId: null }]);
      const r = await cli.execute(parseBackfillArgs(['--apply']));
      expect(r.exitCode).toBe(1);
      expect(generate.execute).not.toHaveBeenCalled();
    });
  });

  describe('protección de la base (MIGRATION_CONFIRM_DB)', () => {
    const original = { ...process.env };
    let initialize: jest.SpyInstance;

    beforeEach(() => {
      process.env.DB_NAME = 'zz_base_inexistente';
      initialize = jest
        .spyOn(DataSource.prototype, 'initialize')
        .mockRejectedValue(new Error('intentó conectarse'));
    });
    afterEach(() => {
      process.env = { ...original };
      initialize.mockRestore();
    });

    it.each([
      ['sin definir', undefined, 'no está definida'],
      ['distinta de DB_NAME', 'otra_base', 'no coincide'],
    ])('%s → aborta sin conectarse', async (_caso, valor, mensaje) => {
      if (valor === undefined) delete process.env.MIGRATION_CONFIRM_DB;
      else process.env.MIGRATION_CONFIRM_DB = valor;
      const lines: string[] = [];
      const code = await runBackfillCli(['--apply'], (l) => lines.push(l));
      expect(code).toBe(1);
      expect(lines.join('\n')).toContain(mensaje);
      expect(initialize).not.toHaveBeenCalled();
    });

    it('--base inválido → código 1 sin conectarse', async () => {
      process.env.MIGRATION_CONFIRM_DB = 'zz_base_inexistente';
      const lines: string[] = [];
      const code = await runBackfillCli(['--base=ayer'], (l) => lines.push(l));
      expect(code).toBe(1);
      expect(lines.join('\n')).toContain('Valor de --base no válido');
      expect(initialize).not.toHaveBeenCalled();
    });
  });
});
