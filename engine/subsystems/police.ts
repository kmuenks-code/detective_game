import { z } from "zod";
import type { Character } from "../model/character";
import type { Entity } from "../model/entity";
import type { WorldEvent } from "../model/event";
import type { CharId, EntityId, EvtId, SubsystemId } from "../model/ids";
import { isGeneratedId, parseId } from "../model/ids";
import { OffenseDisposition, OffenseLevel } from "../model/offense";
import { BUILDS } from "../model/person";
import type { EvidenceDraft, Resolver, ResolverWorld } from "../runtime/resolvers";
import { checkOneSource, cmpStr, description, relevanceOf, sourceOfType } from "./common";
import { FIELD_CONTACT, MISSING_PERSON, OFFENSE, POLICE_RECORDS, POLICE_VOCABULARY } from "./police.vocab";
import type { BakeEventsContext, RecordOfEvent, SubsystemDef } from "./types";

/**
 * Police records (DESIGN §6.2), the part about people: criminal history, field contacts and
 * missing-person reports. A records check on a person returns their offenses and every field
 * contact they were part of; a contact names everyone who was there. Incident reports, tickets and
 * dispatch logs join in milestone 8.
 *
 * Some background people have an old minor offense (world rules `background.offenses`), so having
 * a record says little by itself.
 */

const RELATIONS = ["sibling", "parent", "child", "ex_partner", "friend"] as const;

export const Offense = z.strictObject({ person: z.string(), charge: z.string(), level: OffenseLevel, disposition: OffenseDisposition });

export const FieldContact = z.strictObject({ present: z.array(z.string()), reason: z.string().nullable(), outcome: z.string().nullable() });

export const MissingPerson = z.strictObject({
  subject: z.string(),
  age: z.number().int(),
  heightCm: z.number().int().nullable(),
  weightKg: z.number().int().nullable(),
  build: z.enum(BUILDS).nullable(),
  address: z.string().nullable(),
  employer: z.string().nullable(),
  reporter: z.string().nullable(),
  /** What the reporter is to the missing person. */
  relation: z.enum(RELATIONS).nullable(),
});

const str = (v: unknown): string | null => (typeof v === "string" ? v : null);

/** What the reporter is to the missing person, from either one's family and friendship links. */
function relationOf(reporter: Entity | Character, subject: Entity | Character): (typeof RELATIONS)[number] | null {
  const out = (rel: string) => reporter.links.some((l) => l.rel === rel && l.to === subject.id);
  const back = (rel: string) => subject.links.some((l) => l.rel === rel && l.to === reporter.id);
  if (out("parent_of")) return "parent";
  if (back("parent_of")) return "child";
  if (out("sibling_of") || back("sibling_of")) return "sibling";
  if (out("ex_partner_of") || back("ex_partner_of")) return "ex_partner";
  if (out("friend_of") || back("friend_of")) return "friend";
  return null;
}

/** The record the police hold of one event, or undefined if it isn't one they keep. */
function recordOf(e: WorldEvent, world: ResolverWorld): RecordOfEvent | undefined {
  const source = sourceOfType(world.baked.entities.values(), POLICE_RECORDS);
  if (!source) return undefined;
  const make = (subtype: string, people: readonly string[], data: EvidenceDraft["view"]["data"], also: readonly string[] = []): RecordOfEvent => ({
    draft: {
      view: {
        category: POLICE_RECORDS as SubsystemId,
        subtype,
        source: source.id as EntityId,
        eventTime: e.t,
        characters: [...people] as CharId[],
        locations: [],
        data,
        reliability: world.baked.worldRules.reliability[POLICE_RECORDS] ?? 0.95,
      },
      derivedFrom: [e.id as EvtId],
      relevance: relevanceOf([e]),
      identifies: [...people] as EntityId[],
    },
    reveals: [source.id, ...people, ...also] as EntityId[],
  });

  const people = e.actors.filter((a) => world.entity(a)?.kind === "character");
  if (e.type === OFFENSE && people[0]) {
    return make("offense", [people[0]], {
      person: people[0],
      charge: str(e.payload["charge"]),
      level: str(e.payload["level"]),
      disposition: str(e.payload["disposition"]),
    });
  }
  if (e.type === FIELD_CONTACT && people.length) {
    return make("field_contact", people, { present: people, reason: str(e.payload["reason"]), outcome: str(e.payload["outcome"]) });
  }
  if (e.type === MISSING_PERSON) {
    const subject = world.entity(str(e.payload["subject"]) ?? "");
    if (!subject || subject.kind !== "character") return undefined;
    const reporter = people[0] ? world.entity(people[0]) : undefined;
    const employer = (subject as Character).profile.job ?? null;
    return make(
      "missing_person",
      [subject.id, ...(reporter ? [reporter.id] : [])],
      {
        subject: subject.id,
        ...description(subject as Character),
        employer,
        reporter: reporter?.id ?? null,
        relation: reporter ? relationOf(reporter, subject) : null,
      },
      employer ? [employer] : [],
    );
  }
  return undefined;
}

/** A person's offenses and field contacts up to the moment of the check. */
const policeCheck: Resolver = (input, world) => {
  const who = input.target;
  if (!who) return { evidence: [], reveals: [] };
  const evidence: EvidenceDraft[] = [];
  const reveals = new Set<EntityId>();
  for (const e of world.events()) {
    if (e.t > input.requestedAt || (e.type !== OFFENSE && e.type !== FIELD_CONTACT) || !e.actors.includes(who.id as EntityId)) continue;
    const r = recordOf(e, world);
    if (!r) continue;
    evidence.push(r.draft);
    r.reveals.forEach((x) => reveals.add(x));
  }
  return { evidence, reveals: [...reveals].sort(cmpStr), notes: evidence.length ? [] : [{ code: "no_records" }] };
};

const YEAR = 365 * 1440;

/** Old offenses for a share of the generated people. Authored characters have only what the case gives them. */
function bakeOffenses(ctx: BakeEventsContext): { events: WorldEvent[]; origin: Map<string, string> } {
  const events: WorldEvent[] = [];
  const origin = new Map<string, string>();
  const rules = ctx.rules.background.offenses;
  if (!rules) return { events, origin };
  const people = [...ctx.entities.values()].filter((e): e is Character => e.kind === "character" && isGeneratedId(e.id)).sort((a, b) => cmpStr(a.id, b.id));
  for (const ch of people) {
    const rng = ctx.rng.fork(`offense:${ch.id}`);
    const years = Math.min(rules.maxYearsAgo, ch.profile.age - 18);
    if (!rng.chance(rules.share) || years < 1) continue;
    const o = rng.weighted(rules.catalog.map((c) => [c, c.weight] as const));
    const p = parseId(ch.id)!;
    const id = `${ctx.namespace}:evt.gen.offense.${p.namespace.replace(/-/g, "_")}.${p.slug}` as EvtId;
    events.push({
      id,
      t: -rng.int(YEAR / 2, years * YEAR),
      type: OFFENSE,
      actors: [ch.id as EntityId],
      payload: { charge: o.charge, level: o.level, disposition: o.disposition },
      tags: ["background"],
      facts: [],
      conveys: [],
    });
    origin.set(id, ch.id);
  }
  return { events, origin };
}

export const POLICE_SUBSYSTEM: SubsystemDef = {
  id: POLICE_RECORDS,
  label: "Police records",
  desk: "records",
  vocabulary: POLICE_VOCABULARY,
  resolvers: { police_check: policeCheck },
  evidence: {
    offense: {
      label: "Offense",
      data: Offense,
      columns: [
        { key: "person", label: "Person", format: "entity" },
        { key: "charge", label: "Charge", format: "text" },
        { key: "level", label: "Level", format: "enum" },
        { key: "disposition", label: "Outcome", format: "enum" },
      ],
      about: [{ subject: "person", fields: { offenses: { columns: ["charge", "level", "disposition", "@time"] } } }],
    },
    field_contact: {
      label: "Police field contact",
      data: FieldContact,
      columns: [
        { key: "present", label: "People present", format: "entity" },
        { key: "reason", label: "Reason", format: "text" },
        { key: "outcome", label: "Outcome", format: "text" },
      ],
      about: [{ subject: "present", fields: { contacts: { columns: ["reason", "outcome", "@time", "present"] } } }],
    },
    missing_person: {
      label: "Missing-person report",
      data: MissingPerson,
      columns: [
        { key: "subject", label: "Missing person", format: "entity" },
        { key: "age", label: "Age", format: "number" },
        { key: "heightCm", label: "Height", format: "height" },
        { key: "weightKg", label: "Weight", format: "weight" },
        { key: "build", label: "Build", format: "enum" },
        { key: "address", label: "Home address", format: "text" },
        { key: "employer", label: "Employer", format: "entity", aside: true },
        { key: "reporter", label: "Reported by", format: "entity" },
        { key: "relation", label: "Relation", format: "enum" },
      ],
      about: [
        {
          subject: "subject",
          fields: {
            age: { columns: ["age"] },
            height: { columns: ["heightCm"] },
            weight: { columns: ["weightKg"] },
            build: { columns: ["build"] },
            address: { columns: ["address"] },
            job: { columns: ["employer"] },
            relationships: { columns: ["reporter", "relation"], note: "reported them missing" },
          },
        },
        { subject: "reporter", fields: { relationships: { columns: ["subject"], note: "reported missing by this person" } } },
      ],
    },
  },
  recordOf,
  recordTypes: [OFFENSE, FIELD_CONTACT, MISSING_PERSON],
  personChecks: { police_check: ["offenses", "contacts"] },
  checkCase: (entities, _rules, err) => checkOneSource(entities, POLICE_RECORDS, "police records source", err),
  checkProvenance(i) {
    const wanted = ({ offense: OFFENSE, field_contact: FIELD_CONTACT, missing_person: MISSING_PERSON } as Record<string, string>)[i.view.subtype];
    const problems = i.events.every((e) => e.type === wanted) ? [] : [`a ${i.view.subtype} record must derive from ${wanted} events`];
    if (i.baked.entities.get(i.view.source)?.attrs["sourceType"] !== POLICE_RECORDS) problems.push(`a police record's source must be the police records, not ${i.view.source}`);
    return problems;
  },
  bakeEvents: bakeOffenses,
};
