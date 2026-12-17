import type { EntityId, CharId } from "../model/ids";
import type { WorldEvent } from "../model/event";
import type { GameTime } from "../model/time";
import { RELOCATED } from "../subsystems/core.vocab";
import type { Sim } from "./sim";

/**
 * Arrests (DESIGN §6.3). From the moment someone is in custody:
 *
 *   - what they would have done later doesn't happen: their events are dropped, whether the log
 *     already had them or a rule or scheduled change was about to add them
 *   - behavior rules they own neither fire nor land
 *   - they can always be reached for an interview, where the usual rules apply
 *
 * What others do goes on. A rule that depends on them without naming them as its owner says so
 * with `unless: { inCustody }`.
 */

/** When someone was arrested, if they were. */
export function arrestedAt(sim: Sim, who: string | undefined): GameTime | undefined {
  return sim.s.player.custody.find((c) => c.who === who)?.at;
}

/** Whose thing it is: the person using, holding, owning or registered for it. */
const OWNERSHIP: ReadonlySet<string> = new Set(["used_by", "held_by", "owned_by", "registered_to"]);

/**
 * Whether an arrest kept an event from happening: the person was to take part, or, where it names
 * nobody, it was something of theirs doing it (a payment from their card). Being moved is done to a
 * thing, not by it.
 */
export function prevented(sim: Sim, e: Pick<WorldEvent, "type" | "actors">, t: GameTime): boolean {
  const { custody } = sim.s.player;
  if (custody.length === 0) return false;
  const kept = (who: string) => custody.some((c) => c.who === who && c.at < t);
  if (e.actors.some(kept)) return true;
  if (e.type === RELOCATED || e.actors.some((a) => sim.b.entities.get(a)?.kind === "character")) return false;
  return e.actors.some((a) => sim.b.entities.get(a)?.links.some((l) => OWNERSHIP.has(l.rel) && kept(l.to)));
}

/** Puts someone in custody, and takes what they would have done out of what is to come. */
export function takeIntoCustody(sim: Sim, who: CharId): void {
  const { player, world } = sim.s;
  if (arrestedAt(sim, who) !== undefined) return;
  player.custody.push({ who, at: sim.now });
  const gone = world.appendedEvents.filter((e) => e.t > sim.now && prevented(sim, e, e.t));
  sim.dropEvents(new Set<string>(gone.map((e) => e.id)));
  sim.learnOf([who as EntityId]);
}
