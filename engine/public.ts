/**
 * The ONLY engine module ui/ may import (enforced by ESLint).
 *
 * Exports player-facing types and helpers. It must never export hidden data: `EvidenceHidden`,
 * relevance, `derivedFrom`, facts/truth, world runtime (counters, fired rules), behavior rules,
 * knowledge, or the loaded case. Add to this file deliberately.
 */
export type { EvidenceView } from "./model/evidence";
export type { LegalBasis, AuthorizationKind } from "./model/legal";
export type {
  PlayerState,
  PlayerEvidenceEntry,
  ActionLogEntry,
  ActionResultCode,
  PendingRequest,
  InboxItem,
  CaseEnd,
  TimeWindow,
} from "./model/state";
// Runtime (milestone 3): what the player can do and what came of it. GameState itself is NOT
// exported: it holds the hidden WorldRuntime. The UI will drive games through a facade that
// hands it only PlayerState (milestone 4).
export type { Command, ActCommand, WaitCommand } from "./runtime/commands";
export type { ActionOffer, ActionResult } from "./runtime/game";
export type { GameTime, Duration } from "./model/time";
export { formatGameTime, MINUTE, HOUR, DAY } from "./model/time";
