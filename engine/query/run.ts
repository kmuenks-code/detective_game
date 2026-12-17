import type { EvidenceView } from "../model/evidence";
import type { EvidenceQuery, FieldFilter } from "../model/query";
import type { ColumnSpec } from "../subsystems/types";
import type { QueryContext, Records } from "./context";
import { identifierMatch, isIdentifierFormat } from "./identifiers";
import { cellText, cellValues, columnsOf, sortValue } from "./render";

/**
 * Runs an evidence query over the player's records (DESIGN §6.5). Pure: the same records, query and
 * context always give the same rows in the same order.
 *
 * The pivot (`involving`) finds a record when the entity is, as shown on the record:
 *   source  the record's source
 *   person  one of the people it identifies
 *   place   one of its places, or a place inside it the player knows of
 *   named   named in one of its `entity` columns (a registration's owner)
 *   name    the record has their name in a name column: the same name, which needn't be the same person
 *   <format> its identifier fits one of the record's columns of that format (a known vehicle's
 *           plate against a plate read; `partial` when the record's plate is only partly read)
 * Matches say *how* a record involves the entity. They never say whether it matters.
 */

export type MatchVia = "source" | "person" | "place" | "named" | "plate" | "name" | "phone" | "account";

export interface Match {
  entity: string;
  via: MatchVia;
  /** The column the match is in, for `named` and identifier matches. */
  column?: string;
  /** Only for identifier matches: the record's value is partly unread, so it fits but doesn't establish identity. */
  partial?: true;
}

export interface QueryRow {
  id: string;
  matches: Match[];
}

export interface QueryResult {
  rows: QueryRow[];
  /** How many records the player holds in all. */
  total: number;
  /** Ids in the query the player doesn't know. Nothing matches them. */
  unknown: string[];
}

/** How a record involves an entity, or an empty list. */
export function involvement(v: EvidenceView, entityId: string, ctx: QueryContext): Match[] {
  const out: Match[] = [];
  if (v.source === entityId) out.push({ entity: entityId, via: "source" });
  if (v.characters.includes(entityId as never)) out.push({ entity: entityId, via: "person" });
  const ent = ctx.entity(entityId);
  if (ent?.kind === "location") {
    const near = ctx.placeWithParts(entityId);
    if (v.locations.some((l) => near.has(l))) out.push({ entity: entityId, via: "place" });
  }
  const cols = ctx.spec(v.category, v.subtype)?.columns ?? [];
  for (const c of cols) {
    if (c.format === "entity") {
      const x = v.data[c.key];
      const ids = Array.isArray(x) ? x : [x];
      if (ids.includes(entityId)) out.push({ entity: entityId, via: "named", column: c.key });
    } else if (isIdentifierFormat(c.format) && ent) {
      const x = v.data[c.key];
      const values = (Array.isArray(x) ? x : [x]).filter((y): y is string => typeof y === "string");
      const q = c.qualifier === undefined ? undefined : v.data[c.qualifier];
      for (const idf of ent.identifiers) {
        if (idf.format !== c.format) continue;
        if (typeof q === "string" && idf.qualifier !== undefined && q !== idf.qualifier) continue;
        const m = values.map((y) => identifierMatch(idf.format, y, idf.value)).find((y) => y !== undefined);
        if (m) out.push({ entity: entityId, via: c.format, column: c.key, ...(m.partial ? { partial: true as const } : {}) });
      }
    }
  }
  return out;
}

function fieldMatches(v: EvidenceView, f: FieldFilter, ctx: QueryContext): boolean {
  const col = columnsOf(v, ctx).find((c) => c.key === f.key);
  if (!col) return false;
  const want = f.value.toLowerCase().replace(/\s+/g, " ").trim();
  if (f.op === "plate") {
    if (!isIdentifierFormat(col.format)) return false;
    const x = v.data[col.key];
    return typeof x === "string" && identifierMatch(col.format, x, f.value) !== undefined;
  }
  // A phone number is shown with its owner once known, an account with dots; the bare number still counts.
  const bare = (col.format === "phone" || col.format === "account") && typeof v.data[col.key] === "string" ? [v.data[col.key] as string] : [];
  const vals = [...cellValues(v, col, ctx), ...bare].map((s) => s.toLowerCase());
  return f.op === "eq" ? vals.some((s) => s === want) : vals.some((s) => s.includes(want));
}

/** Every word of `text` appears somewhere in the record as shown. */
function textMatches(v: EvidenceView, words: readonly string[], ctx: QueryContext): boolean {
  if (!words.length) return true;
  const hay = columnsOf(v, ctx)
    .map((c) => `${c.label}: ${cellText(v, c, ctx)}`)
    .join("\n")
    .toLowerCase();
  return words.every((w) => hay.includes(w));
}

/** The column a sort key names, for this record. */
function sortColumn(key: string, v: EvidenceView, ctx: QueryContext): ColumnSpec | undefined {
  return columnsOf(v, ctx).find((c) => c.key === key);
}

/** Compares two records by a sort key; records without a value go last whichever the direction. */
export function compareBy(key: string, dir: 1 | -1, ctx: QueryContext): (a: EvidenceView, b: EvidenceView) => number {
  return (a, b) => {
    const ca = sortColumn(key, a, ctx);
    const cb = sortColumn(key, b, ctx);
    const x = ca ? sortValue(a, ca, ctx) : undefined;
    const y = cb ? sortValue(b, cb, ctx) : undefined;
    if (x === undefined || y === undefined) {
      if (x !== y) return x === undefined ? 1 : -1;
    } else if (x !== y) {
      if (typeof x === "number" && typeof y === "number") return (x - y) * dir;
      return (String(x) < String(y) ? -1 : 1) * dir;
    }
    // Ties: event time, then id, always ascending, so the order is stable.
    const ta = a.eventTime ?? Infinity;
    const tb = b.eventTime ?? Infinity;
    if (ta !== tb) return ta - tb;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  };
}

/** Ids a query names that the player doesn't know. */
export function unknownIds(q: EvidenceQuery, ctx: QueryContext): string[] {
  const ids = [...(q.sources ?? []), ...(q.places ?? []), ...(q.involving ?? [])];
  return [...new Set(ids.filter((id) => !ctx.entity(id)))].sort();
}

export function runQuery(items: Records, q: EvidenceQuery, ctx: QueryContext): QueryResult {
  const unknown = unknownIds(q, ctx);
  // An empty list filters nothing; a list of only unknown ids matches nothing.
  const known = (ids: readonly string[] | undefined) => (ids?.length ? ids.filter((id) => !unknown.includes(id)) : undefined);
  const sources = known(q.sources);
  const involving = known(q.involving);
  const places = known(q.places);
  const placeSet = places && new Set(places.flatMap((p) => [...ctx.placeWithParts(p)]));
  const kinds = q.kinds?.length ? new Set(q.kinds.map((k) => `${k.category}/${k.subtype}`)) : undefined;
  const only = q.ids && new Set<string>(q.ids);
  const tags = q.tags?.length ? new Set(q.tags.map((t) => t.toLowerCase())) : undefined;
  const words = (q.text ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  const from = q.window?.from;
  const to = q.window?.to;

  const rows: { v: EvidenceView; matches: Match[] }[] = [];
  for (const v of items) {
    if (only && !only.has(v.id)) continue;
    if (q.flagged && !ctx.marks?.(v.id)?.flagged) continue;
    if (tags && !ctx.marks?.(v.id)?.tags.some((t) => tags.has(t.toLowerCase()))) continue;
    if (kinds && !kinds.has(`${v.category}/${v.subtype}`)) continue;
    if (sources && !sources.includes(v.source)) continue;
    if (placeSet && !v.locations.some((l) => placeSet.has(l))) continue;
    if (from !== undefined && (v.eventTime === undefined || v.eventTime < from)) continue;
    if (to !== undefined && (v.eventTime === undefined || v.eventTime > to)) continue;
    if (q.fields && !q.fields.every((f) => fieldMatches(v, f, ctx))) continue;
    let matches: Match[] = [];
    if (involving) {
      matches = involving.flatMap((id) => involvement(v, id, ctx));
      if (!matches.length) continue;
    }
    if (!textMatches(v, words, ctx)) continue;
    rows.push({ v, matches });
  }
  const sort = q.sort ?? { key: "@time", dir: 1 as const };
  rows.sort((a, b) => compareBy(sort.key, sort.dir, ctx)(a.v, b.v));
  return { rows: rows.map((r) => ({ id: r.v.id, matches: r.matches })), total: items.length, unknown };
}
