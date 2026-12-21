import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class GrantDeliverableExtensionDto {
  @ApiPropertyOptional({
    description:
      'Días calendario de prórroga. Si se omite, usa el parámetro del sistema plazo_prorroga_hito_dias.',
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
