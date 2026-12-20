import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * TSK-016-SG13 — spec-003 RF-16.5 / RF-ALR (v1.7.51, decisiones 117 a 120). Migración ADITIVA.
 * - Tabla seguimiento.alertas_renovacion_enviadas: una fila por aviso enviado por
 *   (protocolo_id, offset_dias, fecha_vencimiento_aprobacion).
 * - Siembra alerta_renovacion_offset_1_dias = 60, _2_dias = 30, _3_dias = 7 en
 *   sistema.parametros_sistema con ON CONFLICT (clave) DO NOTHING.
 * down(): aborta si la tabla tiene filas; si no, borra la tabla y las tres claves.
 */
const PARAMETROS: Array<[string, string, string]> = [
  [
    'alerta_renovacion_offset_1_dias',
    '60',
    'RF-16.5: días antes del vencimiento de aprobación para la primera alerta de renovación',
  ],
  [
    'alerta_renovacion_offset_2_dias',
    '30',
    'RF-16.5: días antes del vencimiento de aprobación para la segunda alerta de renovación',
  ],
  [
    'alerta_renovacion_offset_3_dias',
    '7',
    'RF-16.5: días antes del vencimiento de aprobación para la tercera alerta de renovación',
  ],
];

export class CreateAlertasRenovacionEnviadas2000000000018 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE seguimiento.alertas_renovacion_enviadas (
        id serial NOT NULL,
        protocolo_id integer NOT NULL,
        offset_dias integer NOT NULL,
        fecha_vencimiento_aprobacion date NOT NULL,
        enviada_en timestamp with time zone NOT NULL DEFAULT now(),
        CONSTRAINT pk_alertas_renovacion_enviadas PRIMARY KEY (id),
        CONSTRAINT fk_are_protocolo FOREIGN KEY (protocolo_id)
          REFERENCES public.protocolos (id) ON DELETE CASCADE,
        CONSTRAINT uq_alertas_renovacion_enviadas_offset
          UNIQUE (protocolo_id, offset_dias, fecha_vencimiento_aprobacion)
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
      `SELECT count(*)::int AS filas FROM seguimiento.alertas_renovacion_enviadas`,
    )) as Array<{ filas: number }>;
    if (filas > 0) {
      throw new Error(
        `SG13: ${filas} fila(s) en seguimiento.alertas_renovacion_enviadas; decidir antes de revertir`,
      );
    }
    await queryRunner.query(
      `DROP TABLE seguimiento.alertas_renovacion_enviadas`,
    );
    await queryRunner.query(
      `DELETE FROM sistema.parametros_sistema WHERE clave = ANY($1)`,
      [PARAMETROS.map(([clave]) => clave)],
    );
  }
}
