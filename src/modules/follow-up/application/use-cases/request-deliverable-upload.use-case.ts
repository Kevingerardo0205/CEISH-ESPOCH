import { Inject, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { randomUUID } from 'crypto';
import { IStorageService } from '../../../../shared/storage/domain/ports/storage.service.port';
import { CONTENT_TYPE_PDF } from '../../../storage-access/application/storage-key-access.policy';
import {
  TipoDocumentoSeguimiento,
  tipoDocumentoDeHito,
} from '../../domain/agenda-entregable.enums';
import {
  assertHitoAdmiteEntrega,
  cargarHitoParaEntrega,
} from './submit-deliverable.use-case';

/** Validez de la URL de subida (segundos), igual que la carta firmada. */
const EXPIRA_SUBIDA_SEGUNDOS = 900;

export interface RequestDeliverableUploadResponse {
  uploadUrl: string;
  claveArchivo: string;
  tipoDocumento: TipoDocumentoSeguimiento;
}

/**
 * TSK-016-SG07 — spec-003 RF-15.2 (v1.7.34). Paso 1 de la subida del informe de seguimiento:
 * valida acceso (investigador principal) y estado del hito (PENDIENTE u OBSERVADO), y devuelve la
 * URL PUT firmada con la clave protocols/{id}/follow-up/{hito}/{uuid}.pdf. No registra nada.
 */
@Injectable()
export class RequestDeliverableUploadUseCase {
  constructor(
    private readonly dataSource: DataSource,
    @Inject(IStorageService)
    private readonly storage: IStorageService,
  ) {}

  async execute(
    protocolId: number,
    deliverableId: number,
    usuarioId: number,
  ): Promise<RequestDeliverableUploadResponse> {
    const hito = await cargarHitoParaEntrega(
      this.dataSource,
      protocolId,
      deliverableId,
      usuarioId,
      false,
    );
    assertHitoAdmiteEntrega(hito);
    const claveArchivo = `protocols/${protocolId}/follow-up/${hito.id}/${randomUUID()}.pdf`;
    const uploadUrl = await this.storage.generateUploadUrl(
      claveArchivo,
      CONTENT_TYPE_PDF,
      EXPIRA_SUBIDA_SEGUNDOS,
    );
    return {
      uploadUrl,
      claveArchivo,
      tipoDocumento: tipoDocumentoDeHito(hito.tipoHito),
    };
  }
}
