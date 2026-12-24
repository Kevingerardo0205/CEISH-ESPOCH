/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
import { DataSource } from 'typeorm';
import { MeetingTypeOrmRepository } from './meeting-typeorm.repository';
import type { MeetingPlaceFullModel } from '../../domain/entities/meeting.entity';
import type { FindPlacesOptions } from '../../domain/ports/meeting-repository.port';
import { ConvocatoriaProtocoloOrmEntity } from '../database/entities/convocatoria-protocolo.orm-entity';
import { ConvocatoriaItemTipo } from '../../../../shared/enums/agenda-section.enum';

/** Crea un mock de QueryBuilder encadenable para createQueryBuilder(). */
function makeQbMock(getResult: unknown) {
  const qb: any = {};
  const chain = () => qb;
  qb.leftJoinAndSelect = chain;
  qb.innerJoinAndSelect = chain;
  qb.orderBy = chain;
  qb.skip = chain;
  qb.take = chain;
  qb.andWhere = chain;
  qb.where = chain;
  qb.getManyAndCount = jest.fn().mockResolvedValue(getResult);
  qb.getMany = jest.fn().mockResolvedValue(getResult);
  return qb;
}

/** Helper para crear un mock de DataSource que retorna findOne y createQueryBuilder. */
function makeDataSourceMock(findOneResult: unknown, qbResult?: unknown) {
  return {
    getRepository: jest.fn().mockReturnValue({
      findOne: jest.fn().mockResolvedValue(findOneResult),
      createQueryBuilder: jest
        .fn()
        .mockReturnValue(makeQbMock(qbResult ?? [[], 0])),
    }),
  } as unknown as DataSource;
}

describe('MeetingTypeOrmRepository — tolerancia a fechas string del ORM', () => {
  describe('findById', () => {
    it('tolera fechaReunion como string YYYY-MM-DD sin lanzar toISOString sobre string', async () => {
      const ds = makeDataSourceMock({
        id: 'aabbccdd-0000-0000-0000-000000000001',
        numeroConvocatoria: '001-2026',
        anioLectivo: 2026,
        tipoSession: 'ORDINARIA',
        // pg puede entregar string en vez de Date para timestamptz
        fechaReunion: '2026-10-15',
        fechaEntregaEvaluacion: '2026-10-08',
        estado: 'PROGRAMADA',
        lugar: null,
        convocatoriaProtocolos: [],
      });
      const repo = new MeetingTypeOrmRepository(ds);
      const result = await repo.findById(
        'aabbccdd-0000-0000-0000-000000000001',
      );

      expect(result).not.toBeNull();
      // El modelo de dominio debe tener Date, nunca string
      expect(result!.meetingDate).toBeInstanceOf(Date);
      expect(result!.evalSubmissionDeadline).toBeInstanceOf(Date);
      // No lanza al serializar
      expect(() => result!.meetingDate!.toISOString()).not.toThrow();
    });

    it('tolera fechaReunion null sin lanzar', async () => {
      const ds = makeDataSourceMock({
        id: 'aabbccdd-0000-0000-0000-000000000002',
        numeroConvocatoria: '002-2026',
        anioLectivo: 2026,
        tipoSession: 'ORDINARIA',
        fechaReunion: null,
        fechaEntregaEvaluacion: null,
        estado: 'PROGRAMADA',
        lugar: null,
        convocatoriaProtocolos: [],
      });
      const repo = new MeetingTypeOrmRepository(ds);
      const result = await repo.findById(
        'aabbccdd-0000-0000-0000-000000000002',
      );

      expect(result).not.toBeNull();
      expect(result!.meetingDate).toBeNull();
      expect(result!.evalSubmissionDeadline).toBeNull();
    });

    it('acepta fechaReunion como Date nativo', async () => {
      const d = new Date('2026-10-15T09:00:00.000Z');
      const ds = makeDataSourceMock({
        id: 'aabbccdd-0000-0000-0000-000000000003',
        numeroConvocatoria: '003-2026',
        anioLectivo: 2026,
        tipoSession: 'ORDINARIA',
        fechaReunion: d,
        fechaEntregaEvaluacion: new Date('2026-10-08T23:59:59.000Z'),
        estado: 'PROGRAMADA',
        lugar: null,
        convocatoriaProtocolos: [],
      });
      const repo = new MeetingTypeOrmRepository(ds);
      const result = await repo.findById(
        'aabbccdd-0000-0000-0000-000000000003',
      );

      expect(result!.meetingDate).toBe(d);
    });

    describe('TSK-016-SG08e: conteos y revisionesResumen', () => {
      const MEETING_ID = 'aabbccdd-0000-0000-0000-0000000008e1';
      const items = [
        { orden: 1, itemTipo: 'PROTOCOLO', protocoloId: 1, versionId: 11 },
        { orden: 2, itemTipo: 'PROTOCOLO', protocoloId: 2, versionId: 12 },
        {
          orden: 3,
          itemTipo: 'INFORME_SEGUIMIENTO',
          protocoloId: 3,
          informeEntregadoId: 70,
        },
        {
          orden: 4,
          itemTipo: 'INFORME_SEGUIMIENTO',
          protocoloId: 4,
          informeEntregadoId: 71,
        },
      ];
      const crearDs = () => {
        const query = jest
          .fn<Promise<unknown[]>, [string, unknown[]]>()
          .mockImplementation((sql: string) =>
            Promise.resolve(
              sql.includes('asignaciones_informe')
                ? [
                    {
                      informe_entregado_id: 70,
                      total: 3,
                      entregadas: 2,
                      aprobado: 1,
                      observado: 1,
                      cierre: 0,
                    },
                  ]
                : [],
            ),
          );
        const ds = {
          getRepository: jest.fn().mockReturnValue({
            findOne: jest.fn().mockResolvedValue({
              id: MEETING_ID,
              numeroConvocatoria: '001-2095',
              tipoSession: 'ORDINARIA',
              fechaReunion: null,
              fechaEntregaEvaluacion: null,
              estado: 'PROGRAMADA',
              lugar: null,
              convocatoriaProtocolos: items,
            }),
          }),
          query,
        } as unknown as DataSource;
        return { ds, query };
      };

      it('protocolCount cuenta solo PROTOCOLO e informesCount los INFORME_SEGUIMIENTO', async () => {
        const { ds } = crearDs();
        const result = await new MeetingTypeOrmRepository(ds).findById(
          MEETING_ID,
        );
        expect(result!.protocolCount).toBe(2);
        expect(result!.informesCount).toBe(2);
      });

      it('sin withReviewSummary: revisionesResumen null en todos y no consulta asignaciones_informe', async () => {
        const { ds, query } = crearDs();
        const result = await new MeetingTypeOrmRepository(ds).findById(
          MEETING_ID,
        );
        expect(result!.protocols.map((p) => p.revisionesResumen)).toEqual([
          null,
          null,
          null,
          null,
        ]);
        expect(
          query.mock.calls.some(([sql]) =>
            sql.includes('asignaciones_informe'),
          ),
        ).toBe(false);
      });

      it('con withReviewSummary: resumen por informe de la convocatoria, ceros sin asignaciones, null en PROTOCOLO', async () => {
        const { ds, query } = crearDs();
        const result = await new MeetingTypeOrmRepository(ds).findById(
          MEETING_ID,
          { withReviewSummary: true },
        );
        expect(result!.protocols.map((p) => p.revisionesResumen)).toEqual([
          null,
          null,
          {
            total: 3,
            entregadas: 2,
            recomendaciones: {
              APROBADO: 1,
              OBSERVADO: 1,
              CIERRE_DEFINITIVO: 0,
            },
          },
          {
            total: 0,
            entregadas: 0,
            recomendaciones: {
              APROBADO: 0,
              OBSERVADO: 0,
              CIERRE_DEFINITIVO: 0,
            },
          },
        ]);
        const [sql, params] = query.mock.calls.find(([s]) =>
          s.includes('asignaciones_informe'),
        )!;
        expect(sql).toContain('ai.convocatoria_id = $1');
        expect(sql).toContain('FILTER (WHERE ai.estado_id = $2)');
        expect(params).toEqual([
          MEETING_ID,
          7,
          'APROBADO',
          'OBSERVADO',
          'CIERRE_DEFINITIVO',
        ]);
      });

      it('TSK-016-SG14: sin ítems SOLICITUD_RENOVACION no consulta solicitudes_renovacion y solicitudRenovacionId queda en null', async () => {
        const { ds, query } = crearDs();
        const result = await new MeetingTypeOrmRepository(ds).findById(
          MEETING_ID,
        );
        expect(result!.protocols.map((p) => p.solicitudRenovacionId)).toEqual([
          null,
          null,
          null,
          null,
        ]);
        expect(
          query.mock.calls.some(([sql]) =>
            sql.includes('solicitudes_renovacion'),
          ),
        ).toBe(false);
      });
    });

    describe('TSK-016-SG14 (v1.7.56, decisión 133): ítem SOLICITUD_RENOVACION', () => {
      const MEETING_ID = 'aabbccdd-0000-0000-0000-0000000014a1';
      const items = [
        {
          id: 'cp-p',
          orden: 1,
          itemTipo: 'PROTOCOLO',
          protocoloId: 1,
          versionId: 11,
        },
        {
          id: 'cp-i',
          orden: 2,
          itemTipo: 'INFORME_SEGUIMIENTO',
          protocoloId: 2,
          informeEntregadoId: 70,
        },
        {
          id: 'cp-r1',
          orden: 3,
          itemTipo: 'SOLICITUD_RENOVACION',
          protocoloId: 3,
          protocolo: {
            ceishCode: 'CEISH-2026-003',
            title: 'Renovación',
            principalInvestigator: { fullName: 'Investigador R' },
          },
        },
        {
          id: 'cp-r2',
          orden: 4,
          itemTipo: 'SOLICITUD_RENOVACION',
          protocoloId: 4,
        },
      ];
      const crearDs = () => {
        const query = jest
          .fn<Promise<unknown[]>, [string, unknown[]]>()
          .mockImplementation((sql: string) =>
            Promise.resolve(
              sql.includes('solicitudes_renovacion')
                ? [{ convocatoria_protocolo_id: 'cp-r1', solicitud_id: 9 }]
                : [],
            ),
          );
        const ds = {
          getRepository: jest.fn().mockReturnValue({
            findOne: jest.fn().mockResolvedValue({
              id: MEETING_ID,
              numeroConvocatoria: '001-2096',
              tipoSession: 'ORDINARIA',
              fechaReunion: null,
              fechaEntregaEvaluacion: null,
              estado: 'PROGRAMADA',
              lugar: null,
              convocatoriaProtocolos: items,
            }),
          }),
          query,
        } as unknown as DataSource;
        return { ds, query };
      };

      it('trae solicitudRenovacionId por JOIN con convocatoria_protocolo_id; los otros dos tipos quedan en null', async () => {
        const { ds, query } = crearDs();
        const result = await new MeetingTypeOrmRepository(ds).findById(
          MEETING_ID,
        );
        expect(result!.protocols.map((p) => p.itemTipo)).toEqual([
          ConvocatoriaItemTipo.PROTOCOLO,
          ConvocatoriaItemTipo.INFORME_SEGUIMIENTO,
          ConvocatoriaItemTipo.SOLICITUD_RENOVACION,
          ConvocatoriaItemTipo.SOLICITUD_RENOVACION,
        ]);
        // cp-r2 no tiene solicitud vinculada → null.
        expect(result!.protocols.map((p) => p.solicitudRenovacionId)).toEqual([
          null,
          null,
          9,
          null,
        ]);
        expect(result!.protocols[2]).toMatchObject({
          protocolId: 3,
          ceishCode: 'CEISH-2026-003',
          investigatorName: 'Investigador R',
          informeEntregadoId: null,
          versionId: null,
        });
        const [sql, params] = query.mock.calls.find(([s]) =>
          s.includes('solicitudes_renovacion'),
        )!;
        expect(sql).toContain(
          'JOIN seguimiento.solicitudes_renovacion sr ON sr.convocatoria_protocolo_id = cp.id',
        );
        expect(params).toEqual([
          ['cp-r1', 'cp-r2'],
          ConvocatoriaItemTipo.SOLICITUD_RENOVACION,
        ]);
      });

      it('los conteos de PROTOCOLO e INFORME_SEGUIMIENTO no incluyen las solicitudes', async () => {
        const { ds } = crearDs();
        const result = await new MeetingTypeOrmRepository(ds).findById(
          MEETING_ID,
        );
        expect(result!.protocolCount).toBe(1);
        expect(result!.informesCount).toBe(1);
      });
    });
  });

  describe('findAll', () => {
    it('tolera fechaReunion como string en items de lista', async () => {
      const ds = makeDataSourceMock(undefined, [
        [
          {
            id: 'aabbccdd-0000-0000-0000-000000000004',
            numeroConvocatoria: '004-2026',
            anioLectivo: 2026,
            tipoSession: 'ORDINARIA',
            fechaReunion: '2026-10-15',
            fechaEntregaEvaluacion: '2026-10-08',
            estado: 'PROGRAMADA',
            lugar: null,
            convocatoriaProtocolos: [],
          },
        ],
        1,
      ]);
      const repo = new MeetingTypeOrmRepository(ds);
      const result = await repo.findAll();

      expect(result.items).toHaveLength(1);
      const item = result.items[0];
      expect(item.meetingDate).toBeInstanceOf(Date);
      expect(() => item.meetingDate!.toISOString()).not.toThrow();
    });

    it('tolera fechaReunion null en items de lista', async () => {
      const ds = makeDataSourceMock(undefined, [
        [
          {
            id: 'aabbccdd-0000-0000-0000-000000000005',
            numeroConvocatoria: '005-2026',
            anioLectivo: 2026,
            tipoSession: 'ORDINARIA',
            fechaReunion: null,
            fechaEntregaEvaluacion: null,
            estado: 'PROGRAMADA',
            lugar: null,
            convocatoriaProtocolos: [],
          },
        ],
        1,
      ]);
      const repo = new MeetingTypeOrmRepository(ds);
      const result = await repo.findAll();

      expect(result.items[0].meetingDate).toBeNull();
    });

    it('TSK-016-SG08e: protocolCount solo PROTOCOLO e informesCount los INFORME_SEGUIMIENTO', async () => {
      const ds = makeDataSourceMock(undefined, [
        [
          {
            id: 'aabbccdd-0000-0000-0000-0000000008e2',
            numeroConvocatoria: '002-2095',
            tipoSession: 'ORDINARIA',
            fechaReunion: null,
            fechaEntregaEvaluacion: null,
            estado: 'PROGRAMADA',
            lugar: null,
            convocatoriaProtocolos: [
              { itemTipo: 'PROTOCOLO' },
              { itemTipo: 'INFORME_SEGUIMIENTO' },
              { itemTipo: 'INFORME_SEGUIMIENTO' },
              { itemTipo: 'INFORME_SEGUIMIENTO' },
            ],
          },
        ],
        1,
      ]);
      const result = await new MeetingTypeOrmRepository(ds).findAll();
      expect(result.items[0].protocolCount).toBe(1);
      expect(result.items[0].informesCount).toBe(3);
    });

    it('orderBy se invoca con (c.fechaReunion, DESC, NULLS LAST)', async () => {
      const qb: any = {};
      const chain = () => qb;
      qb.leftJoinAndSelect = chain;
      qb.orderBy = jest.fn().mockImplementation(chain);
      qb.skip = chain;
      qb.take = chain;
      qb.andWhere = chain;
      qb.getManyAndCount = jest.fn().mockResolvedValue([[], 0]);

      const ds = {
        getRepository: jest.fn().mockReturnValue({
          createQueryBuilder: jest.fn().mockReturnValue(qb),
        }),
      } as unknown as DataSource;

      const repo = new MeetingTypeOrmRepository(ds);
      await repo.findAll();

      expect(qb.orderBy).toHaveBeenCalledWith(
        'c.fechaReunion',
        'DESC',
        'NULLS LAST',
      );
    });
  });

  describe('findAllPlaces', () => {
    /** Crea un DataSource mock con find() para LugarOrmEntity. */
    function makePlacesDataSource(
      findResult: object[],
      findSpy: jest.Mock,
    ): DataSource {
      return {
        getRepository: jest.fn().mockReturnValue({
          find: findSpy.mockResolvedValue(findResult),
        }),
      } as unknown as DataSource;
    }

    const lugarActivo = {
      id: 'uuid-001',
      nombre: 'Sala A',
      direccion: 'Piso 3',
      esVirtual: false,
      enlaceReunion: undefined,
      activo: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const lugarSinDireccion = {
      id: 'uuid-002',
      nombre: 'Virtual B',
      direccion: undefined,
      esVirtual: true,
      enlaceReunion: 'https://meet.example.com',
      activo: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    it('sin opciones llama repo.find con where:{activo:true} y order:{nombre:ASC}', async () => {
      const spy = jest.fn();
      const ds = makePlacesDataSource([lugarActivo], spy);
      const repo = new MeetingTypeOrmRepository(ds);

      await repo.findAllPlaces();

      expect(spy).toHaveBeenCalledWith({
        where: { activo: true },
        order: { nombre: 'ASC' },
      });
    });

    it('includeInactive:false llama repo.find con where:{activo:true}', async () => {
      const spy = jest.fn();
      const ds = makePlacesDataSource([lugarActivo], spy);
      const repo = new MeetingTypeOrmRepository(ds);
      const opts: FindPlacesOptions = { includeInactive: false };

      await repo.findAllPlaces(opts);

      expect(spy).toHaveBeenCalledWith({
        where: { activo: true },
        order: { nombre: 'ASC' },
      });
    });

    it('includeInactive:true llama repo.find con where:{} (sin filtro activo)', async () => {
      const spy = jest.fn();
      const ds = makePlacesDataSource([lugarActivo, lugarSinDireccion], spy);
      const repo = new MeetingTypeOrmRepository(ds);
      const opts: FindPlacesOptions = { includeInactive: true };

      await repo.findAllPlaces(opts);

      expect(spy).toHaveBeenCalledWith({
        where: {},
        order: { nombre: 'ASC' },
      });
    });

    it('mapea a MeetingPlaceFullModel con claves exactas en inglés camelCase', async () => {
      const spy = jest.fn();
      const ds = makePlacesDataSource([lugarActivo], spy);
      const repo = new MeetingTypeOrmRepository(ds);

      const result = await repo.findAllPlaces();

      expect(result).toHaveLength(1);
      const item: MeetingPlaceFullModel = result[0];
      expect(item.id).toBe('uuid-001');
      expect(item.name).toBe('Sala A');
      expect(item.address).toBe('Piso 3');
      expect(item.isVirtual).toBe(false);
      expect(item.meetingLink).toBeNull();
      expect(item.isActive).toBe(true);
    });

    it('address y meetingLink son null cuando la ORM entidad devuelve undefined', async () => {
      const spy = jest.fn();
      const ds = makePlacesDataSource([lugarSinDireccion], spy);
      const repo = new MeetingTypeOrmRepository(ds);

      const result = await repo.findAllPlaces({ includeInactive: true });

      const item: MeetingPlaceFullModel = result[0];
      expect(item.address).toBeNull();
      expect(item.meetingLink).toBe('https://meet.example.com');
      expect(item.isVirtual).toBe(true);
      expect(item.isActive).toBe(false);
    });

    it('no expone campos ORM (nombre, esVirtual, activo, direccion, enlaceReunion)', async () => {
      const spy = jest.fn();
      const ds = makePlacesDataSource([lugarActivo], spy);
      const repo = new MeetingTypeOrmRepository(ds);

      const result = await repo.findAllPlaces();
      const item = result[0] as unknown as Record<string, unknown>;

      expect(item).not.toHaveProperty('nombre');
      expect(item).not.toHaveProperty('esVirtual');
      expect(item).not.toHaveProperty('activo');
      expect(item).not.toHaveProperty('direccion');
      expect(item).not.toHaveProperty('enlaceReunion');
    });
  });

  describe('saveMeetingWithAtomicNumber — propagación de fecha_limite_ts (TSK-002-N44)', () => {
    /** Construye un DataSource mock con queryRunner que captura las llamadas a query(). */
    function makeQrDataSource(sequenceValue: number = 1): {
      ds: DataSource;
      queryCalls: Array<[string, unknown[]]>;
    } {
      const queryCalls: Array<[string, unknown[]]> = [];
      const qr: any = {
        connect: jest.fn().mockResolvedValue(undefined),
        startTransaction: jest.fn().mockResolvedValue(undefined),
        query: jest
          .fn()
          .mockImplementation((sql: string, params: unknown[]) => {
            queryCalls.push([sql, params ?? []]);
            // Simular las distintas respuestas del queryRunner
            if (sql.includes('secuencias_convocatoria')) {
              return Promise.resolve([{ ultimo_secuencial: sequenceValue }]);
            }
            return Promise.resolve([]);
          }),
        manager: {
          save: jest
            .fn()
            .mockImplementation((_Entity: any, entity: any) =>
              Promise.resolve({ ...entity, id: 'uuid-test-01' }),
            ),
          findOne: jest.fn().mockResolvedValue({
            id: 991,
            protocolId: 100,
          }),
        },
        commitTransaction: jest.fn().mockResolvedValue(undefined),
        rollbackTransaction: jest.fn().mockResolvedValue(undefined),
        release: jest.fn().mockResolvedValue(undefined),
      };
      const ds = {
        getRepository: jest.fn().mockReturnValue({}),
        createQueryRunner: jest.fn().mockReturnValue(qr),
      } as unknown as DataSource;
      return { ds, queryCalls };
    }

    it('N44-U-01: escribe fecha_limite (date) Y fecha_limite_ts (timestamp) en el UPDATE cuando hay versiones agendadas', async () => {
      const { ds, queryCalls } = makeQrDataSource();
      const repo = new MeetingTypeOrmRepository(ds);

      const evalDeadline = new Date('2026-10-14T17:00:00.000Z');
      await repo.saveMeetingWithAtomicNumber(
        {
          sessionType: 'ORDINARIA',
          meetingDate: new Date('2026-10-08T09:00:00.000Z'),
          protocolVersionIds: [991],
        },
        '2026',
        evalDeadline,
      );

      const updateCall = queryCalls.find(
        ([sql]) => sql.includes('fecha_limite') && sql.includes('UPDATE'),
      );
      expect(updateCall).toBeDefined();
      const [, params] = updateCall!;
      // $1 = fecha_limite (string date), $2 = fecha_limite_ts (Date), $3 = version ids, $4 = estado ASSIGNED
      expect(typeof params[0]).toBe('string'); // fecha_limite como YYYY-MM-DD
      expect(params[1]).toBe(evalDeadline); // fecha_limite_ts = instante exacto
      expect(params[2]).toEqual([991]);
    });

    it('N44-U-02: el UPDATE incluye fecha_limite_ts = $2 en el SQL (no solo fecha_limite)', async () => {
      const { ds, queryCalls } = makeQrDataSource();
      const repo = new MeetingTypeOrmRepository(ds);

      await repo.saveMeetingWithAtomicNumber(
        {
          sessionType: 'ORDINARIA',
          meetingDate: new Date('2026-10-08T09:00:00.000Z'),
          protocolVersionIds: [991],
        },
        '2026',
        new Date('2026-10-14T17:00:00.000Z'),
      );

      const updateCall = queryCalls.find(
        ([sql]) => sql.includes('fecha_limite') && sql.includes('UPDATE'),
      );
      expect(updateCall).toBeDefined();
      const [sql] = updateCall!;
      expect(sql).toContain('fecha_limite_ts');
      expect(sql).toContain('$2');
    });

    it('N44-U-03: sin protocolVersionIds vacío, no se ejecuta el UPDATE', async () => {
      const { ds, queryCalls } = makeQrDataSource();
      const repo = new MeetingTypeOrmRepository(ds);

      await repo.saveMeetingWithAtomicNumber(
        {
          sessionType: 'ORDINARIA',
          meetingDate: new Date('2026-10-08T09:00:00.000Z'),
          protocolVersionIds: [],
        },
        '2026',
        new Date('2026-10-14T17:00:00.000Z'),
      );

      const updateCall = queryCalls.find(
        ([sql]) => sql.includes('fecha_limite') && sql.includes('UPDATE'),
      );
      expect(updateCall).toBeUndefined();
    });

    it('SG08a-U-01: las filas de protocolo se guardan con item_tipo PROTOCOLO explícito y sin informe', async () => {
      const { ds } = makeQrDataSource();
      const repo = new MeetingTypeOrmRepository(ds);

      await repo.saveMeetingWithAtomicNumber(
        {
          sessionType: 'ORDINARIA',
          meetingDate: new Date('2026-10-08T09:00:00.000Z'),
          protocolVersionIds: [991],
        },
        '2026',
        new Date('2026-10-14T17:00:00.000Z'),
      );

      const qr = (ds.createQueryRunner as jest.Mock)() as {
        manager: { save: jest.Mock<unknown, [unknown, unknown]> };
      };
      const filas = qr.manager.save.mock.calls
        .filter(([Entity]) => Entity === ConvocatoriaProtocoloOrmEntity)
        .map(([, entity]) => entity as ConvocatoriaProtocoloOrmEntity);
      expect(filas).toHaveLength(1);
      expect(filas[0].itemTipo).toBe(ConvocatoriaItemTipo.PROTOCOLO);
      expect(filas[0].versionId).toBe(991);
      expect(filas[0].informeEntregadoId).toBeUndefined();
    });
  });

  describe('findPendingProtocols', () => {
    it('tolera receptionDate como string y filtra protocolos sin activeVersion', async () => {
      const protocols = [
        {
          id: 42,
          activeVersion: { id: 991, versionNumber: 2 },
          responseDeadline: null,
          receptionDate: '2026-09-15',
          createdAt: new Date('2026-01-01'),
          ceishCode: 'CEISH-042',
          title: 'Test protocol',
          studyType: null,
          principalInvestigator: null,
        },
        {
          id: 99,
          activeVersion: null, // debe filtrarse
          responseDeadline: null,
          receptionDate: '2026-09-01',
          createdAt: new Date('2026-01-01'),
          ceishCode: null,
          title: null,
          studyType: null,
          principalInvestigator: null,
        },
      ];
      const ds = makeDataSourceMock(undefined, protocols);
      const repo = new MeetingTypeOrmRepository(ds);
      const result = await repo.findPendingProtocols();

      // Solo el protocolo con activeVersion debe aparecer
      expect(result).toHaveLength(1);
      expect(result[0].protocolId).toBe(42);
      expect(result[0].versionId).toBe(991);
      // receptionDate debe ser Date, no string
      expect(result[0].receptionDate).toBeInstanceOf(Date);
      expect(() => result[0].receptionDate!.toISOString()).not.toThrow();
    });
  });

  describe('findNextMeeting (RF-ALR.f.7, TSK-015-N07)', () => {
    const makeQueryDs = (rows: unknown[]) => {
      const query = jest.fn().mockResolvedValue(rows);
      return { ds: { query } as unknown as DataSource, query };
    };

    it('consulta PROGRAMADA y EN_CURSO con la zona America/Guayaquil', async () => {
      const { ds, query } = makeQueryDs([]);
      await new MeetingTypeOrmRepository(ds).findNextMeeting();
      expect(query).toHaveBeenCalledTimes(1);
      expect(query.mock.calls[0][1]).toEqual([
        'PROGRAMADA',
        'EN_CURSO',
        'America/Guayaquil',
        'PROTOCOLO',
        'INFORME_SEGUIMIENTO',
      ]);
    });

    it('TSK-016-SG08e: protocolos solo de ítems PROTOCOLO ($4) e informes distintos de INFORME_SEGUIMIENTO ($5)', async () => {
      const { ds, query } = makeQueryDs([]);
      await new MeetingTypeOrmRepository(ds).findNextMeeting();
      const sql = query.mock.calls[0][0] as string;
      expect(sql).toMatch(
        /COUNT\(DISTINCT cp\.protocolo_id\)[\s\S]*?cp\.item_tipo = \$4[\s\S]*?AS "protocolCount"/,
      );
      expect(sql).toMatch(
        /COUNT\(DISTINCT cp\.informe_entregado_id\)[\s\S]*?cp\.eliminado_en IS NULL[\s\S]*?cp\.item_tipo = \$5[\s\S]*?AS "informesCount"/,
      );
    });

    it('sin filas → null', async () => {
      const { ds } = makeQueryDs([]);
      await expect(
        new MeetingTypeOrmRepository(ds).findNextMeeting(),
      ).resolves.toBeNull();
    });

    it('mapea la fila: fecha string a Date, conteo string a número y lugar', async () => {
      const { ds } = makeQueryDs([
        {
          id: 'aabbccdd-0000-0000-0000-000000000077',
          meetingNumber: '077-2090',
          sessionType: 'ORDINARIA',
          meetingDate: '2090-01-10T15:30:00.000Z',
          placeId: 'place-1',
          placeName: 'Sala virtual',
          placeAddress: null,
          placeIsVirtual: true,
          placeLink: 'https://meet.example.test/ceish',
          protocolCount: '2',
          informesCount: '3',
        },
      ]);
      const result = await new MeetingTypeOrmRepository(ds).findNextMeeting();
      expect(result).toEqual({
        id: 'aabbccdd-0000-0000-0000-000000000077',
        meetingNumber: '077-2090',
        sessionType: 'ORDINARIA',
        meetingDate: new Date('2090-01-10T15:30:00.000Z'),
        place: {
          id: 'place-1',
          name: 'Sala virtual',
          address: null,
          isVirtual: true,
          meetingLink: 'https://meet.example.test/ceish',
        },
        protocolCount: 2,
        informesCount: 3,
      });
      expect(result!.meetingDate).toBeInstanceOf(Date);
    });

    it('sin lugar (placeId null) → place null', async () => {
      const { ds } = makeQueryDs([
        {
          id: 'aabbccdd-0000-0000-0000-000000000078',
          meetingNumber: '078-2090',
          sessionType: 'ORDINARIA',
          meetingDate: new Date('2090-01-11T15:30:00.000Z'),
          placeId: null,
          placeName: null,
          placeAddress: null,
          placeIsVirtual: null,
          placeLink: null,
          protocolCount: 0,
          informesCount: 0,
        },
      ]);
      const result = await new MeetingTypeOrmRepository(ds).findNextMeeting();
      expect(result!.place).toBeNull();
      expect(result!.protocolCount).toBe(0);
    });
  });
});

describe('MeetingTypeOrmRepository.findEvaluatorGroupsForVersions (TSK-015-N28-6c-3)', () => {
  const crear = (rows: unknown[]) => {
    const query = jest
      .fn<Promise<unknown[]>, [string, unknown[]]>()
      .mockResolvedValue(rows);
    return {
      query,
      repo: new MeetingTypeOrmRepository({ query } as unknown as DataSource),
    };
  };

  it('sin versiones no consulta', async () => {
    const t = crear([]);

    await expect(t.repo.findEvaluatorGroupsForVersions([])).resolves.toEqual(
      [],
    );
    expect(t.query).not.toHaveBeenCalled();
  });

  it('solo versiones mayores que 1 y solo filas en 6 y 7 (el 5 no cuenta)', async () => {
    const t = crear([]);

    await t.repo.findEvaluatorGroupsForVersions([201, 202]);

    const [sql, params] = t.query.mock.calls[0];
    expect(sql).toContain('vp.numero_version > 1');
    expect(sql).toContain('a.estado_id = ANY($2::int[])');
    expect(params).toEqual([
      [201, 202],
      [6, 7],
    ]);
  });

  it('agrupa por versión: una entrada por asignación, null si no tiene perfil, vacío sin asignaciones', async () => {
    const t = crear([
      {
        protocolVersionId: '201',
        protocolCode: 'CEISH-201',
        versionNumber: '2',
        assignmentId: '1',
        profileName: 'Jurídico',
      },
      {
        protocolVersionId: '201',
        protocolCode: 'CEISH-201',
        versionNumber: '2',
        assignmentId: '2',
        profileName: null,
      },
      {
        protocolVersionId: 202,
        protocolCode: 'CEISH-202',
        versionNumber: 3,
        assignmentId: null,
        profileName: null,
      },
    ]);

    await expect(
      t.repo.findEvaluatorGroupsForVersions([201, 202]),
    ).resolves.toEqual([
      {
        protocolVersionId: 201,
        protocolCode: 'CEISH-201',
        versionNumber: 2,
        profileNames: ['Jurídico', null],
      },
      {
        protocolVersionId: 202,
        protocolCode: 'CEISH-202',
        versionNumber: 3,
        profileNames: [],
      },
    ]);
  });
});

describe('MeetingTypeOrmRepository.findAssignedVersionsWithoutScheduledMeeting (TSK-015-N28-6a)', () => {
  it('entrega la fecha de recepción solo con recepción en 10, sin filtrar versiones por la recepción', async () => {
    const query = jest
      .fn<Promise<unknown[]>, [string, unknown[]]>()
      .mockResolvedValue([]);
    const repo = new MeetingTypeOrmRepository({
      query,
    } as unknown as DataSource);

    await repo.findAssignedVersionsWithoutScheduledMeeting();

    const [sql, params] = query.mock.calls[0];
    expect(sql).toContain(
      'CASE WHEN r.estado_id = $2 THEN r.fecha_recepcion END AS "receptionDate"',
    );
    expect(params).toEqual(['CANCELADA', 10]);
    expect(sql.slice(sql.lastIndexOf('WHERE rd.has_active'))).not.toContain(
      'r.estado_id',
    );
  });
});
