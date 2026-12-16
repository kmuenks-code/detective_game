import type { Character } from "../model/character";
import type { Entity } from "../model/entity";
import { parseId } from "../model/ids";
import type { BackgroundPhones } from "../model/world-rules";
import type { Rng } from "../rng/rng";
import { LINE, OWNED_BY, PHONE_NUMBER, USED_BY } from "../subsystems/phone.vocab";

/**
 * Gives a phone to every adult and organization without one, and a number to every phone without
 * one, from the world rules `background.phones`. Like descriptions (people.ts), this covers
 * everyone alike: if only the people a case cares about had a phone on file, a blank would say who
 * doesn't matter.
 *
 * Each phone has its own RNG fork, and numbers are handed out to authored phones first, so adding
 * background people changes no number the case already has.
 */

const MAX_TRIES = 1000;

/** `D` is a digit; anything else is literal. */
const drawNumber = (pattern: string, rng: Rng): string => pattern.replace(/D/g, () => String(rng.int(0, 9)));

export interface PhonesOut {
  phones: (Entity | Character)[];
  /** New phone id → whose it is. */
  ownerOf: Map<string, string>;
}

/** Fills in phones and numbers in `entities`, in place. `background` tells who earlier generators made. */
export function assignPhones(
  namespace: string,
  entities: Map<string, Entity | Character>,
  background: ReadonlySet<string>,
  rules: BackgroundPhones | undefined,
  rng: Rng,
): PhonesOut {
  const out: PhonesOut = { phones: [], ownerOf: new Map() };
  if (!rules) return out;
  const taken = new Set<string>();
  const haveOne = new Set<string>();
  for (const e of entities.values()) {
    if (e.kind !== "phone") continue;
    const number = e.attrs[PHONE_NUMBER];
    if (typeof number === "string") taken.add(number);
    for (const l of e.links) if (l.rel === OWNED_BY || l.rel === USED_BY) haveOne.add(l.to);
  }
  const numberFor = (id: string): string => {
    const own = rng.fork(`phone:${id}`);
    for (let i = 0; i < MAX_TRIES; i++) {
      const n = drawNumber(rules.numberPattern, own);
      if (taken.has(n)) continue;
      taken.add(n);
      return n;
    }
    throw new Error(`Can't find a free phone number for pattern "${rules.numberPattern}" (world rules background.phones)`);
  };

  const ids = [...entities.keys()].sort((a, b) => Number(background.has(a)) - Number(background.has(b)) || (a < b ? -1 : 1));
  for (const id of ids) {
    const e = entities.get(id)!;
    if (e.kind === "phone" && typeof e.attrs[PHONE_NUMBER] !== "string") {
      entities.set(id, { ...e, attrs: { ...e.attrs, [PHONE_NUMBER]: numberFor(id) } } as Entity);
      continue;
    }
    const org = e.kind === "organization";
    if (!org && !(e.kind === "character" && (e as Character).profile.age >= rules.minAge)) continue;
    if (haveOne.has(id)) continue;
    const p = parseId(id)!;
    const phoneId = `${namespace}:phone.gen.${p.namespace.replace(/-/g, "_")}.${p.slug}`;
    const phone = {
      id: phoneId,
      kind: "phone",
      attrs: { [PHONE_NUMBER]: numberFor(phoneId), [LINE]: org ? "business" : "personal" },
      links: [{ rel: OWNED_BY, to: id }],
    } as unknown as Entity;
    entities.set(phoneId, phone);
    out.phones.push(phone);
    out.ownerOf.set(phoneId, id);
  }
  return out;
}
