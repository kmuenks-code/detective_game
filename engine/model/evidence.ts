import { z } from "zod";
import { CharId, EntityId, EvId, EvtId, FactId, LocId, Slug, SubsystemId } from "./ids";
import { AuthorizationKind, ImproperReason } from "./legal";
import { GameTime } from "./time";

/**
 * Evidence is split in two so the UI can't leak hidden fields by accident:
 *
 * - `EvidenceView`: everything the player may see. Lives in PlayerState; exported from engine/public.
 * - `EvidenceHidden`: provenance and relevance. Lives in WorldRuntime, keyed by evidence id.
 *   Used only by validation and assessment. Never exported to ui/.
 */

export const Relevance = z.enum(["direct", "indirect", "background", "misleading"]);
export type Relevance = z.infer<typeof Relevance>;

export const EvidenceView = z.strictObject({
  id: EvId,
  /** A registered subsystem id (cctv, phone, business_records...). */
  category: SubsystemId,
  subtype: Slug,
  /** The camera, carrier, platform, witness or business the record came from. */
  source: EntityId,
  eventTime: GameTime.optional(),
  acquiredAt: GameTime,
  /** Only the characters identifiable in this record. */
  characters: z.array(CharId).default([]),
  locations: z.array(LocId).default([]),
  data: z.record(z.string(), z.json()).default({}),
  /** 0–1, provenance-based. The UI shows it in qualitative form. */
  reliability: z.number().min(0).max(1),
  /** The basis the player claimed for it. */
  legalBasis: AuthorizationKind.optional(),
  /** Who consented, when the basis is consent. */
  consentBy: EntityId.optional(),
});
export type EvidenceView = z.infer<typeof EvidenceView>;

export const EvidenceHidden = z.strictObject({
  evidenceId: EvId,
  /** World events this record was projected from. Always at least one: no standalone clues. */
  derivedFrom: z.array(EvtId).min(1, "Evidence must derive from at least one world event"),
  relevance: Relevance,
  /** Entities this record identifies (a legible full plate, a recognized face, a registration's owner). `shows` matches it. */
  identifies: z.array(EntityId).default([]),
  /**
   * The facts this record supports, when that is narrower than its events' (a statement tells one
   * fact of an event that established several; a lie supports none). Absent: all its events' facts.
   */
  supports: z.array(FactId).optional(),
  /** The action log `seq` of the request that produced it. */
  requestSeq: z.number().int().min(0).optional(),
  /** The claimed basis doesn't hold: conditions see the record as `improper`. */
  improper: ImproperReason.optional(),
});
export type EvidenceHidden = z.infer<typeof EvidenceHidden>;
