import { IsEnum, IsOptional, IsString } from 'class-validator';
import { PronunciamientoInformeSeguimiento } from '../../domain/agenda-entregable.enums';

/**
 * TSK-016-SG09 — spec-003 RF-15.3 (v1.7.44).
 * PATCH …/meetings/:convocatoriaId/informes/:convocatoriaProtocoloId/pronunciamiento.
 */
export class RecordDeliverableVerdictDto {
  @IsEnum(PronunciamientoInformeSeguimiento, {
    message:
      'El pronunciamiento debe ser APROBADO, OBSERVADO o CIERRE_DEFINITIVO.',
  })
  pronunciamiento!: PronunciamientoInformeSeguimiento;

  @IsOptional()
  @IsString({ message: 'Las observaciones deben ser texto.' })
  observaciones?: string;
}
