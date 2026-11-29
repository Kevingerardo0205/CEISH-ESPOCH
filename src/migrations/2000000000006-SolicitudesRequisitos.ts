import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * TSK-015-N28-4 — spec-003 RF-14.3, RF-14.4 (v1.7.4). Migración ADITIVA de ESQUEMA.
 * - Cuatro columnas nullable en public.protocolo_requisitos: solicitud_tipo, solicitud_origen,
 *   solicitado_por (FK a catalogos.usuarios(id), sin cascada) y solicitado_en (timestamptz).
 * - CHECK de dominio para solicitud_tipo (CORREGIR | AGREGAR) y solicitud_origen (RECEPCION | CARTA).
 * - CHECK de coherencia: las cuatro columnas son NULL o todas están informadas.
 * - Sin backfill: ninguna fila existente tiene solicitud. observacion_origen_id se difiere a N29.
 * No contiene BEGIN/COMMIT: TypeORM ejecuta cada migración en transacción.
 * down(): elimina restricciones y columnas. Aborta si hay solicitudes registradas, para no perder datos
 * en silencio; en ese caso hay que decidir antes qué hacer con ellas.
 */
export class SolicitudesRequisitos2000000000006 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE public.protocolo_requisitos
        ADD COLUMN solicitud_tipo character varying(20) NULL,
        ADD COLUMN solicitud_origen character varying(20) NULL,
        ADD COLUMN solicitado_por integer NULL,
        ADD COLUMN solicitado_en timestamp with time zone NULL
    `);
    await queryRunner.query(`
      ALTER TABLE public.protocolo_requisitos
        ADD CONSTRAINT ck_protocolo_requisitos_solicitud_tipo
          CHECK (solicitud_tipo IS NULL OR solicitud_tipo IN ('CORREGIR', 'AGREGAR')),
        ADD CONSTRAINT ck_protocolo_requisitos_solicitud_origen
          CHECK (solicitud_origen IS NULL OR solicitud_origen IN ('RECEPCION', 'CARTA')),
        ADD CONSTRAINT ck_protocolo_requisitos_solicitud_coherencia
          CHECK (
            (solicitud_tipo IS NULL AND solicitud_origen IS NULL
              AND solicitado_por IS NULL AND solicitado_en IS NULL)
            OR (solicitud_tipo IS NOT NULL AND solicitud_origen IS NOT NULL
              AND solicitado_por IS NOT NULL AND solicitado_en IS NOT NULL)
          ),
        ADD CONSTRAINT fk_protocolo_requisitos_solicitado_por
          FOREIGN KEY (solicitado_por) REFERENCES catalogos.usuarios(id)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DO $$
      BEGIN
        IF EXISTS (
          SELECT 1 FROM public.protocolo_requisitos WHERE solicitud_tipo IS NOT NULL
        ) THEN
          RAISE EXCEPTION 'N28-4: hay solicitudes registradas en protocolo_requisitos; decidir antes de revertir';
        END IF;
      END $$;
    `);
    await queryRunner.query(`
      ALTER TABLE public.protocolo_requisitos
        DROP CONSTRAINT IF EXISTS fk_protocolo_requisitos_solicitado_por,
        DROP CONSTRAINT IF EXISTS ck_protocolo_requisitos_solicitud_coherencia,
        DROP CONSTRAINT IF EXISTS ck_protocolo_requisitos_solicitud_origen,
        DROP CONSTRAINT IF EXISTS ck_protocolo_requisitos_solicitud_tipo
    `);
    await queryRunner.query(`
      ALTER TABLE public.protocolo_requisitos
        DROP COLUMN IF EXISTS solicitado_en,
        DROP COLUMN IF EXISTS solicitado_por,
        DROP COLUMN IF EXISTS solicitud_origen,
        DROP COLUMN IF EXISTS solicitud_tipo
    `);
  }
}
