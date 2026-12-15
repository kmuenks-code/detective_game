import { z } from "zod";
import { clockAt, isWeekend } from "../model/calendar";
import type { Character } from "../model/character";
import type { Entity } from "../model/entity";
import type { WorldEvent } from "../model/event";
import { GenId, LocId, Slug, SubsystemId, parseId } from "../model/ids";
import { GameTime } from "../model/time";
import type { BackgroundVehicles } from "../model/world-rules";
import { REGISTERED_TO, VEHICLE_ATTR } from "../subsystems/vehicles.vocab";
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
 * 3. Vehicles are created the first time they're seen (`veh.gen.NNNN`), with attributes from the
 *    world-rule catalog (fork `vehicle_attrs`) and a plate unique within its state. The state is
 *    the setting's (or case's) `plates.home`, or for a `plates.outOfState.share` of vehicles one of
 *    the listed states by weight (fork `vehicle_state`).
 * 4. With world rules `background.names`, each vehicle also gets a registered owner, a background
 *    person `char.gen.NNNN` named from the catalog (fork `vehicle_owners`), so registration
 *    lookups return a realistic list of strangers.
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
const MAX_PLATE_TRIES = 1000;

const pad = (n: number, width: number) => String(n).padStart(width, "0");

/** A plate is unique within its issuing state. */
export const plateKey = (state: string, plate: string) => `${state} ${plate}`;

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

function makePlate(pattern: string, rng: Rng): string {
  let out = "";
  for (const ch of pattern) {
    if (ch === "L") out += String.fromCharCode(65 + rng.int(0, 25));
    else if (ch === "D") out += String(rng.int(0, 9));
    else out += ch;
  }
  return out;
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

  const plateCfg = ctx.plates;
  if (!plateCfg) throw new GenerationError(sorted[0]!.id, `vehicle_traffic needs plate states: set "plates": { "home": "<state>" } in the setting or case manifest`);

  // Plates already in use (authored vehicles), so generated ones never collide. A plate is unique
  // within its issuing state.
  const plates = new Set<string>();
  for (const e of ctx.entities.values()) {
    const plate = e.attrs[VEHICLE_ATTR.plate];
    const state = e.attrs[VEHICLE_ATTR.plateState];
    if (typeof plate === "string") plates.add(plateKey(typeof state === "string" ? state : plateCfg.home, plate));
  }

  const poolRng = ctx.rng.fork("vehicle_pool");
  const attrRng = ctx.rng.fork("vehicle_attrs");
  const ownerRng = ctx.rng.fork("vehicle_owners");
  // Its own fork, so adding plate states left every other attribute draw where it was.
  const stateRng = ctx.rng.fork("vehicle_state");
  const away = plateCfg.outOfState;
  const awayStates = away ? Object.entries(away.states).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([s, w]) => [s, w!] as const) : [];
  const drawState = (): string => (away && away.share > 0 && stateRng.chance(away.share) ? stateRng.weighted(awayStates) : plateCfg.home);
  const names = ctx.rules.background.names;
  const classWeights = vrules.fleet.map((c, i) => [i, c.count * c.weight] as const);
  const fleet = new Map<string, FleetVehicle>(); // "class:index" → vehicle
  const fleetSize = vrules.fleet.reduce((n, c) => n + c.count, 0);

  let vehicleCount = 0;
  const materialize = (slot: string, generatorId: string): FleetVehicle => {
    vehicleCount++;
    const id = `${ctx.namespace}:veh.gen.${pad(vehicleCount, 4)}`;
    const state = drawState();
    let plate = makePlate(vrules.platePattern, attrRng);
    for (let i = 0; plates.has(plateKey(state, plate)); i++) {
      if (i >= MAX_PLATE_TRIES) throw new GenerationError(generatorId, `Can't find a free plate for pattern "${vrules.platePattern}"`);
      plate = makePlate(vrules.platePattern, attrRng);
    }
    plates.add(plateKey(state, plate));
    const attrs = {
      [VEHICLE_ATTR.bodyType]: attrRng.weighted(vrules.bodyTypes.map((b) => [b.value, b.weight] as const)),
      [VEHICLE_ATTR.color]: attrRng.weighted(vrules.colors.map((c) => [c.value, c.weight] as const)),
      [VEHICLE_ATTR.plate]: plate,
      [VEHICLE_ATTR.plateState]: state,
    };
    const links: { rel: string; to: string }[] = [];
    if (names) {
      const ownerId = `${ctx.namespace}:char.gen.${pad(vehicleCount, 4)}`;
      const first = ownerRng.weighted(names.first.map((n) => [n.value, n.weight] as const));
      const last = ownerRng.weighted(names.last.map((n) => [n.value, n.weight] as const));
      const owner = {
        id: ownerId,
        kind: "character",
        name: `${first} ${last}`,
        attrs: {},
        links: [],
        profile: { age: ownerRng.int(18, 86), personality: [], routine: [] },
        motivations: [],
        secrets: [],
        caseRole: "bystander",
        knowledge: [],
        consentAuthority: [],
      } as unknown as Character;
      links.push({ rel: REGISTERED_TO, to: ownerId });
      out.entities.push({ id, kind: "vehicle", attrs, links } as unknown as Entity, owner);
      out.producedBy.set(ownerId, generatorId);
    } else {
      out.entities.push({ id, kind: "vehicle", attrs, links } as unknown as Entity);
    }
    out.producedBy.set(id, generatorId);
    const v: FleetVehicle = { id, lastLocation: "", lastT: Number.NEGATIVE_INFINITY };
    fleet.set(slot, v);
    return v;
  };

  const pickSlot = (rng: Rng) => {
    const ci = rng.weighted(classWeights);
    return `${ci}:${rng.int(0, vrules.fleet[ci]!.count - 1)}`;
  };

  /** The first unseen slot at or after `slot` (wrapping through the class, then the fleet). */
  const freeSlotNear = (slot: string): string => {
    const [ci, start] = slot.split(":").map(Number) as [number, number];
    const count = vrules.fleet[ci]!.count;
    for (let k = 0; k < count; k++) {
      const s = `${ci}:${(start + k) % count}`;
      if (!fleet.has(s)) return s;
    }
    for (let c = 0; c < vrules.fleet.length; c++) {
      for (let i = 0; i < vrules.fleet[c]!.count; i++) if (!fleet.has(`${c}:${i}`)) return `${c}:${i}`;
    }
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
    let freshSlot: string | undefined;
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
    if (!vehicle && !freshSlot) {
      // Every pick was busy elsewhere: take a vehicle not seen yet.
      if (fleet.size >= fleetSize) {
        throw new GenerationError(
          pass.config.id,
          `The background fleet (${fleetSize} vehicles) is too small for this much traffic; raise background.vehicles.fleet`,
        );
      }
      freshSlot = freeSlotNear(pickSlot(poolRng));
    }
    const v = vehicle ?? materialize(freshSlot!, pass.config.id);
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
