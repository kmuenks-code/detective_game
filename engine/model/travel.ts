import { z } from "zod";
import { LocId } from "./ids";
import { Duration } from "./time";

/**
 * One entry in a case's travel table (`world/` files, key `travel`): an edge of the road graph.
 * Symmetric: A→B = B→A.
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

/**
 * Builds a lookup over the travel table read as a road graph: each entry is an edge, and the time
 * between two places is the shortest path through listed places (Floyd–Warshall, integers only,
 * so it is deterministic). Places with no path between them take `defaultMinutes`; a place to
 * itself is 0. Authors list neighbouring places, not every pair.
 */
export function makeTravelTime(entries: readonly TravelEntry[], defaultMinutes: number): TravelTime {
  const dist = shortestPaths(entries);
  return (from, to) => (from === to ? 0 : (dist.get(pairKey(from, to)) ?? defaultMinutes));
}

/** Shortest-path minutes for every connected pair, keyed by `travelPairKey`. */
export function shortestPaths(entries: readonly TravelEntry[]): Map<string, number> {
  const nodes = [...new Set(entries.flatMap((e) => e.between))].sort();
  const index = new Map(nodes.map((n, i) => [n, i]));
  const n = nodes.length;
  const INF = Number.MAX_SAFE_INTEGER;
  const d: number[][] = nodes.map((_, i) => nodes.map((__, j) => (i === j ? 0 : INF)));
  for (const e of entries) {
    const a = index.get(e.between[0])!;
    const b = index.get(e.between[1])!;
    if (e.minutes < d[a]![b]!) d[a]![b] = d[b]![a] = e.minutes;
  }
  for (let k = 0; k < n; k++) {
    const dk = d[k]!;
    for (let i = 0; i < n; i++) {
      const di = d[i]!;
      const dik = di[k]!;
      if (dik === INF) continue;
      for (let j = 0; j < n; j++) {
        const via = dk[j]!;
        if (via !== INF && dik + via < di[j]!) di[j] = dik + via;
      }
    }
  }
  const out = new Map<string, number>();
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (d[i]![j]! !== INF) out.set(pairKey(nodes[i]!, nodes[j]!), d[i]![j]!);
  return out;
}

/** Entries that are longer than a path through other places: the listed time can never be the fastest. */
export function longEdges(entries: readonly TravelEntry[]): { index: number; minutes: number; shortest: number }[] {
  const dist = shortestPaths(entries);
  const out: { index: number; minutes: number; shortest: number }[] = [];
  entries.forEach((e, index) => {
    const shortest = dist.get(pairKey(e.between[0], e.between[1]))!;
    if (shortest < e.minutes) out.push({ index, minutes: e.minutes, shortest });
  });
  return out;
}

export function travelPairKey(a: string, b: string): string {
  return pairKey(a, b);
}
