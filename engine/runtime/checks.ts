import type { BakedCase } from "../bake/bake";
import type { PlayerState } from "../model/state";
import { isAnswered } from "../player/report";
import { INTERVIEW_RESOLVER } from "../subsystems/interviews";
import { evidenceOf } from "../subsystems/registry";

/**
 * Checks a finding can cite by themselves (DESIGN §6.7): what the player asked of something that
 * keeps records, once it has answered, whatever it found. There is no record of something that
 * didn't happen, so the check that came back empty stands in for one.
 */
export function canCite(baked: BakedCase, player: Pick<PlayerState, "log" | "pendingRequests" | "inbox">, seq: number): boolean {
  const entry = player.log[seq];
  const action = entry && baked.actions.get(entry.actionId);
  if (!entry || !action || action.resolve === INTERVIEW_RESOLVER || action.authorization?.needsCharge) return false;
  return Object.keys(evidenceOf(baked.vocabulary, action.subsystem)).length > 0 && isAnswered(player, entry);
}

/** The records a request brought in: their ids carry its number. */
export function recordsOf(player: Pick<PlayerState, "evidence">, seq: number): string[] {
  return Object.keys(player.evidence).filter((id) => id.includes(`:ev.r${seq}_`));
}
