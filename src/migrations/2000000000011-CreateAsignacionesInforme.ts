import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * TSK-016-SG08c — spec-003 RF-15.2 «Revisores del informe» (v1.7.37, decisiones 47 a 52).
 * Migración ADITIVA: tabla nueva evaluacion.asignaciones_informe, una fila por revisor de un
 * informe de seguimiento agendado en una convocatoria.
 * - Estado con FK a catalogos.estados (DEFAULT 6, ASIGNADO), igual catálogo que
 *   asignaciones_evaluacion.estado_id.
 * - fecha_limite (date) y fecha_limite_ts (timestamptz): mismos tipos que asignaciones_evaluacion.
 * - UNIQUE (informe_entregado_id, evaluador_id); índices en evaluador_id e informe_entregado_id.
 * - Sin ruta del informe del revisor ni pronunciamiento (SG08d y SG09).
 * No contiene BEGIN/COMMIT: TypeORM ejecuta cada migración en transacción.
 * down(): aborta si hay filas.
 */
export class CreateAsignacionesInforme2000000000011 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE evaluacion.asignaciones_informe (
        id serial NOT NULL,
        informe_entregado_id integer NOT NULL,
        convocatoria_id uuid NOT NULL,
        evaluador_id integer NOT NULL,
        estado_id integer NOT NULL DEFAULT 6,
        perfil_id integer NULL,
        fecha_limite date NOT NULL,
        fecha_limite_ts timestamp with time zone NOT NULL,
        created_at timestamp with time zone NOT NULL DEFAULT now(),
        updated_at timestamp with time zone NOT NULL DEFAULT now(),
        CONSTRAINT pk_asignaciones_informe PRIMARY KEY (id),
        CONSTRAINT fk_ai_informe_entregado FOREIGN KEY (informe_entregado_id)
          REFERENCES seguimiento.informes_entregados (id) ON DELETE RESTRICT,
        CONSTRAINT fk_ai_convocatoria FOREIGN KEY (convocatoria_id)
          REFERENCES evaluacion.convocatorias (id) ON DELETE RESTRICT,
        CONSTRAINT fk_ai_evaluador FOREIGN KEY (evaluador_id)
          REFERENCES catalogos.usuarios (id),
        CONSTRAINT fk_ai_estado FOREIGN KEY (estado_id)
          REFERENCES catalogos.estados (id),
        CONSTRAINT fk_ai_perfil FOREIGN KEY (perfil_id)
          REFERENCES catalogos.perfiles_evaluador (id),
        CONSTRAINT uq_asignaciones_informe_evaluador
          UNIQUE (informe_entregado_id, evaluador_id)
      )
    `);
    await queryRunner.query(`
      CREATE INDEX idx_ai_evaluador_id
        ON evaluacion.asignaciones_informe (evaluador_id)
    `);
    await queryRunner.query(`
      CREATE INDEX idx_ai_informe_entregado_id
        ON evaluacion.asignaciones_informe (informe_entregado_id)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const [{ filas }] = (await queryRunner.query(
      `SELECT count(*)::int AS filas FROM evaluacion.asignaciones_informe`,
    )) as Array<{ filas: number }>;
    if (filas > 0) {
      throw new Error(
        `SG08c: ${filas} fila(s) en evaluacion.asignaciones_informe; decidir antes de revertir`,
      );
    }
    await queryRunner.query(`DROP TABLE evaluacion.asignaciones_informe`);
  }
}
