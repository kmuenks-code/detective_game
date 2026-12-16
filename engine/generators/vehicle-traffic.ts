import { z } from "zod";
import { clockAt, isWeekend } from "../model/calendar";
import type { WorldEvent } from "../model/event";
import { GenId, LocId, Slug, SubsystemId, parseId } from "../model/ids";
import { GameTime } from "../model/time";
import type { BackgroundVehicles } from "../model/world-rules";
import type { Rng } from "../rng/rng";
import { GenerationError, type GeneratorContext, type GeneratorDef, type GeneratorOutput } from "./types";

/**
 * `vehicle_traffic`: background vehicles passing one location (a camera site, a plate reader).
 *
 * 1. Pass times. Each config has its own RNG fork (`gen:<id>`), so its pass times don't change
 *    when other generators are added. Rate per minute = profile[hour] × scale × background volume.
 * 2. Vehicles. All traffic configs share one town fleet (fork `vehicle_pool`). Passes are walked
 *    in time order; each picks a vehicle by weight (a few regulars recur often, most cars rarely),
 *    but only one that could physically get there from its previous pass. So the same car shows
 *    up at several cameras, and the output is physically consistent by construction.
 * 3. Vehicles and their owners are the town's residents (bake/town.ts): the first pass brings one
 *    into the case's world, with the plate, looks and owner it has in every case set in the town.
 *
 * Only + − × ÷ and comparisons: no Math.log/exp/pow, so every platform bakes the same world.
 */

export const VehicleTrafficConfig = z.strictObject({
  id: GenId,
  type: z.literal("vehicle_traffic"),
  description: z.string().optional(),
  location: LocId,
  /** The subsystem whose `noise.backgroundVolume` scales this traffic (usually `cctv`). */
  subsystem: SubsystemId,
  window: z
    .strictObject({ from: GameTime, to: GameTime })
    .refine((w) => w.to > w.from, { message: "window.to must be after window.from", path: ["to"] }),
  /** A traffic profile name from world rules `background.trafficProfiles`. */
  profile: Slug,
  /** Multiplies the profile (a quieter side street: 0.3). */
  scale: z.number().min(0).default(1),
  /** Directions of travel, picked uniformly. Leave empty to omit direction. */
  directions: z.array(Slug).default([]),
});
export type VehicleTrafficConfig = z.infer<typeof VehicleTrafficConfig>;

interface Pass {
  t: number;
  config: VehicleTrafficConfig;
  seq: number;
  direction: string | undefined;
}

interface FleetVehicle {
  id: string;
  lastLocation: string;
  lastT: number;
}

const MAX_PICKS = 8;

const pad = (n: number, width: number) => String(n).padStart(width, "0");

function drawPasses(config: VehicleTrafficConfig, ctx: GeneratorContext): Pass[] {
  const profile = ctx.rules.background.trafficProfiles[config.profile]!;
  const volume = ctx.noise.backgroundVolume?.[config.subsystem] ?? 1;
  const rng = ctx.rng.fork(`gen:${config.id}`);
  const passes: Pass[] = [];
  for (let t = config.window.from; t < config.window.to; t++) {
    const clock = clockAt(t, ctx.anchor);
    const rates = isWeekend(clock.weekday) ? (profile.weekend ?? profile.weekday) : profile.weekday;
    const perMinute = (rates[clock.hour]! * config.scale * volume) / 60;
    let n = Math.floor(perMinute);
    const frac = perMinute - n;
    if (frac > 0 && rng.chance(frac)) n++;
    for (let k = 0; k < n; k++) {
      const direction = config.directions.length > 0 ? rng.pick(config.directions) : undefined;
      passes.push({ t, config, seq: passes.length + 1, direction });
    }
  }
  return passes;
}

function generate(configs: readonly VehicleTrafficConfig[], ctx: GeneratorContext): GeneratorOutput {
  const out: GeneratorOutput = { entities: [], events: [], producedBy: new Map(), stats: {} };
  if (configs.length === 0) return out;
  const vrules: BackgroundVehicles = ctx.rules.background.vehicles!;

  const sorted = [...configs].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const passes: Pass[] = [];
  for (const c of sorted) {
    const p = drawPasses(c, ctx);
    passes.push(...p);
    out.stats[c.id] = { events: p.length, minutes: c.window.to - c.window.from };
  }
  passes.sort((a, b) => a.t - b.t || (a.config.id < b.config.id ? -1 : a.config.id > b.config.id ? 1 : 0) || a.seq - b.seq);

  if (!ctx.plates) throw new GenerationError(sorted[0]!.id, `vehicle_traffic needs plate states: set "plates": { "home": "<state>" } in the setting or case manifest`);

  const poolRng = ctx.rng.fork("vehicle_pool");
  const residents = ctx.town.residents;
  const classWeights = vrules.fleet.map((c, i) => [i, c.count * c.weight] as const);
  /** The first slot of each class: slots are numbered through the whole fleet. */
  const firstSlot = vrules.fleet.map((_, i) => vrules.fleet.slice(0, i).reduce((n, c) => n + c.count, 0));
  const fleet = new Map<number, FleetVehicle>(); // slot → vehicle, for those met so far

  const meet = (slot: number, generatorId: string): FleetVehicle => {
    const r = residents[slot]!;
    for (const e of [r.vehicle, r.owner]) {
      if (!e) continue;
      out.entities.push(e);
      out.producedBy.set(e.id, generatorId);
    }
    const v: FleetVehicle = { id: r.vehicle.id, lastLocation: "", lastT: Number.NEGATIVE_INFINITY };
    fleet.set(slot, v);
    return v;
  };

  const pickSlot = (rng: Rng) => {
    const ci = rng.weighted(classWeights);
    return firstSlot[ci]! + rng.int(0, vrules.fleet[ci]!.count - 1);
  };

  /** The first unseen slot at or after `slot` (wrapping through its class, then the fleet). */
  const freeSlotNear = (slot: number): number => {
    const ci = firstSlot.filter((first) => first <= slot).length - 1;
    const [first, count] = [firstSlot[ci]!, vrules.fleet[ci]!.count];
    for (let k = 0; k < count; k++) {
      const s = first + ((slot - first + k) % count);
      if (!fleet.has(s)) return s;
    }
    for (let s = 0; s < residents.length; s++) if (!fleet.has(s)) return s;
    throw new Error("unreachable: fleet size was checked");
  };

  const canReach = (v: FleetVehicle, location: string, t: number) => {
    if (v.lastLocation === "") return true;
    const need = v.lastLocation === location ? vrules.minRepassMinutes : ctx.travel(v.lastLocation, location);
    return t - v.lastT >= need;
  };

  for (const pass of passes) {
    const loc = pass.config.location;
    let vehicle: FleetVehicle | undefined;
    let freshSlot: number | undefined;
    for (let i = 0; i < MAX_PICKS; i++) {
      const slot = pickSlot(poolRng);
      const v = fleet.get(slot);
      if (!v) {
        freshSlot = slot;
        break;
      }
      if (canReach(v, loc, pass.t)) {
        vehicle = v;
        break;
      }
    }
    if (!vehicle && freshSlot === undefined) {
      // Every pick was busy elsewhere: take a vehicle not seen yet.
      if (fleet.size >= residents.length) {
        throw new GenerationError(
          pass.config.id,
          `The background fleet (${residents.length} vehicles) is too small for this much traffic; raise background.vehicles.fleet`,
        );
      }
      freshSlot = freeSlotNear(pickSlot(poolRng));
    }
    const v = vehicle ?? meet(freshSlot!, pass.config.id);
    v.lastLocation = loc;
    v.lastT = pass.t;

    const slug = parseId(pass.config.id)!.slug;
    const id = `${ctx.namespace}:evt.gen.${slug}.${pad(pass.seq, 6)}`;
    const payload: Record<string, string> = { vehicle: v.id };
    if (pass.direction) payload["direction"] = pass.direction;
    out.events.push({
      id,
      t: pass.t,
      type: "vehicle_pass",
      actors: [v.id],
      location: loc,
      payload,
      tags: ["background"],
      facts: [],
      conveys: [],
    } as unknown as WorldEvent);
    out.producedBy.set(id, pass.config.id);
  }
  return out;
}

export const vehicleTraffic: GeneratorDef<VehicleTrafficConfig> = {
  type: "vehicle_traffic",
  schema: VehicleTrafficConfig,
  check(config, h) {
    h.ref(config.location, ["location"], "loc");
    h.subsystem(config.subsystem, ["subsystem"]);
  },
  checkRules(config, rules, err) {
    if (!rules.background.trafficProfiles[config.profile]) {
      const known = Object.keys(rules.background.trafficProfiles);
      err(["profile"], `Unknown traffic profile "${config.profile}"${known.length ? ` (world rules have: ${known.join(", ")})` : " (world rules define none)"}`);
    }
    if (!rules.background.vehicles) err(["type"], "vehicle_traffic needs world rules background.vehicles (catalog, plate pattern, fleet)");
  },
  generate,
};
