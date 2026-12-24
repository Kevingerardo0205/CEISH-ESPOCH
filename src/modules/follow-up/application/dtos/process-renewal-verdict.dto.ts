import {
  IsEnum,
  IsString,
  MaxLength,
  MinLength,
  ValidateIf,
  type ValidationArguments,
} from 'class-validator';

/**
 * TSK-016-SG14 — spec-003 RF-16.3 (v1.7.54, decisión 127).
 * Pronunciamiento del pleno sobre una solicitud de renovación. APROBADO, RECHAZADO o (TSK-016-SG14b,
 * v1.7.57 decisión 138) APLAZADO; OBSERVADO y CIERRE_DEFINITIVO no aplican. `motivo` es obligatorio
 * cuando el pronunciamiento es RECHAZADO o APLAZADO; con APROBADO se ignora.
 */
export enum PronunciamientoSolicitudRenovacion {
  APROBADO = 'APROBADO',
  RECHAZADO = 'RECHAZADO',
  APLAZADO = 'APLAZADO',
}

const MAX_MOTIVO = 2000;

/** Pronunciamientos que exigen motivo. */
export const PRONUNCIAMIENTOS_CON_MOTIVO: readonly PronunciamientoSolicitudRenovacion[] =
  [
    PronunciamientoSolicitudRenovacion.RECHAZADO,
    PronunciamientoSolicitudRenovacion.APLAZADO,
  ];

function mensajeMotivoObligatorio(args: ValidationArguments): string {
  const dto = args.object as ProcessRenewalVerdictDto;
  return `El motivo es obligatorio cuando el pronunciamiento es ${
    dto.pronunciamiento === PronunciamientoSolicitudRenovacion.APLAZADO
      ? 'APLAZADO'
      : 'RECHAZADO'
  }.`;
}

export class ProcessRenewalVerdictDto {
  @IsEnum(PronunciamientoSolicitudRenovacion, {
    message: 'El pronunciamiento debe ser APROBADO, RECHAZADO o APLAZADO.',
  })
  pronunciamiento!: PronunciamientoSolicitudRenovacion;

  @ValidateIf(
    (dto: ProcessRenewalVerdictDto) =>
      PRONUNCIAMIENTOS_CON_MOTIVO.includes(dto.pronunciamiento) ||
      dto.motivo !== undefined,
  )
  @IsString({ message: 'El motivo debe ser texto.' })
  @MinLength(1, { message: mensajeMotivoObligatorio })
  @MaxLength(MAX_MOTIVO, {
    message: `El motivo no puede superar ${MAX_MOTIVO} caracteres.`,
  })
  motivo?: string;
}
