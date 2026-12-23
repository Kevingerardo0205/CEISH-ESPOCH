import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Permission } from '../../../shared/enums/permission.enum';
import {
  AssignmentStatus,
  revisionInformeRejection,
} from '../../evaluations/domain/enums/assignment-status.enum';
import { ProtocolsService } from '../../protocols/application/services/protocols.service';
import { ProtocolStatus } from '../../protocols/domain/enums/protocol-status.enum';
import { ReceptionStatus } from '../../protocols/domain/enums/reception-status.enum';
import { IProtocolRepository } from '../../protocols/domain/ports/protocol.repository.port';
import { ReceptionService } from '../../reception/application/services/reception.service';
import { canReadResolution } from '../../resolutions/application/services/resolutions.service';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { CartaFirmadaOrmEntity } from '../../resolutions/infrastructure/database/carta-firmada.entity.orm';
import { rechazoEntregaInforme } from '../../follow-up/domain/agenda-entregable.enums';

/**
 * TSK-015-N22a (hallazgo C lectura, hallazgo I, hallazgo Evaluador / tarea B7).
 * Decide si un usuario puede leer el recurso al que pertenece una clave de storage.
 * Reutiliza las reglas existentes: canReadResolution (N17), ProtocolsService.findOneForReader
 * (RF-02.10). No duplica reglas.
 */

/** Usuario autenticado tal como lo deja JwtStrategy.validate en req.user. */
export interface StorageReader {
  id: number;
  permissions?: string[];
}

// TSK-015-DT03: parseStorageKey y sus tipos viven en shared (rompe el ciclo reception ↔
// storage-access); se reexportan para no cambiar a quienes los importan desde aquí.
// TSK-015-DT09: protocoloDeRuta (DT-03) también vive en shared, para createResolution.
import {
  parseStorageKey,
  protocoloDeRuta,
  StorageKeyRule,
} from '../../../shared/storage/domain/storage-key';
export { parseStorageKey };
export type {
  ParsedStorageKey,
  StorageKeyRule,
} from '../../../shared/storage/domain/storage-key';

const ARCHIVO_NO_ENCONTRADO = 'Archivo no encontrado.';
const DOCUMENTO_NO_ENCONTRADO = 'Documento no encontrado.';

/** TSK-015-N22b: tipos MIME que se firman para escritura, por origen de la clave. */
export const CONTENT_TYPE_PDF = 'application/pdf';
export const CONTENT_TYPE_DOCX =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const CONTENT_TYPE_INVALIDO = 'Tipo de contenido no permitido para esta clave.';
const SIN_PERMISO_RESOLUCION = 'No tienes permiso para subir resoluciones.';
const SIN_PERMISO_PLANTILLA = 'No tienes permiso para subir plantillas.';
const ESTADO_NO_ADMITE_SUBIDA =
  'El protocolo no admite subir documentos en su estado actual.';

@Injectable()
export class StorageKeyAccessPolicy {
  constructor(
    private readonly protocolsService: ProtocolsService,
    private readonly protocolRepository: IProtocolRepository,
    private readonly receptionService: ReceptionService,
    @InjectRepository(CartaFirmadaOrmEntity)
    private readonly cartasRepo: Repository<CartaFirmadaOrmEntity>,
    // TSK-016-SG07: la agenda se lee con SQL, como en FollowUpModule (su entidad ORM no se registra).
    private readonly dataSource: DataSource,
  ) {}

  /** Lanza 400 si la clave es inválida y 404 (sin revelar existencia) si no puede leerla. */
  async assertCanRead(key: string, reader: StorageReader): Promise<void> {
    const parsed = parseStorageKey(key);
    const noEncontrado = new NotFoundException(ARCHIVO_NO_ENCONTRADO);

    switch (parsed.rule) {
      case 'RESOLUCION': {
        const protocol = await this.protocolRepository.findById(
          parsed.protocolId as number,
        );
        if (
          !protocol ||
          !canReadResolution(protocol.principalInvestigatorId, reader)
        ) {
          throw noEncontrado;
        }
        return;
      }
      case 'CARTA_FIRMADA': {
        // TSK-015-N09 (RF-17.4 v1.6.6): la regla de resolución y, sin RESOLUCION_HISTORIAL,
        // solo la clave de la versión vigente.
        const protocol = await this.protocolRepository.findById(
          parsed.protocolId as number,
        );
        if (
          !protocol ||
          !canReadResolution(protocol.principalInvestigatorId, reader)
        ) {
          throw noEncontrado;
        }
        if (this.tienePermiso(reader, Permission.RESOLUCION_HISTORIAL)) return;
        const esVigente = await this.cartasRepo.exists({
          where: { claveArchivo: key, vigente: true },
        });
        if (!esVigente) throw noEncontrado;
        return;
      }
      case 'INFORME_SEGUIMIENTO': {
        // TSK-016-SG07 (RF-15.2 v1.7.34): investigador principal o RESOLUCION_HISTORIAL.
        // TSK-016-SG08c (v1.7.37): también el revisor con asignación para un informe de ese
        // hito y protocolo (incluye las entregas anteriores con OBSERVADO).
        const protocol = await this.protocolRepository.findById(
          parsed.protocolId as number,
        );
        if (!protocol) throw noEncontrado;
        if (canReadResolution(protocol.principalInvestigatorId, reader)) return;
        const [revisor] = await this.dataSource.query<Array<{ ok: number }>>(
          `SELECT 1 AS ok
             FROM evaluacion.asignaciones_informe ai
             JOIN seguimiento.informes_entregados ie ON ie.id = ai.informe_entregado_id
            WHERE ai.evaluador_id = $1
              AND ie.agenda_entregable_id = $2
              AND ie.protocolo_id = $3
            LIMIT 1`,
          [reader.id, parsed.agendaEntregableId, parsed.protocolId],
        );
        if (!revisor) throw noEncontrado;
        return;
      }
      case 'REVISION_INFORME': {
        // TSK-016-SG08d (RF-15.2 v1.7.38): confidencial, igual que el informe del evaluador de un
        // protocolo: el evaluador dueño, EVALUACION_INFORMES o RESOLUCION_HISTORIAL.
        const asignacion = await this.asignacionDeRevision(
          parsed.protocolId as number,
          parsed.agendaEntregableId as number,
          parsed.asignacionInformeId as number,
        );
        if (!asignacion) throw noEncontrado;
        if (Number(asignacion.evaluador_id) === Number(reader.id)) return;
        if (
          this.tieneInformes(reader) ||
          this.tienePermiso(reader, Permission.RESOLUCION_HISTORIAL)
        ) {
          return;
        }
        throw noEncontrado;
      }
      case 'ANEXO_25': {
        // TSK-016-SG14 (RF-16.1 v1.7.54): clave del Anexo 25 de la solicitud de renovación;
        // solo el investigador principal del protocolo o RESOLUCION_HISTORIAL (historial del pleno).
        const protocol = await this.protocolRepository.findById(
          parsed.protocolId as number,
        );
        if (
          !protocol ||
          !canReadResolution(protocol.principalInvestigatorId, reader)
        ) {
          throw noEncontrado;
        }
        return;
      }
      case 'REQUISITO':
        if (
          !(await this.puedeVerProtocolo(parsed.protocolId as number, reader))
        ) {
          throw noEncontrado;
        }
        return;
      case 'PROTOCOLO_EVALUACION':
        if (
          !(await this.puedeVerDocumentoDeEvaluacion(
            parsed.protocolId as number,
            reader,
          ))
        ) {
          throw noEncontrado;
        }
        return;
      case 'CV':
        if (String(parsed.ownerId) !== String(reader.id)) throw noEncontrado;
        return;
      case 'PLANTILLA':
        // Lectura de plantillas para cualquier usuario autenticado (decisión de la usuaria).
        return;
      case 'ANEXO9':
        // El Anexo 9 se descarga por GET /evaluations/:id/document (dueño de la evaluación).
        // Por clave solo lo ve quien gestiona informes.
        if (!this.tieneInformes(reader)) throw noEncontrado;
        return;
      default:
        throw noEncontrado;
    }
  }

  /**
   * TSK-015-N22b: decide si el usuario puede pedir una URL PUT para la clave.
   * 404 sin revelar existencia (no es dueño o no tiene asignación); 403 si falta un permiso
   * de rol (resoluciones, plantillas); 409 si es el investigador principal pero el estado del
   * protocolo no admite subir; 400 si el tipo de contenido no corresponde a la clave.
   */
  async assertCanWrite(
    key: string,
    contentType: string,
    writer: StorageReader,
  ): Promise<void> {
    const parsed = parseStorageKey(key);
    const noEncontrado = new NotFoundException(ARCHIVO_NO_ENCONTRADO);
    if (parsed.rule === null || parsed.rule === 'ANEXO9') throw noEncontrado;

    this.assertContentType(parsed.rule, contentType);

    switch (parsed.rule) {
      case 'RESOLUCION': {
        if (!this.tienePermiso(writer, Permission.RESOLUCION_CREAR)) {
          throw new ForbiddenException(SIN_PERMISO_RESOLUCION);
        }
        if (
          !(await this.protocolRepository.findById(parsed.protocolId as number))
        ) {
          throw noEncontrado;
        }
        return;
      }
      case 'REQUISITO': {
        const protocol = await this.protocolRepository.findById(
          parsed.protocolId as number,
        );
        if (!protocol || protocol.principalInvestigatorId !== writer.id) {
          throw noEncontrado;
        }
        if (!this.requisitoAdmiteSubida(protocol, parsed.version)) {
          throw new ConflictException(ESTADO_NO_ADMITE_SUBIDA);
        }
        return;
      }
      case 'PROTOCOLO_EVALUACION': {
        // Solo docEvaluacion: el resto de subrutas de protocols/{id}/ no se escribe por clave.
        if (key.split('/')[2] !== 'docEvaluacion') throw noEncontrado;
        const asignado = await this.protocolRepository.hasEvaluatorAssignment(
          parsed.protocolId as number,
          writer.id,
          [AssignmentStatus.ASSIGNED],
        );
        if (!asignado) throw noEncontrado;
        return;
      }
      case 'CV':
        if (String(parsed.ownerId) !== String(writer.id)) throw noEncontrado;
        return;
      case 'PLANTILLA':
        if (!this.tienePermiso(writer, Permission.CONFIG_PLANTILLAS)) {
          throw new ForbiddenException(SIN_PERMISO_PLANTILLA);
        }
        return;
      case 'CARTA_FIRMADA':
        // Las claves de carta solo las emite CartasFirmadasService (upload-url de cartas).
        throw noEncontrado;
      case 'INFORME_SEGUIMIENTO': {
        // TSK-016-SG07 (RF-15.2 v1.7.34): solo el investigador principal, con el hito del
        // protocolo en PENDIENTE u OBSERVADO.
        const protocol = await this.protocolRepository.findById(
          parsed.protocolId as number,
        );
        if (!protocol || protocol.principalInvestigatorId !== writer.id) {
          throw noEncontrado;
        }
        const [hito] = await this.dataSource.query<Array<{ estado: string }>>(
          `SELECT estado FROM seguimiento.agenda_entregables
            WHERE id = $1 AND protocolo_id = $2`,
          [parsed.agendaEntregableId, parsed.protocolId],
        );
        if (!hito) throw noEncontrado;
        const rechazo = rechazoEntregaInforme(hito.estado);
        if (rechazo) throw new ConflictException(rechazo);
        return;
      }
      case 'ANEXO_25': {
        // TSK-016-SG14 (RF-16.1 v1.7.54): solo el investigador principal del protocolo puede
        // subir el Anexo 25. El caso de uso de renovación valida después la ventana y los
        // informes al día.
        const protocol = await this.protocolRepository.findById(
          parsed.protocolId as number,
        );
        if (!protocol || protocol.principalInvestigatorId !== writer.id) {
          throw noEncontrado;
        }
        return;
      }
      case 'REVISION_INFORME': {
        // TSK-016-SG08d (RF-15.2 v1.7.38): solo el evaluador dueño, con la asignación en ASIGNADO.
        const asignacion = await this.asignacionDeRevision(
          parsed.protocolId as number,
          parsed.agendaEntregableId as number,
          parsed.asignacionInformeId as number,
        );
        if (
          !asignacion ||
          Number(asignacion.evaluador_id) !== Number(writer.id)
        ) {
          throw noEncontrado;
        }
        const rechazo = revisionInformeRejection(Number(asignacion.estado_id));
        if (rechazo) throw new ConflictException(rechazo);
        return;
      }
      default:
        throw noEncontrado;
    }
  }

  private assertContentType(rule: StorageKeyRule, contentType: string): void {
    const esperado =
      rule === 'PLANTILLA' ? CONTENT_TYPE_DOCX : CONTENT_TYPE_PDF;
    if (contentType.trim().toLowerCase() !== esperado) {
      throw new BadRequestException(CONTENT_TYPE_INVALIDO);
    }
  }

  /**
   * Subida de requisitos del investigador principal:
   * - sin versión (`protocols/{id}/requirements/`): BORRADOR (recepción 9 en versión 1) o
   *   subsanación documental (recepción en REQUIERE_SUBSANACION_DOC, 20);
   * - con versión (`protocols/{id}/v{n}/requirements/`): protocolo en 19 o 21, n > 1 e igual a la
   *   versión activa, y recepción de esa versión en INICIADO (9) o REQUIERE_SUBSANACION_DOC (20).
   * Nota: PENDIENTE_SUBSANACION del getter `receptionStatus` es un valor por defecto, no un
   * estado concreto, así que no se usa como regla de escritura.
   */
  private requisitoAdmiteSubida(
    protocol: {
      statusId?: number;
      receptionStatus: ReceptionStatus;
      activeVersion?: {
        versionNumber?: number;
        reception?: { statusId?: number };
      };
    },
    version?: number,
  ): boolean {
    if (version === undefined) {
      return (
        protocol.receptionStatus === ReceptionStatus.BORRADOR ||
        protocol.activeVersion?.reception?.statusId ===
          ProtocolStatus.REQUIERE_SUBSANACION_DOC
      );
    }
    // TSK-015-N22b (hallazgo): el flujo real de subsanación deja el protocolo en 21
    // (EN_CONTROL_DOCUMENTAL); 19 se mantiene por compatibilidad. La versión debe ser una
    // subsanación (n > 1), la activa, y su recepción debe estar abierta (9) o en subsanación
    // documental (20). Cualquier otra recepción (15, 10, 11…) → 409.
    const activa = protocol.activeVersion;
    return (
      (protocol.statusId === ProtocolStatus.REQUIERE_SUBSANACION_VERSION ||
        protocol.statusId === ProtocolStatus.EN_CONTROL_DOCUMENTAL) &&
      version > 1 &&
      activa?.versionNumber === version &&
      (activa.reception?.statusId === ProtocolStatus.INICIADO ||
        activa.reception?.statusId === ProtocolStatus.REQUIERE_SUBSANACION_DOC)
    );
  }

  /** TSK-016-SG08d: asignación de una clave REVISION_INFORME, solo si es del protocolo y del hito. */
  private async asignacionDeRevision(
    protocolId: number,
    agendaEntregableId: number,
    asignacionInformeId: number,
  ): Promise<{ evaluador_id: number; estado_id: number } | undefined> {
    const [asignacion] = await this.dataSource.query<
      Array<{ evaluador_id: number; estado_id: number }>
    >(
      `SELECT ai.evaluador_id, ai.estado_id
         FROM evaluacion.asignaciones_informe ai
         JOIN seguimiento.informes_entregados ie ON ie.id = ai.informe_entregado_id
        WHERE ai.id = $1
          AND ie.agenda_entregable_id = $2
          AND ie.protocolo_id = $3`,
      [asignacionInformeId, agendaEntregableId, protocolId],
    );
    return asignacion;
  }

  private tienePermiso(reader: StorageReader, permiso: Permission): boolean {
    return (reader.permissions ?? []).includes(permiso);
  }

  /** Documento de recepción por id: el dueño sale de la fila; se aplica la regla del protocolo. */
  async assertCanReadDocument(
    documentId: number,
    reader: StorageReader,
  ): Promise<void> {
    if (!Number.isInteger(documentId) || documentId <= 0) {
      throw new BadRequestException('ID de documento inválido');
    }
    const document = await this.receptionService.findDocumentById(documentId);
    if (
      !document ||
      !(await this.puedeVerProtocolo(document.protocolId, reader))
    ) {
      throw new NotFoundException(DOCUMENTO_NO_ENCONTRADO);
    }
    // TSK-015-DT03: la ruta guardada no puede nombrar otro protocolo que el de la fila.
    const protocoloRuta = protocoloDeRuta(document.path);
    if (protocoloRuta !== null && protocoloRuta !== document.protocolId) {
      throw new NotFoundException(DOCUMENTO_NO_ENCONTRADO);
    }
  }

  private tieneInformes(reader: StorageReader): boolean {
    return (reader.permissions ?? []).includes(Permission.EVALUACION_INFORMES);
  }

  /** Misma regla que RF-02.10 (GET /protocols/:id). */
  private async puedeVerProtocolo(
    protocolId: number,
    reader: StorageReader,
  ): Promise<boolean> {
    try {
      await this.protocolsService.findOneForReader(protocolId, reader);
      return true;
    } catch (error) {
      if (error instanceof NotFoundException) return false;
      throw error;
    }
  }

  /**
   * Documentos de evaluación (docEvaluacion, informes): SECRETARIA y PRESIDENTE con
   * EVALUACION_INFORMES, o el evaluador asignado (estados 5/6/7 vía findOneForReader).
   * El investigador principal no los ve.
   */
  private async puedeVerDocumentoDeEvaluacion(
    protocolId: number,
    reader: StorageReader,
  ): Promise<boolean> {
    if (this.tieneInformes(reader)) {
      return (await this.protocolRepository.findById(protocolId)) !== null;
    }
    const protocol = await this.protocolRepository.findById(protocolId);
    if (!protocol || protocol.principalInvestigatorId === reader.id)
      return false;
    return this.puedeVerProtocolo(protocolId, reader);
  }
}
