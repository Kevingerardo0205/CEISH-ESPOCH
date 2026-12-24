import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * TSK-016-SG14b — spec-003 RF-16.3 (v1.7.57, decisión 138). Migración ADITIVA.
 *
 * `seguimiento.solicitudes_renovacion.estado` es varchar(30) con CHECK (migración
 * `2000000000023`), no un ENUM nativo: igual que `item_tipo` en la `2000000000020`, se vuelve a
 * crear el CHECK con el valor nuevo `APLAZADA`. El índice único parcial
 * `uq_solicitudes_renovacion_ventana_viva` también incluye `APLAZADA`, para que una solicitud
 * aplazada siga impidiendo otra solicitud viva para la misma ventana.
 *
 * `down()` aborta si existen filas `APLAZADA`: no borra ni reescribe datos en silencio.
 */
export class AddEstadoAplazadaSolicitudRenovacion2000000000025 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE seguimiento.solicitudes_renovacion
        DROP CONSTRAINT chk_sr_estado
    `);
    await queryRunner.query(`
      ALTER TABLE seguimiento.solicitudes_renovacion
        ADD CONSTRAINT chk_sr_estado CHECK (
          estado IN ('SOLICITADA', 'EN_PLENO', 'APROBADA', 'RECHAZADA', 'APLAZADA')
        )
    `);
    await queryRunner.query(
      `DROP INDEX seguimiento.uq_solicitudes_renovacion_ventana_viva`,
    );
    await queryRunner.query(`
      CREATE UNIQUE INDEX uq_solicitudes_renovacion_ventana_viva
        ON seguimiento.solicitudes_renovacion (protocolo_id, fecha_vencimiento_aprobacion)
        WHERE estado IN ('SOLICITADA', 'EN_PLENO', 'APROBADA', 'APLAZADA')
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const [{ aplazadas }] = (await queryRunner.query(
      `SELECT count(*)::int AS aplazadas
         FROM seguimiento.solicitudes_renovacion
        WHERE estado = 'APLAZADA'`,
    )) as Array<{ aplazadas: number }>;
    if (aplazadas > 0) {
      throw new Error(
        `SG14b: ${aplazadas} solicitud(es) APLAZADA en seguimiento.solicitudes_renovacion; decidir antes de revertir`,
      );
    }

    await queryRunner.query(
      `DROP INDEX seguimiento.uq_solicitudes_renovacion_ventana_viva`,
    );
    await queryRunner.query(`
      CREATE UNIQUE INDEX uq_solicitudes_renovacion_ventana_viva
        ON seguimiento.solicitudes_renovacion (protocolo_id, fecha_vencimiento_aprobacion)
        WHERE estado IN ('SOLICITADA', 'EN_PLENO', 'APROBADA')
    `);
    await queryRunner.query(`
      ALTER TABLE seguimiento.solicitudes_renovacion
        DROP CONSTRAINT chk_sr_estado
    `);
    await queryRunner.query(`
      ALTER TABLE seguimiento.solicitudes_renovacion
        ADD CONSTRAINT chk_sr_estado CHECK (
          estado IN ('SOLICITADA', 'EN_PLENO', 'APROBADA', 'RECHAZADA')
        )
    `);
  }
}
