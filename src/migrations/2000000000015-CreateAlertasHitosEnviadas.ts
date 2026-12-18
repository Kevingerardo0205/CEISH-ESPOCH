import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * TSK-016-SG10 — spec-003 RF-ALR / RF-15.1 (v1.7.47, decisiones 88 y 89). Migración ADITIVA.
 * - Tabla seguimiento.alertas_hitos_enviadas: una fila por aviso previo enviado de un hito,
 *   UNIQUE (agenda_entregable_id, offset_dias). La FK borra en cascada: un aviso de un hito borrado
 *   no tiene uso.
 * - Siembra aviso_hito_seguimiento_offset_1_dias = 15 y aviso_hito_seguimiento_offset_2_dias = 1 con
 *   el patrón de 2000000000013: si la clave ya existe, se conserva su valor.
 * No contiene BEGIN/COMMIT: TypeORM ejecuta cada migración en transacción.
 * down(): aborta si la tabla tiene filas; si no, borra la tabla y las dos claves.
 */
const PARAMETROS: Array<[string, string, string]> = [
  [
    'aviso_hito_seguimiento_offset_1_dias',
    '15',
    'RF-ALR: días antes de la fecha límite del primer aviso de un hito de seguimiento',
  ],
  [
    'aviso_hito_seguimiento_offset_2_dias',
    '1',
    'RF-ALR: días antes de la fecha límite del segundo aviso de un hito de seguimiento',
  ],
];

export class CreateAlertasHitosEnviadas2000000000015 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE seguimiento.alertas_hitos_enviadas (
        id serial NOT NULL,
        agenda_entregable_id integer NOT NULL,
        offset_dias integer NOT NULL,
        enviada_en timestamp with time zone NOT NULL DEFAULT now(),
        CONSTRAINT pk_alertas_hitos_enviadas PRIMARY KEY (id),
        CONSTRAINT fk_ahe_agenda_entregable FOREIGN KEY (agenda_entregable_id)
          REFERENCES seguimiento.agenda_entregables (id) ON DELETE CASCADE,
        CONSTRAINT uq_alertas_hitos_enviadas_offset
          UNIQUE (agenda_entregable_id, offset_dias)
      )
    `);
    for (const [clave, valor, descripcion] of PARAMETROS) {
      await queryRunner.query(
        `INSERT INTO sistema.parametros_sistema (clave, valor, tipo_dato, descripcion)
         VALUES ($1, $2, 'INTEGER', $3)
         ON CONFLICT (clave) DO NOTHING`,
        [clave, valor, descripcion],
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const [{ filas }] = (await queryRunner.query(
      `SELECT count(*)::int AS filas FROM seguimiento.alertas_hitos_enviadas`,
    )) as Array<{ filas: number }>;
    if (filas > 0) {
      throw new Error(
        `SG10: ${filas} fila(s) en seguimiento.alertas_hitos_enviadas; decidir antes de revertir`,
      );
    }
    await queryRunner.query(`DROP TABLE seguimiento.alertas_hitos_enviadas`);
    await queryRunner.query(
      `DELETE FROM sistema.parametros_sistema WHERE clave = ANY($1)`,
      [PARAMETROS.map(([clave]) => clave)],
    );
  }
}
