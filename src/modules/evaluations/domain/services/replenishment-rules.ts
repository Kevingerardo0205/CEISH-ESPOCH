import { EvaluatorProfile } from '../../../../shared/enums/evaluator-enums';
import { AssignmentStatus } from '../enums/assignment-status.enum';
import {
  MIN_ASSIGNED_EVALUATORS,
  MissingComposition,
  QuotaEvaluatorValidatorService,
} from './quota-evaluator-validator.service';

/**
 * TSK-015-N28-6c-2 (spec-003 RF-14.12 y RF-14.15): reglas del grupo de evaluadores de una versión
 * mayor que 1. Dominio puro. Una fila sin perfil (null) cuenta como persona, ocupa cupo y no es de
 * Sociedad civil.
 */

/** Etapa derivada; no se guarda. */
export const INCOMPLETE_GROUP_STAGE = 'Falta completar evaluadores';

/** Con alguna fila en estos estados la versión ya está activada. */
export const ACTIVATED_VERSION_STATES: readonly AssignmentStatus[] = [
  AssignmentStatus.ASSIGNED,
  AssignmentStatus.COMPLETED,
  AssignmentStatus.REASIGNED_VENCIMIENTO,
  AssignmentStatus.REASIGNED_COI,
];

export const MISSING_COMPOSITION_PHRASES: Record<MissingComposition, string> = {
  SOCIEDAD_CIVIL: 'falta Sociedad civil',
  NO_SOCIEDAD_CIVIL: 'falta una persona que no sea de Sociedad civil',
};

export type GroupProfile = EvaluatorProfile | null;

export interface EvaluatorGroup {
  /** Personas del grupo (la «n» de «n de m»). */
  count: number;
  /** Lo requerido: el mayor entre la meta y 2 (la «m»). Es también el tope. */
  required: number;
  missingComposition: MissingComposition | null;
  complete: boolean;
}

export type DeclarationRejection =
  | { reason: 'TOO_FEW' }
  | { reason: 'COMPOSITION'; missing: MissingComposition }
  | { reason: 'REQUIRED_REACHED'; required: number };

export type ReplenishmentRejection =
  | { reason: 'CAP_REACHED'; cap: number }
  | { reason: 'EXTRA_WRONG_TYPE'; missing: MissingComposition }
  | { reason: 'LAST_SLOT_COMPOSITION'; missing: MissingComposition };

export function requiredEvaluators(goal: number): number {
  return Math.max(goal, MIN_ASSIGNED_EVALUATORS);
}

export function isVersionActivated(statusIds: readonly number[]): boolean {
  return statusIds.some((statusId) =>
    ACTIVATED_VERSION_STATES.some((state) => +state === statusId),
  );
}

export function evaluateGroup(
  profiles: readonly GroupProfile[],
  goal: number,
): EvaluatorGroup {
  const required = requiredEvaluators(goal);
  const missingComposition =
    QuotaEvaluatorValidatorService.missingComposition(profiles);
  return {
    count: profiles.length,
    required,
    missingComposition,
    complete: profiles.length >= required && missingComposition === null,
  };
}

/** «falta completar evaluadores (n de m)», con lo que falte de la composición. */
export function incompleteGroupPhrase(group: EvaluatorGroup): string {
  const phrase = `falta completar evaluadores (${group.count} de ${group.required})`;
  return group.missingComposition
    ? `${phrase} · ${MISSING_COMPOSITION_PHRASES[group.missingComposition]}`
    : phrase;
}

/**
 * Salida «continuar con 2 o más»: motivo por el que no procede sobre las filas elegibles en 5, o
 * null. La recepción completa la comprueba quien llama.
 */
export function declarationRejection(
  profiles: readonly GroupProfile[],
  goal: number,
): DeclarationRejection | null {
  if (profiles.length < MIN_ASSIGNED_EVALUATORS) return { reason: 'TOO_FEW' };
  const group = evaluateGroup(profiles, goal);
  if (group.missingComposition) {
    return { reason: 'COMPOSITION', missing: group.missingComposition };
  }
  return group.count >= group.required
    ? { reason: 'REQUIRED_REACHED', required: group.required }
    : null;
}

/**
 * Motivo por el que no se puede añadir una persona, o null. `occupied` son las filas elegibles en
 * 5, 6 y 7. Con el tope alcanzado o superado solo entra el tipo que falta (cupo extra); en el último
 * cupo, el conjunto resultante debe tener los dos tipos.
 */
export function replenishmentRejection(
  occupied: readonly GroupProfile[],
  newProfile: EvaluatorProfile,
  goal: number,
): ReplenishmentRejection | null {
  const cap = requiredEvaluators(goal);
  if (occupied.length >= cap) {
    const missing = QuotaEvaluatorValidatorService.missingComposition(occupied);
    if (!missing) return { reason: 'CAP_REACHED', cap };
    const addsCivilSociety = newProfile === EvaluatorProfile.SOCIEDAD_CIVIL;
    return addsCivilSociety === (missing === 'SOCIEDAD_CIVIL')
      ? null
      : { reason: 'EXTRA_WRONG_TYPE', missing };
  }
  if (occupied.length === cap - 1) {
    const missing = QuotaEvaluatorValidatorService.missingComposition([
      ...occupied,
      newProfile,
    ]);
    if (missing) return { reason: 'LAST_SLOT_COMPOSITION', missing };
  }
  return null;
}
