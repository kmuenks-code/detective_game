import { z } from "zod";
import type { Character } from "../model/character";
import type { Entity } from "../model/entity";
import type { WorldEvent } from "../model/event";
import type { EntityId, EvtId, LocId, SubsystemId } from "../model/ids";
import { PAYMENTS, PICKUPS } from "../model/pharmacy";
import { GameTime } from "../model/time";
import type { EvidenceDraft, Resolver, ResolverWorld } from "../runtime/resolvers";
import { BUSINESS_RECORDS, BUSINESS_RECORDS_VOCABULARY, KEEPS, RECORD_KINDS, type RecordKind } from "./business-records.vocab";
import { cmpStr, coveredLocations, partiesIn, relevanceOf, requestProblems, retainedWindow } from "./common";
import type { ColumnSpec, EvidenceSpec, ProvenanceInput, SubsystemDef } from "./types";

/**
 * Business records (DESIGN §6.2): what a business writes down about its own work. A source lists
 * the kinds of record it keeps and has them for events at the places it covers, and for events its
 * owner is an actor of (an order that came in by phone).
 *
 * People are names here, as written in the record. A dispensing log would otherwise introduce the
 * player to thousands of strangers; a name is matched against people they already know, and
 * anyone else can be looked up (driver_licenses, `license_by_name`).
 */

const Name = z.string().nullable();

interface RecordSpec {
  event: string;
  spec: EvidenceSpec;
  /** The record's data, given how to write a name. */
  read(e: WorldEvent, name: (party: unknown) => string | null): EvidenceDraft["view"]["data"];
}

/** The first person an event has as an actor: who did it. */
const doer = (e: WorldEvent) => e.actors.find((a) => /:char\./.test(a));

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
      data: z.strictObject({ customer: Name, item: z.string(), deliverTo: z.string().nullable() }),
      columns: [
        { key: "customer", label: "Customer", format: "name" },
        { key: "item", label: "Item", format: "text" },
        { key: "deliverTo", label: "Deliver to", format: "text" },
      ],
    },
    read: (e, name) => ({ customer: name(e.payload["customer"]), item: e.payload["item"]!, deliverTo: e.payload["deliverTo"] ?? null }),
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

const KIND_OF_EVENT = new Map(RECORD_KINDS.map((k) => [RECORDS[k].event, k]));

const keptBy = (source: Entity | Character) => new Set(strings(source.attrs[KEEPS]));

/** Whether a source has a record of an event. */
function keeps(source: Entity | Character, e: WorldEvent): RecordKind | undefined {
  const kind = KIND_OF_EVENT.get(e.type);
  if (kind === undefined || !keptBy(source).has(kind)) return undefined;
  const owner = source.links.find((l) => l.rel === "owned_by")?.to;
  const here = e.location !== undefined && coveredLocations(source).has(e.location);
  return here || (owner !== undefined && e.actors.includes(owner)) ? kind : undefined;
}

function draftOf(world: ResolverWorld, source: Entity | Character, kind: RecordKind, e: WorldEvent): EvidenceDraft {
  const { name, people } = partiesIn(world);
  const data = RECORDS[kind].read(e, name);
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
    identifies: people() as EntityId[],
  };
}

const RecordQuery = z.strictObject({ type: z.enum(RECORD_KINDS).optional() });

const businessRecords: Resolver = (input, world) => {
  const source = input.target;
  if (!source || !input.window) return { evidence: [], reveals: [] };
  const { type } = RecordQuery.parse(input.query ?? {});
  const kept = retainedWindow(source, input.window, input.retainedFrom);
  const notes = kept.note ? [kept.note] : [];
  const evidence: EvidenceDraft[] = [];
  for (const e of world.events()) {
    if (e.t < kept.from || e.t > Math.min(kept.to, input.requestedAt)) continue;
    const kind = keeps(source, e);
    if (kind !== undefined && (type === undefined || kind === type)) evidence.push(draftOf(world, source, kind, e));
  }
  evidence.sort((a, b) => a.view.eventTime! - b.view.eventTime! || cmpStr(a.derivedFrom[0]!, b.derivedFrom[0]!));
  if (evidence.length === 0 && notes.length === 0) notes.push({ code: "no_records" });
  return { evidence, reveals: [], notes };
};

function checkRecord(i: ProvenanceInput): string[] {
  const source = i.baked.entities.get(i.view.source);
  if (!source) return [`source ${i.view.source} doesn't exist`];
  const wrong = i.events.filter((e) => keeps(source, e) !== i.view.subtype).map((e) => `${e.id} (${e.type}) is not a ${i.view.subtype} record ${source.id} keeps`);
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
      fields: () => [{ name: "type", label: "Kind of record", kind: "select", optional: true, options: [...RECORD_KINDS] }],
    },
  },
  evidence: Object.fromEntries(RECORD_KINDS.map((k) => [k, RECORDS[k].spec])),
  checkEntity(e, _rules, err) {
    if (e.kind !== "source" || e.attrs["sourceType"] !== BUSINESS_RECORDS) return;
    if (keptBy(e).size === 0) err(["attrs"], `A business_records source needs attrs.${KEEPS}: the kinds of record it keeps (${RECORD_KINDS.join(", ")})`);
    if (coveredLocations(e).size === 0 && !e.links.some((l) => l.rel === "owned_by")) err(["links"], `A business_records source needs a "covers" link to a place, or an "owned_by" link to the business`);
  },
  checkProvenance: checkRecord,
};
