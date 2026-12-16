import { z } from "zod";
import type { Character } from "../model/character";
import type { Entity } from "../model/entity";
import type { WorldEvent } from "../model/event";
import type { CharId, EntityId, EvtId, LocId, SubsystemId } from "../model/ids";
import { Slug, isGeneratedId, parseId } from "../model/ids";
import { OffenseDisposition, OffenseLevel } from "../model/offense";
import { BUILDS } from "../model/person";
import { GameTime } from "../model/time";
import type { EvidenceDraft, Resolver, ResolverInput, ResolverOutput, ResolverWorld } from "../runtime/resolvers";
import type { CaseVocabulary } from "./case-vocabulary";
import { checkOneSource, cmpStr, description, partiesIn, relevanceOf, requestProblems, sourceOfType } from "./common";
import { RELOCATED } from "./core.vocab";
import { publicParts } from "./places";
import { ARREST_WARRANT, FIELD_CONTACT, INCIDENT, MISSING_PERSON, OFFENSE, PARKING_TICKET, POLICE_RECORDS, POLICE_VOCABULARY, REPORT_STATUS, SERVICE_CALL } from "./police.vocab";
import type { BakeEventsContext, ColumnSpec, RecordOfEvent, SubsystemDef } from "./types";
import { VEHICLE_ATTR } from "./vehicles.vocab";

/**
 * Police records (DESIGN §6.2). The department's own, so asking costs no legal basis. Three ways:
 *
 * - a person: their offenses, field contacts and warrants, the reports that name them as the one who
 *   reported it or a victim, and the calls they made. A contact names everyone who was there
 * - a vehicle: its parking tickets, the times the police had it towed, and reports about it. The
 *   latest ticket or tow says where it was last
 * - a place, over a stretch of time: the calls, reports, tickets and tows there
 *
 * Offenses, contacts and warrants are about someone the police identified. Reports and calls only
 * hold names, as written down: a log of a street makes nobody known.
 *
 * Some background people have an old minor offense (world rules `background.offenses`), and the
 * `police_activity` generator makes ordinary calls and tickets, so having a record says little by itself.
 */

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
  /** What the reporter is to the missing person: the words of a link between them (LinkDef.relation). */
  relation: Slug.nullable(),
});

export const Incident = z.strictObject({
  offense: z.string(),
  occurred: GameTime.nullable(),
  address: z.string().nullable(),
  reportedBy: z.string().nullable(),
  victims: z.array(z.string()),
  plate: z.string().nullable(),
  state: z.string().nullable(),
  summary: z.string().nullable(),
  status: z.enum(REPORT_STATUS),
});

export const ServiceCall = z.strictObject({ nature: z.string(), caller: z.string().nullable(), address: z.string().nullable(), outcome: z.string().nullable() });

export const ParkingTicket = z.strictObject({ plate: z.string(), state: z.string().nullable(), violation: z.string(), fine: z.number().nullable() });

export const Tow = z.strictObject({ plate: z.string(), state: z.string().nullable(), from: z.string().nullable(), to: z.string() });

export const Warrant = z.strictObject({ person: z.string(), charge: z.string(), status: z.enum(["outstanding", "cleared"]) });

const str = (v: unknown): string | null => (typeof v === "string" ? v : null);

/** What the reporter is to the missing person: the first link either has to the other that says, the reporter's own first. */
function relationOf(vocabulary: CaseVocabulary, reporter: Entity | Character, subject: Entity | Character): string | null {
  const said = (from: Entity | Character, to: Entity | Character, way: "forward" | "back") =>
    from.links.filter((l) => l.to === to.id).map((l) => vocabulary.link(l.rel)?.relation?.[way]).find((w) => w !== undefined);
  return said(reporter, subject, "forward") ?? said(subject, reporter, "back") ?? null;
}

/** The vehicle an event put on record, if it is one the police have a ticket or a tow for. */
function vehicleOf(e: WorldEvent, world: ResolverWorld): Entity | Character | undefined {
  const id = e.type === RELOCATED ? (e.payload["orderedBy"] === "police" ? str(e.payload["entity"]) : null) : e.type === PARKING_TICKET ? (e.actors.find((a) => parseId(a)?.kind === "veh") ?? null) : null;
  const v = id === null ? undefined : world.entity(id);
  return v?.kind === "vehicle" && str(v.attrs[VEHICLE_ATTR.plate]) !== null ? v : undefined;
}

const plateOf = (v: Entity | Character | undefined) => ({ plate: str(v?.attrs[VEHICLE_ATTR.plate]), state: str(v?.attrs[VEHICLE_ATTR.plateState]) });

/** Who reported it or called, as the event has them: the payload's word first, else the first person there. */
const callerOf = (e: WorldEvent, key: string) => e.payload[key] ?? e.actors.find((a) => parseId(a)?.kind === "char");

const victimsOf = (e: WorldEvent): unknown[] => (Array.isArray(e.payload["victims"]) ? e.payload["victims"] : []);

/** The record the police hold of one event at the moment `at`, or undefined if it isn't one they keep. */
function recordOf(e: WorldEvent, world: ResolverWorld, at: GameTime = 0): RecordOfEvent | undefined {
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

  /** One that only holds names: whoever is on it is known to the engine alone. */
  const makeNamed = (subtype: string, data: EvidenceDraft["view"]["data"], identifies: readonly string[], also: readonly string[] = []): RecordOfEvent => {
    const r = make(subtype, [], data, [...(e.location ? [e.location] : []), ...also]);
    return { draft: { ...r.draft, view: { ...r.draft.view, locations: e.location ? [e.location as LocId] : [] }, identifies: [...new Set(identifies)] as EntityId[] }, reveals: r.reveals };
  };

  const people = e.actors.filter((a) => world.entity(a)?.kind === "character");
  if (e.type === ARREST_WARRANT && people[0]) {
    return make("arrest_warrant", [people[0]], { person: people[0], charge: str(e.payload["charge"]), status: e.tEnd !== undefined && e.tEnd <= at ? "cleared" : "outstanding" });
  }
  if (e.type === INCIDENT) {
    const { name, people: named } = partiesIn(world);
    const vehicle = world.entity(str(e.payload["vehicle"]) ?? "");
    const data = {
      offense: str(e.payload["offense"]),
      occurred: typeof e.payload["occurred"] === "number" ? e.payload["occurred"] : null,
      address: str(e.payload["address"]),
      reportedBy: name(callerOf(e, "reportedBy")),
      victims: victimsOf(e).map((v) => name(v)!),
      ...plateOf(vehicle),
      summary: str(e.payload["summary"]),
      status: str(e.payload["status"]) ?? "open",
    };
    return makeNamed("incident", data, [...named(), ...(vehicle ? [vehicle.id] : [])]);
  }
  if (e.type === SERVICE_CALL) {
    const { name, people: named } = partiesIn(world);
    const data = { nature: str(e.payload["nature"]), caller: name(callerOf(e, "caller")), address: str(e.payload["address"]), outcome: str(e.payload["outcome"]) };
    return makeNamed("service_call", data, named());
  }
  const vehicle = vehicleOf(e, world);
  if (e.type === PARKING_TICKET && vehicle) {
    return makeNamed("parking_ticket", { ...plateOf(vehicle), violation: str(e.payload["violation"]), fine: typeof e.payload["fine"] === "number" ? e.payload["fine"] : null }, [vehicle.id]);
  }
  if (e.type === RELOCATED && vehicle) {
    const from = str(e.payload["from"]);
    return makeNamed("tow", { ...plateOf(vehicle), from, to: e.location! }, [vehicle.id], from === null ? [] : [from]);
  }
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
        relation: reporter ? relationOf(world.baked.vocabulary, reporter, subject) : null,
      },
      employer ? [employer] : [],
    );
  }
  return undefined;
}

/** The records of the events that fit, in the order they happened. */
function recordsWhere(input: ResolverInput, world: ResolverWorld, fits: (e: WorldEvent) => boolean): ResolverOutput & { events: WorldEvent[] } {
  const evidence: EvidenceDraft[] = [];
  const events: WorldEvent[] = [];
  const reveals = new Set<EntityId>();
  for (const e of world.events()) {
    if (e.t > input.requestedAt || !fits(e)) continue;
    const r = recordOf(e, world, input.requestedAt);
    if (!r) continue;
    evidence.push(r.draft);
    events.push(e);
    r.reveals.forEach((x) => reveals.add(x));
  }
  return { evidence, reveals: [...reveals].sort(cmpStr), notes: evidence.length ? [] : [{ code: "no_records" }], events };
}

const NAMED: readonly string[] = [OFFENSE, FIELD_CONTACT, ARREST_WARRANT];

/** What the police have on a person up to the moment of the check. */
const policeCheck: Resolver = (input, world) => {
  const who = input.target?.id;
  if (who === undefined) return { evidence: [], reveals: [] };
  const { evidence, reveals, notes } = recordsWhere(input, world, (e) => {
    if (NAMED.includes(e.type)) return e.actors.includes(who as EntityId);
    if (e.type === INCIDENT) return callerOf(e, "reportedBy") === who || victimsOf(e).includes(who);
    return e.type === SERVICE_CALL && callerOf(e, "caller") === who;
  });
  return { evidence, reveals, notes: notes! };
};

/** A vehicle's tickets, tows and the reports about it. The last ticket or tow says where it was. */
const vehicleCheck: Resolver = (input, world) => {
  const id = input.target?.id;
  if (id === undefined) return { evidence: [], reveals: [] };
  const { evidence, reveals, notes, events } = recordsWhere(input, world, (e) => (e.type === INCIDENT ? e.payload["vehicle"] === id : vehicleOf(e, world)?.id === id));
  const last = events.filter((e) => e.type !== INCIDENT).at(-1);
  return { evidence, reveals, notes: notes!, locates: last ? [{ entity: id as EntityId, location: last.location as LocId, asOf: last.t }] : [] };
};

/** Every call, report, ticket and tow at a place and in what is part of it. */
const policeLog: Resolver = (input, world) => {
  const { target, window } = input;
  if (!target || !window) return { evidence: [], reveals: [] };
  const here = publicParts(world.baked.entities.values(), target.id);
  const { evidence, reveals, notes } = recordsWhere(input, world, (e) => {
    if (e.t < window.from || e.t > window.to) return false;
    if (e.type === RELOCATED) return vehicleOf(e, world) !== undefined && [e.location, e.payload["from"]].some((l) => here.has(String(l)));
    return LOGGED.includes(e.type) && e.location !== undefined && here.has(e.location);
  });
  return { evidence, reveals, notes: notes! };
};

const LOGGED: readonly string[] = [INCIDENT, SERVICE_CALL, PARKING_TICKET];

const YEAR = 365 * 1440;

/** Old offenses for a share of the generated people. Authored characters have only what the case gives them. */
function bakeOffenses(ctx: BakeEventsContext): { events: WorldEvent[]; origin: Map<string, string> } {
  const events: WorldEvent[] = [];
  const origin = new Map<string, string>();
  const rules = ctx.rules.background.offenses;
  if (!rules) return { events, origin };
  const people = [...ctx.entities.values()].filter((e): e is Character => e.kind === "character" && isGeneratedId(e.id)).sort((a, b) => cmpStr(a.id, b.id));
  for (const ch of people) {
    const rng = ctx.town.rngFor(ch.id).fork(`offense:${ch.id}`);
    const years = Math.min(rules.maxYearsAgo, ch.profile.age - ctx.town.birthdays(ch.id) - 18);
    if (!rng.chance(rules.share) || years < 1) continue;
    const o = rng.weighted(rules.catalog.map((c) => [c, c.weight] as const));
    const p = parseId(ch.id)!;
    const id = `${ctx.namespace}:evt.gen.offense.${p.namespace.replace(/-/g, "_")}.${p.slug}` as EvtId;
    events.push({
      id,
      t: ctx.town.timeFor(ch.id, -rng.int(YEAR / 2, years * YEAR)),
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

const plateColumns: readonly ColumnSpec[] = [
  { key: "plate", label: "Plate", format: "plate", qualifier: "state" },
  { key: "state", label: "State", format: "enum" },
];

/** Record kind → the type of event it is made from. */
const EVENT_OF: Readonly<Record<string, string>> = {
  offense: OFFENSE,
  field_contact: FIELD_CONTACT,
  missing_person: MISSING_PERSON,
  incident: INCIDENT,
  service_call: SERVICE_CALL,
  parking_ticket: PARKING_TICKET,
  tow: RELOCATED,
  arrest_warrant: ARREST_WARRANT,
};

export const POLICE_SUBSYSTEM: SubsystemDef = {
  id: POLICE_RECORDS,
  label: "Police records",
  desk: "records",
  vocabulary: POLICE_VOCABULARY,
  resolvers: { police_check: policeCheck, police_vehicle_check: vehicleCheck, police_log: policeLog },
  evidence: {
    incident: {
      label: "Incident report",
      data: Incident,
      columns: [
        { key: "offense", label: "Reported", format: "text" },
        { key: "occurred", label: "Happened", format: "time" },
        { key: "address", label: "Address", format: "text" },
        { key: "reportedBy", label: "Reported by", format: "name" },
        { key: "victims", label: "Victims", format: "name" },
        ...plateColumns,
        { key: "summary", label: "Summary", format: "text" },
        { key: "status", label: "Status", format: "enum" },
      ],
      about: [
        { subject: "reportedBy", fields: { incidents: { columns: ["offense", "@time"], note: "reported it" } } },
        { subject: "victims", fields: { incidents: { columns: ["offense", "@time"], note: "named as a victim" } } },
      ],
    },
    service_call: {
      label: "Call to the police",
      data: ServiceCall,
      columns: [
        { key: "nature", label: "About", format: "text" },
        { key: "caller", label: "Caller", format: "name" },
        { key: "address", label: "Address", format: "text" },
        { key: "outcome", label: "Outcome", format: "text" },
      ],
      about: [{ subject: "caller", fields: { incidents: { columns: ["nature", "@time"], note: "called it in" } } }],
    },
    parking_ticket: {
      label: "Parking ticket",
      data: ParkingTicket,
      columns: [...plateColumns, { key: "violation", label: "Violation", format: "text" }, { key: "fine", label: "Fine", format: "money" }],
    },
    tow: {
      label: "Tow",
      data: Tow,
      columns: [...plateColumns, { key: "from", label: "Towed from", format: "entity" }, { key: "to", label: "Taken to", format: "entity" }],
    },
    arrest_warrant: {
      label: "Arrest warrant",
      data: Warrant,
      columns: [
        { key: "person", label: "Person", format: "entity" },
        { key: "charge", label: "Charge", format: "text" },
        { key: "status", label: "Status", format: "enum" },
      ],
      about: [{ subject: "person", fields: { warrants: { columns: ["charge", "status", "@time"] } } }],
    },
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
  recordTypes: [OFFENSE, FIELD_CONTACT, MISSING_PERSON, INCIDENT, SERVICE_CALL, ARREST_WARRANT],
  personChecks: { police_check: ["offenses", "warrants", "contacts", "incidents"] },
  checkCase: (entities, _rules, err) => checkOneSource(entities, POLICE_RECORDS, "police records source", err),
  checkProvenance(i) {
    const wanted = EVENT_OF[i.view.subtype];
    const problems = i.events.every((e) => e.type === wanted) ? [] : [`a ${i.view.subtype} record must derive from ${wanted} events`];
    const source = i.baked.entities.get(i.view.source);
    if (source) problems.push(...requestProblems(i, source));
    if (source?.attrs["sourceType"] !== POLICE_RECORDS) problems.push(`a police record's source must be the police records, not ${i.view.source}`);
    return problems;
  },
  bakeEvents: bakeOffenses,
};
