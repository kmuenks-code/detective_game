import type { BakedCase } from "../bake/bake";
import type { BehaviorRule, ScheduledChange } from "../model/behavior";
import type { Condition } from "../model/condition";
import type { WorldEvent } from "../model/event";
import type { CounterDef } from "../model/manifest";

/**
 * What the runtime needs to know about a case that never changes during a game: sorted rules,
 * event lookups, and every place a condition's truth can flip with the clock (for breakpoints).
 * Computed once per baked case.
 */

export interface WithinLastRef {
  kind: "event" | "rule" | "action" | "found";
  id: string;
  target?: string | undefined;
  n: number;
}

export interface CaseAnalysis {
  /** Absolute times named by conditions (timeBefore, timeAfter, window before/after), sorted. */
  timeConstants: readonly number[];
  /** Event ids conditions mention (`eventOccurred`). */
  eventRefs: ReadonlySet<string>;
  /** Relative windows: a condition flips n + 1 minutes after each matching occurrence. */
  withinLast: readonly WithinLastRef[];
  /** Template ids appended by repeatable rules (their instances are `<id>.n<k>`). */
  repeatTemplates: ReadonlySet<string>;
  /** Series template id → the times of its baked occurrences, so `eventOccurred` on a template matches them. */
  seriesTimes: ReadonlyMap<string, readonly number[]>;
  bakedEvents: ReadonlyMap<string, WorldEvent>;
  rules: readonly BehaviorRule[];
  schedule: readonly ScheduledChange[];
  counters: ReadonlyMap<string, CounterDef>;
}

const byId = <T extends { id: string }>(a: T, b: T) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

const cache = new WeakMap<BakedCase, CaseAnalysis>();

export function analyze(b: BakedCase): CaseAnalysis {
  const hit = cache.get(b);
  if (hit) return hit;

  const times = new Set<number>();
  const eventRefs = new Set<string>();
  const withinLast: WithinLastRef[] = [];
  const seenWithin = new Set<string>();
  const addWithin = (r: WithinLastRef) => {
    const k = `${r.kind}|${r.id}|${r.target ?? ""}|${r.n}`;
    if (!seenWithin.has(k)) {
      seenWithin.add(k);
      withinLast.push(r);
    }
  };
  const win = (w: { before?: number | undefined; after?: number | undefined }) => {
    if (w.before !== undefined) times.add(w.before);
    if (w.after !== undefined) times.add(w.after);
  };

  const walk = (c: Condition): void => {
    if ("all" in c) return c.all.forEach(walk);
    if ("any" in c) return c.any.forEach(walk);
    if ("not" in c) return walk(c.not);
    if ("timeBefore" in c) times.add(c.timeBefore);
    else if ("timeAfter" in c) times.add(c.timeAfter);
    else if ("eventOccurred" in c) {
      const v = c.eventOccurred;
      if (typeof v === "string") eventRefs.add(v);
      else {
        eventRefs.add(v.id);
        win(v);
        if (v.withinLast !== undefined) addWithin({ kind: "event", id: v.id, n: v.withinLast });
      }
    } else if ("ruleFired" in c) {
      const v = c.ruleFired;
      if (typeof v !== "string") {
        win(v);
        if (v.withinLast !== undefined) addWithin({ kind: "rule", id: v.id, n: v.withinLast });
      }
    } else if ("actionTaken" in c) {
      const v = c.actionTaken;
      if (typeof v !== "string") {
        win(v);
        if (v.withinLast !== undefined) addWithin({ kind: "action", id: v.id, target: v.target, n: v.withinLast });
      }
    } else if ("personFound" in c) {
      const v = c.personFound;
      if (typeof v !== "string") {
        win(v);
        if (v.withinLast !== undefined) addWithin({ kind: "found", id: v.id, n: v.withinLast });
      }
    }
  };

  for (const r of b.behaviorRules) {
    walk(r.trigger);
    if (r.unless) walk(r.unless);
  }
  for (const s of b.schedule) if (s.when) walk(s.when);
  for (const o of b.outcomes) walk(o.trigger);
  for (const a of b.actions.values()) [...a.prerequisites, ...a.availability].forEach(walk);

  const repeatTemplates = new Set<string>();
  for (const r of b.behaviorRules) {
    if (r.once) continue;
    for (const e of r.effects) if (e.type === "appendEvents") e.events.forEach((t) => repeatTemplates.add(t.id));
  }

  const seriesTimes = new Map<string, number[]>();
  for (const e of b.events) {
    const tpl = b.seriesTemplateOf.get(e.id);
    if (tpl === undefined) continue;
    const list = seriesTimes.get(tpl);
    if (list) list.push(e.t);
    else seriesTimes.set(tpl, [e.t]);
  }

  const out: CaseAnalysis = {
    timeConstants: [...times].sort((x, y) => x - y),
    eventRefs,
    withinLast,
    repeatTemplates,
    seriesTimes,
    bakedEvents: new Map(b.events.map((e) => [e.id, e])),
    rules: [...b.behaviorRules].sort(byId),
    schedule: [...b.schedule].sort(byId),
    counters: new Map(b.manifest.counters.map((c) => [c.id, c])),
  };
  cache.set(b, out);
  return out;
}
