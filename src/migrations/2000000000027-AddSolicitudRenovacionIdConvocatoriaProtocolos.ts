import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * TSK-016-SG14b — spec-003 RF-16.2 (v1.7.57, decisión 137). Migración ADITIVA.
 *
 * Agrega `evaluacion.convocatoria_protocolos.solicitud_renovacion_id`: el vínculo estable de un
 * ítem `SOLICITUD_RENOVACION` con su solicitud. Al re-agendar una solicitud APLAZADA,
 * `solicitudes_renovacion.convocatoria_protocolo_id` pasa al ítem nuevo; con esta columna el ítem
 * de la convocatoria vieja no pierde su solicitud.
 * - FK a seguimiento.solicitudes_renovacion(id) ON DELETE RESTRICT.
 * - CHECK: solo los ítems SOLICITUD_RENOVACION pueden llevarla.
 * - UNIQUE (convocatoria_id, solicitud_renovacion_id): una solicitud no se repite en una convocatoria.
 * - Relleno desde solicitudes_renovacion.convocatoria_protocolo_id (filas de v1.7.56).
 *
 * `down()` aborta si hay ítems con la columna llena que no se puedan reconstruir desde la
 * solicitud (vínculo de una convocatoria vieja): no borra datos en silencio.
 */
export class AddSolicitudRenovacionIdConvocatoriaProtocolos2000000000027 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE evaluacion.convocatoria_protocolos
        ADD COLUMN solicitud_renovacion_id bigint NULL
    `);
    await queryRunner.query(`
      ALTER TABLE evaluacion.convocatoria_protocolos
        ADD CONSTRAINT fk_cp_solicitud_renovacion FOREIGN KEY (solicitud_renovacion_id)
          REFERENCES seguimiento.solicitudes_renovacion (id) ON DELETE RESTRICT
    `);
    await queryRunner.query(`
      ALTER TABLE evaluacion.convocatoria_protocolos
        ADD CONSTRAINT ck_cp_solicitud_renovacion_tipo CHECK (
          solicitud_renovacion_id IS NULL OR item_tipo = 'SOLICITUD_RENOVACION'
        )
    `);
    await queryRunner.query(`
      ALTER TABLE evaluacion.convocatoria_protocolos
        ADD CONSTRAINT uq_convocatoria_protocolos_solicitud_renovacion
          UNIQUE (convocatoria_id, solicitud_renovacion_id)
    `);
    await queryRunner.query(`
      UPDATE evaluacion.convocatoria_protocolos cp
         SET solicitud_renovacion_id = sr.id
        FROM seguimiento.solicitudes_renovacion sr
       WHERE sr.convocatoria_protocolo_id = cp.id
         AND cp.item_tipo = 'SOLICITUD_RENOVACION'
         AND cp.solicitud_renovacion_id IS NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const [{ huerfanos }] = (await queryRunner.query(
      `SELECT count(*)::int AS huerfanos
         FROM evaluacion.convocatoria_protocolos cp
        WHERE cp.solicitud_renovacion_id IS NOT NULL
          AND NOT EXISTS (
            SELECT 1 FROM seguimiento.solicitudes_renovacion sr
             WHERE sr.id = cp.solicitud_renovacion_id
               AND sr.convocatoria_protocolo_id = cp.id
          )`,
    )) as Array<{ huerfanos: number }>;
    if (huerfanos > 0) {
      throw new Error(
        `SG14b: ${huerfanos} ítem(s) SOLICITUD_RENOVACION de convocatorias anteriores perderían su solicitud; decidir antes de revertir`,
      );
    }

    await queryRunner.query(`
      ALTER TABLE evaluacion.convocatoria_protocolos
        DROP CONSTRAINT uq_convocatoria_protocolos_solicitud_renovacion,
        DROP CONSTRAINT ck_cp_solicitud_renovacion_tipo,
        DROP CONSTRAINT fk_cp_solicitud_renovacion,
        DROP COLUMN solicitud_renovacion_id
    `);
  }
}
