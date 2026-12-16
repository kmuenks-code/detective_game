import { z } from "zod";
import { CharId, EntityId, parseId } from "../model/ids";
import { OffenseDisposition, OffenseLevel } from "../model/offense";
import { GameTime } from "../model/time";
import { Party, partyRef, refIf, type Vocabulary } from "./vocab-types";

export const POLICE_RECORDS = "police_records";
export const OFFENSE = "criminal_offense";
export const FIELD_CONTACT = "police_field_contact";
export const MISSING_PERSON = "missing_person_report";
export const INCIDENT = "report_filed";
export const SERVICE_CALL = "service_call";
export const PARKING_TICKET = "parking_ticket";
export const ARREST_WARRANT = "arrest_warrant";

/** The number a call for service goes to, as the caller's phone records show it. */
export const EMERGENCY_NUMBER = "911";

export const REPORT_STATUS = ["open", "closed", "unfounded"] as const;

const text = z.string().min(1);

export const POLICE_VOCABULARY: Vocabulary = {
  owner: POLICE_RECORDS,
  sourceTypes: {
    [POLICE_RECORDS]: { doc: "The police department's own records. A case that lists police_records has exactly one (in the case or its setting)." },
  },
  eventTypes: {
    [OFFENSE]: {
      presence: "remote",
      payload: z.strictObject({ charge: text, level: OffenseLevel, disposition: OffenseDisposition }),
      doc: "An offense on someone's criminal record. One actor: the person charged.",
    },
    [FIELD_CONTACT]: {
      presence: "remote",
      living: true,
      payload: z.strictObject({ reason: text.optional(), outcome: text.optional() }),
      doc: "A police field contact: officers stop and identify people without charging them. Actors: everyone identified; the record names them all.",
    },
    [MISSING_PERSON]: {
      presence: "remote",
      living: true,
      payload: z.strictObject({ subject: CharId }),
      refs: (p) => refIf("subject", p["subject"]),
      doc: "Someone (the actor) reports `payload.subject` missing and describes them. List it in the manifest's recordsAtStart if the player opens the case holding it.",
    },
    [INCIDENT]: {
      presence: "colocated",
      payload: z.strictObject({
        offense: text,
        reportedBy: Party.optional(),
        victims: z.array(Party).min(1).optional(),
        vehicle: EntityId.refine((id) => parseId(id)?.kind === "veh", { message: "Expected a vehicle id (veh)" }).optional(),
        occurred: GameTime.optional(),
        address: text.optional(),
        summary: text.optional(),
        status: z.enum(REPORT_STATUS).optional(),
      }),
      refs: (p) => [
        ...partyRef("reportedBy", p["reportedBy"]),
        ...(Array.isArray(p["victims"]) ? p["victims"].flatMap((v, i) => partyRef(`victims.${i}`, v)) : []),
        ...refIf("vehicle", p["vehicle"]),
      ],
      doc: "An incident report: what was reported (`offense`), where (`location`, or `address` as plain text) and when it `occurred` (time notation; the report itself is made at t). Actors: whoever gave it there, the first person being the one who reported it. Where nobody needs placing, leave the actors out and name them in `reportedBy`. `status` is open unless it says otherwise.",
    },
    [SERVICE_CALL]: {
      presence: "remote",
      living: true,
      payload: z.strictObject({ nature: text, caller: Party.optional(), outcome: text.optional(), address: text.optional() }),
      refs: (p) => partyRef("caller", p["caller"]),
      doc: "Someone calls the police to a place (`location`, or `address` as plain text). Actors: the caller, and their phone if they used one: its call records then show the call. Without a caller it was anonymous.",
    },
    [PARKING_TICKET]: {
      presence: "colocated",
      requiresLocation: true,
      vehicles: 1,
      payload: z.strictObject({ violation: text, fine: z.number().min(0).optional() }),
      doc: "A parking ticket is written for a vehicle (the actor), which stands at `location`.",
    },
    [ARREST_WARRANT]: {
      presence: "remote",
      payload: z.strictObject({ charge: text }),
      doc: "A warrant for someone's arrest (the actor), issued at t. With a tEnd, it was cleared then.",
    },
  },
};
