import { IsString, MaxLength, MinLength } from 'class-validator';

const MAX_CLAVE = 500;

/**
 * TSK-016-SG14 — spec-003 RF-16.1 (v1.7.54, decisión 128).
 * POST /follow-up/protocols/:id/renewal-request: el investigador registra la solicitud de
 * renovación con la clave del Anexo 25 ya subido. El ValidationPipe global
 * (`forbidNonWhitelisted`) responde 400 si el cliente envía cualquier propiedad extra.
 */
export class RequestRenewalDto {
  @IsString({ message: 'La clave del archivo debe ser texto.' })
  @MinLength(1, { message: 'La clave del archivo es obligatoria.' })
  @MaxLength(MAX_CLAVE, {
    message: `La clave del archivo no puede superar ${MAX_CLAVE} caracteres.`,
  })
  archivoClave!: string;
}
