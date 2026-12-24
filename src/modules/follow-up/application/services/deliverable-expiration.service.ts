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
import { ProtocolStatus } from '../../../protocols/domain/enums/protocol-status.enum';
import { etiquetaInformeSeguimiento } from '../../domain/agenda-entregable.enums';
import {
  EstadoSolicitudRenovacion,
  ESTADOS_SOLICITUD_PROTEGIDOS_POR_PRORROGA,
} from '../../domain/solicitud-renovacion.enums';
import {
  decidirAvisosProrroga,
  OffsetTipoProrroga,
} from '../../domain/deliverable-expiration-rules';
import { diasEntreFechas } from '../../domain/follow-up-alert-rules';
import { MIN_DURACION_RENOVACION_MESES } from '../../domain/renewal-alert-rules';

export const ACCION_FALLO_CORREO_VENCIMIENTO =
  'DELIVERABLE_EXPIRED_EMAIL_FAILED';
export const ACCION_FALLO_CORREO_PRORROGA =
  'DELIVERABLE_EXTENSION_ALERT_EMAIL_FAILED';
export const ACCION_PROTOCOLO_VENCIDO_SIN_RENOVACION =
  'PROTOCOL_EXPIRED_NO_RENEWAL';
export const ACCION_FALLO_CORREO_VENCIDO_SIN_RENOVACION =
  'PROTOCOL_EXPIRED_NO_RENEWAL_EMAIL_FAILED';

export interface ResultadoVencimientoProtocolos {
  fechaReferencia: string;
  protocolosVencidos: number;
  correosEnviados: number;
  correosFallidos: number;
}

interface ProtocoloVencidoRow {
  id: number;
  codigo_ceish: string | null;
  fecha_vencimiento_aprobacion: string;
  nombres_completos: string | null;
  email_institucional: string | null;
}

export interface ResultadoVencimientoHitos {
  fechaReferencia: string;
  hitosVencidos: number;
  correosEnviados: number;
  correosFallidos: number;
  avisosProrrogaEnviados: number;
  avisosProrrogaFallidos: number;
}

interface HitoVencidoRow {
  id: number;
  protocolo_id: number;
  tipo_hito: string;
  numero_secuencia: number;
  fecha_vencimiento: string;
  codigo_ceish: string | null;
  nombres_completos: string | null;
  email_institucional: string | null;
}

interface ProrrogaActivaRow {
  prorroga_id: number;
  agenda_entregable_id: number;
  protocolo_id: number;
  numero_prorroga: number;
  dias_otorgados: number;
  fecha_fin: string;
  tipo_hito: string;
  numero_secuencia: number;
  codigo_ceish: string | null;
  nombres_completos: string | null;
  email_institucional: string | null;
  enviados: OffsetTipoProrroga[];
}

/**
 * TSK-016-SG11 — spec-003 RF-15.5 (v1.7.52, decisiones 121 a 123).
 * Cron diario 08:00 America/Guayaquil:
 * 1) Pasa a VENCIDO los hitos PENDIENTE u OBSERVADO con fecha_vencimiento < hoy y notifica a IP y Secretaría.
 * 2) Envía avisos MITAD y 24H para prórrogas activas.
 * 3) TSK-016-SG14 — RF-16.4 (v1.7.54, decisión 129): pasa a VENCIDO_SIN_RENOVACION los
 *    protocolos cuya aprobación venció sin renovación aprobada. Es un método aparte que se llama
 *    en la misma corrida: `checkAndExpire(now)` recibe fechas de prueba lejanas (año 2095) en la
 *    E2E de SG11, y con el bloque dentro vencería todos los protocolos de `ceish_test_db`.
 */
@Injectable()
export class DeliverableExpirationService {
  private readonly logger = new Logger(DeliverableExpirationService.name);

  constructor(
    private readonly dataSource: DataSource,
    @Inject(IEmailServicePort)
    private readonly email: IEmailServicePort,
    private readonly audit: AuditService,
    private readonly config: ConfigService,
  ) {}

  @Cron('0 8 * * *', { timeZone: 'America/Guayaquil' })
  async runDailyCheck(): Promise<void> {
    try {
      const r = await this.checkAndExpire();
      this.logger.log(
        `TSK-016-SG11: ${r.hitosVencidos} hito(s) vencido(s), ${r.correosEnviados} correo(s) enviado(s), ${r.avisosProrrogaEnviados} aviso(s) prórroga (${r.fechaReferencia})`,
      );
    } catch (error) {
      this.logger.error(
        'TSK-016-SG11: error en el proceso de vencimiento y prórrogas',
        error,
      );
    }
    try {
      const r = await this.expireProtocolsWithoutRenewal();
      this.logger.log(
        `TSK-016-SG14: ${r.protocolosVencidos} protocolo(s) vencido(s) sin renovación, ${r.correosEnviados} correo(s) enviado(s), ${r.correosFallidos} fallido(s) (${r.fechaReferencia})`,
      );
    } catch (error) {
      this.logger.error(
        'TSK-016-SG14: error en el vencimiento de protocolos sin renovación',
        error,
      );
    }
  }

  /**
   * RF-16.4: protocolos cuya resolución vigente (la de mayor `fecha_vencimiento_aprobacion`) venció
   * antes de hoy (America/Guayaquil) y sin solicitud APROBADA para esa fecha pasan a 22. Solo con
   * `duracion_proyecto_meses > 12` en esa resolución (v1.7.55, decisión 132): el mismo criterio que
   * las alertas de renovación de SG13; los protocolos cortos (o con duración NULL) no se renuevan. El
   * `estado_id <> 22` del UPDATE hace la corrida idempotente: solo se notifica y audita lo que
   * cambió en esta corrida. `now` fija el reloj (pruebas); sin él se usa NOW() de la base.
   * TSK-016-SG14b (v1.7.57, decisión 140): tampoco vence un protocolo con una prórroga vigente
   * (`fecha_fin >= hoy`) de una solicitud APLAZADA o EN_PLENO (re-agendada) para esa misma fecha
   * de vencimiento. La protección depende de la prórroga, no del estado APLAZADA; al pasar
   * `fecha_fin` el protocolo vuelve a quedar sujeto a la regla normal.
   */
  async expireProtocolsWithoutRenewal(
    now?: Date,
  ): Promise<ResultadoVencimientoProtocolos> {
    const ahora = now ?? (await this.ahoraDeLaBase());
    const hoy = toCalendarDateString(ahora);

    const vencidos = await this.dataSource.transaction(async (manager) => {
      const raw = await manager.query<
        ProtocoloVencidoRow[] | [ProtocoloVencidoRow[], number]
      >(
        `UPDATE public.protocolos p
            SET estado_id = $2,
                actualizado_en = NOW()
           FROM (
             SELECT DISTINCT ON (r.protocolo_id)
                    r.protocolo_id, r.fecha_vencimiento_aprobacion,
                    r.duracion_proyecto_meses
               FROM resolucion.resoluciones r
              WHERE r.fecha_vencimiento_aprobacion IS NOT NULL
              ORDER BY r.protocolo_id, r.fecha_vencimiento_aprobacion DESC, r.id DESC
           ) vig
          WHERE p.id = vig.protocolo_id
            AND p.eliminado_en IS NULL
            AND p.estado_id IS DISTINCT FROM $2
            AND vig.fecha_vencimiento_aprobacion < $1::date
            AND vig.duracion_proyecto_meses > $4
            AND NOT EXISTS (
              SELECT 1 FROM seguimiento.solicitudes_renovacion sr
               WHERE sr.protocolo_id = p.id
                 AND sr.estado = $3
                 AND sr.fecha_vencimiento_aprobacion = vig.fecha_vencimiento_aprobacion
            )
            AND NOT EXISTS (
              SELECT 1 FROM seguimiento.prorrogas_renovacion pr
                JOIN seguimiento.solicitudes_renovacion srp
                  ON srp.id = pr.solicitud_renovacion_id
               WHERE srp.protocolo_id = p.id
                 AND srp.estado = ANY($5::text[])
                 AND srp.fecha_vencimiento_aprobacion = vig.fecha_vencimiento_aprobacion
                 AND pr.fecha_fin >= $1::date
            )
         RETURNING p.id, p.codigo_ceish,
                   to_char(vig.fecha_vencimiento_aprobacion, 'YYYY-MM-DD') AS fecha_vencimiento_aprobacion,
                   (SELECT u.nombres_completos FROM catalogos.usuarios u
                     WHERE u.id = p.investigador_principal_id) AS nombres_completos,
                   (SELECT u.email_institucional FROM catalogos.usuarios u
                     WHERE u.id = p.investigador_principal_id) AS email_institucional`,
        [
          hoy,
          ProtocolStatus.VENCIDO_SIN_RENOVACION,
          EstadoSolicitudRenovacion.APROBADA,
          MIN_DURACION_RENOVACION_MESES,
          ESTADOS_SOLICITUD_PROTEGIDOS_POR_PRORROGA,
        ],
      );
      return Array.isArray(raw[0]) ? raw[0] : (raw as ProtocoloVencidoRow[]);
    });

    const resultado: ResultadoVencimientoProtocolos = {
      fechaReferencia: hoy,
      protocolosVencidos: vencidos.length,
      correosEnviados: 0,
      correosFallidos: 0,
    };

    for (const protocolo of vencidos) {
      await this.audit.createLog({
        action: ACCION_PROTOCOLO_VENCIDO_SIN_RENOVACION,
        table: 'protocolos',
        recordId: Number(protocolo.id),
        newData: {
          estadoId: ProtocolStatus.VENCIDO_SIN_RENOVACION,
          fechaVencimientoAprobacion: protocolo.fecha_vencimiento_aprobacion,
          fechaReferencia: hoy,
        },
      });
      if (!protocolo.email_institucional) continue;
      if (await this.enviarCorreoVencidoSinRenovacion(protocolo)) {
        resultado.correosEnviados += 1;
      } else {
        resultado.correosFallidos += 1;
      }
    }
    return resultado;
  }

  /** `now` fija el reloj (pruebas); sin él se usa NOW() de la base. */
  async checkAndExpire(now?: Date): Promise<ResultadoVencimientoHitos> {
    const ahora = now ?? (await this.ahoraDeLaBase());
    const hoy = toCalendarDateString(ahora);

    const resultado: ResultadoVencimientoHitos = {
      fechaReferencia: hoy,
      hitosVencidos: 0,
      correosEnviados: 0,
      correosFallidos: 0,
      avisosProrrogaEnviados: 0,
      avisosProrrogaFallidos: 0,
    };

    const vencidos = await this.dataSource.transaction(async (manager) => {
      const raw = await manager.query<
        HitoVencidoRow[] | [HitoVencidoRow[], number]
      >(
        `UPDATE seguimiento.agenda_entregables ae
            SET estado = 'VENCIDO',
                updated_at = NOW()
           FROM public.protocolos p
           LEFT JOIN catalogos.usuarios u ON u.id = p.investigador_principal_id
          WHERE ae.protocolo_id = p.id
            AND p.eliminado_en IS NULL
            AND ae.estado IN ('PENDIENTE', 'OBSERVADO')
            AND ae.fecha_vencimiento < $1::date
         RETURNING ae.id, ae.protocolo_id, ae.tipo_hito, ae.numero_secuencia,
                   to_char(ae.fecha_vencimiento, 'YYYY-MM-DD') AS fecha_vencimiento,
                   p.codigo_ceish, u.nombres_completos, u.email_institucional`,
        [hoy],
      );
      return Array.isArray(raw[0]) ? raw[0] : (raw as HitoVencidoRow[]);
    });

    resultado.hitosVencidos = vencidos.length;

    if (vencidos.length > 0) {
      const correosSecretaria = await this.obtenerCorreosSecretaria();
      for (const hito of vencidos) {
        if (hito.email_institucional) {
          const ok = await this.enviarCorreoVencimientoInvestigador(hito);
          if (ok) resultado.correosEnviados += 1;
          else resultado.correosFallidos += 1;
        }
        for (const correoSec of correosSecretaria) {
          const ok = await this.enviarCorreoVencimientoSecretaria(
            hito,
            correoSec,
          );
          if (ok) resultado.correosEnviados += 1;
          else resultado.correosFallidos += 1;
        }
      }
    }

    const prorrogasActivas = await this.dataSource.query<ProrrogaActivaRow[]>(
      `SELECT ph.id AS prorroga_id,
              ph.agenda_entregable_id,
              ae.protocolo_id,
              ph.numero_prorroga,
              ph.dias_otorgados,
              to_char(ph.fecha_fin, 'YYYY-MM-DD') AS fecha_fin,
              ae.tipo_hito,
              ae.numero_secuencia,
              p.codigo_ceish,
              u.nombres_completos,
              u.email_institucional,
              COALESCE(
                array_agg(ape.offset_tipo) FILTER (WHERE ape.id IS NOT NULL),
                '{}'
              ) AS enviados
         FROM seguimiento.prorrogas_hito ph
         JOIN seguimiento.agenda_entregables ae ON ae.id = ph.agenda_entregable_id
         JOIN public.protocolos p ON p.id = ae.protocolo_id AND p.eliminado_en IS NULL
         LEFT JOIN catalogos.usuarios u ON u.id = p.investigador_principal_id
         LEFT JOIN seguimiento.alertas_prorroga_enviadas ape ON ape.prorroga_id = ph.id
        WHERE ae.estado = 'PENDIENTE'
          AND ph.fecha_fin >= $1::date
        GROUP BY ph.id, ae.protocolo_id, ae.tipo_hito, ae.numero_secuencia,
                 p.codigo_ceish, u.nombres_completos, u.email_institucional
        ORDER BY ph.fecha_fin, ph.id`,
      [hoy],
    );

    for (const prorroga of prorrogasActivas) {
      if (!prorroga.email_institucional) continue;
      const diasRestantes = diasEntreFechas(hoy, prorroga.fecha_fin);
      const porEnviar = decidirAvisosProrroga(
        prorroga.dias_otorgados,
        diasRestantes,
        prorroga.enviados ?? [],
      );
      for (const offsetTipo of porEnviar) {
        const insertado = await this.dataSource.query<Array<{ id: number }>>(
          `INSERT INTO seguimiento.alertas_prorroga_enviadas (prorroga_id, offset_tipo)
           VALUES ($1, $2)
           ON CONFLICT (prorroga_id, offset_tipo) DO NOTHING
           RETURNING id`,
          [prorroga.prorroga_id, offsetTipo],
        );
        if (insertado.length === 0) continue;
        const ok = await this.enviarCorreoAvisoProrroga(
          prorroga,
          offsetTipo,
          diasRestantes,
        );
        if (ok) resultado.avisosProrrogaEnviados += 1;
        else resultado.avisosProrrogaFallidos += 1;
      }
    }

    return resultado;
  }

  private async ahoraDeLaBase(): Promise<Date> {
    const [fila] = await this.dataSource.query<Array<{ ahora: Date }>>(
      `SELECT NOW() AS ahora`,
    );
    return new Date(fila.ahora);
  }

  private async obtenerCorreosSecretaria(): Promise<string[]> {
    const filas = await this.dataSource.query<
      Array<{ email_institucional: string }>
    >(
      `SELECT DISTINCT u.email_institucional
         FROM catalogos.usuarios u
         JOIN catalogos.usuarios_roles ur ON ur.usuario_id = u.id
         JOIN catalogos.roles r ON r.id = ur.rol_id
        WHERE r.codigo = 'SECRETARIA'
          AND u.activo = true
          AND u.eliminado_en IS NULL
          AND u.email_institucional IS NOT NULL`,
    );
    return filas.map((f) => f.email_institucional);
  }

  private async enviarCorreoVencimientoInvestigador(
    hito: HitoVencidoRow,
  ): Promise<boolean> {
    const codigo = hito.codigo_ceish ?? `#${hito.protocolo_id}`;
    const nombre = hito.nombres_completos ?? 'Investigador/a';
    const informe = etiquetaInformeSeguimiento(
      hito.tipo_hito,
      hito.numero_secuencia,
    );
    const fecha =
      toDayMonthYear(hito.fecha_vencimiento) ?? hito.fecha_vencimiento;
    const frontendUrl =
      this.config.get<string>('FRONTEND_URL') || 'http://localhost:4200';
    const enlace = `${frontendUrl}/seguimiento/protocolos/${hito.protocolo_id}`;

    const subject = `CEISH-ESPOCH — Hito vencido (${codigo}): posible revocatoria`;
    const html = `<p>Estimado/a ${escapeHtml(nombre)},</p>
<p>Le informamos que el hito <strong>${escapeHtml(informe)}</strong> del protocolo <strong>${escapeHtml(codigo)}</strong> venció el <strong>${escapeHtml(fecha)}</strong> y ha pasado a estado <strong>VENCIDO</strong>.</p>
<p>La falta de entrega oportuna puede dar lugar a la suspensión o revocatoria de la aprobación del protocolo por parte del pleno del CEISH. Comuníquese con la Secretaría del CEISH para gestionar una prórroga.</p>
<p><a href="${escapeHtml(enlace)}">Ver seguimiento del protocolo</a></p>`;

    try {
      await this.email.sendHtml(hito.email_institucional!, subject, html);
      return true;
    } catch (error) {
      await this.auditarFalloCorreo(
        ACCION_FALLO_CORREO_VENCIMIENTO,
        'agenda_entregable',
        hito.id,
        hito.email_institucional!,
        error,
        { protocoloId: hito.protocolo_id, destinatarioTipo: 'INVESTIGADOR' },
      );
      return false;
    }
  }

  private async enviarCorreoVencimientoSecretaria(
    hito: HitoVencidoRow,
    correoSecretaria: string,
  ): Promise<boolean> {
    const codigo = hito.codigo_ceish ?? `#${hito.protocolo_id}`;
    const informe = etiquetaInformeSeguimiento(
      hito.tipo_hito,
      hito.numero_secuencia,
    );
    const fecha =
      toDayMonthYear(hito.fecha_vencimiento) ?? hito.fecha_vencimiento;

    const subject = `CEISH-ESPOCH — Notificación a Secretaría: hito vencido (${codigo})`;
    const html = `<p>Estimada Secretaría del CEISH,</p>
<p>El hito <strong>${escapeHtml(informe)}</strong> del protocolo <strong>${escapeHtml(codigo)}</strong> venció el <strong>${escapeHtml(fecha)}</strong> y pasó a estado <strong>VENCIDO</strong>.</p>
<p>El hito queda bloqueado para subida hasta que se otorgue una prórroga o se lleve el caso al pleno.</p>`;

    try {
      await this.email.sendHtml(correoSecretaria, subject, html);
      return true;
    } catch (error) {
      await this.auditarFalloCorreo(
        ACCION_FALLO_CORREO_VENCIMIENTO,
        'agenda_entregable',
        hito.id,
        correoSecretaria,
        error,
        { protocoloId: hito.protocolo_id, destinatarioTipo: 'SECRETARIA' },
      );
      return false;
    }
  }

  private async enviarCorreoAvisoProrroga(
    prorroga: ProrrogaActivaRow,
    offsetTipo: OffsetTipoProrroga,
    diasRestantes: number,
  ): Promise<boolean> {
    const codigo = prorroga.codigo_ceish ?? `#${prorroga.protocolo_id}`;
    const nombre = prorroga.nombres_completos ?? 'Investigador/a';
    const informe = etiquetaInformeSeguimiento(
      prorroga.tipo_hito,
      prorroga.numero_secuencia,
    );
    const fechaFin = toDayMonthYear(prorroga.fecha_fin) ?? prorroga.fecha_fin;
    const etiquetaAviso =
      offsetTipo === '24H' ? 'últimas 24 horas' : 'mitad de prórroga';

    const subject = `CEISH-ESPOCH — Aviso de prórroga (${etiquetaAviso}) (${codigo})`;
    const html = `<p>Estimado/a ${escapeHtml(nombre)},</p>
<p>Recordatorio de la prórroga #${prorroga.numero_prorroga} para el hito <strong>${escapeHtml(informe)}</strong> del protocolo <strong>${escapeHtml(codigo)}</strong>.</p>
<p>Quedan <strong>${diasRestantes} día(s)</strong> hasta el nuevo vencimiento el <strong>${escapeHtml(fechaFin)}</strong>.</p>`;

    try {
      await this.email.sendHtml(prorroga.email_institucional!, subject, html);
      return true;
    } catch (error) {
      await this.auditarFalloCorreo(
        ACCION_FALLO_CORREO_PRORROGA,
        'prorroga_hito',
        prorroga.prorroga_id,
        prorroga.email_institucional!,
        error,
        {
          protocoloId: prorroga.protocolo_id,
          agendaEntregableId: prorroga.agenda_entregable_id,
          offsetTipo,
        },
      );
      return false;
    }
  }

  private async enviarCorreoVencidoSinRenovacion(
    protocolo: ProtocoloVencidoRow,
  ): Promise<boolean> {
    const codigo = protocolo.codigo_ceish ?? `#${protocolo.id}`;
    const nombre = protocolo.nombres_completos ?? 'Investigador/a';
    const fecha =
      toDayMonthYear(protocolo.fecha_vencimiento_aprobacion) ??
      protocolo.fecha_vencimiento_aprobacion;

    const subject = `CEISH-ESPOCH — Aprobación vencida sin renovación (${codigo})`;
    const html = `<p>Estimado/a ${escapeHtml(nombre)},</p>
<p>Le informamos que la aprobación ética del protocolo <strong>${escapeHtml(codigo)}</strong> venció el <strong>${escapeHtml(fecha)}</strong> sin una renovación aprobada por el pleno del CEISH. El protocolo pasó a estado <strong>VENCIDO SIN RENOVACIÓN</strong>.</p>
<p>Desde esta fecha el protocolo no admite nuevas entregas ni puede reactivarse. Si necesita continuar la investigación, debe registrar un protocolo nuevo.</p>`;

    try {
      await this.email.sendHtml(protocolo.email_institucional!, subject, html);
      return true;
    } catch (error) {
      await this.auditarFalloCorreo(
        ACCION_FALLO_CORREO_VENCIDO_SIN_RENOVACION,
        'protocolos',
        Number(protocolo.id),
        protocolo.email_institucional!,
        error,
        { protocoloId: Number(protocolo.id), destinatarioTipo: 'INVESTIGADOR' },
      );
      return false;
    }
  }

  private async auditarFalloCorreo(
    action: string,
    table: string,
    recordId: number,
    destinatario: string,
    error: unknown,
    extra: Record<string, unknown>,
  ): Promise<void> {
    const mensaje = error instanceof Error ? error.message : String(error);
    this.logger.warn(
      `TSK-016-SG11: fallo al enviar correo (${action}) a ${destinatario}: ${mensaje}`,
    );
    await this.audit.createLog({
      action,
      table,
      recordId,
      newData: {
        destinatario,
        error: mensaje,
        ...extra,
      },
    });
  }
}
