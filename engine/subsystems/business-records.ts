import { z } from "zod";
import type { Character } from "../model/character";
import type { Entity } from "../model/entity";
import type { WorldEvent } from "../model/event";
import { Slug, type EntityId, type EvtId, type LocId, type SubsystemId } from "../model/ids";
import { PAYMENTS, PICKUPS } from "../model/pharmacy";
import { GameTime } from "../model/time";
import type { EvidenceDraft, Resolver, ResolverWorld } from "../runtime/resolvers";
import { BUSINESS_RECORDS, BUSINESS_RECORDS_VOCABULARY, KEEPS, RECORD_KINDS, type RecordKind } from "./business-records.vocab";
import { suggest } from "./vocabulary";
import { cmpStr, coveredLocations, partiesIn, relevanceOf, requestProblems, retainedWindow } from "./common";
import type { CaseVocabulary } from "./case-vocabulary";
import { declaredRecord, doerOf as doer, WrittenName as Name, type RecordSpec } from "./record-kinds";
import type { ColumnSpec, ProvenanceInput, SubsystemDef } from "./types";

/**
 * Business records (DESIGN §6.2): what a business writes down about its own work. A source lists
 * the kinds of record it keeps and has them for events at the places it covers, and for events its
 * owner is an actor of (an order that came in by phone).
 *
 * People are names here, as written in the record. A dispensing log would otherwise introduce the
 * player to thousands of strangers; a name is matched against people they already know, and
 * anyone else can be looked up (driver_licenses, `license_by_name`).
 *
 * The kinds below are the engine's own. A case, its setting or the shared rules can declare more as
 * data (a guest register, a sign-out sheet), and everything here treats them alike.
 */

const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

const by: ColumnSpec = { key: "by", label: "By", format: "name" };
const departments: ColumnSpec = { key: "departments", label: "Departments", format: "text" };

const RECORDS: Readonly<Record<RecordKind, RecordSpec>> = {
  dispensing: {
    event: "dispense",
    spec: {
      label: "Prescription filled",
      data: z.strictObject({
        patient: Name,
        prescriber: Name,
        drug: z.string(),
        quantity: z.number().int(),
        payment: z.enum(PAYMENTS),
        pickup: z.enum(PICKUPS),
        pharmacist: Name,
      }),
      columns: [
        { key: "patient", label: "Patient", format: "name" },
        { key: "prescriber", label: "Prescriber", format: "name" },
        { key: "drug", label: "Drug", format: "text" },
        { key: "quantity", label: "Quantity", format: "number" },
        { key: "payment", label: "Payment", format: "enum" },
        { key: "pickup", label: "Pickup", format: "enum" },
        { key: "pharmacist", label: "Pharmacist", format: "name" },
      ],
    },
    read: (e, name) => ({
      patient: name(e.payload["patient"]),
      prescriber: name(e.payload["prescriber"]),
      drug: e.payload["drug"]!,
      quantity: e.payload["quantity"]!,
      payment: e.payload["payment"]!,
      pickup: e.payload["pickup"]!,
      pharmacist: name(e.payload["pharmacist"] ?? doer(e)),
    }),
  },
  shift: {
    event: "shift",
    spec: {
      label: "Scheduled shift",
      data: z.strictObject({ employee: Name, role: z.string(), until: GameTime.nullable() }),
      columns: [
        { key: "employee", label: "Employee", format: "name" },
        { key: "role", label: "Role", format: "text" },
        { key: "until", label: "Until", format: "time" },
      ],
    },
    read: (e, name) => ({ employee: name(e.payload["employee"]), role: e.payload["role"]!, until: e.tEnd ?? null }),
  },
  inventory_report: {
    event: "inventory_report",
    spec: { label: "Inventory report", data: z.strictObject({ by: Name, departments: z.array(z.string()) }), columns: [by, { ...departments, label: "Short in" }] },
    read: (e, name) => ({ by: name(doer(e)), departments: strings(e.payload["departments"]) }),
  },
  shrink_adjustment: {
    event: "shrink_adjustment",
    spec: { label: "Shrink adjustment", data: z.strictObject({ by: Name, departments: z.array(z.string()) }), columns: [by, { ...departments, label: "Written off in" }] },
    read: (e, name) => ({ by: name(doer(e)), departments: strings(e.payload["departments"]) }),
  },
  maintenance_ticket: {
    event: "maintenance_ticket",
    spec: {
      label: "Maintenance ticket",
      data: z.strictObject({ by: Name, item: z.string(), status: z.string() }),
      columns: [by, { key: "item", label: "Item", format: "text" }, { key: "status", label: "Status", format: "enum" }],
    },
    read: (e, name) => ({ by: name(doer(e)), item: e.payload["item"]!, status: e.payload["status"]! }),
  },
  order: {
    event: "order",
    spec: {
      label: "Customer order",
      data: z.strictObject({ customer: Name, item: z.string(), deliverTo: z.string().nullable(), takenBy: Name }),
      columns: [
        { key: "customer", label: "Customer", format: "name" },
        { key: "item", label: "Item", format: "text" },
        { key: "deliverTo", label: "Deliver to", format: "entity" },
        { key: "takenBy", label: "Taken by", format: "name" },
      ],
    },
    read: (e, name) => ({ customer: name(e.payload["customer"]), item: e.payload["item"]!, deliverTo: e.payload["deliverTo"] ?? null, takenBy: name(e.payload["takenBy"]) }),
  },
  email: {
    event: "email",
    spec: {
      label: "Company email",
      data: z.strictObject({ sender: Name, recipient: Name, subject: z.string(), body: z.string().nullable() }),
      columns: [
        { key: "sender", label: "From", format: "name" },
        { key: "recipient", label: "To", format: "name" },
        { key: "subject", label: "Subject", format: "text" },
        { key: "body", label: "Text", format: "text" },
      ],
    },
    read: (e, name) => ({ sender: name(doer(e)), recipient: name(e.payload["to"]), subject: e.payload["subject"]!, body: e.payload["body"] ?? null }),
  },
};

interface Records {
  byKind: ReadonlyMap<string, RecordSpec>;
  kindOfEvent: ReadonlyMap<string, string>;
}

const cache = new WeakMap<CaseVocabulary, Records>();

/** Every kind of business record there is in a case: the engine's, then the declared ones. */
function recordsIn(vocabulary: CaseVocabulary): Records {
  let r = cache.get(vocabulary);
  if (!r) {
    const events = new Map(vocabulary.declared.eventTypes.map((e) => [e.name, e]));
    const byKind = new Map<string, RecordSpec>(RECORD_KINDS.map((k) => [k, RECORDS[k]]));
    for (const d of vocabulary.recordKinds.values()) byKind.set(d.name, declaredRecord(d, events.get(d.event)!));
    cache.set(vocabulary, (r = { byKind, kindOfEvent: new Map([...byKind].map(([k, x]) => [x.event, k])) }));
  }
  return r;
}

/** The names of every kind of business record in a case. */
export const recordKindsIn = (vocabulary: CaseVocabulary): string[] => [...recordsIn(vocabulary).byKind.keys()];

/** Whether any source of a case has a record of an event. */
export const isRecorded = (vocabulary: CaseVocabulary, sources: Iterable<Entity | Character>, e: WorldEvent): boolean =>
  [...sources].some((s) => s.kind === "source" && s.attrs["sourceType"] === BUSINESS_RECORDS && keeps(vocabulary, s, e) !== undefined);

/** The event type a kind of record is made from. */
export function eventOfRecord(vocabulary: CaseVocabulary, kind: string): string | undefined {
  return recordsIn(vocabulary).byKind.get(kind)?.event;
}

const keptBy = (source: Entity | Character) => new Set(strings(source.attrs[KEEPS]));

/** Whether a source has a record of an event. */
function keeps(vocabulary: CaseVocabulary, source: Entity | Character, e: WorldEvent): string | undefined {
  const kind = recordsIn(vocabulary).kindOfEvent.get(e.type);
  if (kind === undefined || !keptBy(source).has(kind)) return undefined;
  const owner = source.links.find((l) => l.rel === "owned_by")?.to;
  const here = e.location !== undefined && coveredLocations(source).has(e.location);
  return here || (owner !== undefined && e.actors.includes(owner)) ? kind : undefined;
}

function draftOf(world: ResolverWorld, source: Entity | Character, kind: string, e: WorldEvent): EvidenceDraft {
  const { name, people } = partiesIn(world);
  const data = recordsIn(world.baked.vocabulary).byKind.get(kind)!.read(e, name);
  const named = placesNamed(world, data);
  return {
    view: {
      category: BUSINESS_RECORDS as SubsystemId,
      subtype: kind,
      source: source.id as EntityId,
      eventTime: e.t,
      characters: [],
      locations: e.location && coveredLocations(source).has(e.location) ? [e.location as LocId] : [],
      data,
      reliability: world.baked.worldRules.reliability[BUSINESS_RECORDS] ?? 0.95,
    },
    derivedFrom: [e.id as EvtId],
    relevance: relevanceOf([e]),
    identifies: [...people(), ...named] as EntityId[],
  };
}

/** Places a record writes down by id (where an order goes). */
const placesNamed = (world: ResolverWorld, data: Readonly<Record<string, unknown>>): string[] => Object.values(data).filter((v): v is string => typeof v === "string" && world.entity(v)?.kind === "location");

const RecordQuery = z.strictObject({ type: Slug.optional() });

const businessRecords: Resolver = (input, world) => {
  const source = input.target;
  if (!source || !input.window) return { evidence: [], reveals: [] };
  const { type } = RecordQuery.parse(input.query ?? {});
  const kept = retainedWindow(source, input.window, input.retainedFrom);
  const notes = kept.note ? [kept.note] : [];
  const evidence: EvidenceDraft[] = [];
  for (const e of world.events()) {
    if (e.t < kept.from || e.t > Math.min(kept.to, input.requestedAt)) continue;
    const kind = keeps(world.baked.vocabulary, source, e);
    if (kind !== undefined && (type === undefined || kind === type)) evidence.push(draftOf(world, source, kind, e));
  }
  evidence.sort((a, b) => a.view.eventTime! - b.view.eventTime! || cmpStr(a.derivedFrom[0]!, b.derivedFrom[0]!));
  if (evidence.length === 0 && notes.length === 0) notes.push({ code: "no_records" });
  const reveals = [...new Set(evidence.flatMap((d) => placesNamed(world, d.view.data)))].sort() as EntityId[];
  return { evidence, reveals, notes };
};

function checkRecord(i: ProvenanceInput): string[] {
  const source = i.baked.entities.get(i.view.source);
  if (!source) return [`source ${i.view.source} doesn't exist`];
  const wrong = i.events.filter((e) => keeps(i.baked.vocabulary, source, e) !== i.view.subtype).map((e) => `${e.id} (${e.type}) is not a ${i.view.subtype} record ${source.id} keeps`);
  return [...wrong, ...requestProblems(i, source)];
}

export const BUSINESS_RECORDS_SUBSYSTEM: SubsystemDef = {
  id: BUSINESS_RECORDS,
  label: "Business records",
  desk: "business",
  vocabulary: BUSINESS_RECORDS_VOCABULARY,
  resolvers: { business_records: businessRecords },
  queries: {
    record_type: {
      schema: RecordQuery,
      // Only what the sources the player knows of keep: the rest would say what else there is to find.
      fields: ({ vocabulary, known }) => {
        const kept = new Set(known.filter((e) => e.attrs["sourceType"] === BUSINESS_RECORDS).flatMap((e) => [...keptBy(e)]));
        return [{ name: "type", label: "Kind of record", kind: "select", optional: true, options: recordKindsIn(vocabulary).filter((k) => kept.has(k)) }];
      },
    },
  },
  evidence: Object.fromEntries(RECORD_KINDS.map((k) => [k, RECORDS[k].spec])),
  declaredEvidence: (vocabulary) => Object.fromEntries([...vocabulary.recordKinds.keys()].map((k) => [k, recordsIn(vocabulary).byKind.get(k)!.spec])),
  checkEntity(e, _rules, err, vocabulary) {
    if (e.kind !== "source" || e.attrs["sourceType"] !== BUSINESS_RECORDS) return;
    const kinds = recordKindsIn(vocabulary);
    if (keptBy(e).size === 0) err(["attrs"], `A business_records source needs attrs.${KEEPS}: the kinds of record it keeps (${kinds.join(", ")})`);
    strings(e.attrs[KEEPS]).forEach((k, i) => {
      if (!kinds.includes(k)) err(["attrs", KEEPS, i], `Unknown kind of record "${k}"${suggest(k, kinds)}`);
    });
    if (coveredLocations(e).size === 0 && !e.links.some((l) => l.rel === "owned_by")) err(["links"], `A business_records source needs a "covers" link to a place, or an "owned_by" link to the business`);
  },
  checkProvenance: checkRecord,
};
