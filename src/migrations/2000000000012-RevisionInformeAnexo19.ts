import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * TSK-016-SG08d — spec-003 RF-15.2 «Revisión del evaluador — Anexo 19» (v1.7.38, decisiones 53 a 60).
 * Migración ADITIVA de ESQUEMA y DATOS.
 * - evaluacion.asignaciones_informe agrega los datos de la revisión del evaluador, todos NULL hasta
 *   la entrega: ruta_informe_pdf, recomendacion (CHECK APROBADO | OBSERVADO | CIERRE_DEFINITIVO),
 *   observaciones_evaluador y fecha_entrega_revision (timestamp sin zona, igual que
 *   seguimiento.informes_entregados.fecha_entrega).
 * - Siembra en catalogos.tipos_documento ANEXO_19 con el patrón de 2000000000009: WHERE NOT EXISTS
 *   por codigo_anexo y sin tipo_documento_estudio.
 * No contiene BEGIN/COMMIT: TypeORM ejecuta cada migración en transacción.
 * down(): aborta si alguna asignación tiene datos de revisión o si algún documento o relación
 * referencia ANEXO_19; si no, borra ANEXO_19, el CHECK y las columnas.
 */
const ANEXO_19 = {
  code: 'ANEXO_19',
  name: 'Informe de evaluación del seguimiento',
};

export class RevisionInformeAnexo192000000000012 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE evaluacion.asignaciones_informe
        ADD COLUMN ruta_informe_pdf character varying(500) NULL,
        ADD COLUMN recomendacion character varying(30) NULL,
        ADD COLUMN observaciones_evaluador text NULL,
        ADD COLUMN fecha_entrega_revision timestamp without time zone NULL,
        ADD CONSTRAINT ck_ai_recomendacion
          CHECK (recomendacion IN ('APROBADO', 'OBSERVADO', 'CIERRE_DEFINITIVO'))
    `);

    await queryRunner.query(
      `INSERT INTO catalogos.tipos_documento
         (nombre, codigo_anexo, es_obligatorio, es_condicional, condicion_json, tipo_estudio_aplica)
       SELECT $1::varchar, $2::varchar, false, false, NULL::jsonb, NULL::jsonb
        WHERE NOT EXISTS (
          SELECT 1 FROM catalogos.tipos_documento WHERE codigo_anexo = $2::varchar
        )`,
      [ANEXO_19.name, ANEXO_19.code],
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const [{ revisiones }] = (await queryRunner.query(
      `SELECT count(*)::int AS revisiones
         FROM evaluacion.asignaciones_informe
        WHERE ruta_informe_pdf IS NOT NULL
           OR recomendacion IS NOT NULL
           OR observaciones_evaluador IS NOT NULL
           OR fecha_entrega_revision IS NOT NULL`,
    )) as Array<{ revisiones: number }>;
    if (revisiones > 0) {
      throw new Error(
        `SG08d: ${revisiones} asignación(es) con datos de revisión en evaluacion.asignaciones_informe; decidir antes de revertir`,
      );
    }

    const [{ referencias }] = (await queryRunner.query(
      `SELECT (
         (SELECT count(*) FROM recepcion.documentos d
           JOIN catalogos.tipos_documento t ON t.id = d.tipo_documento_id
          WHERE t.codigo_anexo = $1)
         +
         (SELECT count(*) FROM catalogos.tipo_documento_estudio r
           JOIN catalogos.tipos_documento t ON t.id = r.tipo_documento_id
          WHERE t.codigo_anexo = $1)
       )::int AS referencias`,
      [ANEXO_19.code],
    )) as Array<{ referencias: number }>;
    if (referencias > 0) {
      throw new Error(
        `SG08d: ${referencias} fila(s) referencian el tipo de documento ${ANEXO_19.code}; decidir antes de revertir`,
      );
    }

    await queryRunner.query(
      `DELETE FROM catalogos.tipos_documento WHERE codigo_anexo = $1`,
      [ANEXO_19.code],
    );
    await queryRunner.query(`
      ALTER TABLE evaluacion.asignaciones_informe
        DROP CONSTRAINT ck_ai_recomendacion,
        DROP COLUMN fecha_entrega_revision,
        DROP COLUMN observaciones_evaluador,
        DROP COLUMN recomendacion,
        DROP COLUMN ruta_informe_pdf
    `);
  }
}
