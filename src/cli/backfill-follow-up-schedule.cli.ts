import { DataSource, QueryRunner } from 'typeorm';
import { GenerateScheduleUseCase } from '../modules/follow-up/application/use-cases/generate-schedule.use-case';
import { ProtocolStatus } from '../modules/protocols/domain/enums/protocol-status.enum';

/**
 * TSK-016-SG03b — spec-003 RF-15.1 v1.7.43 (decisión 72). Crea la agenda de seguimiento de los
 * protocolos aprobados (estado 17) que no la tienen.
 *
 *   npx ts-node -r tsconfig-paths/register src/cli/backfill-follow-up-schedule.cli.ts \
 *     [--apply] [--base=aprobacion|hoy]
 *
 * Sin `--apply` solo simula. Exige MIGRATION_CONFIRM_DB igual a DB_NAME (typeorm-cli.config.ts).
 */

export interface BackfillOptions {
  apply: boolean;
  base: 'aprobacion' | 'hoy';
}

export interface ApprovedProtocol {
  id: number;
  codigo: string | null;
  versionId: number | null;
}

export interface IBackfillScheduleRepository {
  /** `CURRENT_DATE` de la base, en formato `YYYY-MM-DD`. */
  getCurrentDate(): Promise<string>;
  findApprovedProtocols(): Promise<ApprovedProtocol[]>;
}

export interface BackfillSummary {
  /** Con `--apply`, agendas creadas; en la simulación, agendas que se crearían. */
  created: number;
  skipped: number;
  errors: number;
  exitCode: number;
}

type Log = (line: string) => void;

const SKIP_REASONS = {
  SKIPPED_EXISTING: 'ya tiene agenda',
  SKIPPED_EXEMPT: 'protocolo exento (EX), sin seguimiento',
} as const;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function parseBackfillArgs(args: string[]): BackfillOptions {
  const options: BackfillOptions = { apply: false, base: 'aprobacion' };
  for (const arg of args) {
    if (arg === '--apply') {
      options.apply = true;
    } else if (arg === '--base=aprobacion' || arg === '--base=hoy') {
      options.base = arg === '--base=hoy' ? 'hoy' : 'aprobacion';
    } else if (arg.startsWith('--base')) {
      throw new Error(
        `Valor de --base no válido: '${arg}'. Use --base=aprobacion o --base=hoy.`,
      );
    } else {
      throw new Error(
        `Opción desconocida: '${arg}'. Opciones: --apply, --base=aprobacion|hoy.`,
      );
    }
  }
  return options;
}

export class BackfillScheduleSqlRepository implements IBackfillScheduleRepository {
  constructor(private readonly dataSource: DataSource) {}

  async getCurrentDate(): Promise<string> {
    const rows: Array<{ hoy: string }> = await this.dataSource.query(
      `SELECT to_char(CURRENT_DATE, 'YYYY-MM-DD') AS hoy`,
    );
    return rows[0].hoy;
  }

  async findApprovedProtocols(): Promise<ApprovedProtocol[]> {
    return this.dataSource.query(
      `SELECT id, codigo_ceish AS codigo, version_actual_id AS "versionId"
         FROM public.protocolos
        WHERE estado_id = $1
        ORDER BY id`,
      [ProtocolStatus.APROBADO],
    );
  }
}

export class BackfillFollowUpScheduleCli {
  constructor(
    private readonly dataSource: DataSource,
    private readonly generateSchedule: GenerateScheduleUseCase,
    private readonly repository: IBackfillScheduleRepository,
    private readonly log: Log,
  ) {}

  async execute(options: BackfillOptions): Promise<BackfillSummary> {
    const today = await this.repository.getCurrentDate();
    const protocols = await this.repository.findApprovedProtocols();
    const baseDate = options.base === 'hoy' ? today : undefined;

    this.log(
      `Modo: ${options.apply ? 'APLICAR' : 'SIMULACIÓN (no escribe)'} | base: ${options.base} | ` +
        `fecha de la base de datos: ${today} | protocolos aprobados: ${protocols.length}`,
    );

    const summary: BackfillSummary = {
      created: 0,
      skipped: 0,
      errors: 0,
      exitCode: 0,
    };
    for (const protocol of protocols) {
      const label = protocol.codigo ?? `(sin código, id ${protocol.id})`;
      const qr = this.dataSource.createQueryRunner();
      try {
        const created = options.apply
          ? await this.applyOne(qr, protocol, label, baseDate)
          : await this.previewOne(qr, protocol, label, baseDate, today);
        if (created) summary.created++;
        else summary.skipped++;
      } catch (error: unknown) {
        summary.errors++;
        this.log(`${label}: ERROR: ${errorMessage(error)}`);
      } finally {
        await qr.release();
      }
    }

    summary.exitCode = summary.errors > 0 ? 1 : 0;
    this.log(
      `Resumen: ${options.apply ? 'creados' : 'por crear'} ${summary.created}, ` +
        `omitidos ${summary.skipped}, errores ${summary.errors}.`,
    );
    if (!options.apply) {
      this.log('Simulación: no se escribió nada. Para escribir, use --apply.');
    }
    return summary;
  }

  /** Solo lee. Devuelve false si el protocolo se omite. */
  private async previewOne(
    qr: QueryRunner,
    protocol: ApprovedProtocol,
    label: string,
    baseDate: string | undefined,
    today: string,
  ): Promise<boolean> {
    const result = await this.generateSchedule.preview(qr, {
      protocolId: protocol.id,
      versionId: this.requireVersion(protocol),
      baseDate,
    });
    if (result.status !== 'PREVIEW') {
      this.log(`${label}: omitido (${SKIP_REASONS[result.status]})`);
      return false;
    }
    this.log(
      `${label}: se crearían ${result.milestones.length} hitos; ` +
        `la aprobación vence el ${result.approvalExpiryDate}`,
    );
    for (const m of result.milestones) {
      const overdue = m.fechaVencimiento < today ? ' VENCIDO' : '';
      this.log(
        `  ${m.tipoHito} #${m.numeroSecuencia}: ${m.fechaVencimiento}${overdue}`,
      );
    }
    return true;
  }

  /** Una transacción por protocolo. Devuelve false si el protocolo se omite. */
  private async applyOne(
    qr: QueryRunner,
    protocol: ApprovedProtocol,
    label: string,
    baseDate: string | undefined,
  ): Promise<boolean> {
    const versionId = this.requireVersion(protocol);
    await qr.startTransaction();
    try {
      const result = await this.generateSchedule.execute(qr, {
        protocolId: protocol.id,
        versionId,
        baseDate,
      });
      await qr.commitTransaction();
      if (result.status !== 'CREATED') {
        this.log(`${label}: omitido (${SKIP_REASONS[result.status]})`);
        return false;
      }
      this.log(
        `${label}: creados ${result.milestones} hitos; ` +
          `la aprobación vence el ${result.approvalExpiryDate}`,
      );
      return true;
    } catch (error: unknown) {
      if (qr.isTransactionActive) await qr.rollbackTransaction();
      throw error;
    }
  }

  private requireVersion(protocol: ApprovedProtocol): number {
    if (protocol.versionId === null) {
      throw new Error('El protocolo no tiene versión vigente.');
    }
    return protocol.versionId;
  }
}

/** Devuelve el código de salida del proceso. */
export async function runBackfillCli(
  args: string[],
  log: Log = console.log,
): Promise<number> {
  let dataSource: DataSource | undefined;
  try {
    const options = parseBackfillArgs(args);
    // Carga diferida: el módulo lanza un error al cargarse si MIGRATION_CONFIRM_DB no es DB_NAME.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const config = require('../config/typeorm-cli.config') as {
      default: DataSource;
    };
    dataSource = config.default;
    // El comando solo usa SQL: sin entidades, sin migraciones y sin imprimir cada consulta.
    dataSource.setOptions({ entities: [], migrations: [], logging: ['error'] });
    await dataSource.initialize();
    log(`Base de datos: ${String(dataSource.options.database)}`);

    const cli = new BackfillFollowUpScheduleCli(
      dataSource,
      new GenerateScheduleUseCase(),
      new BackfillScheduleSqlRepository(dataSource),
      log,
    );
    return (await cli.execute(options)).exitCode;
  } catch (error: unknown) {
    log(`ERROR: ${errorMessage(error)}`);
    return 1;
  } finally {
    if (dataSource?.isInitialized) await dataSource.destroy();
  }
}

if (require.main === module) {
  void runBackfillCli(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}
