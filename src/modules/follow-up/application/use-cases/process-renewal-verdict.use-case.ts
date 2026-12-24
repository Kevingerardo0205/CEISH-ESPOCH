import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, QueryRunner } from 'typeorm';
import { Permission } from '../../../../shared/enums/permission.enum';
import { toDayMonthYear } from '../../../../shared/services/deadline-calculator.service';
import { AuditService } from '../../../audit/application/services/audit.service';
import { escapeHtml } from '../../../evaluations/application/services/omitted-evaluators-notice';
import { IEmailServicePort } from '../../../notifications/domain/ports/email.service.port';
import {
  EstadoSolicitudRenovacion,
  MENSAJE_RENOVACION_MOTIVO_APLAZADO_REQUERIDO,
  MENSAJE_RENOVACION_MOTIVO_REQUERIDO,
  MENSAJE_RENOVACION_PRONUNCIAMIENTO_REPETIDO,
} from '../../domain/solicitud-renovacion.enums';
import {
  ProcessRenewalVerdictDto,
  PRONUNCIAMIENTOS_CON_MOTIVO,
  PronunciamientoSolicitudRenovacion,
} from '../dtos/process-renewal-verdict.dto';
import { GenerateScheduleUseCase } from './generate-schedule.use-case';

export const ACCION_RENEWAL_VERDICT_RECORDED = 'RENEWAL_VERDICT_RECORDED';
export const MENSAJE_SOLICITUD_NO_ENCONTRADA =
  'Solicitud de renovación no encontrada.';
export const MENSAJE_SOLICITUD_NO_EN_PLENO =
  'La solicitud de renovación no está en el pleno; no se puede registrar su pronunciamiento.';
export const MENSAJE_SIN_PERMISO_PLENO =
  'Solo la Secretaría puede registrar el pronunciamiento del pleno.';
/** Vigencia por defecto de la extensión del aval tras una renovación aprobada (RF-16.3). */
export const RENOVACION_VIGENCIA_ANIOS = 1;

export interface ProcessRenewalVerdictReader {
  id: number;
  permissions?: string[];
}

/** Estados que deja un pronunciamiento (TSK-016-SG14b: también APLAZADA). */
type EstadoPronunciado =
  | EstadoSolicitudRenovacion.APROBADA
  | EstadoSolicitudRenovacion.RECHAZADA
  | EstadoSolicitudRenovacion.APLAZADA;

const PRONUNCIAMIENTO_POR_ESTADO: Record<
  EstadoPronunciado,
  PronunciamientoSolicitudRenovacion
> = {
  [EstadoSolicitudRenovacion.APROBADA]:
    PronunciamientoSolicitudRenovacion.APROBADO,
  [EstadoSolicitudRenovacion.RECHAZADA]:
    PronunciamientoSolicitudRenovacion.RECHAZADO,
  [EstadoSolicitudRenovacion.APLAZADA]:
    PronunciamientoSolicitudRenovacion.APLAZADO,
};

export interface ProcessRenewalVerdictResult {
  id: number;
  protocoloId: number;
  versionId: number;
  estado: EstadoPronunciado;
  pronunciamiento: PronunciamientoSolicitudRenovacion;
  pronunciadaPor: number;
  fechaPronunciamiento: Date;
  pronunciamientoMotivo: string | null;
  /** Solo si se aprobó; fecha del nuevo vencimiento calculado por GenerateScheduleUseCase. */
  nuevaFechaVencimientoAprobacion?: string;
  /** Solo si se aprobó: id de la nueva fila `resolucion.resoluciones`. */
  nuevaResolucionId?: number;
}

interface SolicitudBloqueadaRow {
  id: string;
  protocolo_id: number;
  version_id: number;
  estado: string;
  fecha_vencimiento_aprobacion: string;
}

interface ResolucionOriginalRow {
  id: number;
  tipo_resolucion_id: number | null;
  duracion_proyecto_meses: number | null;
  periodo_seguimiento_dias: number | null;
}

/**
 * TSK-016-SG14 — spec-003 RF-16.3 (v1.7.54, decisiones 124 a 131).
 *
 * La Secretaría registra el pronunciamiento del pleno sobre una solicitud de renovación de aval
 * ético. Flujo (transaccional):
 *   1. `SELECT … FOR UPDATE` sobre la solicitud. 404 si no existe; 409 si no está en estado
 *      `EN_PLENO` o si ya tiene pronunciamiento.
 *   2. Si `APROBADO`: inserta una nueva fila en `resolucion.resoluciones` con
 *      `vigencia_aprobacion_anios = 1` (RF-16.3). Dentro de la misma transacción llama a
 *      `GenerateScheduleUseCase.execute` con `renewal.aprobacionEfectiva = old_venc` y
 *      `vigenciaAnios = 1`: eso fija `fecha_vencimiento_aprobacion = old_venc + 1 año` y crea
 *      la agenda del nuevo período (regla D5 v1.7.50: sin `INFORME_INICIO`, `INFORME_AVANCE` a la
 *      mitad, `INFORME_FINAL` a +60 días del nuevo vencimiento). Luego marca la solicitud
 *      `APROBADA`.
 *   3. Si `RECHAZADO`: marca la solicitud `RECHAZADA` con `pronunciamiento_motivo` (el DTO ya
 *      exige motivo con 400 cuando el pronunciamiento es RECHAZADO).
 *   4. Correo al investigador principal tras el commit (best-effort: no revierte el fallo).
 *   5. Auditoría `RENEWAL_VERDICT_RECORDED` tras el commit.
 */
@Injectable()
export class ProcessRenewalVerdictUseCase {
  private readonly logger = new Logger(ProcessRenewalVerdictUseCase.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly generateSchedule: GenerateScheduleUseCase,
    @Inject(IEmailServicePort)
    private readonly email: IEmailServicePort,
    private readonly audit: AuditService,
  ) {}

  async execute(
    protocolId: number,
    dto: ProcessRenewalVerdictDto,
    reader: ProcessRenewalVerdictReader,
  ): Promise<ProcessRenewalVerdictResult> {
    this.assertPermisoPleno(reader);
    // El motivo es exigido por el DTO (class-validator) con 400 si falta.
    const exigeMotivo = PRONUNCIAMIENTOS_CON_MOTIVO.includes(
      dto.pronunciamiento,
    );
    if (exigeMotivo && !dto.motivo?.trim()) {
      throw new ConflictException(
        dto.pronunciamiento === PronunciamientoSolicitudRenovacion.APLAZADO
          ? MENSAJE_RENOVACION_MOTIVO_APLAZADO_REQUERIDO
          : MENSAJE_RENOVACION_MOTIVO_REQUERIDO,
      );
    }

    const motivo = exigeMotivo ? (dto.motivo as string).trim() : null;

    const qr = this.dataSource.createQueryRunner();
    await qr.connect();
    await qr.startTransaction();
    let respuesta: ProcessRenewalVerdictResult;
    try {
      const solicitud = await this.cargarYBloquearSolicitud(qr, protocolId);

      if (dto.pronunciamiento === PronunciamientoSolicitudRenovacion.APROBADO) {
        const { nuevaResolucionId, nuevaFechaVencimientoAprobacion } =
          await this.crearAgendaPostRenovacion(qr, solicitud);
        respuesta = await this.marcarSolicitud(
          qr,
          solicitud,
          EstadoSolicitudRenovacion.APROBADA,
          reader.id,
          motivo,
          { nuevaResolucionId, nuevaFechaVencimientoAprobacion },
        );
      } else {
        // RECHAZADO o (TSK-016-SG14b, decisión 138) APLAZADO: no tocan vigencia ni protocolo.
        respuesta = await this.marcarSolicitud(
          qr,
          solicitud,
          dto.pronunciamiento === PronunciamientoSolicitudRenovacion.APLAZADO
            ? EstadoSolicitudRenovacion.APLAZADA
            : EstadoSolicitudRenovacion.RECHAZADA,
          reader.id,
          motivo,
        );
      }

      await qr.commitTransaction();
    } catch (error) {
      await qr.rollbackTransaction();
      throw error;
    } finally {
      await qr.release();
    }

    await this.audit.createLog({
      userId: reader.id,
      action: ACCION_RENEWAL_VERDICT_RECORDED,
      table: 'solicitud_renovacion',
      recordId: respuesta.id,
      newData: {
        protocoloId: respuesta.protocoloId,
        versionId: respuesta.versionId,
        estado: respuesta.estado,
        pronunciamiento: respuesta.pronunciamiento,
        pronunciamientoMotivo: respuesta.pronunciamientoMotivo,
        nuevaResolucionId: respuesta.nuevaResolucionId ?? null,
        nuevaFechaVencimientoAprobacion:
          respuesta.nuevaFechaVencimientoAprobacion ?? null,
      },
    });

    await this.notificarInvestigador(respuesta).catch((error) => {
      this.logger.error(
        `No se pudo enviar el correo del pronunciamiento de renovación (solicitud ${respuesta.id}): ${String(error)}`,
      );
    });

    return respuesta;
  }

  private assertPermisoPleno(reader: ProcessRenewalVerdictReader): void {
    const permisos = reader.permissions ?? [];
    if (!permisos.includes(Permission.PLENO_RESULTADO_REGISTRAR)) {
      throw new ForbiddenException(MENSAJE_SIN_PERMISO_PLENO);
    }
  }

  private async cargarYBloquearSolicitud(
    qr: QueryRunner,
    protocolId: number,
  ): Promise<SolicitudBloqueadaRow> {
    // Hay como máximo una solicitud viva por protocolo (índice único parcial de SG14 Paso 2a); si
    // hay varias ya cerradas, se toma la más reciente en EN_PLENO. TSK-016-SG14b: APLAZADA también
    // es viva; un PATCH sobre ella responde 409 (no está en el pleno), no 404.
    const [fila] = (await qr.query(
      `SELECT sr.id::text AS id,
              sr.protocolo_id,
              sr.version_id,
              sr.estado,
              to_char(sr.fecha_vencimiento_aprobacion, 'YYYY-MM-DD') AS fecha_vencimiento_aprobacion
         FROM seguimiento.solicitudes_renovacion sr
        WHERE sr.protocolo_id = $1
          AND sr.estado = ANY($2::text[])
        ORDER BY sr.id DESC
        LIMIT 1
          FOR UPDATE OF sr`,
      [
        protocolId,
        [
          EstadoSolicitudRenovacion.SOLICITADA,
          EstadoSolicitudRenovacion.EN_PLENO,
          EstadoSolicitudRenovacion.APROBADA,
          EstadoSolicitudRenovacion.APLAZADA,
        ],
      ],
    )) as SolicitudBloqueadaRow[];

    if (!fila) {
      throw new NotFoundException(MENSAJE_SOLICITUD_NO_ENCONTRADA);
    }
    const estado = fila.estado as EstadoSolicitudRenovacion;
    if (estado !== EstadoSolicitudRenovacion.EN_PLENO) {
      // APROBADA, SOLICITADA o APLAZADA caen aquí → 409 con mensaje específico cuando ya fue
      // aprobada.
      if (estado === EstadoSolicitudRenovacion.APROBADA) {
        throw new ConflictException(
          MENSAJE_RENOVACION_PRONUNCIAMIENTO_REPETIDO,
        );
      }
      throw new ConflictException(MENSAJE_SOLICITUD_NO_EN_PLENO);
    }
    return fila;
  }

  private async crearAgendaPostRenovacion(
    qr: QueryRunner,
    solicitud: SolicitudBloqueadaRow,
  ): Promise<{
    nuevaResolucionId: number;
    nuevaFechaVencimientoAprobacion: string;
  }> {
    const original = await this.leerResolucionOriginal(qr, solicitud);

    const [insertada] = (await qr.query(
      `INSERT INTO resolucion.resoluciones
         (protocolo_id, version_id, tipo_resolucion_id, fecha_emision,
          vigencia_aprobacion_anios, periodo_seguimiento_dias, duracion_proyecto_meses)
       VALUES ($1, $2, $3, NOW(), $4, $5, $6)
       RETURNING id`,
      [
        solicitud.protocolo_id,
        solicitud.version_id,
        original?.tipo_resolucion_id ?? null,
        RENOVACION_VIGENCIA_ANIOS,
        original?.periodo_seguimiento_dias ?? null,
        original?.duracion_proyecto_meses ?? null,
      ],
    )) as Array<{ id: number }>;
    const nuevaResolucionId = Number(insertada.id);

    const resultado = await this.generateSchedule.execute(qr, {
      protocolId: solicitud.protocolo_id,
      versionId: solicitud.version_id,
      resolutionId: nuevaResolucionId,
      renewal: {
        aprobacionEfectiva: solicitud.fecha_vencimiento_aprobacion,
        vigenciaAnios: RENOVACION_VIGENCIA_ANIOS,
      },
    });
    if (resultado.status !== 'CREATED') {
      // Un `SKIPPED_EXEMPT` sobre una renovación no tiene sentido (la tarea excluye EX de la
      // agenda); si llegara, se trata como condición inesperada y revierte.
      throw new Error(
        `GenerateScheduleUseCase devolvió estado inesperado '${resultado.status}' para la renovación del protocolo ${solicitud.protocolo_id}.`,
      );
    }
    return {
      nuevaResolucionId,
      nuevaFechaVencimientoAprobacion: resultado.approvalExpiryDate,
    };
  }

  private async leerResolucionOriginal(
    qr: QueryRunner,
    solicitud: SolicitudBloqueadaRow,
  ): Promise<ResolucionOriginalRow | undefined> {
    const [fila] = (await qr.query(
      `SELECT id, tipo_resolucion_id, duracion_proyecto_meses, periodo_seguimiento_dias
         FROM resolucion.resoluciones
        WHERE version_id = $1
          AND fecha_vencimiento_aprobacion = $2::date
        ORDER BY fecha_emision ASC NULLS FIRST, id ASC
        LIMIT 1`,
      [solicitud.version_id, solicitud.fecha_vencimiento_aprobacion],
    )) as ResolucionOriginalRow[];
    return fila;
  }

  private async marcarSolicitud(
    qr: QueryRunner,
    solicitud: SolicitudBloqueadaRow,
    estado: EstadoPronunciado,
    pronunciadaPor: number,
    motivo: string | null,
    extra?: {
      nuevaResolucionId: number;
      nuevaFechaVencimientoAprobacion: string;
    },
  ): Promise<ProcessRenewalVerdictResult> {
    const [actualizada] = (await qr.query(
      `UPDATE seguimiento.solicitudes_renovacion
          SET estado = $2,
              pronunciada_por = $3,
              fecha_pronunciamiento = NOW(),
              pronunciamiento_motivo = $4,
              updated_at = NOW()
        WHERE id = $1
        RETURNING fecha_pronunciamiento`,
      [solicitud.id, estado, pronunciadaPor, motivo],
    )) as Array<{ fecha_pronunciamiento: Date }>;

    return {
      id: Number(solicitud.id),
      protocoloId: Number(solicitud.protocolo_id),
      versionId: Number(solicitud.version_id),
      estado,
      pronunciamiento: PRONUNCIAMIENTO_POR_ESTADO[estado],
      pronunciadaPor,
      fechaPronunciamiento: actualizada.fecha_pronunciamiento,
      pronunciamientoMotivo: motivo,
      nuevaResolucionId: extra?.nuevaResolucionId,
      nuevaFechaVencimientoAprobacion: extra?.nuevaFechaVencimientoAprobacion,
    };
  }

  /** Correo al investigador principal; nunca lanza (el pronunciamiento ya está guardado). */
  private async notificarInvestigador(
    respuesta: ProcessRenewalVerdictResult,
  ): Promise<void> {
    const [destino] = await this.dataSource.query<
      Array<{
        codigo_ceish: string | null;
        nombres_completos: string | null;
        email_institucional: string | null;
      }>
    >(
      `SELECT p.codigo_ceish, u.nombres_completos, u.email_institucional
         FROM public.protocolos p
         JOIN catalogos.usuarios u ON u.id = p.investigador_principal_id
        WHERE p.id = $1`,
      [respuesta.protocoloId],
    );
    if (!destino?.email_institucional) return;

    const codigo = destino.codigo_ceish ?? `#${respuesta.protocoloId}`;
    const nombre = destino.nombres_completos ?? 'investigador/a';
    const partes = [
      `<p>Estimado/a ${escapeHtml(nombre)},</p>`,
      `<p>El pleno del CEISH se pronunció sobre su solicitud de renovación del aval ético.</p>`,
    ];
    if (respuesta.estado === EstadoSolicitudRenovacion.APROBADA) {
      const nuevaFecha =
        toDayMonthYear(respuesta.nuevaFechaVencimientoAprobacion ?? null) ?? '';
      partes.push(
        `<p><b>Protocolo:</b> ${escapeHtml(codigo)}<br>` +
          `<b>Pronunciamiento:</b> Aprobado<br>` +
          `<b>Nueva fecha de vencimiento del aval:</b> ${escapeHtml(nuevaFecha)}</p>`,
      );
    } else {
      const aplazada = respuesta.estado === EstadoSolicitudRenovacion.APLAZADA;
      partes.push(
        `<p><b>Protocolo:</b> ${escapeHtml(codigo)}<br>` +
          `<b>Pronunciamiento:</b> ${aplazada ? 'Aplazado' : 'Rechazado'}</p>`,
      );
      if (aplazada) {
        partes.push(
          '<p>La solicitud volverá a tratarse en una próxima sesión del pleno. La Secretaría le informará si se otorga una prórroga del vencimiento del aval.</p>',
        );
      }
      if (respuesta.pronunciamientoMotivo) {
        partes.push(
          `<p><b>Motivo:</b><br>${escapeHtml(respuesta.pronunciamientoMotivo).replace(/\r?\n/g, '<br>')}</p>`,
        );
      }
    }
    await this.email.sendHtml(
      destino.email_institucional,
      `CEISH: Pronunciamiento sobre la solicitud de renovación — Protocolo ${codigo}`,
      partes.join(''),
    );
  }
}
