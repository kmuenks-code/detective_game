import { z } from "zod";
import type { WorldEvent } from "./event";
import { CharId } from "./ids";
import type { GameTime } from "./time";

/**
 * Someone dies. From the event on (from its end, if it lasts) they do, say, learn and answer
 * nothing; what is left of them can still be moved, seen and found. The player isn't told: whoever
 * asks for them hears what they'd hear about anyone who can't be reached.
 */
export const DEATH = "death";

export const DeathPayload = z.strictObject({
  /** Who dies. They are one of the event's actors too; anyone else there saw it. */
  deceased: CharId,
  /** The author's note on what killed them. No record shows it yet. */
  cause: z.string().trim().min(1).optional(),
});

/** Whose death an event is, and when they are dead. */
export function deathIn(e: Pick<WorldEvent, "type" | "t" | "tEnd" | "payload">): { who: string; t: GameTime } | undefined {
  return e.type === DEATH ? { who: String(e.payload["deceased"]), t: e.tEnd ?? e.t } : undefined;
}

/** Everyone who dies in a log, and when. */
export function deathsIn(events: Iterable<WorldEvent>): Map<string, GameTime> {
  const out = new Map<string, GameTime>();
  for (const e of events) {
    const d = deathIn(e);
    if (d && d.t < (out.get(d.who) ?? Number.POSITIVE_INFINITY)) out.set(d.who, d.t);
  }
  return out;
}
