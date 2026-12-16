import { z } from "zod";
import type { Vocabulary } from "./vocab-types";

export const INTERVIEW = "interview";

export const INTERVIEWS_VOCABULARY: Vocabulary = {
  owner: "interviews",
  eventTypes: {
    [INTERVIEW]: {
      presence: "remote",
      living: true,
      payload: z.strictObject({}),
      observable: false,
      doc: "The player talks to someone. Logged by the engine when an interview starts; every statement derives from it. Actors: the person interviewed.",
    },
  },
};
