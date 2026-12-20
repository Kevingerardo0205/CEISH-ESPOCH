import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddDuracionProyectoMesesResoluciones2000000000017 implements MigrationInterface {
  name = 'AddDuracionProyectoMesesResoluciones2000000000017';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE resolucion.resoluciones ADD COLUMN duracion_proyecto_meses integer NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE resolucion.resoluciones DROP COLUMN duracion_proyecto_meses`,
    );
  }
}
