import { z } from "zod";
import { LocId } from "./ids";
import { Duration } from "./time";

/**
 * One entry in a case's travel table (`world/` files, key `travel`). Symmetric: A→B = B→A.
 * `minutes` is the fastest way between the two places (usually driving). It's a lower bound:
 * slower trips (walking) are fine, faster ones are physically impossible.
 */
export const TravelEntry = z
  .strictObject({
    between: z.tuple([LocId, LocId]),
    minutes: Duration,
  })
  .refine((e) => e.between[0] !== e.between[1], { message: "A travel entry needs two different locations", path: ["between"] });
export type TravelEntry = z.infer<typeof TravelEntry>;

/** Minimum travel minutes between two locations. */
export type TravelTime = (from: string, to: string) => number;

const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/** Builds a lookup. Pairs not in the table take `defaultMinutes`; a place to itself is 0. */
export function makeTravelTime(entries: readonly TravelEntry[], defaultMinutes: number): TravelTime {
  const table = new Map<string, number>();
  for (const e of entries) table.set(pairKey(e.between[0], e.between[1]), e.minutes);
  return (from, to) => (from === to ? 0 : (table.get(pairKey(from, to)) ?? defaultMinutes));
}

export function travelPairKey(a: string, b: string): string {
  return pairKey(a, b);
}
