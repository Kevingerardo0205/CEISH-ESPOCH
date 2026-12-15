import { Inject, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { IStorageService } from '../../../../shared/storage/domain/ports/storage.service.port';
import { CONTENT_TYPE_PDF } from '../../../storage-access/application/storage-key-access.policy';
import {
  assertAsignacionAdmiteRevision,
  cargarAsignacionParaRevision,
  claveRevisionInforme,
} from './submit-follow-up-review.use-case';

/** Validez de la URL de subida (segundos), igual que el informe de seguimiento (SG07). */
const EXPIRA_SUBIDA_SEGUNDOS = 900;

export interface RequestFollowUpReviewUploadResponse {
  uploadUrl: string;
  claveArchivo: string;
}

/**
 * TSK-016-SG08d — spec-003 RF-15.2 (v1.7.38). Paso 1 de la revisión del evaluador (Anexo 19):
 * valida la asignación (dueño y estado ASIGNADO) y devuelve la URL PUT firmada con la clave
 * protocols/{id}/follow-up/{hito}/reviews/{asignacionId}.pdf. No registra nada.
 */
@Injectable()
export class RequestFollowUpReviewUploadUseCase {
  constructor(
    private readonly dataSource: DataSource,
    @Inject(IStorageService)
    private readonly storage: IStorageService,
  ) {}

  async execute(
    asignacionId: number,
    evaluadorId: number,
  ): Promise<RequestFollowUpReviewUploadResponse> {
    const asignacion = await cargarAsignacionParaRevision(
      this.dataSource,
      asignacionId,
      evaluadorId,
      false,
    );
    assertAsignacionAdmiteRevision(asignacion);
    const claveArchivo = claveRevisionInforme(asignacion);
    const uploadUrl = await this.storage.generateUploadUrl(
      claveArchivo,
      CONTENT_TYPE_PDF,
      EXPIRA_SUBIDA_SEGUNDOS,
    );
    return { uploadUrl, claveArchivo };
  }
}
