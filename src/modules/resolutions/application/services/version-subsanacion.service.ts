import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { ProtocolDeadlineService } from '../../../protocols/application/services/protocol-deadline.service';
import { ProtocolOrmEntity } from '../../../protocols/infrastructure/database/protocol.entity.orm';
import { ProtocolVersionOrmEntity } from '../../../evaluations/infrastructure/database/protocol-version.entity.orm';
import { ReceptionOrmEntity } from '../../../reception/infrastructure/database/reception.entity.orm';
import { ProtocolStatus } from '../../../protocols/domain/enums/protocol-status.enum';
import { RequirementStatus } from '../../../protocols/domain/enums/requirement-status.enum';

/**
 * TSK-015-N13 (spec-003 RF-14.1, RF-17.5): crea la versión de subsanación (v2.0) tras un dictamen
 * «aprobado con condición». Lo usan el legacy `POST /resolutions` (tipo 2) y el flujo de cartas
 * firmadas (solo Anexo 15). Copia fiel de los pasos 1 a 4 de `resolutions.service.ts` antes de la
 * extracción: mismo orden y mismos campos.
 *
 * 1. Nueva versión con número + 1, estado 21 (EN_CONTROL_DOCUMENTAL), plazo de subsanación.
 * 2. El protocolo apunta a la nueva versión y queda en 21.
 * 3. Recepción nueva de la versión en INICIADO (9), sin faltantes.
 * 4. Snapshot por versión (TSK-015-N28-2, RF-14.4 v1.7.2): la v2.0 recibe sus propias filas de
 *    checklist, copiadas de la versión anterior. APROBADO y NO_APLICA conservan estado, observaciones
 *    y páginas; el resto pasa a NO_PRESENTADO con observaciones NULL y 0 páginas. La versión anterior
 *    no recibe UPDATE ni DELETE. Sin filas en la versión anterior, no se copia nada.
 */
@Injectable()
export class VersionSubsanacionService {
  constructor(private readonly deadlineService: ProtocolDeadlineService) {}

  async crearSiguiente(
    manager: EntityManager,
    params: {
      protocolId: number;
      protocolOrm: ProtocolOrmEntity;
      versionNumber: number | null | undefined;
      userId: number;
    },
  ): Promise<void> {
    const { protocolId, protocolOrm, versionNumber, userId } = params;
    const nextVersionNumber = (versionNumber || 1) + 1;
    const deadlineDate = this.deadlineService.calculateSubsanacionDeadline(
      new Date(),
    );
    // Id de la versión anterior: se pierde al reasignar versionActualId (paso 2).
    const versionAnteriorId: number | null =
      protocolOrm.versionActualId ?? null;

    // 1. Crear nueva versión
    const newVersion = manager.create(ProtocolVersionOrmEntity, {
      protocolId,
      versionNumber: nextVersionNumber,
      submissionDate: new Date(),
      statusId: ProtocolStatus.EN_CONTROL_DOCUMENTAL,
      correctionDeadlineDays: this.deadlineService.getCondicionDias(),
      correctionDeadlineDate: deadlineDate,
    });
    const savedVersion = await manager.save(
      ProtocolVersionOrmEntity,
      newVersion,
    );

    // 2. Asociar el protocolo a la nueva versión y sincronizar su estado a 21
    protocolOrm.versionActualId = savedVersion.id;
    protocolOrm.statusId = ProtocolStatus.EN_CONTROL_DOCUMENTAL;
    await manager.save(ProtocolOrmEntity, protocolOrm);

    // 3. Recepción nueva de la versión (INICIADO 9)
    const newReception = manager.create(ReceptionOrmEntity, {
      protocolId,
      versionId: savedVersion.id,
      statusId: ProtocolStatus.INICIADO,
      createdByUserId: userId,
      hasMissingItems: false,
    });
    await manager.save(ReceptionOrmEntity, newReception);

    // 4. Snapshot del checklist: copia de la versión anterior a la nueva (RF-14.4 v1.7.2).
    //    Se copian solo filas no eliminadas. Los parámetros son las reglas de estado.
    if (versionAnteriorId !== null) {
      await manager.query(
        `INSERT INTO public.protocolo_requisitos
           (protocolo_id, version_id, codigo_requisito, nombre_requisito,
            estado, numero_paginas, observaciones)
         SELECT protocolo_id, $1, codigo_requisito, nombre_requisito,
                CASE WHEN estado::text IN ($3, $4) THEN estado
                     ELSE $5::public.protocolo_requisitos_estado_enum END,
                CASE WHEN estado::text IN ($3, $4) THEN numero_paginas ELSE 0 END,
                CASE WHEN estado::text IN ($3, $4) THEN observaciones ELSE NULL END
           FROM public.protocolo_requisitos
          WHERE protocolo_id = $2
            AND version_id = $6
            AND eliminado_en IS NULL`,
        [
          savedVersion.id,
          protocolId,
          RequirementStatus.APROBADO,
          RequirementStatus.NO_APLICA,
          RequirementStatus.NO_PRESENTADO,
          versionAnteriorId,
        ],
      );
    }
  }
}
