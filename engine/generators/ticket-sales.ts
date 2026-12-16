import { z } from "zod";
import { checkingOf } from "../bake/accounts";
import { phoneIdOf } from "../bake/town";
import type { WorldEvent } from "../model/event";
import { GenId, LocId, parseId } from "../model/ids";
import { ClockTime, GameTime } from "../model/time";
import { FINANCIAL } from "../subsystems/financial.vocab";
import { OWNED_BY, PHONE, USED_BY } from "../subsystems/phone.vocab";
import { BUS_ARRIVAL, BUS_DEPARTURE, TICKET_PURCHASE, TRAVEL } from "../subsystems/travel.vocab";
import type { GeneratorContext, GeneratorDef, GeneratorOutput } from "./types";
import { Townspeople } from "./townspeople";
import { Weekdays, Whereabouts, daysOf, minuteOf } from "./workplace";

/**
 * `ticket_sales`: a station's timetable and the people who ordinarily travel. Each service leaves on
 * its days whether anyone is on it or not, so the first one of the day is always on record. It makes
 *
 *   - a `ticket_purchase` per passenger, online some days before, or at the counter just before it leaves
 *   - a `bus_departure`, one for everybody who gets on
 *   - a `bus_arrival` per passenger at the other end, where they stay until they come back
 *
 * Passengers are people from town (townspeople.ts) and travel with their phones. Nobody travels when
 * the log so far has them anywhere else in that time.
 */

const Service = z.strictObject({
  /** As tickets have it. */
  route: z.string().trim().min(1),
  departs: ClockTime,
  days: Weekdays,
  /** Where passengers get off. How long it takes comes from the travel table. */
  to: LocId,
  price: z.number().positive(),
  /** Passengers on an average day. */
  passengers: z.number().min(0),
});

export const TicketSalesConfig = z.strictObject({
  id: GenId,
  type: z.literal("ticket_sales"),
  description: z.string().optional(),
  /** The station. */
  location: LocId,
  window: z.strictObject({ from: GameTime, to: GameTime }).refine((w) => w.to > w.from, { message: "window.to must be after window.from", path: ["to"] }),
  services: z.array(Service).min(1),
  /** How many people in town ever travel this way. They come back. */
  travelers: z.number().int().min(1),
  /** Share of tickets bought online, days ahead. */
  online: z.number().min(0).max(1).default(0.6),
  /** Share of counter tickets paid in cash. */
  cash: z.number().min(0).max(1).default(0.3),
});
export type TicketSalesConfig = z.infer<typeof TicketSalesConfig>;

const DAY = 1440;
const MOST_ABOARD = 40;

function generate(configs: readonly TicketSalesConfig[], ctx: GeneratorContext): GeneratorOutput {
  const out: GeneratorOutput = { entities: [], events: [], producedBy: new Map(), stats: {} };
  const drawn = new Set<string>();
  const where = new Whereabouts(ctx);
  const volume = ctx.noise.backgroundVolume?.[TRAVEL as never] ?? 1;
  const authored = new Set(ctx.events.filter((e) => e.type === BUS_DEPARTURE).map((e) => `${e.t}|${e.location}|${String(e.payload["route"])}`));
  const phones = new Map<string, string>();
  for (const e of ctx.entities.values()) if (e.kind === "phone") for (const l of e.links) if (l.rel === OWNED_BY || l.rel === USED_BY) phones.set(l.to, e.id);
  const withPhone = (who: string) => (ctx.subsystems.has(PHONE) ? [who, phones.get(who) ?? phoneIdOf(who)] : [who]);

  for (const c of [...configs].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    const people = ctx.rng.fork(`gen:${c.id}:people`);
    const town = new Townspeople(ctx, out, c.id, drawn);
    const travelers = Array.from({ length: c.travelers }, () => {
      const who = town.draw(people);
      drawn.add(who);
      return who;
    });
    const rng = ctx.rng.fork(`gen:${c.id}`);
    const slug = parseId(c.id)!.slug;
    const services = [...c.services].sort((a, b) => minuteOf(a.departs) - minuteOf(b.departs) || (a.route < b.route ? -1 : 1));
    let n = 0;
    const add = (e: { t: number; tEnd?: number; type: string; actors: string[]; location: string; payload: Record<string, unknown> }) => {
      if (e.t < c.window.from || e.t >= c.window.to) return;
      const ev = { id: `${ctx.namespace}:evt.gen.${slug}.${String(++n).padStart(6, "0")}`, tags: ["background"], facts: [], conveys: [], ...e } as unknown as WorldEvent;
      out.events.push(ev);
      out.producedBy.set(ev.id, c.id);
      where.add(ev);
    };

    for (const day of daysOf(c.window, ctx)) {
      for (const s of services) {
        if (!s.days.includes(day.weekday)) continue;
        const t = day.midnight + minuteOf(s.departs);
        const arrives = t + ctx.travel(c.location, s.to);
        const rate = s.passengers * volume;
        const aboard: { who: string; counter: boolean; cash: boolean; buys: number; back: number }[] = [];
        for (let i = 0; i < MOST_ABOARD && rng.chance(rate / (1 + rate)); i++) {
          // All drawn before anyone is left out, so one person's plans change nobody else's.
          const [who, counter, cash] = [rng.pick(travelers), !rng.chance(c.online), rng.chance(c.cash)];
          const [early, ahead, clock] = [rng.int(8, 40), rng.int(1, 10), rng.int(480, 1320)];
          const back = arrives + (rng.chance(0.5) ? rng.int(180, 540) : rng.int(1, 4) * DAY);
          if (aboard.some((a) => a.who === who) || !where.freeFor(who, { location: c.location, t: t - early }, { location: s.to, t: back })) continue;
          aboard.push({ who, counter, cash: counter && cash, buys: counter ? t - early : Math.max(c.window.from, day.midnight - ahead * DAY + clock), back });
        }
        if (t < c.window.from || t >= c.window.to) continue;
        for (const p of aboard) {
          const account = p.cash || !ctx.subsystems.has(FINANCIAL) ? {} : { account: checkingOf(ctx.entities, p.who) };
          add({
            t: p.buys,
            type: TICKET_PURCHASE,
            actors: p.counter ? withPhone(p.who) : [],
            location: c.location,
            payload: { passenger: p.who, route: s.route, departs: t, price: s.price, payment: p.cash ? "cash" : "card", ...account },
          });
        }
        if (aboard.length > 0 || !authored.has(`${t}|${c.location}|${s.route}`)) add({ t, type: BUS_DEPARTURE, actors: aboard.flatMap((p) => withPhone(p.who)), location: c.location, payload: { route: s.route } });
        for (const p of aboard) add({ t: arrives, tEnd: p.back, type: BUS_ARRIVAL, actors: withPhone(p.who), location: s.to, payload: { route: s.route } });
      }
    }
    out.stats[c.id] = { events: n, minutes: c.window.to - c.window.from };
  }
  return out;
}

export const ticketSales: GeneratorDef<TicketSalesConfig> = {
  type: "ticket_sales",
  schema: TicketSalesConfig,
  check(config, h) {
    h.ref(config.location, ["location"], "loc");
    config.services.forEach((s, i) => h.ref(s.to, ["services", i, "to"], "loc"));
    h.subsystem(TRAVEL, ["type"]);
  },
  checkRules(_config, rules, err) {
    if (!rules.background.names) err(["type"], "ticket_sales needs world rules background.names (the passengers)");
  },
  generate,
};
