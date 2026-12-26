import { MeetingRecipientsService } from './meeting-recipients.service';
import type {
  AssignedEvaluatorInfo,
  IMeetingRepositoryPort,
} from '../../domain/ports/meeting-repository.port';
import type {
  IUserRepository,
  UserByRole,
} from '../../../auth/domain/ports/user.repository.port';

const member = (
  id: number,
  fullName: string,
  roleCodes: string[],
): UserByRole => ({
  id,
  fullName,
  institutionalEmail: `u${id}@test.local`,
  roleCodes,
});

const assigned = (
  evaluatorId: number,
  fullName: string,
  email: string | null = `u${evaluatorId}@test.local`,
): AssignedEvaluatorInfo => ({
  assignmentId: evaluatorId * 10,
  evaluatorId,
  protocolId: 1,
  evaluatorEmail: email,
  evaluatorFullName: fullName,
  protocolCode: null,
  evaluatorProfile: 'Salud',
  isAssignedForAnnex10: false,
});

describe('MeetingRecipientsService (TSK-009-N29, spec-003 RF-09.7)', () => {
  const findByRoleCodes = jest.fn<Promise<UserByRole[]>, [string[]]>();
  const findAssigned = jest.fn<Promise<AssignedEvaluatorInfo[]>, [number[]]>();
  const service = new MeetingRecipientsService(
    {
      findAssignedEvaluatorsForVersions: findAssigned,
    } as unknown as IMeetingRepositoryPort,
    { findByRoleCodes } as unknown as IUserRepository,
  );

  beforeEach(() => {
    findByRoleCodes.mockReset().mockResolvedValue([]);
    findAssigned.mockReset().mockResolvedValue([]);
  });

  it('pide solo los roles PRESIDENTE y EVALUADOR (la Secretaría no)', async () => {
    await service.findCallMembers();
    expect(findByRoleCodes.mock.calls).toEqual([[['PRESIDENTE', 'EVALUADOR']]]);
  });

  it('el aviso de fecha de entrega consulta sin estados (solo ASIGNADO por defecto)', async () => {
    await service.findDeadlineRecipients([137]);
    expect(findAssigned.mock.calls).toEqual([[[137]]]);
  });

  it('une los dos grupos sin repetidos: Presidencia primero y luego por nombre', async () => {
    findByRoleCodes.mockResolvedValue([
      member(1, 'Zoe', ['EVALUADOR']),
      member(2, 'Ana', ['EVALUADOR']),
      member(3, 'Presi', ['EVALUADOR', 'PRESIDENTE']),
    ]);
    findAssigned.mockResolvedValue([
      assigned(1, 'Zoe'),
      assigned(1, 'Zoe'),
      assigned(8, 'Luis'),
      assigned(8, 'Luis'),
    ]);

    expect(await service.preview({ protocolVersionIds: [137] })).toEqual([
      { userId: 3, fullName: 'Presi', roles: ['PRESIDENTE', 'EVALUADOR'] },
      { userId: 2, fullName: 'Ana', roles: ['EVALUADOR'] },
      { userId: 8, fullName: 'Luis', roles: ['EVALUADOR'] },
      { userId: 1, fullName: 'Zoe', roles: ['EVALUADOR'] },
    ]);
  });

  it('un asignado sin correo no entra: ese envío no sale', async () => {
    findAssigned.mockResolvedValue([assigned(8, 'Luis', null)]);
    expect(await service.preview({ protocolVersionIds: [137] })).toEqual([]);
  });

  it('informes y renovaciones no agregan a nadie; sin versiones consulta con []', async () => {
    findByRoleCodes.mockResolvedValue([member(2, 'Ana', ['EVALUADOR'])]);
    expect(
      await service.preview({ followUpReportIds: [1], renewalRequestIds: [2] }),
    ).toEqual([{ userId: 2, fullName: 'Ana', roles: ['EVALUADOR'] }]);
    expect(findAssigned.mock.calls).toEqual([[[]]]);
  });
});
