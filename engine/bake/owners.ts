import type { Character } from "../model/character";
import type { Entity } from "../model/entity";
import { parseId } from "../model/ids";
import type { BackgroundNames } from "../model/world-rules";
import { PART_OF } from "../subsystems/core.vocab";
import { OWNS, REGISTERED_AS } from "../subsystems/public-records.vocab";
import { backgroundPerson, drawName, type Town } from "./town";

/**
 * Somebody owns every registered business. Where nobody is written as the owner (an `owns` link),
 * it is someone from town, made here, with a home, a phone and a license like anyone: if only the
 * businesses a case cares about had an owner on file, a blank would say which ones don't matter.
 *
 * The owner of a setting's business is the same person in every case set there, unless a case
 * writes another.
 */

const AGES = [28, 76] as const;

/** Whether an organization has a registration of its own: it isn't a branch, or an office that needs none. */
export const isRegistered = (e: Entity | Character): boolean => e.kind === "organization" && e.attrs[REGISTERED_AS] !== "none" && !e.links.some((l) => l.rel === PART_OF);

export interface OwnersOut {
  owners: Character[];
  /** New person → the business they own. */
  ownerOf: Map<string, string>;
}

/** Adds the missing owners to `entities`, in place. */
export function assignOwners(town: Town, entities: Map<string, Entity | Character>, names: BackgroundNames | undefined): OwnersOut {
  const out: OwnersOut = { owners: [], ownerOf: new Map() };
  if (!names) return out;
  const owned = new Set([...entities.values()].flatMap((e) => e.links.filter((l) => l.rel === OWNS).map((l) => l.to as string)));
  for (const org of [...entities.values()].filter((e) => isRegistered(e) && !owned.has(e.id)).sort((a, b) => (a.id < b.id ? -1 : 1))) {
    const p = parseId(org.id)!;
    const id = `${p.namespace}:char.gen.owner.${p.slug}`;
    const rng = town.rngFor(id).fork(`owner:${id}`);
    const person = backgroundPerson(id, drawName(names, rng), rng.int(...AGES) + town.birthdays(id));
    const owner = { ...person, links: [{ rel: OWNS, to: org.id }] } as unknown as Character;
    entities.set(id, owner);
    out.owners.push(owner);
    out.ownerOf.set(id, org.id);
  }
  return out;
}
