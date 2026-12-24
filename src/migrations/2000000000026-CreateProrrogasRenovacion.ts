import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * TSK-016-SG14b — spec-003 RF-16.3/RF-16.4 (v1.7.57, decisión 139). Migración ADITIVA.
 * - Tabla seguimiento.prorrogas_renovacion: prórrogas de vencimiento otorgadas por la Secretaría
 *   sobre una solicitud de renovación APLAZADA (patrón de seguimiento.prorrogas_hito, SG11). Sin
 *   tope de prórrogas por solicitud (el pleno decide cada vez).
 * - Siembra plazo_prorroga_renovacion_dias = 15 en sistema.parametros_sistema con
 *   ON CONFLICT DO NOTHING (parámetro propio; no se reutiliza plazo_prorroga_hito_dias).
 */
const PARAMETRO_CLAVE = 'plazo_prorroga_renovacion_dias';
const PARAMETRO_VALOR = '15';
const PARAMETRO_DESC =
  'RF-16.4: días calendario por defecto de la prórroga de vencimiento de una solicitud de renovación aplazada por el pleno';

export class CreateProrrogasRenovacion2000000000026 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE seguimiento.prorrogas_renovacion (
        id serial NOT NULL,
        solicitud_renovacion_id bigint NOT NULL,
        numero_prorroga integer NOT NULL,
        dias_otorgados integer NOT NULL,
        fecha_vencimiento_anterior date NOT NULL,
        fecha_inicio date NOT NULL,
        fecha_fin date NOT NULL,
        otorgada_por_id integer NOT NULL,
        motivo text NULL,
        created_at timestamp with time zone NOT NULL DEFAULT now(),
        CONSTRAINT pk_prorrogas_renovacion PRIMARY KEY (id),
        CONSTRAINT fk_pr_solicitud_renovacion FOREIGN KEY (solicitud_renovacion_id)
          REFERENCES seguimiento.solicitudes_renovacion (id) ON DELETE CASCADE,
        CONSTRAINT fk_pr_otorgada_por FOREIGN KEY (otorgada_por_id)
          REFERENCES catalogos.usuarios (id),
        CONSTRAINT chk_pr_numero_prorroga CHECK (numero_prorroga >= 1),
        CONSTRAINT chk_pr_dias_otorgados CHECK (dias_otorgados >= 1),
        CONSTRAINT chk_pr_fechas CHECK (fecha_fin > fecha_vencimiento_anterior),
        CONSTRAINT uq_prorrogas_renovacion_numero UNIQUE (solicitud_renovacion_id, numero_prorroga)
      )
    `);

    await queryRunner.query(
      `INSERT INTO sistema.parametros_sistema (clave, valor, tipo_dato, descripcion)
       VALUES ($1, $2, 'INTEGER', $3)
       ON CONFLICT (clave) DO NOTHING`,
      [PARAMETRO_CLAVE, PARAMETRO_VALOR, PARAMETRO_DESC],
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const [{ filas }] = (await queryRunner.query(
      `SELECT count(*)::int AS filas FROM seguimiento.prorrogas_renovacion`,
    )) as Array<{ filas: number }>;
    if (filas > 0) {
      throw new Error(
        `SG14b: ${filas} fila(s) en seguimiento.prorrogas_renovacion; decidir antes de revertir`,
      );
    }

    await queryRunner.query(`DROP TABLE seguimiento.prorrogas_renovacion`);
    await queryRunner.query(
      `DELETE FROM sistema.parametros_sistema WHERE clave = $1`,
      [PARAMETRO_CLAVE],
    );
  }
}
