import { IsInt } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class UpdateSystemParamDto {
  @ApiProperty({ description: 'Nuevo valor entero del parámetro', example: 15 })
  @IsInt({ message: 'El valor debe ser un número entero.' })
  valor!: number;
}
