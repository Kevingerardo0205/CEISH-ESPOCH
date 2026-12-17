import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * TSK-016-SG09 — spec-003 RF-15.3 (v1.7.44, decisión 77). Migración ADITIVA de DATOS.
 * Siembra en sistema.parametros_sistema plazo_observaciones_seguimiento_dias = 30 con el patrón de
 * 1830000000000: si la clave ya existe, se conserva su valor.
 * No contiene BEGIN/COMMIT: TypeORM ejecuta cada migración en transacción.
 * down(): borra la clave; el backend usa entonces el respaldo de deadline-rules.ts (30).
 */
const CLAVE = 'plazo_observaciones_seguimiento_dias';

export class SeedPlazoObservacionesSeguimientoParam2000000000013 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `INSERT INTO sistema.parametros_sistema (clave, valor, tipo_dato, descripcion)
       VALUES ($1, '30', 'INTEGER',
               'RF-15.3: días hábiles para subir el informe de seguimiento corregido tras un pronunciamiento OBSERVADO')
       ON CONFLICT (clave) DO NOTHING`,
      [CLAVE],
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM sistema.parametros_sistema WHERE clave = $1`,
      [CLAVE],
    );
  }
}
