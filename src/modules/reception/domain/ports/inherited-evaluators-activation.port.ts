/** Avisos de una activación; se envían solo después del commit y `send` no lanza. */
export interface PendingActivationNotice {
  send(): Promise<void>;
}

/**
 * TSK-015-N28-6b y N28-6c-2 (spec-003 RF-14.12): activación de los evaluadores heredados de una
 * versión mayor que 1 cuando su recepción queda completa y el grupo está completo. Lo implementa
 * `evaluations`.
 */
export abstract class IInheritedEvaluatorsActivationPort {
  /**
   * Trabaja dentro de la transacción que guarda la recepción. `transaction` es opaco para recepción:
   * solo la implementación conoce su tipo. Con el grupo incompleto no activa y no es un fallo.
   * Sobre una versión ya activada no cambia nada.
   */
  abstract activate(
    transaction: unknown,
    params: {
      protocolId: number;
      versionId: number;
      protocolCode?: string | null;
      /** La recepción pasa a COMPLETO desde otro estado: si falta, se avisa a la Presidencia. */
      becameComplete: boolean;
    },
  ): Promise<PendingActivationNotice>;
}
