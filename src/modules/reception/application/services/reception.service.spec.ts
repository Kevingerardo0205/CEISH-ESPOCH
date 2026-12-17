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

function crearServicio(
  protocolo: ReturnType<typeof crearProtocolo>,
  versionNumber = 1,
  /** Estado que tiene la recepción en la base antes de guardar (TSK-015-N28-6c-2). */
  estadoPrevio = 9,
) {
  const reception = {
    id: 55,
    statusId: 9,
    hasMissingItems: false,
    versionId: versionNumber > 1 ? VERSION_V2 : VERSION_V1,
    version: { versionNumber },
  };
  // TSK-015-N28-6b: orden de los pasos de la recepción completa.
  const pasos: string[] = [];
  const manager = {
    query: jest.fn<Promise<Array<{ estado_id: number }>>, [string, unknown[]]>(
      () => {
        pasos.push('leer el estado previo con bloqueo');
        return Promise.resolve([{ estado_id: estadoPrevio }]);
      },
    ),
    save: jest.fn((_entidad: unknown, guardada: unknown) => {
      pasos.push('guardar recepción en la transacción');
      return Promise.resolve(guardada);
    }),
    // TSK-015-DT01: el código CEISH nuevo se escribe en la misma transacción.
    update: jest.fn(() => {
      pasos.push('guardar código CEISH en la transacción');
      return Promise.resolve();
    }),
  };
  const dataSource = {
    transaction: jest.fn(
      async (trabajo: (m: typeof manager) => Promise<unknown>) => {
        const resultado = await trabajo(manager);
        pasos.push('commit');
        return resultado;
      },
    ),
  };
  const notice = {
    send: jest.fn(() => {
      pasos.push('avisos');
      return Promise.resolve();
    }),
  };
  const inheritedEvaluators = {
    activate: jest.fn<Promise<typeof notice>, [unknown, unknown]>(() => {
      pasos.push('activar');
      return Promise.resolve(notice);
    }),
  };
  const receptionRepository = {
    findByProtocolId: jest.fn().mockResolvedValue(reception),
    findDocumentsByProtocolId: jest.fn().mockResolvedValue([]),
    save: jest.fn(() => {
      pasos.push('guardar recepción');
      return Promise.resolve(reception);
    }),
    saveDocument: jest.fn().mockResolvedValue({ id: 99 }),
    // TSK-015-DT01: usa otra conexión; debe ir antes de abrir la transacción del cierre.
    generateCeishCode: jest.fn(() => {
      pasos.push('generar código CEISH');
      return Promise.resolve('CEISH-1');
    }),
    // TSK-015-N28-5: validateDocument busca el documento y registra la validación.
    findDocumentById: jest.fn().mockResolvedValue(null),
    saveValidation: jest.fn().mockResolvedValue({ id: 1 }),
  };
  const protocolRepository = {
    findById: jest.fn().mockResolvedValue(protocolo),
    save: jest.fn(() => {
      pasos.push('guardar protocolo');
      return Promise.resolve();
    }),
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
    dataSource as never,
    inheritedEvaluators,
  );
  return {
    service,
    receptionRepository,
    protocolRepository,
    requirementRepository,
    reception,
    emailService,
    dataSource,
    manager,
    inheritedEvaluators,
    notice,
    pasos,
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
      // TSK-015-DT03: clave de requisito válida (sin versión: el protocolo de prueba no tiene activeVersion).
      path: 'protocols/7/requirements/1/doc.pdf',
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

/**
 * TSK-015-N28-5 (RF-14.7 v1.7.5): fila espejo de la v2.0. Un requisito heredado APROBADO sin solicitud
 * no admite subida, cambio de estado ni validación; el resto de filas de la versión vigente sí.
 */
describe('ReceptionService — filas espejo de la v2.0 (TSK-015-N28-5)', () => {
  const MENSAJE_APROBADO_V2 =
    'El requisito ya fue aprobado en esta versión del protocolo y no admite una nueva subida.';
  function filaV2(
    id: number,
    estado: RequirementStatus,
    solicitudTipo: 'CORREGIR' | 'AGREGAR' | null = null,
  ): ProtocolRequirementOrmEntity {
    return {
      id,
      versionId: VERSION_V2,
      requirementCode: CODIGO,
      requirementName: NOMBRE,
      status: estado,
      pageCount: 0,
      observations: null,
      solicitudTipo,
    } as unknown as ProtocolRequirementOrmEntity;
  }

  function protocoloV2(checklist: ProtocolRequirementOrmEntity[]) {
    return {
      ...crearProtocolo(checklist, VERSION_V2),
      activeVersion: { versionNumber: 2 },
    };
  }

  function documentoEnlazado(id: number, requisitoId: number | undefined) {
    return {
      id,
      protocolId: PROTOCOLO_ID,
      versionId: VERSION_V2,
      requirementId: requisitoId,
      fileName: 'doc.pdf',
      path: 'protocols/7/doc.pdf',
      pageCount: 1,
      isValidatedBySecretary: true,
      createdAt: new Date('2026-11-01T00:00:00Z'),
    };
  }

  const dtoPorId = {
    protocolId: PROTOCOLO_ID,
    requirementId: 2,
    fileName: 'doc.pdf',
    // TSK-015-DT03: clave de requisito válida de la v2 activa.
    path: 'protocols/7/v2/requirements/2/doc.pdf',
    pageCount: 1,
    sizeBytes: 10,
  };
  /** TSK-015-DT03: requisito 1 de un protocolo en v1 (sin versión en la clave). */
  const claveV1 = {
    requirementId: 1,
    path: 'protocols/7/requirements/1/doc.pdf',
  };

  describe('getValidationDetail: esReferencia', () => {
    it('marca esReferencia true en el espejo APROBADO sin solicitud con su documento enlazado', async () => {
      const { service, receptionRepository } = crearServicio(
        protocoloV2([filaV2(2, RequirementStatus.APROBADO)]),
      );
      receptionRepository.findDocumentsByProtocolId.mockResolvedValueOnce([
        documentoEnlazado(50, 2),
      ]);

      const detalle = await service.getValidationDetail(PROTOCOLO_ID, 3, [
        Permission.RECEPTION_VIEW,
      ]);

      expect(detalle.checklist[0].esReferencia).toBe(true);
      expect(detalle.checklist[0].attachedDocument?.id).toBe(50);
    });

    it('esReferencia false sin documento enlazado (espejo sin documento)', async () => {
      const { service } = crearServicio(
        protocoloV2([filaV2(2, RequirementStatus.APROBADO)]),
      );

      const detalle = await service.getValidationDetail(PROTOCOLO_ID, 3, [
        Permission.RECEPTION_VIEW,
      ]);

      expect(detalle.checklist[0].esReferencia).toBe(false);
      expect(detalle.checklist[0].attachedDocument).toBeNull();
    });

    it('esReferencia false cuando el documento solo llega por el cruce posicional, sin enlace a la fila', async () => {
      const { service, receptionRepository } = crearServicio(
        protocoloV2([filaV2(2, RequirementStatus.APROBADO)]),
      );
      receptionRepository.findDocumentsByProtocolId.mockResolvedValueOnce([
        documentoEnlazado(51, undefined),
      ]);

      const detalle = await service.getValidationDetail(PROTOCOLO_ID, 3, [
        Permission.RECEPTION_VIEW,
      ]);

      expect(detalle.checklist[0].attachedDocument?.id).toBe(51);
      expect(detalle.checklist[0].esReferencia).toBe(false);
    });

    it('esReferencia false en un requisito solicitado, aunque tenga documento', async () => {
      const { service, receptionRepository } = crearServicio(
        protocoloV2([filaV2(2, RequirementStatus.NO_PRESENTADO, 'CORREGIR')]),
      );
      receptionRepository.findDocumentsByProtocolId.mockResolvedValueOnce([
        documentoEnlazado(52, 2),
      ]);

      const detalle = await service.getValidationDetail(PROTOCOLO_ID, 3, [
        Permission.RECEPTION_VIEW,
      ]);

      expect(detalle.checklist[0].esReferencia).toBe(false);
    });

    it('en la v1 no hay espejos: esReferencia false aunque el APROBADO tenga documento', async () => {
      const { service, receptionRepository } = crearServicio(
        crearProtocolo(
          [fila(2, VERSION_V1, RequirementStatus.APROBADO)],
          VERSION_V1,
        ),
      );
      receptionRepository.findDocumentsByProtocolId.mockResolvedValueOnce([
        { ...documentoEnlazado(53, 2), versionId: VERSION_V1 },
      ]);

      const detalle = await service.getValidationDetail(PROTOCOLO_ID, 3, [
        Permission.RECEPTION_VIEW,
      ]);

      expect(detalle.checklist[0].esReferencia).toBe(false);
    });
  });

  describe('uploadDocument', () => {
    it('sobre un espejo (APROBADO sin solicitud) responde 409 y no guarda nada', async () => {
      const { service, requirementRepository, receptionRepository } =
        crearServicio(protocoloV2([filaV2(2, RequirementStatus.APROBADO)]));
      requirementRepository.findOne.mockResolvedValue(
        filaV2(2, RequirementStatus.APROBADO),
      );

      await expect(
        service.uploadDocument(dtoPorId as never, 3),
      ).rejects.toThrow(
        'no admite subida ni cambios en esta versión del protocolo',
      );
      expect(receptionRepository.saveDocument).not.toHaveBeenCalled();
      expect(requirementRepository.update).not.toHaveBeenCalled();
    });

    it('sobre un requisito solicitado (CORREGIR, NO_PRESENTADO) se acepta y pasa a PRESENTADO', async () => {
      const { service, requirementRepository, receptionRepository } =
        crearServicio(
          protocoloV2([filaV2(2, RequirementStatus.NO_PRESENTADO, 'CORREGIR')]),
        );
      requirementRepository.findOne.mockResolvedValue(
        filaV2(2, RequirementStatus.NO_PRESENTADO, 'CORREGIR'),
      );

      await service.uploadDocument(dtoPorId as never, 3);

      expect(receptionRepository.saveDocument).toHaveBeenCalledWith(
        expect.objectContaining({ versionId: VERSION_V2, requirementId: 2 }),
      );
      expect(requirementRepository.update).toHaveBeenCalledWith(2, {
        status: RequirementStatus.PRESENTADO,
        pageCount: 1,
      });
    });

    it('sobre un NO_PRESENTADO sin solicitud también se acepta', async () => {
      const { service, requirementRepository, receptionRepository } =
        crearServicio(
          protocoloV2([filaV2(2, RequirementStatus.NO_PRESENTADO)]),
        );
      requirementRepository.findOne.mockResolvedValue(
        filaV2(2, RequirementStatus.NO_PRESENTADO),
      );

      await service.uploadDocument(dtoPorId as never, 3);

      expect(receptionRepository.saveDocument).toHaveBeenCalledTimes(1);
    });

    it('un APROBADO solicitado es inmutable en v2: 409, no guarda ni cambia el estado', async () => {
      const { service, requirementRepository, receptionRepository } =
        crearServicio(
          protocoloV2([filaV2(2, RequirementStatus.APROBADO, 'CORREGIR')]),
        );
      requirementRepository.findOne.mockResolvedValue(
        filaV2(2, RequirementStatus.APROBADO, 'CORREGIR'),
      );

      const error = await service
        .uploadDocument(dtoPorId as never, 3)
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ConflictException);
      expect((error as ConflictException).message).toBe(MENSAJE_APROBADO_V2);
      expect(receptionRepository.saveDocument).not.toHaveBeenCalled();
      expect(requirementRepository.update).not.toHaveBeenCalled();
    });

    it('un NO_APLICA solicitado es inmutable en v2: 409 y no guarda', async () => {
      const { service, requirementRepository, receptionRepository } =
        crearServicio(
          protocoloV2([filaV2(2, RequirementStatus.NO_APLICA, 'AGREGAR')]),
        );
      requirementRepository.findOne.mockResolvedValue(
        filaV2(2, RequirementStatus.NO_APLICA, 'AGREGAR'),
      );

      const error = await service
        .uploadDocument(dtoPorId as never, 3)
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ConflictException);
      expect((error as ConflictException).message).toBe(MENSAJE_APROBADO_V2);
      expect(receptionRepository.saveDocument).not.toHaveBeenCalled();
    });

    it.each([
      RequirementStatus.NO_PRESENTADO,
      RequirementStatus.PRESENTADO,
      RequirementStatus.RECHAZADO,
      RequirementStatus.PENDIENTE,
    ])(
      'un requisito solicitado en estado %s admite subida en v2',
      async (estado) => {
        const { service, requirementRepository, receptionRepository } =
          crearServicio(protocoloV2([filaV2(2, estado, 'CORREGIR')]));
        requirementRepository.findOne.mockResolvedValue(
          filaV2(2, estado, 'CORREGIR'),
        );

        await service.uploadDocument(dtoPorId as never, 3);

        expect(receptionRepository.saveDocument).toHaveBeenCalledTimes(1);
      },
    );

    it('subida por código: si el código solo existe en la v1 responde 409 y no guarda', async () => {
      const { service, requirementRepository, receptionRepository } =
        crearServicio(protocoloV2([]));
      requirementRepository.findOne
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(fila(1, VERSION_V1, RequirementStatus.APROBADO));

      await expect(
        service.uploadDocument(
          {
            ...dtoPorId,
            requirementId: undefined,
            requirementCode: CODIGO,
          } as never,
          3,
        ),
      ).rejects.toThrow(
        new ConflictException(
          'El requisito no pertenece a la versión vigente del protocolo.',
        ),
      );
      expect(receptionRepository.saveDocument).not.toHaveBeenCalled();
    });

    it('subida por código sobre un espejo de la v2 responde 409 y no guarda', async () => {
      const { service, requirementRepository, receptionRepository } =
        crearServicio(protocoloV2([filaV2(2, RequirementStatus.APROBADO)]));
      requirementRepository.findOne.mockResolvedValue(
        filaV2(2, RequirementStatus.APROBADO),
      );

      await expect(
        service.uploadDocument(
          {
            ...dtoPorId,
            requirementId: undefined,
            requirementCode: CODIGO,
          } as never,
          3,
        ),
      ).rejects.toThrow(
        'no admite subida ni cambios en esta versión del protocolo',
      );
      expect(receptionRepository.saveDocument).not.toHaveBeenCalled();
    });

    it('subida por código a un requisito solicitado de la v2 se acepta y actualiza por id', async () => {
      const { service, requirementRepository, receptionRepository } =
        crearServicio(
          protocoloV2([filaV2(2, RequirementStatus.NO_PRESENTADO, 'CORREGIR')]),
        );
      requirementRepository.findOne.mockResolvedValue(
        filaV2(2, RequirementStatus.NO_PRESENTADO, 'CORREGIR'),
      );

      await service.uploadDocument(
        {
          ...dtoPorId,
          requirementId: undefined,
          requirementCode: CODIGO,
        } as never,
        3,
      );

      expect(receptionRepository.saveDocument).toHaveBeenCalledTimes(1);
      expect(requirementRepository.update).toHaveBeenCalledWith(2, {
        status: RequirementStatus.PRESENTADO,
        pageCount: 1,
      });
    });

    it('en la v1 un APROBADO sigue siendo inmutable (400, sin guardar)', async () => {
      const { service, requirementRepository, receptionRepository } =
        crearServicio(
          crearProtocolo(
            [fila(1, VERSION_V1, RequirementStatus.APROBADO)],
            VERSION_V1,
          ),
        );
      requirementRepository.findOne.mockResolvedValue(
        fila(1, VERSION_V1, RequirementStatus.APROBADO),
      );

      await expect(
        service.uploadDocument({ ...dtoPorId, ...claveV1 } as never, 3),
      ).rejects.toThrow(BadRequestException);
      expect(receptionRepository.saveDocument).not.toHaveBeenCalled();
    });

    it('N28-5 no cambia la v1: con protocolo en estado 20, subir sobre un APROBADO no lanza y pasa a PRESENTADO (comportamiento anterior a N28-5)', async () => {
      const protocolo = crearProtocolo(
        [fila(1, VERSION_V1, RequirementStatus.APROBADO)],
        VERSION_V1,
      );
      const { service, requirementRepository, receptionRepository } =
        crearServicio({ ...protocolo, statusId: 20 } as typeof protocolo);
      requirementRepository.findOne.mockResolvedValue(
        fila(1, VERSION_V1, RequirementStatus.APROBADO),
      );

      await service.uploadDocument({ ...dtoPorId, ...claveV1 } as never, 3);

      expect(receptionRepository.saveDocument).toHaveBeenCalledTimes(1);
      expect(requirementRepository.update).toHaveBeenCalledWith(
        1,
        expect.objectContaining({ status: RequirementStatus.PRESENTADO }),
      );
    });
  });

  describe('updateRequirementStatus', () => {
    it('sobre un espejo responde 409 y no guarda', async () => {
      const { service, requirementRepository } = crearServicio(
        protocoloV2([filaV2(2, RequirementStatus.APROBADO)]),
      );
      requirementRepository.findOne.mockResolvedValue(
        filaV2(2, RequirementStatus.APROBADO),
      );

      await expect(
        service.updateRequirementStatus(
          PROTOCOLO_ID,
          2,
          RequirementStatus.RECHAZADO,
        ),
      ).rejects.toThrow(ConflictException);
      expect(requirementRepository.save).not.toHaveBeenCalled();
    });

    it('sobre un requisito solicitado sí cambia el estado', async () => {
      const { service, requirementRepository } = crearServicio(
        protocoloV2([filaV2(2, RequirementStatus.NO_PRESENTADO, 'CORREGIR')]),
      );
      requirementRepository.findOne.mockResolvedValue(
        filaV2(2, RequirementStatus.NO_PRESENTADO, 'CORREGIR'),
      );

      await service.updateRequirementStatus(
        PROTOCOLO_ID,
        2,
        RequirementStatus.PRESENTADO,
      );

      expect(requirementRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({ status: RequirementStatus.PRESENTADO }),
      );
    });
  });

  describe('validateDocument', () => {
    it('validar un documento enlazado a un espejo responde 409 y no registra validación', async () => {
      const { service, receptionRepository, requirementRepository } =
        crearServicio(protocoloV2([filaV2(2, RequirementStatus.APROBADO)]));
      receptionRepository.findDocumentById.mockResolvedValue(
        documentoEnlazado(50, 2),
      );
      requirementRepository.findOne.mockResolvedValue(
        filaV2(2, RequirementStatus.APROBADO),
      );

      await expect(service.validateDocument(50, 3, 1)).rejects.toThrow(
        new ConflictException(
          'El requisito se conserva de la versión anterior y no admite subida ni cambios en esta versión del protocolo.',
        ),
      );
      expect(receptionRepository.saveValidation).not.toHaveBeenCalled();
    });

    // TSK-015-DT02 (RF-14.7 v1.7.20): la versión anterior no se modifica al validar.
    it('validar con la v2 vigente un documento de la v1 en RECHAZADO responde 409 y no toca nada', async () => {
      const { service, receptionRepository, requirementRepository } =
        crearServicio(protocoloV2([filaV2(2, RequirementStatus.RECHAZADO)]));
      receptionRepository.findDocumentById.mockResolvedValue({
        ...documentoEnlazado(51, 1),
        versionId: VERSION_V1,
      });
      requirementRepository.findOne.mockResolvedValue(
        fila(1, VERSION_V1, RequirementStatus.RECHAZADO),
      );

      await expect(service.validateDocument(51, 3, 1)).rejects.toThrow(
        new ConflictException(
          'El requisito no pertenece a la versión vigente del protocolo.',
        ),
      );
      expect(receptionRepository.saveValidation).not.toHaveBeenCalled();
      expect(receptionRepository.saveDocument).not.toHaveBeenCalled();
      expect(requirementRepository.update).not.toHaveBeenCalled();
    });

    it('en un protocolo que solo tiene la v1, validar un documento de la v1 actualiza el requisito', async () => {
      const { service, receptionRepository, requirementRepository } =
        crearServicio(
          crearProtocolo(
            [fila(1, VERSION_V1, RequirementStatus.RECHAZADO)],
            VERSION_V1,
          ),
        );
      receptionRepository.findDocumentById.mockResolvedValue({
        ...documentoEnlazado(52, 1),
        versionId: VERSION_V1,
      });
      requirementRepository.findOne.mockResolvedValue(
        fila(1, VERSION_V1, RequirementStatus.RECHAZADO),
      );

      await service.validateDocument(52, 3, 1);

      expect(receptionRepository.saveValidation).toHaveBeenCalledTimes(1);
      expect(requirementRepository.update).toHaveBeenCalledWith(
        1,
        expect.objectContaining({ status: RequirementStatus.APROBADO }),
      );
    });

    it('validar un documento de la versión vigente (v2, solicitado) actualiza el requisito', async () => {
      const { service, receptionRepository, requirementRepository } =
        crearServicio(
          protocoloV2([filaV2(2, RequirementStatus.PRESENTADO, 'CORREGIR')]),
        );
      receptionRepository.findDocumentById.mockResolvedValue(
        documentoEnlazado(53, 2),
      );
      requirementRepository.findOne.mockResolvedValue(
        filaV2(2, RequirementStatus.PRESENTADO, 'CORREGIR'),
      );

      await service.validateDocument(53, 3, 2);

      expect(receptionRepository.saveValidation).toHaveBeenCalledTimes(1);
      expect(requirementRepository.update).toHaveBeenCalledWith(
        2,
        expect.objectContaining({ status: RequirementStatus.RECHAZADO }),
      );
    });
  });
});

/**
 * TSK-015-N28-6b (RF-14.12 v1.7.7): al quedar completa (10) la recepción de una versión mayor que 1,
 * por cualquiera de las dos vías, el guardado y la activación de los heredados comparten transacción.
 */
describe('ReceptionService — activación de evaluadores heredados (TSK-015-N28-6b)', () => {
  const aprobadoV2 = [fila(2, VERSION_V2, RequirementStatus.APROBADO)];
  const aprobadoV1 = [fila(1, VERSION_V1, RequirementStatus.APROBADO)];
  const rechazadoV2 = [fila(2, VERSION_V2, RequirementStatus.RECHAZADO)];

  const vias: Array<[string, (s: ReceptionService) => Promise<unknown>]> = [
    ['finalizarRevision', (s) => s.finalizarRevision(PROTOCOLO_ID)],
    ['verificarRequisitos', (s) => s.verificarRequisitos(PROTOCOLO_ID, true)],
  ];

  describe.each(vias)('%s', (_via, completar) => {
    it('en la v2 guarda la recepción y activa en la misma transacción, y avisa después del commit', async () => {
      const t = crearServicio(crearProtocolo(aprobadoV2, VERSION_V2), 2);

      await completar(t.service);

      expect(t.pasos).toEqual([
        'generar código CEISH',
        'leer el estado previo con bloqueo',
        'guardar código CEISH en la transacción',
        'guardar recepción en la transacción',
        'activar',
        'commit',
        'avisos',
      ]);
      expect(t.manager.update).toHaveBeenCalledWith(
        expect.anything(),
        PROTOCOLO_ID,
        { ceishCode: 'CEISH-1' },
      );
      expect(t.manager.save).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ statusId: 10 }),
      );
      expect(t.inheritedEvaluators.activate).toHaveBeenCalledTimes(1);
      expect(t.inheritedEvaluators.activate.mock.calls[0][0]).toBe(t.manager);
      expect(t.inheritedEvaluators.activate.mock.calls[0][1]).toEqual({
        protocolId: PROTOCOLO_ID,
        versionId: VERSION_V2,
        protocolCode: 'CEISH-1',
        becameComplete: true,
      });
      expect(t.receptionRepository.save).not.toHaveBeenCalled();
      expect(t.protocolRepository.save).not.toHaveBeenCalled();
    });

    // TSK-015-DT01: 10, 11 y 12 leídos con bloqueo responden 409 (casos al final del describe).
    it.each<[number | null, boolean]>([
      [9, true],
      [15, true],
      [null, true],
    ])(
      'con la recepción antes en %s entrega becameComplete %s a la activación',
      async (previo, becameComplete) => {
        const t = crearServicio(
          crearProtocolo(aprobadoV2, VERSION_V2),
          2,
          previo as number,
        );

        await completar(t.service);

        expect(t.inheritedEvaluators.activate.mock.calls[0][1]).toMatchObject({
          becameComplete,
        });
      },
    );

    it('lee el estado previo de la recepción con FOR UPDATE, sin filtrar por estado', async () => {
      const t = crearServicio(crearProtocolo(aprobadoV2, VERSION_V2), 2);

      await completar(t.service);

      expect(t.manager.query.mock.calls).toEqual([
        [
          'SELECT estado_id FROM recepcion.recepciones WHERE id = $1 FOR UPDATE',
          [55],
        ],
      ]);
    });

    // TSK-015-DT01 (RF-14.18): la v1 también cierra en la transacción con bloqueo (antes, sin transacción).
    it('en la v1 cierra en la transacción con bloqueo, con el código CEISH, y no activa', async () => {
      const t = crearServicio(crearProtocolo(aprobadoV1, VERSION_V1), 1);

      await completar(t.service);

      expect(t.pasos).toEqual([
        'generar código CEISH',
        'leer el estado previo con bloqueo',
        'guardar código CEISH en la transacción',
        'guardar recepción en la transacción',
        'commit',
      ]);
      expect(t.manager.save).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ statusId: 10 }),
      );
      expect(t.receptionRepository.save).not.toHaveBeenCalled();
      expect(t.protocolRepository.save).not.toHaveBeenCalled();
      expect(t.inheritedEvaluators.activate).not.toHaveBeenCalled();
    });

    it('en la v1, si falla el guardado del código CEISH, la recepción no se guarda', async () => {
      const t = crearServicio(crearProtocolo(aprobadoV1, VERSION_V1), 1);
      t.manager.update.mockRejectedValueOnce(new Error('código duplicado'));

      await expect(completar(t.service)).rejects.toThrow('código duplicado');

      expect(t.manager.save).not.toHaveBeenCalled();
      expect(t.emailService.sendReceptionComplete).not.toHaveBeenCalled();
    });

    it('si la activación falla, el error sale, no hay avisos ni correos y el protocolo no se guarda', async () => {
      const t = crearServicio(crearProtocolo(aprobadoV2, VERSION_V2), 2);
      t.inheritedEvaluators.activate.mockRejectedValueOnce(
        new Error('fallo de activación'),
      );

      await expect(completar(t.service)).rejects.toThrow('fallo de activación');

      expect(t.pasos).toEqual([
        'generar código CEISH',
        'leer el estado previo con bloqueo',
        'guardar código CEISH en la transacción',
        'guardar recepción en la transacción',
      ]);
      expect(t.notice.send).not.toHaveBeenCalled();
      expect(t.protocolRepository.save).not.toHaveBeenCalled();
      expect(t.emailService.sendReceptionComplete).not.toHaveBeenCalled();
      expect(t.emailService.notifyPresidentNewProtocol).not.toHaveBeenCalled();
    });

    it.each([10, 11, 12])(
      'TSK-015-DT01: con la recepción en %s leída con bloqueo responde 409 y no escribe, no activa ni envía correos',
      async (previo) => {
        const t = crearServicio(
          crearProtocolo(aprobadoV2, VERSION_V2),
          2,
          previo,
        );

        await expect(completar(t.service)).rejects.toThrow(ConflictException);

        expect(t.pasos).toEqual([
          'generar código CEISH',
          'leer el estado previo con bloqueo',
        ]);
        expect(t.manager.update).not.toHaveBeenCalled();
        expect(t.manager.save).not.toHaveBeenCalled();
        expect(t.inheritedEvaluators.activate).not.toHaveBeenCalled();
        expect(t.emailService.sendReceptionComplete).not.toHaveBeenCalled();
        expect(
          t.emailService.notifyPresidentNewProtocol,
        ).not.toHaveBeenCalled();
      },
    );
  });

  it('finalizarRevision de la v2 que queda INCOMPLETO (11) no activa', async () => {
    const t = crearServicio(crearProtocolo(rechazadoV2, VERSION_V2), 2);

    await t.service.finalizarRevision(PROTOCOLO_ID);

    expect(t.reception.statusId).toBe(11);
    expect(t.inheritedEvaluators.activate).not.toHaveBeenCalled();
  });

  it('verificarRequisitos de la v2 con isComplete false (11) no activa', async () => {
    const t = crearServicio(crearProtocolo(rechazadoV2, VERSION_V2), 2);

    await t.service.verificarRequisitos(PROTOCOLO_ID, false, 'Falta uno');

    expect(t.reception.statusId).toBe(11);
    expect(t.manager.save).toHaveBeenCalledTimes(1);
    expect(t.inheritedEvaluators.activate).not.toHaveBeenCalled();
  });
});

/**
 * TSK-015-DT01 (RF-14.18 v1.7.42): finalizar o verificar una recepción ya cerrada (10, 11, 12)
 * responde 409 antes de cualquier otra guarda, sin transacción ni escrituras, sin constancia ni
 * correos. TSK-015-DT35: el detalle de validación pide la recepción de la versión vigente.
 */
describe('ReceptionService — recepción cerrada (TSK-015-DT01) y detalle (TSK-015-DT35)', () => {
  const aprobadoV1 = [fila(1, VERSION_V1, RequirementStatus.APROBADO)];
  const MENSAJE = (estado: string) =>
    `La recepción de la versión vigente ya está cerrada (${estado}); no se puede volver a finalizar ni verificar.`;

  const vias: Array<[string, (s: ReceptionService) => Promise<unknown>]> = [
    ['finalizarRevision', (s) => s.finalizarRevision(PROTOCOLO_ID)],
    [
      'verificarRequisitos true',
      (s) => s.verificarRequisitos(PROTOCOLO_ID, true),
    ],
    [
      'verificarRequisitos false',
      (s) => s.verificarRequisitos(PROTOCOLO_ID, false, 'Falta uno'),
    ],
  ];

  describe.each(vias)('%s', (_via, cerrar) => {
    it.each<[number, string]>([
      [10, 'COMPLETO'],
      [11, 'INCOMPLETO'],
      [12, 'ARCHIVADO'],
    ])(
      'con la recepción cargada en %s responde 409 (%s) sin transacción, escrituras ni correos',
      async (estado, nombre) => {
        const t = crearServicio(crearProtocolo(aprobadoV1, VERSION_V1), 1);
        t.reception.statusId = estado;

        await expect(cerrar(t.service)).rejects.toThrow(
          new ConflictException(MENSAJE(nombre)),
        );

        expect(t.reception.statusId).toBe(estado);
        expect(t.dataSource.transaction).not.toHaveBeenCalled();
        expect(t.receptionRepository.save).not.toHaveBeenCalled();
        expect(t.protocolRepository.save).not.toHaveBeenCalled();
        expect(t.receptionRepository.generateCeishCode).not.toHaveBeenCalled();
        expect(t.emailService.sendReceptionComplete).not.toHaveBeenCalled();
        expect(t.emailService.sendReceptionIncomplete).not.toHaveBeenCalled();
        expect(
          t.emailService.notifyPresidentNewProtocol,
        ).not.toHaveBeenCalled();
      },
    );
  });

  it('finalizarRevision con la recepción cerrada responde 409 antes que el 400 de documentos sin validar', async () => {
    const t = crearServicio(crearProtocolo(aprobadoV1, VERSION_V1), 1);
    t.reception.statusId = 10;
    t.receptionRepository.findDocumentsByProtocolId.mockResolvedValue([
      { id: 1, isValidatedBySecretary: false },
    ]);

    await expect(t.service.finalizarRevision(PROTOCOLO_ID)).rejects.toThrow(
      ConflictException,
    );
  });

  it('TSK-015-DT35: getValidationDetail pide la relación activeVersion.reception', async () => {
    const t = crearServicio(crearProtocolo(aprobadoV1, VERSION_V1), 1);

    await t.service.getValidationDetail(PROTOCOLO_ID, 3, [
      Permission.RECEPTION_VIEW,
    ]);

    expect(t.protocolRepository.findById).toHaveBeenCalledWith(PROTOCOLO_ID, {
      relations: expect.arrayContaining([
        'activeVersion',
        'activeVersion.reception',
      ]) as unknown,
    });
  });
});

/**
 * TSK-015-DT03 (RF-17.6 v1.7.19): el registro exige una clave REQUISITO del mismo protocolo y, si
 * trae versión, la versión activa. Si no, 400 sin guardar nada (también en la carga masiva).
 */
describe('ReceptionService — clave de almacenamiento del registro (TSK-015-DT03)', () => {
  const MENSAJE_CLAVE = 'La clave del archivo no corresponde a este protocolo.';
  const requisitoV2 = {
    id: 2,
    versionId: VERSION_V2,
    requirementCode: CODIGO,
    requirementName: NOMBRE,
    status: RequirementStatus.NO_PRESENTADO,
    solicitudTipo: 'CORREGIR',
  } as unknown as ProtocolRequirementOrmEntity;
  const requisitoV1 = fila(1, VERSION_V1, RequirementStatus.NO_PRESENTADO);

  function protocoloV1() {
    return {
      ...crearProtocolo([requisitoV1], VERSION_V1),
      activeVersion: { versionNumber: 1 },
    };
  }
  function protocoloV2() {
    return {
      ...crearProtocolo([requisitoV2], VERSION_V2),
      activeVersion: { versionNumber: 2 },
    };
  }
  const dto = (path: string | undefined, requirementId = 2) => ({
    protocolId: PROTOCOLO_ID,
    requirementId,
    fileName: 'doc.pdf',
    path,
    pageCount: 1,
  });

  it.each([
    ['de otro protocolo', 'protocols/8/v2/requirements/2/secreto.pdf'],
    ['de otro protocolo sin versión', 'protocols/8/requirements/2/secreto.pdf'],
    [
      'docEvaluacion del mismo protocolo',
      'protocols/7/docEvaluacion/informe.pdf',
    ],
    ['con prefijo desconocido (zz-test/…)', 'zz-test/7/doc.pdf'],
    [
      'con versión distinta de la activa',
      'protocols/7/v3/requirements/2/doc.pdf',
    ],
    [
      'con la versión histórica v2.0',
      'protocols/7/v2.0/requirements/2/doc.pdf',
    ],
    ['mal formada', 'protocols/7/v2/requirements/doc.pdf'],
  ])('clave %s → 400 y no guarda', async (_caso, path) => {
    const { service, requirementRepository, receptionRepository } =
      crearServicio(protocoloV2(), 2);
    requirementRepository.findOne.mockResolvedValue(requisitoV2);

    await expect(service.uploadDocument(dto(path) as never, 3)).rejects.toThrow(
      new BadRequestException(MENSAJE_CLAVE),
    );
    expect(receptionRepository.saveDocument).not.toHaveBeenCalled();
    expect(requirementRepository.update).not.toHaveBeenCalled();
  });

  it('sin clave → 400 «obligatoria» y no guarda', async () => {
    const { service, receptionRepository } = crearServicio(protocoloV2(), 2);

    await expect(
      service.uploadDocument(dto(undefined) as never, 3),
    ).rejects.toThrow(
      new BadRequestException(
        'La ruta/clave (path) del archivo es obligatoria',
      ),
    );
    expect(receptionRepository.saveDocument).not.toHaveBeenCalled();
  });

  it('clave de requisito propia de la v2 activa se acepta y se guarda tal cual', async () => {
    const { service, requirementRepository, receptionRepository } =
      crearServicio(protocoloV2(), 2);
    requirementRepository.findOne.mockResolvedValue(requisitoV2);
    const path = 'protocols/7/v2/requirements/2/doc.pdf';

    await service.uploadDocument(dto(path), 3);

    expect(receptionRepository.saveDocument).toHaveBeenCalledWith(
      expect.objectContaining({ path, versionId: VERSION_V2 }),
    );
  });

  it('clave de requisito propia de la v1 (sin versión) se acepta', async () => {
    const { service, requirementRepository, receptionRepository } =
      crearServicio(protocoloV1());
    requirementRepository.findOne.mockResolvedValue(requisitoV1);
    const path = 'protocols/7/requirements/1/doc.pdf';

    await service.uploadDocument(dto(path, 1), 3);

    expect(receptionRepository.saveDocument).toHaveBeenCalledWith(
      expect.objectContaining({ path, versionId: VERSION_V1 }),
    );
  });

  it('carga masiva con un documento ajeno → 400 y no guarda ninguno', async () => {
    const { service, requirementRepository, receptionRepository } =
      crearServicio(protocoloV2(), 2);
    requirementRepository.findOne.mockResolvedValue(requisitoV2);

    await expect(
      service.uploadMultipleDocuments(
        {
          protocolId: PROTOCOLO_ID,
          documents: [
            dto('protocols/7/v2/requirements/2/propio.pdf'),
            dto('protocols/8/v2/requirements/2/ajeno.pdf'),
          ],
        },
        3,
      ),
    ).rejects.toThrow(new BadRequestException(MENSAJE_CLAVE));
    expect(receptionRepository.saveDocument).not.toHaveBeenCalled();
    expect(requirementRepository.update).not.toHaveBeenCalled();
  });

  it('carga masiva con claves propias guarda todos los documentos', async () => {
    const { service, requirementRepository, receptionRepository } =
      crearServicio(protocoloV2(), 2);
    requirementRepository.findOne.mockResolvedValue(requisitoV2);

    await service.uploadMultipleDocuments(
      {
        protocolId: PROTOCOLO_ID,
        documents: [
          dto('protocols/7/v2/requirements/2/a.pdf'),
          dto('protocols/7/requirements/2/b.pdf'),
        ],
      },
      3,
    );

    expect(receptionRepository.saveDocument).toHaveBeenCalledTimes(2);
  });
});
