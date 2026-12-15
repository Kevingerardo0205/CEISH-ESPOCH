import {
  IsEnum,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { PronunciamientoInformeSeguimiento } from '../../../follow-up/domain/agenda-entregable.enums';

const MAX_CLAVE = 500;

/**
 * TSK-016-SG08d — spec-003 RF-15.2 (v1.7.38). POST …/follow-up-assignments/:id/upload-url: sin
 * campos. El ValidationPipe global (`forbidNonWhitelisted`) responde 400 si llega una propiedad.
 */
export class RequestFollowUpReviewUploadDto {}

/**
 * POST …/follow-up-assignments/:id/submit: la clave la emite upload-url. Las observaciones son
 * obligatorias con OBSERVADO o CIERRE_DEFINITIVO; lo comprueba el caso de uso.
 */
export class SubmitFollowUpReviewDto {
  @IsString({ message: 'La clave del archivo debe ser texto.' })
  @MinLength(1, { message: 'La clave del archivo es obligatoria.' })
  @MaxLength(MAX_CLAVE, {
    message: `La clave del archivo no puede superar ${MAX_CLAVE} caracteres.`,
  })
  claveArchivo!: string;

  @IsEnum(PronunciamientoInformeSeguimiento, {
    message:
      'La recomendación debe ser APROBADO, OBSERVADO o CIERRE_DEFINITIVO.',
  })
  recomendacion!: PronunciamientoInformeSeguimiento;

  @IsOptional()
  @IsString({ message: 'Las observaciones deben ser texto.' })
  observaciones?: string;
}
