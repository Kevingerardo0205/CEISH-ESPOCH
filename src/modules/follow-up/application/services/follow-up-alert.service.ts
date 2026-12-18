import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { DataSource } from 'typeorm';
import {
  toCalendarDateString,
  toDayMonthYear,
} from '../../../../shared/services/deadline-calculator.service';
import { AuditService } from '../../../audit/application/services/audit.service';
import { escapeHtml } from '../../../evaluations/application/services/omitted-evaluators-notice';
import { IEmailServicePort } from '../../../notifications/domain/ports/email.service.port';
import {
  SP_AVISO_HITO_SEGUIMIENTO_OFFSET_1,
  SP_AVISO_HITO_SEGUIMIENTO_OFFSET_2,
  SystemParamsService,
} from '../../../sistema/application/services/system-params.service';
import { etiquetaInformeSeguimiento } from '../../domain/agenda-entregable.enums';
import {
  decidirAvisoHito,
  diasEntreFechas,
} from '../../domain/follow-up-alert-rules';

export const ACCION_FALLO_AVISO_HITO = 'FOLLOW_UP_ALERT_EMAIL_FAILED';

export interface ResultadoAvisosHitos {
  fechaReferencia: string;
  hitosRevisados: number;
  avisosEnviados: number;
  avisosFallidos: number;
}

interface HitoCandidato {
  id: number;
  protocolo_id: number;
  tipo_hito: string;
  numero_secuencia: number;
  estado: string;
  fecha_vencimiento: string;
  codigo_ceish: string | null;
  nombres_completos: string | null;
  email_institucional: string | null;
  enviados: number[];
}

/**
 * TSK-016-SG10 — spec-003 RF-ALR / RF-15.1 (v1.7.47, decisiones 86 a 95). Avisos previos de los hitos
 * de seguimiento al investigador principal, una vez por umbral (seguimiento.alertas_hitos_enviadas).
 * La fila se registra antes del correo: si otra ejecución ya la insertó, no se envía.
 */
@Injectable()
export class FollowUpAlertService {
  private readonly logger = new Logger(FollowUpAlertService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly systemParams: SystemParamsService,
    @Inject(IEmailServicePort)
    private readonly email: IEmailServicePort,
    private readonly audit: AuditService,
    private readonly config: ConfigService,
  ) {}

  @Cron('0 8 * * *', { timeZone: 'America/Guayaquil' })
  async runDailyCheck(): Promise<void> {
    try {
      const r = await this.checkAndNotify();
      this.logger.log(
        `TSK-016-SG10: ${r.avisosEnviados} aviso(s) enviado(s), ${r.avisosFallidos} fallido(s), ${r.hitosRevisados} hito(s) revisado(s) (${r.fechaReferencia})`,
      );
    } catch (error) {
      this.logger.error('TSK-016-SG10: error en los avisos de hitos', error);
    }
  }

  /** `now` fija el reloj (pruebas); sin él se usa NOW() de la base. */
  async checkAndNotify(now?: Date): Promise<ResultadoAvisosHitos> {
    const ahora = now ?? (await this.ahoraDeLaBase());
    const hoy = toCalendarDateString(ahora);
    const umbrales = [
      this.systemParams.get(SP_AVISO_HITO_SEGUIMIENTO_OFFSET_1),
      this.systemParams.get(SP_AVISO_HITO_SEGUIMIENTO_OFFSET_2),
    ];
    const hitos = await this.dataSource.query<HitoCandidato[]>(
      `SELECT ae.id, ae.protocolo_id, ae.tipo_hito, ae.numero_secuencia, ae.estado,
              to_char(ae.fecha_vencimiento, 'YYYY-MM-DD') AS fecha_vencimiento,
              p.codigo_ceish, u.nombres_completos, u.email_institucional,
              COALESCE(array_agg(ahe.offset_dias) FILTER (WHERE ahe.id IS NOT NULL),
                       '{}') AS enviados
         FROM seguimiento.agenda_entregables ae
         JOIN public.protocolos p ON p.id = ae.protocolo_id AND p.eliminado_en IS NULL
         LEFT JOIN catalogos.usuarios u ON u.id = p.investigador_principal_id
         LEFT JOIN seguimiento.alertas_hitos_enviadas ahe ON ahe.agenda_entregable_id = ae.id
        WHERE ae.fecha_vencimiento BETWEEN $1::date AND $1::date + $2::int
        GROUP BY ae.id, p.codigo_ceish, u.nombres_completos, u.email_institucional
        ORDER BY ae.fecha_vencimiento, ae.id`,
      [hoy, Math.max(...umbrales)],
    );

    const resultado: ResultadoAvisosHitos = {
      fechaReferencia: hoy,
      hitosRevisados: hitos.length,
      avisosEnviados: 0,
      avisosFallidos: 0,
    };
    for (const hito of hitos) {
      const diasRestantes = diasEntreFechas(hoy, hito.fecha_vencimiento);
      const decision = decidirAvisoHito({
        estado: hito.estado,
        diasRestantes,
        umbrales,
        yaEnviados: (hito.enviados ?? []).map(Number),
      });
      if (!decision) continue;
      if (!hito.email_institucional) {
        this.logger.warn(
          `TSK-016-SG10: hito ${hito.id} sin correo del investigador principal; aviso no registrado`,
        );
        continue;
      }
      if (!(await this.registrar(hito.id, decision))) continue;
      if (await this.enviar(hito, diasRestantes, decision.umbralAviso)) {
        resultado.avisosEnviados += 1;
      } else {
        resultado.avisosFallidos += 1;
      }
    }
    return resultado;
  }

  private async ahoraDeLaBase(): Promise<Date> {
    const [{ ahora }] = await this.dataSource.query<Array<{ ahora: Date }>>(
      'SELECT NOW() AS ahora',
    );
    return ahora;
  }

  /** Decisión 91: true solo si esta ejecución insertó la fila del umbral avisado. */
  private async registrar(
    hitoId: number,
    decision: { umbralAviso: number; umbralesARegistrar: number[] },
  ): Promise<boolean> {
    const insertadas = await this.dataSource.query<
      Array<{ offset_dias: number }>
    >(
      `INSERT INTO seguimiento.alertas_hitos_enviadas (agenda_entregable_id, offset_dias)
       SELECT $1, unnest($2::int[])
       ON CONFLICT (agenda_entregable_id, offset_dias) DO NOTHING
       RETURNING offset_dias`,
      [hitoId, decision.umbralesARegistrar],
    );
    return insertadas.some(
      (fila) => Number(fila.offset_dias) === decision.umbralAviso,
    );
  }

  /** Decisión 94: un fallo queda en el log y en auditoría; la fila no se borra. */
  private async enviar(
    hito: HitoCandidato,
    diasRestantes: number,
    umbral: number,
  ): Promise<boolean> {
    const codigo = hito.codigo_ceish ?? 'S/C';
    const informe = etiquetaInformeSeguimiento(
      hito.tipo_hito,
      Number(hito.numero_secuencia),
    );
    const fecha = toDayMonthYear(hito.fecha_vencimiento) ?? '';
    const plazo =
      diasRestantes === 0
        ? 'vence hoy'
        : `vence en ${diasRestantes} ${diasRestantes === 1 ? 'día' : 'días'}`;
    const enlace = `${this.config.get<string>('FRONTEND_URL', 'https://localhost:4200')}/dashboard/protocols/workspace/${hito.protocolo_id}/follow-up`;
    const html = [
      `<p>Estimado/a ${escapeHtml(hito.nombres_completos ?? '')},</p>`,
      `<p>Le recordamos que la entrega de un informe de seguimiento de su protocolo ${plazo}.</p>`,
      `<p><b>Protocolo:</b> ${escapeHtml(codigo)}<br>` +
        `<b>Informe:</b> ${escapeHtml(informe)}<br>` +
        `<b>Fecha límite:</b> ${fecha}<br>` +
        `<b>Días restantes:</b> ${diasRestantes}</p>`,
      `<p>Puede subir el informe en el sistema: <a href="${enlace}">${enlace}</a></p>`,
    ].join('');
    try {
      await this.email.sendHtml(
        hito.email_institucional as string,
        `CEISH: Recordatorio — ${informe} ${plazo} — Protocolo ${codigo}`,
        html,
      );
      return true;
    } catch (error) {
      this.logger.error(
        `TSK-016-SG10: no se pudo enviar el aviso de ${umbral} día(s) del hito ${hito.id}: ${String(error)}`,
      );
      await this.audit
        .createLog({
          action: ACCION_FALLO_AVISO_HITO,
          table: 'agenda_entregables',
          recordId: hito.id,
          protocolCode: hito.codigo_ceish ?? undefined,
          newData: { offsetDias: umbral, error: String(error) },
        })
        .catch((auditError: Error) =>
          this.logger.error(
            `TSK-016-SG10: no se pudo auditar el fallo del hito ${hito.id}: ${auditError.message}`,
          ),
        );
      return false;
    }
  }
}
