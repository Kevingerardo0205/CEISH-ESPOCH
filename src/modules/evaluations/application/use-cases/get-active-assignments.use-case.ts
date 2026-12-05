import { NotFoundException } from '@nestjs/common';
import { ApiProperty } from '@nestjs/swagger';
import { AssignmentStatus } from '../../domain/enums/assignment-status.enum';
import { EvaluationAssignmentOrmEntity } from '../../infrastructure/database/evaluation-assignment.entity.orm';
import { ActiveVersionRow } from '../../domain/ports/evaluation.repository.port';
import { toEvaluatorProfile } from '../../../../shared/enums/evaluator-enums';

// TSK-015-N28-6j: lee la versión activa del protocolo (o la v1 si no hay).
// TSK-015-N28-6j (parámetro version): con version=N lee esa versión; si no existe, 404.
// Deuda técnica: la escritura (assign-evaluators.use-case.ts:127-143,
// evaluations.service.ts:856-858, EvaluatorAssignmentAdapterService) sigue fijada
// a numero_version=1. Si se habilitan evaluaciones de versiones posteriores,
// escritor y lector deben cambiarse juntos.

export interface IActiveAssignmentsQueryRepository {
  findProtocolWithActiveVersion(
    protocolId: number,
  ): Promise<ActiveVersionRow | null>;
  findVersionByProtocolId(
    protocolId: number,
    versionNumber: number,
  ): Promise<{ id: number } | null>;
  findVersionNumbersByProtocolId(protocolId: number): Promise<number[]>;
  findActiveAssignmentsByVersionId(
    versionId: number,
  ): Promise<EvaluationAssignmentOrmEntity[]>;
}

export interface ActiveAssignmentItemDto {
  assignmentId: number;
  evaluatorId: number;
  evaluatorFullName: string;
  evaluatorProfile:
    | 'JURIDICO'
    | 'SOCIEDAD_CIVIL'
    | 'METODOLOGICO'
    | 'SALUD'
    | 'BIOETICO'
    | null;
  status: 'SUGGESTED' | 'ASSIGNED' | 'COMPLETED';
  isAssignedForAnnex10: boolean;
  /** ISO-8601 completo (con hora). */
  assignedAt: string | null;
  /** Fecha de calendario YYYY-MM-DD sin hora; el cliente debe interpretarla como fecha local. */
  deadlineDate: string | null;
  /** ISO-8601 completo (con hora). */
  submittedAt: string | null;
}

export class ActiveAssignmentsDto {
  @ApiProperty({ example: 1 })
  protocolId!: number;

  @ApiProperty({ example: 'CEISH-2026-001', nullable: true })
  ceishCode!: string | null;

  @ApiProperty({ example: 42, nullable: true })
  versionId!: number | null;

  @ApiProperty({ example: 2, nullable: true })
  versionNumber!: number | null;

  @ApiProperty({
    example: [1, 2],
    type: [Number],
    description:
      'Números de versión que existen en el protocolo, en orden ascendente (para el selector de versión).',
  })
  availableVersions!: number[];

  @ApiProperty({ type: () => [Object] })
  assignments!: ActiveAssignmentItemDto[];
}

const STATUS_MAP: Partial<
  Record<number, 'SUGGESTED' | 'ASSIGNED' | 'COMPLETED'>
> = {
  [AssignmentStatus.SUGGESTED]: 'SUGGESTED',
  [AssignmentStatus.ASSIGNED]: 'ASSIGNED',
  [AssignmentStatus.COMPLETED]: 'COMPLETED',
};

export class GetActiveAssignmentsUseCase {
  constructor(private readonly repository: IActiveAssignmentsQueryRepository) {}

  /**
   * Sin versionNumber: la versión activa del protocolo (o la 1 si no tiene).
   * Con versionNumber: esa versión; si el protocolo no la tiene, 404.
   */
  async execute(
    protocolId: number,
    versionNumber?: number,
  ): Promise<ActiveAssignmentsDto> {
    const protocolRow =
      await this.repository.findProtocolWithActiveVersion(protocolId);
    if (!protocolRow) {
      throw new NotFoundException(
        `El protocolo con ID ${protocolId} no existe.`,
      );
    }

    const availableVersions =
      await this.repository.findVersionNumbersByProtocolId(protocolId);

    let versionId: number | null = protocolRow.versionId;
    let resolvedVersionNumber: number | null = protocolRow.versionNumber;
    if (versionNumber !== undefined) {
      const version = await this.repository.findVersionByProtocolId(
        protocolId,
        versionNumber,
      );
      if (!version) {
        throw new NotFoundException(
          `La versión ${versionNumber} no existe en el protocolo con ID ${protocolId}.`,
        );
      }
      versionId = version.id;
      resolvedVersionNumber = versionNumber;
    }

    if (!versionId) {
      return {
        protocolId,
        ceishCode: protocolRow.ceishCode,
        versionId: null,
        versionNumber: null,
        availableVersions,
        assignments: [],
      };
    }

    const raw =
      await this.repository.findActiveAssignmentsByVersionId(versionId);

    const mapped: ActiveAssignmentItemDto[] = raw
      .map((a): ActiveAssignmentItemDto => {
        const profile = toEvaluatorProfile(a.profile?.name);
        return {
          assignmentId: a.id,
          evaluatorId: a.evaluatorId,
          evaluatorFullName: a.evaluator?.fullName ?? '',
          evaluatorProfile: profile,
          status: STATUS_MAP[a.statusId] as
            'SUGGESTED' | 'ASSIGNED' | 'COMPLETED',
          isAssignedForAnnex10: a.isAssignedForAnnex10,
          assignedAt:
            a.assignedAt instanceof Date
              ? a.assignedAt.toISOString()
              : a.assignedAt
                ? String(a.assignedAt)
                : null,
          deadlineDate: a.deadline ?? null,
          submittedAt: a.actualSubmissionDate
            ? a.actualSubmissionDate instanceof Date
              ? a.actualSubmissionDate.toISOString()
              : String(a.actualSubmissionDate)
            : null,
        };
      })
      .sort((x, y) => {
        const tx = x.assignedAt ? new Date(x.assignedAt).getTime() : Infinity;
        const ty = y.assignedAt ? new Date(y.assignedAt).getTime() : Infinity;
        if (tx !== ty) return tx - ty;
        return x.assignmentId - y.assignmentId;
      });

    return {
      protocolId,
      ceishCode: protocolRow.ceishCode,
      versionId,
      versionNumber: resolvedVersionNumber,
      availableVersions,
      assignments: mapped,
    };
  }
}
