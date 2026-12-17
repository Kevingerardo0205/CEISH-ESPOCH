import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * TSK-016-SG09b — spec-003 RF-15.3 (v1.7.45, decisión 82). Migración ADITIVA de ESQUEMA.
 * seguimiento.informes_entregados.observaciones_pleno: observaciones del pleno sobre el informe;
 * NULL si no hay. Las filas existentes quedan en NULL.
 * No contiene BEGIN/COMMIT: TypeORM ejecuta cada migración en transacción.
 * down(): aborta si alguna fila tiene observaciones.
 */
export class AddObservacionesPlenoToInformesEntregados2000000000014 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE seguimiento.informes_entregados
        ADD COLUMN observaciones_pleno text NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const [{ filas }] = (await queryRunner.query(
      `SELECT count(*)::int AS filas
         FROM seguimiento.informes_entregados
        WHERE observaciones_pleno IS NOT NULL`,
    )) as Array<{ filas: number }>;
    if (filas > 0) {
      throw new Error(
        `SG09b: ${filas} informe(s) con observaciones del pleno en seguimiento.informes_entregados; decidir antes de revertir`,
      );
    }
    await queryRunner.query(`
      ALTER TABLE seguimiento.informes_entregados
        DROP COLUMN observaciones_pleno
    `);
  }
}
