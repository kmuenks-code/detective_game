import { z } from "zod";
import type { Character } from "../model/character";
import type { Entity } from "../model/entity";
import type { WorldEvent } from "../model/event";
import type { CharId, EntityId, EvtId, LocId, SubsystemId } from "../model/ids";
import type { Weather } from "../model/manifest";
import { Rng } from "../rng/rng";
import { actionEventId, type EvidenceDraft, type Resolver } from "../runtime/resolvers";
import { cmpStr, relevanceOf } from "./common";
import { PART_OF } from "./core.vocab";
import { INSIDE } from "./physical.vocab";
import { AREA_SEARCH, SEARCH_OPS, SEARCH_OPS_VOCABULARY, TERRAIN } from "./search-ops.vocab";
import type { SubsystemDef } from "./types";

/**
 * Search operations (DESIGN §6.2): sending units over a stretch of country for some hours. What they
 * find is only what is there: buildings, things, people out in the open. For each thing there, each
 * hour a kind of unit spends in an area is one fixed draw from the case's seed. So asking again never
 * changes an answer, more hours add to the earlier ones, another kind of unit gets its own draws,
 * and nothing else the player does matters. Finding nothing never rules an area out.
 */

type Thing = Entity | Character;

const AreaSearch = z.strictObject({ area: z.string(), unit: z.string(), hours: z.number().int(), weather: z.string().nullable(), found: z.array(z.string()), note: z.string().nullable() });
export const USED = ["lately", "not_lately"] as const;
const Building = z.strictObject({ building: z.string(), area: z.string(), used: z.enum(USED) });

/** The weather at a moment, if the case says. */
export const weatherAt = (weather: readonly Weather[], t: number): string | undefined => weather.filter((w) => w.from <= t).at(-1)?.is;

const SearchQuery = z.strictObject({ unit: z.string().min(1), hours: z.string().regex(/^\d+$/) });

const searchArea: Resolver = (input, world) => {
  const area = input.target;
  if (!area) return { evidence: [], reveals: [] };
  const { unit, hours: h } = SearchQuery.parse(input.query);
  const hours = Number(h);
  const { baked } = world;
  const rules = baked.worldRules.search;
  const base = rules.chance[String(area.attrs[TERRAIN])]?.[unit] ?? 0;
  const events = world.events();
  // Hours this kind of unit has already spent here.
  const before = events.filter((e) => e.type === AREA_SEARCH && e.location === area.id && e.payload["unit"] === unit).reduce((n, e) => n + Number(e.payload["hours"]), 0);
  const rng = new Rng(baked.bake.seed).fork("search_ops");
  const finds = (id: string) => {
    for (let i = 0; i < hours; i++) {
      const weather = weatherAt(baked.manifest.weather, input.requestedAt + i * 60);
      const p = base * (weather === undefined ? 1 : (rules.weather[weather]?.[unit] ?? 1));
      if (rng.fork(`${area.id}:${unit}:${before + i}:${id}`).next() < p) return true;
    }
    return false;
  };
  const there = (e: Thing) => (e.kind === "location" ? e.links.some((l) => l.rel === PART_OF && l.to === area.id) : ["object", "phone", "vehicle", "character"].includes(e.kind) && world.entityLocation(e.id) === area.id && !input.held.has(e.id) && !e.links.some((l) => l.rel === INSIDE));
  const found = [...baked.entities.values()].filter(there).filter((e) => finds(e.id)).sort((a, b) => cmpStr(a.id, b.id));

  const act = actionEventId(world, input.seq);
  const view = (subtype: string, locations: string[], characters: string[], data: EvidenceDraft["view"]["data"]): EvidenceDraft["view"] => ({
    category: SEARCH_OPS as SubsystemId,
    subtype,
    source: area.id as EntityId,
    eventTime: input.now,
    characters: characters as CharId[],
    locations: locations as LocId[],
    data,
    reliability: baked.worldRules.reliability[SEARCH_OPS] ?? 0.95,
  });
  const people = found.filter((e) => e.kind === "character").map((e) => e.id);
  const buildings = found.filter((e) => e.kind === "location");
  const weather = weatherAt(baked.manifest.weather, input.requestedAt) ?? null;
  const report: EvidenceDraft = {
    view: view("area", [area.id], people, { area: area.id, unit, hours, weather, found: found.map((e) => e.id), note: found.length === 0 ? "Nothing found. That doesn't rule the area out." : null }),
    derivedFrom: [act],
    relevance: "background",
    identifies: found.map((e) => e.id as EntityId),
    supports: [],
  };
  const used = buildings.map((b): EvidenceDraft => {
    const lately = events.filter((e): e is WorldEvent => e.location === b.id && e.t <= input.requestedAt && (e.tEnd ?? e.t) >= input.now - rules.recentMinutes && baked.vocabulary.presence(e.type) !== "remote" && e.actors.some((a) => world.entity(a)?.kind === "character")).slice(-3);
    return {
      view: view("building", [b.id, area.id], [], { building: b.id, area: area.id, used: lately.length > 0 ? "lately" : "not_lately" }),
      derivedFrom: [act, ...lately.map((e) => e.id as EvtId)],
      relevance: relevanceOf(lately),
      identifies: [b.id as EntityId],
      supports: [],
    };
  });
  return {
    evidence: [report, ...used],
    reveals: found.map((e) => e.id as EntityId),
    locates: found.filter((e) => e.kind !== "location" && e.kind !== "character").map((e) => ({ entity: e.id as EntityId, location: area.id as LocId })),
    finds: people as CharId[],
    happens: [{ type: AREA_SEARCH, actors: [], location: area.id as LocId, payload: { unit, hours } }],
    notes: found.length === 0 ? [{ code: "search_empty" }] : [],
  };
};

export const SEARCH_OPS_SUBSYSTEM: SubsystemDef = {
  id: SEARCH_OPS,
  label: "Search operations",
  desk: "field",
  vocabulary: SEARCH_OPS_VOCABULARY,
  resolvers: { area_search: searchArea },
  queries: {
    search_units: {
      schema: SearchQuery,
      fields: ({ rules, weather }) => [
        { name: "unit", label: "Unit", kind: "select", optional: false, options: Object.keys(rules.search.units), ...(weather === undefined ? {} : { hint: `Weather now: ${weather.replace(/_/g, " ")}` }) },
        { name: "hours", label: "Hours", kind: "select", optional: false, options: rules.search.hours.map(String) },
      ],
      minutes: (q) => Number(q["hours"]) * 60,
      problems: (q, { rules, under }) => {
        const unit = String(q["unit"]);
        const out = under.filter((u) => u.query["unit"] === unit).length;
        return out >= (rules.search.units[unit] ?? 0) ? [`Every unit of this kind (${unit.replace(/_/g, " ")}) is out searching. Wait for one to come back.`] : [];
      },
    },
  },
  evidence: {
    area: {
      label: "Area searched",
      data: AreaSearch,
      columns: [
        { key: "area", label: "Area", format: "entity" },
        { key: "unit", label: "Unit", format: "enum" },
        { key: "hours", label: "Hours", format: "number" },
        { key: "weather", label: "Weather", format: "enum" },
        { key: "found", label: "Found", format: "entity" },
        { key: "note", label: "Note", format: "text" },
      ],
    },
    building: {
      label: "Building found",
      data: Building,
      columns: [
        { key: "building", label: "Building", format: "entity" },
        { key: "area", label: "Area", format: "entity" },
        { key: "used", label: "In use", format: "enum" },
      ],
    },
  },
  checkEntity(e, rules, err) {
    const terrain = e.attrs[TERRAIN];
    if (typeof terrain === "string" && !Object.hasOwn(rules.search.chance, terrain)) err(["attrs", TERRAIN], `World rules have no search.chance for "${terrain}" (known: ${Object.keys(rules.search.chance).join(", ")})`);
  },
  checkProvenance(i) {
    const out: string[] = [];
    if (i.events.filter((e) => e.type === AREA_SEARCH && e.location === i.view.source).length !== 1) out.push(`derives from no search of ${i.view.source}`);
    for (const e of i.events) if (e.type !== AREA_SEARCH && e.location !== i.view.data["building"]) out.push(`${e.id} didn't happen at ${String(i.view.data["building"])}`);
    return out;
  },
};
