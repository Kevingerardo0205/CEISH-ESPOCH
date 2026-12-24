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
import { CONTENT_TYPE_PDF } from '../../../storage-access/application/storage-key-access.policy';
import {
  CABECERA_PDF,
  TAMANO_MAXIMO_CARTA_BYTES,
} from '../../../resolutions/application/services/carta-firmada-rules';
import {
  EstadoHitoSeguimiento,
  MENSAJE_HITO_EN_REVISION,
  rechazoEntregaInforme,
  TipoDocumentoSeguimiento,
  tipoDocumentoDeHito,
  TipoHitoSeguimiento,
} from '../../domain/agenda-entregable.enums';
import { ProtocolStatus } from '../../../protocols/domain/enums/protocol-status.enum';
import { SubmitDeliverableDto } from '../dtos/submit-deliverable.dto';

export const MENSAJE_PROTOCOLO_NO_ENCONTRADO = 'Protocolo no encontrado.';
export const MENSAJE_HITO_NO_ENCONTRADO = 'Hito no encontrado.';
export const MENSAJE_CLAVE_AJENA =
  'La clave del archivo no corresponde a este hito.';
export const MENSAJE_PROTOCOLO_VENCIDO_SIN_RENOVACION =
  'La aprobación del protocolo venció sin renovación aprobada; no admite nuevas entregas. Para continuar debe registrar un protocolo nuevo.';

/**
 * TSK-016-SG14 — spec-003 RF-16.4 (v1.7.54, decisión 129). Paralelo de `canSubmitProtocol`
 * (que opera sobre Recepción): las subidas de seguimiento se rechazan con el protocolo en
 * VENCIDO_SIN_RENOVACION (22).
 */
export function canUploadInProtocolStage(
  protocolStatusId: number | null | undefined,
): boolean {
  return (
    Number(protocolStatusId) !== Number(ProtocolStatus.VENCIDO_SIN_RENOVACION)
  );
}

/** Solo lo que necesitan los casos de uso: DataSource o QueryRunner. */
interface SqlExecutor {
  query(sql: string, params?: unknown[]): Promise<unknown>;
}

export interface HitoParaEntrega {
  id: number;
  protocoloId: number;
  tipoHito: TipoHitoSeguimiento;
  estado: string;
  protocoloEstadoId: number | null;
}

/**
 * TSK-016-SG07 — spec-003 RF-15.2 (v1.7.34). Carga el hito para una entrega: el protocolo debe existir
 * y ser del investigador principal (si no, 404 de protocolo); el hito debe ser de ese protocolo (si no,
 * 404 de hito). `bloquear` toma el hito con FOR UPDATE dentro de la transacción del submit.
 */
export async function cargarHitoParaEntrega(
  executor: SqlExecutor,
  protocolId: number,
  deliverableId: number,
  usuarioId: number,
  bloquear: boolean,
): Promise<HitoParaEntrega> {
  const protocolos = (await executor.query(
    `SELECT investigador_principal_id, estado_id FROM public.protocolos WHERE id = $1`,
    [protocolId],
  )) as Array<{
    investigador_principal_id: number | null;
    estado_id?: number | null;
  }>;
  const [protocolo] = protocolos;
  if (
    !protocolo ||
    protocolo.investigador_principal_id === null ||
    Number(protocolo.investigador_principal_id) !== usuarioId
  ) {
    throw new NotFoundException(MENSAJE_PROTOCOLO_NO_ENCONTRADO);
  }
  const hitos = (await executor.query(
    `SELECT id, protocolo_id, tipo_hito, estado
       FROM seguimiento.agenda_entregables
      WHERE id = $1 AND protocolo_id = $2${bloquear ? ' FOR UPDATE' : ''}`,
    [deliverableId, protocolId],
  )) as Array<{
    id: number;
    protocolo_id: number;
    tipo_hito: TipoHitoSeguimiento;
    estado: string;
  }>;
  const [hito] = hitos;
  if (!hito) throw new NotFoundException(MENSAJE_HITO_NO_ENCONTRADO);
  return {
    id: Number(hito.id),
    protocoloId: Number(hito.protocolo_id),
    tipoHito: hito.tipo_hito,
    estado: hito.estado,
    protocoloEstadoId:
      protocolo.estado_id === null || protocolo.estado_id === undefined
        ? null
        : Number(protocolo.estado_id),
  };
}

/**
 * 409 si el protocolo venció sin renovación (RF-16.4 v1.7.54) o si el estado del hito no admite
 * un informe (RF-15.2 v1.7.34).
 */
export function assertHitoAdmiteEntrega(hito: HitoParaEntrega): void {
  if (!canUploadInProtocolStage(hito.protocoloEstadoId)) {
    throw new ConflictException(MENSAJE_PROTOCOLO_VENCIDO_SIN_RENOVACION);
  }
  const rechazo = rechazoEntregaInforme(hito.estado);
  if (rechazo) throw new ConflictException(rechazo);
}

export interface SubmitDeliverableResponse {
  id: number;
  agendaEntregableId: number;
  protocolId: number;
  tipoDocumento: TipoDocumentoSeguimiento;
  estado: EstadoHitoSeguimiento.PRESENTADO;
  fechaEntrega: Date;
}

/** true solo para el índice único parcial de un informe en revisión por hito. */
function esInformeEnRevisionDuplicado(error: unknown): boolean {
  const e = error as { code?: string; constraint?: string };
  return e.code === '23505' && e.constraint === 'uq_ie_hito_en_revision';
}

/**
 * TSK-016-SG07 — spec-003 RF-15.2 (v1.7.34). Paso 2 de la subida del informe de seguimiento:
 * verifica la clave y el objeto (PDF, cabecera %PDF-, hasta 10 MB) y, en una transacción,
 * bloquea el hito, revalida el estado, inserta en informes_entregados (NOW() de la base) y
 * pasa el hito a PRESENTADO.
 */
@Injectable()
export class SubmitDeliverableUseCase {
  private readonly logger = new Logger(SubmitDeliverableUseCase.name);

  constructor(
    private readonly dataSource: DataSource,
    @Inject(IStorageService)
    private readonly storage: IStorageService,
  ) {}

  async execute(
    protocolId: number,
    deliverableId: number,
    dto: SubmitDeliverableDto,
    usuarioId: number,
  ): Promise<SubmitDeliverableResponse> {
    const hito = await cargarHitoParaEntrega(
      this.dataSource,
      protocolId,
      deliverableId,
      usuarioId,
      false,
    );
    this.assertClaveDelHito(dto.claveArchivo, protocolId, deliverableId);
    assertHitoAdmiteEntrega(hito);
    await verificarPdfSubido(this.storage, dto.claveArchivo, this.logger);

    const qr = this.dataSource.createQueryRunner();
    await qr.connect();
    await qr.startTransaction();
    try {
      const bloqueado = await cargarHitoParaEntrega(
        qr,
        protocolId,
        deliverableId,
        usuarioId,
        true,
      );
      assertHitoAdmiteEntrega(bloqueado);
      const [insertado] = (await qr.query(
        `INSERT INTO seguimiento.informes_entregados
           (agenda_entregable_id, protocolo_id, subido_por, ruta_archivo, fecha_entrega)
         VALUES ($1, $2, $3, $4, NOW())
         RETURNING id, fecha_entrega`,
        [bloqueado.id, protocolId, usuarioId, dto.claveArchivo],
      )) as Array<{ id: number; fecha_entrega: Date }>;
      await qr.query(
        `UPDATE seguimiento.agenda_entregables
            SET estado = $1, updated_at = NOW()
          WHERE id = $2`,
        [EstadoHitoSeguimiento.PRESENTADO, bloqueado.id],
      );
      await qr.commitTransaction();
      return {
        id: Number(insertado.id),
        agendaEntregableId: bloqueado.id,
        protocolId,
        tipoDocumento: tipoDocumentoDeHito(bloqueado.tipoHito),
        estado: EstadoHitoSeguimiento.PRESENTADO,
        fechaEntrega: insertado.fecha_entrega,
      };
    } catch (error) {
      await qr.rollbackTransaction();
      if (esInformeEnRevisionDuplicado(error)) {
        throw new ConflictException(MENSAJE_HITO_EN_REVISION);
      }
      throw error;
    } finally {
      await qr.release();
    }
  }

  /** La clave debe ser INFORME_SEGUIMIENTO del mismo protocolo y del mismo hito de la ruta. */
  private assertClaveDelHito(
    clave: string,
    protocolId: number,
    deliverableId: number,
  ): void {
    const parsed = parseStorageKey(clave);
    if (
      parsed.rule !== 'INFORME_SEGUIMIENTO' ||
      parsed.protocolId !== protocolId ||
      parsed.agendaEntregableId !== deliverableId
    ) {
      throw new BadRequestException(MENSAJE_CLAVE_AJENA);
    }
  }
}

/**
 * Mismas comprobaciones y mensajes que la carta firmada (RF-17.4): existe, application/pdf,
 * entre 1 byte y 10 MB, cabecera %PDF-. Si se rechaza, se borra del bucket (best effort).
 * TSK-016-SG08d: exportada para la revisión del evaluador (mismo comportamiento).
 */
export async function verificarPdfSubido(
  storage: IStorageService,
  clave: string,
  logger: Logger,
): Promise<void> {
  let meta: Record<string, unknown>;
  try {
    meta = await storage.getMetadata(clave);
  } catch {
    throw new BadRequestException(
      'El archivo no existe en el almacenamiento. Súbalo antes de registrarlo.',
    );
  }
  const tipo =
    typeof meta.contentType === 'string' ? meta.contentType.toLowerCase() : '';
  const tamano = Number(meta.contentLength);
  if (tipo !== CONTENT_TYPE_PDF) {
    await rechazarArchivo(
      storage,
      clave,
      'El archivo debe ser un PDF.',
      logger,
    );
  }
  if (!(tamano > 0 && tamano <= TAMANO_MAXIMO_CARTA_BYTES)) {
    await rechazarArchivo(
      storage,
      clave,
      'El PDF debe pesar entre 1 byte y 10 MB.',
      logger,
    );
  }
  let cabecera = '';
  try {
    const bytes = await storage.readRange(clave, 0, CABECERA_PDF.length - 1);
    cabecera = bytes.toString('latin1');
  } catch {
    await rechazarArchivo(
      storage,
      clave,
      'No se pudo leer el archivo subido.',
      logger,
    );
  }
  if (cabecera !== CABECERA_PDF) {
    await rechazarArchivo(
      storage,
      clave,
      'El archivo no es un PDF válido.',
      logger,
    );
  }
}

async function rechazarArchivo(
  storage: IStorageService,
  clave: string,
  mensaje: string,
  logger: Logger,
): Promise<never> {
  try {
    await storage.deleteFile(clave);
  } catch (error) {
    logger.warn(
      `No se pudo borrar el archivo rechazado ${clave}: ${String(error)}`,
    );
  }
  throw new BadRequestException(mensaje);
}
