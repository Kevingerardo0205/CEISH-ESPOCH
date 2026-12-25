import * as bcrypt from 'bcrypt';
import {
  hashRefreshToken,
  matchesRefreshTokenHash,
} from './refresh-token-hash';

describe('TSK-SEC-03 — hash del refresh token (HU-001 l, decisión 150)', () => {
  const token = 'a'.repeat(200);

  it('es el SHA-256 en hexadecimal (vector conocido)', () => {
    expect(hashRefreshToken('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });

  it('coincide solo con el token completo', () => {
    const hash = hashRefreshToken(token);
    expect(matchesRefreshTokenHash(token, hash)).toBe(true);
    expect(matchesRefreshTokenHash(`${token.slice(0, 199)}b`, hash)).toBe(
      false,
    );
    expect(matchesRefreshTokenHash(token.slice(0, 72), hash)).toBe(false);
  });

  it('un hash bcrypt anterior no coincide y no lanza error', async () => {
    const legacy = await bcrypt.hash(token, 4);
    expect(matchesRefreshTokenHash(token, legacy)).toBe(false);
  });
});
