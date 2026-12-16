import { z } from "zod";
import type { Vocabulary } from "./vocab-types";

export const CANVASS = "canvass";
export const CANVASS_EVENT = "canvass";
/** The households at a place. */
export const DOORS = "doors";
export const LIVES_NEAR = "lives_near";

export const CANVASS_VOCABULARY: Vocabulary = {
  owner: CANVASS,
  attrs: [
    {
      name: DOORS,
      kinds: ["location"],
      schema: z.number().int().min(1).max(60),
      doc: "How many households a canvass here tries. At an area (an apartment complex, a street) they live there; at a private home they are its neighbors. The people the case puts there count, and ordinary people fill the rest when the case is baked. Give the place an `address` or a name people would put on a form: it is on their licenses.",
    },
  ],
  links: {
    [LIVES_NEAR]: { from: ["character"], to: ["location"], doc: "Lives next to this private home: a canvass there finds them. Someone who lives at an area a canvass covers needs only `lives_at`." },
  },
  eventTypes: {
    [CANVASS_EVENT]: {
      presence: "remote",
      living: true,
      payload: z.strictObject({}),
      observable: false,
      doc: "The player goes from door to door at a place. Logged by the engine; every statement taken there derives from it. Actors: everyone who answered.",
    },
  },
};
