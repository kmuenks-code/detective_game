import { z } from "zod";
import { phoneIdOf } from "../bake/town";
import type { WorldEvent } from "../model/event";
import { GenId, LocId, parseId } from "../model/ids";
import { GameTime } from "../model/time";
import { COVERS } from "../subsystems/core.vocab";
import { OWNED_BY, PHONE, USED_BY } from "../subsystems/phone.vocab";
import { nestedPlaces } from "../subsystems/places";
import { INCIDENT, PARKING_TICKET, POLICE_RECORDS, SERVICE_CALL } from "../subsystems/police.vocab";
import { GenerationError, type GeneratorContext, type GeneratorDef, type GeneratorOutput } from "./types";
import { Townspeople } from "./townspeople";
import { Whereabouts, daysOf } from "./workplace";

/**
 * `police_activity`: the calls, reports and parking tickets of an ordinary week, so that the ones
 * that matter don't stand out for being the only ones. What they are about comes from world rules
 * (`background.police`).
 *
 * - A call is made from somebody's own phone, so it is on their call records too. It goes to one of
 *   the config's places, or to a street address elsewhere in town. Some lead to a report.
 * - A ticket goes to a car the log already has coming that way shortly before, and nowhere else
 *   until later: plate readers agree with it.
 *
 * Not where a camera looks: the footage wouldn't show any of it.
 */

const PlaceActivity = z
  .strictObject({
    location: LocId,
    /** Calls and tickets in an average week. */
    calls: z.number().min(0).default(0),
    tickets: z.number().min(0).default(0),
  })
  .refine((p) => p.calls > 0 || p.tickets > 0, { message: "Give calls or tickets a week" });

export const PoliceActivityConfig = z.strictObject({
  id: GenId,
  type: z.literal("police_activity"),
  description: z.string().optional(),
  window: z.strictObject({ from: GameTime, to: GameTime }).refine((w) => w.to > w.from, { message: "window.to must be after window.from", path: ["to"] }),
  places: z.array(PlaceActivity).default([]),
  /** Calls in an average week to addresses anywhere else in town. */
  elsewhere: z.number().min(0).default(0),
  /** How many people in town ever call. */
  callers: z.number().int().min(1),
});
export type PoliceActivityConfig = z.infer<typeof PoliceActivityConfig>;

const DAY = 1440;
/** The most events of one kind at one place on one day. */
const MOST = 12;
/** A ticketed car arrived at most this long before. */
const PARKED = 180;
/** When parking is checked: 08:00 to 18:00. */
const PARKING_HOURS = [480, 1079] as const;

function generate(configs: readonly PoliceActivityConfig[], ctx: GeneratorContext): GeneratorOutput {
  const out: GeneratorOutput = { entities: [], events: [], producedBy: new Map(), stats: {} };
  const rules = ctx.rules.background.police!;
  const streets = ctx.rules.background.people?.streets ?? ["Main St"];
  const volume = ctx.noise.backgroundVolume?.[POLICE_RECORDS as never] ?? 1;
  const where = new Whereabouts(ctx);
  const all = [...ctx.entities.values()];
  const watched = new Set(all.filter((e) => e.kind === "source" && e.attrs["sourceType"] === "cctv").flatMap((e) => e.links.filter((l) => l.rel === COVERS).map((l) => l.to as string)));
  const phones = new Map<string, string>();
  for (const e of all) if (e.kind === "phone") for (const l of e.links) if (l.rel === OWNED_BY || l.rel === USED_BY) phones.set(l.to, e.id);
  const withPhone = (who: string) => (ctx.subsystems.has(PHONE) ? [who, phones.get(who) ?? phoneIdOf(who)] : [who]);
  /** Background cars on the road, in order: who could be parked somewhere. */
  const passes = ctx.events.filter((e) => e.type === "vehicle_pass" && ctx.background.has(e.actors[0] ?? "") && e.location !== undefined).sort((a, b) => a.t - b.t || (a.id < b.id ? -1 : 1));

  for (const c of [...configs].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    c.places.forEach((p) => {
      if ([...nestedPlaces(all, p.location)].some((l) => watched.has(l))) throw new GenerationError(c.id, `A camera covers ${p.location}, and its footage would show none of the ordinary police calls and tickets there: leave the place out`);
    });
    const people = ctx.rng.fork(`gen:${c.id}:people`);
    const town = new Townspeople(ctx, out, c.id, new Set());
    const callers = Array.from({ length: c.callers }, () => town.draw(people));
    const slug = parseId(c.id)!.slug;
    let n = 0;
    const add = (e: Pick<WorldEvent, "t" | "type"> & { tEnd?: number; actors: string[]; location?: string; payload: Record<string, unknown> }) => {
      if (e.t < c.window.from || e.t >= c.window.to) return;
      const ev = { id: `${ctx.namespace}:evt.gen.${slug}.${String(++n).padStart(6, "0")}`, tags: ["background"], facts: [], conveys: [], ...e } as unknown as WorldEvent;
      out.events.push(ev);
      out.producedBy.set(ev.id, c.id);
      where.add(ev);
    };

    // A stream for each place, so that adding one changes nothing anywhere else.
    const spots = [...c.places, ...(c.elsewhere > 0 ? [{ location: undefined, calls: c.elsewhere, tickets: 0 }] : [])];
    for (const spot of spots) {
      const rng = ctx.rng.fork(`gen:${c.id}:${spot.location ?? "elsewhere"}`);
      /** How many times something happens on a day that happens `perWeek` times in an average week. */
      const times = (perWeek: number) => {
        const r = (perWeek * volume) / 7;
        let k = 0;
        while (k < MOST && rng.chance(r / (1 + r))) k++;
        return k;
      };
      for (const day of daysOf(c.window, ctx)) {
        for (let k = times(spot.calls); k > 0; k--) {
          // All drawn before anything is left out, so one person's day changes nobody else's.
          const about = rng.weighted(rules.calls.map((x) => [x, x.weight] as const));
          const [who, nameless, t, minutes] = [rng.pick(callers), rng.chance(rules.anonymous), day.midnight + rng.int(0, DAY - 1), rng.int(2, 7)];
          const [outcome, address] = [rng.pick(about.outcomes), `${rng.int(1, 999)} ${rng.pick(streets)}`];
          const [reported, ago, later] = [rng.chance(about.report?.share ?? 0) && !nameless, rng.int(5, 240), rng.int(15, 70)];
          if (spot.location === undefined ? where.occupied(who, t) : !where.canBeAt(who as never, spot.location, t)) continue;
          const at = spot.location === undefined ? { address } : {};
          const place = spot.location === undefined ? {} : { location: spot.location };
          const [, phone] = withPhone(who);
          add({ t, tEnd: t + minutes, type: SERVICE_CALL, actors: nameless ? (phone ? [phone] : []) : withPhone(who), ...place, payload: { nature: about.nature, outcome: reported ? "Report taken" : outcome, ...at } });
          if (reported) add({ t: t + later, type: INCIDENT, actors: [], ...place, payload: { offense: about.report!.offense, reportedBy: who, occurred: t - ago, ...at } });
        }
        for (let k = times(spot.tickets); k > 0; k--) {
          const what = rng.weighted(rules.tickets.map((x) => [x, x.weight] as const));
          const [t, which] = [day.midnight + rng.int(...PARKING_HOURS), rng.next()];
          const cars = [...new Set(passes.filter((p) => p.t < t && p.t >= t - PARKED).map((p) => p.actors[0]!))].filter((car) => where.canBeAt(car as never, spot.location!, t));
          const car = cars[Math.floor(which * cars.length)];
          if (car !== undefined) add({ t, type: PARKING_TICKET, actors: [car], location: spot.location!, payload: { violation: what.violation, fine: what.fine } });
        }
      }
    }
    out.stats[c.id] = { events: n, minutes: c.window.to - c.window.from };
  }
  return out;
}

export const policeActivity: GeneratorDef<PoliceActivityConfig> = {
  type: "police_activity",
  schema: PoliceActivityConfig,
  check(config, h) {
    const seen = new Set<string>();
    config.places.forEach((p, i) => {
      h.ref(p.location, ["places", i, "location"], "loc");
      if (seen.has(p.location)) h.err(["places", i, "location"], `${p.location} is listed twice`);
      seen.add(p.location);
    });
    h.subsystem(POLICE_RECORDS, ["type"]);
  },
  checkRules(_config, rules, err) {
    if (!rules.background.police) err(["type"], "police_activity needs world rules background.police (what calls and tickets are about)");
    if (!rules.background.names) err(["type"], "police_activity needs world rules background.names (the callers)");
  },
  generate,
};
