import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { TIPOS_SOLICITUD } from '../services/carta-firmada-rules';
import type { TipoSolicitud } from '../services/carta-firmada-rules';

const MAX_CLAVE = 500;
const MAX_MOTIVO = 2000;
/** Tope de solicitudes por carta: holgado frente al catálogo (44 tipos) sin permitir listas arbitrarias. */
const MAX_SOLICITUDES = 50;

/**
 * POST …/cartas/upload-url (TSK-015-N27-6): sin campos. El anexo lo deriva el backend del resultado
 * del pleno (RF-17.1 v1.6.8). El ValidationPipe global (`forbidNonWhitelisted`) responde 400 si el
 * cliente envía cualquier propiedad, como `anexoCodigo`.
 */
export class SolicitarSubidaCartaDto {}

/**
 * TSK-015-N28-4 (RF-14.3, v1.7.4): una solicitud de M2 elegida del listbox. Sin texto libre.
 * `CORREGIR` lleva `requisitoId` (fila de la versión anterior); `AGREGAR` lleva `tipoDocumentoId`
 * (catálogo). La coherencia tipo↔campo y los duplicados se validan en el servicio (400/409).
 */
export class SolicitudRequisitoDto {
  @IsIn(TIPOS_SOLICITUD, {
    message: 'El tipo de solicitud debe ser CORREGIR o AGREGAR.',
  })
  tipo!: TipoSolicitud;

  @IsOptional()
  @IsInt({ message: 'El requisito debe ser un identificador entero.' })
  @Min(1, { message: 'El requisito debe ser un identificador válido.' })
  requisitoId?: number;

  @IsOptional()
  @IsInt({ message: 'El tipo de documento debe ser un identificador entero.' })
  @Min(1, { message: 'El tipo de documento debe ser un identificador válido.' })
  tipoDocumentoId?: number;
}

/**
 * POST …/cartas (TSK-015-N27-6): registra la versión subida. La clave la genera el backend en
 * upload-url. El anexo lo deriva el backend (sin `anexoCodigo`).
 * TSK-015-N28-4: `solicitudes` es opcional y aditivo; solo se acepta con resultado APROBADO_CON_CONDICION.
 */
export class RegistrarCartaFirmadaDto {
  @IsString({ message: 'La clave del archivo debe ser texto.' })
  @MinLength(1, { message: 'La clave del archivo es obligatoria.' })
  @MaxLength(MAX_CLAVE, {
    message: `La clave del archivo no puede superar ${MAX_CLAVE} caracteres.`,
  })
  claveArchivo!: string;

  @IsOptional()
  @IsString({ message: 'El motivo del reemplazo debe ser texto.' })
  @MaxLength(MAX_MOTIVO, {
    message: `El motivo del reemplazo no puede superar ${MAX_MOTIVO} caracteres.`,
  })
  motivoReemplazo?: string;

  @IsOptional()
  @IsArray({ message: 'Las solicitudes deben enviarse como lista.' })
  @ArrayMaxSize(MAX_SOLICITUDES, {
    message: `No se pueden enviar más de ${MAX_SOLICITUDES} solicitudes.`,
  })
  @ValidateNested({ each: true })
  @Type(() => SolicitudRequisitoDto)
  solicitudes?: SolicitudRequisitoDto[];

  /**
   * TSK-016-SG03c (RF-15.1 v1.7.50): frecuencia manual de los informes de seguimiento, en días.
   * Opcional; solo con resultado APROBADO_DEFINITIVO.
   */
  @IsOptional()
  @IsInt({
    message: 'La frecuencia debe ser un número entero de días entre 1 y 365.',
  })
  @Min(1, {
    message: 'La frecuencia debe ser un número entero de días entre 1 y 365.',
  })
  @Max(365, {
    message: 'La frecuencia debe ser un número entero de días entre 1 y 365.',
  })
  followUpPeriodDays?: number;

  /**
   * TSK-016-SG03c (RF-15.1 v1.7.50): duración del proyecto en meses (3 a 120).
   * Opcional; solo con resultado APROBADO_DEFINITIVO.
   */
  @IsOptional()
  @IsInt({
    message: 'La duración del proyecto debe ser un número entero de meses.',
  })
  @Min(3, {
    message: 'La duración del proyecto debe ser de al menos 3 meses.',
  })
  @Max(120, {
    message: 'La duración del proyecto no puede superar 120 meses.',
  })
  projectDurationMonths?: number;
}
