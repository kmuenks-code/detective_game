import { z } from "zod";
import type { Character } from "../model/character";
import type { Entity } from "../model/entity";
import type { WorldEvent } from "../model/event";
import type { CharId, EntityId, EvtId, LocId, SubsystemId } from "../model/ids";
import { parseId } from "../model/ids";
import { US_STATES, UsState } from "../model/plates";
import { GameTime } from "../model/time";
import type { ResultNote } from "../model/state";
import type { EvidenceDraft, Resolver, ResolverWorld } from "../runtime/resolvers";
import { checkSourceProvenance } from "./cctv";
import { GAP_SPEC, PlatePattern, cmpStr, coveredLocations, gapDrafts, inOutage, outagesOf, plateMatches, platePattern, relevanceOf, retainedWindow, sourceOfType } from "./common";
import { LISTED_DRIVER, PLATE_READER, REGISTERED_TO, VEHICLES_VOCABULARY, VEHICLE_ATTR, VEHICLE_REGISTRY } from "./vehicles.vocab";
import type { BakeEventsContext, SubsystemDef } from "./types";

/**
 * Vehicle registration and license plate readers (DESIGN §6.2). They share `vehicle_pass` events
 * with cameras, so plate reads, footage and witness sightings cross-check by construction.
 *
 * - Plate readers log every vehicle that passes a place they cover: the full plate, time and
 *   direction. Pull one reader's log for a window, or search every reader for a plate pattern.
 * - Registration records derive from `vehicle_registration` events (actors: vehicle, owner, listed
 *   drivers). Authored ones win; the rest are derived at bake from each vehicle's `registered_to`
 *   and `listed_driver` links. Look up by plate pattern (with body type, color, make), or list the
 *   vehicles registered to a person or organization or listing a person as a driver.
 */

const VEHICLES = "vehicles";
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);

export const PlateRead = z.strictObject({
  plate: z.string(),
  /** The issuing state, as the reader recorded it. */
  state: z.string().nullable(),
  direction: z.string().nullable(),
});

export const Registration = z.strictObject({
  plate: z.string(),
  state: z.string().nullable(),
  make: z.string().nullable(),
  color: z.string().nullable(),
  bodyType: z.string().nullable(),
  /** The registered owner (an entity the lookup reveals). */
  owner: z.string(),
  ownerKind: z.enum(["person", "organization"]),
  /** Drivers named on the registration (fleet vehicles), as entity ids; empty if none. */
  listedDrivers: z.array(z.string()),
  since: GameTime,
});

const PlateQuery = z.strictObject({ plate: PlatePattern, state: UsState.optional() });
const RegistrationQuery = z.strictObject({
  plate: PlatePattern.optional(),
  state: UsState.optional(),
  bodyType: z.string().trim().min(1).optional(),
  color: z.string().trim().min(1).optional(),
  make: z.string().trim().min(1).optional(),
}).refine((q) => q.plate !== undefined || q.make !== undefined, { message: "Give a plate (a pattern is fine) or a make" });

function readerReliability(world: ResolverWorld): number {
  return world.baked.worldRules.reliability[PLATE_READER] ?? 0.98;
}

/** Every vehicle_pass one reader logged in [from, to], skipping its outages; gap records for those. */
function readerLog(world: ResolverWorld, reader: Entity | Character, from: number, to: number, requestedAt: number, plate?: RegExp, state?: string): EvidenceDraft[] {
  const covered = coveredLocations(reader);
  const reliability = readerReliability(world);
  const events = world.events().filter((e) => e.t <= requestedAt);
  const outages = outagesOf(events, reader.id, from, to);
  const out: EvidenceDraft[] = plate ? [] : gapDrafts(VEHICLES, reader, outages, from, to, reliability);
  for (const e of events) {
    if (e.type !== "vehicle_pass" || !e.location || !covered.has(e.location as LocId)) continue;
    if (e.t < from || e.t > to || inOutage(outages, e.t)) continue;
    const vid = str(e.payload["vehicle"]);
    const veh = vid ? world.entity(vid) : undefined;
    const p = veh ? str(veh.attrs[VEHICLE_ATTR.plate]) : null;
    if (!veh || !p) continue;
    if (plate && !plateMatches(plate, p)) continue;
    const st = str(veh.attrs[VEHICLE_ATTR.plateState]);
    if (state !== undefined && st !== state) continue;
    out.push({
      view: {
        category: VEHICLES as SubsystemId,
        subtype: "read",
        source: reader.id as EntityId,
        eventTime: e.t,
        characters: [],
        locations: [e.location as LocId],
        data: { plate: p, state: st, direction: str(e.payload["direction"]) },
        reliability,
      },
      derivedFrom: [e.id as EvtId],
      relevance: relevanceOf([e]),
      identifies: [veh.id as EntityId],
    });
  }
  return out;
}

const byTime = (a: EvidenceDraft, b: EvidenceDraft) =>
  (a.view.eventTime ?? 0) - (b.view.eventTime ?? 0) || cmpStr(a.view.source, b.view.source) || cmpStr(a.derivedFrom[0]!, b.derivedFrom[0]!);

const pullPlateReads: Resolver = (input, world) => {
  const reader = input.target;
  if (!reader || !input.window) return { evidence: [], reveals: [] };
  const kept = retainedWindow(reader, input.window, input.retainedFrom);
  const notes: ResultNote[] = kept.note ? [kept.note] : [];
  const evidence = kept.from > kept.to ? [] : readerLog(world, reader, kept.from, kept.to, input.requestedAt).sort(byTime);
  if (evidence.length === 0 && notes.length === 0) notes.push({ code: "no_records" });
  return { evidence, reveals: [], notes };
};

/** Searches every plate reader in the case. Readers with hits (or whose retention cut the window) become known. */
const searchPlateReads: Resolver = (input, world) => {
  if (!input.window) return { evidence: [], reveals: [] };
  const q = PlateQuery.parse(input.query ?? {});
  const pattern = platePattern(q.plate);
  const readers = [...world.baked.entities.values()]
    .filter((e) => e.kind === "source" && e.attrs["sourceType"] === PLATE_READER)
    .sort((a, b) => cmpStr(a.id, b.id));
  const evidence: EvidenceDraft[] = [];
  const notes: ResultNote[] = [];
  const reveals = new Set<string>();
  for (const r of readers) {
    const retention = world.retentionOf(r);
    const kept = retainedWindow(r, input.window, retention === undefined ? undefined : input.requestedAt - retention);
    if (kept.note) {
      notes.push(kept.note);
      reveals.add(r.id);
    }
    if (kept.from > kept.to) continue;
    const hits = readerLog(world, r, kept.from, kept.to, input.requestedAt, pattern, q.state);
    if (hits.length) reveals.add(r.id);
    evidence.push(...hits);
  }
  evidence.sort(byTime);
  if (evidence.length === 0 && notes.length === 0) notes.push({ code: "no_records" });
  return { evidence, reveals: [...reveals].sort() as EntityId[], notes };
};

/** Each vehicle's registration on record at `at` (its latest `vehicle_registration` by then). */
function registrations(world: ResolverWorld, at: number): Map<string, WorldEvent> {
  const latest = new Map<string, WorldEvent>();
  for (const e of world.events()) {
    if (e.type !== "vehicle_registration" || e.t > at) continue;
    const v = e.actors[0];
    if (v) latest.set(v, e);
  }
  return latest;
}

function registrationDraft(world: ResolverWorld, registry: Entity | Character, e: WorldEvent): { draft: EvidenceDraft; reveals: string[] } | undefined {
  const veh = world.entity(e.actors[0]!);
  const owner = e.actors[1] ? world.entity(e.actors[1]) : undefined;
  const plate = veh ? str(veh.attrs[VEHICLE_ATTR.plate]) : null;
  if (!veh || !owner || !plate) return undefined;
  const isPerson = owner.kind === "character";
  const drivers = e.actors
    .slice(2)
    .map((a) => world.entity(a))
    .filter((d): d is Entity | Character => d !== undefined && d.kind === "character");
  const people = [...(isPerson ? [owner.id] : []), ...drivers.map((d) => d.id)] as CharId[];
  return {
    draft: {
      view: {
        category: VEHICLES as SubsystemId,
        subtype: "registration",
        source: registry.id as EntityId,
        eventTime: e.t,
        characters: people,
        locations: [],
        data: {
          plate,
          state: str(veh.attrs[VEHICLE_ATTR.plateState]),
          make: str(veh.attrs[VEHICLE_ATTR.make]),
          color: str(veh.attrs[VEHICLE_ATTR.color]),
          bodyType: str(veh.attrs[VEHICLE_ATTR.bodyType]),
          owner: owner.id,
          ownerKind: isPerson ? "person" : "organization",
          listedDrivers: drivers.map((d) => d.id),
          since: e.t,
        },
        reliability: world.baked.worldRules.reliability["registration"] ?? 0.99,
      },
      derivedFrom: [e.id as EvtId],
      relevance: relevanceOf([e]),
      identifies: [veh.id as EntityId, owner.id as EntityId, ...drivers.map((d) => d.id as EntityId)],
    },
    reveals: [registry.id, veh.id, owner.id, ...drivers.map((d) => d.id)],
  };
}

function lookupResult(world: ResolverWorld, events: WorldEvent[]) {
  const max = world.baked.worldRules.registration.maxResults;
  if (events.length > max) return { evidence: [], reveals: [], notes: [{ code: "too_many_matches" as const, count: events.length, limit: max }] };
  const evidence: EvidenceDraft[] = [];
  const reveals = new Set<string>();
  const registry = sourceOfType(world.baked.entities.values(), VEHICLE_REGISTRY);
  for (const e of registry ? events.sort((a, b) => cmpStr(a.actors[0]!, b.actors[0]!)) : []) {
    const r = registrationDraft(world, registry!, e);
    if (!r) continue;
    evidence.push(r.draft);
    r.reveals.forEach((x) => reveals.add(x));
  }
  return { evidence, reveals: [...reveals].sort() as EntityId[], notes: evidence.length ? [] : [{ code: "no_records" as const }] };
}

const contains = (have: unknown, want: string | undefined) => want === undefined || (typeof have === "string" && have.toLowerCase().includes(want.toLowerCase()));

const registrationLookup: Resolver = (input, world) => {
  const q = RegistrationQuery.parse(input.query ?? {});
  const pattern = q.plate ? platePattern(q.plate) : undefined;
  const matches = [...registrations(world, input.requestedAt).values()].filter((e) => {
    const veh = world.entity(e.actors[0]!);
    if (!veh) return false;
    const plate = str(veh.attrs[VEHICLE_ATTR.plate]);
    if (pattern && (!plate || !plateMatches(pattern, plate))) return false;
    if (q.state !== undefined && veh.attrs[VEHICLE_ATTR.plateState] !== q.state) return false;
    if (q.bodyType !== undefined && veh.attrs[VEHICLE_ATTR.bodyType] !== q.bodyType) return false;
    return contains(veh.attrs[VEHICLE_ATTR.color], q.color) && contains(veh.attrs[VEHICLE_ATTR.make], q.make);
  });
  return lookupResult(world, matches);
};

/** Vehicles registered to the target, or listing the target as a driver. */
const vehiclesByOwner: Resolver = (input, world) => {
  const who = input.target;
  if (!who) return { evidence: [], reveals: [] };
  return lookupResult(world, [...registrations(world, input.requestedAt).values()].filter((e) => e.actors.slice(1).includes(who.id as EntityId)));
};

/** One registration event per `registered_to` link (plus its listed drivers), unless the case authored one for that vehicle. */
function bakeRegistrations(ctx: BakeEventsContext): { events: WorldEvent[]; origin: Map<string, string> } {
  const authored = new Set(ctx.events.filter((e) => e.type === "vehicle_registration").map((e) => e.actors[0]));
  const events: WorldEvent[] = [];
  const origin = new Map<string, string>();
  const vehicles = [...ctx.entities.values()].filter((e) => e.kind === "vehicle").sort((a, b) => cmpStr(a.id, b.id));
  for (const v of vehicles) {
    if (authored.has(v.id as EntityId)) continue;
    const link = v.links.find((l) => l.rel === REGISTERED_TO);
    if (!link) continue;
    const p = parseId(v.id)!;
    const id = `${ctx.namespace}:evt.gen.registration.${p.namespace.replace(/-/g, "_")}.${p.slug}` as EvtId;
    const since = v.attrs[VEHICLE_ATTR.registeredSince];
    events.push({
      id,
      t: ctx.town.timeFor(v.id, typeof since === "number" ? since : ctx.rules.registration.defaultSince),
      type: "vehicle_registration",
      actors: [v.id as EntityId, link.to, ...v.links.filter((l) => l.rel === LISTED_DRIVER).map((l) => l.to).sort(cmpStr)],
      payload: {},
      tags: ["background"],
      facts: [],
      conveys: [],
    });
    origin.set(id, v.id);
  }
  return { events, origin };
}

const plateField = { name: "plate", label: "Plate", kind: "text" as const, takes: "plate" as const, hint: "? = one unknown character, * = any run (e.g. AB?-12*)" };
const stateField = { name: "state", label: "State", kind: "select" as const, optional: true, options: [...US_STATES] };

export const VEHICLES_SUBSYSTEM: SubsystemDef = {
  id: VEHICLES,
  label: "Vehicles",
  desk: "vehicles",
  vocabulary: VEHICLES_VOCABULARY,
  resolvers: {
    plate_reader_pull: pullPlateReads,
    plate_reader_search: searchPlateReads,
    registration_lookup: registrationLookup,
    registration_by_owner: vehiclesByOwner,
  },
  queries: {
    plate: { schema: PlateQuery, fields: () => [{ ...plateField, optional: false }, stateField] },
    registration: {
      schema: RegistrationQuery,
      fields: ({ rules }) => [
        { ...plateField, optional: true },
        stateField,
        { name: "bodyType", label: "Body type", kind: "select", optional: true, options: (rules.background.vehicles?.bodyTypes ?? []).map((b) => b.value) },
        { name: "color", label: "Color", kind: "text", optional: true },
        { name: "make", label: "Make", kind: "text", optional: true },
      ],
    },
  },
  personChecks: { registration_by_owner: ["vehicles"] },
  evidence: {
    read: {
      label: "Plate read",
      data: PlateRead,
      columns: [
        { key: "plate", label: "Plate", format: "plate", qualifier: "state" },
        { key: "state", label: "State", format: "enum" },
        { key: "direction", label: "Direction", format: "enum" },
      ],
    },
    registration: {
      label: "Vehicle registration",
      reference: true,
      data: Registration,
      columns: [
        { key: "plate", label: "Plate", format: "plate", qualifier: "state" },
        { key: "state", label: "State", format: "enum" },
        { key: "color", label: "Color", format: "text" },
        { key: "bodyType", label: "Body", format: "enum" },
        { key: "make", label: "Make", format: "text" },
        { key: "owner", label: "Registered owner", format: "entity" },
        { key: "listedDrivers", label: "Listed drivers", format: "entity" },
        { key: "since", label: "Since", format: "time" },
      ],
      about: [
        { subject: "owner", fields: { vehicles: { columns: ["color", "make", "bodyType", "plate", "state"], join: " " } } },
        { subject: "listedDrivers", fields: { vehicles: { columns: ["color", "make", "bodyType", "plate", "state"], join: " ", note: "listed driver" } } },
      ],
    },
    gap: GAP_SPEC,
  },
  checkEntity(e, _rules, err) {
    if (e.kind === "source" && e.attrs["sourceType"] === PLATE_READER && coveredLocations(e).size === 0) {
      err(["links"], `A plate reader needs at least one "covers" link to a place`);
    }
    if (e.kind === "vehicle" && e.links.filter((l) => l.rel === REGISTERED_TO).length > 1) {
      err(["links"], "A vehicle has one registered owner");
    }
  },
  checkCase(entities, _rules, err) {
    const registries = entities.filter((e) => e.kind === "source" && e.attrs["sourceType"] === VEHICLE_REGISTRY);
    const registered = entities.find((e) => e.kind === "vehicle" && e.links.some((l) => l.rel === REGISTERED_TO));
    for (const extra of registries.slice(1)) {
      err(extra.id, ["attrs", "sourceType"], `There is already a vehicle registry (${registries[0]!.id}): a case has exactly one`);
    }
    if (registered && registries.length === 0) {
      err(registered.id, ["links"], `Vehicles are registered, but there is no vehicle registry: add a source with "sourceType": "${VEHICLE_REGISTRY}" (in the case or its setting)`);
    }
  },
  checkProvenance(i) {
    if (i.view.subtype === "registration") {
      const problems = i.events.every((e) => e.type === "vehicle_registration") ? [] : ["a registration record must derive from vehicle_registration events"];
      const src = i.baked.entities.get(i.view.source);
      if (src?.attrs["sourceType"] !== VEHICLE_REGISTRY) problems.push(`a registration record's source must be the vehicle registry, not ${i.view.source}`);
      return problems;
    }
    return checkSourceProvenance(i, (e) => e.type === "vehicle_pass");
  },
  bakeEvents: bakeRegistrations,
};
