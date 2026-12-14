import { z } from "zod";
import { CtrId, EntityId, LocId, SchedId } from "./ids";
import { EventTemplate } from "./event";

/**
 * What a behavior rule or scheduled change does when it fires. Runtime semantics: milestone 3.
 * Every effect that changes the world does so through world events, so it can show up in evidence.
 */

export const AdjustCounter = z.strictObject({
  type: z.literal("adjustCounter"),
  counter: CtrId,
  delta: z
    .number()
    .int()
    .refine((d) => d !== 0, "delta must not be 0"),
});

export const AppendEvents = z.strictObject({
  type: z.literal("appendEvents"),
  events: z.array(EventTemplate).min(1),
});

/** Moves an entity (logged as an `entity_relocated` world event). */
export const RelocateEntity = z.strictObject({
  type: z.literal("relocateEntity"),
  entity: EntityId,
  to: LocId,
});

/** Moves a scheduled change earlier (negative `by`) or later (positive `by`), in minutes. */
export const ShiftScheduled = z.strictObject({
  type: z.literal("shiftScheduled"),
  target: SchedId,
  by: z
    .number()
    .int()
    .refine((d) => d !== 0, "by must not be 0"),
});

export const Effect = z.discriminatedUnion("type", [AdjustCounter, AppendEvents, RelocateEntity, ShiftScheduled]);
export type Effect = z.infer<typeof Effect>;

/** Unconditional counter change attached to an action definition. */
export const CounterDelta = z.strictObject({
  counter: CtrId,
  delta: z
    .number()
    .int()
    .refine((d) => d !== 0, "delta must not be 0"),
});
export type CounterDelta = z.infer<typeof CounterDelta>;
