import { z } from "zod";
import { ActId, CharId, CtrId, EntityId, EvtId, FactId, FlagId, LocId, RuleId, Slug, SubsystemId } from "./ids";
import { Duration, GameTime } from "./time";
import { FINDING_GRADES, UnsupportedReason } from "./grade";
import { ImproperReason, LegalBasis } from "./legal";
import { StanceAxis } from "./stance";

/**
 * The Condition language: a small, data-only predicate language used by action prerequisites,
 * availability, authorization justification, disclosure unlocks, behavior-rule triggers,
 * scheduled-change guards and outcome triggers.
 *
 * Every condition is an object with exactly ONE operator key, e.g. `{ "timeAfter": 1440 }`.
 * See docs/CASE_AUTHORING.md for the full reference.
 */

// ---------- Operand schemas ----------

/**
 * A time window over history: `before` is exclusive, `after` is inclusive. `withinLast: n` is
 * relative to now: it happened in [now − n, now]. `withinLast: 0` is true only at the instant it
 * happens, which is how a repeatable rule reacts to every occurrence (see CASE_AUTHORING §7.6).
 */
const windowShape = {
  before: GameTime.optional(),
  after: GameTime.optional(),
  withinLast: Duration.optional(),
};

const noMixedWindow = {
  check: (w: { before?: number | undefined; after?: number | undefined; withinLast?: number | undefined }) =>
    w.withinLast === undefined || (w.before === undefined && w.after === undefined),
  message: { message: "withinLast is relative to now: don't combine it with before/after", path: ["withinLast"] },
};

/**
 * Matches held evidence by what it shows, never by id: evidence ids exist only at runtime, when
 * records are pulled. All given fields must match the same item.
 */
export const EvidenceMatch = z
  .strictObject({
    /** It derives from an event that establishes this fact. */
    establishesFact: FactId.optional(),
    /** It derives from this event (or an instance of this template). */
    derivedFromEvent: EvtId.optional(),
    /** Its subsystem. */
    category: SubsystemId.optional(),
    /** Its kind within the subsystem (`vehicle`, `read`, `registration`...). */
    subtype: Slug.optional(),
    /** The camera, reader, record or witness it came from. */
    source: EntityId.optional(),
    /** It identifies this entity (a legible full plate, a recognized face, a registration's vehicle or owner). */
    shows: EntityId.optional(),
    /** What it records happened in this window (`after` inclusive, `before` exclusive). */
    eventTime: z
      .strictObject({ after: GameTime.optional(), before: GameTime.optional() })
      .refine((w) => w.after !== undefined || w.before !== undefined, { message: "Give after, before or both" })
      .optional(),
    legalBasisIn: z.array(LegalBasis).min(1).optional(),
  })
  .refine((m) => Object.values(m).some((v) => v !== undefined), {
    message: "hasEvidenceMatching needs at least one field (establishesFact, derivedFromEvent, category, subtype, source, shows, eventTime, legalBasisIn)",
  });
export type EvidenceMatch = z.infer<typeof EvidenceMatch>;

export const EventWindow = z.strictObject({ id: EvtId, ...windowShape }).refine(noMixedWindow.check, noMixedWindow.message);
export type EventWindow = z.infer<typeof EventWindow>;

export const RuleWindow = z.strictObject({ id: RuleId, ...windowShape }).refine(noMixedWindow.check, noMixedWindow.message);
export type RuleWindow = z.infer<typeof RuleWindow>;

export const ActionMatch = z.strictObject({
  id: ActId,
  /** Only count the action when taken against this target (a character to interview, a place to visit...). */
  target: EntityId.optional(),
  ...windowShape,
  /** How many matching log entries are required. Default 1. */
  minCount: z.number().int().min(1).optional(),
}).refine(noMixedWindow.check, noMixedWindow.message);
export type ActionMatch = z.infer<typeof ActionMatch>;

/** How a character feels about the player (DESIGN §6.4): one axis, 0 to 3, at least or below a level. */
export const StanceTest = z
  .strictObject({
    character: CharId,
    axis: StanceAxis,
    atLeast: z.number().int().min(0).optional(),
    below: z.number().int().min(1).optional(),
  })
  .refine((s) => s.atLeast !== undefined || s.below !== undefined, { message: "Give atLeast, below or both" });
export type StanceTest = z.infer<typeof StanceTest>;

/** Someone found in person, in a window (`before` exclusive, `after` inclusive). */
export const FoundWindow = z.strictObject({ id: CharId, ...windowShape }).refine(noMixedWindow.check, noMixedWindow.message);
export type FoundWindow = z.infer<typeof FoundWindow>;

const minCount = z.number().int().min(1).optional();

/** Findings in the filed report. All given fields must match the same finding. Empty: any finding. */
export const ReportedMatch = z
  .strictObject({
    grade: z.enum(FINDING_GRADES).optional(),
    /** Why it isn't supported (hidden from the player). */
    reason: UnsupportedReason.optional(),
    /** It is about the matter this fact is about, right or wrong. */
    fact: FactId.optional(),
    /** How many. Default 1. */
    minCount,
  })
  .refine((m) => m.reason === undefined || m.grade !== "supported", { message: "A supported finding has no reason", path: ["reason"] });
export type ReportedMatch = z.infer<typeof ReportedMatch>;

/** Records the player holds that were obtained improperly. */
export const ImproperMatch = z.strictObject({ reason: ImproperReason.optional(), minCount });
export type ImproperMatch = z.infer<typeof ImproperMatch>;

/** What requests can come back with that a condition can ask about (see `ResultNote`). */
export const REQUEST_NOTES = ["overwritten", "too_many_matches", "no_records", "denied", "private_account", "search_empty", "not_located"] as const;

/** Requests that came back with a note: overwritten, refused, too broad. */
export const RequestNoteMatch = z.strictObject({ code: z.enum(REQUEST_NOTES), action: ActId.optional(), target: EntityId.optional(), minCount });
export type RequestNoteMatch = z.infer<typeof RequestNoteMatch>;

const CounterTest = z.tuple([CtrId, z.number().int()]);

/** Operator → operand schema for every non-recursive form. */
const LEAF_OPERANDS = {
  hasEvidenceMatching: EvidenceMatch,
  knowsEntity: EntityId,
  visited: LocId,
  timeBefore: GameTime,
  timeAfter: GameTime,
  counterAtLeast: CounterTest,
  counterBelow: CounterTest,
  eventOccurred: z.union([EvtId, EventWindow]),
  ruleFired: z.union([RuleId, RuleWindow]),
  actionTaken: z.union([ActId, ActionMatch]),
  entityAt: z.tuple([EntityId, LocId]),
  campaignFlag: FlagId,
  stance: StanceTest,
  /** The player has found this person, by entering or searching the place they are at. */
  personFound: z.union([CharId, FoundWindow]),
  /** This person is under arrest. */
  inCustody: CharId,
  /** The filed report states this fact, with enough to show it. Only for endings and hints: false until a report is filed. */
  established: FactId,
  /** How findings in the filed report turned out. Only for endings and hints. */
  reported: ReportedMatch,
  improper: ImproperMatch,
  requestNote: RequestNoteMatch,
} as const;

/** Operators that only mean something once a report is filed. */
export const REPORT_OPERATORS: ReadonlySet<string> = new Set(["established", "reported"]);

type LeafOperands = typeof LEAF_OPERANDS;
export type LeafOperator = keyof LeafOperands;

/** One single-key object type per leaf operator. */
type LeafCondition = {
  [K in LeafOperator]: { [P in K]: z.output<LeafOperands[K]> };
}[LeafOperator];

export type Condition =
  | LeafCondition
  | { all: Condition[] }
  | { any: Condition[] }
  | { not: Condition };

export type ConditionOperator = LeafOperator | "all" | "any" | "not";

export const CONDITION_OPERATORS: readonly ConditionOperator[] = [
  ...(Object.keys(LEAF_OPERANDS) as LeafOperator[]),
  "all",
  "any",
  "not",
];

function operandSchema(op: string): z.ZodType | undefined {
  switch (op) {
    case "all":
    case "any":
      return z.array(Condition).min(1, `"${op}" needs at least one condition`);
    case "not":
      return Condition;
    default:
      return Object.hasOwn(LEAF_OPERANDS, op) ? LEAF_OPERANDS[op as LeafOperator] : undefined;
  }
}

/**
 * Parses a condition. Implemented as a dispatch on the single operator key rather than a plain
 * union, so authoring errors point at the exact operand (`trigger.all[1].counterAtLeast[0]`)
 * instead of listing every union branch.
 */
export const Condition: z.ZodType<Condition> = z.unknown().transform((input, ctx) => {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    ctx.addIssue({ code: "custom", message: "A condition must be an object with exactly one operator key", input });
    return z.NEVER;
  }
  const keys = Object.keys(input);
  if (keys.length !== 1) {
    ctx.addIssue({
      code: "custom",
      message:
        keys.length === 0
          ? "Empty condition: use exactly one operator key"
          : `A condition has exactly one operator key, found ${keys.length} (${keys.join(", ")}). Combine with "all" / "any".`,
      input,
    });
    return z.NEVER;
  }
  const op = keys[0]!;
  if (op === "hasEvidence") {
    ctx.addIssue({
      code: "custom",
      message: `Evidence ids exist only at runtime, so case data can't name one: use "hasEvidenceMatching" (what the evidence shows: category, source, shows, eventTime...)`,
      path: [op],
      input,
    });
    return z.NEVER;
  }
  const schema = operandSchema(op);
  if (!schema) {
    ctx.addIssue({
      code: "custom",
      message: `Unknown condition operator "${op}". Known: ${CONDITION_OPERATORS.join(", ")}`,
      path: [op],
      input,
    });
    return z.NEVER;
  }
  const result = schema.safeParse((input as Record<string, unknown>)[op]);
  if (!result.success) {
    for (const issue of result.error.issues) {
      ctx.addIssue({ code: "custom", message: issue.message, path: [op, ...issue.path], input });
    }
    return z.NEVER;
  }
  return { [op]: result.data } as Condition;
});

export const Conditions = z.array(Condition);

/** The operator of a parsed condition. */
export function operatorOf(c: Condition): ConditionOperator {
  return Object.keys(c)[0] as ConditionOperator;
}
