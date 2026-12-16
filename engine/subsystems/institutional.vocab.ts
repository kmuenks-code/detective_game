import { z } from "zod";
import { EntityId, parseId } from "../model/ids";
import { refIf, type Vocabulary } from "./vocab-types";

export const INSTITUTIONAL = "institutional";
/** The source type of a hospital, jail, shelter or morgue: who it has, or had. */
export const INSTITUTION_RECORDS = "institution_records";
export const INSTITUTION = "institution";
export const INSTITUTIONS = ["hospital", "jail", "shelter", "morgue"] as const;

export const INSTITUTION_STAY = "institution_stay";

export const INSTITUTIONAL_VOCABULARY: Vocabulary = {
  owner: INSTITUTIONAL,
  sourceTypes: { [INSTITUTION_RECORDS]: { doc: "A hospital, jail, shelter or morgue, as someone who answers the question whether a person is there." } },
  attrs: [{ name: INSTITUTION, kinds: ["source"], sourceTypes: [INSTITUTION_RECORDS], schema: z.enum(INSTITUTIONS), doc: "Which kind of institution it is." }],
  eventTypes: {
    [INSTITUTION_STAY]: {
      presence: "remote",
      payload: z.strictObject({ institution: EntityId.refine((id) => parseId(id)?.kind === "src", { message: "Expected a source id (src)" }), status: z.string().trim().min(1).optional() }),
      refs: (p) => refIf("institution", p["institution"]),
      doc: "An institution has someone, under their own name, from t to tEnd (or still). Actors: the person. `status` is what it tells the police (\"admitted\", \"booked, awaiting a hearing\"), never anything medical. It places nobody: log how they got there separately.",
    },
  },
};
