import { z } from "zod";
import { CharId, EntityId, EvtId, FactId, LocId, SeriesId, Slug } from "./ids";
import { EventTag } from "./event";
import { Duration, GameTime } from "./time";

/**
 * An event series (truth/ collection `series`): ground truth that repeats, written once. Each
 * occurrence fires a group of event templates together, so correlated events stay together (a
 * prescription filled, the pickup at the drive-thru, the truck passing a plate reader).
 *
 * Expanded when the case is baked (engine/bake/series.ts). Instance ids are
 * `<template id>.s<k>`, k = 1, 2, … in time order; `eventOccurred: "<template id>"` matches all.
 */

/** `"$slot.field"`: replaced by that field of the slot's value for each occurrence. */
export const SLOT_REF_RE = /^\$([a-z][a-z0-9_]*)\.([a-z][a-z0-9_]*)$/;
export const SlotRef = z.string().regex(SLOT_REF_RE, 'Expected a slot reference like "$pickup.driver"');

export const WeeklyTime = z.strictObject({
  /** 0 = Sunday … 6 = Saturday (needs the manifest's t0Calendar). */
  weekday: z.number().int().min(0).max(6),
  /** Clock time, `"HH:MM"`. */
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Expected a clock time like "15:10"'),
});
export type WeeklyTime = z.infer<typeof WeeklyTime>;

const TimeWindow = z
  .strictObject({ from: GameTime, to: GameTime })
  .refine((w) => w.to > w.from, { message: "to must be after from", path: ["to"] });

export const Recurrence = z
  .strictObject({
    /** Occurrences fall in [from, to). */
    from: GameTime,
    to: GameTime,
    /** On these weekdays at these times. */
    weekly: z.array(WeeklyTime).min(1).optional(),
    /** Or every this many minutes, starting at `from`. */
    every: Duration.refine((d) => d > 0, "every must be positive").optional(),
    /** Each occurrence moves by a whole number of minutes in [−jitter, +jitter] (seeded). */
    jitter: Duration.default(0),
    /** No occurrences in these windows (nominal time, before jitter). */
    except: z.array(TimeWindow).default([]),
  })
  .refine((r) => r.to > r.from, { message: "to must be after from", path: ["to"] })
  .refine((r) => (r.weekly === undefined) !== (r.every === undefined), { message: "Give exactly one of weekly or every" });
export type Recurrence = z.infer<typeof Recurrence>;

/** Values a slot takes, one per occurrence: in turn (`cycle`), or picked at random (seeded). Text and numbers are for payloads only. */
export const Slot = z.strictObject({
  order: z.enum(["cycle", "random"]).default("cycle"),
  values: z.array(z.record(Slug, z.union([EntityId, z.string().min(1), z.number()]))).min(1),
});
export type Slot = z.infer<typeof Slot>;

/** An event template with slot references allowed in `actors`, `location` and `payload`. */
export const SeriesEventTemplate = z.strictObject({
  id: EvtId,
  /** Minutes after the occurrence. */
  offset: Duration.default(0),
  duration: Duration.optional(),
  type: Slug,
  actors: z.array(z.union([EntityId, SlotRef])).default([]),
  location: z.union([LocId, SlotRef]).optional(),
  payload: z.record(z.string(), z.json()).default({}),
  tags: z.array(EventTag).min(1, "Tag every event (core, conspiracy, coincidental, background or red_herring)"),
  facts: z.array(FactId).default([]),
  conveys: z.array(FactId).default([]),
  unseen: z.array(CharId).optional(),
});
export type SeriesEventTemplate = z.infer<typeof SeriesEventTemplate>;

export const SeriesDef = z.strictObject({
  id: SeriesId,
  description: z.string().optional(),
  recurrence: Recurrence,
  slots: z.record(Slug, Slot).default({}),
  events: z.array(SeriesEventTemplate).min(1),
});
export type SeriesDef = z.infer<typeof SeriesDef>;

/** Instance id of the k-th occurrence (k ≥ 1). */
export function seriesInstanceId(templateId: string, k: number): string {
  return `${templateId}.s${k}`;
}

/** The value of each slot for one occurrence: slot → field → an entity id, text or a number. */
export type SlotValues = Readonly<Record<string, Readonly<Record<string, string | number>>>>;

/** Replaces every `"$slot.field"` string (deep) with its value; unknown references are left as they are. */
export function substituteSlots<T>(value: T, values: SlotValues): T {
  const walk = (v: unknown): unknown => {
    if (typeof v === "string") {
      const m = SLOT_REF_RE.exec(v);
      return m ? (values[m[1]!]?.[m[2]!] ?? v) : v;
    }
    if (Array.isArray(v)) return v.map(walk);
    if (typeof v === "object" && v !== null) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  return walk(value) as T;
}

/** Every `"$slot.field"` in a template's actors, location and payload, with its path. */
export function slotRefs(t: SeriesEventTemplate): { slot: string; field: string; path: (string | number)[] }[] {
  const out: { slot: string; field: string; path: (string | number)[] }[] = [];
  const walk = (v: unknown, path: (string | number)[]) => {
    if (typeof v === "string") {
      const m = SLOT_REF_RE.exec(v);
      if (m) out.push({ slot: m[1]!, field: m[2]!, path });
    } else if (Array.isArray(v)) v.forEach((x, i) => walk(x, [...path, i]));
    else if (typeof v === "object" && v !== null) for (const [k, x] of Object.entries(v)) walk(x, [...path, k]);
  };
  walk(t.actors, ["actors"]);
  walk(t.location, ["location"]);
  walk(t.payload, ["payload"]);
  return out;
}
