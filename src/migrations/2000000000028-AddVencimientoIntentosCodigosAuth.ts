import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * TSK-SEC-03 — spec-001 HU-001 n) (v3.7.11, decisiones 157 y 158). Migración ADITIVA.
 *
 * Vencimiento del código de confirmación o invitación y contador de intentos de los códigos de
 * 6 dígitos. No toca `refresh_token_hash` ni los códigos pendientes: un código emitido antes de
 * esta versión queda con vencimiento NULL y la aplicación lo trata como vencido.
 */
export class AddVencimientoIntentosCodigosAuth2000000000028 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE catalogos.usuarios
        ADD COLUMN token_confirmacion_expira timestamptz NULL,
        ADD COLUMN token_confirmacion_intentos smallint NOT NULL DEFAULT 0,
        ADD COLUMN token_recuperacion_intentos smallint NOT NULL DEFAULT 0
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE catalogos.usuarios
        DROP COLUMN token_recuperacion_intentos,
        DROP COLUMN token_confirmacion_intentos,
        DROP COLUMN token_confirmacion_expira
    `);
  }
}
