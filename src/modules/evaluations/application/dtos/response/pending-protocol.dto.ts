import { ApiProperty } from '@nestjs/swagger';
import { EvaluatorProfile } from '../../../../../shared/enums/evaluator-enums';

export class PendingProtocolListResponseDto {
  @ApiProperty({ example: 200 })
  statusCode!: number;

  @ApiProperty({ example: 'Protocolos pendientes obtenidos exitosamente' })
  message!: string;

  @ApiProperty({ type: () => [PendingProtocolDto] })
  data!: PendingProtocolDto[];
}

/** TSK-009-N29 (RF-09.6) */
export class PendingProtocolEvaluatorDto {
  @ApiProperty({ example: 12 })
  evaluatorId!: number;

  @ApiProperty({ example: 'Nombre Apellido' })
  fullName!: string;

  @ApiProperty({ enum: EvaluatorProfile, nullable: true })
  profile!: EvaluatorProfile | null;
}

export class PendingProtocolDto {
  @ApiProperty({ example: 42 })
  protocolId!: number;

  @ApiProperty({ example: 137 })
  versionId!: number;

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

  @ApiProperty({ example: '2026-09-15T00:00:00.000Z', nullable: true })
  receptionDate!: string | null;

  @ApiProperty({ example: '2026-10-15T00:00:00.000Z', nullable: true })
  deadline!: string | null;

  @ApiProperty({
    type: () => [PendingProtocolEvaluatorDto],
    description:
      'Evaluadores de la versión con asignación ASIGNADO o COMPLETADO, uno por persona.',
  })
  evaluators!: PendingProtocolEvaluatorDto[];

  @ApiProperty({
    example: false,
    description:
      'true si el protocolo está en DISCREPANCIA_RIESGO; false no indica que esté listo para decidir.',
  })
  riskDiscrepancy!: boolean;
}

/** TSK-016-SG08b */
export class PendingFollowUpReportDto {
  @ApiProperty({ example: 7 })
  informeEntregadoId!: number;

  @ApiProperty({ example: 'CEISH-042-2026', nullable: true })
  ceishCode!: string | null;

  @ApiProperty({ example: 'Estudio clínico fase II', nullable: true })
  title!: string | null;

  @ApiProperty({ example: 'INFORME_AVANCE' })
  tipoHito!: string;

  @ApiProperty({ example: 2 })
  numeroSecuencia!: number;

  @ApiProperty({ example: '2026-11-15T00:00:00.000Z', nullable: true })
  fechaEntrega!: string | null;

  @ApiProperty({ example: 'Juan Pérez Torres', nullable: true })
  investigatorName!: string | null;
}

export class PendingFollowUpReportListResponseDto {
  @ApiProperty({ example: 200 })
  statusCode!: number;

  @ApiProperty({
    example: 'Informes de seguimiento pendientes obtenidos exitosamente',
  })
  message!: string;

  @ApiProperty({ type: () => [PendingFollowUpReportDto] })
  data!: PendingFollowUpReportDto[];
}

/** TSK-016-SG14b (v1.7.57, decisión 136) */
export class PendingRenewalRequestDto {
  @ApiProperty({ example: 12 })
  solicitudRenovacionId!: number;

  @ApiProperty({ example: 42 })
  protocolId!: number;

  @ApiProperty({ example: 'CEISH-042-2026', nullable: true })
  ceishCode!: string | null;

  @ApiProperty({ example: 'Estudio clínico fase II', nullable: true })
  title!: string | null;

  @ApiProperty({ example: 'Juan Pérez Torres', nullable: true })
  investigatorName!: string | null;

  @ApiProperty({ example: 'SOLICITADA', enum: ['SOLICITADA', 'APLAZADA'] })
  estado!: string;

  @ApiProperty({ example: '2026-11-15T14:00:00.000Z', nullable: true })
  fechaSolicitud!: string | null;

  @ApiProperty({ example: '2027-01-20' })
  fechaVencimientoAprobacion!: string;

  @ApiProperty({
    example: '2027-02-04',
    description:
      'La mayor entre fechaVencimientoAprobacion y el fin de sus prórrogas.',
  })
  fechaVencimientoEfectiva!: string;
}

export class PendingRenewalRequestListResponseDto {
  @ApiProperty({ example: 200 })
  statusCode!: number;

  @ApiProperty({
    example: 'Solicitudes de renovación pendientes obtenidas exitosamente',
  })
  message!: string;

  @ApiProperty({ type: () => [PendingRenewalRequestDto] })
  data!: PendingRenewalRequestDto[];
}
