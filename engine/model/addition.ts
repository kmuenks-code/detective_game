import { z } from "zod";
import { CaseRole, Character, Secret } from "./character";
import { Attrs, ConsentAuthority, Link } from "./entity";
import { EntityId, LocId } from "./ids";
import { InterviewProfile } from "./interview";

/**
 * What a setting may say about a person: who they are, for every case. What they have to do with a
 * case (secrets, knowledge, a role, where they are at T0) the case adds.
 */
export const SettingCharacter = z.preprocess((raw, ctx) => {
  if (typeof raw !== "object" || raw === null) return raw;
  for (const key of CASE_ONLY) {
    if (key in raw) ctx.addIssue({ code: "custom", path: [key], message: `A setting says who someone is, not their part in a case: put "${key}" in the case's world/ additions`, input: raw });
  }
  return { ...raw, caseRole: "bystander" };
}, Character);

const CASE_ONLY = ["secrets", "knowledge", "motivations", "caseRole", "offers", "interview", "initialLocation"] as const;

/**
 * What a case adds to a person, place or thing its setting defines (`world/`, `additions`). It can't
 * change anything the setting already says: attributes, a starting location or a one-of-a-kind link
 * that is there already is an error.
 */
export const Addition = z.strictObject({
  /** The setting's entity, `campaign:…`. Each gets one entry. */
  to: EntityId,
  attrs: Attrs.default({}),
  links: z.array(Link).default([]),
  initialLocation: LocId.optional(),
  /** People and organizations: more records they may consent to release. */
  consentAuthority: z.array(ConsentAuthority).default([]),
  // People only, as in world/ characters:
  motivations: z.array(z.string()).optional(),
  secrets: z.array(Secret).optional(),
  caseRole: CaseRole.optional(),
  offers: z.array(ConsentAuthority).optional(),
  interview: InterviewProfile.optional(),
});
export type Addition = z.infer<typeof Addition>;

/** The fields only a person has. */
export const PERSON_FIELDS = ["motivations", "secrets", "caseRole", "offers", "interview"] as const satisfies readonly (keyof Addition)[];
