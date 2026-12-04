import { getHex, hexDistance, GAMEPLAY_HEXES, type Hex, type HexId } from './board';
import rules from './deploy-rules.json';
import { tileOccupant } from '../components/tile-recipes';

export { rules as deployRules };

export type Person = (typeof rules.crew)[number] & { sprite: string; color: string; shore?: HexId; movement: number };

export function startingCrew(): Person[] {
  return rules.crew.map(person => {
    const actor = tileOccupant(person.occupant).actor;
    if (!actor) throw new Error(`Missing crew actor: ${person.occupant}.`);
    return { ...person, sprite: actor.sprite, color: actor.color, movement: rules.baseMovement };
  });
}

export function landingTargets(boat: Hex, crew: readonly Person[]) {
  const rule = rules.card.landingTarget;
  const nearby = rule.distanceFromBoat === 1 ? boat.neighbors.flatMap(id => getHex(id) ?? []) : GAMEPLAY_HEXES;
  return nearby.flatMap(hex => {
    if (hex.terrain !== rule.terrain || hexDistance(boat, hex) !== rule.distanceFromBoat) return [];
    const remaining = rules.hexCapacity - crew.filter(person => person.shore === hex.id).length;
    return remaining > 0 ? [{ hex, remaining }] : [];
  });
}

export function landPerson(boat: Hex, crew: readonly Person[], personId: string, hex: Hex) {
  const person = crew.find(candidate => candidate.id === personId);
  if (!person || person.shore || !landingTargets(boat, crew).some(target => target.hex.id === hex.id)) return false;
  person.shore = hex.id;
  return true;
}
