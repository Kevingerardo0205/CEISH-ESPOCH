/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument */
import { NotFoundException } from '@nestjs/common';
import {
  canReadSchedule,
  GetScheduleUseCase,
  ScheduleReader,
} from './get-schedule.use-case';
import { Permission } from '../../../../shared/enums/permission.enum';

// ── canReadSchedule (puro) ──────────────────────────────────────────────────

describe('canReadSchedule', () => {
  const historialReader: ScheduleReader = {
    id: 99,
    permissions: [Permission.RESOLUCION_HISTORIAL],
  };
  const otherReader: ScheduleReader = { id: 2, permissions: [] };
  const noPermReader: ScheduleReader = { id: 2 };

  it('permite al investigador principal', () => {
    expect(canReadSchedule(1, { id: 1, permissions: [] })).toBe(true);
  });

  it('permite a quien tiene RESOLUCION_HISTORIAL aunque no sea dueño', () => {
    expect(canReadSchedule(1, historialReader)).toBe(true);
  });

  it('deniega a otro usuario sin permiso', () => {
    expect(canReadSchedule(1, otherReader)).toBe(false);
  });

  it('deniega cuando investigador_principal_id es null', () => {
    expect(canReadSchedule(null, { id: 1, permissions: [] })).toBe(false);
  });

  it('deniega cuando permissions está ausente', () => {
    expect(canReadSchedule(1, noPermReader)).toBe(false);
  });
});

// ── GetScheduleUseCase ──────────────────────────────────────────────────────

function makeDs(
  protocolRow: object | null,
  milestones: object[] = [],
  prorrogasRows: object[] = [],
) {
  const queryFn = jest.fn().mockImplementation((sql: string) => {
    if (String(sql).includes('FROM public.protocolos')) {
      return Promise.resolve(protocolRow ? [protocolRow] : []);
    }
    if (String(sql).includes('FROM seguimiento.agenda_entregables')) {
      return Promise.resolve(milestones);
    }
    if (String(sql).includes('FROM seguimiento.prorrogas_hito')) {
      return Promise.resolve(prorrogasRows);
    }
    return Promise.resolve([]);
  });
  return { query: queryFn };
}

describe('GetScheduleUseCase', () => {
  const ownerReader: ScheduleReader = { id: 1, permissions: [] };
  const historialReader: ScheduleReader = {
    id: 99,
    permissions: [Permission.RESOLUCION_HISTORIAL],
  };
  const strangerReader: ScheduleReader = { id: 2, permissions: [] };

  const baseProtocol = {
    id: 10,
    codigo_ceish: 'CEISH-001-2026',
    titulo: 'Mi protocolo',
    fecha_aprobacion: '2026-01-15',
    investigador_principal_id: 1,
    fecha_vencimiento_aprobacion: '2027-01-15',
    periodo_seguimiento_dias: 180,
    duracion_proyecto_meses: 12,
  };

  const milestone1 = {
    id: 1,
    tipo_hito: 'INFORME_INICIO',
    numero_secuencia: 1,
    fecha_vencimiento: '2026-02-14',
    estado: 'PENDIENTE',
    dias_restantes: 10,
  };

  const milestone2 = {
    id: 2,
    tipo_hito: 'INFORME_AVANCE',
    numero_secuencia: 1,
    fecha_vencimiento: '2026-07-01',
    estado: 'VENCIDO',
    dias_restantes: -100,
  };

  it('devuelve la agenda al investigador principal dueño', async () => {
    const ds = makeDs(baseProtocol, [milestone1, milestone2]);
    const uc = new GetScheduleUseCase(ds as any);
    const result = await uc.execute(10, ownerReader);

    expect(result.protocolId).toBe(10);
    expect(result.codigoCeish).toBe('CEISH-001-2026');
    expect(result.fechaVencimientoAprobacion).toBe('2027-01-15');
    expect(result.periodoSeguimientoDias).toBe(180);
    expect(result.hitos).toHaveLength(2);
    expect(result.hitos[0].tipoHito).toBe('INFORME_INICIO');
    expect(result.hitos[0].diasRestantes).toBe(10);
    expect(result.hitos[1].diasRestantes).toBe(-100);
    expect(result.hitos[0].informe).toBeNull();
  });

  it('devuelve la agenda a un lector con RESOLUCION_HISTORIAL', async () => {
    const ds = makeDs(baseProtocol, [milestone1]);
    const uc = new GetScheduleUseCase(ds as any);
    const result = await uc.execute(10, historialReader);
    expect(result.hitos).toHaveLength(1);
  });

  it('lanza 404 cuando el protocolo no existe', async () => {
    const ds = makeDs(null);
    const uc = new GetScheduleUseCase(ds as any);
    await expect(uc.execute(999, ownerReader)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('lanza 404 cuando el usuario no es dueño ni tiene RESOLUCION_HISTORIAL', async () => {
    const ds = makeDs(baseProtocol, [milestone1]);
    const uc = new GetScheduleUseCase(ds as any);
    await expect(uc.execute(10, strangerReader)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('devuelve hitos: [] cuando el protocolo existe pero no tiene agenda', async () => {
    const ds = makeDs(baseProtocol, []);
    const uc = new GetScheduleUseCase(ds as any);
    const result = await uc.execute(10, ownerReader);
    expect(result.hitos).toHaveLength(0);
    expect(result.protocolId).toBe(10);
  });

  it('devuelve los hitos en el orden que SQL los entrega', async () => {
    // El ORDER BY lo hace la BD; aquí verificamos que el use case respeta el orden del array.
    const ordered = [milestone1, milestone2];
    const ds = makeDs(baseProtocol, ordered);
    const uc = new GetScheduleUseCase(ds as any);
    const result = await uc.execute(10, ownerReader);
    expect(result.hitos[0].tipoHito).toBe('INFORME_INICIO');
    expect(result.hitos[1].tipoHito).toBe('INFORME_AVANCE');
  });

  it('SG07: informe null cuando el hito no tiene informes', async () => {
    const sinInforme = {
      ...milestone1,
      informe_id: null,
      informe_fecha_entrega: null,
      informe_pronunciamiento: null,
      informe_fecha_pronunciamiento: null,
    };
    const ds = makeDs(baseProtocol, [sinInforme]);
    const result = await new GetScheduleUseCase(ds as any).execute(
      10,
      ownerReader,
    );
    expect(result.hitos[0].informe).toBeNull();
  });

  it('SG07: informe lleno con el tipo de documento derivado del tipo de hito', async () => {
    const entrega = new Date('2026-02-10T09:30:00.000Z');
    const pronunciado = new Date('2026-03-01T10:00:00.000Z');
    const conInforme = (tipo: string, id: number) => ({
      ...milestone1,
      id,
      tipo_hito: tipo,
      informe_id: 70 + id,
      informe_fecha_entrega: entrega,
      informe_pronunciamiento: 'OBSERVADO',
      informe_fecha_pronunciamiento: pronunciado,
      informe_observaciones_pleno: id === 1 ? 'Falta el cronograma.' : null,
      informe_ruta_archivo: `follow-up/10/${id}/informe.pdf`,
    });
    const ds = makeDs(baseProtocol, [
      conInforme('INFORME_INICIO', 1),
      conInforme('INFORME_AVANCE', 2),
      conInforme('INFORME_FINAL', 3),
    ]);
    const result = await new GetScheduleUseCase(ds as any).execute(
      10,
      ownerReader,
    );
    expect(result.hitos[0].informe).toEqual({
      id: 71,
      tipoDocumento: 'INFORME_INICIO',
      fechaEntrega: entrega,
      pronunciamiento: 'OBSERVADO',
      fechaPronunciamiento: pronunciado,
      observacionesPleno: 'Falta el cronograma.',
      rutaArchivo: 'follow-up/10/1/informe.pdf',
    });
    expect(result.hitos[1].informe?.observacionesPleno).toBeNull();
    // TSK-016-SG14c (decisión 146): clave del archivo para descargar el informe.
    expect(result.hitos[2].informe?.rutaArchivo).toBe(
      'follow-up/10/3/informe.pdf',
    );
    expect(result.hitos[1].informe?.tipoDocumento).toBe('ANEXO_17');
    expect(result.hitos[2].informe?.tipoDocumento).toBe('ANEXO_18');
  });

  it('SG07: la consulta toma el último informe por fecha_entrega e id', async () => {
    const ds = makeDs(baseProtocol, []);
    await new GetScheduleUseCase(ds as any).execute(10, ownerReader);
    const sql = String(
      (ds.query.mock.calls as unknown[][]).find((c) =>
        String(c[0]).includes('informes_entregados'),
      )?.[0],
    ).replace(/\s+/g, ' ');
    expect(sql).toContain('ORDER BY ie.fecha_entrega DESC, ie.id DESC LIMIT 1');
  });

  it('devuelve null en periodoSeguimientoDias y duracionProyectoMeses cuando la resolución no los tiene', async () => {
    const proto = {
      ...baseProtocol,
      periodo_seguimiento_dias: null,
      duracion_proyecto_meses: null,
    };
    const ds = makeDs(proto, []);
    const uc = new GetScheduleUseCase(ds as any);
    const result = await uc.execute(10, ownerReader);
    expect(result.periodoSeguimientoDias).toBeNull();
    expect(result.duracionProyectoMeses).toBeNull();
  });

  it('devuelve duracionProyectoMeses numérico cuando la resolución lo tiene', async () => {
    const ds = makeDs(baseProtocol, []);
    const uc = new GetScheduleUseCase(ds as any);
    const result = await uc.execute(10, ownerReader);
    expect(result.duracionProyectoMeses).toBe(12);
  });

  it('SG11b: devuelve cantidadProrrogas 0 y prorrogas [] cuando el hito no tiene prórrogas', async () => {
    const ds = makeDs(baseProtocol, [milestone1]);
    const uc = new GetScheduleUseCase(ds as any);
    const result = await uc.execute(10, ownerReader);
    expect(result.hitos[0].cantidadProrrogas).toBe(0);
    expect(result.hitos[0].prorrogas).toEqual([]);
  });

  it('SG11b: agrupa prórrogas por hito sin mezclar otros hitos y mantiene orden por numeroProrroga', async () => {
    const prorrogas = [
      {
        agenda_entregable_id: 2,
        numero_prorroga: 1,
        dias_otorgados: 15,
        fecha_inicio: '2026-07-02',
        fecha_fin: '2026-07-17',
        motivo: 'Primera prórroga',
      },
      {
        agenda_entregable_id: 2,
        numero_prorroga: 2,
        dias_otorgados: 10,
        fecha_inicio: '2026-07-18',
        fecha_fin: '2026-07-28',
        motivo: null,
      },
      {
        agenda_entregable_id: 999,
        numero_prorroga: 1,
        dias_otorgados: 30,
        fecha_inicio: '2026-08-01',
        fecha_fin: '2026-08-31',
        motivo: 'Otro hito',
      },
    ];
    const ds = makeDs(baseProtocol, [milestone1, milestone2], prorrogas);
    const uc = new GetScheduleUseCase(ds as any);
    const result = await uc.execute(10, ownerReader);

    expect(result.hitos[0].cantidadProrrogas).toBe(0);
    expect(result.hitos[0].prorrogas).toEqual([]);
    expect(result.hitos[1].cantidadProrrogas).toBe(2);
    expect(result.hitos[1].prorrogas).toEqual([
      {
        numeroProrroga: 1,
        diasOtorgados: 15,
        fechaInicio: '2026-07-02',
        fechaFin: '2026-07-17',
        motivo: 'Primera prórroga',
      },
      {
        numeroProrroga: 2,
        diasOtorgados: 10,
        fechaInicio: '2026-07-18',
        fechaFin: '2026-07-28',
        motivo: null,
      },
    ]);

    const sql = String(
      (ds.query.mock.calls as unknown[][]).find((c) =>
        String(c[0]).includes('FROM seguimiento.prorrogas_hito'),
      )?.[0],
    ).replace(/\s+/g, ' ');
    expect(sql).toContain(
      'ORDER BY ph.agenda_entregable_id ASC, ph.numero_prorroga ASC',
    );
  });
});
