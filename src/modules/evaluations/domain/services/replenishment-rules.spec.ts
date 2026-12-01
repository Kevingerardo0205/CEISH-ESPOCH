import { EvaluatorProfile } from '../../../../shared/enums/evaluator-enums';
import {
  declarationRejection,
  evaluateGroup,
  incompleteGroupPhrase,
  isVersionActivated,
  replenishmentRejection,
  requiredEvaluators,
} from './replenishment-rules';
import type { GroupProfile } from './replenishment-rules';

/** TSK-015-N28-6c-2 (spec-003 RF-14.12 y RF-14.15 v1.7.17): tabla de decisión del grupo. */

const JUR = EvaluatorProfile.JURIDICO;
const MET = EvaluatorProfile.METODOLOGICO;
const SC = EvaluatorProfile.SOCIEDAD_CIVIL;
/** Fila sin `perfil_id`: cuenta como persona y no es de Sociedad civil. */
const SIN = null;

describe('requiredEvaluators: el mayor entre la meta y 2', () => {
  it.each([
    [0, 2],
    [1, 2],
    [2, 2],
    [3, 3],
    [4, 4],
  ])('meta %i → %i', (meta, requerido) => {
    expect(requiredEvaluators(meta)).toBe(requerido);
  });
});

describe('isVersionActivated: alguna fila en 6, 7, 26 o 27', () => {
  it.each<[number[], boolean]>([
    [[], false],
    [[5, 5], false],
    [[8], false],
    [[5, 8], false],
    [[6], true],
    [[7], true],
    [[26], true],
    [[27], true],
    [[5, 8, 27], true],
  ])('estados %j → %s', (estados, activada) => {
    expect(isVersionActivated(estados)).toBe(activada);
  });
});

describe('evaluateGroup: completo = lo requerido, Sociedad civil y alguien que no lo sea', () => {
  it.each<[string, GroupProfile[], number, string | null, boolean]>([
    ['sin filas', [], 2, 'SOCIEDAD_CIVIL', false],
    ['los dos tipos con meta 2', [JUR, SC], 2, null, true],
    ['número sin Sociedad civil', [JUR, MET], 2, 'SOCIEDAD_CIVIL', false],
    ['solo Sociedad civil', [SC, SC], 2, 'NO_SOCIEDAD_CIVIL', false],
    [
      'la fila sin perfil no es Sociedad civil',
      [JUR, SIN],
      2,
      'SOCIEDAD_CIVIL',
      false,
    ],
    ['la fila sin perfil sirve como quien no lo es', [SC, SIN], 2, null, true],
    ['composición sin el número', [JUR, SC], 4, null, false],
    ['la fila sin perfil cuenta en el número', [JUR, SC, SIN], 3, null, true],
    ['meta 1 exige 2', [SC], 1, 'NO_SOCIEDAD_CIVIL', false],
    ['meta 0 exige 2', [SC, JUR], 0, null, true],
    ['más filas que lo requerido', [JUR, MET, SC], 2, null, true],
  ])('%s', (_caso, perfiles, meta, falta, completo) => {
    expect(evaluateGroup(perfiles, meta)).toEqual({
      count: perfiles.length,
      required: Math.max(meta, 2),
      missingComposition: falta,
      complete: completo,
    });
  });
});

describe('incompleteGroupPhrase', () => {
  it.each<[GroupProfile[], number, string]>([
    [[JUR, SC], 4, 'falta completar evaluadores (2 de 4)'],
    [
      [SIN, JUR],
      2,
      'falta completar evaluadores (2 de 2) · falta Sociedad civil',
    ],
    [[], 1, 'falta completar evaluadores (0 de 2) · falta Sociedad civil'],
    [
      [SC],
      1,
      'falta completar evaluadores (1 de 2) · falta una persona que no sea de Sociedad civil',
    ],
  ])('%j con meta %i', (perfiles, meta, frase) => {
    expect(incompleteGroupPhrase(evaluateGroup(perfiles, meta))).toBe(frase);
  });
});

describe('declarationRejection: salida «continuar con 2 o más»', () => {
  const pocos = { reason: 'TOO_FEW' };
  const sinSc = { reason: 'COMPOSITION', missing: 'SOCIEDAD_CIVIL' };
  const soloSc = { reason: 'COMPOSITION', missing: 'NO_SOCIEDAD_CIVIL' };

  it.each<[string, GroupProfile[], number, object | null]>([
    ['sin filas', [], 4, pocos],
    ['una sola fila', [SC], 4, pocos],
    ['una sola fila aunque la meta sea 1', [SC], 1, pocos],
    ['dos sin Sociedad civil', [JUR, MET], 4, sinSc],
    ['la fila sin perfil no es Sociedad civil', [JUR, SIN], 4, sinSc],
    ['dos de Sociedad civil', [SC, SC], 4, soloSc],
    ['dos con los dos tipos y meta 4', [JUR, SC], 4, null],
    ['la fila sin perfil sirve como quien no lo es', [SIN, SC], 3, null],
    ['tres de cuatro', [JUR, MET, SC], 4, null],
    [
      'meta 2 alcanzada',
      [JUR, SC],
      2,
      { reason: 'REQUIRED_REACHED', required: 2 },
    ],
    [
      'con meta 1 lo requerido es 2',
      [JUR, SC],
      1,
      { reason: 'REQUIRED_REACHED', required: 2 },
    ],
    [
      'lo requerido alcanzado con meta 3',
      [JUR, MET, SC],
      3,
      { reason: 'REQUIRED_REACHED', required: 3 },
    ],
    ['la composición se comprueba antes que el número', [JUR, MET], 2, sinSc],
  ])('%s', (_caso, perfiles, meta, rechazo) => {
    expect(declarationRejection(perfiles, meta)).toEqual(rechazo);
  });
});

describe('replenishmentRejection: tope, cupo extra y último cupo', () => {
  const tope = (cap: number) => ({ reason: 'CAP_REACHED', cap });
  const extra = (missing: string) => ({ reason: 'EXTRA_WRONG_TYPE', missing });
  const ultimo = (missing: string) => ({
    reason: 'LAST_SLOT_COMPOSITION',
    missing,
  });

  it.each<[string, GroupProfile[], EvaluatorProfile, number, object | null]>([
    // G < tope - 1: no se exige composición
    ['grupo vacío con tope 2', [], JUR, 2, null],
    ['queda más de un cupo', [JUR], MET, 4, null],
    ['queda más de un cupo, solo Sociedad civil', [SC], SC, 3, null],
    // G = tope - 1: el resultado debe tener los dos tipos
    ['último cupo que completa', [JUR], SC, 2, null],
    ['último cupo con quien no es Sociedad civil', [SC], JUR, 2, null],
    ['último cupo sin Sociedad civil', [JUR], MET, 2, ultimo('SOCIEDAD_CIVIL')],
    [
      'último cupo solo de Sociedad civil',
      [SC],
      SC,
      2,
      ultimo('NO_SOCIEDAD_CIVIL'),
    ],
    [
      'último cupo con la composición ya presente',
      [JUR, SC, MET],
      JUR,
      4,
      null,
    ],
    [
      'la fila sin perfil cubre a quien no es Sociedad civil',
      [SIN],
      SC,
      2,
      null,
    ],
    [
      'la fila sin perfil no cubre Sociedad civil',
      [SIN],
      JUR,
      2,
      ultimo('SOCIEDAD_CIVIL'),
    ],
    // G = tope
    ['tope con los dos tipos', [JUR, SC], MET, 2, tope(2)],
    [
      'tope con los dos tipos, otro de Sociedad civil',
      [JUR, SC],
      SC,
      2,
      tope(2),
    ],
    ['cupo extra de Sociedad civil', [JUR, MET], SC, 2, null],
    [
      'cupo extra del tipo que no falta',
      [JUR, MET],
      JUR,
      2,
      extra('SOCIEDAD_CIVIL'),
    ],
    ['cupo extra de quien no es Sociedad civil', [SC, SC], JUR, 2, null],
    [
      'cupo extra de Sociedad civil cuando sobra',
      [SC, SC],
      SC,
      2,
      extra('NO_SOCIEDAD_CIVIL'),
    ],
    [
      'la fila sin perfil ocupa cupo',
      [SIN, JUR],
      MET,
      2,
      extra('SOCIEDAD_CIVIL'),
    ],
    [
      'la fila sin perfil cuenta como no Sociedad civil',
      [SIN, SC],
      JUR,
      2,
      tope(2),
    ],
    // G > tope: versión nacida con una fila más
    ['tope superado y falta Sociedad civil', [JUR, MET, SIN], SC, 2, null],
    [
      'tope superado, tipo que no falta',
      [JUR, MET, SIN],
      JUR,
      2,
      extra('SOCIEDAD_CIVIL'),
    ],
    [
      'tope superado y falta quien no es Sociedad civil',
      [SC, SC, SC],
      MET,
      2,
      null,
    ],
    ['tope superado con los dos tipos', [JUR, MET, SC], SC, 2, tope(2)],
  ])('%s', (_caso, ocupadas, nuevo, meta, rechazo) => {
    expect(replenishmentRejection(ocupadas, nuevo, meta)).toEqual(rechazo);
  });

  it('con meta 0 el tope es 2', () => {
    expect(replenishmentRejection([JUR, SC], MET, 0)).toEqual(tope(2));
  });
});
