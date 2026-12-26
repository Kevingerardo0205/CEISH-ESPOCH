import { getMetadataArgsStorage } from 'typeorm';
import { UserOrmEntity } from './user.entity.orm';

/** TSK-SEC-05 (HU-001 q, decisión 168): los hashes de una persona no se cargan por defecto. */
describe('UserOrmEntity — columnas secretas', () => {
  it.each([
    'passwordHash',
    'refreshTokenHash',
    'confirmationTokenHash',
    'resetPasswordTokenHash',
    'resetPasswordExpires',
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
  ])(
    '%s no tiene valor inicial: un save() sin cargarla no la borra',
    (propertyName) => {
      expect(
        new UserOrmEntity()[propertyName as keyof UserOrmEntity],
      ).toBeUndefined();
    },
  );
});
