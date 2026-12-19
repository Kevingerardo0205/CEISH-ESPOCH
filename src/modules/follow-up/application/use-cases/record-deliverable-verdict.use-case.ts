import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, QueryRunner } from 'typeorm';
import { ConvocatoriaItemTipo } from '../../../../shared/enums/agenda-section.enum';
import {
  addCalendarDaysToDateString,
  toCalendarDateString,
  toDayMonthYear,
} from '../../../../shared/services/deadline-calculator.service';
import { escapeHtml } from '../../../evaluations/application/services/omitted-evaluators-notice';
import { evaluarVentanaResultadoPleno } from '../../../evaluations/domain/services/ventana-resultado-pleno';
import { IEmailServicePort } from '../../../notifications/domain/ports/email.service.port';
import {
  SP_AVISO_HITO_SEGUIMIENTO_OFFSET_1,
  SP_AVISO_HITO_SEGUIMIENTO_OFFSET_2,
  SP_PLAZO_OBSERVACIONES_SEGUIMIENTO,
  SystemParamsService,
} from '../../../sistema/application/services/system-params.service';
import {
  etiquetaInformeSeguimiento,
  PronunciamientoInformeSeguimiento,
  TipoHitoSeguimiento,
} from '../../domain/agenda-entregable.enums';
import { diasEntreFechas } from '../../domain/follow-up-alert-rules';
import { RecordDeliverableVerdictDto } from '../dtos/record-deliverable-verdict.dto';

export const MENSAJE_CONVOCATORIA_NO_ENCONTRADA = 'Convocatoria no encontrada.';
export const MENSAJE_INFORME_NO_AGENDADO =
  'Informe no encontrado en esta convocatoria.';
export const MENSAJE_INFORME_CON_PRONUNCIAMIENTO =
  'Este informe ya tiene pronunciamiento.';

const ETIQUETA_PRONUNCIAMIENTO: Record<
  PronunciamientoInformeSeguimiento,
  string
> = {
  [PronunciamientoInformeSeguimiento.APROBADO]: 'Aprobado',
  [PronunciamientoInformeSeguimiento.OBSERVADO]: 'Observado',
  [PronunciamientoInformeSeguimiento.CIERRE_DEFINITIVO]: 'Cierre definitivo',
};

export interface RecordDeliverableVerdictResponse {
  convocatoriaId: string;
  convocatoriaProtocoloId: string;
  informeEntregadoId: number;
  protocolId: number;
  agendaEntregableId: number;
  pronunciamiento: PronunciamientoInformeSeguimiento;
  fechaPronunciamiento: Date;
  estadoHito: string;
  fechaVencimiento: string;
}

interface ConvocatoriaRow {
  estado: string;
  fecha_reunion: Date | null;
  ahora: Date;
}

interface InformeRow {
  id: number;
  protocolo_id: number;
  agenda_entregable_id: number;
  pronunciamiento: string | null;
}

interface HitoActualizado {
  tipo_hito: TipoHitoSeguimiento;
  numero_secuencia: number;
  estado: string;
  fecha_vencimiento: string;
}

/**
 * TSK-016-SG09 — spec-003 RF-15.3 (v1.7.44, decisiones 73 a 81). La Secretaría registra el
 * pronunciamiento del pleno sobre un informe de seguimiento. En una transacción bloquea el informe,
 * revalida que no tenga pronunciamiento, lo guarda con NOW() de la base y las observaciones del pleno
 * (v1.7.45, TSK-016-SG09b; NULL si no hay), y pasa SOLO su hito al mismo estado. OBSERVADO fija la
 * nueva fecha límite en días calendario desde hoy en America/Guayaquil y deja registrados los avisos
 * previos que esa fecha ya alcanza (v1.7.48, TSK-016-SG09d).
 * El correo al investigador principal sale después del commit (best effort).
 */
@Injectable()
export class RecordDeliverableVerdictUseCase {
  private readonly logger = new Logger(RecordDeliverableVerdictUseCase.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly systemParams: SystemParamsService,
    @Inject(IEmailServicePort)
    private readonly email: IEmailServicePort,
  ) {}

  async execute(
    convocatoriaId: string,
    convocatoriaProtocoloId: string,
    dto: RecordDeliverableVerdictDto,
  ): Promise<RecordDeliverableVerdictResponse> {
    const informeId = await this.validarInformeAgendado(
      convocatoriaId,
      convocatoriaProtocoloId,
    );

    const observaciones = dto.observaciones?.trim() || null;

    const qr = this.dataSource.createQueryRunner();
    await qr.connect();
    await qr.startTransaction();
    let respuesta: RecordDeliverableVerdictResponse;
    let hito: HitoActualizado;
    try {
      const [bloqueado] = (await qr.query(
        `SELECT id, protocolo_id, agenda_entregable_id, pronunciamiento
           FROM seguimiento.informes_entregados
          WHERE id = $1
            FOR UPDATE`,
        [informeId],
      )) as InformeRow[];
      this.assertSinPronunciamiento(bloqueado.pronunciamiento);

      const [[guardado]] = (await qr.query(
        `UPDATE seguimiento.informes_entregados
            SET pronunciamiento = $2, fecha_pronunciamiento = NOW(),
                observaciones_pleno = $3, updated_at = NOW()
          WHERE id = $1
          RETURNING fecha_pronunciamiento, NOW() AS ahora`,
        [informeId, dto.pronunciamiento, observaciones],
      )) as [Array<{ fecha_pronunciamiento: Date; ahora: Date }>, number];
      hito = await this.actualizarHito(
        qr,
        Number(bloqueado.agenda_entregable_id),
        dto.pronunciamiento,
        guardado.ahora,
      );
      await qr.commitTransaction();
      respuesta = {
        convocatoriaId,
        convocatoriaProtocoloId,
        informeEntregadoId: informeId,
        protocolId: Number(bloqueado.protocolo_id),
        agendaEntregableId: Number(bloqueado.agenda_entregable_id),
        pronunciamiento: dto.pronunciamiento,
        fechaPronunciamiento: guardado.fecha_pronunciamiento,
        estadoHito: hito.estado,
        fechaVencimiento: hito.fecha_vencimiento,
      };
    } catch (error) {
      await qr.rollbackTransaction();
      throw error;
    } finally {
      await qr.release();
    }

    await this.notificarInvestigador(respuesta, hito, observaciones);
    return respuesta;
  }

  /** V1 a V4 de RF-15.3, en orden. Devuelve el id del informe agendado. */
  private async validarInformeAgendado(
    convocatoriaId: string,
    convocatoriaProtocoloId: string,
  ): Promise<number> {
    const [convocatoria] = await this.dataSource.query<ConvocatoriaRow[]>(
      `SELECT estado, fecha_reunion, NOW() AS ahora
         FROM evaluacion.convocatorias
        WHERE id = $1`,
      [convocatoriaId],
    );
    if (!convocatoria) {
      throw new NotFoundException(MENSAJE_CONVOCATORIA_NO_ENCONTRADA);
    }

    const [informe] = await this.dataSource.query<InformeRow[]>(
      `SELECT ie.id, ie.protocolo_id, ie.agenda_entregable_id, ie.pronunciamiento
         FROM evaluacion.convocatoria_protocolos cp
         JOIN seguimiento.informes_entregados ie ON ie.id = cp.informe_entregado_id
        WHERE cp.id = $1 AND cp.convocatoria_id = $2 AND cp.item_tipo = $3`,
      [
        convocatoriaProtocoloId,
        convocatoriaId,
        ConvocatoriaItemTipo.INFORME_SEGUIMIENTO,
      ],
    );
    if (!informe) throw new NotFoundException(MENSAJE_INFORME_NO_AGENDADO);

    const motivo = evaluarVentanaResultadoPleno({
      convocatoriaEstado: convocatoria.estado,
      fechaReunion: convocatoria.fecha_reunion,
      ahora: convocatoria.ahora,
    });
    if (motivo === 'CANCELADA') {
      throw new ConflictException('La convocatoria fue cancelada.');
    }
    if (motivo !== null) {
      throw new ConflictException(
        'La reunión de esta convocatoria aún no se ha realizado.',
      );
    }

    this.assertSinPronunciamiento(informe.pronunciamiento);
    return Number(informe.id);
  }

  private assertSinPronunciamiento(pronunciamiento: string | null): void {
    if (pronunciamiento !== null) {
      throw new ConflictException(MENSAJE_INFORME_CON_PRONUNCIAMIENTO);
    }
  }

  /** Solo el hito del informe; la fecha límite cambia únicamente con OBSERVADO. */
  private async actualizarHito(
    qr: QueryRunner,
    hitoId: number,
    pronunciamiento: PronunciamientoInformeSeguimiento,
    ahora: Date,
  ): Promise<HitoActualizado> {
    const hoy = toCalendarDateString(ahora);
    const nuevaFecha =
      pronunciamiento === PronunciamientoInformeSeguimiento.OBSERVADO
        ? addCalendarDaysToDateString(
            hoy,
            this.systemParams.get(SP_PLAZO_OBSERVACIONES_SEGUIMIENTO),
          )
        : null;
    const [[hito]] = (await qr.query(
      `UPDATE seguimiento.agenda_entregables
          SET estado = $2,
              fecha_vencimiento = COALESCE($3::date, fecha_vencimiento),
              updated_at = NOW()
        WHERE id = $1
        RETURNING tipo_hito, numero_secuencia, estado,
                  to_char(fecha_vencimiento, 'YYYY-MM-DD') AS fecha_vencimiento`,
      [hitoId, pronunciamiento, nuevaFecha],
    )) as [HitoActualizado[], number];
    if (nuevaFecha !== null) {
      // TSK-016-SG10 (v1.7.47, decisión 92): los avisos previos se reinician sobre la nueva fecha.
      await qr.query(
        `DELETE FROM seguimiento.alertas_hitos_enviadas WHERE agenda_entregable_id = $1`,
        [hitoId],
      );
      await this.registrarAvisosCubiertos(
        qr,
        hitoId,
        diasEntreFechas(hoy, nuevaFecha),
      );
    }
    return hito;
  }

  /**
   * TSK-016-SG09d (v1.7.48, decisión 98): el correo del pronunciamiento ya informa la nueva fecha; los
   * umbrales que ese día ya están alcanzados se registran para que el cron no los repita.
   */
  private async registrarAvisosCubiertos(
    qr: QueryRunner,
    hitoId: number,
    diasRestantes: number,
  ): Promise<void> {
    const cubiertos = [
      this.systemParams.get(SP_AVISO_HITO_SEGUIMIENTO_OFFSET_1),
      this.systemParams.get(SP_AVISO_HITO_SEGUIMIENTO_OFFSET_2),
    ].filter((umbral) => umbral >= diasRestantes);
    if (!cubiertos.length) return;
    await qr.query(
      `INSERT INTO seguimiento.alertas_hitos_enviadas (agenda_entregable_id, offset_dias)
       SELECT $1, unnest($2::int[])
       ON CONFLICT (agenda_entregable_id, offset_dias) DO NOTHING`,
      [hitoId, cubiertos],
    );
  }

  /** Nunca lanza: el pronunciamiento ya está guardado. */
  private async notificarInvestigador(
    registro: RecordDeliverableVerdictResponse,
    hito: HitoActualizado,
    observaciones: string | null,
  ): Promise<void> {
    try {
      const [destino] = await this.dataSource.query<
        Array<{
          codigo_ceish: string | null;
          nombres_completos: string;
          email_institucional: string | null;
        }>
      >(
        `SELECT p.codigo_ceish, u.nombres_completos, u.email_institucional
           FROM public.protocolos p
           JOIN catalogos.usuarios u ON u.id = p.investigador_principal_id
          WHERE p.id = $1`,
        [registro.protocolId],
      );
      if (!destino?.email_institucional) return;

      const codigo = destino.codigo_ceish ?? 'S/C';
      const informe = etiquetaInformeSeguimiento(
        hito.tipo_hito,
        Number(hito.numero_secuencia),
      );
      const partes = [
        `<p>Estimado/a ${escapeHtml(destino.nombres_completos)},</p>`,
        `<p>El pleno del CEISH se pronunció sobre un informe de seguimiento de su protocolo.</p>`,
        `<p><b>Protocolo:</b> ${escapeHtml(codigo)}<br>` +
          `<b>Informe:</b> ${escapeHtml(informe)}<br>` +
          `<b>Pronunciamiento:</b> ${ETIQUETA_PRONUNCIAMIENTO[registro.pronunciamiento]}</p>`,
      ];
      if (observaciones) {
        partes.push(
          `<p><b>Observaciones:</b><br>${escapeHtml(observaciones).replace(/\r?\n/g, '<br>')}</p>`,
        );
      }
      if (
        registro.pronunciamiento === PronunciamientoInformeSeguimiento.OBSERVADO
      ) {
        partes.push(
          `<p>Debe subir el informe corregido hasta el <b>${toDayMonthYear(registro.fechaVencimiento)}</b>.</p>`,
        );
      }
      await this.email.sendHtml(
        destino.email_institucional,
        `CEISH: Pronunciamiento sobre ${informe} — Protocolo ${codigo}`,
        partes.join(''),
      );
    } catch (error) {
      this.logger.error(
        `No se pudo enviar el correo del pronunciamiento (informe ${registro.informeEntregadoId}): ${String(error)}`,
      );
    }
  }
}
