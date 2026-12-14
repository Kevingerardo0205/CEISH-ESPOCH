import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * TSK-016-SG08a — spec-003 RF-15.2 «Enlace con la convocatoria» (v1.7.35, pendiente #9 cerrado).
 * Migración ADITIVA de ESQUEMA sobre evaluacion.convocatoria_protocolos:
 * - Verificación previa: aborta, sin corregir datos, si hay filas con protocolo_id o version_id NULL.
 * - item_tipo varchar(30) NOT NULL DEFAULT 'PROTOCOLO' ('PROTOCOLO' | 'INFORME_SEGUIMIENTO'): las
 *   filas existentes quedan 'PROTOCOLO'. El DEFAULT se conserva (decisión de la usuaria del
 *   14/12/2026): la ruta legacy createCall y los INSERT de las E2E no envían item_tipo.
 * - informe_entregado_id integer NULL, FK a seguimiento.informes_entregados(id) ON DELETE RESTRICT,
 *   con índice.
 * - version_id admite NULL (filas de informe); protocolo_id sigue NOT NULL en todas las filas.
 * - CHECK de coherencia por tipo y UNIQUE (convocatoria_id, informe_entregado_id).
 *   La UNIQUE (convocatoria_id, version_id) se mantiene.
 * No contiene BEGIN/COMMIT: TypeORM ejecuta cada migración en transacción.
 * down(): aborta si hay filas INFORME_SEGUIMIENTO; si no, deja la tabla como estaba.
 */
export class ConvocatoriaItemTipoInformes2000000000010 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    const [{ sin_protocolo, sin_version }] = (await queryRunner.query(
      `SELECT count(*) FILTER (WHERE protocolo_id IS NULL)::int AS sin_protocolo,
              count(*) FILTER (WHERE version_id IS NULL)::int AS sin_version
         FROM evaluacion.convocatoria_protocolos`,
    )) as Array<{ sin_protocolo: number; sin_version: number }>;
    if (sin_protocolo > 0 || sin_version > 0) {
      throw new Error(
        `SG08a: evaluacion.convocatoria_protocolos tiene ${sin_protocolo} fila(s) sin protocolo_id y ` +
          `${sin_version} fila(s) sin version_id; corregir los datos antes de migrar`,
      );
    }

    await queryRunner.query(`
      ALTER TABLE evaluacion.convocatoria_protocolos
        ADD COLUMN item_tipo character varying(30) NOT NULL DEFAULT 'PROTOCOLO'
    `);
    await queryRunner.query(`
      ALTER TABLE evaluacion.convocatoria_protocolos
        ADD CONSTRAINT ck_cp_item_tipo
          CHECK (item_tipo IN ('PROTOCOLO', 'INFORME_SEGUIMIENTO'))
    `);

    await queryRunner.query(`
      ALTER TABLE evaluacion.convocatoria_protocolos
        ADD COLUMN informe_entregado_id integer NULL
    `);
    await queryRunner.query(`
      ALTER TABLE evaluacion.convocatoria_protocolos
        ADD CONSTRAINT fk_cp_informe_entregado
          FOREIGN KEY (informe_entregado_id)
          REFERENCES seguimiento.informes_entregados (id)
          ON DELETE RESTRICT
    `);
    await queryRunner.query(`
      CREATE INDEX idx_cp_informe_entregado_id
        ON evaluacion.convocatoria_protocolos (informe_entregado_id)
    `);

    await queryRunner.query(`
      ALTER TABLE evaluacion.convocatoria_protocolos
        ALTER COLUMN protocolo_id SET NOT NULL,
        ALTER COLUMN version_id DROP NOT NULL
    `);
    await queryRunner.query(`
      ALTER TABLE evaluacion.convocatoria_protocolos
        ADD CONSTRAINT ck_cp_item_coherencia
          CHECK (
            protocolo_id IS NOT NULL
            AND (
              (item_tipo = 'PROTOCOLO'
                AND version_id IS NOT NULL
                AND informe_entregado_id IS NULL)
              OR
              (item_tipo = 'INFORME_SEGUIMIENTO'
                AND informe_entregado_id IS NOT NULL
                AND version_id IS NULL)
            )
          )
    `);

    await queryRunner.query(`
      ALTER TABLE evaluacion.convocatoria_protocolos
        ADD CONSTRAINT uq_convocatoria_protocolos_informe
          UNIQUE (convocatoria_id, informe_entregado_id)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const [{ informes }] = (await queryRunner.query(
      `SELECT count(*)::int AS informes
         FROM evaluacion.convocatoria_protocolos
        WHERE item_tipo = 'INFORME_SEGUIMIENTO'`,
    )) as Array<{ informes: number }>;
    if (informes > 0) {
      throw new Error(
        `SG08a: ${informes} fila(s) INFORME_SEGUIMIENTO en evaluacion.convocatoria_protocolos; decidir antes de revertir`,
      );
    }

    await queryRunner.query(`
      ALTER TABLE evaluacion.convocatoria_protocolos
        DROP CONSTRAINT uq_convocatoria_protocolos_informe,
        DROP CONSTRAINT ck_cp_item_coherencia,
        DROP CONSTRAINT fk_cp_informe_entregado,
        DROP CONSTRAINT ck_cp_item_tipo
    `);
    await queryRunner.query(
      `DROP INDEX evaluacion.idx_cp_informe_entregado_id`,
    );
    await queryRunner.query(`
      ALTER TABLE evaluacion.convocatoria_protocolos
        DROP COLUMN informe_entregado_id,
        DROP COLUMN item_tipo,
        ALTER COLUMN version_id SET NOT NULL
    `);
  }
}
