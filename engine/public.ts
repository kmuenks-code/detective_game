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
  PendingRequest,
} from "./model/state";
export type { GameTime, Duration } from "./model/time";
export { formatGameTime, MINUTE, HOUR, DAY } from "./model/time";
