import { GENERATOR_ORDER, generatorDef, type GeneratorConfig } from "../generators/registry";
import { GenerationError, type GeneratorStats } from "../generators/types";
import type { LoadedCase, Origin } from "../load/case-package";
import type { LoadError } from "../load/errors";
import { parseT0Calendar, type CalendarAnchor } from "../model/calendar";
import type { Character } from "../model/character";
import type { Entity } from "../model/entity";
import type { WorldEvent } from "../model/event";
import type { GameTime } from "../model/time";
import { makeTravelTime } from "../model/travel";
import { effectiveNoise } from "../model/world-rules";
import { Rng } from "../rng/rng";
import { stateHash } from "../util/hash";
import { assignAccounts } from "./accounts";
import { traceKnowledge } from "./knowledge";
import { assignNeighbors } from "./neighbors";
import { assignOwners } from "./owners";
import { describePeople } from "./people";
import { assignPhones } from "./phones";
import { assignSocials } from "./socials";
import { expandSeries } from "./series";
import { Town, TownError } from "./town";
import { CANVASS } from "../subsystems/canvass.vocab";
import { FINANCIAL } from "../subsystems/financial.vocab";
import { PHONE } from "../subsystems/phone.vocab";
import { PUBLIC_RECORDS } from "../subsystems/public-records.vocab";
import { SOCIAL } from "../subsystems/social.vocab";
import { SUBSYSTEMS, SUBSYSTEM_ORDER } from "../subsystems/registry";

/**
 * Bake the world (DESIGN §4): authored events + background generators → one world event log.
 * Pure and deterministic: the same case and seed always give the same log, on every platform.
 * The seed is fixed per case (`manifest.seed`, default the case id), so every player gets the
 * same world. Other seeds are only for tests that check any seed would be valid. Who lives in a
 * setting is decided by the setting's seed instead, so cases share them (town.ts).
 *
 * The baked case is hidden world data. Nothing here may reach ui/ (see engine/public.ts).
 */

export interface BakeInfo {
  seed: string;
  authoredEvents: number;
  /** Events made from event series (counted apart from authoredEvents). */
  seriesEvents: number;
  generatedEvents: number;
  /** Events subsystems derived from entity data (registrations from `registered_to` links). */
  derivedEvents: number;
  generatedEntities: number;
  /** Per generator id. */
  generators: Record<string, GeneratorStats>;
  /** Hash of the baked log and generated entities: changes whenever the world changes. */
  hash: string;
}

export interface BakedCase extends Omit<LoadedCase, "events" | "entities"> {
  /** Authored and generated entities, characters included. */
  entities: ReadonlyMap<string, Entity | Character>;
  /** Generated entities only (vehicles, background people, and the phones and accounts nobody authored), in creation order. */
  generatedEntities: readonly (Entity | Character)[];
  /** The whole world event log, authored and generated, sorted by time, then id. */
  events: readonly WorldEvent[];
  /** Authored and generated ids → where they came from (generated ids point at their generator). */
  origins: ReadonlyMap<string, Origin>;
  /** Generated id → the id of the generator that made it. */
  generatedBy: ReadonlyMap<string, string>;
  /** Derived event id → the subsystem that derived it from entity data. */
  derivedBy: ReadonlyMap<string, string>;
  /** Series occurrence id (`<template>.s<k>`) → its template id. */
  seriesTemplateOf: ReadonlyMap<string, string>;
  /** knowledgeKey(character, fact) → the earliest time the character could know it. */
  knownFrom: ReadonlyMap<string, GameTime>;
  bake: BakeInfo;
}

export type BakeResult = { ok: true; baked: BakedCase } | { ok: false; errors: LoadError[] };

const byTimeThenId = (a: WorldEvent, b: WorldEvent) => a.t - b.t || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

export function bakeSeed(c: LoadedCase): string {
  return c.manifest.seed ?? c.manifest.id;
}

export function bakeCase(c: LoadedCase, opts: { seed?: string } = {}): BakeResult {
  const seed = opts.seed ?? bakeSeed(c);
  const rng = new Rng(seed);
  const anchor: CalendarAnchor = c.manifest.t0Calendar ? parseT0Calendar(c.manifest.t0Calendar) : { t0MinuteOfDay: 0, t0Weekday: 1 };
  const town = new Town(c, seed);
  const travel = makeTravelTime(c.travel, c.worldRules.travel.defaultMinutes);
  const noise = effectiveNoise(c.worldRules.noise, c.manifest.noise);

  // A setting gives its people's ages as of its own date: by the time of the case they are older.
  const aged = new Map<string, Character>();
  for (const ch of c.characters.values()) {
    const years = town.birthdays(ch.id);
    if (years > 0) aged.set(ch.id, { ...ch, profile: { ...ch.profile, age: ch.profile.age + years } });
  }
  const entities = new Map<string, Entity | Character>([...c.entities, ...aged]);
  const origins = new Map<string, Origin>(c.origins);
  const generated: { entities: (Entity | Character)[]; events: WorldEvent[] } = { entities: [], events: [] };
  const stats: Record<string, GeneratorStats> = {};
  const generatedBy = new Map<string, string>();

  // Event series first: they are ground truth, written once and repeated.
  const series = expandSeries(c.series, anchor, rng);
  for (const [id, tpl] of series.templateOf) {
    const o = c.origins.get(tpl);
    if (o) origins.set(id, o);
  }

  for (const type of GENERATOR_ORDER) {
    const configs = c.generators.filter((g): g is GeneratorConfig => g.type === type);
    if (configs.length === 0) continue;
    let out;
    try {
      out = generatorDef(type).generate(configs, { namespace: c.manifest.id, rng, town, subsystems: new Set<string>(c.manifest.subsystems), rules: c.worldRules, noise, travel, vocabulary: c.vocabulary, anchor, entities, background: new Set(generated.entities.map((e) => e.id)), events: [...c.events, ...series.events, ...generated.events], plates: c.plates });
    } catch (e) {
      if (e instanceof GenerationError || e instanceof TownError) {
        const o = c.origins.get(e instanceof GenerationError ? e.generatorId : configs[0]!.id);
        return { ok: false, errors: [{ file: o?.file ?? "generators/", path: o?.path ?? "", message: e.message }] };
      }
      throw e;
    }
    for (const ent of out.entities) {
      entities.set(ent.id, ent);
      generated.entities.push(ent);
    }
    generated.events.push(...out.events);
    for (const [id, genId] of out.producedBy) {
      generatedBy.set(id, genId);
      const o = c.origins.get(genId);
      if (o) origins.set(id, o);
    }
    Object.assign(stats, out.stats);
  }

  // Somebody owns every business, whether the case says who or not (see owners.ts).
  if ((c.manifest.subsystems as readonly string[]).includes(PUBLIC_RECORDS)) {
    const { owners, ownerOf } = assignOwners(town, entities, c.worldRules.background.names);
    generated.entities.push(...owners);
    for (const [owner, org] of ownerOf) {
      const o = origins.get(org);
      if (o) origins.set(owner, o);
    }
  }

  // Who else lives where a canvass goes from door to door (see neighbors.ts).
  if ((c.manifest.subsystems as readonly string[]).includes(CANVASS)) {
    const { neighbors, placeOf } = assignNeighbors(town, entities, c.worldRules.background.names);
    generated.entities.push(...neighbors);
    for (const [who, place] of placeOf) {
      const o = origins.get(place);
      if (o) origins.set(who, o);
    }
  }

  // Descriptions nobody authored, for every character (see people.ts). Before subsystems derive
  // events, so records and cameras read the same values.
  const people = describePeople(entities, c.worldRules.background.people, town);
  const characters = new Map([...c.characters].map(([id, ch]) => [id, people.get(id) ?? aged.get(id) ?? ch] as const));
  generated.entities = generated.entities.map((e) => people.get(e.id) ?? e);

  // Phones and numbers nobody authored, for everyone alike (see phones.ts).
  if ((c.manifest.subsystems as readonly string[]).includes(PHONE)) {
    const { phones, ownerOf } = assignPhones(town, entities, new Set(generated.entities.map((e) => e.id)), c.worldRules.background.phones);
    generated.entities.push(...phones);
    for (const [phone, owner] of ownerOf) {
      const o = origins.get(owner);
      if (o) origins.set(phone, o);
    }
  }

  // Bank accounts, the same way (see accounts.ts).
  if ((c.manifest.subsystems as readonly string[]).includes(FINANCIAL)) {
    const { accounts, holderOf } = assignAccounts(town, entities, new Set(generated.entities.map((e) => e.id)), c.worldRules.background.spending);
    generated.entities.push(...accounts);
    for (const [account, holder] of holderOf) {
      const o = origins.get(holder);
      if (o) origins.set(account, o);
    }
  }

  // Accounts on social platforms (see socials.ts).
  if ((c.manifest.subsystems as readonly string[]).includes(SOCIAL)) {
    const { accounts, ownerOf } = assignSocials(town, entities, new Set(generated.entities.map((e) => e.id)), c.worldRules.background.social);
    generated.entities.push(...accounts);
    for (const [account, owner] of ownerOf) {
      const o = origins.get(owner);
      if (o) origins.set(account, o);
    }
  }

  // Events subsystems derive from entity data (registrations from `registered_to` links), for the
  // subsystems this case uses, in a fixed order.
  const derived: WorldEvent[] = [];
  const derivedBy = new Map<string, string>();
  for (const id of SUBSYSTEM_ORDER) {
    const def = SUBSYSTEMS[id]!;
    if (!def.bakeEvents || !(c.manifest.subsystems as readonly string[]).includes(id)) continue;
    const out = def.bakeEvents({ namespace: c.manifest.id, rules: c.worldRules, entities, events: [...c.events, ...series.events, ...generated.events], town, anchor });
    derived.push(...out.events);
    for (const e of out.events) derivedBy.set(e.id, id);
    for (const [evtId, entityId] of out.origin) {
      const o = origins.get(entityId);
      if (o) origins.set(evtId, o);
    }
  }

  const events = [...c.events, ...series.events, ...generated.events, ...derived].sort(byTimeThenId);
  const { knownFrom } = traceKnowledge(events, characters);

  const baked: BakedCase = {
    ...c,
    entities,
    characters,
    generatedEntities: generated.entities,
    events,
    origins,
    generatedBy,
    derivedBy,
    seriesTemplateOf: series.templateOf,
    knownFrom,
    bake: {
      seed,
      authoredEvents: c.events.length,
      seriesEvents: series.events.length,
      generatedEvents: generated.events.length,
      derivedEvents: derived.length,
      generatedEntities: generated.entities.length,
      generators: stats,
      hash: stateHash({ events, generatedEntities: generated.entities }),
    },
  };
  return { ok: true, baked };
}
