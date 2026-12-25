import { IsNotEmpty, IsString } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

/** HU-001 l) decisión 149: el usuario sale del `sub` del token, no del cuerpo. */
export class RefreshTokenDto {
  @ApiProperty({ description: 'Refresh token vigente de la sesión' })
  @IsString()
  @IsNotEmpty({ message: 'El refresh token es requerido' })
  refreshToken!: string;
}
