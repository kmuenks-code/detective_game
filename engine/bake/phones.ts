import type { Character } from "../model/character";
import type { Entity } from "../model/entity";
import type { BackgroundPhones } from "../model/world-rules";
import { LINE, OWNED_BY, PHONE_NUMBER, USED_BY } from "../subsystems/phone.vocab";
import { phoneIdOf, type Town } from "./town";

/**
 * Gives a phone to every adult and organization without one, and a number to every phone without
 * one, from the world rules `background.phones`. Like descriptions (people.ts), this covers
 * everyone alike: if only the people a case cares about had a phone on file, a blank would say who
 * doesn't matter.
 *
 * Each phone has its own RNG fork. Residents' numbers are the town's (town.ts). The rest are handed
 * out to authored phones first, so adding background people changes no number the case already has.
 * A phone the case writes for someone of the town's (to say who answers it, say) has the number they
 * have in every other case.
 */

export interface PhonesOut {
  phones: (Entity | Character)[];
  /** New phone id → whose it is. */
  ownerOf: Map<string, string>;
}

/** Fills in phones and numbers in `entities`, in place. `background` tells who earlier generators made. */
export function assignPhones(town: Town, entities: Map<string, Entity | Character>, background: ReadonlySet<string>, rules: BackgroundPhones | undefined): PhonesOut {
  const out: PhonesOut = { phones: [], ownerOf: new Map() };
  if (!rules) return out;
  const residents = town.phoneNumbers();
  // Everyone in town has their number whether the case meets them or not: nobody else gets it.
  const taken = new Set<string>(residents.values());
  const haveOne = new Set<string>();
  // The case's phones that are the phone of someone of the town's, and whose. Only the first is.
  const townPhone = new Map<string, string>();
  for (const e of entities.values()) {
    if (e.kind !== "phone") continue;
    const number = e.attrs[PHONE_NUMBER];
    if (typeof number === "string") taken.add(number);
    for (const l of e.links) if (l.rel === OWNED_BY || l.rel === USED_BY) haveOne.add(l.to);
  }
  const named = new Set<string>();
  for (const id of [...entities.keys()].sort()) {
    const e = entities.get(id)!;
    const owner = e.kind === "phone" ? e.links.find((l) => l.rel === OWNED_BY)?.to : undefined;
    if (owner === undefined || !town.has(owner) || named.has(owner)) continue;
    named.add(owner);
    if (!town.has(id) && typeof e.attrs[PHONE_NUMBER] !== "string") townPhone.set(id, owner);
  }
  const numberFor = (id: string): string => {
    const n = town.drawNumber(id, taken, rules);
    taken.add(n);
    return n;
  };

  // The town's first, then the case's; in each, authored people and places before background ones.
  const rank = (id: string) => (town.has(id) ? 0 : 2) + (background.has(id) ? 1 : 0);
  const keys = new Map([...entities.keys()].map((id) => [id, townPhone.get(id) ?? id]));
  const ids = [...entities.keys()].sort((x, y) => {
    const [a, b] = [keys.get(x)!, keys.get(y)!];
    return rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : x < y ? -1 : 1);
  });
  for (const id of ids) {
    const e = entities.get(id)!;
    if (e.kind === "phone" && typeof e.attrs[PHONE_NUMBER] !== "string") {
      entities.set(id, { ...e, attrs: { ...e.attrs, [PHONE_NUMBER]: numberFor(townPhone.has(id) ? phoneIdOf(townPhone.get(id)!) : id) } } as Entity);
      continue;
    }
    const org = e.kind === "organization";
    if (!org && !(e.kind === "character" && (e as Character).profile.age >= rules.minAge)) continue;
    if (haveOne.has(id)) continue;
    const phoneId = phoneIdOf(id);
    const phone = {
      id: phoneId,
      kind: "phone",
      attrs: { [PHONE_NUMBER]: residents.get(id) ?? numberFor(phoneId), [LINE]: org ? "business" : "personal" },
      links: [{ rel: OWNED_BY, to: id }],
    } as unknown as Entity;
    entities.set(phoneId, phone);
    out.phones.push(phone);
    out.ownerOf.set(phoneId, id);
  }
  return out;
}
