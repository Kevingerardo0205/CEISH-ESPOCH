import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { IStorageService } from '../../../../shared/storage/domain/ports/storage.service.port';
import { parseStorageKey } from '../../../../shared/storage/domain/storage-key';
import { PronunciamientoInformeSeguimiento } from '../../../follow-up/domain/agenda-entregable.enums';
import { verificarPdfSubido } from '../../../follow-up/application/use-cases/submit-deliverable.use-case';
import {
  AssignmentStatus,
  revisionInformeRejection,
} from '../../domain/enums/assignment-status.enum';
import { SubmitFollowUpReviewDto } from '../dtos/submit-follow-up-review.dto';

export const MENSAJE_ASIGNACION_INFORME_NO_ENCONTRADA =
  'Asignación no encontrada.';
export const MENSAJE_CLAVE_REVISION_AJENA =
  'La clave del archivo no corresponde a esta asignación.';
export const MENSAJE_OBSERVACIONES_OBLIGATORIAS =
  'Las observaciones son obligatorias cuando la recomendación es OBSERVADO o CIERRE_DEFINITIVO.';

/** Solo lo que necesitan los casos de uso: DataSource o QueryRunner. */
interface SqlExecutor {
  query(sql: string, params?: unknown[]): Promise<unknown>;
}

export interface AsignacionInformeParaRevision {
  id: number;
  estadoId: number;
  informeEntregadoId: number;
  protocoloId: number;
  agendaEntregableId: number;
}

/**
 * TSK-016-SG08d — spec-003 RF-15.2 (v1.7.38). Carga la asignación del revisor con el protocolo y
 * el hito de su informe. Inexistente o de otro evaluador: 404. `bloquear` toma la fila de la
 * asignación con FOR UPDATE dentro de la transacción del submit.
 */
export async function cargarAsignacionParaRevision(
  executor: SqlExecutor,
  asignacionId: number,
  evaluadorId: number,
  bloquear: boolean,
): Promise<AsignacionInformeParaRevision> {
  const filas = (await executor.query(
    `SELECT ai.id, ai.evaluador_id, ai.estado_id, ai.informe_entregado_id,
            ie.protocolo_id, ie.agenda_entregable_id
       FROM evaluacion.asignaciones_informe ai
       JOIN seguimiento.informes_entregados ie ON ie.id = ai.informe_entregado_id
      WHERE ai.id = $1${bloquear ? ' FOR UPDATE OF ai' : ''}`,
    [asignacionId],
  )) as Array<{
    id: number;
    evaluador_id: number;
    estado_id: number;
    informe_entregado_id: number;
    protocolo_id: number;
    agenda_entregable_id: number;
  }>;
  const [fila] = filas;
  if (!fila || Number(fila.evaluador_id) !== Number(evaluadorId)) {
    throw new NotFoundException(MENSAJE_ASIGNACION_INFORME_NO_ENCONTRADA);
  }
  return {
    id: Number(fila.id),
    estadoId: Number(fila.estado_id),
    informeEntregadoId: Number(fila.informe_entregado_id),
    protocoloId: Number(fila.protocolo_id),
    agendaEntregableId: Number(fila.agenda_entregable_id),
  };
}

/** 409 si la asignación no está en ASIGNADO (en COMPLETADO, sin corrección). */
export function assertAsignacionAdmiteRevision(
  asignacion: AsignacionInformeParaRevision,
): void {
  const rechazo = revisionInformeRejection(asignacion.estadoId);
  if (rechazo) throw new ConflictException(rechazo);
}

/** Clave fija por asignación (regla REVISION_INFORME). */
export function claveRevisionInforme(
  asignacion: AsignacionInformeParaRevision,
): string {
  return `protocols/${asignacion.protocoloId}/follow-up/${asignacion.agendaEntregableId}/reviews/${asignacion.id}.pdf`;
}

export interface SubmitFollowUpReviewResponse {
  id: number;
  informeEntregadoId: number;
  estado: 'COMPLETED';
  recomendacion: PronunciamientoInformeSeguimiento;
  fechaEntregaRevision: Date;
  rutaInformePdf: string;
}

/**
 * TSK-016-SG08d — spec-003 RF-15.2 (v1.7.38). Paso 2 de la revisión del evaluador (Anexo 19):
 * valida la asignación, la clave y las observaciones, verifica el PDF igual que SG07 y, en una
 * transacción, bloquea la asignación, revalida y graba la revisión (NOW() de la base) en COMPLETADO.
 * Sin control de plazo: se acepta fuera de fecha_limite, igual que el informe de un protocolo.
 */
@Injectable()
export class SubmitFollowUpReviewUseCase {
  private readonly logger = new Logger(SubmitFollowUpReviewUseCase.name);

  constructor(
    private readonly dataSource: DataSource,
    @Inject(IStorageService)
    private readonly storage: IStorageService,
  ) {}

  async execute(
    asignacionId: number,
    dto: SubmitFollowUpReviewDto,
    evaluadorId: number,
  ): Promise<SubmitFollowUpReviewResponse> {
    const asignacion = await cargarAsignacionParaRevision(
      this.dataSource,
      asignacionId,
      evaluadorId,
      false,
    );
    assertAsignacionAdmiteRevision(asignacion);
    this.assertClaveDeLaAsignacion(dto.claveArchivo, asignacion);
    const observaciones = dto.observaciones?.trim() || null;
    if (
      dto.recomendacion !== PronunciamientoInformeSeguimiento.APROBADO &&
      !observaciones
    ) {
      throw new BadRequestException(MENSAJE_OBSERVACIONES_OBLIGATORIAS);
    }
    await verificarPdfSubido(this.storage, dto.claveArchivo, this.logger);

    const qr = this.dataSource.createQueryRunner();
    await qr.connect();
    await qr.startTransaction();
    try {
      const bloqueada = await cargarAsignacionParaRevision(
        qr,
        asignacionId,
        evaluadorId,
        true,
      );
      assertAsignacionAdmiteRevision(bloqueada);
      const [actualizada] = (await qr.query(
        `UPDATE evaluacion.asignaciones_informe
            SET ruta_informe_pdf = $2,
                recomendacion = $3,
                observaciones_evaluador = $4,
                fecha_entrega_revision = NOW(),
                estado_id = $5,
                updated_at = NOW()
          WHERE id = $1
          RETURNING fecha_entrega_revision`,
        [
          bloqueada.id,
          dto.claveArchivo,
          dto.recomendacion,
          observaciones,
          AssignmentStatus.COMPLETED,
        ],
      )) as [Array<{ fecha_entrega_revision: Date }>, number];
      await qr.commitTransaction();
      return {
        id: bloqueada.id,
        informeEntregadoId: bloqueada.informeEntregadoId,
        estado: 'COMPLETED',
        recomendacion: dto.recomendacion,
        fechaEntregaRevision: actualizada[0].fecha_entrega_revision,
        rutaInformePdf: dto.claveArchivo,
      };
    } catch (error) {
      await qr.rollbackTransaction();
      throw error;
    } finally {
      await qr.release();
    }
  }

  /** La clave debe ser REVISION_INFORME del protocolo, el hito y la asignación. */
  private assertClaveDeLaAsignacion(
    clave: string,
    asignacion: AsignacionInformeParaRevision,
  ): void {
    const parsed = parseStorageKey(clave);
    if (
      parsed.rule !== 'REVISION_INFORME' ||
      parsed.protocolId !== asignacion.protocoloId ||
      parsed.agendaEntregableId !== asignacion.agendaEntregableId ||
      parsed.asignacionInformeId !== asignacion.id
    ) {
      throw new BadRequestException(MENSAJE_CLAVE_REVISION_AJENA);
    }
  }
}
