import { z } from "zod";
import { EntityId } from "../model/ids";
import { refIf, type Vocabulary } from "./vocab-types";

export const PHONE = "phone";
/** The source type of the phone company: it keeps call records, texts and the towers' logs. */
export const CARRIER = "phone_carrier";

export const PHONE_NUMBER = "number";
export const LINE = "line";
export const OWNED_BY = "owned_by";
export const USED_BY = "used_by";

export const CALL = "call";
export const TEXT = "text";
export const MESSAGES_DELETED = "messages_deleted";
/** Derived at bake, one per phone: whose name the number is in. */
export const PHONE_SERVICE = "phone_service";

/** World-rules keys: how long the company keeps each kind of record, and how reliable it is. */
export const RETENTION = { calls: "call_records", wording: "text_wording", locations: "phone_locations" } as const;

const text = z.string().trim().min(1);

export const PHONE_VOCABULARY: Vocabulary = {
  owner: PHONE,
  attrs: [
    {
      name: PHONE_NUMBER,
      kinds: ["phone"],
      schema: z.string().regex(/^[0-9]+(?:-[0-9]+)*$/, 'Expected a phone number like "555-0142"'),
      public: true,
      identifier: "phone",
      doc: "The phone number. Left out, one is drawn when the case is baked.",
    },
    { name: LINE, kinds: ["phone"], schema: z.enum(["personal", "business"]), doc: "Personal or business line." },
  ],
  sourceTypes: { [CARRIER]: { doc: "The phone company: numbers and subscribers, call records, texts, and which towers phones used. A case has one." } },
  eventTypes: {
    [CALL]: {
      presence: "remote",
      living: true,
      phones: 2,
      payload: z.strictObject({ answered: z.boolean().optional(), instruction: text.optional() }),
      doc: "A phone call. Actors: exactly two phones, the caller's first, and whoever spoke. `answered: false` is a missed call. `instruction` is the author's note on what was said; no record shows it.",
    },
    [TEXT]: {
      presence: "remote",
      living: true,
      phones: 2,
      payload: z.strictObject({ content: text }),
      doc: "A text message. Actors: exactly two phones, the sender's first, and whoever wrote or read it. `content` is its wording, which takes a warrant.",
    },
    [MESSAGES_DELETED]: {
      presence: "remote",
      living: true,
      phones: 1,
      payload: z.strictObject({ thread_with: EntityId }),
      refs: (p) => refIf("thread_with", p["thread_with"]),
      doc: "Someone deletes the texts between their phone (an actor) and `thread_with` (a phone). From then on, that phone's texts come back without their wording.",
    },
    [PHONE_SERVICE]: { presence: "remote", phones: 1, doc: "A phone number in someone's name. Derived at bake from each phone's `owned_by` and `used_by` links." },
  },
};
