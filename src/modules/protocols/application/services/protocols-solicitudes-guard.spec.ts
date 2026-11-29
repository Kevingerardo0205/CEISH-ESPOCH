import { ConflictException } from '@nestjs/common';
import { ProtocolsService } from './protocols.service';
import { ReceptionStatus } from '../../domain/enums/reception-status.enum';
import { ProtocolStatus } from '../../domain/enums/protocol-status.enum';

/** TSK-015-N28-4 (RF-14.8, v1.7.4): guarda de submit por solicitudes sin documento de la versión vigente. */

function servicioConRepositorio(pendientes: string[], envioOk = true) {
  const protocolsRepository = {
    findById: jest.fn().mockResolvedValue({
      id: 5,
      activeVersion: { reception: { statusId: ProtocolStatus.INCOMPLETO } },
    }),
    findSolicitudesSinDocumento: jest.fn().mockResolvedValue(pendientes),
    submitActiveReception: jest.fn().mockResolvedValue(envioOk),
  };
  const svc = new ProtocolsService(
    protocolsRepository as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );
  return { svc, protocolsRepository };
}

describe('ProtocolsService.submit — guarda RF-14.8 (TSK-015-N28-4)', () => {
  it('con una solicitud sin documento responde 409 con los nombres y no envía', async () => {
    const { svc, protocolsRepository } = servicioConRepositorio([
      'Consentimiento informado',
      'Currículos vitae de investigadores',
    ]);
    await expect(svc.submit(5)).rejects.toThrow(
      new ConflictException(
        'Hay requisitos solicitados por la Secretaría sin documento en la versión vigente: Consentimiento informado, Currículos vitae de investigadores.',
      ),
    );
    expect(protocolsRepository.submitActiveReception).not.toHaveBeenCalled();
  });

  it('sin solicitudes pendientes envía el protocolo', async () => {
    const { svc, protocolsRepository } = servicioConRepositorio([]);
    const respuesta = await svc.submit(5);
    expect(respuesta.status).toBe(ReceptionStatus.EN_REVISION_SECRETARIA);
    expect(protocolsRepository.submitActiveReception).toHaveBeenCalledWith(5);
  });

  it('si el UPDATE atómico no actualiza (una solicitud apareció entre medias) responde 409 de estado', async () => {
    const { svc } = servicioConRepositorio([], false);
    await expect(svc.submit(5)).rejects.toThrow(ConflictException);
  });
});
