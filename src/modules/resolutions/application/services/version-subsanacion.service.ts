import { ConflictException, Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { ProtocolDeadlineService } from '../../../protocols/application/services/protocol-deadline.service';
import { ProtocolOrmEntity } from '../../../protocols/infrastructure/database/protocol.entity.orm';
import { ProtocolVersionOrmEntity } from '../../../evaluations/infrastructure/database/protocol-version.entity.orm';
import { ReceptionOrmEntity } from '../../../reception/infrastructure/database/reception.entity.orm';
import { ProtocolStatus } from '../../../protocols/domain/enums/protocol-status.enum';
import { RequirementStatus } from '../../../protocols/domain/enums/requirement-status.enum';
import { InheritEvaluatorsUseCase } from '../../../evaluations/application/use-cases/inherit-evaluators.use-case';
import type { OmittedEvaluator } from '../../../evaluations/application/use-cases/inherit-evaluators.use-case';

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
 * 5. Evaluadores heredados (TSK-015-N28-6a, RF-14.5 v1.7.7): último paso, en la misma transacción.
 *    Devuelve los omitidos y la cuenta heredada; el llamador avisa a la Secretaría con `notifyOmitted`
 *    y, si la cuenta es menor que 2, a la Presidencia con `notifyFloor`, tras su commit.
 */
/**
 * TSK-015-N28-4 (RF-14.3, RF-14.4 v1.7.4): solicitud ya validada por CartasFirmadasService, lista para
 * aplicarse sobre la v2.0. CORREGIR identifica la fila de la v2.0 por su clave (la misma que la de la
 * fila de la versión anterior); AGREGAR trae el código y el nombre del catálogo.
 */
export type SolicitudResuelta =
  | { tipo: 'CORREGIR'; clave: string }
  | { tipo: 'AGREGAR'; codigo: string; nombre: string };

/**
 * Resultado de `crearSiguiente` cuando hubo herencia (TSK-015-N28-6c-3b): los omitidos para la
 * Secretaría, el número de la versión creada y las filas copiadas en estado 5 para el piso.
 */
export interface VersionSiguienteResultado {
  omitted: OmittedEvaluator[];
  versionNumber: number;
  inheritedCount: number;
}

@Injectable()
export class VersionSubsanacionService {
  constructor(
    private readonly deadlineService: ProtocolDeadlineService,
    private readonly inheritEvaluators: InheritEvaluatorsUseCase,
  ) {}

  /** Aviso de evaluadores omitidos a la Secretaría; solo después del commit del llamador. */
  notifyOmitted(
    protocol: { protocolId: number; protocolCode?: string | null },
    omitted: OmittedEvaluator[],
  ): Promise<void> {
    return this.inheritEvaluators.notifyOmitted(protocol, omitted);
  }

  /** Aviso del piso a la Presidencia; solo después del commit del llamador (TSK-015-N28-6c-3b). */
  notifyFloor(
    protocol: { protocolId: number; protocolCode?: string | null },
    versionNumber: number,
    inheritedCount: number,
  ): Promise<void> {
    return this.inheritEvaluators.notifyFloor(
      protocol,
      versionNumber,
      inheritedCount,
    );
  }

  /**
   * Crea la v2.0 dentro de la transacción del llamador. Devuelve `null` si no hubo herencia (sin
   * versión anterior de la que copiar); en ese caso el llamador no avisa del piso.
   */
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
  ): Promise<VersionSiguienteResultado | null> {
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

    // 6. Filas espejo (TSK-015-N28-5, RF-14.7 v1.7.5): después de las solicitudes, para que una fila
    //    CORREGIR nunca reciba documento copiado (la guarda RF-14.8 dependería de ello).
    if (versionAnteriorId !== null) {
      await this.copiarFilasEspejo(manager, {
        protocolId,
        versionAnteriorId,
        versionId: savedVersion.id,
      });
    }

    // 7. Evaluadores heredados en estado 5 (TSK-015-N28-6a, RF-14.5 v1.7.7).
    if (versionAnteriorId === null) return null;
    const { omitted, inherited } = await this.inheritEvaluators.execute(
      manager,
      {
        previousVersionId: versionAnteriorId,
        newVersionId: savedVersion.id,
      },
    );
    return {
      omitted,
      versionNumber: nextVersionNumber,
      inheritedCount: inherited.length,
    };
  }

  /**
   * TSK-015-N28-5 (RF-14.7 v1.7.5): por cada requisito heredado de la v2.0 que sigue APROBADO y sin
   * solicitud, inserta una fila de `recepcion.documentos` que apunta a la misma clave de almacenamiento
   * (sin copiar el objeto). El documento origen es el de `id` mayor entre los de la fila de la versión
   * anterior con la misma clave (requisito_id) y version_id NULL o de la versión anterior. No hace
   * UPDATE ni DELETE sobre la versión anterior.
   */
  private async copiarFilasEspejo(
    manager: EntityManager,
    params: {
      protocolId: number;
      versionAnteriorId: number;
      versionId: number;
    },
  ): Promise<void> {
    const { protocolId, versionAnteriorId, versionId } = params;
    await manager.query(
      `INSERT INTO recepcion.documentos
         (protocolo_id, version_id, requisito_id, tipo_documento_id, nombre_archivo, ruta,
          numero_hojas, hash_checksum, "tamaño_bytes", es_confidencial, validado_secretaria,
          subido_por, creado_en)
       SELECT o.protocolo_id, $1, r2.id, o.tipo_documento_id, o.nombre_archivo, o.ruta,
              o.numero_hojas, o.hash_checksum, o."tamaño_bytes", o.es_confidencial,
              o.validado_secretaria, o.subido_por, o.creado_en
         FROM public.protocolo_requisitos r2
         JOIN LATERAL (
           SELECT d.*
             FROM recepcion.documentos d
             JOIN public.protocolo_requisitos r1 ON r1.id = d.requisito_id
            WHERE r1.protocolo_id = r2.protocolo_id
              AND r1.version_id = $2
              AND r1.eliminado_en IS NULL
              AND COALESCE(NULLIF(btrim(r1.codigo_requisito), ''), r1.nombre_requisito)
                  = COALESCE(NULLIF(btrim(r2.codigo_requisito), ''), r2.nombre_requisito)
              AND (d.version_id IS NULL OR d.version_id = $2)
            ORDER BY d.id DESC
            LIMIT 1
         ) o ON true
        WHERE r2.protocolo_id = $3
          AND r2.version_id = $1
          AND r2.eliminado_en IS NULL
          AND r2.solicitud_tipo IS NULL
          AND r2.estado::text = $4`,
      [versionId, versionAnteriorId, protocolId, RequirementStatus.APROBADO],
    );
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
