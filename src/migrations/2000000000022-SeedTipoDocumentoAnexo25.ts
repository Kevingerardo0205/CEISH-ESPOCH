import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * TSK-016-SG14 — spec-003 RF-16.1 (v1.7.54, decisión 128). Migración de DATOS.
 *
 * Siembra el tipo de documento `ANEXO_25` en `catalogos.tipos_documento`. No se inserta
 * en `catalogos.tipo_documento_estudio`: el checklist del investigador
 * (`RequirementsService.calcularRequeridos`) no debe listar el Anexo 25, porque la
 * solicitud de renovación se registra por una ruta distinta a la recepción.
 *
 * `up` idempotente: WHERE NOT EXISTS por `codigo_anexo`.
 * `down()` aborta si hay documentos ya subidos que referencian este tipo, por si en
 * futuras tareas se asocia a documentos reales.
 */
const CODIGO_ANEXO = 'ANEXO_25';
const NOMBRE_ANEXO = 'Solicitud de renovación del aval';

export class SeedTipoDocumentoAnexo252000000000022 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `INSERT INTO catalogos.tipos_documento
         (nombre, codigo_anexo, es_obligatorio, es_condicional, condicion_json, tipo_estudio_aplica)
       SELECT $1::varchar, $2::varchar, false, false, NULL::jsonb, NULL::jsonb
        WHERE NOT EXISTS (
          SELECT 1 FROM catalogos.tipos_documento WHERE codigo_anexo = $2::varchar
        )`,
      [NOMBRE_ANEXO, CODIGO_ANEXO],
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const [{ usos }] = (await queryRunner.query(
      `SELECT count(*)::int AS usos
         FROM catalogos.tipo_documento_estudio tde
         JOIN catalogos.tipos_documento td ON td.id = tde.tipo_documento_id
        WHERE td.codigo_anexo = $1::varchar`,
      [CODIGO_ANEXO],
    )) as Array<{ usos: number }>;
    if (usos > 0) {
      throw new Error(
        `SG14: ${usos} fila(s) en catalogos.tipo_documento_estudio usan ANEXO_25; decidir antes de revertir`,
      );
    }

    await queryRunner.query(
      `DELETE FROM catalogos.tipos_documento WHERE codigo_anexo = $1::varchar`,
      [CODIGO_ANEXO],
    );
  }
}
