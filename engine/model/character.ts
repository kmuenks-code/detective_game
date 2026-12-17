import { z } from "zod";
import { Condition } from "./condition";
import { CharId, EntityId, FactId, LocId } from "./ids";
import { ConsentAuthority, entityBaseShape } from "./entity";
import { InterviewProfile, TopicMatch } from "./interview";

export const CaseRole = z.enum([
  "victim",
  "perpetrator",
  "conspirator",
  "witness",
  "beneficiary",
  "bystander",
  "red_herring",
]);
export type CaseRole = z.infer<typeof CaseRole>;

export const DisclosureLevel = z.enum(["volunteer", "if_asked", "if_pressed", "if_confronted", "never"]);
export type DisclosureLevel = z.infer<typeof DisclosureLevel>;

export const Belief = z.enum(["true", "false", "distorted", "uncertain"]);
export type Belief = z.infer<typeof Belief>;

export const Disclosure = z.strictObject({
  default: DisclosureLevel,
  /**
   * Any of these unlocks disclosure (evidence, stance, time elapsed...). `hasEvidenceMatching` here
   * means a record the player has *shown* this character, not one they merely hold.
   */
  unlockedBy: z.array(Condition).optional(),
  /** A false fact the character asserts instead, until the truth is unlocked. */
  lieWith: FactId.optional(),
  /** Only these questions reach it. Without them, open questions about what the fact is `about` do. */
  topics: z.array(TopicMatch).min(1).optional(),
});
export type Disclosure = z.infer<typeof Disclosure>;

export const KnowledgeEntry = z
  .strictObject({
    factId: FactId,
    belief: Belief,
    /** How a distorted memory differs, e.g. `{ "timeOffsetMinutes": 20 }`. */
    distortion: z.record(z.string(), z.json()).optional(),
    /**
     * An in-world lie: the character made up this false fact and tells it to other characters as
     * true (a cover story for an accomplice). Needs `belief: "false"`; needs no source event; lets
     * the character `conveys` it. Not counted in `noise.deliberateLies`, which counts lies told to
     * the player (`lieWith`).
     */
    asserts: z.boolean().optional(),
    disclosure: Disclosure,
  })
  .refine((k) => !k.asserts || k.belief === "false", {
    message: 'asserts means the character knows the fact is false: use belief "false"',
    path: ["belief"],
  });
export type KnowledgeEntry = z.infer<typeof KnowledgeEntry>;

export const Secret = z.strictObject({
  factId: FactId,
  relatedToCase: z.boolean(),
  /** 0 = shares it readily, 1 = protects it at any cost. */
  protectiveness: z.number().min(0).max(1),
});
export type Secret = z.infer<typeof Secret>;

/** A recurring block in a character's day. Minutes since midnight; `days` 0 = Sunday. Used by generators (milestone 2). */
export const RoutineBlock = z
  .strictObject({
    from: z.number().int().min(0).max(1440),
    to: z.number().int().min(0).max(1440),
    location: LocId,
    activity: z.string().optional(),
    days: z.array(z.number().int().min(0).max(6)).min(1).optional(),
  })
  .refine((b) => b.to > b.from, { message: "`to` must be after `from` (split blocks that cross midnight)", path: ["to"] });
export type RoutineBlock = z.infer<typeof RoutineBlock>;

/** Something a character did that they can be arrested for, and the facts that make it up. Hidden. */
export const Charge = z.strictObject({ charge: z.string().trim().min(1), facts: z.array(FactId).min(1) });
export type Charge = z.infer<typeof Charge>;

export const Profile = z.strictObject({
  age: z.number().int().min(0),
  /** Employer (organization entity), if any. */
  job: EntityId.optional(),
  personality: z.array(z.string()).default([]),
  routine: z.array(RoutineBlock).default([]),
});
export type Profile = z.infer<typeof Profile>;


/**
 * A character is an entity with a mind. Knowledge can be written inline or in the case's
 * `knowledge/` folder; the loader merges both. Behavior rules live in `behaviors/` with an `owner`.
 */
export const Character = z.strictObject({
  id: CharId,
  kind: z.literal("character"),
  name: z.string().min(1),
  ...entityBaseShape,
  profile: Profile,
  motivations: z.array(z.string()).default([]),
  secrets: z.array(Secret).default([]),
  caseRole: CaseRole,
  knowledge: z.array(KnowledgeEntry).default([]),
  /** Records they may lawfully consent to release (DESIGN §6.3). */
  consentAuthority: z.array(ConsentAuthority).default([]),
  /**
   * Records they would hand over although they have no authority to. Nothing the player sees says
   * so: the records show who consented, and can't support a finding.
   */
  offers: z.array(ConsentAuthority).optional(),
  /** What they can be arrested for. A court wants a cited record that supports one of these facts. */
  charges: z.array(Charge).min(1).optional(),
  /** How they take to being interviewed, where it differs from world rules. */
  interview: InterviewProfile.optional(),
});
export type Character = z.infer<typeof Character>;

/** A file entry in `knowledge/`: one character's knowledge, kept apart from `world/`. */
export const KnowledgeSet = z.strictObject({
  character: CharId,
  entries: z.array(KnowledgeEntry).min(1),
});
export type KnowledgeSet = z.infer<typeof KnowledgeSet>;
