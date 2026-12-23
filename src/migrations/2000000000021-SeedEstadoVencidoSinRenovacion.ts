import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * TSK-016-SG14 — spec-003 RF-16.4 (v1.7.54, decisión 125). Migración de DATOS.
 *
 * Siembra la fila `(22, 'VENCIDO SIN RENOVACION', 'RENOVACION', 'VENCIDO_SIN_RENOVACION')`
 * en `catalogos.estados`. `ON CONFLICT (id) DO UPDATE` para que la fila quede en el estado
 * deseado aunque ya exista con otro nombre/código. Se ajusta la secuencia con `setval` para
 * que los siguientes `nextval` no choquen con la fila sembrada.
 *
 * `down()` aborta si hay filas en `public.protocolos` que ya usan `estado_id = 22`, para no
 * dejar huérfana la FK `protocolos.estado_id → catalogos.estados(id)`.
 */
const ESTADO_ID = 22;
const ESTADO_NOMBRE = 'VENCIDO SIN RENOVACION';
const ESTADO_CATEGORIA = 'RENOVACION';
const ESTADO_CODIGO = 'VENCIDO_SIN_RENOVACION';

export class SeedEstadoVencidoSinRenovacion2000000000021 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `INSERT INTO catalogos.estados (id, nombre, categoria, codigo)
       VALUES ($1::int, $2::varchar, $3::varchar, $4::varchar)
       ON CONFLICT (id) DO UPDATE
         SET nombre = EXCLUDED.nombre,
             categoria = EXCLUDED.categoria,
             codigo = EXCLUDED.codigo`,
      [ESTADO_ID, ESTADO_NOMBRE, ESTADO_CATEGORIA, ESTADO_CODIGO],
    );
    await queryRunner.query(
      `SELECT setval(
         'catalogos.estados_id_seq',
         GREATEST((SELECT MAX(id) FROM catalogos.estados), 1),
         true
       )`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const [{ protocolos }] = (await queryRunner.query(
      `SELECT count(*)::int AS protocolos
         FROM public.protocolos
        WHERE estado_id = $1::int`,
      [ESTADO_ID],
    )) as Array<{ protocolos: number }>;
    if (protocolos > 0) {
      throw new Error(
        `SG14: ${protocolos} protocolo(s) con estado_id = ${ESTADO_ID} (VENCIDO_SIN_RENOVACION); decidir antes de revertir`,
      );
    }

    await queryRunner.query(
      `DELETE FROM catalogos.estados WHERE id = $1::int`,
      [ESTADO_ID],
    );
    await queryRunner.query(
      `SELECT setval(
         'catalogos.estados_id_seq',
         GREATEST((SELECT MAX(id) FROM catalogos.estados), 1),
         true
       )`,
    );
  }
}
