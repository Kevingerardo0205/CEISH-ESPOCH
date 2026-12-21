import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * TSK-016-SG11 — spec-003 RF-15.5 (v1.7.52, decisiones 121 a 123). Migración ADITIVA.
 * - Tabla seguimiento.prorrogas_hito: registro de prórrogas (máximo 3 por hito).
 * - Tabla seguimiento.alertas_prorroga_enviadas: avisos MITAD y 24H por prórroga.
 * - Siembra plazo_prorroga_hito_dias = 15 en sistema.parametros_sistema con ON CONFLICT DO NOTHING.
 */
const PARAMETRO_CLAVE = 'plazo_prorroga_hito_dias';
const PARAMETRO_VALOR = '15';
const PARAMETRO_DESC =
  'RF-15.5: días calendario por defecto para prórrogas de hitos vencidos de seguimiento';

export class CreateProrrogasHito2000000000019 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE seguimiento.prorrogas_hito (
        id serial NOT NULL,
        agenda_entregable_id integer NOT NULL,
        numero_prorroga integer NOT NULL,
        dias_otorgados integer NOT NULL,
        fecha_vencimiento_anterior date NOT NULL,
        fecha_inicio date NOT NULL,
        fecha_fin date NOT NULL,
        otorgada_por_id integer NOT NULL,
        motivo text NULL,
        created_at timestamp with time zone NOT NULL DEFAULT now(),
        CONSTRAINT pk_prorrogas_hito PRIMARY KEY (id),
        CONSTRAINT fk_ph_agenda_entregable FOREIGN KEY (agenda_entregable_id)
          REFERENCES seguimiento.agenda_entregables (id) ON DELETE CASCADE,
        CONSTRAINT fk_ph_otorgada_por FOREIGN KEY (otorgada_por_id)
          REFERENCES catalogos.usuarios (id),
        CONSTRAINT chk_ph_numero_prorroga CHECK (numero_prorroga BETWEEN 1 AND 3),
        CONSTRAINT uq_prorrogas_hito_numero UNIQUE (agenda_entregable_id, numero_prorroga)
      )
    `);

    await queryRunner.query(`
      CREATE TABLE seguimiento.alertas_prorroga_enviadas (
        id serial NOT NULL,
        prorroga_id integer NOT NULL,
        offset_tipo varchar(10) NOT NULL,
        enviada_en timestamp with time zone NOT NULL DEFAULT now(),
        CONSTRAINT pk_alertas_prorroga_enviadas PRIMARY KEY (id),
        CONSTRAINT fk_ape_prorroga FOREIGN KEY (prorroga_id)
          REFERENCES seguimiento.prorrogas_hito (id) ON DELETE CASCADE,
        CONSTRAINT chk_ape_offset_tipo CHECK (offset_tipo IN ('MITAD', '24H')),
        CONSTRAINT uq_alertas_prorroga_offset UNIQUE (prorroga_id, offset_tipo)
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
    const [{ filasProrrogas }] = (await queryRunner.query(
      `SELECT count(*)::int AS "filasProrrogas" FROM seguimiento.prorrogas_hito`,
    )) as Array<{ filasProrrogas: number }>;
    if (filasProrrogas > 0) {
      throw new Error(
        `SG11: ${filasProrrogas} fila(s) en seguimiento.prorrogas_hito; decidir antes de revertir`,
      );
    }

    const [{ filasAlertas }] = (await queryRunner.query(
      `SELECT count(*)::int AS "filasAlertas" FROM seguimiento.alertas_prorroga_enviadas`,
    )) as Array<{ filasAlertas: number }>;
    if (filasAlertas > 0) {
      throw new Error(
        `SG11: ${filasAlertas} fila(s) en seguimiento.alertas_prorroga_enviadas; decidir antes de revertir`,
      );
    }

    await queryRunner.query(`DROP TABLE seguimiento.alertas_prorroga_enviadas`);
    await queryRunner.query(`DROP TABLE seguimiento.prorrogas_hito`);
    await queryRunner.query(
      `DELETE FROM sistema.parametros_sistema WHERE clave = $1`,
      [PARAMETRO_CLAVE],
    );
  }
}
