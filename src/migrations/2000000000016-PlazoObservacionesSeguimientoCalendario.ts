import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * TSK-016-SG09d — spec-003 RF-15.3 (v1.7.48, decisiones 96 y 97). Migración de DATOS.
 * plazo_observaciones_seguimiento_dias pasa de 30 días hábiles a 15 días calendario, solo si su valor
 * sigue siendo el que sembró 2000000000013 ('30'): un valor distinto se conserva con su descripción.
 * No contiene BEGIN/COMMIT: TypeORM ejecuta cada migración en transacción.
 * down(): vuelve a '30' y a la descripción anterior, solo si el valor sigue en '15'.
 */
const CLAVE = 'plazo_observaciones_seguimiento_dias';
const DESCRIPCION_CALENDARIO =
  'RF-15.3: días calendario para subir el informe de seguimiento corregido tras un pronunciamiento OBSERVADO';
const DESCRIPCION_HABILES =
  'RF-15.3: días hábiles para subir el informe de seguimiento corregido tras un pronunciamiento OBSERVADO';

export class PlazoObservacionesSeguimientoCalendario2000000000016 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `UPDATE sistema.parametros_sistema SET valor = '15', descripcion = $2
        WHERE clave = $1 AND valor = '30'`,
      [CLAVE, DESCRIPCION_CALENDARIO],
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `UPDATE sistema.parametros_sistema SET valor = '30', descripcion = $2
        WHERE clave = $1 AND valor = '15'`,
      [CLAVE, DESCRIPCION_HABILES],
    );
  }
}
