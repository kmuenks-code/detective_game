import { z } from "zod";
import { Condition } from "./condition";
import { ActId, CharId, ENTITY_KINDS, EntityId, EvId, FactId, TopicId, parseId } from "./ids";
import { Stance, StanceChange } from "./stance";
import { Duration, GameTime } from "./time";

/**
 * Interviews (DESIGN §6.4): what the player can ask, how an answer is worded, and the transcript.
 * Who says what, and when, is decided in engine/runtime/interview.ts from characters' knowledge.
 */

// ---------- Questions ----------

/**
 * A question the player can put to anyone. Standard ones live in world rules (`campaign:topic.*`);
 * a case adds its own in `knowledge/`. Which are offered depends only on what the player knows and
 * has done, never on who is being interviewed, so the list says nothing about who knows what.
 */
export const TopicDef = z
  .strictObject({
    id: TopicId,
    /** Shown in the question list ("Last contact with someone"). */
    label: z.string().trim().min(1),
    /** The question as asked. `{subject}`, or `{from}` and `{to}`, stand for what the player picks. */
    ask: z.string().trim().min(1),
    /** The player picks something they know of one of these kinds. */
    subject: z.array(z.enum(ENTITY_KINDS)).min(1).optional(),
    /** The player gives a time window. */
    window: z.boolean().default(false),
    /**
     * An open question about its subject: it reaches every fact that is `about` the subject and
     * names no topics of its own.
     */
    open: z.boolean().default(false),
    /**
     * Asks for consent (DESIGN §6.3): to have the subject's records, to search it, or to take it.
     * Offered for what the player knows that can be had by consent. Without a subject it is about the
     * person asked (a sample from them). The answer comes from who may, or would, agree to it, not
     * from knowledge.
     */
    consent: z.boolean().default(false),
    /**
     * What anyone says who has no answer to it, where the general lines for not knowing would sound
     * wrong ("Where were you?" - "I have no idea."). Worded to claim nothing: it also covers what
     * someone keeps secret, and no statement is taken down from it.
     */
    nothing: z.array(z.string().trim().min(1)).min(1).optional(),
    /** All must hold before the question is offered (to everyone). */
    availableWhen: z.array(Condition).default([]),
  })
  .superRefine((t, ctx) => {
    const has = (token: string) => t.ask.includes(`{${token}}`);
    const bad = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message, input: t });
    if (t.subject && !has("subject")) bad("ask", "A question with a subject names it: use {subject}");
    if (!t.subject && has("subject")) bad("ask", "{subject} needs `subject`: the kinds the player can pick");
    if (t.window !== (has("from") && has("to"))) bad("ask", "A question with a window uses both {from} and {to}, and only such a question does");
    if (t.open && !t.subject) bad("open", "An open question needs a subject");
    if (t.consent && t.nothing) bad("nothing", "A request for consent is answered with the lines for agreeing and declining");
    if (t.nothing?.some((l) => /[{}]/.test(l))) bad("nothing", "These lines are said by anyone, so they name nothing: no { or }");
    if (t.consent && (t.open || t.window)) bad("consent", "A request for consent is neither open nor about a time window");
  });
export type TopicDef = z.infer<typeof TopicDef>;

const AskedWindow = z.strictObject({ from: GameTime, to: GameTime }).refine((w) => w.to >= w.from, { message: "to must not be before from", path: ["to"] });

/**
 * Which questions reach a piece of knowledge: a topic id (whatever the subject), or a topic with
 * the subject asked about, or with a window that the asked one must overlap.
 */
export const TopicMatch = z.union([TopicId, z.strictObject({ topic: TopicId, subject: EntityId.optional(), window: AskedWindow.optional() })]);
export type TopicMatch = z.infer<typeof TopicMatch>;

// ---------- A character's side ----------

/** Always, or when any of these holds. */
const AlwaysOrWhen = z.union([z.literal(true), z.array(Condition).min(1)]);
export type AlwaysOrWhen = z.infer<typeof AlwaysOrWhen>;

export const InterviewProfile = z.strictObject({
  /** Where their stance starts, where it differs from world rules. */
  stance: Stance.partial().optional(),
  /** They won't talk to the player. */
  refuses: AlwaysOrWhen.optional(),
  /** They can't be reached (missing, held somewhere). Being elsewhere in the event log is handled by the engine. */
  unreachable: AlwaysOrWhen.optional(),
});
export type InterviewProfile = z.infer<typeof InterviewProfile>;

// ---------- Wording ----------

/** A line, or variants of it: the first whose `when` holds is used. The last one has no `when`. */
export const Wording = z.union([
  z.string().trim().min(1),
  z
    .array(z.strictObject({ when: Condition.optional(), text: z.string().trim().min(1) }))
    .min(1)
    .refine((v) => v.at(-1)?.when === undefined, { message: "The last variant must have no `when`, so there is always something to say" }),
]);
export type Wording = z.infer<typeof Wording>;

/** A file entry in `text/`: how one character talks. */
export const InterviewText = z.strictObject({
  character: CharId,
  /** Author's note (a draft, what to check). Never shown to the player. */
  note: z.string().optional(),
  /** How they greet the player, before anything they volunteer. */
  opening: Wording.optional(),
  /** What they say for each fact they can tell, and for each lie. */
  statements: z.array(z.strictObject({ factId: FactId, text: Wording })).default([]),
  /** What they say when they agree to hand over a source's records. Defaults: world rules. */
  consents: z.array(z.strictObject({ source: EntityId, text: Wording })).optional(),
  /** Their own way of dodging a question, and of not knowing. Defaults: world rules. */
  evasive: z.array(z.string().trim().min(1)).min(1).optional(),
  unknown: z.array(z.string().trim().min(1)).min(1).optional(),
});
export type InterviewText = z.infer<typeof InterviewText>;

/** Generic lines for anyone. `nervous` ones are used from `stance.nervousFrom` on. */
const LinePool = z.strictObject({ calm: z.array(z.string().trim().min(1)).min(1), nervous: z.array(z.string().trim().min(1)).min(1).optional() });
export type LinePool = z.infer<typeof LinePool>;

export const LINE_POOLS = ["opening", "unknown", "evasive", "repeat", "unmoved", "moved", "done", "left", "agrees", "declines", "not_theirs"] as const;
export type LinePoolId = (typeof LINE_POOLS)[number];

/** World rules `interviews`: the same for every case, so players learn how people talk. */
export const InterviewRules = z
  .strictObject({
    /** People give times to about this many minutes. */
    timeRounding: Duration.refine((d) => d > 0, "timeRounding must be positive"),
    stance: z.strictObject({
      start: Stance,
      /** Below this cooperation a person answers only when pressed, and volunteers nothing. */
      guardedBelow: z.number().int().min(0),
      /** From this trust on, what would take pressing is told when asked. */
      openFrom: z.number().int().min(0),
      nervousFrom: z.number().int().min(0),
      /** Cooperation regained by the next interview (never above where it started). */
      recovery: z.number().int().min(0),
      /** Pressing a question. */
      press: StanceChange,
      /** Asking again what brought nothing new. */
      repeat: StanceChange,
      /** Being shown what breaks a lie they told. */
      lieExposed: StanceChange,
      /** An interview the player ends without having pressed. */
      calm: StanceChange,
    }),
    /**
     * What anyone might say: opening; not knowing (also how a secret sounds that nothing will open);
     * dodging; repeating themselves; evidence that means nothing to them; evidence that opens them
     * up; ending the interview; having to leave; agreeing to hand over records, not wanting to, and
     * having no say over them.
     */
    lines: z.strictObject(Object.fromEntries(LINE_POOLS.map((p) => [p, LinePool])) as Record<LinePoolId, typeof LinePool>),
    topics: z.array(TopicDef).min(1),
  })
  .superRefine((r, ctx) => {
    const seen = new Set<string>();
    r.topics.forEach((t, i) => {
      const at = (message: string) => ctx.addIssue({ code: "custom", path: ["topics", i, "id"], message, input: t.id });
      if (parseId(t.id)?.namespace !== "campaign") at(`Standard topics use the campaign namespace ("campaign:topic.…")`);
      if (seen.has(t.id)) at(`Duplicate id "${t.id}"`);
      seen.add(t.id);
    });
  });
export type InterviewRules = z.infer<typeof InterviewRules>;

// ---------- Transcript (player state) ----------

/** One thing said or done in an interview, and the answer. */
export const InterviewExchange = z.strictObject({
  at: GameTime,
  kind: z.enum(["opening", "ask", "press", "show", "close"]),
  /** What the player asked, in words. */
  question: z.string().optional(),
  topic: TopicId.optional(),
  subject: EntityId.optional(),
  window: AskedWindow.optional(),
  /** The record the player showed. */
  shown: EvId.optional(),
  answer: z.array(z.string()),
  /** Statements taken down from this answer. */
  evidence: z.array(EvId),
});
export type InterviewExchange = z.infer<typeof InterviewExchange>;

export const InterviewRecord = z.strictObject({
  /** The `seq` its action log entry has (or will have, once it ends). */
  seq: z.number().int().min(0),
  /** The action that started it. */
  action: ActId,
  character: CharId,
  startedAt: GameTime,
  endedAt: GameTime.optional(),
  /** Who ended it: the player, the person, or the person having to be somewhere else. Absent if the case ended first. */
  endedBy: z.enum(["player", "character", "left"]).optional(),
  exchanges: z.array(InterviewExchange),
});
export type InterviewRecord = z.infer<typeof InterviewRecord>;

// ---------- Hidden side (world runtime) ----------

/** What one character has been through with the player. */
export const InterviewMemory = z.strictObject({
  stance: Stance,
  /** Records the player has shown them. */
  shown: z.array(EvId).default([]),
  /** Facts they have told (lies included) → the statement. */
  told: z.record(FactId, EvId).default({}),
});
export type InterviewMemory = z.infer<typeof InterviewMemory>;

// ---------- Tokens in text ----------

/**
 * Text names things through tokens, so a statement knows what it mentions and the player learns
 * that it exists: `{case-000:char.owner}` (its label) or `{case-000:char.owner|the boss}` (these
 * words). `{time}` and `{day}` are when the speaker remembers it happening.
 */
export interface TextToken {
  raw: string;
  kind: "time" | "day" | "entity";
  /** For entities. */
  id?: string;
  shown?: string;
}

const TOKEN_RE = /\{([^{}]*)\}/g;

export function parseToken(inner: string): TextToken | undefined {
  const raw = `{${inner}}`;
  if (inner === "time" || inner === "day") return { raw, kind: inner };
  const bar = inner.indexOf("|");
  const id = bar < 0 ? inner : inner.slice(0, bar);
  const shown = bar < 0 ? undefined : inner.slice(bar + 1);
  if (!EntityId.safeParse(id).success || shown?.trim() === "") return undefined;
  return { raw, kind: "entity", id, ...(shown === undefined ? {} : { shown }) };
}

/** Every `{…}` in a text. `token` is undefined for one that means nothing. */
export function tokensIn(text: string): { raw: string; token: TextToken | undefined }[] {
  return [...text.matchAll(TOKEN_RE)].map((m) => ({ raw: m[0], token: parseToken(m[1]!) }));
}

/** The text with each token replaced. */
export function fillTokens(text: string, fill: (t: TextToken) => string): string {
  return text.replace(TOKEN_RE, (raw, inner: string) => {
    const t = parseToken(inner);
    return t ? fill(t) : raw;
  });
}

/** The variants of a wording. */
export function variantsOf(w: Wording): readonly { when?: Condition | undefined; text: string }[] {
  return typeof w === "string" ? [{ text: w }] : w;
}
