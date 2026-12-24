import { ApiProperty } from '@nestjs/swagger';
import { MeetingSummaryDto } from './meeting-summary.dto';

/** TSK-016-SG08e (decisión 63): recomendaciones entregadas por los revisores del informe. */
export class RecomendacionesResumenDto {
  @ApiProperty({ example: 1 })
  APROBADO!: number;

  @ApiProperty({ example: 0 })
  OBSERVADO!: number;

  @ApiProperty({ example: 0 })
  CIERRE_DEFINITIVO!: number;
}

/** TSK-016-SG08e (decisión 63): revisiones del informe en esta convocatoria. */
export class RevisionesResumenDto {
  @ApiProperty({ example: 2 })
  total!: number;

  @ApiProperty({ example: 1, description: 'Asignaciones en 7 (COMPLETADO).' })
  entregadas!: number;

  @ApiProperty({ type: RecomendacionesResumenDto })
  recomendaciones!: RecomendacionesResumenDto;
}

export class AgendaProtocolDto {
  /** TSK-016-SG09b */
  @ApiProperty({
    format: 'uuid',
    description:
      'Id del ítem en la convocatoria; lo pide el PATCH del pronunciamiento (RF-15.3).',
  })
  convocatoriaProtocoloId!: string;

  @ApiProperty({ example: 1 })
  order!: number;

  @ApiProperty({ example: 42, nullable: true })
  protocolId!: number | null;

  @ApiProperty({ example: 137, nullable: true })
  versionId!: number | null;

  @ApiProperty({ example: 2, nullable: true })
  versionNumber!: number | null;

  @ApiProperty({ example: 'CEISH-042-2026', nullable: true })
  ceishCode!: string | null;

  @ApiProperty({ example: 'Estudio clínico fase II', nullable: true })
  title!: string | null;

  @ApiProperty({ example: 'Ensayo clínico', nullable: true })
  studyType!: string | null;

  @ApiProperty({ example: 'Juan Pérez Torres', nullable: true })
  investigatorName!: string | null;

  @ApiProperty({ example: '2026-11-01T00:00:00.000Z', nullable: true })
  normativeDeadline!: string | null;

  /** TSK-016-SG08b */
  @ApiProperty({ example: 'PROTOCOLO', nullable: true })
  itemTipo!: string | null;

  @ApiProperty({ example: 7, nullable: true })
  informeEntregadoId!: number | null;

  /**
   * TSK-016-SG14 (v1.7.56, decisión 133): id de seguimiento.solicitudes_renovacion de un ítem
   * SOLICITUD_RENOVACION; null para PROTOCOLO e INFORME_SEGUIMIENTO.
   */
  @ApiProperty({ example: 3, nullable: true })
  solicitudRenovacionId!: number | null;

  @ApiProperty({ example: 'INFORME_AVANCE', nullable: true })
  tipoHito!: string | null;

  @ApiProperty({ example: 2, nullable: true })
  numeroSecuencia!: number | null;

  @ApiProperty({ example: 'INFORME_AVANCE', nullable: true })
  tipoPuntoAgenda!: string | null;

  /** TSK-016-SG09c (decisión 85): null para PROTOCOLO o sin pronunciamiento. */
  @ApiProperty({ example: 'APROBADO', nullable: true })
  pronunciamiento!: string | null;

  /** TSK-016-SG09c (decisión 85): null para PROTOCOLO o sin pronunciamiento. */
  @ApiProperty({ example: '2026-12-17T15:00:00.000Z', nullable: true })
  fechaPronunciamiento!: string | null;

  /** TSK-016-SG09c (decisión 85): null para PROTOCOLO o sin observaciones. */
  @ApiProperty({
    example: 'Se requiere corrección del formulario de consentimiento.',
    nullable: true,
  })
  observacionesPleno!: string | null;

  @ApiProperty({
    type: RevisionesResumenDto,
    nullable: true,
    description:
      'Solo ítems INFORME_SEGUIMIENTO y lectores con EVALUACION_INFORMES; en otro caso null.',
  })
  revisionesResumen!: RevisionesResumenDto | null;
}

export class MeetingDetailDto extends MeetingSummaryDto {
  @ApiProperty({ type: [AgendaProtocolDto] })
  protocols!: AgendaProtocolDto[];
}

/** Wrapper de envelope para @ApiOkResponse en GET /meetings/:id */
export class MeetingDetailResponseDto {
  @ApiProperty({ example: 200 })
  statusCode!: number;

  @ApiProperty({ example: 'Convocatoria obtenida exitosamente' })
  message!: string;

  @ApiProperty({ type: MeetingDetailDto })
  data!: MeetingDetailDto;
}
