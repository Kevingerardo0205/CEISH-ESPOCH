/**
 * HU-001 l) y n) Códigos estables de los rechazos de la renovación de sesión y de los
 * códigos de 6 dígitos. Los del login están en LoginErrorCode.
 */
export enum AuthErrorCode {
  INVALID_REFRESH_TOKEN = 'INVALID_REFRESH_TOKEN',
  CODE_INVALID = 'CODE_INVALID',
  CODE_EXPIRED = 'CODE_EXPIRED',
  CODE_ATTEMPTS_EXCEEDED = 'CODE_ATTEMPTS_EXCEEDED',
}

export const AUTH_ERROR_MESSAGES: Readonly<Record<AuthErrorCode, string>> = {
  [AuthErrorCode.INVALID_REFRESH_TOKEN]:
    'Su sesión ha expirado. Inicie sesión nuevamente.',
  [AuthErrorCode.CODE_INVALID]:
    'Código inválido o expirado. Solicite uno nuevo.',
  [AuthErrorCode.CODE_EXPIRED]: 'El código ha expirado. Solicite uno nuevo.',
  [AuthErrorCode.CODE_ATTEMPTS_EXCEEDED]:
    'Se superó el número máximo de intentos. Solicite un código nuevo.',
};
