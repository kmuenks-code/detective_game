import { z } from "zod";
import { CharId } from "../model/ids";
import { OffenseDisposition, OffenseLevel } from "../model/offense";
import { refIf, type Vocabulary } from "./vocab-types";

export const POLICE_RECORDS = "police_records";
export const OFFENSE = "criminal_offense";
export const FIELD_CONTACT = "police_field_contact";
export const MISSING_PERSON = "missing_person_report";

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
    // No records come from these yet (milestone 8: tickets, incident reports, calls for service).
    parking_ticket: { presence: "colocated", doc: "A parking ticket is written for a vehicle." },
    report_filed: { presence: "colocated", doc: "A police report is filed." },
  },
};
