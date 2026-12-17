import { z } from "zod";
import { ENTITY_KINDS, ActId, EntityId, EvId, Slug } from "./ids";
import { Condition } from "./condition";
import { OVERALL_GRADES, type OverallGrade } from "./grade";
import { Duration, GameTime } from "./time";

/**
 * Findings (DESIGN §6.7): what the player concludes, written with one of the shared sentences and
 * backed by records. The sentences and how much proof each takes are world rules (`assessment`), the
 * same in every case, so the choice of sentences says nothing about this one. What is true is in
 * the case's facts (`claims`, `absences`) and is never shown.
 */

// ---------- The sentences (world rules) ----------

const Text = z.string().trim().min(1);

export const SentenceBlank = z.discriminatedUnion("type", [
  /** People, things or places the player knows. `many`: more than one can be named. */
  z.strictObject({ type: z.literal("entity"), key: Slug, label: Text, kinds: z.array(z.enum(ENTITY_KINDS)).min(1), many: z.boolean().default(false) }),
  z.strictObject({ type: z.literal("time"), key: Slug, label: Text }),
  z.strictObject({ type: z.literal("choice"), key: Slug, label: Text, options: z.array(z.strictObject({ value: Slug, label: Text })).min(2) }),
  /** One of the shared offenses. A sentence with this blank is an accusation: a person's `charges` make it true, or a fact's claims. */
  z.strictObject({ type: z.literal("offense"), key: Slug, label: Text }),
]);
export type SentenceBlank = z.infer<typeof SentenceBlank>;

export const Sentence = z
  .strictObject({
    id: Slug,
    /** What the player picks it by. */
    label: Text,
    /** The sentence itself, with each blank as `{key}`. */
    text: Text,
    blanks: z.array(SentenceBlank).min(1),
    /**
     * The blank that says which matter it is about. Two findings with the same sentence about the same
     * one are about the same matter, whatever else they say. Without it the sentence alone decides.
     */
    matter: Slug.optional(),
    /** Records that have to show it, at least. */
    records: z.number().int().min(1),
    /** Whether what people say is enough by itself. */
    testimonyAlone: z.boolean().default(true),
    /** How many kinds of record (subsystems) that only point to a fact show it together. */
    pointerKinds: z.number().int().min(2).default(2),
    /** It clears someone. One about a person no fact is about is left out of the overall line. */
    clears: z.boolean().default(false),
  })
  .superRefine((s, ctx) => {
    const issue = (message: string, path: (string | number)[]) => ctx.addIssue({ code: "custom", message, path, input: s });
    const keys = s.blanks.map((b) => b.key);
    if (new Set(keys).size !== keys.length) issue("Two blanks have the same key", ["blanks"]);
    for (const k of keys) if (!s.text.includes(`{${k}}`)) issue(`The text has no {${k}}`, ["text"]);
    for (const m of s.text.matchAll(/\{([^}]*)\}/g)) if (!keys.includes(m[1]!)) issue(`The text has {${m[1]}}, which is not a blank`, ["text"]);
    if (s.matter !== undefined && !keys.includes(s.matter)) issue(`No blank "${s.matter}"`, ["matter"]);
    if (s.blanks.some((b) => b.type === "offense")) {
      const who = s.blanks.filter((b) => b.type === "entity");
      const ok = s.blanks.length === 2 && who.length === 1 && who[0]!.kinds.join() === "character" && !who[0]!.many;
      if (!ok) issue("An accusation has two blanks: one person and the offense", ["blanks"]);
    }
  });
export type Sentence = z.infer<typeof Sentence>;

/** One thing the debrief may say. The texts of those whose condition holds are shown, highest priority first. */
export const Hint = z.strictObject({
  text: Text,
  when: Condition,
  priority: z.number().int(),
  /** Author's note. Never shown to the player. */
  note: z.string().optional(),
});
export type Hint = z.infer<typeof Hint>;

/** World rules `assessment`. Everything but the hints is shown to the player. */
export const AssessmentRules = z
  .strictObject({
    sentences: z.array(Sentence).min(1),
    /** What someone can be accused of, with what it covers so the player can tell two apart. */
    offenses: z.array(z.strictObject({ name: Text, about: Text })).min(1),
    /** A time counts as right within this many minutes. */
    timeTolerance: Duration,
    /** Most records and checks one finding can cite, and most findings in a report. */
    maxCitations: z.number().int().min(1),
    maxFindings: z.number().int().min(1),
    overall: z.strictObject(Object.fromEntries(OVERALL_GRADES.map((g) => [g, Text])) as Record<OverallGrade, typeof Text>),
    /** What the player reads if the case closes and no ending fits. */
    noEnding: Text,
    maxHints: z.number().int().min(1),
    /** Hints any case can give. They are about procedure and name nothing. */
    hints: z.array(Hint).default([]),
  })
  .superRefine((r, ctx) => {
    const issue = (message: string, path: (string | number)[]) => ctx.addIssue({ code: "custom", message, path, input: r });
    const ids = r.sentences.map((s) => s.id);
    ids.forEach((id, i) => ids.indexOf(id) !== i && issue(`Duplicate sentence "${id}"`, ["sentences", i, "id"]));
    const accusations = r.sentences.filter((s) => s.blanks.some((b) => b.type === "offense"));
    if (accusations.length > 1) issue("Only one sentence can be an accusation", ["sentences"]);
    r.sentences.forEach((s, i) => s.records > r.maxCitations && issue("It takes more records than a finding can cite", ["sentences", i, "records"]));
    r.sentences.forEach((s, i) => s.pointerKinds > r.maxCitations && issue("It takes more kinds of record than a finding can cite", ["sentences", i, "pointerKinds"]));
    const names = r.offenses.map((o) => o.name);
    names.forEach((o, i) => names.indexOf(o) !== i && issue(`Duplicate offense "${o}"`, ["offenses", i]));
  });
export type AssessmentRules = z.infer<typeof AssessmentRules>;

export const isAccusation = (s: Sentence): boolean => s.blanks.some((b) => b.type === "offense");

// ---------- What the player writes ----------

/** What fills a blank: known entities, a game time, or a choice's value (an offense's name). */
export const Answer = z.union([z.array(EntityId).min(1), GameTime, z.string().min(1)]);
export type Answer = z.infer<typeof Answer>;

export const FindingId = z.string().regex(/^f\d+$/, 'Expected a finding id like "f1"');
export type FindingId = z.infer<typeof FindingId>;

const fields = {
  sentence: Slug,
  /** Each blank's key → what fills it. */
  answers: z.record(Slug, Answer),
  /** Why, in the player's own words. Not graded. */
  reasoning: z.string().trim().default(""),
  /** Records that show it. */
  evidence: z.array(EvId).default([]),
  /** Records that speak against it. Not graded: they are the player's own warning. */
  against: z.array(EvId).default([]),
  /** Checks that show it by finding nothing, by their number in the action log. */
  checks: z.array(z.number().int().min(0)).default([]),
  /** Part of the report. One that isn't is a theory. */
  inReport: z.boolean().default(false),
};

export const FindingInput = z.strictObject(fields);
export type FindingInput = z.input<typeof FindingInput>;
export type FindingData = z.infer<typeof FindingInput>;

export const Finding = z.strictObject({ id: FindingId, at: GameTime, ...fields });
export type Finding = z.infer<typeof Finding>;

// ---------- What is true (facts) ----------

/** What counts as right in one blank. Everything the player names must be among them. */
const Accepted = z.union([
  z.array(z.string().min(1)).min(1),
  z.strictObject({ at: GameTime }),
  z.strictObject({ from: GameTime, to: GameTime }).refine((w) => w.to >= w.from, { message: "to must not be before from", path: ["to"] }),
]);
export type Accepted = z.infer<typeof Accepted>;

/** One way a fact can be stated. */
export const FactClaim = z.strictObject({ sentence: Slug, answers: z.record(Slug, Accepted) });
export type FactClaim = z.infer<typeof FactClaim>;

/**
 * A check that shows a fact by what it doesn't find. The player cites the check itself, since
 * there is no record of something that didn't happen.
 */
export const FactAbsence = z.strictObject({
  action: ActId,
  target: EntityId.optional(),
  /** Only this stretch of time has to be empty, and the check has to cover it. Without it, the check has to come back with nothing at all. */
  during: z
    .strictObject({ from: GameTime, to: GameTime })
    .refine((w) => w.to >= w.from, { message: "to must not be before from", path: ["to"] })
    .optional(),
  /** Only records like this count as something found: a kind, or values of its fields (`{ "kind": ["card"] }`). */
  of: z.strictObject({ subtype: Slug.optional(), data: z.record(z.string(), z.array(z.json()).min(1)).optional() }).optional(),
  /** Finding nothing here only points to the fact, like a record among its `pointers`. */
  pointsOnly: z.boolean().default(false),
});
export type FactAbsence = z.infer<typeof FactAbsence>;
