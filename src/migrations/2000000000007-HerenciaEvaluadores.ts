import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * TSK-015-N28-6c-1 — spec-003 RF-14.15 (P8, opción A). Migración ADITIVA de ESQUEMA.
 * - Tabla evaluacion.herencia_evaluadores: una fila por evaluador de origen de cada versión heredada.
 *   motivo_omision y momento quedan en NULL si el evaluador se heredó.
 * - UNIQUE (version_id, evaluador_id), que sirve además de índice por versión.
 * - FK en cascada a la versión nueva y a la asignación de origen; el perfil pasa a NULL si se borra.
 * - Sin backfill: las versiones ya creadas quedan sin historial.
 * No contiene BEGIN/COMMIT: TypeORM ejecuta cada migración en transacción.
 * down(): elimina la tabla. Aborta si tiene filas, para no perder datos en silencio; en ese caso hay
 * que decidir antes qué hacer con ellas.
 */
export class HerenciaEvaluadores2000000000007 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE evaluacion.herencia_evaluadores (
        id serial NOT NULL,
        version_id integer NOT NULL,
        evaluador_id integer NOT NULL,
        asignacion_origen_id integer NOT NULL,
        perfil_id integer NULL,
        motivo_omision character varying(30) NULL,
        momento character varying(20) NULL,
        creado_en timestamp with time zone NOT NULL DEFAULT now(),
        CONSTRAINT pk_herencia_evaluadores PRIMARY KEY (id),
        CONSTRAINT uq_herencia_evaluadores_version_evaluador
          UNIQUE (version_id, evaluador_id),
        CONSTRAINT ck_herencia_evaluadores_motivo
          CHECK (motivo_omision IS NULL OR motivo_omision IN
            ('USUARIO_INACTIVO', 'SIN_ROL_EVALUADOR', 'PERFIL_INACTIVO')),
        CONSTRAINT ck_herencia_evaluadores_momento
          CHECK (momento IS NULL OR momento IN ('COPIA', 'ACTIVACION')),
        CONSTRAINT ck_herencia_evaluadores_coherencia
          CHECK ((motivo_omision IS NULL) = (momento IS NULL)),
        CONSTRAINT fk_herencia_evaluadores_version
          FOREIGN KEY (version_id)
          REFERENCES public.versiones_protocolo(id) ON DELETE CASCADE,
        CONSTRAINT fk_herencia_evaluadores_evaluador
          FOREIGN KEY (evaluador_id) REFERENCES catalogos.usuarios(id),
        CONSTRAINT fk_herencia_evaluadores_asignacion_origen
          FOREIGN KEY (asignacion_origen_id)
          REFERENCES evaluacion.asignaciones_evaluacion(id) ON DELETE CASCADE,
        CONSTRAINT fk_herencia_evaluadores_perfil
          FOREIGN KEY (perfil_id)
          REFERENCES catalogos.perfiles_evaluador(id) ON DELETE SET NULL
      )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM evaluacion.herencia_evaluadores) THEN
          RAISE EXCEPTION 'N28-6c-1: hay filas en evaluacion.herencia_evaluadores; decidir antes de revertir';
        END IF;
      END $$;
    `);
    await queryRunner.query(`DROP TABLE evaluacion.herencia_evaluadores`);
  }
}
