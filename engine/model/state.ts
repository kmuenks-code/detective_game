import { z } from "zod";
import { ActId, CaseNamespace, CtrId, EntityId, EvId, EvtId, FlagId, LocId, RuleId, SchedId } from "./ids";
import { EvidenceHidden, EvidenceView } from "./evidence";
import { GameTime } from "./time";

/**
 * Two stores, never mixed (DESIGN §2.5):
 *   WorldRuntime: engine-owned, hidden from the UI.
 *   PlayerState:  what the player has and has done. Safe for the UI.
 * Milestone 1 defines their shape for conditions and saves; milestone 3 drives them.
 */

// ---------- World runtime (hidden) ----------

export const FiredRule = z.strictObject({ id: RuleId, at: GameTime });

export const WorldRuntime = z.strictObject({
  counters: z.record(CtrId, z.number().int()),
  firedRules: z.array(FiredRule),
  /** Ids of reactive events appended to the log so far. */
  appendedEvents: z.array(EvtId),
  /** Current location of every movable entity, after relocations. */
  entityLocations: z.record(EntityId, LocId),
  /** Net minutes each scheduled change has been moved by `shiftScheduled`. */
  scheduleShifts: z.record(SchedId, z.number().int()),
  /** Hidden provenance of every evidence item handed to the player. */
  evidenceProvenance: z.record(EvId, EvidenceHidden),
});
export type WorldRuntime = z.infer<typeof WorldRuntime>;

// ---------- Player state (UI-safe) ----------

export const ActionLogEntry = z.strictObject({
  seq: z.number().int().min(0),
  actionId: ActId,
  target: EntityId.optional(),
  at: GameTime,
  /** Evidence cited to justify the action (subpoenas, warrants). */
  citations: z.array(EvId).default([]),
});
export type ActionLogEntry = z.infer<typeof ActionLogEntry>;

export const EvidenceStage = z.enum(["raw", "lead", "finding"]);

export const PlayerEvidenceEntry = z.strictObject({
  item: EvidenceView,
  stage: EvidenceStage.default("raw"),
  notes: z.string().default(""),
  tags: z.array(z.string()).default([]),
});
export type PlayerEvidenceEntry = z.infer<typeof PlayerEvidenceEntry>;

export const PendingRequest = z.strictObject({
  actionId: ActId,
  target: EntityId.optional(),
  requestedAt: GameTime,
  readyAt: GameTime,
});
export type PendingRequest = z.infer<typeof PendingRequest>;

export const PlayerState = z.strictObject({
  clock: GameTime,
  evidence: z.record(EvId, PlayerEvidenceEntry),
  /** Entities the player has learned exist (from the briefing, evidence or interviews). */
  knownEntities: z.array(EntityId),
  visited: z.array(LocId),
  pendingRequests: z.array(PendingRequest),
  /** Full history of actions, used by conditions and assessment. */
  log: z.array(ActionLogEntry),
  // timeline (milestone 6), board and notebook (milestone 9), hypotheses: added later.
});
export type PlayerState = z.infer<typeof PlayerState>;

// ---------- Campaign context ----------

/** Passed into case loading from day one. Empty for a standalone case. */
export const CampaignContext = z.strictObject({
  flags: z.record(FlagId, z.boolean()).default({}),
});
export type CampaignContext = z.infer<typeof CampaignContext>;

export function emptyCampaignContext(): CampaignContext {
  return { flags: {} };
}

// ---------- Save file ----------

export const RngStateSchema = z.strictObject({
  seed: z.string(),
  s: z.tuple([z.number().int(), z.number().int(), z.number().int(), z.number().int()]),
});

/** One case in progress. A campaign save (milestone 13) bundles these with flags and the archive. */
export const CaseSave = z.strictObject({
  schemaVersion: z.literal(1),
  caseId: CaseNamespace,
  seed: z.string(),
  rng: RngStateSchema,
  world: WorldRuntime,
  player: PlayerState,
  campaign: CampaignContext,
});
export type CaseSave = z.infer<typeof CaseSave>;
