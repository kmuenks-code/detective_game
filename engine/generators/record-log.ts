import { z } from "zod";
import type { WorldEvent } from "../model/event";
import { GenId, LocId, Slug, parseId } from "../model/ids";
import { GameTime } from "../model/time";
import { FieldName } from "../model/vocabulary";
import { eventOfRecord, recordKindsIn } from "../subsystems/business-records";
import { BUSINESS_RECORDS } from "../subsystems/business-records.vocab";
import { suggest } from "../subsystems/vocabulary";
import type { Rng } from "../rng/rng";
import type { GeneratorContext, GeneratorDef, GeneratorOutput } from "./types";
import { Townspeople } from "./townspeople";
import { daysOf, endsAfterItStarts, hoursOn, hoursShape } from "./workplace";

/**
 * `record_log`: the ordinary entries of any kind of business record, the engine's or a declared one
 * (a hotel's guest register, a library's loans), so that the few entries that matter don't stand
 * out for being the only ones.
 *
 * Each entry is an event of the type the record is made from. It must be one that places nobody
 * (`presence: "remote"`): a page of writing, not a claim about where hundreds of people were. Its
 * people are from town (townspeople.ts) and come back.
 */

const Share = z.number().min(0).max(1).default(1);

/** How one payload field is filled in. `share`: how often it is there at all, for an optional field. */
const Fill = z.union([
  /** One of these, all equally likely: list one twice to make it twice as likely. */
  z.strictObject({ pick: z.array(z.union([z.string().min(1), z.number()])).min(1), share: Share }),
  /** A whole number from the first to the second. */
  z.strictObject({ range: z.tuple([z.number().int(), z.number().int()]).refine(([a, b]) => b >= a, { message: "The second number can't be below the first" }), share: Share }),
  /** One of this many townspeople, the same ones throughout. */
  z.strictObject({ people: z.number().int().min(1), share: Share }),
]);
type Fill = z.infer<typeof Fill>;

export const RecordLogConfig = z.strictObject({
  id: GenId,
  type: z.literal("record_log"),
  description: z.string().optional(),
  /** The kind of record, as a source's `keeps` names it. */
  kind: Slug,
  /** Where it is kept: a place covered by a source that keeps this kind. */
  location: LocId,
  window: z.strictObject({ from: GameTime, to: GameTime }).refine((w) => w.to > w.from, { message: "window.to must be after window.from", path: ["to"] }),
  /** When entries are made. */
  hours: z.array(z.strictObject(hoursShape).refine(endsAfterItStarts, { message: "to must be after from", path: ["to"] })).min(1),
  /** Entries on an average day it is open. */
  perDay: z.number().positive(),
  /** How long what it records lasts, in minutes, if it has an end. */
  lasts: z.tuple([z.number().int().min(1), z.number().int().min(1)]).refine(([a, b]) => b >= a, { message: "The second number can't be below the first" }).optional(),
  /** Who makes the entries (the record's `doer`): one of this many townspeople. */
  doers: z.number().int().min(1).optional(),
  fields: z.record(FieldName, Fill).default({}),
});
export type RecordLogConfig = z.infer<typeof RecordLogConfig>;

function generate(configs: readonly RecordLogConfig[], ctx: GeneratorContext): GeneratorOutput {
  const out: GeneratorOutput = { entities: [], events: [], producedBy: new Map(), stats: {} };
  const volume = ctx.noise.backgroundVolume?.[BUSINESS_RECORDS as never] ?? 1;

  for (const c of [...configs].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    const type = eventOfRecord(ctx.vocabulary, c.kind)!;
    const people = ctx.rng.fork(`gen:${c.id}:people`);
    const town = new Townspeople(ctx, out, c.id, new Set());
    const pool = (n: number) => Array.from({ length: n }, () => town.draw(people));
    const doers = c.doers === undefined ? undefined : pool(c.doers);
    // In name order, so the order fields are written in changes nothing.
    const fills = Object.entries(c.fields)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([name, f]) => ({ name, share: f.share, draw: drawerOf(f, pool) }));

    const rng = ctx.rng.fork(`gen:${c.id}`);
    const slug = parseId(c.id)!.slug;
    let n = 0;
    for (const day of daysOf(c.window, ctx)) {
      const spans = c.hours.map((h) => hoursOn(h, day)).filter((x) => x !== undefined);
      const open: number[] = [];
      for (let t = Math.min(...spans.map((s) => s.from)); t < Math.max(...spans.map((s) => s.to)); t++) if (spans.some((s) => t >= s.from && t < s.to)) open.push(t);
      for (const t of open) {
        // Drawn before anything is left out, so moving the window leaves the rest as it was.
        if (!rng.chance(Math.min(1, (c.perDay * volume) / open.length))) continue;
        const actors = doers ? [rng.pick(doers)] : [];
        const length = c.lasts ? rng.int(c.lasts[0], c.lasts[1]) : undefined;
        const payload: Record<string, string | number> = {};
        for (const f of fills) {
          const there = rng.chance(f.share);
          const v = f.draw(rng);
          if (there) payload[f.name] = v;
        }
        if (t < c.window.from || t >= c.window.to) continue;
        const e = {
          id: `${ctx.namespace}:evt.gen.${slug}.${String(++n).padStart(6, "0")}`,
          t,
          ...(length === undefined ? {} : { tEnd: t + length }),
          type,
          actors,
          location: c.location,
          payload,
          tags: ["background"],
          facts: [],
          conveys: [],
        } as unknown as WorldEvent;
        out.events.push(e);
        out.producedBy.set(e.id, c.id);
      }
    }
    out.stats[c.id] = { events: n, minutes: c.window.to - c.window.from };
  }
  return out;
}

function drawerOf(f: Fill, pool: (n: number) => string[]): (rng: Rng) => string | number {
  if ("pick" in f) return (rng) => rng.pick(f.pick);
  if ("range" in f) return (rng) => rng.int(f.range[0], f.range[1]);
  const who = pool(f.people);
  return (rng) => rng.pick(who);
}

/** Every value a field can take (one name stands for all the people). */
const valuesOf = (f: Fill): (string | number)[] => ("pick" in f ? f.pick : "range" in f ? [...f.range] : ["Somebody"]);

export const recordLog: GeneratorDef<RecordLogConfig> = {
  type: "record_log",
  schema: RecordLogConfig,
  check(config, h) {
    h.ref(config.location, ["location"], "loc");
    h.subsystem(BUSINESS_RECORDS, ["type"]);
    const type = eventOfRecord(h.vocabulary, config.kind);
    const def = type === undefined ? undefined : h.vocabulary.eventType(type);
    if (!def) return h.err(["kind"], `Unknown kind of record "${config.kind}"${suggest(config.kind, recordKindsIn(h.vocabulary))}`);
    if (def.presence !== "remote") return h.err(["kind"], `"${type}" events put people at the place. record_log makes written entries only: it needs a kind whose event type has presence "remote"`);
    if (!def.payload) return;
    // Every value has to fit the event's payload, whatever the others are.
    const base = Object.fromEntries(Object.entries(config.fields).map(([name, f]) => [name, valuesOf(f)[0]!]));
    const said = new Set<string>();
    const report = (path: readonly PropertyKey[], message: string) => {
      const k = `${path.join(".")}|${message}`;
      if (!said.has(k)) h.err(path, message);
      said.add(k);
    };
    const all = def.payload.safeParse(base);
    for (const i of all.error?.issues ?? []) report(["fields", ...i.path.slice(0, 1)], `"${type}" payload: ${i.message}`);
    for (const [name, f] of Object.entries(config.fields)) {
      for (const v of valuesOf(f)) {
        const payload = { ...base, [name]: v };
        for (const i of def.payload.safeParse(payload).error?.issues ?? []) if (i.path[0] === name) report(["fields", name], `"${type}" payload: ${i.message}`);
        for (const r of def.refs?.(payload) ?? []) if (r.key === name) h.ref(r.id, ["fields", name]);
      }
      if (f.share < 1) {
        const without = Object.fromEntries(Object.entries(base).filter(([k]) => k !== name));
        if (def.payload.safeParse(without).error?.issues.some((i) => i.path[0] === name)) report(["fields", name, "share"], `"${type}" payload always needs "${name}"`);
      }
    }
  },
  checkRules(config, rules, err) {
    const people = config.doers !== undefined || Object.values(config.fields).some((f) => "people" in f);
    if (people && !rules.background.names) err(["type"], "record_log needs world rules background.names for its people");
  },
  generate,
};
