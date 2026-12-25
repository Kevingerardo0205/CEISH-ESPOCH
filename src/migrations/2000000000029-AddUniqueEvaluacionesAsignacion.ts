import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * TSK-015-DT36 — spec-003 RF-14.19 (v1.7.59, decisión 173): una sola evaluación por asignación.
 *
 * No borra ni une datos: si hay asignaciones con más de una evaluación, se detiene y las lista.
 */
export class AddUniqueEvaluacionesAsignacion2000000000029 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    const duplicadas = (await queryRunner.query(`
      SELECT asignacion_id, COUNT(*)::int AS total
        FROM evaluacion.evaluaciones
       GROUP BY asignacion_id
      HAVING COUNT(*) > 1
       ORDER BY asignacion_id
    `)) as Array<{ asignacion_id: number; total: number }>;
    if (duplicadas.length > 0) {
      const detalle = duplicadas
        .map((d) => `asignacion_id=${d.asignacion_id} (${d.total})`)
        .join('; ');
      throw new Error(
        `ABORTAR: ${duplicadas.length} asignaciones tienen más de una evaluación. Resolver manualmente antes de aplicar esta migración: ${detalle}`,
      );
    }
    await queryRunner.query(`
      ALTER TABLE evaluacion.evaluaciones
        ADD CONSTRAINT uq_evaluaciones_asignacion UNIQUE (asignacion_id)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE evaluacion.evaluaciones
        DROP CONSTRAINT uq_evaluaciones_asignacion
    `);
  }
}
