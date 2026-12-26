import { getMetadataArgsStorage } from 'typeorm';
import { UserOrmEntity } from './user.entity.orm';

/**
 * TSK-SEC-05 (HU-001 q, decisión 168): los hashes de una persona no se cargan por defecto.
 * TSK-SEC-04 (HU-001 p, decisión 164): la última actividad, tampoco.
 */
describe('UserOrmEntity — columnas que no se cargan por defecto', () => {
  it.each([
    'passwordHash',
    'refreshTokenHash',
    'confirmationTokenHash',
    'resetPasswordTokenHash',
    'resetPasswordExpires',
    'lastAccess',
  ])('%s tiene select: false', (propertyName) => {
    const column = getMetadataArgsStorage().columns.find(
      (c) => c.target === UserOrmEntity && c.propertyName === propertyName,
    );
    expect(column?.options.select).toBe(false);
  });

  it.each([
    'refreshTokenHash',
    'confirmationTokenHash',
    'resetPasswordTokenHash',
    'resetPasswordExpires',
    'lastAccess',
  ])(
    '%s no tiene valor inicial: un save() sin cargarla no la borra',
    (propertyName) => {
      expect(
        new UserOrmEntity()[propertyName as keyof UserOrmEntity],
      ).toBeUndefined();
    },
  );
});
