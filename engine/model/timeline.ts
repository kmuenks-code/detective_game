import { z } from "zod";
import { EntityId, EvId, LocId } from "./ids";
import { GameTime } from "./time";

/**
 * The player's timeline (DESIGN §6.6): entries the player writes, each placed in one of four lanes
 * by the player's own judgment, linked to records they hold. Player state only: the engine checks
 * that what an entry names is known or held, never whether it is true or matters.
 */

export const TIMELINE_LANES = ["confirmed", "reported", "unverified", "hypothesis"] as const;
export const TimelineLane = z.enum(TIMELINE_LANES);
export type TimelineLane = z.infer<typeof TimelineLane>;

export const TimelineEntryId = z.string().regex(/^t\d+$/, 'Expected a timeline entry id like "t1"');
export type TimelineEntryId = z.infer<typeof TimelineEntryId>;

const fields = {
  lane: TimelineLane,
  /** When it happened. Without `to` it is a moment. */
  from: GameTime,
  to: GameTime.optional(),
  /** What happened, in the player's words. */
  text: z.string().trim().min(1, "Say what happened"),
  /** Where, if the player knows: a known location. */
  place: LocId.optional(),
  /** Who and what was involved: known entities other than places. */
  entities: z.array(EntityId).default([]),
  /** Records the entry rests on. At least one, except for a hypothesis. */
  evidence: z.array(EvId).default([]),
  /** Another entry this one is an account of (the same event, perhaps at a different time). */
  sameAs: TimelineEntryId.optional(),
};

const endOk = (e: { from: number; to?: number | undefined }) => e.to === undefined || e.to >= e.from;
const endMessage = () => ({ message: "The end must not be before the start", path: ["to"] });

/** An entry as the player writes it (no id yet). */
export const TimelineEntryInput = z.strictObject(fields).refine(endOk, endMessage());
export type TimelineEntryInput = z.input<typeof TimelineEntryInput>;
export type TimelineEntryData = z.infer<typeof TimelineEntryInput>;

export const TimelineEntry = z.strictObject({ id: TimelineEntryId, ...fields }).refine(endOk, endMessage());
export type TimelineEntry = z.infer<typeof TimelineEntry>;
