import { z } from "zod";
import type { WorldEvent } from "../model/event";
import { GenId, LocId, parseId, type CharId } from "../model/ids";
import { GameTime } from "../model/time";
import { BUSINESS_RECORDS } from "../subsystems/business-records.vocab";
import { PROFESSION } from "../subsystems/public-records.vocab";
import { nestedPlaces } from "../subsystems/places";
import type { GeneratorContext, GeneratorDef, GeneratorOutput } from "./types";
import { Townspeople } from "./townspeople";
import { Whereabouts, daysOf } from "./workplace";

/**
 * `dispensing`: the prescriptions a pharmacy fills in the ordinary way, so that its log is as long
 * and as dull as a real one.
 *
 * Patients come from a fixed pool and come back: each has their own prescriber, drug, quantity, way
 * of paying and (mostly) of picking up. They are people from town (townspeople.ts). Drugs, payment and
 * pickup shares come from world rules (`background.dispensing`).
 *
 * Who fills them, and when the pharmacy is open, comes from the schedule: the `shift` events with
 * the config's `role` at the pharmacy, authored or made by `staff_activity`. So the log and the
 * schedule always agree. A character is credited only when the log so far lets them be there. From
 * T0 on that depends on the player, so any colleague on duty is credited before a character is, and
 * the event places nobody.
 */

export const DispensingConfig = z.strictObject({
  id: GenId,
  type: z.literal("dispensing"),
  description: z.string().optional(),
  /** The pharmacy. */
  location: LocId,
  window: z.strictObject({ from: GameTime, to: GameTime }).refine((w) => w.to > w.from, { message: "window.to must be after window.from", path: ["to"] }),
  /** The role, as shifts put it, of those who fill prescriptions. */
  role: z.string().trim().min(1).default("pharmacist"),
  /** Prescriptions on an average day. */
  perDay: z.number().positive(),
  patients: z.number().int().min(1),
  prescribers: z.number().int().min(1),
});
export type DispensingConfig = z.infer<typeof DispensingConfig>;

/** A patient picks up the way they usually do this often. */
const USUAL_PICKUP = 0.85;
const PRESCRIBER_AGES = [32, 74] as const;

function generate(configs: readonly DispensingConfig[], ctx: GeneratorContext): GeneratorOutput {
  const out: GeneratorOutput = { entities: [], events: [], producedBy: new Map(), stats: {} };
  const rules = ctx.rules.background.dispensing!;
  const drawn = new Set<string>();
  const where = new Whereabouts(ctx);
  const volume = ctx.noise.backgroundVolume?.[BUSINESS_RECORDS as never] ?? 1;

  for (const c of [...configs].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    const people = ctx.rng.fork(`gen:${c.id}:people`);
    const town = new Townspeople(ctx, out, c.id, drawn);
    const prescribers = Array.from({ length: c.prescribers }, (_, i) => town.ofPlace(c.location, "prescriber", i, "Dr. ", PRESCRIBER_AGES, { [PROFESSION]: "Physician" }));
    const pickup = (rng: typeof people) => rng.weighted(rules.pickups.map((p) => [p.value, p.weight] as const));
    const patients = Array.from({ length: c.patients }, () => {
      const drug = people.weighted(rules.drugs.map((d) => [d, d.weight] as const));
      const who = town.draw(people);
      drawn.add(who);
      return {
        who,
        prescriber: people.pick(prescribers),
        drug: drug.drug,
        quantity: people.pick(drug.quantities),
        payment: people.weighted(rules.payments.map((p) => [p.value, p.weight] as const)),
        pickup: pickup(people),
      };
    });

    const rng = ctx.rng.fork(`gen:${c.id}`);
    const slug = parseId(c.id)!.slug;
    let n = 0;
    const places = nestedPlaces(ctx.entities.values(), c.location);
    const shifts = ctx.events.filter((e) => e.type === "shift" && e.payload["role"] === c.role && e.tEnd !== undefined && e.location !== undefined && places.has(e.location));
    for (const day of daysOf(c.window, ctx)) {
      const today = shifts.filter((s) => s.t >= day.midnight && s.t < day.midnight + 1440);
      const onShift = (t: number) => today.filter((s) => t >= s.t && t < s.tEnd!).map((s) => String(s.payload["employee"]));
      const open: number[] = [];
      for (let t = Math.min(...today.map((s) => s.t)); t < Math.max(...today.map((s) => s.tEnd!)); t++) if (onShift(t).length > 0) open.push(t);
      for (const t of open) {
        // Drawn before anything is left out, so moving the window leaves the rest as it was.
        if (!rng.chance(Math.min(1, (c.perDay * volume) / open.length))) continue;
        const p = rng.pick(patients);
        const how = rng.chance(USUAL_PICKUP) ? p.pickup : pickup(rng);
        const turn = rng.next();
        if (t < c.window.from || t >= c.window.to) continue;
        const there = onShift(t).filter((who) => (t >= 0 ? !where.dead(who, t) : where.canBeAt(who as CharId, c.location, t)));
        const strangers = there.filter((who) => ctx.background.has(who));
        const choice = t >= 0 && strangers.length > 0 ? strangers : there;
        const pharmacist = choice[Math.floor(turn * choice.length)];
        if (pharmacist === undefined) continue;
        const e = {
          id: `${ctx.namespace}:evt.gen.${slug}.${String(++n).padStart(6, "0")}`,
          t,
          type: "dispense",
          actors: t < 0 ? [pharmacist] : [],
          location: c.location,
          payload: { patient: p.who, prescriber: p.prescriber, drug: p.drug, quantity: p.quantity, payment: p.payment, pickup: how, pharmacist },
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

export const dispensing: GeneratorDef<DispensingConfig> = {
  type: "dispensing",
  schema: DispensingConfig,
  check(config, h) {
    h.ref(config.location, ["location"], "loc");
    h.subsystem(BUSINESS_RECORDS, ["type"]);
  },
  checkRules(_config, rules, err) {
    if (!rules.background.dispensing) err(["type"], "dispensing needs world rules background.dispensing (drugs, payments, pickups)");
    if (!rules.background.names) err(["type"], "dispensing needs world rules background.names (patients, prescribers)");
  },
  generate,
};
