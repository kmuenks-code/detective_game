import { z } from "zod";
import { Slug, SubsystemId } from "./ids";
import { AuthorizationKind } from "./legal";
import { Duration } from "./time";

/** Per-case noise budget (DESIGN §6.0). Defaults come from world rules; the manifest may override. */
export const NoiseSettings = z.strictObject({
  witnessInaccuracies: z.number().int().min(0).optional(),
  deliberateLies: z.number().int().min(0).optional(),
  redHerrings: z.number().int().min(0).optional(),
  maliciousTips: z.number().int().min(0).optional(),
  /** Relative background volume per subsystem (1 = world default). */
  backgroundVolume: z.record(SubsystemId, z.number().min(0)).optional(),
});
export type NoiseSettings = z.infer<typeof NoiseSettings>;

export const JustificationThreshold = z.strictObject({
  /** Minimum evidence items the player must cite. */
  minCitations: z.number().int().min(0),
});

/**
 * Campaign-level rules of the world (DESIGN §11.2): the same action costs and behaves the same
 * from case to case, so players can learn heuristics. Cases override only with an in-world reason.
 * Keys of the record sections are source-type / request-type slugs (e.g. `cctv`, `phone_records`).
 */
export const WorldRules = z.strictObject({
  schemaVersion: z.literal(1),
  /** Free text: provenance, status of the values. */
  notes: z.string().optional(),
  /** How long each source type keeps records, in minutes. */
  retention: z.record(Slug, Duration).default({}),
  /** How long each kind of records request takes to come back, in minutes. */
  requestTimes: z.record(Slug, Duration).default({}),
  legal: z.strictObject({
    justification: z.partialRecord(AuthorizationKind, JustificationThreshold).default({}),
  }),
  travel: z.strictObject({
    /** Used when a case's distance table has no entry for a pair of locations. */
    defaultMinutes: Duration,
  }),
  /** Typical reliability of each source type, 0–1. */
  reliability: z.record(Slug, z.number().min(0).max(1)).default({}),
  noise: NoiseSettings.default({}),
});
export type WorldRules = z.infer<typeof WorldRules>;

/**
 * A case-specific deviation from world rules. `rule` is a dot path into WorldRules
 * (e.g. `retention.cctv`). `reason` is required and must be an in-world explanation.
 */
export const RuleOverride = z.strictObject({
  rule: z.string().regex(/^[a-zA-Z_]+(\.[a-zA-Z0-9_]+)+$/, 'Expected a dot path like "retention.cctv"'),
  value: z.json(),
  reason: z.string().trim().min(1, "Every override needs an in-world reason"),
});
export type RuleOverride = z.infer<typeof RuleOverride>;
