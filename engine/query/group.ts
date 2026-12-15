import type { EvidenceView } from "../model/evidence";
import type { QueryContext, Records } from "./context";
import { cellValues, columnsOf, EMPTY, FIXED_COLUMNS } from "./render";

/**
 * Group-by (DESIGN §6.5 cross-reference): counts records per shown value of one column, with
 * the sources each value came from and its first and last times. A plate seen by two readers shows
 * two sources. Groups come sorted by value (times and days in time order); the UI may sort them by
 * count, but nothing here ranks a value as more meaningful than another.
 *
 * Keys: any column key, or `@source`, `@place`, `@person`, `@kind`, `@day`. A record with several
 * values (two places, two listed drivers) counts in each; one with none counts under `—`.
 */

export interface Group {
  /** The value as shown. */
  value: string;
  count: number;
  /** Distinct sources, as shown, sorted. */
  sources: string[];
  first?: number;
  last?: number;
  ids: string[];
}

function valuesOf(v: EvidenceView, key: string, ctx: QueryContext): string[] {
  if (key === "@day") return v.eventTime === undefined ? [] : [ctx.dayOf(v.eventTime)];
  const col = columnsOf(v, ctx).find((c) => c.key === key);
  return col ? cellValues(v, col, ctx) : [];
}

export function groupBy(items: Records, key: string, ctx: QueryContext): Group[] {
  const groups = new Map<string, { ids: string[]; sources: Set<string>; first?: number; last?: number }>();
  const sourceCol = FIXED_COLUMNS.find((c) => c.key === "@source")!;
  for (const v of items) {
    const vals = [...new Set(valuesOf(v, key, ctx))];
    for (const value of vals.length ? vals : [EMPTY]) {
      const g = groups.get(value) ?? { ids: [], sources: new Set<string>() };
      g.ids.push(v.id);
      for (const s of cellValues(v, sourceCol, ctx)) g.sources.add(s);
      if (v.eventTime !== undefined) {
        g.first = g.first === undefined ? v.eventTime : Math.min(g.first, v.eventTime);
        g.last = g.last === undefined ? v.eventTime : Math.max(g.last, v.eventTime);
      }
      groups.set(value, g);
    }
  }
  // Times and days group in time order; everything else by value as shown.
  const col = items.length ? columnsOf(items[0]!, ctx).find((c) => c.key === key) : undefined;
  const chronological = key === "@day" || col?.format === "time";
  return [...groups.entries()]
    .map(([value, g]) => ({
      value,
      count: g.ids.length,
      sources: [...g.sources].sort(),
      ...(g.first !== undefined ? { first: g.first } : {}),
      ...(g.last !== undefined ? { last: g.last } : {}),
      ids: [...g.ids].sort(),
    }))
    .sort((a, b) => {
      if (a.value === EMPTY || b.value === EMPTY) return a.value === b.value ? 0 : a.value === EMPTY ? 1 : -1;
      if (chronological && a.first !== b.first) return (a.first ?? Infinity) - (b.first ?? Infinity);
      return byText(a.value, b.value);
    });
}

/** Case-insensitive, then exact: the same order on every platform (no locale rules). */
function byText(a: string, b: string): number {
  const x = a.toLowerCase();
  const y = b.toLowerCase();
  if (x !== y) return x < y ? -1 : 1;
  return a < b ? -1 : a > b ? 1 : 0;
}
