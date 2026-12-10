import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * TSK-016-SG06 — spec-003 RF-15.2 (v1.7.33). Migración ADITIVA de ESQUEMA y DATOS.
 * - Tabla seguimiento.informes_entregados: entregas del investigador para un hito de
 *   seguimiento.agenda_entregables. Varias por hito (historial), pero solo una sin
 *   pronunciamiento a la vez (índice único parcial uq_ie_hito_en_revision).
 *   pronunciamiento NULL o APROBADO | OBSERVADO | CIERRE_DEFINITIVO (RF-15.3, sin CONVALIDADO).
 *   Sin convocatoria_id: el enlace con la convocatoria (UUID) se decide en SG08.
 *   Fechas timestamp sin zona, igual que agenda_entregables.
 * - Siembra en catalogos.tipos_documento ANEXO_17, ANEXO_18 e INFORME_INICIO con el patrón de
 *   2000000000003: WHERE NOT EXISTS por codigo_anexo (incluye filas con eliminado_en) y sin
 *   tipo_documento_estudio, para que no aparezcan como requisito del investigador.
 * - Las tablas legacy del schema seguimiento no se modifican.
 * No contiene BEGIN/COMMIT: TypeORM ejecuta cada migración en transacción.
 * down(): aborta si informes_entregados tiene filas o si algún documento o relación referencia
 * los 3 tipos de documento; si no, borra los 3 tipos y la tabla.
 */
const TIPOS_DOCUMENTO_SEGUIMIENTO: ReadonlyArray<{
  code: string;
  name: string;
}> = [
  { code: 'ANEXO_17', name: 'Informe periódico de avance' },
  { code: 'ANEXO_18', name: 'Informe final' },
  { code: 'INFORME_INICIO', name: 'Informe de inicio de actividades' },
];

export class CreateInformesEntregados2000000000009 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE seguimiento.informes_entregados (
        id                    serial NOT NULL,
        agenda_entregable_id  integer NOT NULL,
        protocolo_id          integer NOT NULL,
        subido_por            integer NOT NULL,
        ruta_archivo          character varying(500) NOT NULL,
        fecha_entrega         timestamp without time zone NOT NULL DEFAULT now(),
        pronunciamiento       character varying(30) NULL,
        fecha_pronunciamiento timestamp without time zone NULL,
        created_at            timestamp without time zone NOT NULL DEFAULT now(),
        updated_at            timestamp without time zone NOT NULL DEFAULT now(),
        CONSTRAINT pk_informes_entregados
          PRIMARY KEY (id),
        CONSTRAINT ck_ie_pronunciamiento
          CHECK (pronunciamiento IN ('APROBADO', 'OBSERVADO', 'CIERRE_DEFINITIVO')),
        CONSTRAINT fk_ie_agenda_entregable
          FOREIGN KEY (agenda_entregable_id)
          REFERENCES seguimiento.agenda_entregables (id),
        CONSTRAINT fk_ie_protocolo
          FOREIGN KEY (protocolo_id)
          REFERENCES public.protocolos (id),
        CONSTRAINT fk_ie_subido_por
          FOREIGN KEY (subido_por)
          REFERENCES catalogos.usuarios (id)
      )
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX uq_ie_hito_en_revision
        ON seguimiento.informes_entregados (agenda_entregable_id)
        WHERE pronunciamiento IS NULL
    `);

    await queryRunner.query(`
      CREATE INDEX idx_ie_agenda_entregable_id
        ON seguimiento.informes_entregados (agenda_entregable_id)
    `);

    await queryRunner.query(`
      CREATE INDEX idx_ie_protocolo_id
        ON seguimiento.informes_entregados (protocolo_id)
    `);

    for (const tipo of TIPOS_DOCUMENTO_SEGUIMIENTO) {
      await queryRunner.query(
        `INSERT INTO catalogos.tipos_documento
           (nombre, codigo_anexo, es_obligatorio, es_condicional, condicion_json, tipo_estudio_aplica)
         SELECT $1::varchar, $2::varchar, false, false, NULL::jsonb, NULL::jsonb
          WHERE NOT EXISTS (
            SELECT 1 FROM catalogos.tipos_documento WHERE codigo_anexo = $2::varchar
          )`,
        [tipo.name, tipo.code],
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const codigos = TIPOS_DOCUMENTO_SEGUIMIENTO.map((t) => t.code);

    await queryRunner.query(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM seguimiento.informes_entregados LIMIT 1) THEN
          RAISE EXCEPTION 'SG06: hay filas en seguimiento.informes_entregados; decidir antes de revertir';
        END IF;
      END $$
    `);

    const [{ referencias }] = (await queryRunner.query(
      `SELECT (
         (SELECT count(*) FROM recepcion.documentos d
           JOIN catalogos.tipos_documento t ON t.id = d.tipo_documento_id
          WHERE t.codigo_anexo = ANY($1))
         +
         (SELECT count(*) FROM catalogos.tipo_documento_estudio r
           JOIN catalogos.tipos_documento t ON t.id = r.tipo_documento_id
          WHERE t.codigo_anexo = ANY($1))
       )::int AS referencias`,
      [codigos],
    )) as Array<{ referencias: number }>;
    if (referencias > 0) {
      throw new Error(
        `SG06: ${referencias} fila(s) referencian los tipos de documento ${codigos.join(', ')}; decidir antes de revertir`,
      );
    }

    await queryRunner.query(
      `DELETE FROM catalogos.tipos_documento WHERE codigo_anexo = ANY($1)`,
      [codigos],
    );

    await queryRunner.query(`DROP TABLE seguimiento.informes_entregados`);
  }
}
