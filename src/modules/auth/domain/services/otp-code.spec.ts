import { generateOtpCode } from './otp-code';

describe('TSK-SEC-03 — código de 6 dígitos (HU-001 n, decisión 156)', () => {
  it('siempre tiene 6 dígitos entre 100000 y 999999 y no usa Math.random', () => {
    const random = jest.spyOn(Math, 'random');
    const codes = Array.from({ length: 2000 }, () => generateOtpCode());
    const calls = random.mock.calls.length;
    random.mockRestore();

    expect(calls).toBe(0);
    for (const code of codes) expect(code).toMatch(/^[1-9]\d{5}$/);
    expect(new Set(codes).size).toBeGreaterThan(1900);
  });
});
