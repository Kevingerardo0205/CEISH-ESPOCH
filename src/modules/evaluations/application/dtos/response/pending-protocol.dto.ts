import { ApiProperty } from '@nestjs/swagger';

export class PendingProtocolListResponseDto {
  @ApiProperty({ example: 200 })
  statusCode!: number;

  @ApiProperty({ example: 'Protocolos pendientes obtenidos exitosamente' })
  message!: string;

  @ApiProperty({ type: () => [PendingProtocolDto] })
  data!: PendingProtocolDto[];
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
