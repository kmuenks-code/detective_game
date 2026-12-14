import { clockAt, type CalendarAnchor } from "../model/calendar";
import type { WorldEvent } from "../model/event";
import { seriesInstanceId, substituteSlots, type SeriesDef, type SlotValues } from "../model/series";
import { DAY } from "../model/time";
import type { Rng } from "../rng/rng";

/**
 * Expands event series into world events (see model/series.ts). Deterministic: occurrence times
 * come from the recurrence; jitter and random slot picks use their own RNG forks per series, so
 * adding a series or a slot never changes another's output. Integer arithmetic only.
 */

export interface SeriesOutput {
  events: WorldEvent[];
  /** Instance id → the template id it was made from. */
  templateOf: Map<string, string>;
}

/** Nominal occurrence times in [from, to), minus exceptions, in time order. */
export function occurrences(s: SeriesDef, anchor: CalendarAnchor): number[] {
  const r = s.recurrence;
  const out: number[] = [];
  if (r.every !== undefined) {
    for (let t = r.from; t < r.to; t += r.every) out.push(t);
  } else if (r.weekly) {
    const first = clockAt(r.from, anchor).day;
    const last = clockAt(r.to, anchor).day;
    const times = r.weekly
      .map((w) => ({ weekday: w.weekday, minute: Number(w.time.slice(0, 2)) * 60 + Number(w.time.slice(3, 5)) }))
      .sort((a, b) => a.minute - b.minute);
    for (let day = first; day <= last; day++) {
      const midnight = day * DAY - anchor.t0MinuteOfDay;
      const weekday = clockAt(midnight, anchor).weekday;
      for (const w of times) {
        if (w.weekday !== weekday) continue;
        const t = midnight + w.minute;
        if (t >= r.from && t < r.to) out.push(t);
      }
    }
  }
  return out.filter((t) => !r.except.some((x) => t >= x.from && t < x.to));
}

export function expandSeries(list: readonly SeriesDef[], anchor: CalendarAnchor, rng: Rng): SeriesOutput {
  const events: WorldEvent[] = [];
  const templateOf = new Map<string, string>();
  for (const s of list) {
    const jitterRng = rng.fork(`series:${s.id}:jitter`);
    const slotRngs = new Map(Object.keys(s.slots).map((name) => [name, rng.fork(`series:${s.id}:slot:${name}`)]));
    occurrences(s, anchor).forEach((nominal, i) => {
      const k = i + 1;
      const at = s.recurrence.jitter > 0 ? nominal + jitterRng.int(-s.recurrence.jitter, s.recurrence.jitter) : nominal;
      const values: Record<string, Readonly<Record<string, string>>> = {};
      for (const [name, slot] of Object.entries(s.slots)) {
        values[name] = slot.order === "cycle" ? slot.values[i % slot.values.length]! : slotRngs.get(name)!.pick(slot.values);
      }
      for (const tpl of s.events) {
        const body = substituteSlots({ actors: tpl.actors, location: tpl.location, payload: tpl.payload }, values as SlotValues);
        const t = at + tpl.offset;
        const id = seriesInstanceId(tpl.id, k);
        const e: WorldEvent = {
          id: id as WorldEvent["id"],
          t,
          type: tpl.type,
          actors: body.actors as WorldEvent["actors"],
          payload: body.payload,
          tags: tpl.tags,
          facts: tpl.facts,
          conveys: tpl.conveys,
        };
        if (tpl.duration !== undefined) e.tEnd = t + tpl.duration;
        if (body.location !== undefined) e.location = body.location as WorldEvent["location"];
        if (tpl.unseen !== undefined) e.unseen = [...tpl.unseen];
        events.push(e);
        templateOf.set(id, tpl.id);
      }
    });
  }
  return { events, templateOf };
}
