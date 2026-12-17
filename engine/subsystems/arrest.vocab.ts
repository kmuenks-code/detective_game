import { z } from "zod";
import { policeWork } from "./physical.vocab";
import type { Vocabulary } from "./vocab-types";

export const ARREST = "arrest";
export const ARRESTED = "arrested";

export const ARREST_VOCABULARY: Vocabulary = {
  owner: ARREST,
  eventTypes: { [ARRESTED]: policeWork("The police arrest someone (the actor).", z.strictObject({ charges: z.array(z.string()) })) },
};
