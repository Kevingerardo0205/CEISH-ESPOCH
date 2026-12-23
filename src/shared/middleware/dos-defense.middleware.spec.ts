import 'reflect-metadata';
import type { Request, Response } from 'express';
import { DosDefenseMiddleware } from './dos-defense.middleware';
import {
  DOS_ALLOWLIST_ENV_VAR,
  DOS_DEFENSE_CONFIG,
  parseAllowlistIps,
} from './dos-defense.config';
import type { AuditService } from '../../modules/audit/application/services/audit.service';

const ALLOW_IP = '10.0.0.5';
const OTHER_IP = '203.0.113.9';

function makeAudit(): { createLog: jest.Mock } {
  return {
    createLog: jest.fn().mockResolvedValue(undefined),
  };
}

function buildReq(opts: {
  path?: string;
  method?: string;
  socketIp?: string | undefined;
  forwardedFor?: string | undefined;
  cfConnectingIp?: string | undefined;
}): Request {
  const req = {
    path: opts.path ?? '/api/auth/login',
    method: opts.method ?? 'POST',
    headers: {} as Record<string, string | undefined>,
    socket: { remoteAddress: opts.socketIp } as Request['socket'],
    ip: opts.socketIp,
  } as unknown as Request;
  if (opts.forwardedFor !== undefined) {
    (req.headers as Record<string, string>)['x-forwarded-for'] =
      opts.forwardedFor;
  }
  if (opts.cfConnectingIp !== undefined) {
    (req.headers as Record<string, string>)['cf-connecting-ip'] =
      opts.cfConnectingIp;
  }
  return req;
}

interface CapturedResponse extends Response {
  statusCode: number;
  body: unknown;
  capturedHeaders: Record<string, string | number>;
}

function buildRes(): CapturedResponse {
  const res = {
    statusCode: 200,
    body: undefined as unknown,
    capturedHeaders: {} as Record<string, string | number>,
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    json(body: unknown) {
      res.body = body;
      return res;
    },
    setHeader(name: string, value: string | number) {
      res.capturedHeaders[name] = value;
      return res;
    },
  };
  return res as unknown as CapturedResponse;
}

function runWithAllowlist<T>(value: string | undefined, fn: () => T): T {
  const original = process.env[DOS_ALLOWLIST_ENV_VAR];
  if (value === undefined) {
    delete process.env[DOS_ALLOWLIST_ENV_VAR];
  } else {
    process.env[DOS_ALLOWLIST_ENV_VAR] = value;
  }
  try {
    return fn();
  } finally {
    if (original === undefined) {
      delete process.env[DOS_ALLOWLIST_ENV_VAR];
    } else {
      process.env[DOS_ALLOWLIST_ENV_VAR] = original;
    }
  }
}

describe('parseAllowlistIps', () => {
  it('devuelve Set vacío cuando la variable es undefined', () => {
    expect(parseAllowlistIps(undefined).size).toBe(0);
  });

  it('devuelve Set vacío cuando la variable es string vacío', () => {
    expect(parseAllowlistIps('').size).toBe(0);
  });

  it('devuelve Set vacío cuando solo hay espacios', () => {
    expect(parseAllowlistIps('   ').size).toBe(0);
  });

  it('parsea IPv4 y IPv6 válidas descartando entradas vacías y espacios', () => {
    const result = parseAllowlistIps('10.0.0.5, ::1 , , 192.168.1.1 ');
    expect(result.has('10.0.0.5')).toBe(true);
    expect(result.has('::1')).toBe(true);
    expect(result.has('192.168.1.1')).toBe(true);
    expect(result.size).toBe(3);
  });

  it('falla al arrancar con mensaje claro si una IP es malformada', () => {
    expect(() => parseAllowlistIps('10.0.0.5,999.999.999.999')).toThrow(
      /DOS_ALLOWLIST_IPS/,
    );
    expect(() => parseAllowlistIps('10.0.0.5,999.999.999.999')).toThrow(
      /999\.999\.999\.999/,
    );
  });

  it('falla con texto cualquiera que no sea IP', () => {
    expect(() => parseAllowlistIps('no-es-una-ip')).toThrow(
      /DOS_ALLOWLIST_IPS/,
    );
  });
});

describe('DosDefenseMiddleware — allowlist', () => {
  describe('con DOS_ALLOWLIST_IPS vacía', () => {
    it('una IP normal sigue limitada a MAX_PETICIONES_AUTH en /api/auth/login y luego 429', () => {
      runWithAllowlist(undefined, () => {
        const audit = makeAudit();
        const mw = new DosDefenseMiddleware(audit as unknown as AuditService);

        let blocked429 = false;
        for (
          let i = 0;
          i < DOS_DEFENSE_CONFIG.MAX_PETICIONES_AUTH + 1;
          i += 1
        ) {
          const req = buildReq({ socketIp: OTHER_IP });
          const res = buildRes();
          const next = jest.fn();
          mw.use(req, res, next);
          if ((res as unknown as { statusCode: number }).statusCode === 429) {
            blocked429 = true;
            break;
          }
        }
        expect(blocked429).toBe(true);
      });
    });

    it('tras 3 infracciones la IP cae en blacklist (403) durante 5 minutos', () => {
      runWithAllowlist(undefined, () => {
        const audit = makeAudit();
        const mw = new DosDefenseMiddleware(audit as unknown as AuditService);

        // Dispara MAX_INFRACCIONES violaciones consecutivas con MAX+1 peticiones cada vuelta.
        let sawBlacklist403 = false;
        const req = () => buildReq({ socketIp: OTHER_IP });
        for (let v = 0; v < DOS_DEFENSE_CONFIG.MAX_INFRACCIONES; v += 1) {
          for (
            let i = 0;
            i < DOS_DEFENSE_CONFIG.MAX_PETICIONES_AUTH + 2;
            i += 1
          ) {
            const res = buildRes();
            mw.use(req(), res, jest.fn());
          }
        }
        // Siguiente petición ya debería ir a 403 por blacklist.
        const resAfter = buildRes();
        mw.use(req(), resAfter, jest.fn());
        if (
          (resAfter as unknown as { statusCode: number }).statusCode === 403
        ) {
          sawBlacklist403 = true;
        }
        expect(sawBlacklist403).toBe(true);
      });
    });
  });

  describe('con DOS_ALLOWLIST_IPS=10.0.0.5', () => {
    it('200 peticiones desde remoteAddress=10.0.0.5 nunca devuelven 429 ni 403 y llaman next()', () => {
      runWithAllowlist(ALLOW_IP, () => {
        const audit = makeAudit();
        const mw = new DosDefenseMiddleware(audit as unknown as AuditService);

        let non2xx = 0;
        let nextCount = 0;
        for (let i = 0; i < 200; i += 1) {
          const req = buildReq({ socketIp: ALLOW_IP });
          const res = buildRes();
          const next = jest.fn(() => {
            nextCount += 1;
          });
          mw.use(req, res, next);
          const code = (res as unknown as { statusCode: number }).statusCode;
          if (code === 429 || code === 403) non2xx += 1;
        }
        expect(non2xx).toBe(0);
        expect(nextCount).toBe(200);
      });
    });

    it('otra IP (remoteAddress distinto) sigue limitada con el mismo middleware', () => {
      runWithAllowlist(ALLOW_IP, () => {
        const audit = makeAudit();
        const mw = new DosDefenseMiddleware(audit as unknown as AuditService);

        let blocked429 = false;
        for (
          let i = 0;
          i < DOS_DEFENSE_CONFIG.MAX_PETICIONES_AUTH + 1;
          i += 1
        ) {
          const req = buildReq({ socketIp: OTHER_IP });
          const res = buildRes();
          mw.use(req, res, jest.fn());
          if ((res as unknown as { statusCode: number }).statusCode === 429) {
            blocked429 = true;
            break;
          }
        }
        expect(blocked429).toBe(true);
      });
    });

    it('un atacante con X-Forwarded-For=10.0.0.5 pero remoteAddress distinto NO evade el rate limit', () => {
      runWithAllowlist(ALLOW_IP, () => {
        const audit = makeAudit();
        const mw = new DosDefenseMiddleware(audit as unknown as AuditService);

        let blocked429 = false;
        for (
          let i = 0;
          i < DOS_DEFENSE_CONFIG.MAX_PETICIONES_AUTH + 1;
          i += 1
        ) {
          // Intento de evasión: header falso, socket real distinto.
          const req = buildReq({
            socketIp: OTHER_IP,
            forwardedFor: ALLOW_IP,
          });
          const res = buildRes();
          mw.use(req, res, jest.fn());
          if ((res as unknown as { statusCode: number }).statusCode === 429) {
            blocked429 = true;
            break;
          }
        }
        expect(blocked429).toBe(true);
      });
    });

    it('registra IP_ALLOWLISTED en AuditService al eximir una petición', () => {
      runWithAllowlist(ALLOW_IP, () => {
        const audit = makeAudit();
        const mw = new DosDefenseMiddleware(audit as unknown as AuditService);

        const req = buildReq({ socketIp: ALLOW_IP });
        mw.use(req, buildRes(), jest.fn());

        expect(audit.createLog).toHaveBeenCalledWith(
          expect.objectContaining({
            action: 'IP_ALLOWLISTED',
            ipAddress: ALLOW_IP,
            table: 'dos_defense',
          }),
        );
      });
    });

    it('normaliza ::ffff:10.0.0.5 (IPv4-mapped-IPv6) y lo trata como 10.0.0.5', () => {
      runWithAllowlist(ALLOW_IP, () => {
        const audit = makeAudit();
        const mw = new DosDefenseMiddleware(audit as unknown as AuditService);

        const req = buildReq({ socketIp: `::ffff:${ALLOW_IP}` });
        const res = buildRes();
        const next = jest.fn();
        mw.use(req, res, next);

        expect(next).toHaveBeenCalledTimes(1);
        expect((res as unknown as { statusCode: number }).statusCode).toBe(200);
      });
    });
  });

  describe('detrás de Cloudflare Tunnel (header CF-Connecting-IP)', () => {
    const TUNNEL_INTERNAL_IP = '172.19.0.3';

    it('CF-Connecting-IP=10.0.0.5 con socket=172.19.0.3 → exento (allowlist por IP real del cliente)', () => {
      runWithAllowlist(ALLOW_IP, () => {
        const audit = makeAudit();
        const mw = new DosDefenseMiddleware(audit as unknown as AuditService);

        let non2xx = 0;
        let nextCount = 0;
        for (let i = 0; i < 200; i += 1) {
          const req = buildReq({
            socketIp: TUNNEL_INTERNAL_IP,
            cfConnectingIp: ALLOW_IP,
          });
          const res = buildRes();
          const next = jest.fn(() => {
            nextCount += 1;
          });
          mw.use(req, res, next);
          const code = (res as unknown as { statusCode: number }).statusCode;
          if (code === 429 || code === 403) non2xx += 1;
        }
        expect(non2xx).toBe(0);
        expect(nextCount).toBe(200);
      });
    });

    it('CF-Connecting-IP=203.0.113.9 (cliente real distinto) detrás del túnel → limitado al 11º request', () => {
      runWithAllowlist(ALLOW_IP, () => {
        const audit = makeAudit();
        const mw = new DosDefenseMiddleware(audit as unknown as AuditService);

        let blocked429 = false;
        for (
          let i = 0;
          i < DOS_DEFENSE_CONFIG.MAX_PETICIONES_AUTH + 1;
          i += 1
        ) {
          const req = buildReq({
            socketIp: TUNNEL_INTERNAL_IP,
            cfConnectingIp: OTHER_IP,
          });
          const res = buildRes();
          mw.use(req, res, jest.fn());
          if ((res as unknown as { statusCode: number }).statusCode === 429) {
            blocked429 = true;
            break;
          }
        }
        expect(blocked429).toBe(true);
      });
    });

    it('sin CF-Connecting-IP y socket=10.0.0.5 → exento (fallback a remoteAddress intacto)', () => {
      runWithAllowlist(ALLOW_IP, () => {
        const audit = makeAudit();
        const mw = new DosDefenseMiddleware(audit as unknown as AuditService);

        const req = buildReq({ socketIp: ALLOW_IP });
        const res = buildRes();
        const next = jest.fn();
        mw.use(req, res, next);

        expect(next).toHaveBeenCalledTimes(1);
        expect((res as unknown as { statusCode: number }).statusCode).toBe(200);
      });
    });

    it('CF-Connecting-IP inválido (no es IP) y socket=10.0.0.5 → exento por fallback al socket y audita con la IP del socket', () => {
      runWithAllowlist(ALLOW_IP, () => {
        const audit = makeAudit();
        const mw = new DosDefenseMiddleware(audit as unknown as AuditService);

        const req = buildReq({
          socketIp: ALLOW_IP,
          cfConnectingIp: 'no-es-una-ip',
        });
        const res = buildRes();
        const next = jest.fn();
        mw.use(req, res, next);

        expect(next).toHaveBeenCalledTimes(1);
        expect((res as unknown as { statusCode: number }).statusCode).toBe(200);
        // La validación con net.isIP debe descartar la basura y caer al
        // socket, que SÍ está en la allowlist → se audita con la IP del
        // socket, no con la cadena del header.
        expect(audit.createLog).toHaveBeenCalledWith(
          expect.objectContaining({
            action: 'IP_ALLOWLISTED',
            ipAddress: ALLOW_IP,
          }),
        );
      });
    });

    it('CF-Connecting-IP=10.0.0.5 con socket IPv4-mapped-IPv6 (::ffff:X) → exento; el header manda y no depende del socket', () => {
      runWithAllowlist(ALLOW_IP, () => {
        const audit = makeAudit();
        const mw = new DosDefenseMiddleware(audit as unknown as AuditService);

        const req = buildReq({
          socketIp: `::ffff:${TUNNEL_INTERNAL_IP}`,
          cfConnectingIp: ALLOW_IP,
        });
        const res = buildRes();
        const next = jest.fn();
        mw.use(req, res, next);

        expect(next).toHaveBeenCalledTimes(1);
        expect((res as unknown as { statusCode: number }).statusCode).toBe(200);
      });
    });

    it('audita IP_ALLOWLISTED con la IP del header (no la del socket) cuando ambos existen', () => {
      runWithAllowlist(ALLOW_IP, () => {
        const audit = makeAudit();
        const mw = new DosDefenseMiddleware(audit as unknown as AuditService);

        const req = buildReq({
          socketIp: TUNNEL_INTERNAL_IP,
          cfConnectingIp: ALLOW_IP,
        });
        mw.use(req, buildRes(), jest.fn());

        expect(audit.createLog).toHaveBeenCalledWith(
          expect.objectContaining({
            action: 'IP_ALLOWLISTED',
            ipAddress: ALLOW_IP,
          }),
        );
      });
    });
  });
});
