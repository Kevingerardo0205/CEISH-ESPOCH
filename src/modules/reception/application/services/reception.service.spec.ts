import { BadRequestException, ConflictException } from '@nestjs/common';
import { ReceptionService } from './reception.service';
import { Permission } from '../../../../shared/enums/permission.enum';
import { ProtocolRequirementOrmEntity } from '../../../protocols/infrastructure/database/protocol-requirement.entity.orm';
import { RequirementStatus } from '../../../protocols/domain/enums/requirement-status.enum';

/**
 * TSK-015-N28-3 (RF-14.4 v1.7.3): lecturas del checklist por versión vigente y subida hacia un
 * requisito de otra versión (409). El checklist de la v1 y de la v2 comparten código a propósito.
 */

const PROTOCOLO_ID = 7;
const VERSION_V1 = 11;
const VERSION_V2 = 20;
const CODIGO = 'CR_GENERAL';
const NOMBRE = 'Requisito general';

function fila(
  id: number,
  versionId: number,
  estado: RequirementStatus,
): ProtocolRequirementOrmEntity {
  return {
    id,
    versionId,
    requirementCode: CODIGO,
    requirementName: NOMBRE,
    status: estado,
    pageCount: 0,
    observations: null,
  } as unknown as ProtocolRequirementOrmEntity;
}

function crearProtocolo(
  checklist: ProtocolRequirementOrmEntity[],
  versionActualId: number | undefined,
) {
  return {
    id: PROTOCOLO_ID,
    title: 'Protocolo de prueba',
    versionActualId,
    principalInvestigatorId: 3,
    principalInvestigator: { fullName: 'Investigador' },
    investigators: [],
    studyType: { code: 'IO', name: 'Observacional' },
    studyTypeId: 5,
    checklist,
  };
}

function crearServicio(protocolo: ReturnType<typeof crearProtocolo>) {
  const reception = { statusId: 9, hasMissingItems: false };
  const receptionRepository = {
    findByProtocolId: jest.fn().mockResolvedValue(reception),
    findDocumentsByProtocolId: jest.fn().mockResolvedValue([]),
    save: jest.fn().mockResolvedValue(reception),
    saveDocument: jest.fn().mockResolvedValue({ id: 99 }),
    generateCeishCode: jest.fn().mockResolvedValue('CEISH-1'),
  };
  const protocolRepository = {
    findById: jest.fn().mockResolvedValue(protocolo),
    save: jest.fn(),
    // TSK-015-N28-4 (RF-14.8): sin solicitudes pendientes por defecto.
    findSolicitudesSinDocumento: jest.fn().mockResolvedValue([]),
  };
  const requirementsService = {
    calcularRequeridos: jest
      .fn()
      .mockResolvedValue([{ code: CODIGO, name: NOMBRE, isRequired: true }]),
  };
  const deadlineService = {
    calculateSubmissionDeadline: jest.fn(() => new Date('2026-12-31')),
    getSubmissionDias: jest.fn(() => 15),
  };
  const emailService = {
    sendReceptionIncomplete: jest.fn().mockResolvedValue(undefined),
    sendReceptionComplete: jest.fn().mockResolvedValue(undefined),
    notifyPresidentNewProtocol: jest.fn().mockResolvedValue(undefined),
  };
  const requirementRepository = {
    findOne: jest.fn(),
    update: jest.fn(),
    save: jest.fn((r: unknown) => r),
  };
  const service = new ReceptionService(
    receptionRepository as never,
    protocolRepository as never,
    deadlineService as never,
    requirementsService as never,
    { generateReceptionCertificate: jest.fn() } as never,
    emailService as never,
    requirementRepository as never,
    {
      findOne: jest.fn().mockResolvedValue({ id: 1 }),
      save: jest.fn(),
    } as never,
    {} as never,
  );
  return {
    service,
    receptionRepository,
    protocolRepository,
    requirementRepository,
    reception,
  };
}

describe('ReceptionService — checklist de la versión vigente (TSK-015-N28-3)', () => {
  const v1 = [fila(1, VERSION_V1, RequirementStatus.APROBADO)];
  const v2 = [fila(2, VERSION_V2, RequirementStatus.RECHAZADO)];

  describe('getValidationDetail', () => {
    it('muestra solo las filas de la versión vigente cuando v1 y v2 comparten código', async () => {
      const { service } = crearServicio(
        crearProtocolo([...v1, ...v2], VERSION_V2),
      );

      const detalle = await service.getValidationDetail(PROTOCOLO_ID, 3, [
        Permission.RECEPTION_VIEW,
      ]);

      expect(detalle.checklist.map((r) => r.id)).toEqual([2]);
      expect(detalle.checklist[0].status).toBe(RequirementStatus.RECHAZADO);
    });

    it('sin versión vigente devuelve checklist vacío y no falla', async () => {
      const { service } = crearServicio(
        crearProtocolo([...v1, ...v2], undefined),
      );

      const detalle = await service.getValidationDetail(PROTOCOLO_ID, 3, [
        Permission.RECEPTION_VIEW,
      ]);

      expect(detalle.checklist).toEqual([]);
    });

    it('protocolo con la v2 vigente sin filas: checklist vacío, sin error', async () => {
      const { service } = crearServicio(crearProtocolo(v1, VERSION_V2));

      const detalle = await service.getValidationDetail(PROTOCOLO_ID, 3, [
        Permission.RECEPTION_VIEW,
      ]);

      expect(detalle.checklist).toEqual([]);
    });
  });

  describe('finalizarRevision', () => {
    it('usa el estado de la v2: RECHAZADO no queda aprobado por la fila APROBADO de la v1', async () => {
      const { service, reception } = crearServicio(
        crearProtocolo([...v1, ...v2], VERSION_V2),
      );

      const resultado = await service.finalizarRevision(PROTOCOLO_ID);

      expect(resultado.status).toBe('INCOMPLETO');
      expect(resultado.missingItems).toEqual([
        `- ${NOMBRE} requiere corrección (Sin observaciones específicas)`,
      ]);
      expect(reception.statusId).toBe(11);
    });

    it('si solo la v2 está aprobada, el requisito no aparece como faltante', async () => {
      const { service } = crearServicio(
        crearProtocolo(
          [
            fila(1, VERSION_V1, RequirementStatus.RECHAZADO),
            fila(2, VERSION_V2, RequirementStatus.APROBADO),
          ],
          VERSION_V2,
        ),
      );

      const resultado = await service.finalizarRevision(PROTOCOLO_ID);

      expect(resultado.status).toBe('COMPLETO');
    });

    // TSK-015-N28-4 (RF-14.8, v1.7.4): guarda de solicitudes sin documento de la versión vigente.
    it('con una solicitud sin documento en la versión vigente responde 409 y no cambia la recepción', async () => {
      const { service, protocolRepository, reception } = crearServicio(
        crearProtocolo([...v1, ...v2], VERSION_V2),
      );
      protocolRepository.findSolicitudesSinDocumento.mockResolvedValueOnce([
        'Consentimiento informado',
      ]);

      await expect(service.finalizarRevision(PROTOCOLO_ID)).rejects.toThrow(
        'Hay requisitos solicitados por la Secretaría sin documento en la versión vigente: Consentimiento informado.',
      );
      expect(reception.statusId).toBe(9);
    });
  });

  describe('verificarRequisitos', () => {
    it('lanza 400 con el requisito que la v2 no aprueba, aunque la v1 sí lo esté', async () => {
      const { service } = crearServicio(
        crearProtocolo([...v1, ...v2], VERSION_V2),
      );

      await expect(
        service.verificarRequisitos(PROTOCOLO_ID, true),
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.verificarRequisitos(PROTOCOLO_ID, true),
      ).rejects.toThrow(NOMBRE);
    });
  });

  describe('subida y actualización hacia un requisito de otra versión', () => {
    const dtoPorId = {
      protocolId: PROTOCOLO_ID,
      requirementId: 1,
      fileName: 'doc.pdf',
      path: 'protocols/7/v2/requirements/doc.pdf',
      pageCount: 1,
      sizeBytes: 10,
    };

    it('uploadDocument con requirementId de la v1 responde 409 en español', async () => {
      const { service, requirementRepository, receptionRepository } =
        crearServicio(crearProtocolo([...v1, ...v2], VERSION_V2));
      requirementRepository.findOne.mockResolvedValue(v1[0]);

      await expect(
        service.uploadDocument(dtoPorId as never, 3),
      ).rejects.toThrow(
        new ConflictException(
          'El requisito no pertenece a la versión vigente del protocolo.',
        ),
      );
      expect(receptionRepository.saveDocument).not.toHaveBeenCalled();
    });

    it('uploadDocument con requirementId de la v2 se acepta y guarda la versión vigente', async () => {
      const { service, requirementRepository, receptionRepository } =
        crearServicio(crearProtocolo([...v1, ...v2], VERSION_V2));
      requirementRepository.findOne.mockResolvedValue({
        ...v2[0],
        id: 2,
      });

      await service.uploadDocument(
        { ...dtoPorId, requirementId: 2 } as never,
        3,
      );

      expect(receptionRepository.saveDocument).toHaveBeenCalledWith(
        expect.objectContaining({ versionId: VERSION_V2, requirementId: 2 }),
      );
    });

    it('updateRequirementStatus sobre un requisito de la v1 responde 409 y no guarda', async () => {
      const { service, requirementRepository } = crearServicio(
        crearProtocolo([...v1, ...v2], VERSION_V2),
      );
      requirementRepository.findOne.mockResolvedValue(v1[0]);

      await expect(
        service.updateRequirementStatus(
          PROTOCOLO_ID,
          1,
          RequirementStatus.APROBADO,
        ),
      ).rejects.toThrow(ConflictException);
      expect(requirementRepository.save).not.toHaveBeenCalled();
    });
  });
});
