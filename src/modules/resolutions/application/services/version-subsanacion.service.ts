import { ConflictException, Injectable } from '@nestjs/common';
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
/**
 * TSK-015-N28-4 (RF-14.3, RF-14.4 v1.7.4): solicitud ya validada por CartasFirmadasService, lista para
 * aplicarse sobre la v2.0. CORREGIR identifica la fila de la v2.0 por su clave (la misma que la de la
 * fila de la versión anterior); AGREGAR trae el código y el nombre del catálogo.
 */
export type SolicitudResuelta =
  | { tipo: 'CORREGIR'; clave: string }
  | { tipo: 'AGREGAR'; codigo: string; nombre: string };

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
      /** TSK-015-N28-4: solicitudes de la carta M2; opcional (el llamador legacy no las pasa). */
      solicitudes?: SolicitudResuelta[];
    },
  ): Promise<void> {
    const { protocolId, protocolOrm, versionNumber, userId, solicitudes } =
      params;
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

    // 5. Solicitudes de la carta (TSK-015-N28-4): en la misma transacción que la v2.0 y tras el snapshot.
    if (solicitudes && solicitudes.length > 0) {
      await this.aplicarSolicitudes(manager, {
        protocolId,
        versionId: savedVersion.id,
        userId,
        solicitudes,
      });
    }
  }

  /**
   * CORREGIR reabre la fila de la v2.0 (NO_PRESENTADO, sin observaciones ni páginas) y registra la
   * solicitud. AGREGAR inserta la fila nueva del catálogo con la misma clave que usará el checklist.
   * Una fila a corregir que no existe en la v2.0 responde 409.
   */
  private async aplicarSolicitudes(
    manager: EntityManager,
    params: {
      protocolId: number;
      versionId: number;
      userId: number;
      solicitudes: SolicitudResuelta[];
    },
  ): Promise<void> {
    const { protocolId, versionId, userId, solicitudes } = params;
    for (const solicitud of solicitudes) {
      if (solicitud.tipo === 'CORREGIR') {
        const [, afectadas] = await manager.query<[unknown, number]>(
          `UPDATE public.protocolo_requisitos
              SET estado = $4::public.protocolo_requisitos_estado_enum,
                  observaciones = NULL,
                  numero_paginas = 0,
                  solicitud_tipo = 'CORREGIR',
                  solicitud_origen = 'CARTA',
                  solicitado_por = $5,
                  solicitado_en = now(),
                  actualizado_en = now()
            WHERE protocolo_id = $1
              AND version_id = $2
              AND eliminado_en IS NULL
              AND COALESCE(NULLIF(btrim(codigo_requisito), ''), nombre_requisito) = $3`,
          [
            protocolId,
            versionId,
            solicitud.clave,
            RequirementStatus.NO_PRESENTADO,
            userId,
          ],
        );
        if (afectadas !== 1) {
          throw new ConflictException(
            'El requisito a corregir no existe en la nueva versión del protocolo.',
          );
        }
      } else {
        await manager.query(
          `INSERT INTO public.protocolo_requisitos
             (protocolo_id, version_id, codigo_requisito, nombre_requisito,
              estado, numero_paginas, observaciones,
              solicitud_tipo, solicitud_origen, solicitado_por, solicitado_en)
           VALUES ($1, $2, $3, $4, $5::public.protocolo_requisitos_estado_enum, 0, NULL,
                   'AGREGAR', 'CARTA', $6, now())`,
          [
            protocolId,
            versionId,
            solicitud.codigo,
            solicitud.nombre,
            RequirementStatus.NO_PRESENTADO,
            userId,
          ],
        );
      }
    }
  }
}
