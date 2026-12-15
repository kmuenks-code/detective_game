import type { TimelineEntry, TimelineEntryData, TimelineLane } from "../model/timeline";
import type { QueryContext } from "../query/context";

/**
 * The player's timeline (DESIGN §6.6): checking entries the player writes, and laying them out.
 *
 * Reads only player data: the entries themselves, the entities the player knows (through the
 * QueryContext) and which records they hold. It never sees the event log, provenance or truth, and
 * ESLint keeps it that way. Conflicts and gaps describe what the player wrote, nothing more: two
 * entries that put the same person in two places at once are flagged because the player wrote
 * them, never because the world says one of them matters.
 */

export interface TimelineCheck {
  ctx: QueryContext;
  holds(evidenceId: string): boolean;
  entries: readonly TimelineEntry[];
}

/** Problems with an entry, in words for the player. `self` is the entry being edited, if any. */
export function checkEntry(e: TimelineEntryData, check: TimelineCheck, self?: string): string[] {
  const { ctx, holds, entries } = check;
  const errors: string[] = [];
  if (e.lane !== "hypothesis" && e.evidence.length === 0) {
    errors.push(`A ${e.lane} entry needs at least one record. Only a hypothesis can stand without one.`);
  }
  if (e.place !== undefined) {
    const p = ctx.entity(e.place);
    if (!p) errors.push(`You don't know a place "${e.place}"`);
    else if (p.kind !== "location") errors.push(`${p.label} is not a place`);
  }
  for (const id of e.entities) {
    const x = ctx.entity(id);
    if (!x) errors.push(`You don't know "${id}"`);
    else if (x.kind === "location") errors.push(`${x.label} is a place: set it as the entry's place`);
  }
  for (const id of e.evidence) if (!holds(id)) errors.push(`You don't hold record "${id}"`);
  if (e.sameAs !== undefined) {
    const byId = new Map(entries.map((x) => [x.id, x]));
    if (e.sameAs === self) errors.push("An entry can't be another account of itself");
    else if (!byId.has(e.sameAs)) errors.push(`No timeline entry "${e.sameAs}"`);
    else if (self !== undefined) {
      // Following the chain from the target must not come back to this entry.
      const seen = new Set<string>();
      for (let cur = byId.get(e.sameAs); cur; cur = cur.sameAs === undefined ? undefined : byId.get(cur.sameAs)) {
        if (cur.id === self) {
          errors.push("That would make the entries accounts of each other in a loop");
          break;
        }
        if (seen.has(cur.id)) break;
        seen.add(cur.id);
      }
    }
  }
  return errors;
}

/** The entry as stored: duplicates in its lists removed, order kept. */
export function normalizeEntry(id: string, e: TimelineEntryData): TimelineEntry {
  return {
    id,
    lane: e.lane,
    from: e.from,
    ...(e.to !== undefined && e.to !== e.from ? { to: e.to } : {}),
    text: e.text,
    ...(e.place !== undefined ? { place: e.place } : {}),
    entities: [...new Set(e.entities)],
    evidence: [...new Set(e.evidence)],
    ...(e.sameAs !== undefined ? { sameAs: e.sameAs } : {}),
  };
}

/** The next free entry id: t1, t2… (never reused within a list, like saved filters). */
export function nextEntryId(entries: readonly TimelineEntry[]): string {
  return `t${Math.max(0, ...entries.map((e) => Number(e.id.slice(1)))) + 1}`;
}

/** Removes an entry. Entries that were accounts of it now point where it pointed, so groups hold together. */
export function withoutEntry(entries: readonly TimelineEntry[], id: string): TimelineEntry[] {
  const gone = entries.find((e) => e.id === id);
  return entries
    .filter((e) => e.id !== id)
    .map((e) => {
      if (e.sameAs !== id) return e;
      const rest = { ...e };
      delete rest.sameAs;
      return gone?.sameAs !== undefined ? { ...rest, sameAs: gone.sameAs } : rest;
    });
}

// ---------- Layout ----------

export interface TimelineOptions {
  /** Show only entries involving this known entity (or, for a place, set at it or a place inside it). */
  focus?: string;
  /** Show only these lanes. */
  lanes?: readonly TimelineLane[];
  /** Stretches with no entries longer than this (minutes) become gap rows. Default 60. */
  gapMinutes?: number;
}

export interface TimelineCard {
  entry: TimelineEntry;
  /** Entries (shown or not) that put someone or something this entry names somewhere else at the same time. */
  conflicts: string[];
  /** For an account of the same event as other entries: the earliest entry of the group. */
  group?: string;
  /** Minutes after the group's earliest account (0 for the earliest). Only for grouped entries. */
  offset?: number;
}

export type TimelineRow =
  | {
      kind: "entries";
      /** The row's time: when its entries (or its group of accounts) start. */
      from: number;
      /** The latest end among its entries. */
      to: number;
      cards: TimelineCard[];
      /** Entries from earlier rows still going on at `from` (the overlap): shown alongside, not merged in. */
      ongoing: TimelineCard[];
    }
  | { kind: "gap"; from: number; to: number; minutes: number };

export interface TimelineView {
  rows: TimelineRow[];
  /** Entries shown, and in all. */
  shown: number;
  total: number;
  /** Every pair of conflicting entries, by id, each pair once. */
  conflicts: [string, string][];
}

export const DEFAULT_GAP_MINUTES = 60;

const endOf = (e: TimelineEntry) => e.to ?? e.from;

/**
 * Lays the timeline out in rows, one per start time: entries that start at the same minute share a
 * row, and accounts of the same event share the row of the earliest. An entry that is still going
 * on when a later row starts is listed in that row as `ongoing`, so overlaps (and any two
 * conflicting entries) show side by side without a long entry swallowing every row it spans.
 * Stretches longer than `gapMinutes` that no shown entry covers are gap rows.
 */
export function analyzeTimeline(entries: readonly TimelineEntry[], ctx: QueryContext, opts: TimelineOptions = {}): TimelineView {
  const gapMinutes = opts.gapMinutes ?? DEFAULT_GAP_MINUTES;
  const byId = new Map(entries.map((e) => [e.id, e]));

  // Accounts of the same event: each entry's group is the root of its sameAs chain.
  const rootOf = (e: TimelineEntry): string => {
    const seen = new Set<string>();
    let cur = e;
    while (cur.sameAs !== undefined && byId.has(cur.sameAs) && !seen.has(cur.id)) {
      seen.add(cur.id);
      cur = byId.get(cur.sameAs)!;
    }
    return cur.id;
  };
  const groups = new Map<string, TimelineEntry[]>();
  for (const e of entries) {
    const r = rootOf(e);
    groups.set(r, [...(groups.get(r) ?? []), e]);
  }
  const groupStart = new Map<string, number>();
  for (const [r, members] of groups) groupStart.set(r, Math.min(...members.map((m) => m.from)));

  // Conflicts: same entity named, overlapping times, places that are neither the same nor nested.
  const conflicts: [string, string][] = [];
  const partners = new Map<string, string[]>();
  const placed = entries.filter((e) => e.place !== undefined && e.entities.length > 0);
  for (let i = 0; i < placed.length; i++) {
    for (let j = i + 1; j < placed.length; j++) {
      const a = placed[i]!;
      const b = placed[j]!;
      if (a.from > endOf(b) || b.from > endOf(a)) continue;
      if (!a.entities.some((x) => b.entities.includes(x))) continue;
      if (ctx.placeWithParts(a.place!).has(b.place!) || ctx.placeWithParts(b.place!).has(a.place!)) continue;
      conflicts.push([a.id, b.id]);
      partners.set(a.id, [...(partners.get(a.id) ?? []), b.id]);
      partners.set(b.id, [...(partners.get(b.id) ?? []), a.id]);
    }
  }

  // What's shown.
  const lanes = opts.lanes ? new Set(opts.lanes) : undefined;
  const focusPlaces = opts.focus !== undefined && ctx.entity(opts.focus)?.kind === "location" ? ctx.placeWithParts(opts.focus) : undefined;
  const shown = entries.filter((e) => {
    if (lanes && !lanes.has(e.lane)) return false;
    if (opts.focus === undefined) return true;
    if (focusPlaces) return e.place !== undefined && focusPlaces.has(e.place);
    return e.entities.includes(opts.focus);
  });

  // Units: one per group of accounts (as far as shown), spanning all its shown members.
  const units = new Map<string, TimelineEntry[]>();
  for (const e of shown) {
    const r = rootOf(e);
    units.set(r, [...(units.get(r) ?? []), e]);
  }
  const ordered = [...units.entries()]
    .map(([root, members]) => ({ root, members, from: Math.min(...members.map((m) => m.from)), to: Math.max(...members.map(endOf)) }))
    .sort((x, y) => x.from - y.from || x.to - y.to || (x.root < y.root ? -1 : 1));

  const card = (e: TimelineEntry): TimelineCard => {
    const r = rootOf(e);
    const grouped = (groups.get(r)?.length ?? 0) > 1;
    return { entry: e, conflicts: partners.get(e.id) ?? [], ...(grouped ? { group: r, offset: e.from - groupStart.get(r)! } : {}) };
  };

  const byStart = (x: TimelineCard, y: TimelineCard) => x.entry.from - y.entry.from || Number(x.entry.id.slice(1)) - Number(y.entry.id.slice(1));
  const rows: TimelineRow[] = [];
  let last: Extract<TimelineRow, { kind: "entries" }> | undefined;
  let coveredTo = Number.NEGATIVE_INFINITY;
  for (const u of ordered) {
    if (last && u.from === last.from) {
      last.to = Math.max(last.to, u.to);
      last.cards.push(...u.members.map(card));
    } else {
      if (last && u.from - coveredTo > gapMinutes) rows.push({ kind: "gap", from: coveredTo, to: u.from, minutes: u.from - coveredTo });
      last = { kind: "entries", from: u.from, to: u.to, cards: u.members.map(card), ongoing: [] };
      rows.push(last);
    }
    coveredTo = Math.max(coveredTo, u.to);
  }
  for (const r of rows) {
    if (r.kind !== "entries") continue;
    r.cards.sort(byStart);
    const here = new Set(r.cards.map((c) => c.entry.id));
    r.ongoing = shown
      .filter((e) => !here.has(e.id) && e.from < r.from && endOf(e) >= r.from)
      .map(card)
      .sort(byStart);
  }

  return { rows, shown: shown.length, total: entries.length, conflicts };
}
