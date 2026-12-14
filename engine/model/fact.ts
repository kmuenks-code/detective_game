import { z } from "zod";
import { FactId } from "./ids";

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
});
export type Fact = z.infer<typeof Fact>;
