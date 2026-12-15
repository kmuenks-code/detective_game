import { z } from "zod";
import { CharId, EntityId, EvtId, FactId, LocId, Slug } from "./ids";
import { Duration, GameTime } from "./time";

export const EventTag = z.enum(["core", "conspiracy", "coincidental", "background", "red_herring"]);
export type EventTag = z.infer<typeof EventTag>;

/** Fields shared by baked events and the event templates that behavior rules append. */
const eventBodyShape = {
  id: EvtId,
  /** Generic event type: `vehicle_pass`, `call`, `transaction`, `access`, `entity_relocated`... */
  type: Slug,
  actors: z.array(EntityId).default([]),
  location: LocId.optional(),
  payload: z.record(z.string(), z.json()).default({}),
  tags: z.array(EventTag).min(1, "Tag every event (core, conspiracy, coincidental, background or red_herring)"),
  /** Facts this event establishes. Evidence projected from it can support these facts. */
  facts: z.array(FactId).default([]),
  /**
   * Facts passed from one actor to the others (a call, a text, a conversation). At least one
   * character actor must already know each fact (or be lying with it); the other character
   * actors learn it. Conveyed facts may be false: this is how a lie or a rumor spreads.
   */
  conveys: z.array(FactId).default([]),
  /**
   * Characters who were at this event's location during it but whom the actors didn't meet
   * (Daniel inside the cabin while the propane is delivered outside). Records a reviewed
   * co-presence (`case:check --copresence`): the pair is no longer listed. Teaches nothing.
   */
  unseen: z.array(CharId).optional(),
  /**
   * Character actors whose faces can't be made out (a hood, a mask, a turned back). Cameras and
   * witnesses see them, but can describe only their height and build.
   */
  concealed: z.array(CharId).optional(),
};

/** A timestamped entry in the world event log: the single source of truth for all evidence. */
export const WorldEvent = z
  .strictObject({
    t: GameTime,
    tEnd: GameTime.optional(),
    ...eventBodyShape,
  })
  .refine((e) => e.tEnd === undefined || e.tEnd >= e.t, { message: "tEnd must not be before t", path: ["tEnd"] });
export type WorldEvent = z.infer<typeof WorldEvent>;

/**
 * An event a behavior rule or scheduled change appends at runtime. Its time is relative to when
 * the effect fires: `t = firedAt + offset`.
 */
export const EventTemplate = z.strictObject({
  offset: Duration.default(0),
  duration: Duration.optional(),
  ...eventBodyShape,
});
export type EventTemplate = z.infer<typeof EventTemplate>;
