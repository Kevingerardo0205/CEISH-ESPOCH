import {
  Injectable,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, type QueryRunner } from 'typeorm';
import {
  IMeetingRepositoryPort,
  CreateMeetingParams,
  FindMeetingsOptions,
  FindPlacesOptions,
  ReviewDeadlinePendingVersion,
  NormativeDeadlineInput,
  UnscheduledVersionInfo,
  AssignedEvaluatorInfo,
  VersionEvaluatorGroup,
  FollowUpReportSchedulingInfo,
  FollowUpReviewerSource,
} from '../../domain/ports/meeting-repository.port';
import {
  MeetingEntity,
  MeetingDetailEntity,
  MeetingSummaryEntity,
  PendingProtocolEntity,
  PendingProtocolEvaluatorModel,
  PendingFollowUpReportEntity,
  PendingRenewalRequestEntity,
  MeetingPlaceModel,
  MeetingPlaceFullModel,
  AgendaProtocolModel,
  NextMeetingEntity,
  RevisionesResumenModel,
} from '../../domain/entities/meeting.entity';
import {
  ConvocatoriaOrmEntity,
  SessionType,
  ConvocatoriaStatus,
} from '../database/entities/convocatoria.orm-entity';
import { ConvocatoriaProtocoloOrmEntity } from '../database/entities/convocatoria-protocolo.orm-entity';
import { LugarOrmEntity } from '../database/entities/lugar.orm-entity';
import { ProtocolVersionOrmEntity } from '../database/protocol-version.entity.orm';
import { ProtocolOrmEntity } from '../../../protocols/infrastructure/database/protocol.entity.orm';
import { ProtocolStatus } from '../../../protocols/domain/enums/protocol-status.enum';
import { MeetingNumberValueObject } from '../../domain/value-objects/meeting-number.vo';
import {
  AgendaItemType,
  ConvocatoriaItemTipo,
} from '../../../../shared/enums/agenda-section.enum';
import {
  ACTIVE_ASSIGNMENT_STATES,
  AssignmentStatus,
} from '../../domain/enums/assignment-status.enum';
import {
  toCalendarDateString,
  toDayMonthYear,
} from '../../../../shared/services/deadline-calculator.service';
import {
  ENTREGA_EVALUACION_DIAS_HABILES_TRAS_REUNION,
  ENTREGA_EVALUACION_HORA_CORTE,
  ENTREGA_EVALUACION_ZONA_HORARIA,
} from '../../../../shared/deadlines/deadline-rules';
import { toEvaluatorProfile } from '../../../../shared/enums/evaluator-enums';
import { toSafeDate } from '../../../../shared/utils/to-safe-date.util';
import {
  TipoHitoSeguimiento,
  EstadoHitoSeguimiento,
  PronunciamientoInformeSeguimiento,
} from '../../../follow-up/domain/agenda-entregable.enums';
import {
  EstadoSolicitudRenovacion,
  ESTADOS_SOLICITUD_AGENDABLES,
  SQL_FECHA_VENCIMIENTO_EFECTIVA,
} from '../../../follow-up/domain/solicitud-renovacion.enums';

/** TSK-016-SG14b (decisión 134): hitos que deben estar al día para agendar una renovación (RF-16.1). */
const HITOS_INFORMES_AL_DIA = [
  TipoHitoSeguimiento.INFORME_INICIO,
  TipoHitoSeguimiento.INFORME_AVANCE,
];

/** Asignaciones activas de una versión (RF-12.7 c.2), movidas a dominio en TSK-015-N27-3. */
const ACTIVE_ASSIGNMENT_STATES_SQL = ACTIVE_ASSIGNMENT_STATES.join(', ');

/** Asignaciones que fijan la fecha límite de la versión: las activas y las reasignadas (RF-12.7 c.2 y c.5). */
const REVIEW_DEADLINE_ASSIGNMENT_STATES = [
  AssignmentStatus.SUGGESTED,
  AssignmentStatus.ASSIGNED,
  AssignmentStatus.COMPLETED,
  AssignmentStatus.REASIGNED_VENCIMIENTO,
  AssignmentStatus.REASIGNED_COI,
].join(', ');

/**
 * Plazo de evaluación por versión (RF-12.7 c.2, TSK-002-N57; decisión de la usuaria 20/11/2026):
 * `review_deadline` = MAX(fecha_limite_revision) de las asignaciones en 5, 6, 7, 26 y 27;
 * `has_active` = al menos una asignación en 5, 6 o 7. Alias de uso: `rd`.
 */
const VERSION_REVIEW_DEADLINE_SQL = `
  SELECT a.version_id,
         bool_or(a.estado_id IN (${ACTIVE_ASSIGNMENT_STATES_SQL})) AS has_active,
         MAX(a.fecha_limite_revision) AS review_deadline
    FROM evaluacion.asignaciones_evaluacion a
   WHERE a.estado_id IN (${REVIEW_DEADLINE_ASSIGNMENT_STATES})
   GROUP BY a.version_id`;

/** Predicado único «plazo de evaluación vencido» sobre `rd` (lista y 409 al agendar). */
const REVIEW_DEADLINE_EXPIRED_SQL = `COALESCE(rd.has_active AND NOW() > rd.review_deadline, false)`;

/**
 * TSK-009-N29 (RF-09.6): evaluadores por protocolo, uno por persona (vale la asignación de id
 * mayor), por nombre y luego por id. Las filas son de una sola versión por protocolo.
 */
function groupEvaluatorsByProtocol(
  rows: AssignedEvaluatorInfo[],
): Map<number, PendingProtocolEvaluatorModel[]> {
  const byProtocol = new Map<
    number,
    Map<number, PendingProtocolEvaluatorModel>
  >();
  for (const row of [...rows].sort((a, b) => a.assignmentId - b.assignmentId)) {
    const people =
      byProtocol.get(row.protocolId) ??
      new Map<number, PendingProtocolEvaluatorModel>();
    people.set(row.evaluatorId, {
      evaluatorId: row.evaluatorId,
      fullName: row.evaluatorFullName ?? '',
      profile: toEvaluatorProfile(row.evaluatorProfile),
    });
    byProtocol.set(row.protocolId, people);
  }
  return new Map(
    [...byProtocol].map(([protocolId, people]) => [
      protocolId,
      [...people.values()].sort(
        (a, b) =>
          a.fullName.localeCompare(b.fullName, 'es') ||
          a.evaluatorId - b.evaluatorId,
      ),
    ]),
  );
}

/** Fila cruda de findNextMeeting (RF-ALR.f.7). */
interface NextMeetingRow {
  id: string;
  meetingNumber: string;
  sessionType: string;
  meetingDate: Date | string;
  placeId: string | null;
  /** Igual que LugarOrmEntity.nombre: varchar nullable tipado como string. */
  placeName: string;
  placeAddress: string | null;
  placeIsVirtual: boolean | null;
  placeLink: string | null;
  protocolCount: number | string;
  informesCount: number | string;
}

/**
 * Próxima reunión (RF-ALR.f.7, TSK-015-N07). El inicio del día se calcula en la base:
 * medianoche de hoy en America/Guayaquil a partir de NOW(). Los protocolos se cuentan por
 * protocolo distinto y sin las filas con eliminado_en (columna que la entidad no mapea).
 * TSK-016-SG08e (decisión 64): los protocolos solo entre los ítems PROTOCOLO ($4) y los informes
 * por informe distinto entre los ítems INFORME_SEGUIMIENTO ($5).
 */
const NEXT_MEETING_SQL = `
  SELECT
    c.id,
    c.numero_convocatoria AS "meetingNumber",
    c.tipo_session::text AS "sessionType",
    c.fecha_reunion AS "meetingDate",
    l.id AS "placeId",
    l.nombre AS "placeName",
    l.direccion AS "placeAddress",
    l.es_virtual AS "placeIsVirtual",
    l.enlace_reunion AS "placeLink",
    (
      SELECT COUNT(DISTINCT cp.protocolo_id)
      FROM evaluacion.convocatoria_protocolos cp
      WHERE cp.convocatoria_id = c.id
        AND cp.eliminado_en IS NULL
        AND cp.item_tipo = $4
    )::int AS "protocolCount",
    (
      SELECT COUNT(DISTINCT cp.informe_entregado_id)
      FROM evaluacion.convocatoria_protocolos cp
      WHERE cp.convocatoria_id = c.id
        AND cp.eliminado_en IS NULL
        AND cp.item_tipo = $5
    )::int AS "informesCount"
  FROM evaluacion.convocatorias c
  LEFT JOIN evaluacion.lugares l ON l.id = c.lugar_id
  WHERE c.estado IN ($1, $2)
    AND c.fecha_reunion IS NOT NULL
    AND c.fecha_reunion >= (date_trunc('day', NOW() AT TIME ZONE $3) AT TIME ZONE $3)
  ORDER BY c.fecha_reunion ASC, c.numero_convocatoria ASC
  LIMIT 1
`;

/** TSK-016-SG08b: mapeo de tipo de hito a tipo de punto del orden del día (sufijos distintos). */
const TIPO_HITO_A_AGENDA_ITEM: Record<TipoHitoSeguimiento, AgendaItemType> = {
  [TipoHitoSeguimiento.INFORME_INICIO]: AgendaItemType.INFORME_INICIO,
  [TipoHitoSeguimiento.INFORME_AVANCE]: AgendaItemType.INFORME_AVANCE,
  [TipoHitoSeguimiento.INFORME_FINAL]: AgendaItemType.INFORME_FIN,
};

/** Tipo de hito, número de secuencia y pronunciamiento de un informe entregado. */
export interface InformeHito {
  tipoHito: string;
  numeroSecuencia: number;
  pronunciamiento: string | null;
  fechaPronunciamiento: Date | null;
  observacionesPleno: string | null;
}

/**
 * TSK-016-SG08b (extraída en SG08e para el PDF): tipo de hito y número de secuencia de los
 * informes dados, en una sola consulta (sin relación TypeORM).
 * TSK-016-SG09c: añade pronunciamiento, fecha_pronunciamiento y observaciones_pleno.
 */
export async function findInformeHitos(
  dataSource: DataSource,
  ids: number[],
): Promise<Map<number, InformeHito>> {
  if (!ids.length) return new Map();
  const rows = await dataSource.query<
    Array<{
      id: number;
      tipo_hito: string;
      numero_secuencia: number;
      pronunciamiento: string | null;
      fecha_pronunciamiento: Date | null;
      observaciones_pleno: string | null;
    }>
  >(
    `SELECT ie.id::int AS id, ae.tipo_hito, ae.numero_secuencia::int AS numero_secuencia,
            ie.pronunciamiento, ie.fecha_pronunciamiento, ie.observaciones_pleno
       FROM seguimiento.informes_entregados ie
       JOIN seguimiento.agenda_entregables ae ON ae.id = ie.agenda_entregable_id
      WHERE ie.id = ANY($1)`,
    [ids],
  );
  return new Map(
    rows.map((r) => [
      r.id,
      {
        tipoHito: r.tipo_hito,
        numeroSecuencia: r.numero_secuencia,
        pronunciamiento: r.pronunciamiento ?? null,
        fechaPronunciamiento: r.fecha_pronunciamiento ?? null,
        observacionesPleno: r.observaciones_pleno ?? null,
      },
    ]),
  );
}

/** TSK-016-SG08e (decisión 63): resumen de un informe sin asignaciones de revisión. */
function revisionesResumenVacio(): RevisionesResumenModel {
  return {
    total: 0,
    entregadas: 0,
    recomendaciones: { APROBADO: 0, OBSERVADO: 0, CIERRE_DEFINITIVO: 0 },
  };
}

@Injectable()
export class MeetingTypeOrmRepository implements IMeetingRepositoryPort {
  constructor(private readonly dataSource: DataSource) {}

  /** Fuente única para mapear LugarOrmEntity→MeetingPlaceModel. */
  private mapPlace(lugar: LugarOrmEntity): MeetingPlaceModel {
    return {
      id: lugar.id,
      name: lugar.nombre,
      address: lugar.direccion ?? null,
      isVirtual: lugar.esVirtual,
      meetingLink: lugar.enlaceReunion ?? null,
    };
  }

  /** Mapea LugarOrmEntity→MeetingPlaceFullModel (incluye isActive). */
  private mapPlaceFull(lugar: LugarOrmEntity): MeetingPlaceFullModel {
    return {
      id: lugar.id,
      name: lugar.nombre,
      address: lugar.direccion ?? null,
      isVirtual: lugar.esVirtual,
      meetingLink: lugar.enlaceReunion ?? null,
      isActive: lugar.activo,
    };
  }

  /**
   * Fuente única para mapear ConvocatoriaProtocoloOrmEntity→AgendaProtocolModel.
   * TSK-016-SG08b: informeData opcional; proporciona tipoHito y numeroSecuencia para los ítems
   * INFORME_SEGUIMIENTO; los ítems PROTOCOLO devuelven esos campos en null.
   */
  private mapAgendaItem(
    cp: ConvocatoriaProtocoloOrmEntity,
    informeData?: Map<number, InformeHito>,
    revisiones?: Map<number, RevisionesResumenModel>,
    solicitudes?: Map<string, number>,
  ): AgendaProtocolModel {
    const itemTipo = cp.itemTipo ?? ConvocatoriaItemTipo.PROTOCOLO;
    const data =
      cp.informeEntregadoId != null
        ? (informeData?.get(cp.informeEntregadoId) ?? null)
        : null;
    const tipoHito = data?.tipoHito ?? null;
    const tipoPuntoAgenda =
      tipoHito != null
        ? (TIPO_HITO_A_AGENDA_ITEM[tipoHito as TipoHitoSeguimiento] ?? null)
        : null;
    return {
      convocatoriaProtocoloId: cp.id,
      order: cp.orden,
      protocolId: cp.protocoloId ?? null,
      versionId: cp.versionId ?? null,
      versionNumber: cp.version?.versionNumber ?? null,
      ceishCode: cp.protocolo?.ceishCode ?? null,
      title: cp.protocolo?.title ?? null,
      studyType: cp.protocolo?.studyType?.name ?? null,
      investigatorName: cp.protocolo?.principalInvestigator?.fullName ?? null,
      normativeDeadline: toSafeDate(cp.fechaPlazoNormativo),
      itemTipo,
      informeEntregadoId: cp.informeEntregadoId ?? null,
      // TSK-016-SG14 (decisión 133): solo los ítems SOLICITUD_RENOVACION; los otros dos, null.
      // TSK-016-SG14b (decisión 137): primero la columna del ítem (estable al re-agendar); si es
      // NULL (filas de v1.7.56), el JOIN por convocatoria_protocolo_id.
      solicitudRenovacionId:
        itemTipo === ConvocatoriaItemTipo.SOLICITUD_RENOVACION
          ? cp.solicitudRenovacionId != null
            ? Number(cp.solicitudRenovacionId)
            : (solicitudes?.get(cp.id) ?? null)
          : null,
      tipoHito,
      numeroSecuencia: data?.numeroSecuencia ?? null,
      tipoPuntoAgenda: tipoPuntoAgenda ?? null,
      pronunciamiento: data?.pronunciamiento ?? null,
      fechaPronunciamiento: data?.fechaPronunciamiento ?? null,
      observacionesPleno: data?.observacionesPleno ?? null,
      // TSK-016-SG08e (decisión 63): sin el mapa (lector sin EVALUACION_INFORMES) o PROTOCOLO → null;
      // informe sin asignaciones → ceros.
      revisionesResumen:
        revisiones &&
        itemTipo === ConvocatoriaItemTipo.INFORME_SEGUIMIENTO &&
        cp.informeEntregadoId != null
          ? (revisiones.get(cp.informeEntregadoId) ?? revisionesResumenVacio())
          : null,
    };
  }

  /** TSK-016-SG08e (decisión 64): filas del orden del día de un tipo de ítem. */
  private contarItems(
    items: ConvocatoriaProtocoloOrmEntity[] | undefined,
    tipo: ConvocatoriaItemTipo,
  ): number {
    return (items ?? []).filter(
      (cp) => (cp.itemTipo ?? ConvocatoriaItemTipo.PROTOCOLO) === tipo,
    ).length;
  }

  async saveMeetingWithAtomicNumber(
    params: CreateMeetingParams,
    academicYearStr: string,
    evalSubmissionDeadline: Date,
  ): Promise<MeetingEntity> {
    const academicYear = parseInt(academicYearStr, 10);
    const maxRetries = 3;
    const retryDelays = [50, 150, 300];

    for (let attempt = 0; attempt < maxRetries; attempt++) {
      const queryRunner = this.dataSource.createQueryRunner();
      await queryRunner.connect();
      await queryRunner.startTransaction('READ COMMITTED');

      try {
        // 1. Obtener secuencial atómico de evaluacion.secuencias_convocatoria
        const sequenceResult = (await queryRunner.query(
          `INSERT INTO evaluacion.secuencias_convocatoria (anio_lectivo, ultimo_secuencial)
           VALUES ($1, 1)
           ON CONFLICT (anio_lectivo)
           DO UPDATE SET ultimo_secuencial = evaluacion.secuencias_convocatoria.ultimo_secuencial + 1,
                         updated_at = CURRENT_TIMESTAMP
           RETURNING ultimo_secuencial;`,
          [academicYear],
        )) as Array<{ ultimo_secuencial?: number; ultimoSecuencial?: number }>;

        const nextSequence =
          sequenceResult[0]?.ultimo_secuencial ??
          sequenceResult[0]?.ultimoSecuencial ??
          1;

        const meetingVo = MeetingNumberValueObject.fromSequence(
          nextSequence,
          academicYear,
        );

        // 2. Crear entidad de Convocatoria
        const meetingEntity = new ConvocatoriaOrmEntity();
        meetingEntity.numeroConvocatoria = meetingVo.value;
        meetingEntity.anioLectivo = academicYear;
        meetingEntity.tipoSession = params.sessionType as SessionType;
        meetingEntity.fechaReunion = params.meetingDate;
        meetingEntity.fechaEntregaEvaluacion = evalSubmissionDeadline;
        meetingEntity.lugarId = params.locationId;
        meetingEntity.estado = ConvocatoriaStatus.PROGRAMADA;
        meetingEntity.entregaEvaluacionDiasHabiles =
          params.entregaDiasHabiles ??
          ENTREGA_EVALUACION_DIAS_HABILES_TRAS_REUNION;
        meetingEntity.entregaEvaluacionHoraCorte =
          params.entregaHoraCorte ?? ENTREGA_EVALUACION_HORA_CORTE;

        const savedMeeting = await queryRunner.manager.save(
          ConvocatoriaOrmEntity,
          meetingEntity,
        );

        let order = 1;

        // 3. Crear registros de protocolos agendados (Sección II)
        if (params.protocolVersionIds && params.protocolVersionIds.length > 0) {
          for (const versionId of params.protocolVersionIds) {
            const version = await queryRunner.manager.findOne(
              ProtocolVersionOrmEntity,
              {
                where: { id: versionId },
              },
            );

            if (!version) {
              throw new NotFoundException(
                `Versión de protocolo con ID ${versionId} no encontrada.`,
              );
            }

            const cp = new ConvocatoriaProtocoloOrmEntity();
            cp.convocatoriaId = savedMeeting.id;
            cp.tipoPuntoAgenda = AgendaItemType.EVALUACION_INICIAL;
            cp.itemTipo = ConvocatoriaItemTipo.PROTOCOLO;
            cp.protocoloId = version.protocolId;
            cp.versionId = version.id;
            cp.orden = order++;
            cp.fechaPlazoNormativo = new Date();
            await queryRunner.manager.save(ConvocatoriaProtocoloOrmEntity, cp);
          }
        }

        // 4. Crear registros de seguimiento agendados (Sección III) — TSK-016-SG08b
        if (
          params.followUpReportInfos &&
          params.followUpReportInfos.length > 0
        ) {
          for (const report of params.followUpReportInfos) {
            // SELECT FOR UPDATE: bloquea la fila del informe en esta transacción para prevenir
            // doble agendamiento concurrente; revalida elegibilidad dentro de la transacción.
            const locked = (await queryRunner.query(
              `SELECT ie.id, ie.pronunciamiento, ae.estado
               FROM seguimiento.informes_entregados ie
               JOIN seguimiento.agenda_entregables ae ON ae.id = ie.agenda_entregable_id
               WHERE ie.id = $1
               FOR UPDATE`,
              [report.id],
            )) as Array<{
              id: number;
              pronunciamiento: string | null;
              estado: string;
            }>;
            if (!locked.length) {
              throw new NotFoundException(
                `INFORME_NO_ENCONTRADO: El informe de seguimiento con ID ${report.id} no fue encontrado.`,
              );
            }
            if (
              locked[0].pronunciamiento !== null ||
              locked[0].estado !== 'PRESENTADO'
            ) {
              throw new ConflictException(
                `INFORME_NO_PRESENTADO: El informe con ID ${report.id} no está disponible para agendarse.`,
              );
            }
            const active = (await queryRunner.query(
              `SELECT count(*) FROM evaluacion.convocatoria_protocolos cp
               JOIN evaluacion.convocatorias c ON c.id = cp.convocatoria_id
               WHERE c.estado <> $1 AND cp.informe_entregado_id = $2`,
              [ConvocatoriaStatus.CANCELADA, report.id],
            )) as Array<{ count: string }>;
            if (Number(active[0].count) > 0) {
              throw new ConflictException(
                `INFORME_YA_AGENDADO: El informe con ID ${report.id} ya está incluido en una convocatoria activa.`,
              );
            }
            const cp = new ConvocatoriaProtocoloOrmEntity();
            cp.convocatoriaId = savedMeeting.id;
            cp.itemTipo = ConvocatoriaItemTipo.INFORME_SEGUIMIENTO;
            cp.informeEntregadoId = report.id;
            cp.protocoloId = report.protocoloId;
            cp.fechaPlazoNormativo = evalSubmissionDeadline;
            cp.orden = order++;
            await queryRunner.manager.save(ConvocatoriaProtocoloOrmEntity, cp);
          }

          // 4b. TSK-016-SG08c: revisores de cada informe, en estado ASIGNADO, con el plazo de
          // la convocatoria (fecha_entrega_evaluacion). Un fallo revierte la convocatoria.
          const fechaLimiteInforme = toCalendarDateString(
            evalSubmissionDeadline,
          );
          for (const report of params.followUpReportInfos) {
            for (const reviewer of report.reviewers ?? []) {
              await queryRunner.query(
                `INSERT INTO evaluacion.asignaciones_informe
                   (informe_entregado_id, convocatoria_id, evaluador_id, estado_id, perfil_id,
                    fecha_limite, fecha_limite_ts)
                 VALUES ($1, $2, $3, $4, $5, $6, $7)`,
                [
                  report.id,
                  savedMeeting.id,
                  reviewer.evaluatorId,
                  AssignmentStatus.ASSIGNED,
                  reviewer.profileId,
                  fechaLimiteInforme,
                  evalSubmissionDeadline,
                ],
              );
            }
          }
        }

        // 4c. TSK-016-SG14b (v1.7.57, decisiones 134, 135 y 137): solicitudes de renovación
        // (Sección III). Validación y escritura dentro de esta transacción, con FOR UPDATE sobre la
        // solicitud; cualquier 404/409 revierte la convocatoria completa.
        if (params.renewalRequestIds && params.renewalRequestIds.length > 0) {
          await this.scheduleRenewalRequests(
            queryRunner,
            params.renewalRequestIds,
            savedMeeting.id,
            toCalendarDateString(params.meetingDate),
            evalSubmissionDeadline,
            order,
          );
        }

        // 5. Propagar fecha_limite y fecha_limite_ts a las asignaciones ASSIGNED de los protocolos agendados
        if (params.protocolVersionIds && params.protocolVersionIds.length > 0) {
          const fechaLimite = toCalendarDateString(evalSubmissionDeadline);
          await queryRunner.query(
            `UPDATE evaluacion.asignaciones_evaluacion
             SET fecha_limite = $1,
                 fecha_limite_ts = $2
             WHERE version_id = ANY($3)
               AND estado_id = $4`,
            [
              fechaLimite,
              evalSubmissionDeadline,
              params.protocolVersionIds,
              AssignmentStatus.ASSIGNED,
            ],
          );
        }

        await queryRunner.commitTransaction();
        return savedMeeting;
      } catch (error: unknown) {
        await queryRunner.rollbackTransaction();

        const err = error as { code?: string; message?: string };
        const isConcurrencyError =
          err.code === '40001' ||
          err.code === '23505' ||
          (typeof err.message === 'string' &&
            (err.message.includes('23505') ||
              err.message.includes('duplicate key') ||
              err.message.includes('serialization')));

        if (isConcurrencyError && attempt < maxRetries - 1) {
          await new Promise((resolve) =>
            setTimeout(resolve, retryDelays[attempt]),
          );
          continue;
        }

        if (isConcurrencyError) {
          throw new ConflictException(
            'CONFLICTO_CONCURRENCIA: La secuencia de convocatoria fue modificada concurrentemente. Por favor reintente.',
          );
        }

        throw error;
      } finally {
        await queryRunner.release();
      }
    }

    throw new ConflictException(
      'CONFLICTO_CONCURRENCIA: Se excedió el número máximo de reintentos para asignar el correlativo de convocatoria.',
    );
  }

  async findVersionsWithReviewDeadlinePending(
    protocolVersionIds: number[],
  ): Promise<ReviewDeadlinePendingVersion[]> {
    if (!protocolVersionIds.length) return [];
    const rows: Array<{
      protocolVersionId: string | number;
      protocolCode: string;
      hasActiveAssignments: boolean | null;
      reviewDeadline: string | Date | null;
    }> = await this.dataSource.query(
      `SELECT vp.id AS "protocolVersionId",
              COALESCE(p.codigo_ceish, p.id::text) AS "protocolCode",
              COALESCE(rd.has_active, false) AS "hasActiveAssignments",
              rd.review_deadline AS "reviewDeadline"
         FROM public.versiones_protocolo vp
         JOIN public.protocolos p ON p.id = vp.protocolo_id
         LEFT JOIN (${VERSION_REVIEW_DEADLINE_SQL}) rd ON rd.version_id = vp.id
        WHERE vp.id = ANY($1)
          AND NOT ${REVIEW_DEADLINE_EXPIRED_SQL}
        ORDER BY array_position($1, vp.id)`,
      [protocolVersionIds],
    );
    return rows.map((row) => ({
      protocolVersionId: Number(row.protocolVersionId),
      protocolCode: String(row.protocolCode),
      hasActiveAssignments: row.hasActiveAssignments === true,
      reviewDeadline: row.reviewDeadline ? new Date(row.reviewDeadline) : null,
    }));
  }

  async findEvaluatorGroupsForVersions(
    protocolVersionIds: number[],
  ): Promise<VersionEvaluatorGroup[]> {
    if (!protocolVersionIds.length) return [];
    // TSK-015-N28-6c-3: solo versiones mayores que 1 y solo filas en 6 y 7 (no cuentan 5, 8, 26 ni 27).
    const rows: Array<{
      protocolVersionId: string | number;
      protocolCode: string;
      versionNumber: string | number;
      assignmentId: string | number | null;
      profileName: string | null;
    }> = await this.dataSource.query(
      `SELECT vp.id AS "protocolVersionId",
              COALESCE(p.codigo_ceish, p.id::text) AS "protocolCode",
              vp.numero_version AS "versionNumber",
              a.id AS "assignmentId",
              pe.nombre AS "profileName"
         FROM public.versiones_protocolo vp
         JOIN public.protocolos p ON p.id = vp.protocolo_id
         LEFT JOIN evaluacion.asignaciones_evaluacion a
                ON a.version_id = vp.id AND a.estado_id = ANY($2::int[])
         LEFT JOIN catalogos.perfiles_evaluador pe ON pe.id = a.perfil_id
        WHERE vp.id = ANY($1)
          AND vp.numero_version > 1
        ORDER BY array_position($1, vp.id), a.id`,
      [
        protocolVersionIds,
        [AssignmentStatus.ASSIGNED, AssignmentStatus.COMPLETED],
      ],
    );
    const byVersion = new Map<number, VersionEvaluatorGroup>();
    for (const row of rows) {
      const versionId = Number(row.protocolVersionId);
      let group = byVersion.get(versionId);
      if (!group) {
        group = {
          protocolVersionId: versionId,
          protocolCode: String(row.protocolCode),
          versionNumber: Number(row.versionNumber),
          profileNames: [],
        };
        byVersion.set(versionId, group);
      }
      if (row.assignmentId !== null) group.profileNames.push(row.profileName);
    }
    return Array.from(byVersion.values());
  }

  async findNormativeDeadlineInputs(
    protocolVersionIds: number[],
  ): Promise<NormativeDeadlineInput[]> {
    if (!protocolVersionIds.length) return [];
    const versions = await this.dataSource
      .getRepository(ProtocolVersionOrmEntity)
      .createQueryBuilder('pv')
      .innerJoinAndSelect('pv.protocol', 'p')
      .leftJoinAndSelect('pv.reception', 'r')
      .where('pv.id = ANY(:ids)', { ids: protocolVersionIds })
      .getMany();
    return versions.map((pv) => ({
      protocolVersionId: pv.id,
      protocolCode: pv.protocol?.ceishCode ?? String(pv.protocolId),
      reviewType: pv.protocol?.reviewType,
      receptionDate: pv.reception?.receptionDate,
    }));
  }

  async findAssignedVersionsWithoutScheduledMeeting(): Promise<
    UnscheduledVersionInfo[]
  > {
    // RF-12.7 d (TSK-002-N58): mismo plazo de evaluación por versión que N57 (`rd`); la
    // reasignación no cambia la fecha límite porque la asignación nueva nace sin ella.
    const rows: Array<{
      versionId: string | number;
      protocolCode: string;
      reviewDeadline: string | Date | null;
      reviewDeadlineExpired: boolean | null;
      reviewType: string | null;
      receptionDate: string | Date | null;
    }> = await this.dataSource.query(
      `SELECT
         rd.version_id                            AS "versionId",
         COALESCE(p.codigo_ceish, p.id::text)     AS "protocolCode",
         rd.review_deadline                       AS "reviewDeadline",
         ${REVIEW_DEADLINE_EXPIRED_SQL}           AS "reviewDeadlineExpired",
         p.tipo_revision::text                    AS "reviewType",
         -- TSK-015-N28-6a (RF-14.13): solo alimenta la condición 2 de la alerta.
         CASE WHEN r.estado_id = $2 THEN r.fecha_recepcion END AS "receptionDate"
       FROM (${VERSION_REVIEW_DEADLINE_SQL}) rd
       JOIN public.versiones_protocolo pv ON pv.id = rd.version_id
       JOIN public.protocolos p           ON p.id  = pv.protocolo_id
       LEFT JOIN recepcion.recepciones r  ON r.version_id = pv.id
       WHERE rd.has_active
         AND NOT EXISTS (
           SELECT 1
           FROM evaluacion.convocatoria_protocolos cp
           JOIN evaluacion.convocatorias c ON c.id = cp.convocatoria_id
           -- "agendado" = estado <> CANCELADA (cubre PROGRAMADA, EN_CURSO y CONCLUIDA)
           WHERE c.estado <> $1
             AND cp.version_id = rd.version_id
         )`,
      [ConvocatoriaStatus.CANCELADA, ProtocolStatus.COMPLETO],
    );
    return rows.map((row) => ({
      versionId: Number(row.versionId),
      protocolCode: String(row.protocolCode),
      reviewDeadline: row.reviewDeadline ? new Date(row.reviewDeadline) : null,
      reviewDeadlineExpired: row.reviewDeadlineExpired === true,
      reviewType: row.reviewType ?? undefined,
      receptionDate: row.receptionDate
        ? new Date(row.receptionDate)
        : undefined,
    }));
  }

  async findById(
    id: string,
    options?: { withReviewSummary?: boolean },
  ): Promise<MeetingDetailEntity | null> {
    const repo = this.dataSource.getRepository(ConvocatoriaOrmEntity);
    const orm = await repo.findOne({
      where: { id },
      relations: [
        'lugar',
        'convocatoriaProtocolos',
        'convocatoriaProtocolos.protocolo',
        'convocatoriaProtocolos.protocolo.studyType',
        'convocatoriaProtocolos.protocolo.principalInvestigator',
        'convocatoriaProtocolos.version',
      ],
      order: {
        convocatoriaProtocolos: {
          orden: 'ASC',
        },
      },
    });
    if (!orm) return null;
    const informeData = await this.findInformeDataForAgenda(
      orm.convocatoriaProtocolos ?? [],
    );
    const revisiones = options?.withReviewSummary
      ? await this.findRevisionesResumen(orm.id)
      : undefined;
    const solicitudes = await this.findSolicitudesRenovacionForAgenda(
      orm.convocatoriaProtocolos ?? [],
    );
    return {
      id: orm.id,
      meetingNumber: orm.numeroConvocatoria,
      academicYear: orm.anioLectivo ?? null,
      sessionType: orm.tipoSession,
      meetingDate: toSafeDate(orm.fechaReunion),
      evalSubmissionDeadline: toSafeDate(orm.fechaEntregaEvaluacion),
      status: orm.estado,
      place: orm.lugar ? this.mapPlace(orm.lugar) : null,
      protocolCount: this.contarItems(
        orm.convocatoriaProtocolos,
        ConvocatoriaItemTipo.PROTOCOLO,
      ),
      informesCount: this.contarItems(
        orm.convocatoriaProtocolos,
        ConvocatoriaItemTipo.INFORME_SEGUIMIENTO,
      ),
      protocols: (orm.convocatoriaProtocolos ?? []).map((cp) =>
        this.mapAgendaItem(cp, informeData, revisiones, solicitudes),
      ),
    };
  }

  /**
   * TSK-016-SG08e (decisión 63): por informe de la convocatoria, asignaciones de revisión, las
   * entregadas (7 COMPLETADO) y las recomendaciones entregadas, en una sola consulta.
   */
  private async findRevisionesResumen(
    convocatoriaId: string,
  ): Promise<Map<number, RevisionesResumenModel>> {
    const rows = await this.dataSource.query<
      Array<{
        informe_entregado_id: number;
        total: number;
        entregadas: number;
        aprobado: number;
        observado: number;
        cierre: number;
      }>
    >(
      `SELECT ai.informe_entregado_id::int AS informe_entregado_id,
              count(*)::int AS total,
              count(*) FILTER (WHERE ai.estado_id = $2)::int AS entregadas,
              count(*) FILTER (WHERE ai.recomendacion = $3)::int AS aprobado,
              count(*) FILTER (WHERE ai.recomendacion = $4)::int AS observado,
              count(*) FILTER (WHERE ai.recomendacion = $5)::int AS cierre
         FROM evaluacion.asignaciones_informe ai
        WHERE ai.convocatoria_id = $1
        GROUP BY ai.informe_entregado_id`,
      [
        convocatoriaId,
        AssignmentStatus.COMPLETED,
        PronunciamientoInformeSeguimiento.APROBADO,
        PronunciamientoInformeSeguimiento.OBSERVADO,
        PronunciamientoInformeSeguimiento.CIERRE_DEFINITIVO,
      ],
    );
    return new Map(
      rows.map((r) => [
        Number(r.informe_entregado_id),
        {
          total: Number(r.total),
          entregadas: Number(r.entregadas),
          recomendaciones: {
            APROBADO: Number(r.aprobado),
            OBSERVADO: Number(r.observado),
            CIERRE_DEFINITIVO: Number(r.cierre),
          },
        },
      ]),
    );
  }

  /**
   * TSK-016-SG08b: tipo de hito y número de secuencia de los informes de la convocatoria, en una
   * sola consulta para todos sus ítems INFORME_SEGUIMIENTO (sin relación TypeORM).
   */
  private async findInformeDataForAgenda(
    items: ConvocatoriaProtocoloOrmEntity[],
  ): Promise<Map<number, InformeHito>> {
    return findInformeHitos(
      this.dataSource,
      items
        .map((cp) => cp.informeEntregadoId)
        .filter((id): id is number => id != null),
    );
  }

  /**
   * TSK-016-SG14 (v1.7.56, decisión 133): solicitud de renovación de cada ítem
   * SOLICITUD_RENOVACION, por convocatoria_protocolo_id, en una sola consulta. Sin ítems de ese
   * tipo no consulta. Si hubiera más de una solicitud por ítem, toma la de id mayor.
   */
  private async findSolicitudesRenovacionForAgenda(
    items: ConvocatoriaProtocoloOrmEntity[],
  ): Promise<Map<string, number>> {
    const ids = items
      .filter((cp) => cp.itemTipo === ConvocatoriaItemTipo.SOLICITUD_RENOVACION)
      .map((cp) => cp.id);
    if (!ids.length) return new Map();
    const rows = await this.dataSource.query<
      Array<{ convocatoria_protocolo_id: string; solicitud_id: number }>
    >(
      `SELECT DISTINCT ON (cp.id)
              cp.id AS convocatoria_protocolo_id, sr.id::int AS solicitud_id
         FROM evaluacion.convocatoria_protocolos cp
         JOIN seguimiento.solicitudes_renovacion sr ON sr.convocatoria_protocolo_id = cp.id
        WHERE cp.id = ANY($1::uuid[])
          AND cp.item_tipo = $2
        ORDER BY cp.id, sr.id DESC`,
      [ids, ConvocatoriaItemTipo.SOLICITUD_RENOVACION],
    );
    return new Map(
      rows.map((r) => [r.convocatoria_protocolo_id, Number(r.solicitud_id)]),
    );
  }

  async findAll(options?: FindMeetingsOptions): Promise<{
    items: MeetingSummaryEntity[];
    total: number;
    page: number;
    limit: number;
  }> {
    const repo = this.dataSource.getRepository(ConvocatoriaOrmEntity);
    const page = Math.max(1, options?.page || 1);
    const limit = Math.max(1, Math.min(100, options?.limit || 10));
    const skip = (page - 1) * limit;

    const qb = repo
      .createQueryBuilder('c')
      .leftJoinAndSelect('c.lugar', 'l')
      .leftJoinAndSelect('c.convocatoriaProtocolos', 'cp')
      .orderBy('c.fechaReunion', 'DESC', 'NULLS LAST')
      .skip(skip)
      .take(limit);

    if (options?.status) {
      qb.andWhere('c.estado = :status', { status: options.status });
    }

    const [orms, total] = await qb.getManyAndCount();
    const items: MeetingSummaryEntity[] = orms.map((orm) => ({
      id: orm.id,
      meetingNumber: orm.numeroConvocatoria,
      academicYear: orm.anioLectivo ?? null,
      sessionType: orm.tipoSession,
      meetingDate: toSafeDate(orm.fechaReunion),
      evalSubmissionDeadline: toSafeDate(orm.fechaEntregaEvaluacion),
      status: orm.estado,
      place: orm.lugar ? this.mapPlace(orm.lugar) : null,
      protocolCount: this.contarItems(
        orm.convocatoriaProtocolos,
        ConvocatoriaItemTipo.PROTOCOLO,
      ),
      informesCount: this.contarItems(
        orm.convocatoriaProtocolos,
        ConvocatoriaItemTipo.INFORME_SEGUIMIENTO,
      ),
    }));
    return { items, total, page, limit };
  }

  async findNextMeeting(): Promise<NextMeetingEntity | null> {
    const rows = await this.dataSource.query<NextMeetingRow[]>(
      NEXT_MEETING_SQL,
      [
        ConvocatoriaStatus.PROGRAMADA,
        ConvocatoriaStatus.EN_CURSO,
        ENTREGA_EVALUACION_ZONA_HORARIA,
        ConvocatoriaItemTipo.PROTOCOLO,
        ConvocatoriaItemTipo.INFORME_SEGUIMIENTO,
      ],
    );
    const row = rows[0];
    if (!row) return null;
    return {
      id: row.id,
      meetingNumber: row.meetingNumber,
      sessionType: row.sessionType,
      meetingDate: new Date(row.meetingDate),
      place: row.placeId
        ? {
            id: row.placeId,
            name: row.placeName,
            address: row.placeAddress,
            isVirtual: row.placeIsVirtual === true,
            meetingLink: row.placeLink,
          }
        : null,
      protocolCount: Number(row.protocolCount),
      informesCount: Number(row.informesCount),
    };
  }

  async findPendingProtocols(): Promise<PendingProtocolEntity[]> {
    const protocolRepo = this.dataSource.getRepository(ProtocolOrmEntity);
    const protocols = await protocolRepo
      .createQueryBuilder('p')
      .innerJoinAndSelect('p.activeVersion', 'av')
      .innerJoinAndSelect('av.reception', 'r')
      .leftJoinAndSelect('p.studyType', 'st')
      .leftJoinAndSelect('p.principalInvestigator', 'pi')
      .where('r.statusId = :receptionStatus', { receptionStatus: 10 })
      .andWhere(
        '(p.statusId NOT IN (:...resolvedStatuses) OR p.statusId IS NULL)',
        {
          resolvedStatuses: [ProtocolStatus.APROBADO, ProtocolStatus.RECHAZADO],
        },
      )
      // RF-12.7 c.2 (TSK-002-N57): solo con el plazo de evaluación vencido
      .andWhere(
        `av.id IN (SELECT rd.version_id FROM (${VERSION_REVIEW_DEADLINE_SQL}) rd WHERE ${REVIEW_DEADLINE_EXPIRED_SQL})`,
      )
      .getMany();

    type ProtocolWithVersion = ProtocolOrmEntity & {
      activeVersion: ProtocolVersionOrmEntity;
    };
    const withVersion = protocols.filter(
      (p): p is ProtocolWithVersion => p.activeVersion != null,
    );
    const evaluators = groupEvaluatorsByProtocol(
      await this.findAssignedEvaluatorsForVersions(
        withVersion.map((p) => p.activeVersion.id),
        [AssignmentStatus.ASSIGNED, AssignmentStatus.COMPLETED],
      ),
    );
    const mapped = withVersion.map((p) => {
      const deadline = toSafeDate(
        p.responseDeadline || p.receptionDate || p.createdAt,
      );
      return {
        protocolId: p.id,
        versionId: p.activeVersion.id,
        versionNumber: p.activeVersion.versionNumber ?? null,
        ceishCode: p.ceishCode ?? null,
        title: p.title ?? null,
        studyType: p.studyType?.name ?? null,
        investigatorName: p.principalInvestigator?.fullName ?? null,
        receptionDate: toSafeDate(p.receptionDate),
        deadline,
        evaluators: evaluators.get(p.id) ?? [],
        // RF-09.6: estado guardado; las propuestas ya están archivadas (RF-12.2e).
        riskDiscrepancy: p.statusId === +ProtocolStatus.DISCREPANCIA_RIESGO,
      };
    });

    mapped.sort((a, b) => {
      const ta = a.deadline?.getTime() ?? 0;
      const tb = b.deadline?.getTime() ?? 0;
      return ta - tb;
    });

    return mapped;
  }

  async findAllPlaces(
    options?: FindPlacesOptions,
  ): Promise<MeetingPlaceFullModel[]> {
    const repo = this.dataSource.getRepository(LugarOrmEntity);
    const where = options?.includeInactive ? {} : { activo: true };
    const places = await repo.find({ where, order: { nombre: 'ASC' } });
    return places.map((p) => this.mapPlaceFull(p));
  }

  async findPlaceById(id: string): Promise<MeetingPlaceFullModel | null> {
    const repo = this.dataSource.getRepository(LugarOrmEntity);
    const place = await repo.findOne({ where: { id } });
    return place ? this.mapPlaceFull(place) : null;
  }

  async createPlace(data: {
    nombre: string;
    direccion?: string;
    esVirtual?: boolean;
    enlaceReunion?: string;
    activo?: boolean;
  }): Promise<MeetingPlaceFullModel> {
    const repo = this.dataSource.getRepository(LugarOrmEntity);
    const existing = await repo.findOne({ where: { nombre: data.nombre } });
    if (existing) {
      throw new ConflictException(
        `Lugar con el nombre '${data.nombre}' ya existe.`,
      );
    }
    const place = repo.create({
      nombre: data.nombre,
      direccion: data.direccion,
      esVirtual: data.esVirtual ?? false,
      enlaceReunion: data.enlaceReunion,
      activo: data.activo ?? true,
    });
    return this.mapPlaceFull(await repo.save(place));
  }

  async updatePlace(
    id: string,
    data: {
      nombre?: string;
      direccion?: string;
      esVirtual?: boolean;
      enlaceReunion?: string;
      activo?: boolean;
    },
  ): Promise<MeetingPlaceFullModel> {
    const repo = this.dataSource.getRepository(LugarOrmEntity);
    const place = await repo.findOne({ where: { id } });
    if (!place) {
      throw new NotFoundException(`Lugar con ID ${id} no encontrado.`);
    }
    if (data.nombre && data.nombre !== place.nombre) {
      const existing = await repo.findOne({ where: { nombre: data.nombre } });
      if (existing) {
        throw new ConflictException(
          `Lugar con el nombre '${data.nombre}' ya existe.`,
        );
      }
      place.nombre = data.nombre;
    }
    if (data.direccion !== undefined) place.direccion = data.direccion;
    if (data.esVirtual !== undefined) place.esVirtual = data.esVirtual;
    if (data.enlaceReunion !== undefined)
      place.enlaceReunion = data.enlaceReunion;
    if (data.activo !== undefined) place.activo = data.activo;
    return this.mapPlaceFull(await repo.save(place));
  }

  async deletePlace(id: string): Promise<void> {
    const repo = this.dataSource.getRepository(LugarOrmEntity);
    const place = await repo.findOne({ where: { id } });
    if (!place) {
      throw new NotFoundException(`Lugar con ID ${id} no encontrado.`);
    }
    place.activo = false;
    await repo.save(place);
  }

  async findAssignedEvaluatorsForVersions(
    versionIds: number[],
    statuses: readonly AssignmentStatus[] = [AssignmentStatus.ASSIGNED],
  ): Promise<AssignedEvaluatorInfo[]> {
    if (!versionIds.length) return [];
    const rows: Array<{
      assignment_id: number;
      evaluator_id: number;
      protocol_id: number;
      evaluator_email: string | null;
      evaluator_full_name: string | null;
      protocol_code: string | null;
      evaluator_profile: string | null;
      is_assigned_for_annex10: boolean;
    }> = await this.dataSource.query(
      `SELECT
         ae.id                      AS assignment_id,
         ae.evaluador_id            AS evaluator_id,
         vp.protocolo_id            AS protocol_id,
         u.email_institucional      AS evaluator_email,
         u.nombres_completos        AS evaluator_full_name,
         p.codigo_ceish             AS protocol_code,
         pe.nombre                  AS evaluator_profile,
         ae.es_asignado_anexo_10    AS is_assigned_for_annex10
       FROM evaluacion.asignaciones_evaluacion ae
       JOIN public.versiones_protocolo vp  ON vp.id = ae.version_id
       JOIN public.protocolos p            ON p.id  = vp.protocolo_id
       LEFT JOIN catalogos.usuarios u      ON u.id  = ae.evaluador_id
       LEFT JOIN catalogos.perfiles_evaluador pe ON pe.id = ae.perfil_id
       WHERE ae.version_id = ANY($1)
         AND ae.estado_id  = ANY($2::int[])`,
      [versionIds, statuses],
    );
    return rows.map((r) => ({
      assignmentId: r.assignment_id,
      evaluatorId: r.evaluator_id,
      protocolId: r.protocol_id,
      evaluatorEmail: r.evaluator_email,
      evaluatorFullName: r.evaluator_full_name,
      protocolCode: r.protocol_code,
      evaluatorProfile: r.evaluator_profile ?? '',
      isAssignedForAnnex10: r.is_assigned_for_annex10,
    }));
  }

  /**
   * TSK-016-SG08b: pre-valida elegibilidad de los informes antes de crear la convocatoria.
   * Solo lectura previa; la transacción atómica hace la validación definitiva con FOR UPDATE.
   */
  async findFollowUpReportsForScheduling(
    reportIds: number[],
  ): Promise<FollowUpReportSchedulingInfo[]> {
    if (!reportIds.length) return [];
    const rows = await this.dataSource.query<
      Array<{
        id: number;
        protocolo_id: number;
        tipo_hito: string;
        pronunciamiento: string | null;
        estado: string;
        already_scheduled: boolean;
      }>
    >(
      `SELECT
         ie.id,
         ie.protocolo_id,
         ae.tipo_hito,
         ie.pronunciamiento,
         ae.estado,
         EXISTS (
           SELECT 1
             FROM evaluacion.convocatoria_protocolos cp2
             JOIN evaluacion.convocatorias c2 ON c2.id = cp2.convocatoria_id
            WHERE c2.estado <> $2
              AND cp2.informe_entregado_id = ie.id
         ) AS already_scheduled
       FROM seguimiento.informes_entregados ie
       JOIN seguimiento.agenda_entregables ae ON ae.id = ie.agenda_entregable_id
      WHERE ie.id = ANY($1)`,
      [reportIds, ConvocatoriaStatus.CANCELADA],
    );

    const found = new Map(rows.map((r) => [r.id, r]));
    return reportIds.map((id): FollowUpReportSchedulingInfo => {
      const row = found.get(id);
      if (!row) {
        return {
          id,
          protocoloId: 0,
          tipoHito: TipoHitoSeguimiento.INFORME_AVANCE,
          isEligible: false,
          reason: 'NOT_FOUND',
        };
      }
      if (row.pronunciamiento !== null || row.estado !== 'PRESENTADO') {
        return {
          id,
          protocoloId: row.protocolo_id,
          tipoHito: row.tipo_hito as TipoHitoSeguimiento,
          isEligible: false,
          reason: 'NO_PRESENTADO',
        };
      }
      if (row.already_scheduled) {
        return {
          id,
          protocoloId: row.protocolo_id,
          tipoHito: row.tipo_hito as TipoHitoSeguimiento,
          isEligible: false,
          reason: 'YA_AGENDADO',
        };
      }
      return {
        id,
        protocoloId: row.protocolo_id,
        tipoHito: row.tipo_hito as TipoHitoSeguimiento,
        isEligible: true,
      };
    });
  }

  /**
   * TSK-016-SG08c: evaluadores de la versión de la carta vigente APROBADO_DEFINITIVO (la más
   * reciente) del protocolo de cada informe, con asignación en 6 o 7. DISTINCT ON por
   * (informe, evaluador): el perfil sale de la asignación de id mayor.
   */
  async findFollowUpReviewerSources(
    reportIds: number[],
  ): Promise<FollowUpReviewerSource[]> {
    if (!reportIds.length) return [];
    const rows = await this.dataSource.query<
      Array<{
        informe_id: number;
        evaluador_id: number;
        perfil_id: number | null;
      }>
    >(
      `SELECT DISTINCT ON (ie.id, a.evaluador_id)
              ie.id AS informe_id,
              a.evaluador_id,
              a.perfil_id
         FROM seguimiento.informes_entregados ie
         JOIN LATERAL (
           SELECT cf.version_id
             FROM resolucion.cartas_firmadas cf
            WHERE cf.protocolo_id = ie.protocolo_id
              AND cf.vigente = true
              AND cf.resultado = 'APROBADO_DEFINITIVO'
            ORDER BY cf.subido_en DESC
            LIMIT 1
         ) carta ON true
         JOIN evaluacion.asignaciones_evaluacion a
           ON a.version_id = carta.version_id
          AND a.estado_id IN ($2, $3)
        WHERE ie.id = ANY($1)
        ORDER BY ie.id, a.evaluador_id, a.id DESC`,
      [reportIds, AssignmentStatus.ASSIGNED, AssignmentStatus.COMPLETED],
    );
    return rows.map((r) => ({
      informeEntregadoId: Number(r.informe_id),
      evaluatorId: Number(r.evaluador_id),
      profileId: r.perfil_id === null ? null : Number(r.perfil_id),
    }));
  }

  /** TSK-016-SG08b: informes en estado PRESENTADO sin pronunciamiento y no agendados. */
  async findPendingFollowUpReports(): Promise<PendingFollowUpReportEntity[]> {
    const rows = await this.dataSource.query<
      Array<{
        informe_entregado_id: number;
        ceish_code: string | null;
        title: string | null;
        tipo_hito: string;
        numero_secuencia: number;
        fecha_entrega: Date | string | null;
        investigator_name: string | null;
      }>
    >(
      `SELECT
         ie.id                       AS informe_entregado_id,
         p.codigo_ceish              AS ceish_code,
         p.titulo                    AS title,
         ae.tipo_hito                AS tipo_hito,
         ae.numero_secuencia         AS numero_secuencia,
         ie.fecha_entrega            AS fecha_entrega,
         u.nombres_completos         AS investigator_name
       FROM seguimiento.informes_entregados ie
       JOIN seguimiento.agenda_entregables ae ON ae.id = ie.agenda_entregable_id
       JOIN public.protocolos p               ON p.id  = ie.protocolo_id
       LEFT JOIN catalogos.usuarios u         ON u.id  = p.investigador_principal_id
      WHERE ae.estado = $1
        AND ie.pronunciamiento IS NULL
        AND NOT EXISTS (
          SELECT 1
            FROM evaluacion.convocatoria_protocolos cp
            JOIN evaluacion.convocatorias c ON c.id = cp.convocatoria_id
           WHERE c.estado <> $2
             AND cp.informe_entregado_id = ie.id
        )
      ORDER BY ie.fecha_entrega ASC NULLS LAST`,
      [EstadoHitoSeguimiento.PRESENTADO, ConvocatoriaStatus.CANCELADA],
    );
    return rows.map((r) => ({
      informeEntregadoId: r.informe_entregado_id,
      ceishCode: r.ceish_code,
      title: r.title,
      tipoHito: r.tipo_hito,
      numeroSecuencia: r.numero_secuencia,
      fechaEntrega: toSafeDate(r.fecha_entrega as Date | null),
      investigatorName: r.investigator_name,
    }));
  }

  /**
   * TSK-016-SG14b (v1.7.57, decisión 136): solicitudes de renovación SOLICITADA o APLAZADA de
   * protocolos no eliminados, con la fecha efectiva de vencimiento (decisión 135).
   */
  async findPendingRenewalRequests(): Promise<PendingRenewalRequestEntity[]> {
    const rows = await this.dataSource.query<
      Array<{
        solicitud_id: number;
        protocolo_id: number;
        ceish_code: string | null;
        title: string | null;
        investigator_name: string | null;
        estado: string;
        fecha_solicitud: Date | string | null;
        fecha_vencimiento_aprobacion: string;
        fecha_vencimiento_efectiva: string;
      }>
    >(
      `SELECT sr.id::int                    AS solicitud_id,
              sr.protocolo_id               AS protocolo_id,
              p.codigo_ceish                AS ceish_code,
              p.titulo                      AS title,
              u.nombres_completos           AS investigator_name,
              sr.estado                     AS estado,
              sr.fecha_solicitud            AS fecha_solicitud,
              to_char(sr.fecha_vencimiento_aprobacion, 'YYYY-MM-DD') AS fecha_vencimiento_aprobacion,
              to_char(${SQL_FECHA_VENCIMIENTO_EFECTIVA}, 'YYYY-MM-DD') AS fecha_vencimiento_efectiva
         FROM seguimiento.solicitudes_renovacion sr
         JOIN public.protocolos p       ON p.id = sr.protocolo_id AND p.eliminado_en IS NULL
         LEFT JOIN catalogos.usuarios u ON u.id = p.investigador_principal_id
        WHERE sr.estado = ANY($1::text[])
        ORDER BY fecha_vencimiento_efectiva ASC, sr.id ASC`,
      [ESTADOS_SOLICITUD_AGENDABLES],
    );
    return rows.map((r) => ({
      solicitudRenovacionId: Number(r.solicitud_id),
      protocolId: Number(r.protocolo_id),
      ceishCode: r.ceish_code,
      title: r.title,
      investigatorName: r.investigator_name,
      estado: r.estado,
      fechaSolicitud: toSafeDate(r.fecha_solicitud as Date | null),
      fechaVencimientoAprobacion: r.fecha_vencimiento_aprobacion,
      fechaVencimientoEfectiva: r.fecha_vencimiento_efectiva,
    }));
  }

  /**
   * TSK-016-SG14b (v1.7.57, decisiones 134, 135 y 137): agenda cada solicitud de renovación en la
   * convocatoria, dentro de la transacción de `saveMeetingWithAtomicNumber`. Por solicitud:
   * `SELECT … FOR UPDATE`; 404 si no existe; 409 si no está SOLICITADA o APLAZADA, si el protocolo
   * tiene informes de inicio o avance VENCIDO (RF-16.2, misma regla que RF-16.1) o si la sesión es
   * posterior a la fecha efectiva de vencimiento. Inserta el ítem SOLICITUD_RENOVACION con
   * `solicitud_renovacion_id` y pasa la solicitud a EN_PLENO vinculándola al ítem.
   * `fecha_plazo_normativo` (NOT NULL) recibe la fecha de entrega de la sesión, igual que los
   * ítems INFORME_SEGUIMIENTO de la misma Sección III.
   */
  private async scheduleRenewalRequests(
    queryRunner: QueryRunner,
    solicitudIds: number[],
    convocatoriaId: string,
    fechaSesion: string,
    evalSubmissionDeadline: Date,
    primerOrden: number,
  ): Promise<void> {
    let order = primerOrden;
    for (const solicitudId of solicitudIds) {
      const [solicitud] = (await queryRunner.query(
        `SELECT sr.id::text AS id,
                sr.protocolo_id,
                sr.estado,
                to_char(${SQL_FECHA_VENCIMIENTO_EFECTIVA}, 'YYYY-MM-DD') AS fecha_efectiva
           FROM seguimiento.solicitudes_renovacion sr
          WHERE sr.id = $1
            FOR UPDATE OF sr`,
        [solicitudId],
      )) as Array<{
        id: string;
        protocolo_id: number;
        estado: string;
        fecha_efectiva: string;
      }>;
      if (!solicitud) {
        throw new NotFoundException(
          `SOLICITUD_RENOVACION_NO_ENCONTRADA: La solicitud de renovación con ID ${solicitudId} no fue encontrada.`,
        );
      }
      if (
        !ESTADOS_SOLICITUD_AGENDABLES.includes(
          solicitud.estado as EstadoSolicitudRenovacion,
        )
      ) {
        throw new ConflictException(
          `SOLICITUD_RENOVACION_NO_AGENDABLE: La solicitud de renovación con ID ${solicitudId} está en estado ${solicitud.estado}; solo se agendan solicitudes SOLICITADA o APLAZADA.`,
        );
      }
      const vencidos = (await queryRunner.query(
        `SELECT 1
           FROM seguimiento.agenda_entregables
          WHERE protocolo_id = $1
            AND estado = $2
            AND tipo_hito = ANY($3::text[])
          LIMIT 1`,
        [
          solicitud.protocolo_id,
          EstadoHitoSeguimiento.VENCIDO,
          HITOS_INFORMES_AL_DIA,
        ],
      )) as unknown[];
      if (vencidos.length > 0) {
        throw new ConflictException(
          `SOLICITUD_RENOVACION_INFORMES_VENCIDOS: El protocolo de la solicitud de renovación con ID ${solicitudId} tiene informes de seguimiento vencidos; no se puede agendar.`,
        );
      }
      if (fechaSesion > solicitud.fecha_efectiva) {
        throw new ConflictException(
          `SESION_POSTERIOR_AL_VENCIMIENTO: La sesión del ${toDayMonthYear(fechaSesion)} es posterior al vencimiento del aval (${toDayMonthYear(solicitud.fecha_efectiva)}) de la solicitud de renovación con ID ${solicitudId}; elija una fecha de sesión anterior.`,
        );
      }

      const cp = new ConvocatoriaProtocoloOrmEntity();
      cp.convocatoriaId = convocatoriaId;
      cp.itemTipo = ConvocatoriaItemTipo.SOLICITUD_RENOVACION;
      cp.protocoloId = Number(solicitud.protocolo_id);
      cp.solicitudRenovacionId = solicitud.id;
      cp.fechaPlazoNormativo = evalSubmissionDeadline;
      cp.orden = order++;
      const savedCp = await queryRunner.manager.save(
        ConvocatoriaProtocoloOrmEntity,
        cp,
      );

      await queryRunner.query(
        `UPDATE seguimiento.solicitudes_renovacion
            SET estado = $2,
                convocatoria_id = $3,
                convocatoria_protocolo_id = $4,
                updated_at = NOW()
          WHERE id = $1`,
        [
          solicitud.id,
          EstadoSolicitudRenovacion.EN_PLENO,
          convocatoriaId,
          savedCp.id,
        ],
      );
    }
  }
}
