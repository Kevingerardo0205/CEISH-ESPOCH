import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * TSK-016-SG14 — spec-003 RF-16.2 (v1.7.54, decisión 126). Migración ADITIVA.
 *
 * Extiende el conjunto de valores permitidos de la columna
 * `evaluacion.convocatoria_protocolos.item_tipo` (creada por la migración
 * `2000000000010` como varchar(30) con CHECK, no como ENUM nativo) para incluir
 * `SOLICITUD_RENOVACION`. Los ítems existentes (`PROTOCOLO`, `INFORME_SEGUIMIENTO`)
 * no cambian.
 *
 * La coherencia por tipo (`ck_cp_item_coherencia`) se extiende en una tarea
 * posterior (agenda del pleno Sección III), junto con el enlace a
 * `seguimiento.solicitudes_renovacion`.
 *
 * `down()` aborta si existen filas con `item_tipo = 'SOLICITUD_RENOVACION'`, para
 * no borrar datos silenciosamente (misma política que la migración 2000000000010
 * frente a `INFORME_SEGUIMIENTO`).
 */
export class AddSolicitudRenovacionConvocatoriaItemTipo2000000000020 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE evaluacion.convocatoria_protocolos
        DROP CONSTRAINT ck_cp_item_tipo
    `);
    await queryRunner.query(`
      ALTER TABLE evaluacion.convocatoria_protocolos
        ADD CONSTRAINT ck_cp_item_tipo
          CHECK (item_tipo IN ('PROTOCOLO', 'INFORME_SEGUIMIENTO', 'SOLICITUD_RENOVACION'))
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const [{ solicitudes }] = (await queryRunner.query(
      `SELECT count(*)::int AS solicitudes
         FROM evaluacion.convocatoria_protocolos
        WHERE item_tipo = 'SOLICITUD_RENOVACION'`,
    )) as Array<{ solicitudes: number }>;
    if (solicitudes > 0) {
      throw new Error(
        `SG14: ${solicitudes} fila(s) SOLICITUD_RENOVACION en evaluacion.convocatoria_protocolos; decidir antes de revertir`,
      );
    }

    await queryRunner.query(`
      ALTER TABLE evaluacion.convocatoria_protocolos
        DROP CONSTRAINT ck_cp_item_tipo
    `);
    await queryRunner.query(`
      ALTER TABLE evaluacion.convocatoria_protocolos
        ADD CONSTRAINT ck_cp_item_tipo
          CHECK (item_tipo IN ('PROTOCOLO', 'INFORME_SEGUIMIENTO'))
    `);
  }
}
