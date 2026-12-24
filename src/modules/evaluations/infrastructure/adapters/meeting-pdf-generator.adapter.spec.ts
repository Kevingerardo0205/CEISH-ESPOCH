/* eslint-disable @typescript-eslint/no-unsafe-return, @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument */
import { MeetingPdfGeneratorAdapter } from './meeting-pdf-generator.adapter';
import { NotFoundException } from '@nestjs/common';

jest.mock('fs', () => ({
  ...jest.requireActual('fs'),
  existsSync: jest.fn().mockReturnValue(true),
  mkdirSync: jest.fn(),
  writeFileSync: jest.fn(),
}));

describe('MeetingPdfGeneratorAdapter (TSK-009-007)', () => {
  let adapter: MeetingPdfGeneratorAdapter;
  let dataSourceMock: any;
  let pdfGeneratorMock: any;
  let convocatoriaRepoMock: any;
  let itemsRepoMock: any;

  beforeEach(() => {
    convocatoriaRepoMock = {
      findOne: jest.fn(),
      save: jest.fn(),
    };
    itemsRepoMock = {
      find: jest.fn(),
    };

    dataSourceMock = {
      getRepository: jest.fn().mockImplementation((entity) => {
        if (entity.name === 'ConvocatoriaOrmEntity') {
          return convocatoriaRepoMock;
        }
        return itemsRepoMock;
      }),
      // TSK-016-SG08e: tipo de hito y secuencia de los informes (findInformeHitos).
      query: jest.fn().mockResolvedValue([]),
    };

    pdfGeneratorMock = {
      generateCallPdf: jest
        .fn()
        .mockResolvedValue(Buffer.from('%PDF-1.4 mock content')),
    };

    adapter = new MeetingPdfGeneratorAdapter(dataSourceMock, pdfGeneratorMock);
  });

  it('should generate PDF buffer, save to file and update meeting ordenDiaPdfPath', async () => {
    const mockMeeting = {
      id: 'meet-001',
      numeroConvocatoria: '001-2026',
      tipoSession: 'ORDINARIA',
      fechaReunion: new Date('2026-10-15T09:00:00.000Z'),
      lugar: { nombre: 'Sala de Consejo Politécnico' },
      ordenDiaPdfPath: null,
    };
    convocatoriaRepoMock.findOne.mockResolvedValue(mockMeeting);

    const mockItems = [
      {
        id: 'item-01',
        protocoloId: 101,
        itemTipo: 'PROTOCOLO',
        tipoPuntoAgenda: 'EVALUACION_INICIAL',
        orden: 1,
        protocolo: {
          ceishCode: 'CEISH-2026-001',
          title: 'Estudio de Bioética',
          principalInvestigator: { fullName: 'Dra. María Pérez' },
        },
      },
    ];
    itemsRepoMock.find.mockResolvedValue(mockItems);

    const result = await adapter.generateAgendaPdf('meet-001');

    expect(result.url).toBe('/api/evaluations/meetings/meet-001/pdf');
    expect(Buffer.isBuffer(result.buffer)).toBe(true);
    expect(pdfGeneratorMock.generateCallPdf).toHaveBeenCalled();
    const callArg = pdfGeneratorMock.generateCallPdf.mock.calls[0][0] as {
      protocols: Array<{ investigatorName: string }>;
    };
    expect(callArg.protocols[0].investigatorName).toBe('Dra. María Pérez');
    expect(convocatoriaRepoMock.save).toHaveBeenCalled();
  });

  it('con un informe agendado, la sección de protocolos del PDF NO debe listarlo', async () => {
    convocatoriaRepoMock.findOne.mockResolvedValue({
      id: 'meet-004',
      numeroConvocatoria: '004-2026',
      tipoSession: 'ORDINARIA',
      fechaReunion: new Date('2026-09-10T14:00:00.000Z'),
      lugar: null,
      ordenDiaPdfPath: null,
    });
    itemsRepoMock.find.mockResolvedValue([
      {
        id: 'item-10',
        protocoloId: 101,
        itemTipo: 'PROTOCOLO',
        orden: 1,
        protocolo: {
          ceishCode: 'CEISH-2026-010',
          title: 'Protocolo',
          principalInvestigator: null,
        },
      },
      {
        id: 'item-11',
        protocoloId: 202,
        itemTipo: 'INFORME_SEGUIMIENTO',
        orden: 2,
        protocolo: {
          ceishCode: 'CEISH-2026-020',
          title: 'Con informe',
          principalInvestigator: null,
        },
      },
    ]);

    await adapter.generateAgendaPdf('meet-004');

    const callArg = pdfGeneratorMock.generateCallPdf.mock.calls[0][0] as {
      protocols: Array<{ ceishCode: string }>;
    };
    expect(callArg.protocols.map((p) => p.ceishCode)).toEqual([
      'CEISH-2026-010',
    ]);
  });

  it('TSK-016-SG08e: los INFORME_SEGUIMIENTO van a informes (Sección III) con el rótulo del hito, en el orden del día', async () => {
    convocatoriaRepoMock.findOne.mockResolvedValue({
      id: 'meet-005',
      numeroConvocatoria: '005-2026',
      tipoSession: 'ORDINARIA',
      fechaReunion: new Date('2026-09-10T14:00:00.000Z'),
      lugar: null,
      ordenDiaPdfPath: null,
    });
    const informe = (orden: number, informeEntregadoId: number) => ({
      id: `item-${orden}`,
      protocoloId: 300 + orden,
      itemTipo: 'INFORME_SEGUIMIENTO',
      informeEntregadoId,
      orden,
      protocolo: {
        ceishCode: `CEISH-2026-3${orden}`,
        title: `Seguimiento ${orden}`,
        principalInvestigator: { fullName: `Investigador ${orden}` },
      },
    });
    itemsRepoMock.find.mockResolvedValue([
      {
        id: 'item-p',
        protocoloId: 101,
        itemTipo: 'PROTOCOLO',
        orden: 1,
        protocolo: { ceishCode: 'CEISH-2026-101', title: 'P' },
      },
      informe(2, 81),
      informe(3, 82),
      informe(4, 83),
    ]);
    dataSourceMock.query.mockResolvedValue([
      { id: 81, tipo_hito: 'INFORME_AVANCE', numero_secuencia: 2 },
      { id: 82, tipo_hito: 'INFORME_INICIO', numero_secuencia: 1 },
      { id: 83, tipo_hito: 'INFORME_FINAL', numero_secuencia: 1 },
    ]);

    await adapter.generateAgendaPdf('meet-005');

    expect(dataSourceMock.query.mock.calls[0][1]).toEqual([[81, 82, 83]]);
    const callArg = pdfGeneratorMock.generateCallPdf.mock.calls[0][0] as {
      protocols: Array<{ ceishCode: string }>;
      informes: unknown[];
    };
    expect(callArg.protocols.map((p) => p.ceishCode)).toEqual([
      'CEISH-2026-101',
    ]);
    expect(callArg.informes).toEqual([
      {
        ceishCode: 'CEISH-2026-32',
        title: 'Seguimiento 2',
        investigatorName: 'Investigador 2',
        informeLabel: 'Informe periódico de avance n.º 2',
      },
      {
        ceishCode: 'CEISH-2026-33',
        title: 'Seguimiento 3',
        investigatorName: 'Investigador 3',
        informeLabel: 'Informe de inicio de actividades',
      },
      {
        ceishCode: 'CEISH-2026-34',
        title: 'Seguimiento 4',
        investigatorName: 'Investigador 4',
        informeLabel: 'Informe final',
      },
    ]);
  });

  it('TSK-016-SG14: SOLICITUD_RENOVACION va a la Sección III con su propio rótulo, en el orden del día, sin tocar informes ni protocolos', async () => {
    convocatoriaRepoMock.findOne.mockResolvedValue({
      id: 'meet-006',
      numeroConvocatoria: '006-2026',
      tipoSession: 'ORDINARIA',
      fechaReunion: new Date('2026-09-10T14:00:00.000Z'),
      lugar: null,
      ordenDiaPdfPath: null,
    });
    itemsRepoMock.find.mockResolvedValue([
      {
        id: 'item-p',
        protocoloId: 101,
        itemTipo: 'PROTOCOLO',
        orden: 1,
        protocolo: { ceishCode: 'CEISH-2026-101', title: 'P' },
      },
      {
        id: 'item-i',
        protocoloId: 302,
        itemTipo: 'INFORME_SEGUIMIENTO',
        informeEntregadoId: 81,
        orden: 2,
        protocolo: {
          ceishCode: 'CEISH-2026-302',
          title: 'Seguimiento',
          principalInvestigator: { fullName: 'Investigador A' },
        },
      },
      {
        id: 'item-r',
        protocoloId: 403,
        itemTipo: 'SOLICITUD_RENOVACION',
        orden: 3,
        protocolo: {
          ceishCode: 'CEISH-2026-403',
          title: 'Renovación',
          principalInvestigator: { fullName: 'Investigador B' },
        },
      },
    ]);
    dataSourceMock.query.mockResolvedValue([
      { id: 81, tipo_hito: 'INFORME_AVANCE', numero_secuencia: 1 },
    ]);

    await adapter.generateAgendaPdf('meet-006');

    // La solicitud no se consulta como informe.
    expect(dataSourceMock.query.mock.calls[0][1]).toEqual([[81]]);
    const callArg = pdfGeneratorMock.generateCallPdf.mock.calls[0][0] as {
      protocols: Array<{ ceishCode: string }>;
      informes: unknown[];
    };
    expect(callArg.protocols.map((p) => p.ceishCode)).toEqual([
      'CEISH-2026-101',
    ]);
    expect(callArg.informes).toEqual([
      {
        ceishCode: 'CEISH-2026-302',
        title: 'Seguimiento',
        investigatorName: 'Investigador A',
        informeLabel: 'Informe periódico de avance n.º 1',
      },
      {
        ceishCode: 'CEISH-2026-403',
        title: 'Renovación',
        investigatorName: 'Investigador B',
        informeLabel: 'Solicitud de renovación del aval (Anexo 25)',
      },
    ]);
  });

  it('should pass date=null and time="Por definir" when fechaReunion is null', async () => {
    convocatoriaRepoMock.findOne.mockResolvedValue({
      id: 'meet-002',
      numeroConvocatoria: '002-2026',
      tipoSession: 'ORDINARIA',
      fechaReunion: null,
      lugar: null,
      ordenDiaPdfPath: null,
    });
    itemsRepoMock.find.mockResolvedValue([]);

    await adapter.generateAgendaPdf('meet-002');

    const callArg = pdfGeneratorMock.generateCallPdf.mock.calls[0][0] as {
      date: Date | null;
      time: string;
      placeName: string;
    };
    expect(callArg.date).toBeNull();
    expect(callArg.time).toBe('Por definir');
    expect(callArg.placeName).toBe('Por definir');
  });

  it('should pass placeName="Por definir" when lugar is null', async () => {
    convocatoriaRepoMock.findOne.mockResolvedValue({
      id: 'meet-003',
      numeroConvocatoria: '003-2026',
      tipoSession: 'ORDINARIA',
      fechaReunion: new Date('2026-08-20T14:00:00.000Z'),
      lugar: null,
      ordenDiaPdfPath: null,
    });
    itemsRepoMock.find.mockResolvedValue([]);

    await adapter.generateAgendaPdf('meet-003');

    const callArg = pdfGeneratorMock.generateCallPdf.mock.calls[0][0] as {
      placeName: string;
    };
    expect(callArg.placeName).toBe('Por definir');
  });

  it('should throw NotFoundException if meeting does not exist', async () => {
    convocatoriaRepoMock.findOne.mockResolvedValue(null);

    await expect(adapter.generateAgendaPdf('non-existent-id')).rejects.toThrow(
      NotFoundException,
    );
  });
});
