import { z } from "zod";
import { Condition } from "./condition";
import { CaseNamespace, CharId, CtrId, EntityId, EvtId, FlagId, LocId, Slug, SubsystemId } from "./ids";
import { OutcomeDef } from "./outcome";
import { PlatesConfig } from "./plates";
import { Duration, GameTime } from "./time";
import { NoiseSettings } from "./world-rules";

/** A named integer owned by the world runtime (e.g. an antagonist's suspicion). Never shown to the player. */
export const CounterDef = z
  .strictObject({
    id: CtrId,
    description: z.string().optional(),
    initial: z.number().int(),
    min: z.number().int().optional(),
    max: z.number().int().optional(),
  })
  .superRefine((c, ctx) => {
    if (c.min !== undefined && c.initial < c.min)
      ctx.addIssue({ code: "custom", message: "initial is below min", path: ["initial"], input: c.initial });
    if (c.max !== undefined && c.initial > c.max)
      ctx.addIssue({ code: "custom", message: "initial is above max", path: ["initial"], input: c.initial });
    if (c.min !== undefined && c.max !== undefined && c.min > c.max)
      ctx.addIssue({ code: "custom", message: "min is above max", path: ["min"], input: c.min });
  });
export type CounterDef = z.infer<typeof CounterDef>;

export const CampaignLinks = z.strictObject({
  /** Campaign flags this case reads (through `campaignFlag` conditions). */
  imports: z.array(FlagId).default([]),
  /** Campaign flags this case may set from its assessment (milestone 13). */
  exports: z.array(FlagId).default([]),
});

/** From `from` on the weather `is` this: a name in world rules `search.weather`. */
export const Weather = z.strictObject({ from: GameTime, is: Slug });
export type Weather = z.infer<typeof Weather>;

export const CaseManifest = z.strictObject({
  schemaVersion: z.literal(1),
  /** The case namespace, e.g. `case-000`. Every id the case defines must use it. */
  id: CaseNamespace,
  title: z.string().min(1),
  briefing: z.string().min(1),
  /** Minutes from T0 until the case clock runs out. */
  timeLimit: Duration.refine((d) => d > 0, "timeLimit must be positive"),
  /** Display only: the calendar date and time of T0, e.g. `2026-12-14T08:00`. */
  t0Calendar: z.iso.datetime({ local: true }).optional(),
  /**
   * The day number that time notation (`"D-1 23:30"`) gives T0's calendar day. Default 0. A case
   * whose bible counts the report day as Day 1 sets 1, so the day before is Day 0.
   */
  t0DayNumber: z.number().int().optional(),
  /**
   * Seed for baking the world (background generators). Fixed per case, so every player gets the
   * same world and the validators check exactly the world that ships. Defaults to the case id.
   */
  seed: z.string().min(1).optional(),
  /**
   * The setting this case takes place in (`settings/<id>/`): its places, roads, public sources and
   * businesses are loaded first, and the case refers to them by their `campaign:` ids.
   */
  setting: Slug.optional(),
  /** Plate states, for a case with no setting (a setting sets its own; giving both is an error). */
  plates: PlatesConfig.optional(),
  subsystems: z.array(SubsystemId).min(1),
  /** Where the player is at T0 (e.g. the station). Without it, the first trip takes world rules travel.defaultMinutes. */
  startLocation: LocId.optional(),
  /** Entities the player knows from the briefing: the only targets available at T0. */
  knownAtStart: z.array(EntityId).default([]),
  /**
   * Events whose records the player already holds at T0 (the report that opened the case). Each
   * must have happened by T0 and be of a type a listed subsystem keeps a record of.
   */
  recordsAtStart: z.array(EvtId).default([]),
  /**
   * Who is in danger, and while what holds (all of `when`). An emergency claim on something tied to
   * them is justified; any other works too, but its results can't support a finding.
   */
  exigency: z.array(z.strictObject({ subject: CharId, when: z.array(Condition).min(1).optional() })).optional(),
  /** The weather over time, in order. It changes what search units can find. */
  weather: z
    .array(Weather)
    .refine((w) => w.every((x, i) => i === 0 || x.from > w[i - 1]!.from), { message: "Give the weather in time order" })
    .default([]),
  counters: z.array(CounterDef).default([]),
  noise: NoiseSettings.default({}),
  outcomes: z.array(OutcomeDef).min(1),
  /** What the report is asked to answer, in the words of whoever wants it. Only names known at the start. */
  report: z.strictObject({ questions: z.array(z.string().trim().min(1)).default([]) }).default({ questions: [] }),
  campaign: CampaignLinks.default({ imports: [], exports: [] }),
});
export type CaseManifest = z.infer<typeof CaseManifest>;
