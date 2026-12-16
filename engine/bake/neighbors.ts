import type { Character } from "../model/character";
import type { Entity } from "../model/entity";
import { parseId } from "../model/ids";
import type { BackgroundNames } from "../model/world-rules";
import { DOORS, LIVES_NEAR } from "../subsystems/canvass.vocab";
import { LIVES_AT, PART_OF, PERSON_ATTR, PRIVATE } from "../subsystems/core.vocab";
import { partsOf } from "../subsystems/places";
import { SERVED_BY } from "../subsystems/location-data.vocab";
import { HOUSING } from "../subsystems/public-records.vocab";
import { backgroundPerson, drawName, type Town } from "./town";

/**
 * Fills a place's households (`doors`) with ordinary people, so that whoever the case has there
 * isn't the only one who opens the door. They live there like anyone: their license gives the
 * address, and their phone spends the night there.
 *
 * At an area they are its residents. At a private home they are the neighbors: the ones next door,
 * with the numbers on either side of it.
 *
 * A setting's neighbors are the same people in every case set there.
 */

const AGES = [21, 84] as const;

type Thing = Entity | Character;

/** The address someone who lives at a place puts on a form: the place's, or that of what it is part of. */
export function addressAt(entities: ReadonlyMap<string, Thing>, place: string | undefined): string | undefined {
  const seen = new Set<string>();
  for (let at = place; at !== undefined && !seen.has(at); ) {
    seen.add(at);
    const e = entities.get(at);
    if (e?.kind !== "location") return undefined;
    if (typeof e.attrs["address"] === "string") return e.attrs["address"];
    // What a private home is called isn't an address.
    if (e.attrs[PRIVATE] !== true && typeof e.attrs["name"] === "string") return e.attrs["name"];
    at = e.links.find((l) => l.rel === PART_OF)?.to;
  }
  return undefined;
}

/** "214 Orchard Rd" → the house `i` doors away: 216, 212, 218... */
function nextDoor(address: string, i: number): string | undefined {
  const m = /^(\d+)(\s.+)$/.exec(address);
  if (!m) return undefined;
  const n = Number(m[1]);
  const step = 2 * (Math.floor(i / 2) + 1) * (i % 2 === 0 ? 1 : -1);
  return `${n + step > 0 ? n + step : n + 2 * (i + 1)}${m[2]}`;
}

export interface NeighborsOut {
  neighbors: Character[];
  /** New person → the place they were made for. */
  placeOf: Map<string, string>;
}

/** Adds the missing neighbors to `entities`, in place. */
export function assignNeighbors(town: Town, entities: Map<string, Thing>, names: BackgroundNames | undefined): NeighborsOut {
  const out: NeighborsOut = { neighbors: [], placeOf: new Map() };
  if (!names) return out;
  const places = [...entities.values()].filter((e) => e.kind === "location" && typeof e.attrs[DOORS] === "number").sort((a, b) => (a.id < b.id ? -1 : 1));
  for (const place of places) {
    const home = place.attrs[PRIVATE] === true;
    const parts = partsOf(entities.values(), place.id);
    const there = [...entities.values()].filter((e) => e.kind === "character" && e.links.some((l) => (home ? l.rel === LIVES_NEAR && l.to === place.id : l.rel === LIVES_AT && parts.has(l.to)))).length;
    const tower = place.links.find((l) => l.rel === SERVED_BY)?.to;
    const address = addressAt(entities, place.id);
    const p = parseId(place.id)!;
    for (let i = 0; i < (place.attrs[DOORS] as number) - there; i++) {
      const id = `${p.namespace}:char.gen.neighbor.${p.slug}.${i + 1}`;
      const rng = town.rngFor(id).fork(`neighbor:${id}`);
      const person = backgroundPerson(id, drawName(names, rng), rng.int(...AGES) + town.birthdays(id));
      const at = home && address !== undefined ? nextDoor(address, i) : address;
      const neighbor = {
        ...person,
        attrs: { ...(at === undefined ? {} : { [PERSON_ATTR.address]: at }), ...(home ? {} : { [HOUSING]: "rents" }) },
        links: home ? [{ rel: LIVES_NEAR, to: place.id }, ...(tower ? [{ rel: LIVES_AT, to: tower }] : [])] : [{ rel: LIVES_AT, to: place.id }],
      } as unknown as Character;
      entities.set(id, neighbor);
      out.neighbors.push(neighbor);
      out.placeOf.set(id, place.id);
    }
  }
  return out;
}
