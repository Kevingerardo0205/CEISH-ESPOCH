import { isIP } from 'net';

/**
 * dos-defense.config.ts
 * Configuración centralizada del mecanismo de defensa contra ataques DoS de Capa 7.
 *
 * Normativa cubierta:
 *  - ISO/IEC 27002:2022 — Control 8.6 (Gestión de Capacidad)
 *  - NIST SP 800-53 Rev.5 — SC-5 (DoS Protection), SC-7 (Boundary Protection)
 *
 * Basado en: Caiza-Vega et al., "Controles de Disponibilidad y Defensa Activa
 * en Arquitecturas Web", ESPOCH 2026.
 */

export const DOS_DEFENSE_CONFIG = {
  // ── Sliding Window ──────────────────────────────────────────────────────
  /** Tamaño de la ventana temporal de evaluación — ISO 8.6 */
  VENTANA_MS: 60_000, // 1 minuto

  /** Límite global de peticiones por IP por ventana (endpoints generales) */
  MAX_PETICIONES: 60,

  /** Límite estricto para endpoints de autenticación (alta sensibilidad) */
  MAX_PETICIONES_AUTH: 10,

  /** Límite intermedio para endpoints de carga/reportes */
  MAX_PETICIONES_MEDIA: 30,

  // ── Blacklist automática por reincidencia — NIST SC-7 ──────────────────
  /** Número de infracciones consecutivas antes del bloqueo automático */
  MAX_INFRACCIONES: 3,

  /** Duración del bloqueo automático de IP en ms (5 minutos) */
  DURACION_BLOQUEO_MS: 300_000,

  // ── Limpieza periódica de memoria — ISO 8.6 ────────────────────────────
  /** Intervalo de limpieza del historial de IPs (2 minutos) */
  INTERVALO_LIMPIEZA_MS: 120_000,

  // ── Clasificación de endpoints ─────────────────────────────────────────
  /** Endpoints de autenticación — límite más estricto */
  AUTH_PATHS: [
    '/api/auth/login',
    '/api/auth/register',
    '/api/auth/forgot-password',
    '/api/auth/reset-password',
    '/api/auth/refresh',
    '/api/auth/confirm-email',
    '/api/auth/resend-confirmation',
    '/api/auth/setup-account',
  ],

  /** Endpoints de carga media — límite intermedio */
  MEDIA_PATHS: [
    '/api/protocols',
    '/api/documents',
    '/api/reports',
    '/api/resolutions',
  ],
} as const;

// ── Interfaces de tipos para el almacenamiento en memoria ──────────────────

/** Entrada en la blacklist de IPs bloqueadas */
export interface BlacklistEntry {
  /** Timestamp Unix de expiración del bloqueo */
  blockedUntil: number;
  /** Motivo del bloqueo (texto legible) */
  reason: string;
  /** Timestamp ISO del momento del bloqueo */
  blockedAt: string;
  /** Total de infracciones acumuladas por esta IP */
  violations: number;
}

/** Historial de requests de una IP en el Sliding Window */
export interface RequestHistoryEntry {
  /** Array de timestamps de cada request dentro de la ventana activa */
  timestamps: number[];
  /** Contador de infracciones totales (resets al desbloquear) */
  violations: number;
}

// ── Lista blanca de IPs (ISO/IEC 25010 — soporte a pruebas de carga) ───────
/** Nombre de la variable de entorno que define la lista blanca */
export const DOS_ALLOWLIST_ENV_VAR = 'DOS_ALLOWLIST_IPS';

/**
 * Parsea la variable DOS_ALLOWLIST_IPS (CSV) y devuelve el conjunto de IPs
 * autorizadas a saltar el rate limit y la blacklist del middleware.
 *
 * Reglas:
 *  - Vacía o ausente → Set vacío (comportamiento idéntico al actual).
 *  - Trim por entrada; descarta cadenas vacías entre comas.
 *  - Valida cada entrada con `net.isIP` (nativo de Node, sin dependencias).
 *  - Falla al arrancar con mensaje claro si una entrada no es IPv4/IPv6
 *    válida (mismo patrón que `requireEnv`: nombra la variable, no imprime
 *    valores sensibles salvo la IP malformada específica).
 *
 * Esta función NO corrige TSK-SEC-01 (ver plan.md:474); solo acompaña al
 * middleware, que la consume contra `req.socket.remoteAddress` para que la
 * allowlist no sea falsificable vía X-Forwarded-For.
 */
export function parseAllowlistIps(raw: string | undefined): Set<string> {
  if (raw === undefined || raw.trim() === '') {
    return new Set<string>();
  }

  const entries = raw
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);

  const invalid: string[] = [];
  const valid = new Set<string>();
  for (const entry of entries) {
    if (isIP(entry) === 0) {
      invalid.push(entry);
    } else {
      valid.add(entry);
    }
  }

  if (invalid.length > 0) {
    throw new Error(
      `[startup] La variable de entorno "${DOS_ALLOWLIST_ENV_VAR}" contiene ` +
        `entradas que no son IPv4 ni IPv6 válidas: ${invalid.join(', ')}. ` +
        `Corrige el valor en tu archivo .env antes de arrancar la aplicación.`,
    );
  }

  return valid;
}
