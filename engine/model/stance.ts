import { z } from "zod";

/**
 * How a character feels about talking to the player (DESIGN §6.4). Three small numbers owned by the
 * world runtime. The player never sees them: they show only in how a person words an answer, and
 * in what they are willing to say.
 */

export const STANCE_AXES = ["cooperation", "nervousness", "trust"] as const;
export const StanceAxis = z.enum(STANCE_AXES);
export type StanceAxis = z.infer<typeof StanceAxis>;

export const STANCE_MAX = 3;

const Level = z.number().int().min(0).max(STANCE_MAX);

export const Stance = z.strictObject({ cooperation: Level, nervousness: Level, trust: Level });
export type Stance = z.infer<typeof Stance>;

const Change = z.number().int().min(-STANCE_MAX).max(STANCE_MAX).optional();

/** How something the player does moves a stance. */
export const StanceChange = z.strictObject({ cooperation: Change, nervousness: Change, trust: Change });
export type StanceChange = z.infer<typeof StanceChange>;

/** A stance after a change, kept within 0 to STANCE_MAX. */
export function changeStance(s: Stance, d: StanceChange): Stance {
  const move = (v: number, by: number | undefined) => Math.min(STANCE_MAX, Math.max(0, v + (by ?? 0)));
  return {
    cooperation: move(s.cooperation, d.cooperation),
    nervousness: move(s.nervousness, d.nervousness),
    trust: move(s.trust, d.trust),
  };
}
