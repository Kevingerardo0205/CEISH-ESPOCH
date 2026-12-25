import { randomInt } from 'crypto';

/** HU-001 n) decisión 156: código de 6 dígitos (100000 a 999999) de fuente criptográfica. */
export function generateOtpCode(): string {
  return randomInt(100000, 1000000).toString();
}
