import { z } from "zod";
import { Condition } from "./condition";
import { OutcomeId } from "./ids";

/**
 * A named ending. Outcomes are checked from highest `priority` down; the first whose trigger
 * holds wins. Terminal outcomes end the case immediately (fail states).
 */
export const OutcomeDef = z.strictObject({
  id: OutcomeId,
  label: z.string().min(1),
  trigger: Condition,
  priority: z.number().int(),
  terminal: z.boolean(),
});
export type OutcomeDef = z.infer<typeof OutcomeDef>;
