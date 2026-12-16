import { z } from "zod";
import { EntityId, LocId, parseId } from "../model/ids";
import { BUSINESS_FORMS, BUSINESS_STATUS, COURT_KINDS, LICENSE_STATES, TRANSFERS } from "../model/public-record";
import { Party, partyRef, refIf, type Vocabulary } from "./vocab-types";

export const PUBLIC_RECORDS = "public_records";

export const COUNTY = "county";
export const STATE = "state";
export const HOUSING = "housing";
export const PROFESSION = "profession";
export const REGISTERED_AS = "registeredAs";
export const PARCEL_OF = "parcel_of";
export const OWNS = "owns";

export const DEED = "deed_recorded";
export const BUSINESS_FILING = "business_filing";
export const LICENSE_STATUS = "license_status_change";
export const COURT_FILING = "court_filing";

const text = z.string().trim().min(1);

const parties = (key: string, v: unknown) => (Array.isArray(v) ? v.flatMap((x, i) => partyRef(`${key}.${i}`, x)) : partyRef(key, v));

export const PUBLIC_VOCABULARY: Vocabulary = {
  owner: PUBLIC_RECORDS,
  sourceTypes: {
    [PUBLIC_RECORDS]: {
      doc: "The public registers: deeds, businesses, professional licenses, court filings and whatever else is declared as public. A case that lists public_records has exactly one (in the case or its setting). Its `county` and `state` are those of any place or address sold that has none of its own.",
    },
  },
  attrs: [
    { name: COUNTY, kinds: ["location", "property"], schema: text, public: true, doc: "County, for deeds." },
    { name: STATE, kinds: ["property"], schema: text, public: true, doc: "State, for deeds." },
    { name: COUNTY, kinds: ["source"], sourceTypes: [PUBLIC_RECORDS], schema: text, doc: "The county of places and addresses that have none of their own." },
    { name: STATE, kinds: ["source"], sourceTypes: [PUBLIC_RECORDS], schema: text, doc: "The state of places and addresses that have none of their own." },
    { name: HOUSING, kinds: ["character"], schema: z.enum(["owns", "rents"]), doc: "Whether they own the home they live in: an owner has a deed on record. Drawn when left out." },
    { name: PROFESSION, kinds: ["character"], schema: text, doc: "A profession that takes a license (\"Physician\"), as the license has it. They are given an active one, long ago; a `license_status_change` changes it." },
    { name: REGISTERED_AS, kinds: ["organization"], schema: z.enum([...BUSINESS_FORMS, "none"]), doc: "What kind of business its registration says it is. `none`: it isn't registered (a government office). Drawn when left out." },
  ],
  links: {
    [PARCEL_OF]: { from: ["property"], to: ["location"], single: true, doc: "The land parcel a place stands on: whoever finds its deed finds the place." },
  },
  eventTypes: {
    [DEED]: {
      presence: "remote",
      payload: z
        .strictObject({
          property: EntityId.refine((id) => parseId(id)?.kind === "prop", { message: "Expected a property id (prop)" }).optional(),
          place: LocId.optional(),
          address: text.optional(),
          [COUNTY]: text.optional(),
          [STATE]: text.optional(),
          from: Party.optional(),
          to: Party,
          how: z.enum(TRANSFERS),
          price: z.number().positive().optional(),
        })
        .refine((p) => p.property !== undefined || p.place !== undefined || p.address !== undefined, { message: "Say what changed hands: a `property`, a `place` or an `address`" }),
      refs: (p) => [...refIf("property", p["property"]), ...refIf("place", p["place"]), ...partyRef("from", p["from"]), ...partyRef("to", p["to"])],
      doc: "A property changes hands and the deed is recorded. `from` and `to`: a character, an organization, or plain text as the deed has it (\"Estate of ...\"). What it is: a `property` (its address, county and state, and the place it is the parcel of), a `place`, or just an `address`. A deed to someone replaces the one their home would get by itself.",
    },
    [BUSINESS_FILING]: {
      presence: "remote",
      payload: z.strictObject({ name: text.optional(), form: z.enum(BUSINESS_FORMS).optional(), owners: z.array(Party).default([]), agent: Party.optional(), status: z.enum(BUSINESS_STATUS).optional() }),
      refs: (p) => [...parties("owners", p["owners"]), ...partyRef("agent", p["agent"])],
      doc: "A business registers, or changes its registration. Actor: the organization; or give a `name` for one that exists only on paper. `agent`: who takes its legal mail. The latest filing is the one on record. Every organization that isn't part of another gets one by itself, in the name of whoever `owns` it.",
    },
    [LICENSE_STATUS]: {
      presence: "remote",
      payload: z.strictObject({ profession: text.optional(), status: z.enum(LICENSE_STATES), reason: text.optional() }),
      doc: "A professional license changes status. Actor: who holds it. `profession` defaults to their `profession` attribute.",
    },
    [COURT_FILING]: {
      presence: "remote",
      payload: z.strictObject({ kind: z.enum(COURT_KINDS), filedBy: Party, against: Party.optional(), about: text.optional(), outcome: text.optional() }),
      refs: (p) => [...partyRef("filedBy", p["filedBy"]), ...partyRef("against", p["against"])],
      doc: "Someone files a case with a court at t. With a tEnd it was closed then, with `outcome`; until then it is open. Criminal cases come from `criminal_offense` events instead.",
    },
  },
};
