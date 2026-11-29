import { ContextService } from './context.service';

/**
 * TSK-015-N28-3 (RF-14.4 v1.7.3): el contexto que recibe el asistente solo incluye el checklist de
 * la versión vigente. v1 y v2 comparten código a propósito.
 */

function fila(id: number, versionId: number, nombre: string) {
  return {
    id,
    versionId,
    requirementCode: 'CR_GENERAL',
    requirementName: nombre,
    status: 'APROBADO',
    pageCount: 1,
    observations: null,
  };
}

function crearServicio(protocolo: unknown) {
  const protocolRepository = {
    findById: jest.fn().mockResolvedValue(protocolo),
  };
  return {
    service: new ContextService(protocolRepository as never),
    protocolRepository,
  };
}

describe('ContextService — checklist de la versión vigente (TSK-015-N28-3)', () => {
  it('incluye solo los requisitos de la versión vigente', async () => {
    const { service } = crearServicio({
      id: 7,
      versionActualId: 20,
      versions: [],
      checklist: [fila(1, 11, 'NOMBRE_V1'), fila(2, 20, 'NOMBRE_V2')],
    });

    const contexto = await service.getProtocolContext(7);

    expect(contexto).toContain('NOMBRE_V2');
    expect(contexto).not.toContain('NOMBRE_V1');
  });

  it('sin versión vigente no incluye requisitos de ninguna versión', async () => {
    const { service } = crearServicio({
      id: 7,
      versionActualId: undefined,
      versions: [],
      checklist: [fila(1, 11, 'NOMBRE_V1'), fila(2, 20, 'NOMBRE_V2')],
    });

    const contexto = await service.getProtocolContext(7);

    expect(contexto).not.toContain('NOMBRE_V1');
    expect(contexto).not.toContain('NOMBRE_V2');
    expect(contexto).toContain('no ha sido generado o está vacío');
  });
});
