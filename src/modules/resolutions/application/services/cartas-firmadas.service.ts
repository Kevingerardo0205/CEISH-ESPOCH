import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, QueryRunner } from 'typeorm';
import { randomUUID } from 'crypto';
import { IStorageService } from '../../../../shared/storage/domain/ports/storage.service.port';
import { IEmailServicePort } from '../../../notifications/domain/ports/email.service.port';
import { Permission } from '../../../../shared/enums/permission.enum';
import {
  AsignacionParaResultado,
  calcularResultadoPleno,
  ResultadoPleno,
} from '../../../evaluations/domain/services/calcular-resultado-pleno';
import { ACTIVE_ASSIGNMENT_STATES } from '../../../evaluations/domain/enums/assignment-status.enum';
import { ProtocolOrmEntity } from '../../../protocols/infrastructure/database/protocol.entity.orm';
import {
  CONTENT_TYPE_PDF,
  parseStorageKey,
} from '../../../storage-access/application/storage-key-access.policy';
import { canReadResolution, ResolutionReader } from './resolutions.service';
import type { ResumenDictamenes } from '../../../evaluations/domain/services/calcular-resultado-pleno';
import { evaluarReunionRealizada } from '../../../evaluations/domain/services/reunion-realizada';
import {
  ResultadoResolucionService,
  TipoResolucion,
} from './resultado-resolucion.service';
import {
  SolicitudResuelta,
  VersionSiguienteResultado,
  VersionSubsanacionService,
} from './version-subsanacion.service';
import {
  ANEXOS_CARTA,
  AnexoCarta,
  CABECERA_PDF,
  TAMANO_MAXIMO_CARTA_BYTES,
  anexoParaResultado,
  codigoRequisitoCatalogo,
  errorCantidadSolicitudesM2,
  esEstudioExento,
  etiquetaDecision,
  numeroVersionSiguiente,
  prefijoClaveCarta,
  requiereMotivo,
  tipoResolucionParaResultado,
} from './carta-firmada-rules';
import {
  RegistrarCartaFirmadaDto,
  SolicitarSubidaCartaDto,
  SolicitudRequisitoDto,
} from '../dtos/cartas-firmadas.dto';
import { CartaFirmada } from '../../domain/entities/carta-firmada.entity';
import { GenerateScheduleUseCase } from '../../../follow-up/application/use-cases/generate-schedule.use-case';

/** Validez de la URL de subida (segundos). */
const EXPIRA_SUBIDA_SEGUNDOS = 900;
const NO_ENCONTRADO = 'Protocolo no encontrado.';
const MENSAJE_CARRERA_VERSION =
  'La versión de la carta cambió mientras se subía el archivo. Vuelva a subirlo.';
const MENSAJE_RESUELTO_LEGACY =
  'Este protocolo ya tiene una resolución emitida con el flujo anterior y no admite una carta firmada nueva.';
const MENSAJE_PENDIENTE =
  'El resultado del pleno aún no está disponible: hay evaluaciones pendientes de dictamen.';
const MENSAJE_SIN_RIESGO =
  'No se puede registrar la carta: el nivel de riesgo aún no ha sido designado.';

/** Fila cruda de una consulta SQL nativa. */
type Fila = Record<string, unknown>;

const MENSAJE_SOLICITUD_DUPLICADA =
  'La lista de solicitudes contiene el mismo documento más de una vez.';

/** TSK-015-N28-4: true solo para la restricción única de la carta (uq_cartas_firmadas_*). */
function esViolacionUnicaDeCarta(error: unknown): boolean {
  const e = error as { code?: string; constraint?: string };
  return (
    e.code === '23505' &&
    typeof e.constraint === 'string' &&
    e.constraint.startsWith('uq_cartas_firmadas_')
  );
}

/** Opción del listbox de solicitudes (TSK-015-N28-4, RF-14.3). */
export interface OpcionSolicitudM2 {
  /** CORREGIR: id de la fila de la versión evaluada. AGREGAR: id de catalogos.tipos_documento. */
  id: number;
  codigo: string;
  nombre: string;
}

/** Listbox de M2: CORREGIR desde la versión evaluada; AGREGAR desde el catálogo menos lo presente. */
export interface OpcionesSolicitudM2 {
  corregir: OpcionSolicitudM2[];
  agregar: OpcionSolicitudM2[];
  /** Lo que no se ofrece en AGREGAR y por qué (anexos de carta o clave ya presente en la versión). */
  excluidos: Array<{ codigo: string; motivo: 'ANEXO_CARTA' | 'YA_PRESENTE' }>;
}

/** TSK-015-N25: carta vigente de una convocatoria, tal como la ve el contexto de resolución. */
export interface CartaVigenteContexto {
  numeroVersion: number;
  anexoCodigo: AnexoCarta;
  subidoEn: Date;
  claveArchivo: string;
}

/** TSK-015-N25: una convocatoria del protocolo en la etapa Resolución. */
export interface ContextoResolucionConvocatoria {
  convocatoriaId: string;
  convocatoriaProtocoloId: string;
  numeroConvocatoria: string;
  fechaReunion: Date | null;
  versionEvaluada: number;
  /** Visible con carta vigente o para RESOLUCION_HISTORIAL. Congelado si hay carta, calculado si no. */
  resultado: ResultadoPleno | null;
  /** Calculado en este momento (null si está pendiente o el protocolo es legacy). Misma visibilidad que `resultado`. */
  resultadoCalculado: ResultadoPleno | null;
  estadoResultado: EstadoResultadoContexto;
  anexoEsperado: AnexoCarta | null;
  cartaVigente: CartaVigenteContexto | null;
  /** Bloqueo legacy (RF-17.1 v1.6.8): resolución del flujo anterior y sin carta para esta convocatoria. */
  resolucionAnterior: { tipoResolucionId: number | null } | null;
  /** RF-17.2 v1.6.9: número de la convocatoria donde se resolvió la versión (con carta); null si no hay carta. */
  resueltoEnConvocatoria: string | null;
  puedeSubirCarta: boolean;
  /** Solo para lectores con RESOLUCION_HISTORIAL. */
  motivo?: string | null;
  /** Solo para lectores con RESOLUCION_HISTORIAL. */
  observaciones?: string | null;
  /** Solo para lectores con RESOLUCION_HISTORIAL: conteos por dictamen, sin identidad de evaluadores (B8). */
  resumenDictamenes?: ResumenDictamenes;
}

export type EstadoResultadoContexto =
  'PENDIENTE' | 'CALCULADO' | 'CONGELADO' | 'RESUELTO_LEGACY';

interface ContextoCarta {
  convocatoriaProtocoloId: string;
  protocoloId: number;
  versionId: number;
  investigadorId: number;
  tipoCodigo: string | null;
  /** TSK-015-DT15 (RF-14.17): `protocolos.nivel_riesgo_confirmado`. */
  riesgoDesignado: boolean;
  /** TSK-015-N27-6 (RF-17.2 v1.6.9): convocatoria, reunión y NOW() de la base. */
  convocatoriaEstado: string;
  numeroConvocatoria: string;
  fechaReunion: Date | null;
  ahora: Date;
}

export interface SubidaCartaRespuesta {
  uploadUrl: string;
  claveArchivo: string;
  anexoCodigo: AnexoCarta;
  numeroVersion: number;
}

/** Vista de una versión. `subidoPor` y `motivoReemplazo` solo para quien tiene RESOLUCION_HISTORIAL. */
export type CartaFirmadaVista = Omit<
  CartaFirmada,
  'protocolId' | 'versionId' | 'subidoPor' | 'motivoReemplazo'
> &
  Partial<Pick<CartaFirmada, 'subidoPor' | 'motivoReemplazo'>>;

/**
 * TSK-015-N09 — spec-003 RF-17.2, RF-17.4, RF-17.7 (v1.6.6). Carta firmada por versiones.
 * Upload en dos pasos: upload-url emite la clave (la genera el backend); el registro verifica el
 * archivo (HeadObject + cabecera %PDF-), guarda la versión y aplica el resultado en una transacción.
 * TSK-015-N13 (RF-17.5): el estado lo aplican los servicios compartidos con el legacy
 * (ResultadoResolucionService; VersionSubsanacionService para la v2.0 del Anexo 15).
 */
@Injectable()
export class CartasFirmadasService {
  private readonly logger = new Logger(CartasFirmadasService.name);

  constructor(
    private readonly dataSource: DataSource,
    @Inject(IStorageService)
    private readonly storage: IStorageService,
    @Inject(IEmailServicePort)
    private readonly email: IEmailServicePort,
    private readonly resultadoResolucion: ResultadoResolucionService,
    private readonly versionSubsanacion: VersionSubsanacionService,
    private readonly generateSchedule: GenerateScheduleUseCase,
  ) {}

  /**
   * upload-url (TSK-015-N27-6): valida EX, bloqueo legacy y resultado (vigente o calculado en este
   * momento); devuelve la URL firmada, la clave y el anexo derivado. No registra nada.
   * `_dto` no tiene campos: el ValidationPipe rechaza cualquier propiedad (p. ej. `anexoCodigo`).
   */
  async solicitarSubida(
    convocatoriaId: string,
    convocatoriaProtocoloId: string,
    // El DTO no aporta datos: el @Body existe para que ValidationPipe rechace propiedades extra (400).
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    _dto: SolicitarSubidaCartaDto,
  ): Promise<SubidaCartaRespuesta> {
    const ctx = await this.cargarContexto(
      convocatoriaId,
      convocatoriaProtocoloId,
    );
    this.assertCartaAplicable(ctx);
    await this.assertVersionSinCartaOtra(this.dataSource, ctx);
    const { anexo } = await this.resultadoParaCarta(
      this.dataSource,
      ctx,
      false,
    );

    const siguiente = numeroVersionSiguiente(
      await this.maximoVersion(this.dataSource, ctx.convocatoriaProtocoloId),
    );
    const claveArchivo = `${prefijoClaveCarta(ctx.protocoloId, ctx.convocatoriaProtocoloId, siguiente)}${randomUUID()}.pdf`;
    const uploadUrl = await this.storage.generateUploadUrl(
      claveArchivo,
      CONTENT_TYPE_PDF,
      EXPIRA_SUBIDA_SEGUNDOS,
    );
    return {
      uploadUrl,
      claveArchivo,
      anexoCodigo: anexo,
      numeroVersion: siguiente,
    };
  }

  /** POST cartas: verifica el archivo, guarda la versión y fija el estado del protocolo. */
  async registrar(
    convocatoriaId: string,
    convocatoriaProtocoloId: string,
    dto: RegistrarCartaFirmadaDto,
    usuarioId: number,
  ): Promise<CartaFirmadaVista> {
    const ctxInicial = await this.cargarContexto(
      convocatoriaId,
      convocatoriaProtocoloId,
    );
    this.assertCartaAplicable(ctxInicial);
    await this.assertVersionSinCartaOtra(this.dataSource, ctxInicial);
    const versionClave = this.versionDeClave(dto.claveArchivo, ctxInicial);

    const versionEsperada = numeroVersionSiguiente(
      await this.maximoVersion(
        this.dataSource,
        ctxInicial.convocatoriaProtocoloId,
      ),
    );
    if (versionClave !== versionEsperada) {
      throw new ConflictException(MENSAJE_CARRERA_VERSION);
    }

    await this.verificarArchivo(dto.claveArchivo);

    const motivo = dto.motivoReemplazo?.trim() || null;
    const qr = this.dataSource.createQueryRunner();
    await qr.connect();
    await qr.startTransaction();
    let fila: Fila;
    let resultado: ResultadoPleno;
    let anexo: AnexoCarta;
    // TSK-015-N28-6a / 6c-3b: herencia de la v2.0; se avisa (omitidos y piso) tras el commit.
    let creada: VersionSiguienteResultado | null = null;
    let codigoCeish: string | undefined;
    try {
      // Bloqueo de la convocatoria-protocolo y del protocolo, en el mismo orden siempre.
      await qr.query(
        `SELECT id FROM evaluacion.convocatoria_protocolos
          WHERE id = $1 FOR UPDATE`,
        [ctxInicial.convocatoriaProtocoloId],
      );
      await qr.query(
        `SELECT id FROM public.protocolos WHERE id = $1 FOR UPDATE`,
        [ctxInicial.protocoloId],
      );
      // Versión única (RF-17.2 v1.6.9): dos registros a convocatorias distintas de la misma versión
      // se serializan aquí; el segundo ve la carta del primero y responde 409.
      await qr.query(
        `SELECT id FROM public.versiones_protocolo WHERE id = $1 FOR UPDATE`,
        [ctxInicial.versionId],
      );
      await this.assertVersionSinCartaOtra(qr, ctxInicial);
      // Primera carta: se calcula ahora, bajo bloqueo, y se congela. Reemplazo: usa el congelado.
      ({ resultado, anexo } = await this.resultadoParaCarta(
        qr,
        ctxInicial,
        true,
      ));
      // TSK-016-SG01 / SG03c (RF-15.1 v1.7.50): periodicidad y duración solo aplican a la aprobación definitiva.
      const periodoSeguimientoDias = dto.followUpPeriodDays ?? null;
      const duracionProyectoMeses = dto.projectDurationMonths ?? null;
      if (
        (periodoSeguimientoDias !== null || duracionProyectoMeses !== null) &&
        resultado !== 'APROBADO_DEFINITIVO'
      ) {
        throw new BadRequestException(
          'La periodicidad solo aplica a la carta de aprobación definitiva.',
        );
      }
      // TSK-015-N28-4 (RF-14.3 v1.7.4): solicitudes de M2, validadas con el resultado ya congelado.
      const solicitudesResueltas = await this.resolverSolicitudesM2(
        qr,
        ctxInicial,
        resultado,
        dto.solicitudes ?? [],
      );

      const siguiente = numeroVersionSiguiente(
        await this.maximoVersion(qr, ctxInicial.convocatoriaProtocoloId),
      );
      if (siguiente !== versionClave) {
        throw new ConflictException(MENSAJE_CARRERA_VERSION);
      }

      const [vigenteActual] = (await qr.query(
        `SELECT id FROM resolucion.cartas_firmadas
          WHERE convocatoria_protocolo_id = $1 AND vigente FOR UPDATE`,
        [ctxInicial.convocatoriaProtocoloId],
      )) as Fila[];
      if ((vigenteActual || requiereMotivo(siguiente)) && !motivo) {
        throw new BadRequestException(
          'Reemplazar una carta vigente exige el motivo del reemplazo.',
        );
      }
      if (vigenteActual) {
        await qr.query(
          `UPDATE resolucion.cartas_firmadas SET vigente = false WHERE id = $1`,
          [vigenteActual.id],
        );
      }

      const [insertada] = (await qr.query(
        `INSERT INTO resolucion.cartas_firmadas
           (convocatoria_protocolo_id, protocolo_id, version_id, numero_version, resultado,
            anexo_codigo, clave_archivo, vigente, motivo_reemplazo, subido_por)
         VALUES ($1, $2, $3, $4, $5, $6, $7, true, $8, $9)
         RETURNING *`,
        [
          ctxInicial.convocatoriaProtocoloId,
          ctxInicial.protocoloId,
          ctxInicial.versionId,
          siguiente,
          resultado,
          anexo,
          dto.claveArchivo,
          requiereMotivo(siguiente) ? motivo : null,
          usuarioId,
        ],
      )) as Fila[];
      fila = insertada;

      // Estados con los servicios compartidos del legacy (sin SQL de estados aquí):
      // - ResultadoResolucionService: versión → 17/18/19 y protocolo → 17/18 (fecha_aprobacion en
      //   Guayaquil); con «aprobado con condición» el protocolo no se toca aquí.
      // - VersionSubsanacionService (solo Anexo 15): v2.0 en 21, protocolo apuntando a ella en 21,
      //   recepción en 9 y checklist. Cada rama guarda el protocolo una sola vez, así que TypeORM
      //   incrementa `version` una vez.
      const protocolOrm = await qr.manager.findOneByOrFail(ProtocolOrmEntity, {
        id: ctxInicial.protocoloId,
      });
      codigoCeish = protocolOrm.ceishCode;
      const tipo = tipoResolucionParaResultado(resultado);
      await this.resultadoResolucion.aplicar(qr.manager, {
        protocolOrm,
        versionId: ctxInicial.versionId,
        tipo,
      });
      if (resultado === 'APROBADO_CON_CONDICION') {
        const [evaluada] = (await qr.query(
          `SELECT numero_version FROM public.versiones_protocolo WHERE id = $1`,
          [ctxInicial.versionId],
        )) as Fila[];
        creada = await this.versionSubsanacion.crearSiguiente(qr.manager, {
          protocolId: ctxInicial.protocoloId,
          protocolOrm,
          versionNumber: evaluada.numero_version as number,
          userId: usuarioId,
          solicitudes: solicitudesResueltas,
        });
      }
      await this.puenteResoluciones(qr, {
        protocoloId: ctxInicial.protocoloId,
        versionId: ctxInicial.versionId,
        tipo,
        observaciones: null,
        usuarioId,
        periodoSeguimientoDias,
        duracionProyectoMeses,
      });
      // TSK-016-SG03 (RF-15.1 v1.7.30): agenda de seguimiento en la misma transacción; si falla,
      // se revierte el registro. En un reemplazo con agenda existente no hace nada.
      if (resultado === 'APROBADO_DEFINITIVO') {
        await this.generateSchedule.execute(qr, {
          protocolId: ctxInicial.protocoloId,
          versionId: ctxInicial.versionId,
        });
      }
      await qr.commitTransaction();
    } catch (error) {
      await qr.rollbackTransaction();
      // TSK-015-N28-4: solo la restricción única de la carta se traduce a «ya registrada»;
      // cualquier otro 23505 (p. ej. un AGREGAR duplicado) se relanza sin cambiar el mensaje.
      if (esViolacionUnicaDeCarta(error)) {
        throw new ConflictException(
          'La carta firmada ya fue registrada por otra operación concurrente.',
        );
      }
      throw error;
    } finally {
      await qr.release();
    }

    const protocoloAviso = {
      protocolId: ctxInicial.protocoloId,
      protocolCode: codigoCeish,
    };
    await this.versionSubsanacion.notifyOmitted(
      protocoloAviso,
      creada?.omitted ?? [],
    );
    if (creada) {
      await this.versionSubsanacion.notifyFloor(
        protocoloAviso,
        creada.versionNumber,
        creada.inheritedCount,
      );
    }
    await this.notificarCarta(
      ctxInicial.protocoloId,
      dto.claveArchivo,
      resultado,
    );
    return this.vista(this.mapear(fila), true);
  }

  /**
   * TSK-015-N28-4 (RF-14.3, v1.7.4): opciones del listbox de M2 para la versión evaluada.
   * CORREGIR: filas de la versión evaluada. AGREGAR: catálogo activo menos los anexos de carta y las
   * claves ya presentes en la versión. Solo lectura.
   */
  async opcionesSolicitud(
    convocatoriaId: string,
    convocatoriaProtocoloId: string,
  ): Promise<OpcionesSolicitudM2> {
    const ctx = await this.cargarContexto(
      convocatoriaId,
      convocatoriaProtocoloId,
    );
    const filas = await this.dataSource.query<Fila[]>(
      `SELECT id, codigo_requisito AS codigo, nombre_requisito AS nombre,
              COALESCE(NULLIF(btrim(codigo_requisito), ''), nombre_requisito) AS clave
         FROM public.protocolo_requisitos
        WHERE protocolo_id = $1 AND version_id = $2 AND eliminado_en IS NULL
        ORDER BY id`,
      [ctx.protocoloId, ctx.versionId],
    );
    const presentes = new Set(filas.map((f) => f.clave as string));

    const catalogo = await this.dataSource.query<Fila[]>(
      `SELECT id, nombre, codigo_anexo
         FROM catalogos.tipos_documento
        WHERE eliminado_en IS NULL
        ORDER BY nombre, id`,
    );

    const agregar: OpcionSolicitudM2[] = [];
    const excluidos: OpcionesSolicitudM2['excluidos'] = [];
    for (const fila of catalogo) {
      const id = fila.id as number;
      const codigo = codigoRequisitoCatalogo(
        id,
        fila.codigo_anexo as string | null,
      );
      if (
        (ANEXOS_CARTA as readonly string[]).includes(
          fila.codigo_anexo as string,
        )
      ) {
        excluidos.push({ codigo, motivo: 'ANEXO_CARTA' });
      } else if (presentes.has(codigo)) {
        excluidos.push({ codigo, motivo: 'YA_PRESENTE' });
      } else {
        agregar.push({ id, codigo, nombre: fila.nombre as string });
      }
    }

    return {
      corregir: filas.map((f) => ({
        id: f.id as number,
        codigo: (f.codigo as string | null) ?? '',
        nombre: f.nombre as string,
      })),
      agregar,
      excluidos,
    };
  }

  /**
   * TSK-015-N28-4 (RF-14.3, v1.7.4): valida las solicitudes de M2 dentro de la transacción de registrar.
   * Reglas: cantidad según el resultado (409); CORREGIR con requisitoId de la versión evaluada (409 si
   * no es suya) y AGREGAR con tipoDocumentoId del catálogo activo, sin anexos de carta (400), y sin clave
   * ya presente en la versión (409). Sin duplicados (409). Devuelve las solicitudes ya resueltas.
   */
  private async resolverSolicitudesM2(
    qr: QueryRunner,
    ctx: ContextoCarta,
    resultado: ResultadoPleno,
    entrada: SolicitudRequisitoDto[],
  ): Promise<SolicitudResuelta[]> {
    const errorCantidad = errorCantidadSolicitudesM2(resultado, entrada.length);
    if (errorCantidad) throw new ConflictException(errorCantidad);

    const vistas = new Set<string>();
    const resueltas: SolicitudResuelta[] = [];
    for (const solicitud of entrada) {
      if (solicitud.tipo === 'CORREGIR') {
        if (
          solicitud.requisitoId === undefined ||
          solicitud.tipoDocumentoId !== undefined
        ) {
          throw new BadRequestException(
            'Una solicitud CORREGIR lleva requisitoId y no tipoDocumentoId.',
          );
        }
        const clave = `CORREGIR:${solicitud.requisitoId}`;
        if (vistas.has(clave))
          throw new ConflictException(MENSAJE_SOLICITUD_DUPLICADA);
        vistas.add(clave);
        const [fila] = (await qr.query(
          `SELECT COALESCE(NULLIF(btrim(codigo_requisito), ''), nombre_requisito) AS clave
             FROM public.protocolo_requisitos
            WHERE id = $1 AND protocolo_id = $2 AND version_id = $3 AND eliminado_en IS NULL`,
          [solicitud.requisitoId, ctx.protocoloId, ctx.versionId],
        )) as Fila[];
        if (!fila) {
          throw new ConflictException(
            'El requisito a corregir no pertenece a la versión evaluada de este protocolo.',
          );
        }
        resueltas.push({ tipo: 'CORREGIR', clave: fila.clave as string });
      } else {
        if (
          solicitud.tipoDocumentoId === undefined ||
          solicitud.requisitoId !== undefined
        ) {
          throw new BadRequestException(
            'Una solicitud AGREGAR lleva tipoDocumentoId y no requisitoId.',
          );
        }
        const clave = `AGREGAR:${solicitud.tipoDocumentoId}`;
        if (vistas.has(clave))
          throw new ConflictException(MENSAJE_SOLICITUD_DUPLICADA);
        vistas.add(clave);
        const [doc] = (await qr.query(
          `SELECT id, nombre, codigo_anexo FROM catalogos.tipos_documento
            WHERE id = $1 AND eliminado_en IS NULL`,
          [solicitud.tipoDocumentoId],
        )) as Fila[];
        if (!doc) {
          throw new BadRequestException(
            'El tipo de documento solicitado no existe en el catálogo.',
          );
        }
        if (
          (ANEXOS_CARTA as readonly string[]).includes(
            doc.codigo_anexo as string,
          )
        ) {
          throw new BadRequestException(
            'Los anexos de la carta no son documentos del protocolo.',
          );
        }
        const codigo = codigoRequisitoCatalogo(
          doc.id as number,
          doc.codigo_anexo as string | null,
        );
        const [presente] = (await qr.query(
          `SELECT 1 FROM public.protocolo_requisitos
            WHERE protocolo_id = $1 AND version_id = $2 AND eliminado_en IS NULL
              AND COALESCE(NULLIF(btrim(codigo_requisito), ''), nombre_requisito) = $3`,
          [ctx.protocoloId, ctx.versionId, codigo],
        )) as Fila[];
        if (presente) {
          throw new ConflictException(
            `El documento «${doc.nombre as string}» ya forma parte de la versión del protocolo; para cambiarlo, solicite corregirlo.`,
          );
        }
        resueltas.push({
          tipo: 'AGREGAR',
          codigo,
          nombre: doc.nombre as string,
        });
      }
    }
    return resueltas;
  }

  /** GET cartas/vigente: investigador principal o RESOLUCION_HISTORIAL; si no, 404. */
  async vigente(
    convocatoriaId: string,
    convocatoriaProtocoloId: string,
    lector: ResolutionReader,
  ): Promise<CartaFirmadaVista> {
    const ctx = await this.cargarContexto(
      convocatoriaId,
      convocatoriaProtocoloId,
    );
    if (!canReadResolution(ctx.investigadorId, lector)) {
      throw new NotFoundException(NO_ENCONTRADO);
    }
    const [fila] = await this.dataSource.query<Fila[]>(
      `SELECT * FROM resolucion.cartas_firmadas
        WHERE convocatoria_protocolo_id = $1 AND vigente`,
      [ctx.convocatoriaProtocoloId],
    );
    if (!fila) {
      throw new NotFoundException(
        'No hay una carta firmada vigente para este protocolo.',
      );
    }
    return this.vista(this.mapear(fila), this.puedeVerHistorial(lector));
  }

  /** GET cartas: solo RESOLUCION_HISTORIAL; los demás reciben 404 (RF-17.7). */
  async historial(
    convocatoriaId: string,
    convocatoriaProtocoloId: string,
    lector: ResolutionReader,
  ): Promise<CartaFirmadaVista[]> {
    if (!this.puedeVerHistorial(lector)) {
      throw new NotFoundException(NO_ENCONTRADO);
    }
    await this.cargarContexto(convocatoriaId, convocatoriaProtocoloId);
    const filas = await this.dataSource.query<Fila[]>(
      `SELECT * FROM resolucion.cartas_firmadas
        WHERE convocatoria_protocolo_id = $1
        ORDER BY numero_version DESC`,
      [convocatoriaProtocoloId],
    );
    return filas.map((f) => this.vista(this.mapear(f), true));
  }

  // ---------------------------------------------------------------------------------------------

  /**
   * TSK-015-N25 (RF-17.1, RF-17.4, RF-17.6): etapa Resolución de un protocolo. Lista todas sus
   * convocatorias (fecha de reunión descendente). Acceso: investigador principal o RESOLUCION_HISTORIAL;
   * el resto recibe 404. Visibilidad: sin RESOLUCION_HISTORIAL, `resultado` y `anexoEsperado` solo
   * con carta vigente, y sin `motivo` ni `observaciones`. `claveArchivo` solo dentro de `cartaVigente`.
   */
  async contextoProtocolo(
    protocoloId: number,
    lector: ResolutionReader,
  ): Promise<ContextoResolucionConvocatoria[]> {
    const [protocolo] = await this.dataSource.query<Fila[]>(
      `SELECT investigador_principal_id FROM public.protocolos WHERE id = $1`,
      [protocoloId],
    );
    if (
      !protocolo ||
      !canReadResolution(
        protocolo.investigador_principal_id as number | null,
        lector,
      )
    ) {
      throw new NotFoundException('Protocolo no encontrado.');
    }

    const filas = await this.dataSource.query<Fila[]>(
      `SELECT cp.id AS convocatoria_protocolo_id, c.id AS convocatoria_id,
              c.numero_convocatoria, c.fecha_reunion, c.estado AS convocatoria_estado,
              cp.version_id, cp.dictamen_motivo, cp.dictamen_observaciones,
              v.numero_version, te.codigo AS tipo_codigo, NOW() AS ahora
         FROM evaluacion.convocatoria_protocolos cp
         JOIN evaluacion.convocatorias c ON c.id = cp.convocatoria_id
         JOIN public.versiones_protocolo v ON v.id = cp.version_id
         JOIN public.protocolos p ON p.id = cp.protocolo_id
         LEFT JOIN catalogos.tipos_estudio te ON te.id = p.tipo_estudio_id
        WHERE cp.protocolo_id = $1 AND cp.eliminado_en IS NULL
        ORDER BY c.fecha_reunion DESC NULLS LAST`,
      [protocoloId],
    );
    const cartas = await this.dataSource.query<Fila[]>(
      `SELECT cs.convocatoria_protocolo_id, cs.version_id, cs.numero_version, cs.anexo_codigo,
              cs.resultado, cs.subido_en, cs.clave_archivo, c.numero_convocatoria
         FROM resolucion.cartas_firmadas cs
         JOIN evaluacion.convocatoria_protocolos cp ON cp.id = cs.convocatoria_protocolo_id
         JOIN evaluacion.convocatorias c ON c.id = cp.convocatoria_id
        WHERE cs.protocolo_id = $1 AND cs.vigente`,
      [protocoloId],
    );
    const cartaPorCp = new Map(
      cartas.map((c) => [c.convocatoria_protocolo_id as string, c]),
    );
    // Una carta por versión (RF-17.2 v1.6.9): la carta de la versión puede estar en otra convocatoria.
    const cartaPorVersion = new Map(
      cartas.map((c) => [c.version_id as number, c]),
    );

    const permisos = lector.permissions ?? [];
    const completa = permisos.includes(Permission.RESOLUCION_HISTORIAL);
    // El resultado no se guarda: se calcula al leer (RF-17.1 v1.6.8). Con carta vigente, se usa el congelado.
    const calculos = await Promise.all(
      filas.map(async (f) => {
        const cpId = f.convocatoria_protocolo_id as string;
        const carta = cartaPorCp.get(cpId);
        const versionCarta = cartaPorVersion.get(f.version_id as number);
        const calculo = calcularResultadoPleno(
          await this.asignacionesDeVersion(
            this.dataSource,
            f.version_id as number,
            false,
          ),
        );
        const anterior =
          carta || versionCarta
            ? null
            : await this.resolucionAnteriorDe(
                this.dataSource,
                f.version_id as number,
              );
        return { carta, versionCarta, calculo, anterior };
      }),
    );

    return filas.map((f, i) => {
      const { carta, versionCarta, calculo, anterior } = calculos[i];
      const tipo = (f.tipo_codigo as string | null) ?? null;
      const cartaVigente: CartaVigenteContexto | null = carta
        ? {
            numeroVersion: carta.numero_version as number,
            anexoCodigo: carta.anexo_codigo as AnexoCarta,
            subidoEn: carta.subido_en as Date,
            claveArchivo: carta.clave_archivo as string,
          }
        : null;
      // Congelado en la carta propia o, si la versión se resolvió en otra convocatoria, en esa carta.
      const congelada = carta ?? versionCarta;
      const estadoResultado: EstadoResultadoContexto = congelada
        ? 'CONGELADO'
        : anterior !== null
          ? 'RESUELTO_LEGACY'
          : calculo.estado === 'PENDIENTE'
            ? 'PENDIENTE'
            : 'CALCULADO';
      const resultadoCalculado: ResultadoPleno | null =
        anterior !== null ? null : calculo.resultado;
      const resultadoEfectivo: ResultadoPleno | null = congelada
        ? (congelada.resultado as ResultadoPleno)
        : resultadoCalculado;
      const anexoCalculado =
        resultadoEfectivo !== null && tipo !== null
          ? anexoParaResultado(resultadoEfectivo, tipo)
          : null;
      const verResultado = completa || cartaVigente !== null;
      // RF-17.2 v1.6.9: la carta solo tras la reunión realizada y no cancelada (instantes, NOW() de la base).
      const reunion = evaluarReunionRealizada({
        convocatoriaEstado: f.convocatoria_estado as string,
        fechaReunion: (f.fecha_reunion as Date | null) ?? null,
        ahora: f.ahora as Date,
      });
      // Una carta por versión: sin carta propia y con carta de otra convocatoria, no se sube.
      const versionBloqueada = !carta && versionCarta !== undefined;

      return {
        convocatoriaId: f.convocatoria_id as string,
        convocatoriaProtocoloId: f.convocatoria_protocolo_id as string,
        numeroConvocatoria: f.numero_convocatoria as string,
        fechaReunion: (f.fecha_reunion as Date | null) ?? null,
        versionEvaluada: f.numero_version as number,
        estadoResultado,
        resultado: verResultado ? resultadoEfectivo : null,
        resultadoCalculado: verResultado ? resultadoCalculado : null,
        anexoEsperado: verResultado ? anexoCalculado : null,
        cartaVigente,
        resolucionAnterior: anterior,
        resueltoEnConvocatoria: congelada
          ? (congelada.numero_convocatoria as string)
          : null,
        // Permiso de subida: no depende de la visibilidad del resultado; sí del estado, el anexo,
        // la reunión realizada y la versión única.
        puedeSubirCarta:
          permisos.includes(Permission.RESOLUCION_CREAR) &&
          anexoCalculado !== null &&
          reunion === null &&
          !versionBloqueada &&
          (estadoResultado === 'CALCULADO' || estadoResultado === 'CONGELADO'),
        ...(completa
          ? {
              motivo: (f.dictamen_motivo as string | null) ?? null,
              observaciones:
                (f.dictamen_observaciones as string | null) ?? null,
              resumenDictamenes: calculo.resumen,
            }
          : {}),
      };
    });
  }

  private async cargarContexto(
    convocatoriaId: string,
    convocatoriaProtocoloId: string,
  ): Promise<ContextoCarta> {
    const [fila] = await this.dataSource.query<Fila[]>(
      `SELECT cp.id, cp.protocolo_id, cp.version_id,
              p.investigador_principal_id, te.codigo AS tipo_codigo,
              p.nivel_riesgo_confirmado,
              c.estado AS convocatoria_estado, c.numero_convocatoria,
              c.fecha_reunion, NOW() AS ahora
         FROM evaluacion.convocatoria_protocolos cp
         JOIN evaluacion.convocatorias c ON c.id = cp.convocatoria_id
         JOIN public.protocolos p ON p.id = cp.protocolo_id
         LEFT JOIN catalogos.tipos_estudio te ON te.id = p.tipo_estudio_id
        WHERE cp.id = $1 AND cp.convocatoria_id = $2 AND cp.eliminado_en IS NULL`,
      [convocatoriaProtocoloId, convocatoriaId],
    );
    if (!fila) {
      throw new NotFoundException(
        'No se encontró el protocolo en esta convocatoria.',
      );
    }
    return {
      convocatoriaProtocoloId: fila.id as string,
      protocoloId: fila.protocolo_id as number,
      versionId: fila.version_id as number,
      investigadorId: fila.investigador_principal_id as number,
      tipoCodigo: (fila.tipo_codigo as string | null) ?? null,
      riesgoDesignado: fila.nivel_riesgo_confirmado === true,
      convocatoriaEstado: fila.convocatoria_estado as string,
      numeroConvocatoria: fila.numero_convocatoria as string,
      fechaReunion: (fila.fecha_reunion as Date | null) ?? null,
      ahora: fila.ahora as Date,
    };
  }

  /** Reglas de RF-17.2 (TSK-015-N27-6): sin tipo de estudio → 409; EX → 409; RF-17.2 v1.6.9: cancelada y reunión no realizada → 409. */
  private assertCartaAplicable(ctx: ContextoCarta): void {
    if (ctx.tipoCodigo === null) {
      throw new ConflictException(
        'El protocolo no tiene tipo de estudio registrado.',
      );
    }
    if (esEstudioExento(ctx.tipoCodigo)) {
      throw new ConflictException(
        'El estudio exento (EX) no pasa por el pleno y no tiene carta de resolución.',
      );
    }
    const motivo = evaluarReunionRealizada({
      convocatoriaEstado: ctx.convocatoriaEstado,
      fechaReunion: ctx.fechaReunion,
      ahora: ctx.ahora,
    });
    if (motivo === 'CANCELADA') {
      throw new ConflictException('La convocatoria fue cancelada.');
    }
    if (motivo !== null) {
      throw new ConflictException(
        'La reunión de esta convocatoria aún no se ha realizado.',
      );
    }
    // TSK-015-DT15 (RF-12.4 a, RF-14.17).
    if (!ctx.riesgoDesignado) {
      throw new ConflictException(MENSAJE_SIN_RIESGO);
    }
  }

  /**
   * Otra convocatoria-protocolo de la misma versión con carta (cualquier estado): RF-17.2 v1.6.9,
   * una carta por versión evaluada. Devuelve el número de esa convocatoria o null.
   */
  private async cartaEnOtraConvocatoria(
    runner: Pick<DataSource, 'query'>,
    versionId: number,
    convocatoriaProtocoloId: string,
  ): Promise<string | null> {
    const [fila] = await runner.query<Fila[]>(
      `SELECT c.numero_convocatoria
         FROM resolucion.cartas_firmadas cs
         JOIN evaluacion.convocatoria_protocolos cp ON cp.id = cs.convocatoria_protocolo_id
         JOIN evaluacion.convocatorias c ON c.id = cp.convocatoria_id
        WHERE cs.version_id = $1 AND cs.convocatoria_protocolo_id <> $2
        LIMIT 1`,
      [versionId, convocatoriaProtocoloId],
    );
    return fila ? (fila.numero_convocatoria as string) : null;
  }

  /** 409 si la versión ya tiene carta en otra convocatoria (RF-17.2 v1.6.9). */
  private async assertVersionSinCartaOtra(
    runner: Pick<DataSource, 'query'>,
    ctx: ContextoCarta,
  ): Promise<void> {
    const numero = await this.cartaEnOtraConvocatoria(
      runner,
      ctx.versionId,
      ctx.convocatoriaProtocoloId,
    );
    if (numero !== null) {
      throw new ConflictException(
        `Esta versión ya tiene carta en la convocatoria ${numero}.`,
      );
    }
  }

  /**
   * Resultado y anexo de la carta (TSK-015-N27-6, RF-17.1 v1.6.8). Con carta vigente (reemplazo)
   * usa el resultado congelado y no recalcula. Sin carta, calcula ahora; con `bloqueo` toma
   * `FOR UPDATE` sobre las asignaciones de la versión. 409 si el protocolo se resolvió con el flujo
   * legacy o si el cálculo está pendiente.
   */
  private async resultadoParaCarta(
    runner: Pick<DataSource, 'query'>,
    ctx: ContextoCarta,
    bloqueo: boolean,
  ): Promise<{ resultado: ResultadoPleno; anexo: AnexoCarta }> {
    const [vigente] = await runner.query<Fila[]>(
      `SELECT resultado FROM resolucion.cartas_firmadas
        WHERE convocatoria_protocolo_id = $1 AND vigente`,
      [ctx.convocatoriaProtocoloId],
    );
    let resultado = (vigente?.resultado as ResultadoPleno | undefined) ?? null;
    if (resultado === null) {
      if ((await this.resolucionAnteriorDe(runner, ctx.versionId)) !== null) {
        throw new ConflictException(MENSAJE_RESUELTO_LEGACY);
      }
      const calculo = calcularResultadoPleno(
        await this.asignacionesDeVersion(runner, ctx.versionId, bloqueo),
      );
      if (calculo.estado === 'PENDIENTE') {
        throw new ConflictException(MENSAJE_PENDIENTE);
      }
      resultado = calculo.resultado;
    }
    const anexo = anexoParaResultado(resultado, ctx.tipoCodigo ?? '');
    if (anexo === null) {
      throw new ConflictException(
        'El estudio exento (EX) no pasa por el pleno y no tiene carta de resolución.',
      );
    }
    return { resultado, anexo };
  }

  /**
   * Bloqueo legacy (RF-17.1 v1.6.8, RF-17.2 v1.6.9): devuelve la resolución del flujo anterior de la
   * versión si la hay y ninguna carta de la versión (en ninguna convocatoria); null en otro caso.
   */
  private async resolucionAnteriorDe(
    runner: Pick<DataSource, 'query'>,
    versionId: number,
  ): Promise<{ tipoResolucionId: number | null } | null> {
    const [fila] = await runner.query<Fila[]>(
      `SELECT r.tipo_resolucion_id
         FROM resolucion.resoluciones r
        WHERE r.version_id = $1
          AND NOT EXISTS (
            SELECT 1 FROM resolucion.cartas_firmadas c WHERE c.version_id = $1)
        LIMIT 1`,
      [versionId],
    );
    if (!fila) return null;
    return {
      tipoResolucionId: (fila.tipo_resolucion_id as number | null) ?? null,
    };
  }

  /**
   * Asignaciones activas (5, 6, 7) de la versión con el dictamen de su última evaluación.
   * `bloqueo` toma `FOR UPDATE OF a`: la reasignación de una activa espera al commit de la carta.
   */
  private async asignacionesDeVersion(
    runner: Pick<DataSource, 'query'>,
    versionId: number,
    bloqueo: boolean,
  ): Promise<AsignacionParaResultado[]> {
    const filas = await runner.query<Fila[]>(
      `SELECT a.estado_id, e.resultado_id
         FROM evaluacion.asignaciones_evaluacion a
         LEFT JOIN LATERAL (
           SELECT x.resultado_id FROM evaluacion.evaluaciones x
            WHERE x.asignacion_id = a.id
            ORDER BY x.id DESC
            LIMIT 1
         ) e ON true
        WHERE a.version_id = $1 AND a.estado_id = ANY($2::int[])
        ${bloqueo ? 'FOR UPDATE OF a' : ''}`,
      [versionId, [...ACTIVE_ASSIGNMENT_STATES]],
    );
    return filas.map((f) => ({
      estadoId: f.estado_id as number,
      resultadoId: (f.resultado_id as number | null) ?? null,
    }));
  }

  /** Versión que indica la clave; 400 si la clave no es de una carta de esta convocatoria-protocolo. */
  private versionDeClave(clave: string, ctx: ContextoCarta): number {
    const parsed = parseStorageKey(clave);
    if (
      parsed.rule !== 'CARTA_FIRMADA' ||
      parsed.protocolId !== ctx.protocoloId ||
      parsed.convocatoriaProtocoloId?.toLowerCase() !==
        ctx.convocatoriaProtocoloId.toLowerCase() ||
      parsed.cartaVersion === undefined
    ) {
      throw new BadRequestException(
        'La clave del archivo no corresponde a esta carta firmada.',
      );
    }
    return parsed.cartaVersion;
  }

  /**
   * HeadObject (existe, application/pdf, ≤ 10 MB) y cabecera `%PDF-`. Si el archivo se rechaza,
   * se borra del bucket (best effort) y la respuesta sigue siendo 400.
   */
  private async verificarArchivo(clave: string): Promise<void> {
    let meta: Record<string, unknown>;
    try {
      meta = await this.storage.getMetadata(clave);
    } catch {
      throw new BadRequestException(
        'El archivo no existe en el almacenamiento. Súbalo antes de registrarlo.',
      );
    }
    const tipo =
      typeof meta.contentType === 'string'
        ? meta.contentType.toLowerCase()
        : '';
    const tamano = Number(meta.contentLength);
    if (tipo !== CONTENT_TYPE_PDF) {
      await this.rechazarArchivo(clave, 'El archivo debe ser un PDF.');
    }
    if (!(tamano > 0 && tamano <= TAMANO_MAXIMO_CARTA_BYTES)) {
      await this.rechazarArchivo(
        clave,
        'El PDF debe pesar entre 1 byte y 10 MB.',
      );
    }
    let cabecera = '';
    try {
      const bytes = await this.storage.readRange(
        clave,
        0,
        CABECERA_PDF.length - 1,
      );
      cabecera = bytes.toString('latin1');
    } catch {
      await this.rechazarArchivo(clave, 'No se pudo leer el archivo subido.');
    }
    if (cabecera !== CABECERA_PDF) {
      await this.rechazarArchivo(clave, 'El archivo no es un PDF válido.');
    }
  }

  private async rechazarArchivo(
    clave: string,
    mensaje: string,
  ): Promise<never> {
    try {
      await this.storage.deleteFile(clave);
    } catch (error) {
      this.logger.warn(
        `No se pudo borrar el archivo rechazado ${clave}: ${String(error)}`,
      );
    }
    throw new BadRequestException(mensaje);
  }

  /** Correo con la carta vigente, después del commit. Sin datos de evaluadores (RF-17.6). */
  private async notificarCarta(
    protocoloId: number,
    clave: string,
    resultado: ResultadoPleno,
  ): Promise<void> {
    try {
      const [prot] = await this.dataSource.query<Fila[]>(
        `SELECT p.titulo, p.codigo_ceish, u.nombres_completos, u.email_institucional
           FROM public.protocolos p
           JOIN catalogos.usuarios u ON u.id = p.investigador_principal_id
          WHERE p.id = $1`,
        [protocoloId],
      );
      if (!prot?.email_institucional) return;
      const url = await this.storage.getDownloadUrl(clave);
      const respuesta = await fetch(url);
      if (!respuesta.ok) return;
      const pdf = Buffer.from(await respuesta.arrayBuffer());
      await this.email
        .sendResolutionEmail(
          prot.email_institucional as string,
          prot.nombres_completos as string,
          (prot.titulo as string | null) ?? 'Sin Título',
          (prot.codigo_ceish as string | null) ?? 'S/C',
          etiquetaDecision(resultado),
          pdf,
        )
        .catch((error: unknown) =>
          this.logger.error(
            `Error enviando la carta firmada: ${String(error)}`,
          ),
        );
    } catch (error) {
      this.logger.error(
        `No se pudo preparar el correo de la carta: ${String(error)}`,
      );
    }
  }

  /**
   * Puente con `resolucion.resoluciones`: lo lee el pendiente «Subir resolución» de secretaría
   * (`resolution_emitted`, por `version_id`). Una fila por versión evaluada: upsert bajo
   * `FOR UPDATE`. `vigencia_aprobacion_anios` = 1 (NOT NULL).
   * TSK-016-SG01 (RF-15.1 v1.7.28): `periodo_seguimiento_dias` recibe la periodicidad de la carta
   * (solo llega con APROBADO_DEFINITIVO); sin ella queda NULL en el alta y en un reemplazo se
   * conserva el valor anterior.
   */
  private async puenteResoluciones(
    qr: QueryRunner,
    p: {
      protocoloId: number;
      versionId: number;
      tipo: TipoResolucion;
      observaciones: string | null;
      usuarioId: number;
      periodoSeguimientoDias: number | null;
      duracionProyectoMeses: number | null;
    },
  ): Promise<void> {
    const [existente] = (await qr.query(
      `SELECT id FROM resolucion.resoluciones WHERE version_id = $1 FOR UPDATE`,
      [p.versionId],
    )) as Fila[];
    if (existente) {
      await qr.query(
        `UPDATE resolucion.resoluciones
            SET tipo_resolucion_id = $2, observaciones = $3,
                vigencia_aprobacion_anios = 1,
                periodo_seguimiento_dias = COALESCE($4::int, periodo_seguimiento_dias),
                duracion_proyecto_meses = COALESCE($5::int, duracion_proyecto_meses)
          WHERE id = $1`,
        [
          existente.id,
          p.tipo,
          p.observaciones,
          p.periodoSeguimientoDias,
          p.duracionProyectoMeses,
        ],
      );
      return;
    }
    await qr.query(
      `INSERT INTO resolucion.resoluciones
         (protocolo_id, version_id, tipo_resolucion_id, observaciones,
          vigencia_aprobacion_anios, periodo_seguimiento_dias, duracion_proyecto_meses, creado_por)
       VALUES ($1, $2, $3, $4, 1, $5, $6, $7)`,
      [
        p.protocoloId,
        p.versionId,
        p.tipo,
        p.observaciones,
        p.periodoSeguimientoDias,
        p.duracionProyectoMeses,
        p.usuarioId,
      ],
    );
  }

  private async maximoVersion(
    runner: Pick<DataSource, 'query'>,
    convocatoriaProtocoloId: string,
  ): Promise<number> {
    const [fila] = await runner.query<Fila[]>(
      `SELECT COALESCE(MAX(numero_version), 0)::int AS maximo
         FROM resolucion.cartas_firmadas WHERE convocatoria_protocolo_id = $1`,
      [convocatoriaProtocoloId],
    );
    return fila.maximo as number;
  }

  private puedeVerHistorial(lector: ResolutionReader): boolean {
    return (lector.permissions ?? []).includes(Permission.RESOLUCION_HISTORIAL);
  }

  private vista(fila: CartaFirmada, completa: boolean): CartaFirmadaVista {
    const base: CartaFirmadaVista = {
      id: fila.id,
      convocatoriaProtocoloId: fila.convocatoriaProtocoloId,
      numeroVersion: fila.numeroVersion,
      resultado: fila.resultado,
      anexoCodigo: fila.anexoCodigo,
      claveArchivo: fila.claveArchivo,
      vigente: fila.vigente,
      subidoEn: fila.subidoEn,
    };
    if (!completa) return base;
    return {
      ...base,
      subidoPor: fila.subidoPor,
      motivoReemplazo: fila.motivoReemplazo,
    };
  }

  private mapear(fila: Fila): CartaFirmada {
    return {
      id: fila.id as string,
      convocatoriaProtocoloId: fila.convocatoria_protocolo_id as string,
      protocolId: fila.protocolo_id as number,
      versionId: fila.version_id as number,
      numeroVersion: fila.numero_version as number,
      resultado: fila.resultado as ResultadoPleno,
      anexoCodigo: fila.anexo_codigo as AnexoCarta,
      claveArchivo: fila.clave_archivo as string,
      vigente: fila.vigente as boolean,
      motivoReemplazo: (fila.motivo_reemplazo as string | null) ?? null,
      subidoPor: fila.subido_por as number,
      subidoEn: new Date(fila.subido_en as string),
    };
  }
}
