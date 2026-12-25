import { createHash, timingSafeEqual } from 'crypto';

/**
 * HU-001 l) decisión 150: SHA-256 (hexadecimal) del refresh token completo.
 * No se usa bcrypt porque solo considera los primeros 72 bytes, y en un JWT ese
 * tramo no depende de la firma ni del vencimiento.
 */
export function hashRefreshToken(refreshToken: string): string {
  return createHash('sha256').update(refreshToken, 'utf8').digest('hex');
}

/** Compara en tiempo constante; un hash de otra longitud (bcrypt anterior) no coincide. */
export function matchesRefreshTokenHash(
  refreshToken: string,
  storedHash: string,
): boolean {
  const actual = Buffer.from(hashRefreshToken(refreshToken), 'utf8');
  const stored = Buffer.from(storedHash, 'utf8');
  return actual.length === stored.length && timingSafeEqual(actual, stored);
}
