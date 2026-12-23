import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * TSK-016-SG14 — spec-003 RF-16.1 a RF-16.3 (v1.7.54, decisión 127). Migración ADITIVA.
 *
 * Crea `seguimiento.solicitudes_renovacion`, la bitácora de solicitudes de renovación
 * del aval: una fila por solicitud; `fecha_vencimiento_aprobacion` es la ventana
 * (copia inmutable de la resolución vigente al momento de solicitar) y participa en
 * el índice único parcial que impide solicitudes duplicadas vivas por ventana.
 *
 * Estados (columna `estado` varchar(30) + CHECK):
 *   SOLICITADA → EN_PLENO → APROBADA
 *                         → RECHAZADA
 *
 * Vínculo con la agenda del pleno (columnas `convocatoria_id` y `convocatoria_protocolo_id`,
 * ambas NULL hasta que la Secretaría la incorpora a la Sección III).
 *
 * `down()` aborta si existen filas: así una reversión no borra solicitudes de usuarias
 * reales, igual que las migraciones SG09b/SG11.
 */
export class CreateSolicitudesRenovacion2000000000023 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE seguimiento.solicitudes_renovacion (
        id bigserial NOT NULL,
        protocolo_id integer NOT NULL,
        version_id integer NOT NULL,
        fecha_vencimiento_aprobacion date NOT NULL,
        fecha_solicitud timestamp with time zone NOT NULL DEFAULT now(),
        estado varchar(30) NOT NULL DEFAULT 'SOLICITADA',
        convocatoria_id uuid NULL,
        convocatoria_protocolo_id uuid NULL,
        observaciones text NULL,
        archivo_anexo25_clave varchar(500) NOT NULL,
        solicitada_por integer NOT NULL,
        pronunciada_por integer NULL,
        pronunciamiento_motivo text NULL,
        fecha_pronunciamiento timestamp with time zone NULL,
        created_at timestamp with time zone NOT NULL DEFAULT now(),
        updated_at timestamp with time zone NOT NULL DEFAULT now(),
        CONSTRAINT pk_solicitudes_renovacion PRIMARY KEY (id),
        CONSTRAINT fk_sr_protocolo FOREIGN KEY (protocolo_id)
          REFERENCES public.protocolos (id) ON DELETE RESTRICT,
        CONSTRAINT fk_sr_version FOREIGN KEY (version_id)
          REFERENCES public.versiones_protocolo (id) ON DELETE RESTRICT,
        CONSTRAINT fk_sr_convocatoria FOREIGN KEY (convocatoria_id)
          REFERENCES evaluacion.convocatorias (id) ON DELETE SET NULL,
        CONSTRAINT fk_sr_convocatoria_protocolo FOREIGN KEY (convocatoria_protocolo_id)
          REFERENCES evaluacion.convocatoria_protocolos (id) ON DELETE SET NULL,
        CONSTRAINT fk_sr_solicitada_por FOREIGN KEY (solicitada_por)
          REFERENCES catalogos.usuarios (id),
        CONSTRAINT fk_sr_pronunciada_por FOREIGN KEY (pronunciada_por)
          REFERENCES catalogos.usuarios (id),
        CONSTRAINT chk_sr_estado CHECK (
          estado IN ('SOLICITADA', 'EN_PLENO', 'APROBADA', 'RECHAZADA')
        )
      )
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX uq_solicitudes_renovacion_ventana_viva
        ON seguimiento.solicitudes_renovacion (protocolo_id, fecha_vencimiento_aprobacion)
        WHERE estado IN ('SOLICITADA', 'EN_PLENO', 'APROBADA')
    `);

    await queryRunner.query(`
      CREATE INDEX idx_solicitudes_renovacion_estado
        ON seguimiento.solicitudes_renovacion (estado)
    `);
    await queryRunner.query(`
      CREATE INDEX idx_solicitudes_renovacion_convocatoria
        ON seguimiento.solicitudes_renovacion (convocatoria_id)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const [{ filas }] = (await queryRunner.query(
      `SELECT count(*)::int AS filas FROM seguimiento.solicitudes_renovacion`,
    )) as Array<{ filas: number }>;
    if (filas > 0) {
      throw new Error(
        `SG14: ${filas} fila(s) en seguimiento.solicitudes_renovacion; decidir antes de revertir`,
      );
    }

    await queryRunner.query(`DROP TABLE seguimiento.solicitudes_renovacion`);
  }
}
