import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * TSK-016-SG14 — spec-003 RF-16.2 (v1.7.56, decisión 133). Migración ADITIVA.
 *
 * La migración `2000000000020` amplió `ck_cp_item_tipo` con `SOLICITUD_RENOVACION`, pero
 * `ck_cp_item_coherencia` (migración `2000000000010`) solo admitía `PROTOCOLO` (con
 * `version_id`) e `INFORME_SEGUIMIENTO` (con `informe_entregado_id`), así que ninguna fila
 * `SOLICITUD_RENOVACION` podía existir. Esta migración vuelve a crear la restricción con una
 * tercera rama: `SOLICITUD_RENOVACION` sin `version_id` ni `informe_entregado_id` y con
 * `protocolo_id`. Las dos ramas existentes no cambian.
 *
 * `down()` aborta si existen filas con `item_tipo = 'SOLICITUD_RENOVACION'` (mismo patrón
 * que la `2000000000020`): no borra datos en silencio.
 */
export class ExtendCoherenciaItemSolicitudRenovacion2000000000024 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE evaluacion.convocatoria_protocolos
        DROP CONSTRAINT ck_cp_item_coherencia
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
              OR
              (item_tipo = 'SOLICITUD_RENOVACION'
                AND version_id IS NULL
                AND informe_entregado_id IS NULL)
            )
          )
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
        DROP CONSTRAINT ck_cp_item_coherencia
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
  }
}
