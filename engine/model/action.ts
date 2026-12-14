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
});

export const Authorization = z.strictObject({
  /** Legal bases under which this action is allowed. */
  kinds: z.array(AuthorizationKind).min(1),
  /** What the cited evidence must satisfy for a subpoena / warrant to be granted (milestone 8). */
  justification: z.array(Condition).default([]),
});

/** A thing the player can do. Generic: the target (who, where) is chosen at runtime. */
export const ActionDef = z.strictObject({
  id: ActId,
  label: z.string().min(1),
  subsystem: SubsystemId,
  /** Player time consumed. */
  timeCost: Duration,
  /** If set, results arrive in the inbox this many minutes later. */
  processingTime: Duration.optional(),
  target: ActionTarget.optional(),
  prerequisites: z.array(Condition).default([]),
  authorization: Authorization.optional(),
  /** E.g. retention window not expired, entity at a reachable location. */
  availability: z.array(Condition).default([]),
  /** Unconditional counter changes. Conditional ones are behavior rules with `adjustCounter`. */
  effects: z.array(CounterDelta).default([]),
  /** Subsystem resolver key. */
  resolve: Slug,
});
export type ActionDef = z.infer<typeof ActionDef>;
