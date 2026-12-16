import type { Character } from "../model/character";
import type { Entity } from "../model/entity";
import { BUILDS, BUILD_LIMITS, buildFor, type Build } from "../model/person";
import type { BackgroundPeople } from "../model/world-rules";
import { LIVES_AT, PERSON_ATTR } from "../subsystems/core.vocab";
import { addressAt } from "./neighbors";
import type { Town } from "./town";

/**
 * Fills in what a character's description leaves out (height, weight, build, home address) from
 * the world-rules catalog `background.people`. It covers every character, authored or generated:
 * if only the people a case cares about had a description, a blank on a record would say who they
 * are. Authored values are kept, and the rest is drawn to fit them.
 *
 * Each character has their own RNG fork (`person:<id>`; the town's for the town's people), and every draw is always made, so adding
 * a character or authoring one value changes nobody else.
 */

/** Body mass index ranges to draw from, well inside each build's limits so rounding can't cross them. */
const BMI_RANGE: Readonly<Record<Build, readonly [number, number]>> = {
  slight: [18.5, BUILD_LIMITS.slightBelow - 0.5],
  medium: [BUILD_LIMITS.slightBelow + 0.5, BUILD_LIMITS.heavyFrom - 0.5],
  heavy: [BUILD_LIMITS.heavyFrom + 0.5, 36],
};

const num = (v: unknown): number | undefined => (typeof v === "number" ? v : undefined);

function described(ch: Character, people: BackgroundPeople, town: Town, entities: ReadonlyMap<string, Entity | Character>): Character {
  const rng = town.rngFor(ch.id).fork(`person:${ch.id}`);
  const band = rng.weighted(people.heightCm.map((b) => [b, b.weight] as const));
  const drawnHeight = rng.int(band.from, band.to);
  const drawnBuild = rng.weighted(BUILDS.map((b) => [b, people.builds[b]] as const));
  const share = rng.int(0, 100) / 100;
  const drawnAddress = `${rng.int(1, 999)} ${rng.pick(people.streets)}`;
  // Someone who lives at a place of the case or setting gives that as their address.
  const address = addressAt(entities, ch.links.find((l) => l.rel === LIVES_AT)?.to) ?? drawnAddress;

  const height = num(ch.attrs[PERSON_ATTR.height]) ?? drawnHeight;
  const authoredWeight = num(ch.attrs[PERSON_ATTR.weight]);
  const build = (ch.attrs[PERSON_ATTR.build] as Build | undefined) ?? (authoredWeight === undefined ? drawnBuild : buildFor(height, authoredWeight));
  const [lo, hi] = BMI_RANGE[build];
  const weight = authoredWeight ?? Math.round(((lo + (hi - lo) * share) * height * height) / 10000);
  return {
    ...ch,
    attrs: {
      ...ch.attrs,
      [PERSON_ATTR.height]: height,
      [PERSON_ATTR.weight]: weight,
      [PERSON_ATTR.build]: build,
      [PERSON_ATTR.address]: ch.attrs[PERSON_ATTR.address] ?? address,
    },
  };
}

/** Describes every character in `entities`, in place. Returns the new version of each, by id. */
export function describePeople(entities: Map<string, Entity | Character>, people: BackgroundPeople | undefined, town: Town): Map<string, Character> {
  const out = new Map<string, Character>();
  if (!people) return out;
  for (const [id, e] of entities) {
    if (e.kind !== "character") continue;
    const d = described(e as Character, people, town, entities);
    entities.set(id, d);
    out.set(id, d);
  }
  return out;
}
