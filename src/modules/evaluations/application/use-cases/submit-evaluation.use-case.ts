import { NotFoundException } from '@nestjs/common';
import { ActiveAssignmentWithResult } from '../../domain/ports/evaluation.repository.port';
import { calcularResultadoPleno } from '../../domain/services/calcular-resultado-pleno';
import { IProtocolRepository } from '../../../protocols/domain/ports/protocol.repository.port';

export interface ISubmitEvaluationRepository {
  findActiveAssignmentsByVersionId(
    versionId: number,
  ): Promise<ActiveAssignmentWithResult[]>;
}

export class SubmitEvaluationUseCase {
  constructor(
    private readonly evaluationRepository: ISubmitEvaluationRepository,
    private readonly protocolRepository: IProtocolRepository,
  ) {}

  /**
   * Verifica si el protocolo cumple el 100% de completitud para emitir resolución [RF-12.4].
   * Condiciones: isRiskLevelDesignated = true, versionActualId definido y calcularResultadoPleno
   * da CALCULADO sobre las asignaciones activas (5, 6, 7) de esa versión: todas en COMPLETED con
   * dictamen válido y al menos una. Sin número fijo de evaluadores (TSK-015-N28-6h).
   */
  public async isCompletion100PercentByProtocolId(
    protocolId: number,
  ): Promise<boolean> {
    const protocol = await this.protocolRepository.findById(protocolId);
    if (!protocol) {
      throw new NotFoundException(
        `Protocolo con ID ${protocolId} no encontrado.`,
      );
    }

    if (!protocol.isRiskLevelDesignated) {
      return false;
    }

    if (!protocol.versionActualId) {
      return false;
    }

    const assignments =
      await this.evaluationRepository.findActiveAssignmentsByVersionId(
        protocol.versionActualId,
      );

    if (assignments.length === 0) {
      return false;
    }

    const calculo = calcularResultadoPleno(
      assignments.map((a) => ({
        estadoId: a.statusId,
        resultadoId: a.resultadoId,
      })),
    );
    return calculo.estado === 'CALCULADO';
  }

  /**
   * Avanza el protocolo a EVALUADO (statusId=14) si cumple RF-12.4.
   * Idempotente: si ya está en 14 o las condiciones no se cumplen, no modifica nada.
   * Usado para reparar protocolos que ya tienen 4 dictámenes entregados pero cuyo
   * statusId no se actualizó por el bug TSK-002-N34.
   */
  public async finalizeIfComplete(
    protocolId: number,
  ): Promise<{ protocolId: number; advanced: boolean; message: string }> {
    const isComplete =
      await this.isCompletion100PercentByProtocolId(protocolId);
    if (!isComplete) {
      return {
        protocolId,
        advanced: false,
        message: 'El protocolo no cumple aún las condiciones para EVALUADO.',
      };
    }
    await this.protocolRepository.update(protocolId, { statusId: 14 });
    return {
      protocolId,
      advanced: true,
      message: 'Protocolo avanzado a EVALUADO (statusId=14).',
    };
  }
}
