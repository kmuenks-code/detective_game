import { knowledgeKey } from "../load/case-package";
import { formatDayTime, type TimeAnchor } from "../load/time-notation";
import { clockAt, type CalendarAnchor } from "../model/calendar";
import type { Character, KnowledgeEntry } from "../model/character";
import type { Condition } from "../model/condition";
import type { WorldEvent } from "../model/event";
import type { Fact } from "../model/fact";
import type { EntityId } from "../model/ids";
import { fillTokens, variantsOf, type InterviewMemory, type InterviewRules, type InterviewText, type LinePoolId, type TopicDef, type Wording } from "../model/interview";
import type { Stance } from "../model/stance";
import { formatGameTime, type GameTime } from "../model/time";

/**
 * What a person says in an interview (DESIGN §6.4): their knowledge × its disclosure rules × their
 * stance. Pure: the simulation (sim.ts) runs the clock, keeps the state and files the statements.
 *
 * Nothing here names a fact to the player. A fact with no text is never told: the person answers
 * as if it weren't there.
 */

export interface Speaker {
  ch: Character;
  text: InterviewText | undefined;
  memory: InterviewMemory;
  rules: InterviewRules;
  facts: ReadonlyMap<string, Fact>;
  /** knowledgeKey → the event the fact came from, for what they know by now. */
  learnedFrom: ReadonlyMap<string, string>;
  /** Evaluates a condition as this interview sees it: evidence means records shown to this person. */
  holds(c: Condition): boolean;
}

export interface Question {
  topic: TopicDef;
  subject?: string | undefined;
  window?: { from: GameTime; to: GameTime } | undefined;
  press: boolean;
}

/** One fact told, true or not. */
export interface Telling {
  factId: string;
  text: string;
  /** The event the speaker has it from. Absent for a lie. */
  learnedFrom?: string;
  /** How their memory is off. */
  distortion?: KnowledgeEntry["distortion"];
  lie: boolean;
}

export interface Answer {
  tell: Telling[];
  /** Facts they already told that this question reaches again. */
  repeat: string[];
  /** They are keeping something back, and it shows. */
  evasive: boolean;
  /** Evidence they were just shown opened something. */
  moved: boolean;
  /** Evidence they were just shown breaks a lie they told. */
  lieExposed: boolean;
}

const nothing = (): Answer => ({ tell: [], repeat: [], evasive: false, moved: false, lieExposed: false });

/** The wording to use now: the first variant whose `when` holds. */
export function wordingNow(w: Wording, holds: (c: Condition) => boolean): string {
  const list = variantsOf(w);
  return (list.find((v) => v.when === undefined || holds(v.when)) ?? list.at(-1)!).text;
}

const unlocked = (s: Speaker, k: KnowledgeEntry) => k.disclosure.unlockedBy?.some((c) => s.holds(c)) ?? false;

/** Whether they have the fact by now. An in-world lie of their own needs no source. */
const has = (s: Speaker, k: KnowledgeEntry) => k.asserts === true || s.learnedFrom.has(knowledgeKey(s.ch.id, k.factId));

function tellingOf(s: Speaker, k: KnowledgeEntry, lie: boolean): Telling | undefined {
  const factId = lie ? k.disclosure.lieWith : k.factId;
  const said = s.text?.statements.find((x) => x.factId === factId);
  if (!factId || !said) return undefined;
  const text = wordingNow(said.text, s.holds);
  if (lie || k.asserts) return { factId, text, lie: true };
  const learnedFrom = s.learnedFrom.get(knowledgeKey(s.ch.id, k.factId))!;
  return { factId, text, learnedFrom, lie: false, ...(k.distortion ? { distortion: k.distortion } : {}) };
}

/** Whether a question reaches a piece of knowledge (or the lie that covers it). */
export function reaches(s: Pick<Speaker, "facts">, k: KnowledgeEntry, q: Question): boolean {
  const topics = k.disclosure.topics;
  if (topics) {
    return topics.some((m) => {
      if (typeof m === "string") return m === q.topic.id;
      if (m.topic !== q.topic.id) return false;
      if (m.subject !== undefined && m.subject !== q.subject) return false;
      return m.window === undefined || (q.window !== undefined && q.window.from <= m.window.to && q.window.to >= m.window.from);
    });
  }
  if (!q.topic.open || q.subject === undefined) return false;
  return [k.factId, k.disclosure.lieWith].some((f) => f !== undefined && (s.facts.get(f)?.about as readonly string[] | undefined)?.includes(q.subject!));
}

/** What they say without being asked, when the interview starts. */
export function volunteer(s: Speaker): Answer {
  const out = nothing();
  if (s.memory.stance.cooperation < s.rules.stance.guardedBelow) return out;
  for (const k of s.ch.knowledge) {
    if (k.disclosure.default !== "volunteer" || !has(s, k) || k.factId in s.memory.told) continue;
    const t = tellingOf(s, k, false);
    if (t) out.tell.push(t);
  }
  return out;
}

export function answer(s: Speaker, q: Question): Answer {
  const out = nothing();
  const { stance } = s.memory;
  const willing = q.press || stance.cooperation >= s.rules.stance.guardedBelow;
  for (const k of s.ch.knowledge) {
    if (!has(s, k) || !reaches(s, k, q)) continue;
    if (k.factId in s.memory.told) {
      out.repeat.push(k.factId);
      continue;
    }
    const level = k.disclosure.default;
    const opens =
      unlocked(s, k) ||
      ((level === "volunteer" || level === "if_asked") && willing) ||
      (level === "if_pressed" && (q.press || stance.trust >= s.rules.stance.openFrom));
    if (opens) {
      const t = tellingOf(s, k, false);
      if (t) out.tell.push(t);
      continue;
    }
    const lie = k.disclosure.lieWith;
    if (lie !== undefined) {
      if (lie in s.memory.told) out.repeat.push(lie);
      else if (!out.tell.some((t) => t.factId === lie)) {
        const t = tellingOf(s, k, true);
        if (t) out.tell.push(t);
      }
    } else if (level !== "never") out.evasive = true;
  }
  return out;
}

/**
 * Their answer to a request for a source's records. Someone who would hand over what isn't theirs
 * to give answers just like someone who may. Their own phone (`own`) is always theirs to refuse.
 */
export function consentAnswer(s: Speaker, source: string, press: boolean, own = false): "agrees" | "declines" | "not_theirs" {
  const would = [...s.ch.consentAuthority, ...(s.ch.offers ?? [])].filter((a) => (a.sourceIds as readonly string[]).includes(source));
  if (would.length === 0) return own ? "declines" : "not_theirs";
  const willing = press || s.memory.stance.cooperation >= s.rules.stance.guardedBelow;
  return willing && would.some((a) => (a.when ?? []).every((c) => s.holds(c))) ? "agrees" : "declines";
}

/** Which of their knowledge is unlocked now: compare before and after showing a record. */
export function unlockedFacts(s: Speaker): Set<string> {
  return new Set(s.ch.knowledge.filter((k) => has(s, k) && unlocked(s, k)).map((k) => k.factId as string));
}

/**
 * Their reaction to a record: `before` is what was unlocked before it was shown. What they were
 * hiding only until confronted comes out at once; the rest can now be asked about.
 */
export function confront(s: Speaker, before: ReadonlySet<string>): Answer {
  const out = nothing();
  for (const k of s.ch.knowledge) {
    if (before.has(k.factId) || !has(s, k) || !unlocked(s, k) || k.factId in s.memory.told) continue;
    out.moved = true;
    if (k.disclosure.lieWith !== undefined && k.disclosure.lieWith in s.memory.told) out.lieExposed = true;
    if (k.disclosure.default !== "if_confronted") continue;
    const t = tellingOf(s, k, false);
    if (t) out.tell.push(t);
  }
  return out;
}

/**
 * A generic line. `n` picks one, so people don't repeat themselves; the choice needs no randomness.
 * A question's own lines (`instead`) go before anyone's.
 */
export function genericLine(s: Speaker, pool: LinePoolId, n: number, instead?: readonly string[]): string {
  const own = instead ?? (pool === "evasive" ? s.text?.evasive : pool === "unknown" ? s.text?.unknown : undefined);
  const p = s.rules.lines[pool];
  const list = own ?? (s.memory.stance.nervousness >= s.rules.stance.nervousFrom ? (p.nervous ?? p.calm) : p.calm);
  return list[n % list.length]!;
}

export function startingStance(ch: Character, rules: InterviewRules): Stance {
  const own = ch.interview?.stance ?? {};
  const { start } = rules.stance;
  return { cooperation: own.cooperation ?? start.cooperation, nervousness: own.nervousness ?? start.nervousness, trust: own.trust ?? start.trust };
}

// ---------- Statement text ----------

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export interface StatementText {
  text: string;
  mentions: EntityId[];
  /** When the speaker says it happened. Only if the text gives a time. */
  claimedTime?: GameTime;
}

/**
 * Fills a text's tokens. Times come from the event the speaker has the fact from, moved by their
 * distortion (`timeOffsetMinutes`, `dayOffset`) and rounded the way people give times.
 */
export function renderText(
  raw: string,
  o: {
    label: (id: string) => string;
    event?: WorldEvent | undefined;
    distortion?: KnowledgeEntry["distortion"];
    rounding: number;
    /** Nobody remembers something as later than now. */
    now: GameTime;
    calendar?: CalendarAnchor | undefined;
    anchor?: TimeAnchor | undefined;
  },
): StatementText {
  const num = (k: string) => (typeof o.distortion?.[k] === "number" ? (o.distortion[k] as number) : 0);
  const round = (t: number) => Math.round(t / o.rounding) * o.rounding;
  const remembered = o.event === undefined ? undefined : round(o.event.t + num("timeOffsetMinutes") + num("dayOffset") * 1440);
  const at = remembered === undefined ? undefined : Math.min(remembered, Math.floor(o.now / o.rounding) * o.rounding);
  const mentions: string[] = [];
  let timed = false;
  const text = fillTokens(raw, (t) => {
    if (t.kind === "entity") {
      if (!mentions.includes(t.id!)) mentions.push(t.id!);
      return t.shown ?? o.label(t.id!);
    }
    if (at === undefined) return "";
    if (t.kind === "day") return o.calendar ? WEEKDAYS[clockAt(at, o.calendar).weekday]! : "";
    timed = true;
    return (o.anchor ? formatDayTime(at, o.anchor) : formatGameTime(at)).split(" ").at(-1)!;
  });
  return { text, mentions: mentions as EntityId[], ...(timed && at !== undefined ? { claimedTime: at } : {}) };
}
