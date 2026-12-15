import type { EvidenceView } from "../model/evidence";
import type { QueryContext, Records } from "./context";

/**
 * "What else was there?" (DESIGN §6.5): the player's other records near one record in time, at the
 * same place or from the same source. Ordered by time, never by closeness: the list is a slice of
 * the player's records, not a ranking.
 *
 *   place   another record shares a place with it, counting places inside one another the player
 *           knows of (the pharmacy is inside the store)
 *   source  another record comes from the same source
 */

export type NearbyScope = "place" | "source";

export interface NearbyRow {
  id: string;
  /** Minutes from the record (negative: before it). */
  offset: number;
}

export function nearby(item: EvidenceView, items: Records, minutes: number, scope: NearbyScope, ctx: QueryContext): NearbyRow[] {
  const t0 = item.eventTime;
  if (t0 === undefined) return [];
  const span = Math.max(0, Math.floor(minutes));
  let same: (v: EvidenceView) => boolean;
  if (scope === "source") same = (v) => v.source === item.source;
  else {
    const here = new Set(item.locations.flatMap((l) => [...ctx.placeWithParts(l)]));
    same = (v) => v.locations.some((l) => here.has(l) || [...ctx.placeWithParts(l)].some((p) => item.locations.includes(p as never)));
  }
  return items
    .filter((v) => v.id !== item.id && v.eventTime !== undefined && Math.abs(v.eventTime - t0) <= span && same(v))
    .sort((a, b) => a.eventTime! - b.eventTime! || (a.id < b.id ? -1 : 1))
    .map((v) => ({ id: v.id, offset: v.eventTime! - t0 }));
}
