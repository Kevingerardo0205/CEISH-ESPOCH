import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

/**
 * Cuerpo de las prórrogas de la Secretaría: hitos de seguimiento (SG11) y, reutilizado por
 * TSK-016-SG14b (v1.7.57, decisión 139), la prórroga de vencimiento de una renovación aplazada.
 */
export class GrantDeliverableExtensionDto {
  @ApiPropertyOptional({
    description:
      'Días calendario de prórroga. Si se omite, usa el parámetro del sistema plazo_prorroga_hito_dias (hitos) o plazo_prorroga_renovacion_dias (renovación aplazada).',
    minimum: 1,
    maximum: 90,
  })
  @IsOptional()
  @IsInt({ message: 'dias debe ser un número entero.' })
  @Min(1, { message: 'dias debe ser al menos 1.' })
  @Max(90, { message: 'dias no puede superar 90.' })
  dias?: number;

  @ApiPropertyOptional({
    description: 'Motivo de la prórroga.',
    maxLength: 1000,
  })
  @IsOptional()
  @IsString({ message: 'motivo debe ser una cadena de texto.' })
  @MaxLength(1000, { message: 'motivo no puede superar 1000 caracteres.' })
  motivo?: string;
}
