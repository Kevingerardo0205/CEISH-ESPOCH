import { ConflictException } from '@nestjs/common';
import { rejectResearchTeamMembers } from './research-team-conflict';

describe('rejectResearchTeamMembers (RF-14.16, TSK-015-DT20)', () => {
  const PROTOCOL = 10;
  const PRINCIPAL = 40;

  const conflictsFor = (critical: number[], institutional: number[] = []) => ({
    checkConflict: jest.fn((_protocolId: number, evaluatorId: number) =>
      Promise.resolve({
        hasConflict:
          critical.includes(evaluatorId) || institutional.includes(evaluatorId),
        critical: critical.includes(evaluatorId),
      }),
    ),
  });

  it('RTC-U-01: uno en conflicto → 409 que lo nombra', async () => {
    const conflicts = conflictsFor([21]);

    const error = await rejectResearchTeamMembers(
      PROTOCOL,
      [20, 21],
      PRINCIPAL,
      conflicts,
    ).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ConflictException);
    expect((error as ConflictException).message).toBe(
      'El evaluador con ID 21 forma parte del equipo investigador del protocolo.',
    );
    expect(conflicts.checkConflict.mock.calls).toEqual([
      [PROTOCOL, 20],
      [PROTOCOL, 21],
    ]);
  });

  it('RTC-U-02: varios (equipo e investigador principal) → 409 que nombra a todos en el orden enviado', async () => {
    const error = await rejectResearchTeamMembers(
      PROTOCOL,
      [PRINCIPAL, 20, 21],
      PRINCIPAL,
      conflictsFor([21]),
    ).catch((e: unknown) => e);

    expect((error as ConflictException).message).toBe(
      `Los evaluadores con ID ${PRINCIPAL}, 21 forman parte del equipo investigador del protocolo.`,
    );
  });

  it('RTC-U-03: ninguno en conflicto (el institucional no cuenta) → no lanza', async () => {
    await expect(
      rejectResearchTeamMembers(
        PROTOCOL,
        [20, 21],
        null,
        conflictsFor([], [20]),
      ),
    ).resolves.toBeUndefined();
  });
});
