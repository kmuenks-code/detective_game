import { z } from "zod";
import { Condition } from "./condition";
import { OutcomeId } from "./ids";

/**
 * A named ending. Outcomes are checked from highest `priority` down; the first whose trigger
 * holds wins. Terminal outcomes end the case immediately (fail states). The others are checked when
 * the player files their report, or when the clock runs out.
 */
export const OutcomeDef = z.strictObject({
  id: OutcomeId,
  /** The author's name for it. Never shown to the player. */
  label: z.string().min(1),
  /** What the player reads when the case closes this way. It gives nothing away (DESIGN §6.7). */
  text: z.string().trim().min(1),
  trigger: Condition,
  priority: z.number().int(),
  terminal: z.boolean(),
  /** The best ending. `case:solve` proves it can be reached. Only for tools: the game never reads it. */
  goal: z.boolean().default(false),
});
export type OutcomeDef = z.infer<typeof OutcomeDef>;
