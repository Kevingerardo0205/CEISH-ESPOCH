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
  SP_ALERTA_RENOVACION_OFFSET_1,
  SP_ALERTA_RENOVACION_OFFSET_2,
  SP_ALERTA_RENOVACION_OFFSET_3,
  SystemParamsService,
} from '../../../sistema/application/services/system-params.service';
import { diasEntreFechas } from '../../domain/follow-up-alert-rules';
import { decidirAlertaRenovacion } from '../../domain/renewal-alert-rules';

export const ACCION_FALLO_ALERTA_RENOVACION = 'RENEWAL_ALERT_EMAIL_FAILED';

export interface ResultadoAlertasRenovacion {
  fechaReferencia: string;
  protocolosRevisados: number;
  avisosEnviados: number;
  avisosFallidos: number;
}

interface ProtocoloCandidatoRenovacion {
  protocolo_id: number;
  duracion_proyecto_meses: number | null;
  fecha_vencimiento_aprobacion: string;
  codigo_ceish: string | null;
  nombres_completos: string | null;
  email_institucional: string | null;
  enviados: number[];
}

/**
 * TSK-016-SG13 — spec-003 RF-16.5 / RF-ALR (v1.7.51, decisiones 117 a 120).
 * Alertas previas al vencimiento de aprobación para protocolos vigentes con
 * duracion_proyecto_meses > 12, enviadas solo al investigador principal.
 */
@Injectable()
export class RenewalAlertService {
  private readonly logger = new Logger(RenewalAlertService.name);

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
        `TSK-016-SG13: ${r.avisosEnviados} alerta(s) enviada(s), ${r.avisosFallidos} fallida(s), ${r.protocolosRevisados} protocolo(s) revisado(s) (${r.fechaReferencia})`,
      );
    } catch (error) {
      this.logger.error(
        'TSK-016-SG13: error en las alertas de renovación',
        error,
      );
    }
  }

  /** `now` fija el reloj (pruebas); sin él se usa NOW() de la base. */
  async checkAndNotify(now?: Date): Promise<ResultadoAlertasRenovacion> {
    const ahora = now ?? (await this.ahoraDeLaBase());
    const hoy = toCalendarDateString(ahora);
    const umbrales = [
      this.systemParams.get(SP_ALERTA_RENOVACION_OFFSET_1),
      this.systemParams.get(SP_ALERTA_RENOVACION_OFFSET_2),
      this.systemParams.get(SP_ALERTA_RENOVACION_OFFSET_3),
    ];
    const candidatos = await this.dataSource.query<
      ProtocoloCandidatoRenovacion[]
    >(
      `SELECT DISTINCT ON (r.protocolo_id)
              r.protocolo_id,
              r.duracion_proyecto_meses,
              to_char(r.fecha_vencimiento_aprobacion, 'YYYY-MM-DD') AS fecha_vencimiento_aprobacion,
              p.codigo_ceish,
              u.nombres_completos,
              u.email_institucional,
              COALESCE(
                (SELECT array_agg(are.offset_dias)
                   FROM seguimiento.alertas_renovacion_enviadas are
                  WHERE are.protocolo_id = r.protocolo_id
                    AND are.fecha_vencimiento_aprobacion = r.fecha_vencimiento_aprobacion::date),
                '{}'
              ) AS enviados
         FROM resolucion.resoluciones r
         JOIN public.protocolos p ON p.id = r.protocolo_id AND p.eliminado_en IS NULL
         LEFT JOIN catalogos.usuarios u ON u.id = p.investigador_principal_id
        WHERE r.duracion_proyecto_meses > 12
          AND r.fecha_vencimiento_aprobacion IS NOT NULL
          AND r.fecha_vencimiento_aprobacion::date BETWEEN $1::date AND $1::date + $2::int
        ORDER BY r.protocolo_id, r.fecha_emision DESC NULLS LAST, r.id DESC`,
      [hoy, Math.max(...umbrales)],
    );

    const resultado: ResultadoAlertasRenovacion = {
      fechaReferencia: hoy,
      protocolosRevisados: candidatos.length,
      avisosEnviados: 0,
      avisosFallidos: 0,
    };

    for (const candidato of candidatos) {
      const diasRestantes = diasEntreFechas(
        hoy,
        candidato.fecha_vencimiento_aprobacion,
      );
      const decision = decidirAlertaRenovacion({
        duracionProyectoMeses:
          candidato.duracion_proyecto_meses !== null
            ? Number(candidato.duracion_proyecto_meses)
            : null,
        diasRestantes,
        umbrales,
        yaEnviados: (candidato.enviados ?? []).map(Number),
      });
      if (!decision) continue;
      if (!candidato.email_institucional) {
        this.logger.warn(
          `TSK-016-SG13: protocolo ${candidato.protocolo_id} sin correo del investigador principal; alerta no registrada`,
        );
        continue;
      }
      if (
        !(await this.registrar(
          candidato.protocolo_id,
          candidato.fecha_vencimiento_aprobacion,
          decision,
        ))
      ) {
        continue;
      }
      if (await this.enviar(candidato, diasRestantes, decision.umbralAviso)) {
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

  private async registrar(
    protocoloId: number,
    fechaVencimientoAprobacion: string,
    decision: { umbralAviso: number; umbralesARegistrar: number[] },
  ): Promise<boolean> {
    const insertadas = await this.dataSource.query<
      Array<{ offset_dias: number }>
    >(
      `INSERT INTO seguimiento.alertas_renovacion_enviadas
         (protocolo_id, offset_dias, fecha_vencimiento_aprobacion)
       SELECT $1, unnest($2::int[]), $3::date
       ON CONFLICT (protocolo_id, offset_dias, fecha_vencimiento_aprobacion) DO NOTHING
       RETURNING offset_dias`,
      [protocoloId, decision.umbralesARegistrar, fechaVencimientoAprobacion],
    );
    return insertadas.some(
      (fila) => Number(fila.offset_dias) === decision.umbralAviso,
    );
  }

  private async enviar(
    candidato: ProtocoloCandidatoRenovacion,
    diasRestantes: number,
    umbral: number,
  ): Promise<boolean> {
    const codigo = candidato.codigo_ceish ?? `#${candidato.protocolo_id}`;
    const fechaFormateada =
      toDayMonthYear(candidato.fecha_vencimiento_aprobacion) ?? '';
    const baseUrl = this.config.get<string>('FRONTEND_URL') ?? '';
    const enlace = baseUrl
      ? `<p><a href="${escapeHtml(baseUrl)}/protocols/${candidato.protocolo_id}?tab=seguimiento">Ir a la pestaña de seguimiento del protocolo</a></p>`
      : '';
    const saludo = candidato.nombres_completos
      ? `Estimado/a ${escapeHtml(candidato.nombres_completos)},`
      : 'Estimado/a investigador/a,';
    const textoDias =
      diasRestantes === 0
        ? 'vence hoy'
        : diasRestantes === 1
          ? 'vence en 1 día'
          : `vence en ${diasRestantes} días`;

    const html = [
      `<p>${saludo}</p>`,
      `<p>Le recordamos que la aprobación ética del protocolo <strong>${escapeHtml(codigo)}</strong> ${textoDias} (fecha de vencimiento: <strong>${escapeHtml(fechaFormateada)}</strong>).</p>`,
      `<p>Si su proyecto requiere continuar más allá de esta fecha, gestione la solicitud de renovación (Anexo 25) antes del vencimiento.</p>`,
      enlace,
    ].join('');

    try {
      await this.email.sendHtml(
        candidato.email_institucional as string,
        `CEISH-ESPOCH — Aviso de renovación de aval (${codigo})`,
        html,
      );
      return true;
    } catch (error) {
      const detalle = error instanceof Error ? error.message : String(error);
      this.logger.error(
        `TSK-016-SG13: fallo al enviar alerta de renovación del protocolo ${candidato.protocolo_id}: ${detalle}`,
      );
      await this.audit
        .createLog({
          action: ACCION_FALLO_ALERTA_RENOVACION,
          table: 'protocolos',
          recordId: candidato.protocolo_id,
          protocolCode: candidato.codigo_ceish ?? undefined,
          newData: {
            offsetDias: umbral,
            fechaVencimientoAprobacion: candidato.fecha_vencimiento_aprobacion,
            error: detalle,
          },
        })
        .catch((auditError: Error) =>
          this.logger.error(
            `TSK-016-SG13: no se pudo auditar el fallo del protocolo ${candidato.protocolo_id}: ${auditError.message}`,
          ),
        );
      return false;
    }
  }
}
