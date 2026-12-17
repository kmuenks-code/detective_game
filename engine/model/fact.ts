import { z } from "zod";
import { EvidenceMatch } from "./condition";
import { FactAbsence, FactClaim } from "./finding";
import { EntityId, FactId } from "./ids";

export const Importance = z.enum(["critical", "supporting", "minor", "none"]);
export type Importance = z.infer<typeof Importance>;

/**
 * A proposition about the world. `truth: false` facts exist so characters can assert them
 * (lies, mistaken beliefs). Hidden: used for assessment and validation, never shown in the UI.
 */
export const Fact = z.strictObject({
  id: FactId,
  statement: z.string().min(1),
  truth: z.boolean(),
  importance: Importance,
  /** Who and what it concerns: an open question about one of these reaches it (DESIGN §6.4). */
  about: z.array(EntityId).default([]),
  /** How a finding can state it. A fact somebody's `charges` name can be stated by accusing them too. */
  claims: z.array(FactClaim).default([]),
  /** Checks that show it by finding nothing (no ticket in their name). */
  absences: z.array(FactAbsence).default([]),
  /**
   * Records that only point to it: a car going by, a call without its words. One that matches doesn't show
   * the fact by itself, even if its event establishes it; several of different kinds do together
   * (`Sentence.pointerKinds`). It can also name records whose events don't establish the fact.
   * Only the report cares: a court takes a pointer like any other record.
   */
  pointers: z.array(EvidenceMatch).default([]),
  /**
   * For a false fact: the true ones that expose it. A lie is exposed by the fact it covers, so only a
   * false tip needs this. Only for tools (`case:solve`): the game never reads it.
   */
  refutedBy: z.array(FactId).min(1).optional(),
});
export type Fact = z.infer<typeof Fact>;
