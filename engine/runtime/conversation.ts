import { traceKnowledge } from "../bake/knowledge";
import { anchorFrom } from "../load/time-notation";
import { parseT0Calendar } from "../model/calendar";
import { DEATH } from "../model/death";
import type { Character } from "../model/character";
import type { WorldEvent } from "../model/event";
import type { ActId, CharId, EntityId, EvId, EvtId, FactId, LocId, SubsystemId } from "../model/ids";
import type { AlwaysOrWhen, InterviewExchange, InterviewMemory, InterviewRecord, InterviewRules, TopicDef } from "../model/interview";
import { changeStance, type StanceChange } from "../model/stance";
import type { ActionLogEntry } from "../model/state";
import type { GameTime } from "../model/time";
import { relevanceOf } from "../subsystems/common";
import { INTERVIEW_RESOLVER, INTERVIEW_TIMES, INTERVIEWS_ID, STATEMENT } from "../subsystems/interviews";
import { INTERVIEW } from "../subsystems/interviews.vocab";
import { evidenceSpec } from "../subsystems/registry";
import type { ActCommand, InterviewCommand } from "./commands";
import { arrestedAt, prevented } from "./custody";
import * as talk from "./interview";
import { entityLabel, playerLabel, playerTimeFormatter } from "./known";
import { giveConsent, hasConsented, takesConsent } from "./legal";
import type { EvidenceDraft } from "./resolvers";
import type { Sim } from "./sim";

/**
 * Holding an interview (DESIGN §6.4): opening it, asking, pressing, showing records and ending it,
 * on the simulation's clock. engine/runtime/interview.ts decides what the person says; this module
 * spends the time, keeps their stance and memory, and files what they tell as statements.
 *
 * The action log gets its entry when the interview ends, so what people do about an interview
 * (behavior rules on `actionTaken`) happens once it is over.
 */

/** The interview going on now, if any. */
export function openInterview(sim: Sim): InterviewRecord | undefined {
  const last = sim.s.player.interviews.at(-1);
  return last && last.endedAt === undefined ? last : undefined;
}

/** Whether an action aimed at this target is a conversation. */
export function isInterview(sim: Sim, cmd: ActCommand): boolean {
  const action = sim.b.actions.get(cmd.action);
  return action?.resolve === INTERVIEW_RESOLVER && cmd.target !== undefined && sim.b.entities.get(cmd.target)?.kind === "character";
}

function rulesOf(sim: Sim): InterviewRules {
  const r = sim.b.worldRules.interviews;
  if (!r) throw new Error(`World rules have no "interviews" section`);
  return r;
}

const minutes = (sim: Sim, rule: string) => sim.timeOf({ rule }, sim.b.worldRules.actionTimes);

/** The questions the player can ask now. The same whoever is being interviewed. */
export function offeredTopics(sim: Sim): TopicDef[] {
  return sim.b.topics.filter((t) => sim.allHold(t.availableWhen) && (t.subject ? subjectsFor(sim, t).length > 0 : !t.consent || asksPeople(sim)));
}

/** Whether the player can ask something of people themselves that takes their consent (a sample). */
const asksPeople = (sim: Sim) => [...sim.b.actions.values()].some((a) => a.target?.kinds.includes("character") && a.authorization?.kinds.includes("consent"));

/** What the player knows that a question can be about. */
export function subjectsFor(sim: Sim, t: TopicDef): EntityId[] {
  return sim.s.player.knownEntities.filter((id) => {
    const e = sim.b.entities.get(id);
    return e !== undefined && (t.subject as readonly string[] | undefined)?.includes(e.kind) === true && (!t.consent || takesConsent(sim, e));
  });
}

/** Whether a thing is their own phone or social account: the one they use, or that is in their name. */
const isTheirs = (sim: Sim, who: string, id: string) => {
  const e = sim.b.entities.get(id);
  if (id === who) return true;
  return (e?.kind === "phone" || e?.kind === "social_account") && e.links.some((l) => l.to === who);
};

/** Nobody can reach them now, whatever the player does. Someone under arrest can always be reached. */
export const isAway = (sim: Sim, ch: Character): boolean => arrestedAt(sim, ch.id) === undefined && applies(sim, ch.interview?.unreachable);
/** They couldn't be reached at any point since `from`. */
export const outOfReach = (sim: Sim, ch: Character, from: GameTime): boolean => isAway(sim, ch) || busyBetween(sim, ch.id, from, sim.now);
/** They won't talk to the police now. */
export const isUnwilling = (sim: Sim, ch: Character): boolean => applies(sim, ch.interview?.refuses);

const applies = (sim: Sim, when: AlwaysOrWhen | undefined) => when === true || (when !== undefined && when.some((c) => sim.holds(c)));

/**
 * Whether the world has the person somewhere, doing something, at any point strictly between two
 * moments: in the log, or about to be through a scheduled change or a reaction already under way.
 * The dead are never free again.
 * The player is only ever told that they couldn't be reached.
 */
export function busyBetween(sim: Sim, who: string, from: GameTime, to: GameTime): boolean {
  if (arrestedAt(sim, who) !== undefined) return false;
  const hits = (e: { type: string; location?: string | undefined; actors: readonly string[]; payload: Record<string, unknown> }, t: number, tEnd: number) =>
    t < to && ((tEnd > from && e.location !== undefined && e.actors.includes(who) && sim.b.vocabulary.presence(e.type) !== "remote") || (e.type === DEATH && e.payload["deceased"] === who));
  const { world } = sim.s;
  if ([...sim.b.events, ...world.appendedEvents].some((e) => hits(e, e.t, e.tEnd ?? e.t))) return true;
  const coming = (at: number, effects: (typeof sim.a.schedule)[number]["effects"]) =>
    effects.some((x) => x.type === "appendEvents" && x.events.some((e) => hits(e, at + e.offset, at + e.offset + (e.duration ?? 0))));
  for (const s of sim.a.schedule) {
    if (world.scheduleDone[s.id]) continue;
    const at = s.at + (world.scheduleShifts[s.id] ?? 0);
    if (at < to && coming(at, s.effects) && (!s.when || sim.holds(s.when))) return true;
  }
  return world.pendingEffects.some((p) => p.dueAt < to && coming(p.dueAt, sim.a.rules.find((r) => r.id === p.rule)?.effects ?? []));
}

// ---------- Starting ----------

/** Starts an interview: the approach, the greeting, and what the person says unasked. */
export function begin(sim: Sim, cmd: ActCommand): void {
  const action = sim.b.actions.get(cmd.action)!;
  const ch = sim.b.entities.get(cmd.target!) as Character;
  const start = sim.now;
  const opening = sim.timeOf(action.timeCost, sim.b.worldRules.actionTimes);

  const away = isAway(sim, ch) || busyBetween(sim, ch.id, start, start + opening);
  if (away || isUnwilling(sim, ch)) {
    const code = away ? "unreachable" : "refused";
    const run = () => {
      const entry = log(sim, action.id, ch.id, start, code);
      sim.lastResult = { seq: entry.seq, code, evidence: [], notes: [] };
    };
    sim.runSteps([{ at: start + minutes(sim, INTERVIEW_TIMES.attempt), run }]);
    return;
  }

  const seq = sim.s.player.log.length;
  const rec: InterviewRecord = { seq, action: action.id, character: ch.id, startedAt: start, exchanges: [] };
  sim.s.player.interviews.push(rec);
  meet(sim, ch);
  sim.appendEvent({ id: eventId(sim, seq), t: start, type: INTERVIEW, actors: [ch.id], payload: {}, tags: ["background"], facts: [], conveys: [] });
  const run = () => {
    if (leaves(sim, rec, start)) return;
    const t = talkIn(sim, rec);
    const greeting = t.own(t.speaker.text?.opening) ?? t.generic("opening");
    const said = t.file(talk.volunteer(t.speaker).tell, null);
    record(t, rec, { kind: "opening" }, [greeting, ...said.lines], said.ids);
  };
  sim.runSteps([{ at: start + opening, run }]);
}

/** Their stance for this interview: where they start, or where the last one left them, calmed a little. */
function meet(sim: Sim, ch: Character): void {
  const { world } = sim.s;
  const rules = rulesOf(sim);
  const start = talk.startingStance(ch, rules);
  const before = world.interviews[ch.id];
  const had = before?.stance ?? start;
  const recovered = before ? Math.min(start.cooperation, had.cooperation + rules.stance.recovery) : 0;
  // Never 0: nobody is locked out for good.
  world.interviews[ch.id] = { ...(before ?? { shown: [], told: {} }), stance: { ...had, cooperation: Math.max(1, had.cooperation, recovered) } };
}

const eventId = (sim: Sim, seq: number) => `${sim.s.caseId}:evt.gen.interview.${seq}` as EvtId;

// ---------- During ----------

/** Why an interview command can't be done now; empty if it can. */
export function checkInterview(sim: Sim, cmd: InterviewCommand): string[] {
  if (sim.ended) return ["The case is over"];
  if (!openInterview(sim)) return ["You aren't interviewing anyone"];
  if (cmd.type === "interview_end") return [];
  if (cmd.type === "interview_present") return Object.hasOwn(sim.s.player.evidence, cmd.evidence) ? [] : [`You don't hold evidence "${cmd.evidence}"`];

  const topic = offeredTopics(sim).find((t) => t.id === cmd.topic);
  if (!topic) return [`"${cmd.topic}" is not a question you can ask now`];
  const errors: string[] = [];
  if (topic.subject) {
    if (!cmd.subject) errors.push(`"${topic.label}" needs someone or something to ask about`);
    else if (!sim.s.player.knownEntities.includes(cmd.subject)) errors.push(`You don't know of "${cmd.subject}"`);
    else if (!subjectsFor(sim, topic).includes(cmd.subject)) errors.push(`"${topic.label}" can't be asked about "${cmd.subject}"`);
  } else if (cmd.subject) errors.push(`"${topic.label}" isn't about anyone in particular`);
  if (topic.window) {
    if (!cmd.window) errors.push(`"${topic.label}" needs a time window`);
    else if (cmd.window.to > sim.now) errors.push("The time window can't reach into the future");
  } else if (cmd.window) errors.push(`"${topic.label}" takes no time window`);
  return errors;
}

/** Runs an interview command. Call `checkInterview` first. */
export function converse(sim: Sim, cmd: InterviewCommand): void {
  const rec = openInterview(sim)!;
  if (cmd.type === "interview_end") return endByPlayer(sim);
  const start = sim.now;
  const done = start + minutes(sim, INTERVIEW_TIMES.question);
  // They have somewhere to be before this could be answered.
  if (busyBetween(sim, rec.character, start, done)) return sim.runSteps([{ at: start, run: () => leave(sim, rec) }]);
  const run = () => {
    if (leaves(sim, rec, start)) return;
    if (cmd.type === "interview_ask") ask(sim, rec, cmd);
    else show(sim, rec, cmd.evidence);
  };
  sim.runSteps([{ at: done, run }]);
}

function ask(sim: Sim, rec: InterviewRecord, cmd: Extract<InterviewCommand, { type: "interview_ask" }>): void {
  const t = talkIn(sim, rec);
  const topic = sim.b.topics.find((x) => x.id === cmd.topic)!;
  const words = t.question(topic, cmd.subject, cmd.window);
  const kind = cmd.press ? "press" : "ask";
  const asked = rec.exchanges.some(
    (x) => x.kind === kind && x.topic === cmd.topic && x.subject === cmd.subject && x.window?.from === cmd.window?.from && x.window?.to === cmd.window?.to,
  );

  const { stance } = t.speaker.rules;

  if (topic.consent) {
    const source = cmd.subject ?? (rec.character as EntityId);
    const what = hasConsented(sim, rec.character, source) ? "repeat" : talk.consentAnswer(t.speaker, source, cmd.press, isTheirs(sim, rec.character, source));
    if (what === "agrees") giveConsent(sim, rec.character, source);
    const own = what === "agrees" ? t.own(t.speaker.text?.consents?.find((c) => c.source === source)?.text) : undefined;
    record(t, rec, { kind, question: words, topic: cmd.topic, ...(cmd.subject ? { subject: source } : {}) }, [own ?? t.generic(what)], []);
    if (cmd.press) t.move(stance.press);
    if (asked && what !== "agrees") t.move(stance.repeat);
    return finishIfFedUp(t, rec);
  }

  const a = talk.answer(t.speaker, { topic, subject: cmd.subject, window: cmd.window, press: cmd.press });
  const said = t.file(a.tell, words);
  const lines = [...said.lines];
  if (lines.length === 0 && a.repeat.length > 0) lines.push(t.generic("repeat"), ...t.earlier(a.repeat));
  if (a.evasive) lines.push(t.generic("evasive"));
  if (lines.length === 0) lines.push(t.generic("unknown", topic.nothing));
  record(
    t,
    rec,
    { kind, question: words, topic: cmd.topic, ...(cmd.subject ? { subject: cmd.subject } : {}), ...(cmd.window ? { window: cmd.window } : {}) },
    lines,
    said.ids,
  );
  if (cmd.press) t.move(stance.press);
  if (asked && a.tell.length === 0) t.move(stance.repeat);
  finishIfFedUp(t, rec);
}

function show(sim: Sim, rec: InterviewRecord, id: EvId): void {
  const t = talkIn(sim, rec);
  const item = sim.s.player.evidence[id]!.item;
  const words = `Shown: ${evidenceSpec(sim.b.vocabulary, item.category, item.subtype)?.label ?? item.subtype}`;
  const before = talk.unlockedFacts(t.speaker);
  const { shown } = t.speaker.memory;
  if (!shown.includes(id)) shown.push(id);
  const a = talk.confront(t.speaker, before);
  const said = t.file(a.tell, words);
  const lines = said.lines.length ? said.lines : [t.generic(a.moved ? "moved" : "unmoved")];
  record(t, rec, { kind: "show", question: words, shown: id }, lines, said.ids);
  if (a.lieExposed) t.move(t.speaker.rules.stance.lieExposed);
  finishIfFedUp(t, rec);
}

// ---------- Ending ----------

/** Ends the open interview because the player does (or does something else). Reactions run now. */
export function endByPlayer(sim: Sim): void {
  const rec = openInterview(sim);
  if (!rec) return;
  const run = () => {
    const asked = rec.exchanges.filter((x) => x.kind === "ask" || x.kind === "press");
    const memory = sim.s.world.interviews[rec.character]!;
    if (asked.length > 0 && !asked.some((x) => x.kind === "press")) memory.stance = changeStance(memory.stance, rulesOf(sim).stance.calm);
    close(sim, rec, "player");
  };
  sim.runSteps([{ at: sim.now, run }]);
}

/** The case ended during an interview: close it, so the log is whole. Nothing reacts any more. */
export function cutShort(sim: Sim): void {
  const rec = openInterview(sim);
  if (rec) close(sim, rec, undefined);
}

function close(sim: Sim, rec: InterviewRecord, by: InterviewRecord["endedBy"]): void {
  rec.endedAt = sim.now;
  if (by) rec.endedBy = by;
  log(sim, rec.action, rec.character, rec.startedAt, "ok");
  sim.applyActionEffects(sim.b.actions.get(rec.action)!);
}

/** If the world has them elsewhere by now, they go without answering. */
function leaves(sim: Sim, rec: InterviewRecord, since: GameTime): boolean {
  if (!busyBetween(sim, rec.character, since, sim.now)) return false;
  leave(sim, rec);
  return true;
}

function leave(sim: Sim, rec: InterviewRecord): void {
  const t = talkIn(sim, rec);
  record(t, rec, { kind: "close" }, [t.generic("left")], []);
  close(sim, rec, "left");
}

function log(sim: Sim, actionId: ActId, target: EntityId, startedAt: GameTime, result: ActionLogEntry["result"]): ActionLogEntry {
  const entry: ActionLogEntry = { seq: sim.s.player.log.length, actionId, target, startedAt, at: sim.now, citations: [], result };
  sim.s.player.log.push(entry);
  return entry;
}

// ---------- One answer ----------

const byTimeThenId = (a: WorldEvent, b: WorldEvent) => a.t - b.t || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** The person interviewed, answering now. */
function talkIn(sim: Sim, rec: InterviewRecord): Talk {
  const before = rec.exchanges.reduce((n, x) => n + x.evidence.length, 0);
  return new Talk(sim, { seq: rec.seq, character: rec.character, event: eventId(sim, rec.seq), slug: (i) => `r${rec.seq}_${before + i}`, turn: rec.seq + rec.exchanges.length });
}

function record(t: Talk, rec: InterviewRecord, what: Omit<InterviewExchange, "at" | "answer" | "evidence">, answer: string[], evidence: EvId[]): void {
  rec.exchanges.push({ at: t.sim.now, ...what, answer, evidence });
  t.sim.lastResult = { seq: rec.seq, code: "ok", evidence, notes: [] };
}

/** Out of patience: they end it. */
function finishIfFedUp(t: Talk, rec: InterviewRecord): void {
  if (t.speaker.memory.stance.cooperation > 0) return;
  // Not `record`: the result the player gets is the answer's.
  rec.exchanges.push({ at: t.sim.now, kind: "close", answer: [talkIn(t.sim, rec).generic("done")], evidence: [] });
  close(t.sim, rec, "character");
}

/** Who is answering, and how what they say is filed. */
export interface Occasion {
  /** The `seq` of the action. */
  seq: number;
  character: CharId;
  /** The interview or canvass in the log. */
  event: EvtId;
  /** Evidence id slug of the n-th statement taken now, from 1. */
  slug: (n: number) => string;
  /** Picks a generic line, so people don't repeat themselves. */
  turn: number;
}

/** One person answering at one moment. */
export class Talk {
  readonly speaker: talk.Speaker;

  constructor(
    readonly sim: Sim,
    readonly at: Occasion,
  ) {
    const ch = sim.b.entities.get(at.character) as Character;
    // At a canvass nobody has met them yet.
    const memory: InterviewMemory = (sim.s.world.interviews[at.character] ??= { stance: talk.startingStance(ch, rulesOf(sim)), shown: [], told: {} });
    const shown = new Set<string>(memory.shown);
    const happened = [...sim.b.events, ...sim.s.world.appendedEvents].filter((e) => e.t <= sim.now && (e.facts.length > 0 || e.conveys.length > 0) && !prevented(sim, e, e.t)).sort(byTimeThenId);
    this.speaker = {
      ch,
      text: sim.b.interviewText.get(at.character),
      memory,
      rules: rulesOf(sim),
      facts: sim.b.facts,
      learnedFrom: traceKnowledge(happened, sim.b.characters).learnedFrom,
      // Holding a record is not enough to open someone up: they have to have seen it.
      holds: (c) => {
        for (const id of memory.shown) shown.add(id);
        return sim.holds(c, shown);
      },
    };
  }

  /** The question as the player puts it. */
  question(t: TopicDef, subject: string | undefined, window: { from: GameTime; to: GameTime } | undefined): string {
    const fmt = playerTimeFormatter(this.sim.b);
    const fill: Record<string, string> = {
      ...(subject ? { subject: playerLabel(this.sim.b, new Set<string>(this.sim.s.player.knownEntities), this.sim.b.entities.get(subject)!) } : {}),
      ...(window ? { from: fmt(window.from), to: fmt(window.to) } : {}),
    };
    return t.ask.replace(/\{(subject|from|to)\}/g, (raw, k: string) => fill[k] ?? raw);
  }

  generic(pool: Parameters<typeof talk.genericLine>[1], instead?: readonly string[]): string {
    return this.render(talk.genericLine(this.speaker, pool, this.at.turn, instead)).text;
  }

  own(w: Parameters<typeof talk.wordingNow>[0] | undefined): string | undefined {
    return w === undefined ? undefined : this.render(talk.wordingNow(w, this.speaker.holds)).text;
  }

  /** What they said before about facts they already told. */
  earlier(facts: readonly string[]): string[] {
    const { told } = this.speaker.memory;
    return facts.flatMap((f) => {
      const id = told[f as FactId];
      const said = id === undefined ? undefined : this.sim.s.player.evidence[id]?.item.data["statement"];
      return typeof said === "string" ? [said] : [];
    });
  }

  /** Takes down what they tell as statements, and gives the lines as said. */
  file(tell: readonly talk.Telling[], question: string | null): { lines: string[]; ids: EvId[] } {
    const { sim } = this;
    const lines: string[] = [];
    const drafts: EvidenceDraft[] = [];
    for (const t of tell) {
      const source = t.learnedFrom === undefined ? undefined : sim.eventById(t.learnedFrom);
      const said = this.render(t.text, source, t.distortion);
      lines.push(said.text);
      // Every statement looks alike, whether it is true, mistaken or a lie: what it is worth is for
      // the player to work out. Only the hidden side knows what it supports.
      const isTrue = !t.lie && sim.b.facts.get(t.factId)?.truth !== false;
      drafts.push({ ...this.statement(said, question, source), ...(t.lie ? { relevance: "misleading" as const } : {}), supports: isTrue ? [t.factId as FactId] : [] });
    }
    const ids = this.store(drafts);
    tell.forEach((t, i) => {
      this.speaker.memory.told[t.factId as FactId] = ids[i]!;
    });
    return { lines, ids };
  }

  /** Takes down something they saw that has nothing to do with the case. */
  fileSighting(text: string, saw: WorldEvent, question: string): EvId[] {
    return this.store([{ ...this.statement(this.render(text, saw), question, saw), supports: [] }]);
  }

  private statement({ text, mentions, claimedTime }: talk.StatementText, question: string | null, source: WorldEvent | undefined): EvidenceDraft {
    const { sim, at } = this;
    const ofKind = (kind: string) => mentions.filter((id) => sim.b.entities.get(id)?.kind === kind);
    return {
      view: {
        category: INTERVIEWS_ID as SubsystemId,
        subtype: STATEMENT,
        source: at.character,
        ...(claimedTime === undefined ? {} : { eventTime: claimedTime }),
        characters: ofKind("character") as CharId[],
        locations: ofKind("location") as LocId[],
        data: { speaker: at.character, question, statement: text, mentions },
        reliability: sim.b.worldRules.reliability["witness"] ?? 0.7,
      },
      derivedFrom: [at.event, ...(source ? [source.id] : [])],
      relevance: relevanceOf(source ? [source] : []),
      identifies: mentions,
    };
  }

  /** Whoever says something, the player now knows. */
  private store(drafts: EvidenceDraft[]): EvId[] {
    return this.sim.store({ evidence: drafts, reveals: drafts.length ? [this.at.character] : [] }, "A conversation", this.at.slug, undefined, this.at.seq);
  }

  move(d: StanceChange): void {
    this.speaker.memory.stance = changeStance(this.speaker.memory.stance, d);
  }

  /** Fills in a text. Whatever it names, the player now knows of. */
  private render(raw: string, event?: WorldEvent, distortion?: talk.Telling["distortion"]): talk.StatementText {
    const m = this.sim.b.manifest;
    const out = talk.renderText(raw, {
      label: (id) => entityLabel(this.sim.b.entities.get(id)!),
      event,
      distortion,
      rounding: this.speaker.rules.timeRounding,
      now: this.sim.now,
      calendar: m.t0Calendar ? parseT0Calendar(m.t0Calendar) : undefined,
      anchor: anchorFrom(m.t0Calendar, m.t0DayNumber),
    });
    this.sim.learnOf(out.mentions);
    return out;
  }
}
