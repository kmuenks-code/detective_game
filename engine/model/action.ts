import { z } from "zod";
import { Condition } from "./condition";
import { CounterDelta } from "./effect";
import { EntityKind } from "./entity";
import { ActId, Slug, SubsystemId } from "./ids";
import { AuthorizationKind } from "./legal";
import { Duration } from "./time";

export const ActionTarget = z.strictObject({
  /** Which kinds of entity the action can be aimed at (interview → character, visit → location). */
  kinds: z.array(EntityKind).min(1),
  /** The target's attributes must equal these (e.g. `{ "sourceType": "cctv" }`). */
  attrs: z.record(z.string(), z.json()).optional(),
  /** Only things with each of these attributes, whatever its value. */
  has: z.array(z.string()).optional(),
  /** Only things without these attributes. */
  lacks: z.array(z.string()).optional(),
  /** True: only what the police hold (collected items, people and vehicles they have a sample of). False: only what they don't. */
  held: z.boolean().optional(),
});
export type ActionTarget = z.infer<typeof ActionTarget>;

export const Authorization = z.strictObject({
  /** Legal bases under which this action is allowed. */
  kinds: z.array(AuthorizationKind).min(1),
  /** What the cited evidence must satisfy for a subpoena / warrant to be granted (milestone 8). */
  justification: z.array(Condition).default([]),
  /**
   * An emergency claimed for this action needs grounds too: records connected to the target, as
   * many as world rules `legal.justification.exigent` says. None where the target is plainly the
   * home or a belonging of someone in danger.
   */
  citesEmergency: z.boolean().default(false),
  /** The records cited must show something the target did (`Character.charges`), not just concern them. */
  needsCharge: z.boolean().default(false),
});

/** A duration looked up in world rules: `{ "rule": "interview" }` → `actionTimes.interview` (or `requestTimes.…`). */
export const RuleKey = z.strictObject({ rule: Slug });
export type RuleKey = z.infer<typeof RuleKey>;

/** Minutes, either literal (case-local actions only) or a world-rules key. */
export const TimeSpec = z.union([Duration, RuleKey]);
export type TimeSpec = z.infer<typeof TimeSpec>;

export const ActionParams = z.strictObject({
  /** The player must give a time window (`{ from, to }`), e.g. which hours of footage to request. */
  window: z.boolean().default(false),
  /** The player fills in a query (a plate pattern...): the name of a query the action's subsystem registers. */
  query: Slug.optional(),
  /** The player picks a second thing as well (what to compare the target with). */
  against: ActionTarget.optional(),
});

/**
 * A thing the player can do. Generic: the target (who, where) is chosen at runtime.
 * Standard actions are defined once in `rules/actions.json` (`campaign:act.*`); a case defines
 * only actions that are truly its own.
 */
export const ActionDef = z.strictObject({
  id: ActId,
  label: z.string().min(1),
  subsystem: SubsystemId,
  /** Player time consumed (on top of travel for on-site actions). `{ rule }` → world rules `actionTimes`. */
  timeCost: TimeSpec,
  /** If set, results arrive in the inbox this many minutes later. `{ rule }` → world rules `requestTimes`. */
  processingTime: TimeSpec.optional(),
  target: ActionTarget.optional(),
  /** The player travels to the target's current location first (travel time is added to the cost). */
  onSite: z.boolean().default(false),
  params: ActionParams.default({ window: false }),
  prerequisites: z.array(Condition).default([]),
  authorization: Authorization.optional(),
  /** E.g. an entity at a reachable location. Retention is handled by the records request itself. */
  availability: z.array(Condition).default([]),
  /** Unconditional counter changes (case-local actions only). Conditional ones are behavior rules with `adjustCounter`. */
  effects: z.array(CounterDelta).default([]),
  /** Subsystem resolver key. */
  resolve: Slug,
});
export type ActionDef = z.infer<typeof ActionDef>;

/** The file `rules/actions.json`: standard actions shared by every case. */
export const StandardActionsFile = z.strictObject({
  schemaVersion: z.literal(1),
  notes: z.string().optional(),
  actions: z.array(ActionDef),
});
