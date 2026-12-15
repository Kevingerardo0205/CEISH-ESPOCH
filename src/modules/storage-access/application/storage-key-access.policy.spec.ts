/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-explicit-any */
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { Permission } from '../../../shared/enums/permission.enum';
import { AssignmentStatus } from '../../evaluations/domain/enums/assignment-status.enum';
import { ProtocolsService } from '../../protocols/application/services/protocols.service';
import { ProtocolStatus } from '../../protocols/domain/enums/protocol-status.enum';
import { ReceptionStatus } from '../../protocols/domain/enums/reception-status.enum';
import { IProtocolRepository } from '../../protocols/domain/ports/protocol.repository.port';
import { ReceptionService } from '../../reception/application/services/reception.service';
import { Repository } from 'typeorm';
import { CartaFirmadaOrmEntity } from '../../resolutions/infrastructure/database/carta-firmada.entity.orm';
import {
  CONTENT_TYPE_DOCX,
  CONTENT_TYPE_PDF,
  StorageKeyAccessPolicy,
  parseStorageKey,
} from './storage-key-access.policy';

/** TSK-015-N22a: pruebas unitarias de la política de acceso por clave y por documento. */

const ARCHIVO = 'Archivo no encontrado.';
const DOCUMENTO = 'Documento no encontrado.';
const INVALIDA = 'Clave de archivo inválida.';

describe('parseStorageKey (TSK-015-N22a)', () => {
  it.each([
    ['', 'vacía'],
    ['../secreto.pdf', 'traversal al inicio'],
    ['protocols/1/../2/x.pdf', 'traversal en medio'],
    ['protocols\\1\\x.pdf', 'separador de Windows'],
    ['/uploads/archivo.pdf', 'ruta absoluta'],
    ['protocols//x.pdf', 'segmento vacío'],
    ['protocols/1/resolutions/a\u0001b.pdf', 'carácter de control'],
    ['draft/x.pdf', 'prefijo denegado hasta N22c'],
    ['protocols/abc/resolutions/x.pdf', 'id de protocolo no numérico'],
    ['protocols/1', 'protocolo sin subruta'],
    ['investigators/x/cv/y.pdf', 'id de investigador no numérico'],
    ['investigators/7/otra/y.pdf', 'investigador sin subruta cv'],
  ])('400 para %s (%s)', (clave) => {
    expect(() => parseStorageKey(clave)).toThrow(BadRequestException);
  });

  it('400 si la clave excede 1024 caracteres', () => {
    expect(() => parseStorageKey('a/'.repeat(600))).toThrow(
      BadRequestException,
    );
  });

  it('clasifica cada prefijo conocido', () => {
    expect(parseStorageKey('protocols/5/resolutions/c.pdf')).toEqual({
      rule: 'RESOLUCION',
      protocolId: 5,
    });
    expect(parseStorageKey('protocols/5/requirements/r/f.pdf')).toEqual({
      rule: 'REQUISITO',
      protocolId: 5,
    });
    expect(parseStorageKey('protocols/5/docEvaluacion/f.pdf')).toEqual({
      rule: 'PROTOCOLO_EVALUACION',
      protocolId: 5,
    });
    expect(parseStorageKey('investigators/7/cv/x.pdf')).toEqual({
      rule: 'CV',
      ownerId: 7,
    });
    expect(parseStorageKey('templates/formato.docx')).toEqual({
      rule: 'PLANTILLA',
    });
    expect(parseStorageKey('evaluations/anexo9/1-2.pdf')).toEqual({
      rule: 'ANEXO9',
    });
  });

  it('prefijo desconocido → rule null (la política responde 404)', () => {
    expect(parseStorageKey('archivo-sin-prefijo.pdf')).toEqual({ rule: null });
  });
});

describe('StorageKeyAccessPolicy (TSK-015-N22a)', () => {
  let protocolsService: { findOneForReader: jest.Mock };
  let protocolRepository: { findById: jest.Mock };
  let receptionService: { findDocumentById: jest.Mock };
  let policy: StorageKeyAccessPolicy;

  const investigadorPrincipal = { id: 1, permissions: [] as string[] };
  const otroInvestigador = { id: 2, permissions: [] as string[] };
  const secretaria = {
    id: 3,
    permissions: [
      Permission.EVALUACION_INFORMES,
      Permission.RESOLUCION_HISTORIAL,
    ],
  };
  const evaluador = { id: 4, permissions: [] as string[] };

  beforeEach(() => {
    protocolsService = { findOneForReader: jest.fn() };
    protocolRepository = { findById: jest.fn() };
    receptionService = { findDocumentById: jest.fn() };
    policy = new StorageKeyAccessPolicy(
      protocolsService as unknown as ProtocolsService,
      protocolRepository as unknown as IProtocolRepository,
      receptionService as unknown as ReceptionService,
      // TSK-015-N09: repositorio de cartas (no lo usan estas pruebas; solo la regla CARTA_FIRMADA).
      {} as never,
      // TSK-016-SG07: DataSource para la agenda (solo la regla INFORME_SEGUIMIENTO).
      {} as never,
    );
    protocolRepository.findById.mockResolvedValue({
      id: 5,
      principalInvestigatorId: 1,
    });
  });

  describe('resolución (protocols/{id}/resolutions/)', () => {
    const clave = 'protocols/5/resolutions/carta.pdf';

    it('investigador principal → permitido', async () => {
      await expect(
        policy.assertCanRead(clave, investigadorPrincipal),
      ).resolves.toBeUndefined();
    });

    it('SECRETARIA (RESOLUCION_HISTORIAL) → permitido', async () => {
      await expect(
        policy.assertCanRead(clave, secretaria),
      ).resolves.toBeUndefined();
    });

    it('otro investigador sin permiso → 404 sin revelar', async () => {
      await expect(
        policy.assertCanRead(clave, otroInvestigador),
      ).rejects.toThrow(new NotFoundException(ARCHIVO));
    });

    it('protocolo inexistente → 404', async () => {
      protocolRepository.findById.mockResolvedValue(null);
      await expect(
        policy.assertCanRead(clave, investigadorPrincipal),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('requisitos (protocols/{id}/requirements/)', () => {
    const clave = 'protocols/5/requirements/r1/f.pdf';

    it('permitido cuando findOneForReader resuelve', async () => {
      protocolsService.findOneForReader.mockResolvedValue({ id: 5 });
      await expect(
        policy.assertCanRead(clave, investigadorPrincipal),
      ).resolves.toBeUndefined();
      expect(protocolsService.findOneForReader).toHaveBeenCalledWith(
        5,
        investigadorPrincipal,
      );
    });

    it('404 cuando findOneForReader lanza NotFound', async () => {
      protocolsService.findOneForReader.mockRejectedValue(
        new NotFoundException('Protocolo no encontrado.'),
      );
      await expect(
        policy.assertCanRead(clave, otroInvestigador),
      ).rejects.toThrow(new NotFoundException(ARCHIVO));
    });

    it('propaga errores que no son NotFound', async () => {
      protocolsService.findOneForReader.mockRejectedValue(
        new InternalServerErrorException('fallo'),
      );
      await expect(
        policy.assertCanRead(clave, otroInvestigador),
      ).rejects.toBeInstanceOf(InternalServerErrorException);
    });
  });

  describe('documentos de evaluación (protocols/{id}/docEvaluacion/)', () => {
    const clave = 'protocols/5/docEvaluacion/informe.pdf';

    it('SECRETARIA con EVALUACION_INFORMES → permitido sin consultar asignación', async () => {
      await expect(
        policy.assertCanRead(clave, secretaria),
      ).resolves.toBeUndefined();
      expect(protocolsService.findOneForReader).not.toHaveBeenCalled();
    });

    it('investigador principal NO lo ve aunque findOneForReader lo permitiría', async () => {
      protocolsService.findOneForReader.mockResolvedValue({ id: 5 });
      await expect(
        policy.assertCanRead(clave, investigadorPrincipal),
      ).rejects.toThrow(new NotFoundException(ARCHIVO));
    });

    it('evaluador asignado (findOneForReader resuelve) → permitido', async () => {
      protocolsService.findOneForReader.mockResolvedValue({ id: 5 });
      await expect(
        policy.assertCanRead(clave, evaluador),
      ).resolves.toBeUndefined();
    });

    it('evaluador no asignado → 404', async () => {
      protocolsService.findOneForReader.mockRejectedValue(
        new NotFoundException('Protocolo no encontrado.'),
      );
      await expect(policy.assertCanRead(clave, evaluador)).rejects.toThrow(
        new NotFoundException(ARCHIVO),
      );
    });
  });

  describe('CV (investigators/{id}/cv/)', () => {
    it('solo el propio investigador', async () => {
      await expect(
        policy.assertCanRead('investigators/1/cv/x.pdf', investigadorPrincipal),
      ).resolves.toBeUndefined();
    });

    it('otro usuario → 404, incluso SECRETARIA', async () => {
      await expect(
        policy.assertCanRead('investigators/1/cv/x.pdf', secretaria),
      ).rejects.toThrow(new NotFoundException(ARCHIVO));
    });
  });

  it('plantillas (templates/) → cualquier autenticado', async () => {
    await expect(
      policy.assertCanRead('templates/formato.docx', evaluador),
    ).resolves.toBeUndefined();
  });

  describe('Anexo 9 por clave (evaluations/anexo9/)', () => {
    it('solo con EVALUACION_INFORMES', async () => {
      await expect(
        policy.assertCanRead('evaluations/anexo9/1-2.pdf', secretaria),
      ).resolves.toBeUndefined();
      await expect(
        policy.assertCanRead('evaluations/anexo9/1-2.pdf', evaluador),
      ).rejects.toThrow(new NotFoundException(ARCHIVO));
    });
  });

  it('prefijo desconocido → 404 sin consultar servicios', async () => {
    await expect(
      policy.assertCanRead('archivo-sin-prefijo.pdf', secretaria),
    ).rejects.toThrow(new NotFoundException(ARCHIVO));
    expect(protocolsService.findOneForReader).not.toHaveBeenCalled();
    expect(protocolRepository.findById).not.toHaveBeenCalled();
  });

  it('clave mal formada → 400 sin consultar servicios', async () => {
    await expect(
      policy.assertCanRead('../etc/passwd', secretaria),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(protocolRepository.findById).not.toHaveBeenCalled();
  });

  describe('documento de recepción por id (hallazgo I)', () => {
    it('id no entero o no positivo → 400', async () => {
      await expect(
        policy.assertCanReadDocument(NaN, secretaria),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        policy.assertCanReadDocument(0, secretaria),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('documento inexistente → 404 «Documento no encontrado.»', async () => {
      receptionService.findDocumentById.mockResolvedValue(null);
      await expect(policy.assertCanReadDocument(9, secretaria)).rejects.toThrow(
        new NotFoundException(DOCUMENTO),
      );
    });

    it('usa el protocolo de la fila y la regla de RF-02.10', async () => {
      receptionService.findDocumentById.mockResolvedValue({ protocolId: 5 });
      protocolsService.findOneForReader.mockResolvedValue({ id: 5 });
      await expect(
        policy.assertCanReadDocument(9, investigadorPrincipal),
      ).resolves.toBeUndefined();
      expect(protocolsService.findOneForReader).toHaveBeenCalledWith(
        5,
        investigadorPrincipal,
      );
    });

    it('sin permiso sobre el protocolo → 404 «Documento no encontrado.»', async () => {
      receptionService.findDocumentById.mockResolvedValue({ protocolId: 5 });
      protocolsService.findOneForReader.mockRejectedValue(
        new NotFoundException('Protocolo no encontrado.'),
      );
      await expect(
        policy.assertCanReadDocument(9, otroInvestigador),
      ).rejects.toThrow(new NotFoundException(DOCUMENTO));
    });

    // TSK-015-DT03 (RF-17.6 v1.7.19): la ruta guardada no puede nombrar otro protocolo.
    it.each([
      'protocols/8/v1/secreto.pdf',
      'protocols/8/requirements/3/secreto.pdf',
      '/uploads/protocols/8/secreto.pdf',
    ])(
      'ruta %s de otro protocolo → 404 «Documento no encontrado.»',
      async (path) => {
        receptionService.findDocumentById.mockResolvedValue({
          protocolId: 5,
          path,
        });
        protocolsService.findOneForReader.mockResolvedValue({ id: 5 });
        await expect(
          policy.assertCanReadDocument(9, investigadorPrincipal),
        ).rejects.toThrow(new NotFoundException(DOCUMENTO));
      },
    );

    it.each([
      ['requisito', 'protocols/5/v2/requirements/3/doc.pdf'],
      ['/uploads/…', '/uploads/protocols/5/doc.pdf'],
      ['vN.N histórica', 'protocols/5/v2.0/requirements/3/doc.pdf'],
      ['legacy sin /', 'documento-legacy.pdf'],
      ['http', 'https://almacen.test/protocols/8/doc.pdf'],
    ])(
      'ruta %s del mismo protocolo o sin id → permitida',
      async (_caso, path) => {
        receptionService.findDocumentById.mockResolvedValue({
          protocolId: 5,
          path,
        });
        protocolsService.findOneForReader.mockResolvedValue({ id: 5 });
        await expect(
          policy.assertCanReadDocument(9, investigadorPrincipal),
        ).resolves.toBeUndefined();
      },
    );
  });

  it('el mensaje de clave inválida es el de la política', () => {
    expect(() => parseStorageKey('..')).toThrow(INVALIDA);
  });
});

/** TSK-015-N22b: escritura por clave (assertCanWrite). */
describe('StorageKeyAccessPolicy.assertCanWrite (TSK-015-N22b)', () => {
  const principal = { id: 1, permissions: [] as string[] };
  const otroInvestigador = { id: 2, permissions: [] as string[] };
  const secretaria = {
    id: 3,
    permissions: [Permission.EVALUACION_INFORMES],
  };
  const secretariaConResoluciones = {
    id: 3,
    permissions: [Permission.RESOLUCION_CREAR],
  };
  const evaluador = { id: 4, permissions: [] as string[] };
  const config = { id: 6, permissions: [Permission.CONFIG_PLANTILLAS] };

  const NO_ENCONTRADO = new NotFoundException('Archivo no encontrado.');
  const PDF = CONTENT_TYPE_PDF;
  const DOCX = CONTENT_TYPE_DOCX;

  /** Protocolo del principal. Por defecto: en revisión de secretaría (15), sin BORRADOR. */
  const protocolo = (over: Record<string, unknown> = {}) => ({
    id: 5,
    principalInvestigatorId: 1,
    statusId: 13,
    receptionStatus: ReceptionStatus.PENDIENTE_SUBSANACION,
    activeVersion: { versionNumber: 1, reception: { statusId: 15 } },
    ...over,
  });

  let protocolsService: { findOneForReader: jest.Mock };
  let protocolRepository: {
    findById: jest.Mock;
    hasEvaluatorAssignment: jest.Mock;
  };
  let receptionService: { findDocumentById: jest.Mock };
  let policy: StorageKeyAccessPolicy;

  beforeEach(() => {
    protocolsService = { findOneForReader: jest.fn() };
    protocolRepository = {
      findById: jest.fn().mockResolvedValue(protocolo()),
      hasEvaluatorAssignment: jest.fn().mockResolvedValue(false),
    };
    receptionService = { findDocumentById: jest.fn() };
    policy = new StorageKeyAccessPolicy(
      protocolsService as unknown as ProtocolsService,
      protocolRepository as unknown as IProtocolRepository,
      receptionService as unknown as ReceptionService,
      // TSK-015-N09: repositorio de cartas (no lo usan estas pruebas; solo la regla CARTA_FIRMADA).
      {} as never,
      // TSK-016-SG07: DataSource para la agenda (solo la regla INFORME_SEGUIMIENTO).
      {} as never,
    );
  });

  describe('resoluciones (protocols/{id}/resolutions/)', () => {
    const clave = 'protocols/5/resolutions/carta.pdf';

    it('RESOLUCION_CREAR + PDF → permitido', async () => {
      await expect(
        policy.assertCanWrite(clave, PDF, secretariaConResoluciones),
      ).resolves.toBeUndefined();
    });

    it('sin RESOLUCION_CREAR → 403', async () => {
      await expect(
        policy.assertCanWrite(clave, PDF, secretaria),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('protocolo inexistente → 404', async () => {
      protocolRepository.findById.mockResolvedValue(null);
      await expect(
        policy.assertCanWrite(clave, PDF, secretariaConResoluciones),
      ).rejects.toThrow(NO_ENCONTRADO);
    });
  });

  describe('requisitos sin versión (protocols/{id}/requirements/)', () => {
    const clave = 'protocols/5/requirements/r1/f.pdf';

    it('principal en BORRADOR (recepción 9, versión 1) → permitido', async () => {
      protocolRepository.findById.mockResolvedValue(
        protocolo({
          receptionStatus: ReceptionStatus.BORRADOR,
          activeVersion: { versionNumber: 1, reception: { statusId: 9 } },
        }),
      );
      await expect(
        policy.assertCanWrite(clave, PDF, principal),
      ).resolves.toBeUndefined();
    });

    it('principal en subsanación documental (recepción 20) → permitido', async () => {
      protocolRepository.findById.mockResolvedValue(
        protocolo({
          activeVersion: { versionNumber: 1, reception: { statusId: 20 } },
        }),
      );
      await expect(
        policy.assertCanWrite(clave, PDF, principal),
      ).resolves.toBeUndefined();
    });

    it('principal con recepción en 15 (en revisión) → 409', async () => {
      await expect(
        policy.assertCanWrite(clave, PDF, principal),
      ).rejects.toThrow(
        new ConflictException(
          'El protocolo no admite subir documentos en su estado actual.',
        ),
      );
    });

    it('principal con recepción 11 (incompleto) → 409 (no es un estado de subida)', async () => {
      protocolRepository.findById.mockResolvedValue(
        protocolo({
          activeVersion: { versionNumber: 1, reception: { statusId: 11 } },
        }),
      );
      await expect(
        policy.assertCanWrite(clave, PDF, principal),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('principal en BORRADOR con versión 2 de recepción 9 → 409 (no es borrador)', async () => {
      protocolRepository.findById.mockResolvedValue(
        protocolo({
          receptionStatus: ReceptionStatus.EVALUACION_SUBSANACIONES,
          activeVersion: { versionNumber: 2, reception: { statusId: 9 } },
        }),
      );
      await expect(
        policy.assertCanWrite(clave, PDF, principal),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('SECRETARIA (no principal) → 404, aunque el estado admita subir', async () => {
      protocolRepository.findById.mockResolvedValue(
        protocolo({
          activeVersion: { versionNumber: 1, reception: { statusId: 20 } },
        }),
      );
      await expect(
        policy.assertCanWrite(clave, PDF, secretaria),
      ).rejects.toThrow(NO_ENCONTRADO);
    });

    it('otro investigador → 404', async () => {
      protocolRepository.findById.mockResolvedValue(
        protocolo({
          activeVersion: { versionNumber: 1, reception: { statusId: 20 } },
        }),
      );
      await expect(
        policy.assertCanWrite(clave, PDF, otroInvestigador),
      ).rejects.toThrow(NO_ENCONTRADO);
    });

    it('protocolo inexistente → 404', async () => {
      protocolRepository.findById.mockResolvedValue(null);
      await expect(
        policy.assertCanWrite(clave, PDF, principal),
      ).rejects.toThrow(NO_ENCONTRADO);
    });
  });

  describe('requisitos de subsanación de versión (protocols/{id}/v{n}/requirements/)', () => {
    const clave = 'protocols/5/v2/requirements/r1/f.pdf';

    it('principal, protocolo en REQUIERE_SUBSANACION_VERSION (19) y versión activa 2 → permitido', async () => {
      protocolRepository.findById.mockResolvedValue(
        protocolo({
          statusId: ProtocolStatus.REQUIERE_SUBSANACION_VERSION,
          activeVersion: { versionNumber: 2, reception: { statusId: 9 } },
        }),
      );
      await expect(
        policy.assertCanWrite(clave, PDF, principal),
      ).resolves.toBeUndefined();
    });

    it('principal, protocolo en 19 pero la clave indica v2 y la activa es v1 → 409', async () => {
      protocolRepository.findById.mockResolvedValue(
        protocolo({
          statusId: ProtocolStatus.REQUIERE_SUBSANACION_VERSION,
          activeVersion: { versionNumber: 1, reception: { statusId: 9 } },
        }),
      );
      await expect(
        policy.assertCanWrite(clave, PDF, principal),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('principal, protocolo fuera de 19 (en 13) → 409', async () => {
      protocolRepository.findById.mockResolvedValue(
        protocolo({
          statusId: 13,
          activeVersion: { versionNumber: 2, reception: { statusId: 9 } },
        }),
      );
      await expect(
        policy.assertCanWrite(clave, PDF, principal),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('principal, protocolo en 21 (flujo real), v2 activa con recepción 9 → permitido', async () => {
      protocolRepository.findById.mockResolvedValue(
        protocolo({
          statusId: ProtocolStatus.EN_CONTROL_DOCUMENTAL,
          activeVersion: { versionNumber: 2, reception: { statusId: 9 } },
        }),
      );
      await expect(
        policy.assertCanWrite(clave, PDF, principal),
      ).resolves.toBeUndefined();
    });

    it('principal, protocolo en 21, v2 activa con recepción 20 (subsanación documental) → permitido', async () => {
      protocolRepository.findById.mockResolvedValue(
        protocolo({
          statusId: ProtocolStatus.EN_CONTROL_DOCUMENTAL,
          activeVersion: { versionNumber: 2, reception: { statusId: 20 } },
        }),
      );
      await expect(
        policy.assertCanWrite(clave, PDF, principal),
      ).resolves.toBeUndefined();
    });

    it('principal, protocolo en 21, v2 activa con recepción 15 (en revisión) → 409', async () => {
      protocolRepository.findById.mockResolvedValue(
        protocolo({
          statusId: ProtocolStatus.EN_CONTROL_DOCUMENTAL,
          activeVersion: { versionNumber: 2, reception: { statusId: 15 } },
        }),
      );
      await expect(
        policy.assertCanWrite(clave, PDF, principal),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('principal, protocolo en 21, v1 activa (la clave indica v2) → 409', async () => {
      protocolRepository.findById.mockResolvedValue(
        protocolo({
          statusId: ProtocolStatus.EN_CONTROL_DOCUMENTAL,
          activeVersion: { versionNumber: 1, reception: { statusId: 9 } },
        }),
      );
      await expect(
        policy.assertCanWrite(clave, PDF, principal),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('principal, protocolo en 21, clave v3 con v2 activa → 409 (n distinto de la activa)', async () => {
      protocolRepository.findById.mockResolvedValue(
        protocolo({
          statusId: ProtocolStatus.EN_CONTROL_DOCUMENTAL,
          activeVersion: { versionNumber: 2, reception: { statusId: 9 } },
        }),
      );
      await expect(
        policy.assertCanWrite(
          'protocols/5/v3/requirements/r1/f.pdf',
          PDF,
          principal,
        ),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('otro usuario → 404', async () => {
      protocolRepository.findById.mockResolvedValue(
        protocolo({
          statusId: ProtocolStatus.REQUIERE_SUBSANACION_VERSION,
          activeVersion: { versionNumber: 2 },
        }),
      );
      await expect(
        policy.assertCanWrite(clave, PDF, otroInvestigador),
      ).rejects.toThrow(NO_ENCONTRADO);
    });
  });

  describe('documentos de evaluación (protocols/{id}/docEvaluacion/)', () => {
    const clave = 'protocols/5/docEvaluacion/informe.pdf';

    /** Simula la consulta real: solo cuenta la asignación si su estado está en statusIds. */
    const asignacionEn = (estado: number) =>
      protocolRepository.hasEvaluatorAssignment.mockImplementation(
        (_p: number, _u: number, ids: readonly number[]) =>
          Promise.resolve(ids.includes(estado)),
      );

    it('evaluador con asignación ASIGNADA (6) → permitido', async () => {
      asignacionEn(AssignmentStatus.ASSIGNED);
      await expect(
        policy.assertCanWrite(clave, PDF, evaluador),
      ).resolves.toBeUndefined();
      expect(protocolRepository.hasEvaluatorAssignment).toHaveBeenCalledWith(
        5,
        4,
        [AssignmentStatus.ASSIGNED],
      );
    });

    it('evaluador con asignación SUGERIDA (5) → 404', async () => {
      asignacionEn(AssignmentStatus.SUGGESTED);
      await expect(
        policy.assertCanWrite(clave, PDF, evaluador),
      ).rejects.toThrow(NO_ENCONTRADO);
    });

    it('evaluador con asignación COMPLETADA (7) → 404', async () => {
      asignacionEn(AssignmentStatus.COMPLETED);
      await expect(
        policy.assertCanWrite(clave, PDF, evaluador),
      ).rejects.toThrow(NO_ENCONTRADO);
    });

    it('principal y SECRETARIA con EVALUACION_INFORMES → 404 (no escriben docEvaluacion)', async () => {
      await expect(
        policy.assertCanWrite(clave, PDF, principal),
      ).rejects.toThrow(NO_ENCONTRADO);
      await expect(
        policy.assertCanWrite(clave, PDF, secretaria),
      ).rejects.toThrow(NO_ENCONTRADO);
    });

    it('otra subruta de protocols/{id}/ (no docEvaluacion) → 404', async () => {
      asignacionEn(AssignmentStatus.ASSIGNED);
      await expect(
        policy.assertCanWrite('protocols/5/informes/x.pdf', PDF, evaluador),
      ).rejects.toThrow(NO_ENCONTRADO);
    });
  });

  describe('CV (investigators/{id}/cv/)', () => {
    it('el propio investigador con PDF → permitido', async () => {
      await expect(
        policy.assertCanWrite('investigators/1/cv/x.pdf', PDF, principal),
      ).resolves.toBeUndefined();
    });

    it('otro usuario, incluso SECRETARIA → 404', async () => {
      await expect(
        policy.assertCanWrite('investigators/1/cv/x.pdf', PDF, secretaria),
      ).rejects.toThrow(NO_ENCONTRADO);
    });
  });

  describe('plantillas (templates/)', () => {
    const clave = 'templates/formato.docx';

    it('con CONFIG_PLANTILLAS y DOCX → permitido', async () => {
      await expect(
        policy.assertCanWrite(clave, DOCX, config),
      ).resolves.toBeUndefined();
    });

    it('sin CONFIG_PLANTILLAS → 403', async () => {
      await expect(
        policy.assertCanWrite(clave, DOCX, evaluador),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('con permiso pero PDF → 400 (las plantillas son DOCX)', async () => {
      await expect(
        policy.assertCanWrite(clave, PDF, config),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('tipo de contenido (contentType)', () => {
    it('protocols/* con DOCX → 400 en español', async () => {
      await expect(
        policy.assertCanWrite(
          'protocols/5/resolutions/c.pdf',
          DOCX,
          secretariaConResoluciones,
        ),
      ).rejects.toThrow(
        new BadRequestException(
          'Tipo de contenido no permitido para esta clave.',
        ),
      );
    });

    it('CV con DOCX → 400', async () => {
      await expect(
        policy.assertCanWrite('investigators/1/cv/x.docx', DOCX, principal),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('comparación sin distinguir mayúsculas ni espacios', async () => {
      await expect(
        policy.assertCanWrite(
          'investigators/1/cv/x.pdf',
          '  Application/PDF ',
          principal,
        ),
      ).resolves.toBeUndefined();
    });
  });

  it('clave con traversal → 400 sin consultar el repositorio', async () => {
    await expect(
      policy.assertCanWrite('protocols/5/../6/x.pdf', PDF, principal),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(protocolRepository.findById).not.toHaveBeenCalled();
  });

  it('Anexo 9 y prefijo desconocido → 404 (no escribibles por clave)', async () => {
    await expect(
      policy.assertCanWrite('evaluations/anexo9/1-2.pdf', PDF, secretaria),
    ).rejects.toThrow(NO_ENCONTRADO);
    await expect(
      policy.assertCanWrite('archivo-sin-prefijo.pdf', PDF, secretaria),
    ).rejects.toThrow(NO_ENCONTRADO);
  });
});

describe('parseStorageKey: subsanación de versión (TSK-015-N22b)', () => {
  it('protocols/{id}/v{n}/requirements/… → REQUISITO con versión', () => {
    expect(parseStorageKey('protocols/5/v2/requirements/r/f.pdf')).toEqual({
      rule: 'REQUISITO',
      protocolId: 5,
      version: 2,
    });
  });

  it.each([
    ['protocols/5/v0/requirements/r/f.pdf', 'versión 0'],
    ['protocols/5/v2/requirements/r', 'sin nombre de archivo'],
    ['protocols/5/v2/docEvaluacion/f.pdf', 'versión fuera de requirements'],
  ])('400 para %s (%s)', (clave) => {
    expect(() => parseStorageKey(clave)).toThrow(BadRequestException);
  });
});

/** TSK-015-N09 (RF-17.4 v1.6.6): regla CARTA_FIRMADA, clave de seis segmentos. */
describe('StorageKeyAccessPolicy — carta firmada (TSK-015-N09)', () => {
  const CP = '6f1c2a4e-1b2c-4d5e-8f90-123456789abc';
  const CLAVE = `protocols/5/resolutions/${CP}/v2/0a1b2c3d-0000-4000-8000-000000000001.pdf`;
  const investigador = { id: 1, permissions: [] as string[] };
  const secretaria = {
    id: 9,
    permissions: ['RESOLUCION_CREAR', 'RESOLUCION_HISTORIAL'],
  };
  let protocolRepository: { findById: jest.Mock };
  let cartasRepo: { exists: jest.Mock };
  let policy: StorageKeyAccessPolicy;

  beforeEach(() => {
    protocolRepository = {
      findById: jest
        .fn()
        .mockResolvedValue({ id: 5, principalInvestigatorId: 1 }),
    };
    cartasRepo = { exists: jest.fn() };
    policy = new StorageKeyAccessPolicy(
      {} as never,
      protocolRepository as unknown as IProtocolRepository,
      {} as never,
      cartasRepo as unknown as Repository<CartaFirmadaOrmEntity>,
      {} as never,
    );
  });

  it('parseStorageKey reconoce la clave de carta con su convocatoria-protocolo y versión', () => {
    expect(parseStorageKey(CLAVE)).toEqual({
      rule: 'CARTA_FIRMADA',
      protocolId: 5,
      convocatoriaProtocoloId: CP,
      cartaVersion: 2,
    });
  });

  it.each([
    [`protocols/5/resolutions/${CP}/v0/a.pdf`, 'versión 0'],
    [
      `protocols/5/resolutions/no-es-uuid/v2/a.pdf`,
      'convocatoria-protocolo no UUID',
    ],
    [`protocols/5/resolutions/${CP}/v2/a.docx`, 'extensión no PDF'],
  ])('400 para %s (%s)', (clave) => {
    expect(() => parseStorageKey(clave)).toThrow(BadRequestException);
  });

  it('lectura: el investigador principal lee la clave vigente', async () => {
    cartasRepo.exists.mockResolvedValue(true);
    await expect(
      policy.assertCanRead(CLAVE, investigador),
    ).resolves.toBeUndefined();
    expect(cartasRepo.exists).toHaveBeenCalledWith({
      where: { claveArchivo: CLAVE, vigente: true },
    });
  });

  it('lectura: el investigador principal no lee una versión que ya no es vigente (404)', async () => {
    cartasRepo.exists.mockResolvedValue(false);
    await expect(policy.assertCanRead(CLAVE, investigador)).rejects.toThrow(
      NotFoundException,
    );
  });

  it('lectura: RESOLUCION_HISTORIAL lee cualquier versión sin consultar vigencia', async () => {
    await expect(
      policy.assertCanRead(CLAVE, secretaria),
    ).resolves.toBeUndefined();
    expect(cartasRepo.exists).not.toHaveBeenCalled();
  });

  it('lectura: otro investigador no lee la carta (404)', async () => {
    await expect(
      policy.assertCanRead(CLAVE, { id: 77, permissions: [] }),
    ).rejects.toThrow(NotFoundException);
  });

  it('escritura por upload genérico: 404 también para SECRETARIA con RESOLUCION_CREAR', async () => {
    await expect(
      policy.assertCanWrite(CLAVE, CONTENT_TYPE_PDF, secretaria),
    ).rejects.toThrow(NotFoundException);
  });

  it('la clave fija legacy de tres segmentos sigue siendo RESOLUCION', () => {
    expect(parseStorageKey('protocols/5/resolutions/carta.pdf')).toEqual({
      rule: 'RESOLUCION',
      protocolId: 5,
    });
  });
});

/** TSK-016-SG07 (RF-15.2 v1.7.34): regla INFORME_SEGUIMIENTO, protocols/{id}/follow-up/{hito}/{uuid}.pdf. */
describe('StorageKeyAccessPolicy — informe de seguimiento (TSK-016-SG07)', () => {
  const UUID = '0a1b2c3d-0000-4000-8000-000000000001';
  const CLAVE = `protocols/5/follow-up/42/${UUID}.pdf`;
  const principal = { id: 1, permissions: [] as string[] };
  const otroInvestigador = { id: 2, permissions: [] as string[] };
  const historial = { id: 9, permissions: [Permission.RESOLUCION_HISTORIAL] };
  const informes = { id: 8, permissions: [Permission.EVALUACION_INFORMES] };
  let protocolRepository: { findById: jest.Mock };
  let dataSource: { query: jest.Mock };
  let policy: StorageKeyAccessPolicy;

  beforeEach(() => {
    protocolRepository = {
      findById: jest
        .fn()
        .mockResolvedValue({ id: 5, principalInvestigatorId: 1 }),
    };
    dataSource = {
      query: jest.fn().mockResolvedValue([{ estado: 'PENDIENTE' }]),
    };
    policy = new StorageKeyAccessPolicy(
      {} as never,
      protocolRepository as unknown as IProtocolRepository,
      {} as never,
      {} as never,
      dataSource as never,
    );
  });

  describe('parseStorageKey', () => {
    it('reconoce la clave con protocolo e hito', () => {
      expect(parseStorageKey(CLAVE)).toEqual({
        rule: 'INFORME_SEGUIMIENTO',
        protocolId: 5,
        agendaEntregableId: 42,
      });
    });

    it.each([
      [`protocols/5/follow-up/abc/${UUID}.pdf`, 'hito no entero'],
      [`protocols/5/follow-up/0/${UUID}.pdf`, 'hito 0'],
      [`protocols/5/follow-up/-1/${UUID}.pdf`, 'hito negativo'],
      [`protocols/5/follow-up/42/${UUID}.docx`, 'extensión no PDF'],
      ['protocols/5/follow-up/42/informe.pdf', 'archivo sin UUID'],
      [`protocols/5/follow-up/42/x/${UUID}.pdf`, 'segmento de más'],
      ['protocols/5/follow-up/42', 'sin archivo'],
      ['protocols/5/follow-up', 'sin hito'],
    ])('400 para %s (%s)', (clave) => {
      expect(() => parseStorageKey(clave)).toThrow(
        new BadRequestException(INVALIDA),
      );
    });
  });

  describe('lectura', () => {
    it('investigador principal → permitido', async () => {
      await expect(
        policy.assertCanRead(CLAVE, principal),
      ).resolves.toBeUndefined();
      expect(protocolRepository.findById).toHaveBeenCalledWith(5);
    });

    it('RESOLUCION_HISTORIAL → permitido', async () => {
      await expect(
        policy.assertCanRead(CLAVE, historial),
      ).resolves.toBeUndefined();
    });

    it.each([
      ['otro investigador', otroInvestigador],
      ['EVALUACION_INFORMES sin RESOLUCION_HISTORIAL', informes],
    ])('%s sin asignación de revisor → 404', async (_nombre, lector) => {
      // TSK-016-SG08c: sin fila en asignaciones_informe para el hito.
      dataSource.query.mockResolvedValue([]);
      await expect(policy.assertCanRead(CLAVE, lector)).rejects.toThrow(
        new NotFoundException(ARCHIVO),
      );
    });

    it('TSK-016-SG08c: revisor con asignación para un informe del hito → permitido', async () => {
      dataSource.query.mockResolvedValue([{ ok: 1 }]);
      await expect(
        policy.assertCanRead(CLAVE, otroInvestigador),
      ).resolves.toBeUndefined();
      const [sql, params] = dataSource.query.mock.calls[0];
      expect(String(sql)).toContain('evaluacion.asignaciones_informe');
      expect(params).toEqual([2, 42, 5]);
    });

    it('protocolo inexistente → 404', async () => {
      protocolRepository.findById.mockResolvedValue(null);
      await expect(policy.assertCanRead(CLAVE, historial)).rejects.toThrow(
        new NotFoundException(ARCHIVO),
      );
    });
  });

  describe('escritura', () => {
    it.each(['PENDIENTE', 'OBSERVADO'])(
      'principal con hito %s y PDF → permitido',
      async (estado) => {
        dataSource.query.mockResolvedValue([{ estado }]);
        await expect(
          policy.assertCanWrite(CLAVE, CONTENT_TYPE_PDF, principal),
        ).resolves.toBeUndefined();
        const [sql, params] = dataSource.query.mock.calls[0];
        expect(String(sql)).toContain('id = $1 AND protocolo_id = $2');
        expect(params).toEqual([42, 5]);
      },
    );

    it.each([
      ['VENCIDO', 'El hito está vencido y no admite nuevas entregas.'],
      ['PRESENTADO', 'Ya hay un informe en revisión para este hito.'],
      ['APROBADO', 'El hito ya está cerrado.'],
      ['CIERRE_DEFINITIVO', 'El hito ya está cerrado.'],
    ])('hito %s → 409', async (estado, mensaje) => {
      dataSource.query.mockResolvedValue([{ estado }]);
      await expect(
        policy.assertCanWrite(CLAVE, CONTENT_TYPE_PDF, principal),
      ).rejects.toThrow(new ConflictException(mensaje));
    });

    it.each([
      ['otro investigador', otroInvestigador],
      ['RESOLUCION_HISTORIAL (Secretaría)', historial],
    ])('%s → 404 sin consultar el hito', async (_nombre, escritor) => {
      await expect(
        policy.assertCanWrite(CLAVE, CONTENT_TYPE_PDF, escritor),
      ).rejects.toThrow(new NotFoundException(ARCHIVO));
      expect(dataSource.query).not.toHaveBeenCalled();
    });

    it('hito inexistente o de otro protocolo → 404', async () => {
      dataSource.query.mockResolvedValue([]);
      await expect(
        policy.assertCanWrite(CLAVE, CONTENT_TYPE_PDF, principal),
      ).rejects.toThrow(new NotFoundException(ARCHIVO));
    });

    it('protocolo inexistente → 404', async () => {
      protocolRepository.findById.mockResolvedValue(null);
      await expect(
        policy.assertCanWrite(CLAVE, CONTENT_TYPE_PDF, principal),
      ).rejects.toThrow(new NotFoundException(ARCHIVO));
    });

    it('tipo de contenido no PDF → 400', async () => {
      await expect(
        policy.assertCanWrite(CLAVE, CONTENT_TYPE_DOCX, principal),
      ).rejects.toThrow(BadRequestException);
    });
  });
});

/** TSK-016-SG08d (RF-15.2 v1.7.38): regla REVISION_INFORME, protocols/{id}/follow-up/{hito}/reviews/{asignacionId}.pdf. */
describe('StorageKeyAccessPolicy — revisión del evaluador, Anexo 19 (TSK-016-SG08d)', () => {
  const UUID = '0a1b2c3d-0000-4000-8000-000000000001';
  const CLAVE = 'protocols/5/follow-up/42/reviews/7.pdf';
  const duenio = { id: 4, permissions: [] as string[] };
  const otroEvaluador = { id: 6, permissions: [] as string[] };
  const principal = { id: 1, permissions: [] as string[] };
  const historial = { id: 9, permissions: [Permission.RESOLUCION_HISTORIAL] };
  const informes = { id: 8, permissions: [Permission.EVALUACION_INFORMES] };
  let dataSource: { query: jest.Mock };
  let policy: StorageKeyAccessPolicy;

  beforeEach(() => {
    dataSource = {
      query: jest
        .fn()
        .mockResolvedValue([
          { evaluador_id: 4, estado_id: AssignmentStatus.ASSIGNED },
        ]),
    };
    policy = new StorageKeyAccessPolicy(
      {} as never,
      {
        findById: jest
          .fn()
          .mockResolvedValue({ id: 5, principalInvestigatorId: 1 }),
      } as unknown as IProtocolRepository,
      {} as never,
      {} as never,
      dataSource as never,
    );
  });

  describe('parseStorageKey', () => {
    it('reconoce la revisión con protocolo, hito y asignación', () => {
      expect(parseStorageKey(CLAVE)).toEqual({
        rule: 'REVISION_INFORME',
        protocolId: 5,
        agendaEntregableId: 42,
        asignacionInformeId: 7,
      });
    });

    it('la clave del informe del investigador sigue siendo INFORME_SEGUIMIENTO', () => {
      expect(parseStorageKey(`protocols/5/follow-up/42/${UUID}.pdf`)).toEqual({
        rule: 'INFORME_SEGUIMIENTO',
        protocolId: 5,
        agendaEntregableId: 42,
      });
    });

    it.each([
      ['protocols/5/follow-up/42/reviews/abc.pdf', 'asignación no entera'],
      ['protocols/5/follow-up/42/reviews/0.pdf', 'asignación 0'],
      ['protocols/5/follow-up/42/reviews/7.docx', 'extensión no PDF'],
      [`protocols/5/follow-up/42/reviews/${UUID}.pdf`, 'UUID en vez de id'],
      ['protocols/5/follow-up/x/reviews/7.pdf', 'hito no entero'],
      ['protocols/5/follow-up/42/otros/7.pdf', 'segmento distinto de reviews'],
      ['protocols/5/follow-up/42/reviews', 'sin archivo'],
      ['protocols/5/follow-up/42/reviews/7/a.pdf', 'segmento de más'],
    ])('400 para %s (%s)', (clave) => {
      expect(() => parseStorageKey(clave)).toThrow(
        new BadRequestException(INVALIDA),
      );
    });
  });

  describe('lectura', () => {
    it.each([
      ['evaluador dueño', duenio],
      ['EVALUACION_INFORMES', informes],
      ['RESOLUCION_HISTORIAL', historial],
    ])('%s → permitido', async (_nombre, lector) => {
      await expect(
        policy.assertCanRead(CLAVE, lector),
      ).resolves.toBeUndefined();
      const [sql, params] = dataSource.query.mock.calls[0];
      expect(String(sql)).toContain('evaluacion.asignaciones_informe');
      expect(params).toEqual([7, 42, 5]);
    });

    it.each([
      ['otro evaluador', otroEvaluador],
      ['investigador principal', principal],
    ])('%s → 404', async (_nombre, lector) => {
      await expect(policy.assertCanRead(CLAVE, lector)).rejects.toThrow(
        new NotFoundException(ARCHIVO),
      );
    });

    it('asignación que no es del protocolo y el hito de la clave → 404, también con EVALUACION_INFORMES', async () => {
      dataSource.query.mockResolvedValue([]);
      await expect(policy.assertCanRead(CLAVE, informes)).rejects.toThrow(
        new NotFoundException(ARCHIVO),
      );
    });
  });

  describe('escritura', () => {
    it('evaluador dueño con la asignación en ASIGNADO y PDF → permitido', async () => {
      await expect(
        policy.assertCanWrite(CLAVE, CONTENT_TYPE_PDF, duenio),
      ).resolves.toBeUndefined();
    });

    it.each([
      [
        AssignmentStatus.COMPLETED,
        'La revisión de este informe ya fue entregada.',
      ],
      [AssignmentStatus.ARCHIVED, 'La asignación no está vigente.'],
    ])('asignación en %s → 409', async (estado, mensaje) => {
      dataSource.query.mockResolvedValue([
        { evaluador_id: 4, estado_id: estado },
      ]);
      await expect(
        policy.assertCanWrite(CLAVE, CONTENT_TYPE_PDF, duenio),
      ).rejects.toThrow(new ConflictException(mensaje));
    });

    it.each([
      ['otro evaluador', otroEvaluador],
      ['EVALUACION_INFORMES', informes],
    ])('%s → 404', async (_nombre, escritor) => {
      await expect(
        policy.assertCanWrite(CLAVE, CONTENT_TYPE_PDF, escritor),
      ).rejects.toThrow(new NotFoundException(ARCHIVO));
    });

    it('tipo de contenido no PDF → 400', async () => {
      await expect(
        policy.assertCanWrite(CLAVE, CONTENT_TYPE_DOCX, duenio),
      ).rejects.toThrow(BadRequestException);
    });
  });
});
