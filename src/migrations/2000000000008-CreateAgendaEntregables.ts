import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * TSK-016-SG02 — spec-003 RF-15.1. Migración ADITIVA de ESQUEMA.
 * - Tabla seguimiento.agenda_entregables: hitos de seguimiento post-aprobación de un protocolo.
 *   tipo_hito: INFORME_INICIO | INFORME_AVANCE | INFORME_FINAL.
 *   numero_secuencia NOT NULL: 1 para INFORME_INICIO e INFORME_FINAL; 1, 2, 3… para INFORME_AVANCE.
 *   estado: PENDIENTE | PRESENTADO | APROBADO | OBSERVADO | CIERRE_DEFINITIVO | VENCIDO.
 *   UNIQUE (protocolo_id, tipo_hito, numero_secuencia) garantiza unicidad del hito por protocolo.
 *   Índice parcial WHERE estado = 'PENDIENTE' para el cron de vencimiento SG11.
 * - Columna resolucion.resoluciones.fecha_vencimiento_aprobacion DATE NULL.
 *   Su valor lo escribe SG03 (protocolos.fecha_aprobacion + vigencia_aprobacion_anios años).
 * - Sin backfill: las aprobaciones existentes quedan sin agenda ni fecha de vencimiento.
 * - Las tablas legacy del schema seguimiento (seguimientos, informes_seguimiento, informe_documento,
 *   eventos_adversos) no se modifican.
 * No contiene BEGIN/COMMIT: TypeORM ejecuta cada migración en transacción.
 * down(): elimina la tabla y la columna; aborta si la tabla tiene filas para no perder datos.
 */
export class CreateAgendaEntregables2000000000008 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE seguimiento.agenda_entregables (
        id                serial NOT NULL,
        protocolo_id      integer NOT NULL,
        tipo_hito         character varying(30) NOT NULL,
        numero_secuencia  integer NOT NULL,
        fecha_vencimiento date NOT NULL,
        estado            character varying(30) NOT NULL DEFAULT 'PENDIENTE',
        created_at        timestamp without time zone NOT NULL DEFAULT now(),
        updated_at        timestamp without time zone NOT NULL DEFAULT now(),
        CONSTRAINT pk_agenda_entregables
          PRIMARY KEY (id),
        CONSTRAINT uq_ae_protocolo_hito_seq
          UNIQUE (protocolo_id, tipo_hito, numero_secuencia),
        CONSTRAINT ck_ae_tipo_hito
          CHECK (tipo_hito IN ('INFORME_INICIO', 'INFORME_AVANCE', 'INFORME_FINAL')),
        CONSTRAINT ck_ae_estado
          CHECK (estado IN ('PENDIENTE', 'PRESENTADO', 'APROBADO', 'OBSERVADO',
                            'CIERRE_DEFINITIVO', 'VENCIDO')),
        CONSTRAINT fk_ae_protocolo
          FOREIGN KEY (protocolo_id)
          REFERENCES public.protocolos (id)
      )
    `);

    await queryRunner.query(`
      CREATE INDEX idx_ae_protocolo_id
        ON seguimiento.agenda_entregables (protocolo_id)
    `);

    await queryRunner.query(`
      CREATE INDEX idx_ae_pendientes_vencimiento
        ON seguimiento.agenda_entregables (estado, fecha_vencimiento)
        WHERE estado = 'PENDIENTE'
    `);

    await queryRunner.query(`
      ALTER TABLE resolucion.resoluciones
        ADD COLUMN IF NOT EXISTS fecha_vencimiento_aprobacion date NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM seguimiento.agenda_entregables LIMIT 1) THEN
          RAISE EXCEPTION 'SG02: hay filas en seguimiento.agenda_entregables; decidir antes de revertir';
        END IF;
      END $$
    `);

    await queryRunner.query(`DROP TABLE seguimiento.agenda_entregables`);

    await queryRunner.query(`
      ALTER TABLE resolucion.resoluciones
        DROP COLUMN IF EXISTS fecha_vencimiento_aprobacion
    `);
  }
}
