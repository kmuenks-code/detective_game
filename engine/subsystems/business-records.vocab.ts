import { z } from "zod";
import { LocId, Slug } from "../model/ids";
import { PAYMENTS, PICKUPS } from "../model/pharmacy";
import { Party, partyRef, type Vocabulary } from "./vocab-types";

export const BUSINESS_RECORDS = "business_records";

/** The engine's own kinds of business record: values of a source's `keeps`, and evidence subtypes. More can be declared as data (engine/model/vocabulary.ts). */
export const RECORD_KINDS = ["dispensing", "shift", "inventory_report", "shrink_adjustment", "maintenance_ticket", "order", "email"] as const;
export type RecordKind = (typeof RECORD_KINDS)[number];

export const KEEPS = "keeps";

const text = z.string().trim().min(1);

/** Names in payloads are a character's id, or plain text for someone who isn't in the case. Records show the name either way. */
export const BUSINESS_RECORDS_VOCABULARY: Vocabulary = {
  owner: BUSINESS_RECORDS,
  attrs: [
    {
      name: KEEPS,
      kinds: ["source"],
      sourceTypes: [BUSINESS_RECORDS],
      // Which kinds there are depends on the case: the subsystem checks them (business-records.ts).
      schema: z.array(Slug).min(1),
      doc: `The kinds of record this source keeps: ${RECORD_KINDS.join(", ")}, or one declared in vocabulary/. It has them for events at the places it \`covers\` and events its owner is an actor of.`,
    },
  ],
  links: {
    pharmacist_in_charge_at: { from: ["character"], to: ["organization"], doc: "The pharmacist responsible for a pharmacy's controlled-drug records." },
  },
  sourceTypes: { [BUSINESS_RECORDS]: { doc: "A business's internal records (dispensing log, schedules, reports, tickets, orders, email)." } },
  eventTypes: {
    dispense: {
      presence: "colocated",
      living: true,
      requiresLocation: true,
      payload: z.strictObject({
        patient: Party,
        prescriber: Party,
        drug: text,
        quantity: z.number().int().min(1),
        payment: z.enum(PAYMENTS),
        pickup: z.enum(PICKUPS),
        pharmacist: Party.optional(),
      }),
      refs: (p) => [...partyRef("patient", p["patient"]), ...partyRef("prescriber", p["prescriber"]), ...partyRef("pharmacist", p["pharmacist"])],
      doc: "A pharmacy fills a prescription. Actors: the pharmacist (or name them in `payload.pharmacist` when they needn't be placed there).",
    },
    shift: {
      presence: "remote",
      requiresLocation: true,
      payload: z.strictObject({ employee: Party, role: text }),
      refs: (p) => partyRef("employee", p["employee"]),
      doc: "A work shift as scheduled, from t to tEnd. It says who was meant to be there, so it places nobody.",
    },
    inventory_report: {
      presence: "colocated",
      living: true,
      payload: z.strictObject({ departments: z.array(text).min(1) }),
      doc: "An inventory report is made. `departments`: where stock came up short.",
    },
    shrink_adjustment: {
      presence: "colocated",
      living: true,
      payload: z.strictObject({ departments: z.array(text).min(1) }),
      doc: "Inventory is written off as shrink, in these departments.",
    },
    maintenance_ticket: {
      presence: "colocated",
      living: true,
      payload: z.strictObject({ item: text, status: z.enum(["open", "in_progress", "closed"]) }),
      doc: "A maintenance ticket is opened or updated.",
    },
    order: {
      presence: "remote",
      living: true,
      payload: z.strictObject({ item: text, customer: Party, deliverTo: z.union([LocId, text]).optional(), takenBy: Party.optional() }),
      refs: (p) => [...partyRef("customer", p["customer"]), ...partyRef("deliverTo", p["deliverTo"]), ...partyRef("takenBy", p["takenBy"])],
      doc: "A customer orders something from a business. `deliverTo` is a place of the case, which the record then makes known, or plain text; `takenBy` is who wrote it down. Give it the business as an actor, or the business's place as its location.",
    },
    email: {
      presence: "remote",
      living: true,
      payload: z.strictObject({ to: Party, subject: text, body: text.optional() }),
      refs: (p) => partyRef("to", p["to"]),
      doc: "An email sent by its first character actor. A business keeps those its organization is an actor of.",
    },
  },
};
