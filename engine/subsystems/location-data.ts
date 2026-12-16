import { z } from "zod";
import { PhoneLife, towerMap, type Stay } from "../generators/phone-life";
import type { WorldEvent } from "../model/event";
import type { EntityId, EvtId, SubsystemId } from "../model/ids";
import type { ResultNote } from "../model/state";
import { GameTime } from "../model/time";
import type { EvidenceDraft, Resolver, ResolverWorld } from "../runtime/resolvers";
import { checkOneSource, relevanceOf, sourceOfType } from "./common";
import { LIVES_AT, OUT_OF_AREA, PART_OF, PRIVATE } from "./core.vocab";
import { CELL_TOWER, LOCATION_DATA, LOCATION_VOCABULARY, SERVED_BY } from "./location-data.vocab";
import { carrierProblems, heldWindow, numberOf, storyLog } from "./phone";
import { CARRIER, RETENTION } from "./phone.vocab";
import type { SubsystemDef } from "./types";

/**
 * Location data (DESIGN §6.2): where phones were, as the cell towers know it. A tower covers an
 * area with several places in it, and that area is all any of these records say.
 *
 * - Ping: the area a phone is in now. One that is off, or on the road between towers, gives the
 *   area it was last in and when.
 * - Past locations: each stay of a phone in an area, over a window.
 * - Tower dump: every phone that was in one tower's area during a window, as numbers.
 *
 * A phone is where the events it is an actor in put it, and otherwise has an ordinary day
 * (generators/phone-life.ts). Nothing is ever inferred from whose phone it is. The player learns of
 * the area's public places; a home or a hideout there (`private`) is never mentioned.
 */

const Location = z.strictObject({ phone: z.string(), area: z.string(), until: GameTime });
const Ping = z.strictObject({ phone: z.string(), area: z.string(), state: z.enum(["on", "off"]) });

/** How far back a ping looks for a phone that is off. */
const LOOK_BACK = 30 * 1440;

/** A tower and the public places in its area: what the player learns exists. */
function areaKnown(world: ResolverWorld, areas: Iterable<string>): EntityId[] {
  const wanted = new Set(areas);
  const hidden = (id: string): boolean => {
    const e = world.entity(id);
    return e?.attrs[PRIVATE] === true || (e?.links.some((l) => l.rel === PART_OF && hidden(l.to)) ?? false);
  };
  const places = [...PhoneLife.of(world.baked).towerOf].filter(([place, tower]) => wanted.has(tower) && !hidden(place)).map(([place]) => place);
  return [...wanted, ...places].sort() as EntityId[];
}

const madeHere = (stays: readonly Stay[], world: ResolverWorld): WorldEvent[] => {
  const logged = new Set(world.events().map((e) => e.id));
  return stays.flatMap((s) => s.events).filter((e) => !logged.has(e.id));
};

function stayDraft(world: ResolverWorld, carrier: string, phone: string, subtype: string, s: Stay, eventTime: number, rest: Record<string, number | string>): EvidenceDraft {
  return {
    view: {
      category: LOCATION_DATA as SubsystemId,
      subtype,
      source: carrier as EntityId,
      eventTime,
      characters: [],
      locations: [],
      data: { phone: numberOf(world, phone), area: s.area, ...rest },
      reliability: world.baked.worldRules.reliability[LOCATION_DATA] ?? 0.9,
    },
    derivedFrom: s.events.map((e) => e.id) as EvtId[],
    relevance: relevanceOf(s.events),
    identifies: [phone as EntityId],
    // It shows that the phone was in the area, not what else happened there: only facts an author
    // put on the signal itself (a `cell_ping`, a phone left lying somewhere) are supported.
    supports: [...new Set(s.events.filter((e) => world.baked.vocabulary.ownerOf(e.type) === LOCATION_DATA).flatMap((e) => e.facts))],
  };
}

const ping: Resolver = (input, world) => {
  const phone = input.target;
  const carrier = sourceOfType(world.baked.entities.values(), CARRIER);
  if (!phone || !carrier) return { evidence: [], reveals: [] };
  const story = storyLog(world);
  const off = story.offSpans(phone.id).find((s) => s.from <= input.now && input.now < s.to);
  const until = off ? off.from : input.now;
  const last = PhoneLife.of(world.baked).stays(phone.id, until - LOOK_BACK, until, story).at(-1);
  if (!last) return { evidence: [], reveals: [carrier.id as EntityId], notes: [{ code: "no_records" }] };
  return {
    evidence: [stayDraft(world, carrier.id, phone.id, "ping", last, last.to, { state: off ? "off" : "on" })],
    reveals: [carrier.id as EntityId, ...areaKnown(world, [last.area])],
    background: madeHere([last], world),
  };
};

const locationHistory: Resolver = (input, world) => {
  const phone = input.target;
  const carrier = sourceOfType(world.baked.entities.values(), CARRIER);
  if (!phone || !carrier || !input.window) return { evidence: [], reveals: [] };
  const kept = heldWindow(world, carrier, RETENTION.locations, input);
  const notes: ResultNote[] = kept.note ? [kept.note] : [];
  const stays = PhoneLife.of(world.baked).stays(phone.id, kept.from, kept.to, storyLog(world));
  if (stays.length === 0 && notes.length === 0) notes.push({ code: "no_records" });
  return {
    evidence: stays.map((s) => stayDraft(world, carrier.id, phone.id, "stay", s, s.from, { until: s.to })),
    reveals: [carrier.id as EntityId, ...areaKnown(world, stays.map((s) => s.area))],
    notes,
    background: madeHere(stays, world),
  };
};

const towerDump: Resolver = (input, world) => {
  const tower = input.target;
  const carrier = sourceOfType(world.baked.entities.values(), CARRIER);
  if (!tower || !carrier || !input.window) return { evidence: [], reveals: [] };
  const kept = heldWindow(world, carrier, RETENTION.locations, input);
  const notes: ResultNote[] = kept.note ? [kept.note] : [];
  const life = PhoneLife.of(world.baked);
  const story = storyLog(world);
  const max = world.baked.worldRules.phones.maxDump;
  const found: { phone: string; stay: Stay }[] = [];
  for (const phone of life.allPhones()) {
    for (const stay of life.stays(phone, kept.from, kept.to, story)) if (stay.area === tower.id) found.push({ phone, stay });
    // Counting on would take long and change nothing: the window has to be narrower.
    if (found.length > max) return { evidence: [], reveals: [], notes: [{ code: "too_many_matches", count: found.length, limit: max }] };
  }
  found.sort((a, b) => a.stay.from - b.stay.from || (numberOf(world, a.phone) < numberOf(world, b.phone) ? -1 : 1));
  if (found.length === 0 && notes.length === 0) notes.push({ code: "no_records" });
  return {
    evidence: found.map((f) => stayDraft(world, carrier.id, f.phone, "tower", f.stay, f.stay.from, { until: f.stay.to })),
    reveals: [carrier.id as EntityId, ...areaKnown(world, [tower.id])],
    notes,
    background: madeHere(found.map((f) => f.stay), world),
  };
};

const stayColumns = [
  { key: "phone", label: "Phone", format: "phone", showOwner: true },
  { key: "area", label: "Area", format: "entity" },
  { key: "until", label: "Until", format: "time" },
] as const;

export const LOCATION_SUBSYSTEM: SubsystemDef = {
  id: LOCATION_DATA,
  label: "Location data",
  desk: "phones",
  vocabulary: LOCATION_VOCABULARY,
  resolvers: { phone_ping: ping, phone_locations: locationHistory, tower_dump: towerDump },
  evidence: {
    ping: { label: "Phone ping", data: Ping, columns: [...stayColumns.slice(0, 2), { key: "state", label: "Phone is", format: "enum" }] },
    stay: { label: "Phone location", data: Location, columns: [...stayColumns] },
    tower: { label: "Phone in a tower dump", data: Location, columns: [...stayColumns] },
  },
  checkCase(entities, _rules, err) {
    checkOneSource(entities, CARRIER, "phone company", err);
    const towers = towerMap(entities);
    const kinds = new Map<string, unknown>();
    for (const e of entities) kinds.set(e.id, e.kind === "source" ? e.attrs["sourceType"] : e.kind);
    for (const e of entities) {
      for (const l of e.links) {
        if (l.rel === SERVED_BY && kinds.get(l.to) !== CELL_TOWER) err(e.id, ["links"], `"served_by" must name a cell tower; ${l.to} isn't one`);
        if (l.rel === LIVES_AT && kinds.get(l.to) !== "location" && kinds.get(l.to) !== CELL_TOWER) err(e.id, ["links"], `"lives_at" must name a place or a cell tower; ${l.to} is neither`);
      }
      if (e.kind === "location" && !towers.has(e.id) && e.attrs[OUT_OF_AREA] !== true) err(e.id, ["links"], `Location data needs to know which cell tower serves this place: add a "served_by" link here, or on the place it is part of (or "${OUT_OF_AREA}": true, if it is far from them all)`);
      if (e.kind === "source" && e.attrs["sourceType"] === CELL_TOWER && typeof e.attrs["name"] !== "string") err(e.id, ["attrs"], `A cell tower needs a name: the area it covers ("Bus depot area")`);
    }
  },
  checkProvenance(i) {
    const phones = i.hidden.identifies;
    const out = i.events.filter((e) => !phones.some((p) => e.actors.includes(p))).map((e) => `${e.id} doesn't involve ${phones.join(", ")}`);
    const towers = towerMap(i.baked.entities.values());
    for (const e of i.events) {
      const areas = [e.payload["area"], ...[e.location, e.payload["from"]].map((l) => (typeof l === "string" ? towers.get(l) : undefined))];
      if (!areas.includes(i.view.data["area"] as string)) out.push(`${e.id} is not in the area of ${String(i.view.data["area"])}`);
    }
    const w = i.request?.window;
    if (w && i.view.eventTime !== undefined && (i.view.eventTime < w.from || i.view.eventTime > w.to)) out.push("it is outside the requested window");
    return [...out, ...carrierProblems(i, RETENTION.locations)];
  },
};
