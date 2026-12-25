/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument */
import { NotFoundException } from '@nestjs/common';
import { Permission } from '../../../../shared/enums/permission.enum';
import { GetRenewalRequestUseCase } from './get-renewal-request.use-case';

/**
 * TSK-016-SG14c — spec-003 RF-16.1 v1.7.58 (decisión 147). Unitarias de GetRenewalRequestUseCase.
 * La elección «en trámite antes que la última» la hace el ORDER BY de la consulta: aquí se
 * verifica que la consulta la pida y que el mapeo devuelva lo que la base entrega.
 */

const PROTOCOLO = 31;
const USUARIO_IP = 301;
const USUARIO_AJENO = 302;

interface Escenario {
  protocolo?: { investigador_principal_id: number | null } | null;
  solicitud?: Record<string, unknown> | null;
  prorrogas?: Array<Record<string, unknown>>;
}

function solicitudBase(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: '901',
    protocolo_id: PROTOCOLO,
    version_id: 71,
    estado: 'SOLICITADA',
    fecha_solicitud: new Date('2095-02-01T13:00:00Z'),
    fecha_vencimiento_aprobacion: '2095-03-01',
    fecha_vencimiento_efectiva: '2095-03-01',
    archivo_anexo25_clave: `protocols/${PROTOCOLO}/renewal/zz.pdf`,
    convocatoria_id: null,
    numero_convocatoria: null,
    fecha_reunion: null,
    pronunciamiento_motivo: null,
    fecha_pronunciamiento: null,
    ...overrides,
  };
}

function crearCaso(e: Escenario = {}) {
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  const query = jest.fn((sql: string, params?: unknown[]) => {
    queries.push({ sql, params });
    if (sql.includes('FROM public.protocolos')) {
      const p =
        e.protocolo === undefined
          ? { investigador_principal_id: USUARIO_IP }
          : e.protocolo;
      return Promise.resolve(p ? [p] : []);
    }
    if (sql.includes('FROM seguimiento.solicitudes_renovacion')) {
      const s = e.solicitud === undefined ? solicitudBase() : e.solicitud;
      return Promise.resolve(s ? [s] : []);
    }
    if (sql.includes('WHERE solicitud_renovacion_id = $1')) {
      return Promise.resolve(e.prorrogas ?? []);
    }
    return Promise.resolve([]);
  });
  const useCase = new GetRenewalRequestUseCase({ query } as any);
  return { useCase, queries };
}

describe('GetRenewalRequestUseCase (TSK-016-SG14c)', () => {
  const ip = { id: USUARIO_IP, permissions: [] };

  it('SG14c-G-01: pide primero la solicitud en trámite (SOLICITADA, EN_PLENO, APLAZADA) y la devuelve', async () => {
    const { useCase, queries } = crearCaso({
      solicitud: solicitudBase({
        estado: 'EN_PLENO',
        convocatoria_id: '0a1b2c3d-0000-4000-8000-000000000031',
        numero_convocatoria: 'ZZ-2095-001',
        fecha_reunion: new Date('2095-02-20T15:00:00Z'),
      }),
    });

    const res = await useCase.execute(PROTOCOLO, ip);

    const consulta = queries.find((q) =>
      q.sql.includes('FROM seguimiento.solicitudes_renovacion'),
    );
    expect(consulta?.sql).toMatch(
      /ORDER BY \(sr\.estado = ANY\(\$2::text\[\]\)\) DESC,\s+sr\.fecha_solicitud DESC,\s+sr\.id DESC/,
    );
    expect(consulta?.params).toEqual([
      PROTOCOLO,
      ['SOLICITADA', 'EN_PLENO', 'APLAZADA'],
    ]);
    expect(res.solicitud).toMatchObject({
      id: 901,
      estado: 'EN_PLENO',
      convocatoriaId: '0a1b2c3d-0000-4000-8000-000000000031',
      numeroConvocatoria: 'ZZ-2095-001',
    });
  });

  it('SG14c-G-02: sin solicitud en trámite devuelve la última (RECHAZADA, con motivo y fecha)', async () => {
    const fechaPron = new Date('2095-02-21T16:00:00Z');
    const { useCase } = crearCaso({
      solicitud: solicitudBase({
        estado: 'RECHAZADA',
        pronunciamiento_motivo: 'ZZ_TEST_ motivo',
        fecha_pronunciamiento: fechaPron,
      }),
    });

    const res = await useCase.execute(PROTOCOLO, ip);

    expect(res.solicitud).toMatchObject({
      estado: 'RECHAZADA',
      pronunciamientoMotivo: 'ZZ_TEST_ motivo',
      fechaPronunciamiento: fechaPron,
      prorrogas: [],
    });
  });

  it('SG14c-G-03: sin solicitudes → { solicitud: null } sin consultar prórrogas', async () => {
    const { useCase, queries } = crearCaso({ solicitud: null });

    await expect(useCase.execute(PROTOCOLO, ip)).resolves.toEqual({
      solicitud: null,
    });
    // La subconsulta de la fecha efectiva también nombra prorrogas_renovacion: se busca la lectura propia.
    expect(
      queries.some((q) => q.sql.includes('WHERE solicitud_renovacion_id = $1')),
    ).toBe(false);
  });

  it('SG14c-G-04: con prórrogas devuelve la fecha efectiva de la base y las prórrogas ordenadas', async () => {
    const { useCase, queries } = crearCaso({
      solicitud: solicitudBase({
        estado: 'APLAZADA',
        fecha_vencimiento_efectiva: '2095-03-31',
      }),
      prorrogas: [
        {
          numero_prorroga: 1,
          dias_otorgados: 15,
          fecha_inicio: '2095-03-01',
          fecha_fin: '2095-03-16',
          motivo: null,
        },
        {
          numero_prorroga: 2,
          dias_otorgados: 15,
          fecha_inicio: '2095-03-16',
          fecha_fin: '2095-03-31',
          motivo: 'ZZ_TEST_ segunda',
        },
      ],
    });

    const res = await useCase.execute(PROTOCOLO, ip);

    const consulta = queries.find((q) =>
      q.sql.includes('FROM seguimiento.solicitudes_renovacion'),
    );
    expect(consulta?.sql).toContain('MAX(pr.fecha_fin)');
    expect(res.solicitud?.fechaVencimientoAprobacion).toBe('2095-03-01');
    expect(res.solicitud?.fechaVencimientoEfectiva).toBe('2095-03-31');
    expect(res.solicitud?.prorrogas).toEqual([
      {
        numeroProrroga: 1,
        diasOtorgados: 15,
        fechaInicio: '2095-03-01',
        fechaFin: '2095-03-16',
        motivo: null,
      },
      {
        numeroProrroga: 2,
        diasOtorgados: 15,
        fechaInicio: '2095-03-16',
        fechaFin: '2095-03-31',
        motivo: 'ZZ_TEST_ segunda',
      },
    ]);
  });

  it('SG14c-G-05: lector ajeno sin RESOLUCION_HISTORIAL → 404 sin leer la solicitud', async () => {
    const { useCase, queries } = crearCaso();

    await expect(
      useCase.execute(PROTOCOLO, { id: USUARIO_AJENO, permissions: [] }),
    ).rejects.toThrow(new NotFoundException('Protocolo no encontrado.'));
    expect(
      queries.some((q) =>
        q.sql.includes('FROM seguimiento.solicitudes_renovacion'),
      ),
    ).toBe(false);
  });

  it('SG14c-G-06: lector con RESOLUCION_HISTORIAL (Secretaría) → 200', async () => {
    const { useCase } = crearCaso();

    const res = await useCase.execute(PROTOCOLO, {
      id: USUARIO_AJENO,
      permissions: [Permission.RESOLUCION_HISTORIAL],
    });

    expect(res.solicitud?.id).toBe(901);
  });

  it('SG14c-G-07: protocolo inexistente → 404', async () => {
    const { useCase } = crearCaso({ protocolo: null });

    await expect(useCase.execute(PROTOCOLO, ip)).rejects.toThrow(
      new NotFoundException('Protocolo no encontrado.'),
    );
  });
});
