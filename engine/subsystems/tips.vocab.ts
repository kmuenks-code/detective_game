import { z } from "zod";
import { tokensIn } from "../model/interview";
import { EntityId } from "../model/ids";
import { refIf, type Vocabulary } from "./vocab-types";

export const TIPS = "tips";
/** The source type of the tip line. */
export const TIP_LINE = "tip_line";
export const TIP_CALL = "tip_call";
/** The tip line's own number. */
export const TIP_NUMBER = "number";

export const MEDIA_ID = "media";
export const PUBLIC_APPEAL = "public_appeal";

const text = z.string().trim().min(1);

export const TIPS_VOCABULARY: Vocabulary = {
  owner: TIPS,
  sourceTypes: { [TIP_LINE]: { doc: "The public tip line. A case that lists tips has exactly one (in the case or its setting)." } },
  attrs: [
    {
      name: TIP_NUMBER,
      kinds: ["source"],
      sourceTypes: [TIP_LINE],
      schema: z.string().regex(/^[0-9]+(?:-[0-9]+)*$/, 'Expected a phone number like "555-0142"'),
      public: true,
      identifier: "phone",
      doc: "The tip line's number, as callers' phone records show it.",
    },
  ],
  eventTypes: {
    [TIP_CALL]: {
      presence: "remote",
      living: true,
      payload: z.strictObject({ claim: text, name: text.optional() }),
      said: ["claim"],
      refs: (p) => (typeof p["claim"] === "string" ? tokensIn(p["claim"]).flatMap(({ token }) => (token?.kind === "entity" ? refIf("claim", token.id) : [])) : []),
      doc: "Someone phones the tip line. Actors: the caller, and their phone. `claim` is what they say, with `{id|words}` tokens as in interview text; `name` is the name they give, if any. `conveys` lists the facts they claim: they must know each by then, or be lying with it.",
    },
  },
};

export const MEDIA_VOCABULARY: Vocabulary = {
  owner: MEDIA_ID,
  eventTypes: {
    [PUBLIC_APPEAL]: {
      presence: "remote",
      payload: z.strictObject({ about: EntityId }),
      refs: (p) => refIf("about", p["about"]),
      doc: "The public is asked about someone or something (`about`). Logged by the engine when the player makes an appeal; a case can log one of its own. For a while the tip line hears more, and about that.",
    },
  },
};
