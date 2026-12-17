import { z } from "zod";
import { PhoneLife } from "../generators/phone-life";
import type { Character } from "../model/character";
import { deathsIn } from "../model/death";
import type { Entity } from "../model/entity";
import type { WorldEvent } from "../model/event";
import type { CharId, EntityId, EvtId, FactId, LocId, SubsystemId } from "../model/ids";
import { actionEventId, type EvidenceDraft, type Resolver, type ResolverInput, type ResolverOutput, type ResolverWorld } from "../runtime/resolvers";
import { cmpStr, relevanceOf } from "./common";
import { LIVES_AT } from "./core.vocab";
import { storyLog } from "./phone";
import { CAME_FROM, CONDITION, CONTENTS, INSIDE, NEEDS_SEARCH, PHYSICAL, PHYSICAL_VOCABULARY, POLICE_ACT, SAMPLE_RESOLVER, SCENE } from "./physical.vocab";
import { nestedPlaces } from "./places";
import type { SubsystemDef } from "./types";

/**
 * Physical evidence (DESIGN §6.2): going into places, searching them and vehicles, taking things
 * and samples, and what the lab makes of them.
 *
 * - Going in shows who is there, what lies in plain view, and what happened there as far as it left
 *   signs (`payload.scene` of the log's events at that place).
 * - A search also turns up what nobody notices (`needsSearch`, or `inside` a vehicle), and takes
 *   every object and phone it finds.
 * - The lab compares a trace with a sample or a thing the police hold. It knows where the trace came
 *   from (`came_from`), so it is never wrong; it can also tell that two people are close family.
 *
 * Every record derives from the logged police work (`happens`) and from the events it shows.
 */

type Thing = Entity | Character;

const Scene = z.strictObject({ place: z.string(), signs: z.string() });
const PersonThere = z.strictObject({ person: z.string(), place: z.string() });
const Item = z.strictObject({ item: z.string(), place: z.string(), inside: z.string().nullable(), condition: z.string().nullable(), contents: z.string().nullable() });
const Sample = z.strictObject({ of: z.string() });
export const COMPARISONS = ["match", "close_relative", "no_match"] as const;
const Comparison = z.strictObject({ item: z.string(), against: z.string(), result: z.enum(COMPARISONS) });

const NOTHING: ResolverOutput = { evidence: [], reveals: [] };
const text = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v : null);

/** A thing that can be picked up. */
const isItem = (e: Thing) => e.kind === "object" || e.kind === "phone";
/** In a vehicle, or so small or hidden that only a search finds it. */
export const isHidden = (e: Thing) => e.attrs[NEEDS_SEARCH] === true || e.links.some((l) => l.rel === INSIDE);
const byId = (a: { id: string }, b: { id: string }) => cmpStr(a.id, b.id);

/** The things at a place now that the police don't hold yet. One `inside` a vehicle is wherever that is, so it isn't listed. */
export function itemsAt(input: Pick<ResolverInput, "held">, world: ResolverWorld, loc: string): Thing[] {
  return [...world.baked.entities.values()].filter((e) => (isItem(e) || e.kind === "vehicle") && !e.links.some((l) => l.rel === INSIDE) && world.entityLocation(e.id) === loc && !input.held.has(e.id)).sort(byId);
}

function draft(input: ResolverInput, world: ResolverWorld, subtype: string, source: string, d: Pick<EvidenceDraft["view"], "characters" | "locations" | "data">, from: readonly WorldEvent[], supports: readonly FactId[], identifies: readonly string[], certainty: "physical" | "lab" = "physical"): EvidenceDraft {
  return {
    view: { category: PHYSICAL as SubsystemId, subtype, source: source as EntityId, eventTime: input.now, reliability: world.baked.worldRules.reliability[certainty] ?? 0.98, ...d },
    derivedFrom: [actionEventId(world, input.seq), ...from.map((e) => e.id as EvtId)],
    relevance: relevanceOf(from),
    identifies: [...identifies] as EntityId[],
    supports: [...new Set(supports)],
  };
}

const factsOf = (events: readonly WorldEvent[]) => events.flatMap((e) => e.facts);

/** The signs past events left at a place. Records the player already has on the same footing aren't made twice. */
function scenes(input: ResolverInput, world: ResolverWorld, loc: string): EvidenceDraft[] {
  return world
    .events()
    .filter((e) => e.location === loc && text(e.payload[SCENE]) !== null && !input.already("scene", e.id))
    .map((e) => draft(input, world, "scene", loc, { characters: [], locations: [loc as LocId], data: { place: loc, signs: String(e.payload[SCENE]) } }, [e], e.facts, []));
}

/** Whoever is at a place now: where the world has them, or at home, as for a canvass. */
function people(input: ResolverInput, world: ResolverWorld, loc: string): { found: CharId[]; records: EvidenceDraft[] } {
  const events = world.events();
  const elsewhere = (who: string) =>
    events.some((e) => e.actors.includes(who as EntityId) && e.location !== undefined && e.location !== loc && e.t <= input.now && (e.tEnd ?? e.t) > input.now && world.baked.vocabulary.presence(e.type) !== "remote");
  const life = PhoneLife.of(world.baked);
  const story = storyLog(world);
  const dead = deathsIn(events);
  const atHome = (e: Thing) => {
    const reach = input.reachable(e.id as CharId);
    return world.entityLocation(e.id) === undefined && e.links.some((l) => l.rel === LIVES_AT && l.to === loc) && reach === "yes" && (dead.get(e.id) ?? input.now) >= input.now && life.atHome(e.id, input.now, story) !== false;
  };
  const isThere = (e: Thing) => (world.entityLocation(e.id) === loc && input.reachable(e.id as CharId) !== "custody") || atHome(e);
  const there = [...world.baked.entities.values()].filter((e) => e.kind === "character" && isThere(e) && !elsewhere(e.id)).sort(byId);
  const records = there.map((ch) => {
    const how = atHome(ch) ? [] : events.filter((e) => e.location === loc && e.actors.includes(ch.id as EntityId) && e.facts.length > 0).slice(-1);
    return draft(input, world, "person", loc, { characters: [ch.id as CharId], locations: [loc as LocId], data: { person: ch.id, place: loc } }, how, factsOf(how), [ch.id]);
  });
  return { found: there.map((c) => c.id as CharId), records };
}

/** What an event's `condition` and `contents` are about: its objects, or a phone if there are none (people carry theirs everywhere). */
function isAboutThing(world: ResolverWorld, e: WorldEvent, thing: Thing): boolean {
  if (!e.actors.includes(thing.id as EntityId)) return false;
  return thing.kind === "object" || !e.actors.some((a) => world.entity(a)?.kind === "object");
}

/** A thing the police now have, with the state it was found in and, for a document, what it says. */
function itemRecord(input: ResolverInput, world: ResolverWorld, e: Thing, loc: string): EvidenceDraft {
  const about = world.events().filter((x) => isAboutThing(world, x, e) && (text(x.payload[CONDITION]) !== null || text(x.payload[CONTENTS]) !== null));
  const last = (key: string) => about.map((x) => text(x.payload[key])).filter((t) => t !== null).at(-1) ?? null;
  const inside = e.links.find((l) => l.rel === INSIDE)?.to ?? null;
  return draft(input, world, "item", inside ?? loc, { characters: [], locations: [loc as LocId], data: { item: e.id, place: loc, inside, condition: last(CONDITION), contents: last(CONTENTS) } }, about, factsOf(about), [e.id]);
}

const happened = (type: string, actors: readonly string[], location?: string): NonNullable<ResolverOutput["happens"]>[number] => ({ type, actors: [...actors] as EntityId[], payload: {}, ...(location ? { location: location as LocId } : {}) });

/** Going into a place, and, with `search`, through everything in it. */
function goIn(input: ResolverInput, world: ResolverWorld, search: boolean): ResolverOutput {
  const loc = input.target?.id;
  if (!loc) return NOTHING;
  const at = itemsAt(input, world, loc);
  const seen = at.filter((e) => search || !isHidden(e));
  const taken = search ? seen.filter(isItem) : [];
  const { found, records } = people(input, world, loc);
  const evidence = [...records, ...scenes(input, world, loc), ...taken.map((e) => itemRecord(input, world, e, loc))];
  const places = [...nestedPlaces(world.baked.entities.values(), loc)].filter((p) => p !== loc);
  return {
    evidence,
    reveals: [...new Set<string>([loc, ...places, ...found, ...seen.map((e) => e.id)])].sort() as EntityId[],
    locates: seen.map((e) => ({ entity: e.id as EntityId, location: loc as LocId })),
    finds: found,
    takes: taken.map((e) => e.id as EntityId),
    happens: [happened(search ? POLICE_ACT.searched : POLICE_ACT.entered, [], loc)],
    ...(evidence.length === 0 && !seen.some(isItem) ? { notes: [{ code: "nothing_found" as const }] } : {}),
  };
}

const enterPlace: Resolver = (input, world) => goIn(input, world, false);
const searchPlace: Resolver = (input, world) => goIn(input, world, true);

const searchVehicle: Resolver = (input, world) => {
  const car = input.target;
  const loc = car && world.entityLocation(car.id);
  if (!car || !loc) return NOTHING;
  const inside = [...world.baked.entities.values()].filter((e) => e.links.some((l) => l.rel === INSIDE && l.to === car.id) && !input.held.has(e.id)).sort(byId);
  return {
    evidence: inside.map((e) => itemRecord(input, world, e, loc)),
    reveals: inside.map((e) => e.id as EntityId),
    takes: inside.map((e) => e.id as EntityId),
    happens: [happened(POLICE_ACT.searched, [car.id], loc)],
    ...(inside.length === 0 ? { notes: [{ code: "nothing_found" as const }] } : {}),
  };
};

const collectItem: Resolver = (input, world) => {
  const item = input.target;
  const loc = item && world.entityLocation(item.id);
  if (!item || !loc) return NOTHING;
  return { evidence: [itemRecord(input, world, item, loc)], reveals: [loc as EntityId], takes: [item.id as EntityId], happens: [happened(POLICE_ACT.collected, [item.id], loc)] };
};

// ---------- The lab ----------

const referenceSample: Resolver = (input, world) => {
  const of = input.target;
  if (!of) return NOTHING;
  const characters = of.kind === "character" ? [of.id as CharId] : [];
  return {
    evidence: [draft(input, world, "sample", of.id, { characters, locations: [], data: { of: of.id } }, [], [], [of.id])],
    reveals: [],
    takes: [of.id as EntityId],
    happens: [happened(POLICE_ACT.sampled, [of.id])],
  };
};

const originOf = (e: Thing) => e.links.find((l) => l.rel === CAME_FROM)?.to;
/** Family a lab can tell: parent and child, or siblings. */
const CLOSE_FAMILY: ReadonlySet<string> = new Set(["parent", "child", "sibling"]);

function closeFamily(world: Pick<ResolverWorld, "baked" | "entity">, a: string, b: string): boolean {
  const says = (x: string, y: string) => world.entity(x)?.links.some((l) => l.to === y && CLOSE_FAMILY.has(world.baked.vocabulary.link(l.rel)?.relation?.forward ?? "")) ?? false;
  return says(a, b) || says(b, a);
}

const compare: Resolver = (input, world) => {
  const [item, against] = [input.target, input.against];
  if (!item || !against) return NOTHING;
  const origin = originOf(item);
  const result = origin === against.id ? "match" : origin !== undefined && closeFamily(world, origin, against.id) ? "close_relative" : "no_match";
  // What the trace was left by: the events it took part in. They are what a match is proof of.
  const left = result === "no_match" ? [] : world.events().filter((e) => e.actors.includes(item.id as EntityId) && e.facts.length > 0);
  const characters = against.kind === "character" ? [against.id as CharId] : [];
  return {
    evidence: [draft(input, world, "comparison", item.id, { characters, locations: [], data: { item: item.id, against: against.id, result } }, left, factsOf(left), [item.id, ...(result === "no_match" ? [] : [against.id])], "lab")],
    reveals: [],
    happens: [happened(POLICE_ACT.compared, [item.id, against.id])],
  };
};

/** Anyone can see what kind of thing a trace comes from: blood from a person, a piece of a phone from a phone. */
export function comparable(entities: ReadonlyMap<string, Thing>, item: Thing, against: Thing): boolean {
  const origin = originOf(item);
  return origin !== undefined && entities.get(origin)?.kind === against.kind;
}

const PLACE = { key: "place", label: "Place", format: "entity" } as const;

export const PHYSICAL_SUBSYSTEM: SubsystemDef = {
  id: PHYSICAL,
  label: "Searches and physical evidence",
  desk: "field",
  vocabulary: PHYSICAL_VOCABULARY,
  resolvers: { enter_place: enterPlace, search_place: searchPlace, search_vehicle: searchVehicle, collect_item: collectItem, [SAMPLE_RESOLVER]: referenceSample, lab_compare: compare },
  pairs: { lab_compare: comparable },
  evidence: {
    scene: { label: "Signs at a scene", data: Scene, columns: [PLACE, { key: "signs", label: "What it looks like", format: "text" }] },
    person: { label: "Person found", data: PersonThere, columns: [{ key: "person", label: "Person", format: "entity" }, PLACE] },
    item: {
      label: "Item collected",
      data: Item,
      columns: [
        { key: "item", label: "Item", format: "entity" },
        PLACE,
        { key: "inside", label: "Inside", format: "entity" },
        { key: "condition", label: "As found", format: "text" },
        { key: "contents", label: "What it says", format: "text" },
      ],
    },
    sample: { label: "Reference sample", reference: true, data: Sample, columns: [{ key: "of", label: "Taken from", format: "entity" }] },
    comparison: {
      label: "Lab comparison",
      data: Comparison,
      columns: [
        { key: "item", label: "Item", format: "entity" },
        { key: "against", label: "Compared with", format: "entity" },
        { key: "result", label: "Result", format: "enum" },
      ],
    },
  },
  checkEntity(e, _rules, err) {
    if (e.attrs[NEEDS_SEARCH] === true && e.initialLocation === undefined && !e.links.some((l) => l.rel === INSIDE)) err(["attrs", NEEDS_SEARCH], "A search can only turn this up somewhere: give it an initialLocation");
  },
  checkProvenance(i) {
    const out: string[] = [];
    const acts = i.events.filter((e) => (Object.values(POLICE_ACT) as string[]).includes(e.type));
    if (acts.length !== 1) out.push("derives from no police work, or more than one piece of it");
    const { data, subtype } = i.view;
    for (const e of i.events) {
      if (acts.includes(e)) continue;
      if (subtype === "scene" && e.location !== data["place"]) out.push(`${e.id} didn't happen at ${String(data["place"])}`);
      const shown = data["person"] ?? data["item"];
      if (subtype !== "scene" && !e.actors.includes(shown as EntityId)) out.push(`${e.id} has nothing to do with ${String(shown)}`);
    }
    return out;
  },
};
