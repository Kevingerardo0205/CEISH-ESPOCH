import {
  IsEnum,
  IsString,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';

/**
 * TSK-016-SG14 — spec-003 RF-16.3 (v1.7.54, decisión 127).
 * Pronunciamiento del pleno sobre una solicitud de renovación. Solo APROBADO o RECHAZADO;
 * OBSERVADO y CIERRE_DEFINITIVO no aplican. `motivo` es obligatorio cuando el pronunciamiento
 * es RECHAZADO; con APROBADO se ignora.
 */
export enum PronunciamientoSolicitudRenovacion {
  APROBADO = 'APROBADO',
  RECHAZADO = 'RECHAZADO',
}

const MAX_MOTIVO = 2000;

export class ProcessRenewalVerdictDto {
  @IsEnum(PronunciamientoSolicitudRenovacion, {
    message: 'El pronunciamiento debe ser APROBADO o RECHAZADO.',
  })
  pronunciamiento!: PronunciamientoSolicitudRenovacion;

  @ValidateIf(
    (dto: ProcessRenewalVerdictDto) =>
      dto.pronunciamiento === PronunciamientoSolicitudRenovacion.RECHAZADO ||
      dto.motivo !== undefined,
  )
  @IsString({ message: 'El motivo debe ser texto.' })
  @MinLength(1, {
    message: 'El motivo es obligatorio cuando el pronunciamiento es RECHAZADO.',
  })
  @MaxLength(MAX_MOTIVO, {
    message: `El motivo no puede superar ${MAX_MOTIVO} caracteres.`,
  })
  motivo?: string;
}
