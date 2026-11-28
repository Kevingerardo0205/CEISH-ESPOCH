import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * TSK-015-N28-1 (PR-1) — spec-003 RF-14.9, RF-14.10 (v1.7.1). Migración de ESQUEMA Y DATOS ACOTADA.
 * - Guarda: versiones duplicadas (protocolo_id, numero_version) aborta.
 * - Ganadora por (protocolo, clave), clave = COALESCE(NULLIF(btrim(codigo_requisito), ''), nombre_requisito):
 *   1) nombre en catalogos.tipos_documento.nombre; 2) estado más avanzado
 *   (APROBADO > PRESENTADO > PENDIENTE > RECHAZADO > NO_APLICA > NO_PRESENTADO); 3) id menor.
 * - Guarda: una perdedora con filas en recepcion.documentos aborta con mensaje propio. La FK de documentos
 *   (sin ON DELETE) impediría el DELETE de todos modos; la guarda solo da el mensaje explícito.
 * - Perdedoras: se copian a public.protocolo_requisitos_respaldo_n28 y después se eliminan (DELETE real).
 * - Columna version_id nullable, FK a versiones_protocolo, backfill a la versión 1 (y documentos con requisito
 *   sin version_id a la versión de su requisito).
 * - Índice único (protocolo_id, version_id, clave) y restricción única (protocolo_id, numero_version).
 * No contiene BEGIN/COMMIT: TypeORM ejecuta cada migración en transacción.
 * down(): restaura las perdedoras desde el respaldo y quita restricción, índice, FK y columna.
 * Conserva la tabla de respaldo. No revierte version_id de documentos (ver RF-14.10).
 */
export class ProtocoloRequisitosVersion2000000000005 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1. Guarda: versiones duplicadas.
    await queryRunner.query(`
      DO $$
      BEGIN
        IF EXISTS (
          SELECT 1 FROM public.versiones_protocolo
          WHERE numero_version IS NOT NULL
          GROUP BY protocolo_id, numero_version
          HAVING count(*) > 1
        ) THEN
          RAISE EXCEPTION 'N28-1: hay versiones duplicadas (protocolo_id, numero_version); corregir antes de migrar';
        END IF;
      END $$;
    `);

    // 2. Perdedoras (no ganadoras de su grupo de duplicados).
    await queryRunner.query(`DROP TABLE IF EXISTS tmp_n28_perdedoras`);
    await queryRunner.query(`
      CREATE TEMP TABLE tmp_n28_perdedoras ON COMMIT DROP AS
      WITH r AS (
        SELECT p.id, p.protocolo_id,
          COALESCE(NULLIF(btrim(p.codigo_requisito), ''), p.nombre_requisito) AS clave,
          p.estado,
          EXISTS (
            SELECT 1 FROM catalogos.tipos_documento t WHERE t.nombre = p.nombre_requisito
          ) AS en_catalogo
        FROM public.protocolo_requisitos p
      ),
      ranked AS (
        SELECT r.id, r.protocolo_id, r.clave,
          count(*) OVER (PARTITION BY r.protocolo_id, r.clave) AS n,
          row_number() OVER (
            PARTITION BY r.protocolo_id, r.clave
            ORDER BY r.en_catalogo DESC,
              CASE r.estado::text
                WHEN 'APROBADO' THEN 1
                WHEN 'PRESENTADO' THEN 2
                WHEN 'PENDIENTE' THEN 3
                WHEN 'RECHAZADO' THEN 4
                WHEN 'NO_APLICA' THEN 5
                WHEN 'NO_PRESENTADO' THEN 6
                ELSE 7
              END,
              r.id
          ) AS pos
        FROM r
      )
      SELECT id, protocolo_id, clave FROM ranked WHERE n > 1 AND pos > 1
    `);

    // 3. Guarda: ninguna perdedora puede tener documentos.
    await queryRunner.query(`
      DO $$
      BEGIN
        IF EXISTS (
          SELECT 1 FROM recepcion.documentos d
          JOIN tmp_n28_perdedoras t ON t.id = d.requisito_id
        ) THEN
          RAISE EXCEPTION 'N28-1: una fila perdedora tiene documentos; no se elimina (RF-14.10)';
        END IF;
      END $$;
    `);

    // 4. Respaldo (aditivo, idempotente).
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS public.protocolo_requisitos_respaldo_n28
        (LIKE public.protocolo_requisitos)
    `);
    await queryRunner.query(`
      ALTER TABLE public.protocolo_requisitos_respaldo_n28
        ADD COLUMN IF NOT EXISTS respaldado_en timestamptz NOT NULL DEFAULT now()
    `);
    await queryRunner.query(`
      INSERT INTO public.protocolo_requisitos_respaldo_n28
        (id, creado_en, actualizado_en, eliminado_en, codigo_requisito, nombre_requisito,
         estado, numero_paginas, observaciones, protocolo_id)
      SELECT p.id, p.creado_en, p.actualizado_en, p.eliminado_en, p.codigo_requisito, p.nombre_requisito,
             p.estado, p.numero_paginas, p.observaciones, p.protocolo_id
      FROM public.protocolo_requisitos p
      WHERE p.id IN (SELECT id FROM tmp_n28_perdedoras)
        AND NOT EXISTS (
          SELECT 1 FROM public.protocolo_requisitos_respaldo_n28 b WHERE b.id = p.id
        )
    `);

    // 5. DELETE real de las perdedoras.
    await queryRunner.query(`
      DELETE FROM public.protocolo_requisitos
      WHERE id IN (SELECT id FROM tmp_n28_perdedoras)
    `);

    // 6. Columna version_id nullable con FK.
    await queryRunner.query(`
      ALTER TABLE public.protocolo_requisitos
        ADD COLUMN IF NOT EXISTS version_id integer NULL
    `);
    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'fk_protocolo_requisitos_version'
        ) THEN
          ALTER TABLE public.protocolo_requisitos
            ADD CONSTRAINT fk_protocolo_requisitos_version
            FOREIGN KEY (version_id) REFERENCES public.versiones_protocolo(id);
        END IF;
      END $$;
    `);

    // 7. Backfill a la versión 1 y vinculación de documentos con requisito sin version_id.
    await queryRunner.query(`
      UPDATE public.protocolo_requisitos p
      SET version_id = v.id
      FROM public.versiones_protocolo v
      WHERE v.protocolo_id = p.protocolo_id
        AND v.numero_version = 1
        AND p.version_id IS NULL
    `);
    await queryRunner.query(`
      UPDATE recepcion.documentos d
      SET version_id = p.version_id
      FROM public.protocolo_requisitos p
      WHERE d.requisito_id = p.id
        AND d.version_id IS NULL
        AND p.version_id IS NOT NULL
    `);

    // 8. Guarda: toda fila debe tener versión.
    await queryRunner.query(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM public.protocolo_requisitos WHERE version_id IS NULL) THEN
          RAISE EXCEPTION 'N28-1: quedan filas de protocolo_requisitos sin version_id (protocolo sin versión 1)';
        END IF;
      END $$;
    `);

    // 9. Índice único con expresión (clave normalizada).
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS uq_protocolo_requisitos_version_clave
        ON public.protocolo_requisitos (
          protocolo_id,
          version_id,
          (COALESCE(NULLIF(btrim(codigo_requisito), ''), nombre_requisito))
        )
    `);

    // 10. Restricción única en versiones_protocolo.
    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'uq_versiones_protocolo_numero'
        ) THEN
          ALTER TABLE public.versiones_protocolo
            ADD CONSTRAINT uq_versiones_protocolo_numero UNIQUE (protocolo_id, numero_version);
        END IF;
      END $$;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE public.versiones_protocolo
        DROP CONSTRAINT IF EXISTS uq_versiones_protocolo_numero
    `);
    await queryRunner.query(`
      DROP INDEX IF EXISTS public.uq_protocolo_requisitos_version_clave
    `);
    await queryRunner.query(`
      INSERT INTO public.protocolo_requisitos
        (id, creado_en, actualizado_en, eliminado_en, codigo_requisito, nombre_requisito,
         estado, numero_paginas, observaciones, protocolo_id)
      SELECT b.id, b.creado_en, b.actualizado_en, b.eliminado_en, b.codigo_requisito, b.nombre_requisito,
             b.estado, b.numero_paginas, b.observaciones, b.protocolo_id
      FROM public.protocolo_requisitos_respaldo_n28 b
      WHERE NOT EXISTS (
        SELECT 1 FROM public.protocolo_requisitos p WHERE p.id = b.id
      )
    `);
    await queryRunner.query(`
      ALTER TABLE public.protocolo_requisitos
        DROP CONSTRAINT IF EXISTS fk_protocolo_requisitos_version
    `);
    await queryRunner.query(`
      ALTER TABLE public.protocolo_requisitos
        DROP COLUMN IF EXISTS version_id
    `);
  }
}
