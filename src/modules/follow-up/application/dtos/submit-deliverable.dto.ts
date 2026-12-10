import { IsString, MaxLength, MinLength } from 'class-validator';

const MAX_CLAVE = 500;

/**
 * TSK-016-SG07 — spec-003 RF-15.2 (v1.7.34). POST …/upload-url: sin campos. El ValidationPipe
 * global (`forbidNonWhitelisted`) responde 400 si el cliente envía cualquier propiedad.
 */
export class RequestDeliverableUploadDto {}

/** POST …/submit: la clave la emite upload-url; debe nombrar el protocolo y el hito de la ruta. */
export class SubmitDeliverableDto {
  @IsString({ message: 'La clave del archivo debe ser texto.' })
  @MinLength(1, { message: 'La clave del archivo es obligatoria.' })
  @MaxLength(MAX_CLAVE, {
    message: `La clave del archivo no puede superar ${MAX_CLAVE} caracteres.`,
  })
  claveArchivo!: string;
}
