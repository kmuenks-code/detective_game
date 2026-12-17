import { z } from "zod";
import { Condition } from "./condition";
import { Effect } from "./effect";
import { CharId, RuleId, SchedId } from "./ids";
import { Duration, GameTime } from "./time";

/**
 * A reactive world behavior: when `trigger` becomes true, the effects fire after `delay` minutes.
 * Triggers cover player actions (`actionTaken`), clock times (`timeAfter`) and counter thresholds
 * (`counterAtLeast`), alone or combined. Escalation chains are rules gated on earlier rules
 * (`ruleFired`). Runtime semantics: milestone 3.
 */
export const BehaviorRule = z.strictObject({
  id: RuleId,
  /** The character whose behavior this is, if any. Once they are under arrest it neither fires nor lands. */
  owner: CharId.optional(),
  description: z.string().optional(),
  trigger: Condition,
  /** Fire at most once. Default true. */
  once: z.boolean().default(true),
  delay: Duration.default(0),
  /** Checked when the effects are about to land: if it holds, they don't (an arrest stopped them). */
  unless: Condition.optional(),
  effects: z.array(Effect).min(1),
});
export type BehaviorRule = z.infer<typeof BehaviorRule>;

/**
 * A timed world change: fires when the clock reaches `at` (possibly moved by `shiftScheduled`
 * effects). `when` is an optional guard checked at that moment; if false, the change is skipped.
 */
export const ScheduledChange = z.strictObject({
  id: SchedId,
  description: z.string().optional(),
  at: GameTime,
  when: Condition.optional(),
  effects: z.array(Effect).min(1),
});
export type ScheduledChange = z.infer<typeof ScheduledChange>;
