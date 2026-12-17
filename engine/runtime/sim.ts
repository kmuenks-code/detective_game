import { assess, factMatters, type Assessment } from "../assessment/grade";
import type { BakedCase } from "../bake/bake";
import { evaluate, type ConditionContext } from "../conditions/evaluate";
import { resolveTimeSpec } from "../load/case-package";
import type { ActionDef, ActionTarget, TimeSpec } from "../model/action";
import type { BehaviorRule } from "../model/behavior";
import type { Character } from "../model/character";
import type { Condition, EvidenceMatch, ReportedMatch, RequestNoteMatch } from "../model/condition";
import type { Effect } from "../model/effect";
import type { Entity } from "../model/entity";
import type { WorldEvent } from "../model/event";
import type { EvidenceHidden, EvidenceView } from "../model/evidence";
import { parseId, type ActId, type CharId, type EntityId, type EvId, type EvtId, type LocId, type OutcomeId, type RuleId, type SchedId } from "../model/ids";
import type { AuthorizationKind, ImproperReason } from "../model/legal";
import { isInstanceOf, isRepeatInstanceOf, repeatInstanceId } from "../model/repeat-ids";
import type { ActionResultCode, CampaignContext, PendingRequest, PlayerState, RequestItem, ResultNote, TimeWindow, WorldRuntime } from "../model/state";
import type { Stance } from "../model/stance";
import type { GameTime } from "../model/time";
import { makeTravelTime, type TravelTime } from "../model/travel";
import type { RngState } from "../rng/rng";
import { canonicalJson } from "../util/hash";
import { jsonClone } from "../util/clone";
import { analyze, type CaseAnalysis } from "./analysis";
import type { ActCommand } from "./commands";
import * as legal from "./legal";
import * as conversation from "./conversation";
import { arrestedAt, prevented, takeIntoCustody } from "./custody";
import { startingStance } from "./interview";
import { canvass } from "./canvass";
import { deliverTips, nextTip } from "./tips";
import { actionEventId, type EvidenceDraft, type Resolver, type ResolverOutput, type ResolverWorld } from "./resolvers";
import { SUBSYSTEMS, evidenceSpec, querySpec } from "../subsystems/registry";
import { CANVASS_RESOLVER } from "../subsystems/canvass";
import { sourceRetention } from "../subsystems/common";
import { RELOCATED } from "../subsystems/core.vocab";
import { SAMPLE_RESOLVER } from "../subsystems/physical.vocab";
import { weatherAt } from "../subsystems/search-ops";
import type { EvidenceSpec, QueryFieldContext } from "../subsystems/types";

/**
 * The world simulation (DESIGN §6.1). A Sim wraps a private copy of the game state and moves it
 * forward. Time jumps between breakpoints, the moments a condition can change; nothing can change
 * between them. At each instant, in this order:
 *
 *   1. scheduled changes that are due (id order; `when` checked now)
 *   2. delayed rule effects that are due (by due time, rule id, firing)
 *   3. answers to requests (a court's, an organization's), records that are ready and tips arrive
 *      in the inbox (first pass only)
 *   4. the player's own steps: arriving on site, completing the action, an answer (first pass only)
 *   5. behavior rules (id order); 1, 2 and 5 repeat until nothing more happens (capped)
 *   6. terminal outcomes (highest priority first); at the time limit, any outcome
 *
 * Once the player has filed their report nothing reaches them any more, and the world runs on to the
 * time limit by itself.
 *
 * Deterministic: no clocks, no unseeded randomness, everything in a fixed order.
 */

/** The whole state of one case in progress. Plain JSON (saves are this plus a schema version). */
export interface GameState {
  caseId: string;
  seed: string;
  rng: RngState;
  campaign: CampaignContext;
  world: WorldRuntime;
  player: PlayerState;
}

/** What the player sees of an action they just took. */
export interface ActionResult {
  seq: number;
  code: ActionResultCode;
  /** Evidence received now (async requests deliver theirs to the inbox later). */
  evidence: EvId[];
  /** For records requests: when the results will arrive, or when the answer comes if someone has to allow it first. */
  readyAt?: GameTime;
  /** Who has to allow it first. Nothing says yet what they will decide. */
  awaiting?: "court" | "organization";
  /** Notes on immediate results (a search too broad...). Async requests put theirs on the inbox item. */
  notes: ResultNote[];
}

/** On what authority records were obtained. */
export interface Grant {
  basis: AuthorizationKind;
  consentBy?: EntityId | undefined;
  /** Hidden: the basis doesn't hold. */
  improper?: ImproperReason | undefined;
}

/** An authoring or engine fault (e.g. rules that keep re-triggering each other). Not a player error. */
export class RuntimeError extends Error {}

/** World-rules `actionTimes` key: writing up a request. */
const FILING = "request_filing";

/** More passes than this at one instant means rules keep triggering each other. */
export const CASCADE_LIMIT = 64;

/** Part of what the player is in the middle of, run when its moment comes. */
export interface Step {
  at: GameTime;
  run: () => void;
}

interface InFlight {
  cmd: ActCommand;
  action: ActionDef;
  startedAt: GameTime;
  notThere: boolean;
  /** Only leave to do it is asked for now: nobody goes anywhere yet. */
  filing: boolean;
}

const cmpStr = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const byTimeThenId = (a: WorldEvent, b: WorldEvent) => a.t - b.t || cmpStr(a.id, b.id);

export class Sim {
  readonly a: CaseAnalysis;
  readonly travel: TravelTime;
  private readonly appendedById = new Map<string, WorldEvent>();
  private readonly ordinaryById = new Map<string, WorldEvent>();
  /** Template id → times of its repeat instances. */
  private readonly instanceTimes = new Map<string, number[]>();
  /** What is left of what the player is doing, in time order. */
  private steps: Step[] = [];
  lastResult: ActionResult | undefined;
  private graded: Assessment | undefined;

  constructor(
    readonly b: BakedCase,
    readonly s: GameState,
    readonly resolvers: Readonly<Record<string, Resolver>>,
  ) {
    this.a = analyze(b);
    this.travel = makeTravelTime(b.travel, b.worldRules.travel.defaultMinutes);
    for (const e of s.world.appendedEvents) this.indexAppended(e);
    for (const e of s.world.ordinaryEvents) this.ordinaryById.set(e.id, e);
  }

  get now(): GameTime {
    return this.s.player.clock;
  }

  get ended(): boolean {
    return this.s.player.ended !== undefined;
  }

  // ---------- Conditions ----------

  /** `shown`: in an interview, only the records shown to the person count as evidence. */
  ctx(shown?: ReadonlySet<string>): ConditionContext {
    const { world, player, campaign } = this.s;
    const now = this.now;
    return {
      now: () => now,
      hasEvidenceMatching: (m) => this.hasEvidenceMatching(m, shown),
      knowsEntity: (id) => player.knownEntities.includes(id),
      visited: (id) => player.visited.includes(id),
      counter: (id) => world.counters[id] ?? 0,
      eventTimes: (id) => this.eventTimes(id).filter((t) => t <= now),
      ruleFiredTimes: (id) => world.firedRules.filter((r) => r.id === id).map((r) => r.at),
      actionTimes: (id, target) => this.actionTimes(id, target),
      entityLocation: (id) => world.entityLocations[id],
      campaignFlag: (id) => campaign.flags[id] === true,
      stance: (id, axis) => this.stanceOf(id)[axis],
      foundTimes: (id) => player.found.filter((f) => f.who === id).map((f) => f.at),
      inCustody: (id) => arrestedAt(this, id) !== undefined,
      established: (id) => this.assessment()?.established.includes(id) ?? false,
      reported: (m) => this.reported(m),
      improper: (m) => Object.values(world.evidenceProvenance).filter((h) => h.improper !== undefined && (m.reason === undefined || h.improper === m.reason)).length,
      requestNotes: (m) => this.requestNotes(m),
    };
  }

  /** How the filed report turned out, or undefined until there is one. Nothing it depends on changes after that. */
  assessment(): Assessment | undefined {
    if (this.s.player.filedAt === undefined) return undefined;
    return (this.graded ??= assess(this));
  }

  private reported(m: ReportedMatch): number {
    const rules = this.b.worldRules.assessment;
    const a = this.assessment();
    if (!rules || !a) return 0;
    const about = m.fact === undefined ? undefined : factMatters(this.b, rules, this.b.facts.get(m.fact)!);
    return a.findings.filter((f) => (m.grade === undefined || f.grade === m.grade) && (m.reason === undefined || f.reason === m.reason) && (!about || [...f.matters].some((x) => about.has(x)))).length;
  }

  /** Requests that came back with a note. A search too broad to answer says so on its log entry. */
  private requestNotes(m: RequestNoteMatch): number {
    const { log, inbox } = this.s.player;
    const noted = new Set(inbox.flatMap((i) => (i.kind === "request" && i.notes.some((n) => n.code === m.code) ? [i.seq] : [])));
    return log.filter((e) => (noted.has(e.seq) || (m.code === "too_many_matches" && e.tooBroad)) && (m.action === undefined || e.actionId === m.action) && (m.target === undefined || e.target === m.target)).length;
  }

  holds(c: Condition, shown?: ReadonlySet<string>): boolean {
    return evaluate(c, this.ctx(shown));
  }

  /** How a character feels about the player now: what interviews made of it, else where they start. */
  private stanceOf(id: CharId): Stance {
    const met = this.s.world.interviews[id];
    if (met) return met.stance;
    const ch = this.b.entities.get(id);
    const rules = this.b.worldRules.interviews;
    if (!rules || ch?.kind !== "character") return { cooperation: 0, nervousness: 0, trust: 0 };
    return startingStance(ch as Character, rules);
  }

  /** When an action was taken. Failing to reach someone, or only asking a court for leave, doesn't count: nothing happened. */
  private actionTimes(id: string, target?: string): number[] {
    return this.s.player.log.filter((l) => l.actionId === id && (target === undefined || l.target === target) && l.result !== "unreachable" && !l.filed).map((l) => l.at);
  }

  allHold(list: readonly Condition[]): boolean {
    if (list.length === 0) return true;
    const ctx = this.ctx();
    return list.every((c) => evaluate(c, ctx));
  }

  /** Every time the event happened or will happen (baked, appended, and repeat instances of a template id). */
  private eventTimes(id: string): number[] {
    const out: number[] = [];
    const baked = this.a.bakedEvents.get(id);
    if (baked && !prevented(this, baked, baked.t)) out.push(baked.t);
    const appended = this.appendedById.get(id);
    if (appended) out.push(appended.t);
    out.push(...(this.instanceTimes.get(id) ?? []));
    out.push(...(this.a.seriesTimes.get(id) ?? []));
    return out;
  }

  eventById(id: string): WorldEvent | undefined {
    return this.a.bakedEvents.get(id) ?? this.appendedById.get(id) ?? this.ordinaryById.get(id);
  }

  private hasEvidenceMatching(m: EvidenceMatch, shown?: ReadonlySet<string>): boolean {
    const { player, world } = this.s;
    return Object.entries(player.evidence).some(([id, { item }]) => {
      if (shown && !shown.has(id)) return false;
      const hidden = world.evidenceProvenance[id as EvId];
      return hidden !== undefined && this.matches(item, hidden, m);
    });
  }

  /** Whether one record is what a match describes. */
  matches(item: EvidenceView, hidden: EvidenceHidden, m: EvidenceMatch): boolean {
    if (m.category !== undefined && item.category !== m.category) return false;
    if (m.subtype !== undefined && item.subtype !== m.subtype) return false;
    if (m.source !== undefined && item.source !== m.source) return false;
    if (m.shows !== undefined && !hidden.identifies.includes(m.shows)) return false;
    if (m.eventTime !== undefined) {
      if (item.eventTime === undefined) return false;
      if (m.eventTime.after !== undefined && item.eventTime < m.eventTime.after) return false;
      if (m.eventTime.before !== undefined && item.eventTime >= m.eventTime.before) return false;
    }
    if (m.legalBasisIn !== undefined && !m.legalBasisIn.includes(hidden.improper ? "improper" : (item.legalBasis ?? "none"))) return false;
    const ev = m.derivedFromEvent;
    if (ev !== undefined && !hidden.derivedFrom.some((d) => d === ev || isInstanceOf(d, ev))) return false;
    const fact = m.establishesFact;
    return fact === undefined || (hidden.supports?.includes(fact) ?? hidden.derivedFrom.some((d) => this.eventById(d)?.facts.includes(fact)));
  }

  private indexAppended(e: WorldEvent): void {
    this.appendedById.set(e.id, e);
    const dot = e.id.lastIndexOf(".n");
    if (dot > 0) {
      const template = e.id.slice(0, dot);
      if (this.a.repeatTemplates.has(template) && isRepeatInstanceOf(e.id, template)) {
        const list = this.instanceTimes.get(template) ?? [];
        list.push(e.t);
        this.instanceTimes.set(template, list);
      }
    }
  }

  // ---------- Time ----------

  /** The earliest moment after `now` at which anything can change. */
  private nextBreakpoint(): GameTime {
    const now = this.now;
    const { world, player } = this.s;
    let best = this.b.manifest.timeLimit;
    const consider = (t: number) => {
      if (t > now && t < best) best = t;
    };

    for (const t of this.a.timeConstants) {
      if (t > now) {
        consider(t);
        break;
      }
    }
    for (const s of this.a.schedule) if (!world.scheduleDone[s.id]) consider(s.at + (world.scheduleShifts[s.id] ?? 0));
    for (const p of world.pendingEffects) consider(p.dueAt);
    for (const r of player.pendingRequests) consider(r.readyAt);
    for (const st of this.steps) consider(st.at);
    for (const id of this.a.eventRefs) for (const t of this.eventTimes(id)) consider(t);
    for (const e of world.appendedEvents) consider(e.t);
    const tip = player.filedAt === undefined ? nextTip(this) : undefined;
    if (tip !== undefined) consider(tip);
    for (const w of this.a.withinLast) {
      const times =
        w.kind === "event"
          ? this.eventTimes(w.id)
          : w.kind === "rule"
            ? world.firedRules.filter((r) => r.id === w.id).map((r) => r.at)
            : w.kind === "found"
              ? player.found.filter((f) => f.who === w.id).map((f) => f.at)
              : this.actionTimes(w.id, w.target);
      for (const t of times) consider(t + w.n + 1);
    }
    return best;
  }

  /** Runs the world forward to `to` (never past the time limit), stopping early if the case ends. */
  advance(to: GameTime): void {
    const limit = this.b.manifest.timeLimit;
    const target = Math.min(to, limit);
    while (!this.ended && this.now < target) {
      const next = Math.min(this.nextBreakpoint(), target);
      this.s.player.clock = next;
      this.processInstant();
    }
  }

  processInstant(): void {
    const now = this.now;
    for (let pass = 0; ; pass++) {
      if (pass >= CASCADE_LIMIT) {
        throw new RuntimeError(`More than ${CASCADE_LIMIT} rounds of rules at T+${now} min: rules keep triggering each other`);
      }
      let changed = this.runSchedule();
      changed = this.runDueEffects() || changed;
      if (pass === 0) {
        changed = this.deliverInbox() || changed;
        if (this.s.player.filedAt === undefined) changed = deliverTips(this) || changed;
        changed = this.runPlayerSteps() || changed;
      }
      changed = this.runRules() || changed;
      if (!changed) break;
    }
    this.checkOutcomes();
  }

  // ---------- 1. Scheduled changes ----------

  private runSchedule(): boolean {
    const { world } = this.s;
    let any = false;
    for (const s of this.a.schedule) {
      if (world.scheduleDone[s.id]) continue;
      if (s.at + (world.scheduleShifts[s.id] ?? 0) > this.now) continue;
      any = true;
      if (s.when && !this.holds(s.when)) {
        world.scheduleDone[s.id] = "skipped";
        continue;
      }
      world.scheduleDone[s.id] = "fired";
      this.applyEffects(s.effects, 1, false);
    }
    return any;
  }

  // ---------- 2. Delayed rule effects ----------

  private runDueEffects(): boolean {
    const { world } = this.s;
    const due = world.pendingEffects.filter((p) => p.dueAt <= this.now);
    if (due.length === 0) return false;
    world.pendingEffects = world.pendingEffects.filter((p) => p.dueAt > this.now);
    due.sort((x, y) => x.dueAt - y.dueAt || cmpStr(x.rule, y.rule) || x.firing - y.firing);
    for (const p of due) {
      const rule = this.rule(p.rule);
      if (!this.lands(rule)) continue;
      this.applyEffects(rule.effects, p.firing, !rule.once);
    }
    return true;
  }

  // ---------- 5. Behavior rules ----------

  private rule(id: string): BehaviorRule {
    const r = this.a.rules.find((x) => x.id === id);
    if (!r) throw new RuntimeError(`Unknown rule ${id}`);
    return r;
  }

  /** Whether a rule's effects still happen: its owner is free, and nothing called them off. */
  private lands(r: BehaviorRule): boolean {
    return arrestedAt(this, r.owner) === undefined && !(r.unless && this.holds(r.unless));
  }

  private runRules(): boolean {
    const { world } = this.s;
    let fired = false;
    for (const r of this.a.rules) {
      const st = world.ruleState[r.id] ?? { count: 0, armed: true };
      if ((r.once && st.count > 0) || arrestedAt(this, r.owner) !== undefined) continue;
      const on = this.holds(r.trigger);
      if (on && st.armed) {
        st.count += 1;
        st.armed = false;
        world.ruleState[r.id] = st;
        world.firedRules.push({ id: r.id as RuleId, at: this.now });
        fired = true;
        if (r.delay === 0) {
          if (this.lands(r)) this.applyEffects(r.effects, st.count, !r.once);
        } else world.pendingEffects.push({ rule: r.id as RuleId, firing: st.count, firedAt: this.now, dueAt: this.now + r.delay });
      } else if (!on && !st.armed) {
        st.armed = true;
        world.ruleState[r.id] = st;
      }
    }
    return fired;
  }

  // ---------- Effects ----------

  private applyEffects(effects: readonly Effect[], firing: number, repeatable: boolean): void {
    const { world } = this.s;
    // Moves an arrest kept from happening: the thing stays where it is.
    const stays = new Set<unknown>();
    for (const e of effects) {
      if (e.type !== "appendEvents") continue;
      for (const t of e.events) if (t.type === RELOCATED && prevented(this, t, this.now + t.offset + 1)) stays.add(t.payload["entity"]);
    }
    for (const e of effects) {
      switch (e.type) {
        case "adjustCounter": {
          const def = this.a.counters.get(e.counter);
          let v = (world.counters[e.counter] ?? def?.initial ?? 0) + e.delta;
          if (def?.min !== undefined) v = Math.max(def.min, v);
          if (def?.max !== undefined) v = Math.min(def.max, v);
          world.counters[e.counter] = v;
          break;
        }
        case "appendEvents":
          for (const t of e.events) {
            // Someone already under arrest does nothing new, not even this very minute.
            if (prevented(this, t, this.now + t.offset + 1)) continue;
            const id = repeatable ? repeatInstanceId(t.id, firing) : t.id;
            if (this.eventById(id)) throw new RuntimeError(`Event ${id} was appended twice`);
            const at = this.now + t.offset;
            const ev: WorldEvent = {
              id: id as EvtId,
              t: at,
              ...(t.duration !== undefined ? { tEnd: at + t.duration } : {}),
              type: t.type,
              actors: [...t.actors],
              ...(t.location !== undefined ? { location: t.location } : {}),
              payload: jsonClone(t.payload),
              tags: [...t.tags],
              facts: [...t.facts],
              conveys: [...t.conveys],
              ...(t.unseen !== undefined ? { unseen: [...t.unseen] } : {}),
              ...(t.concealed !== undefined ? { concealed: [...t.concealed] } : {}),
            };
            this.appendEvent(ev);
          }
          break;
        case "relocateEntity":
          if (!stays.has(e.entity)) world.entityLocations[e.entity] = e.to;
          break;
        case "shiftScheduled":
          if (!world.scheduleDone[e.target]) world.scheduleShifts[e.target as SchedId] = (world.scheduleShifts[e.target] ?? 0) + e.by;
          break;
      }
    }
  }

  /** Adds an event to the log. */
  appendEvent(ev: WorldEvent): void {
    this.s.world.appendedEvents.push(ev);
    this.indexAppended(ev);
  }

  /** Takes events that won't happen after all out of the log. */
  dropEvents(ids: ReadonlySet<string>): void {
    if (ids.size === 0) return;
    const { world } = this.s;
    world.appendedEvents = world.appendedEvents.filter((e) => !ids.has(e.id));
    this.appendedById.clear();
    this.instanceTimes.clear();
    for (const e of world.appendedEvents) this.indexAppended(e);
  }

  // ---------- 6. Outcomes ----------

  private checkOutcomes(): void {
    if (this.ended) return;
    const atLimit = this.now >= this.b.manifest.timeLimit;
    const ctx = this.ctx();
    for (const o of this.b.outcomes) {
      if ((o.terminal || atLimit) && evaluate(o.trigger, ctx)) {
        this.end(o.id as OutcomeId);
        return;
      }
    }
    if (atLimit) this.end(undefined);
  }

  /**
   * The player files their report. An open case runs on without them to the time limit, and then
   * the ending is decided. One the clock closed is decided again, now with the report. One an event
   * closed stays as it ended.
   */
  fileReport(): void {
    const p = this.s.player;
    p.filedAt = this.now;
    if (p.ended?.by === "clock") {
      delete p.ended;
      this.checkOutcomes();
    } else if (!p.ended) {
      p.pendingRequests = [];
      this.advance(this.b.manifest.timeLimit);
    }
  }

  private end(outcome: OutcomeId | undefined): void {
    const limit = this.b.manifest.timeLimit;
    const { filedAt } = this.s.player;
    const by = this.now < limit ? "event" : filedAt !== undefined && filedAt < limit ? "filed" : "clock";
    this.s.player.ended = { at: this.now, ...(outcome ? { outcome } : {}), by };
    this.steps = [];
    conversation.cutShort(this);
  }

  // ---------- Player actions ----------

  timeOf(spec: TimeSpec, section: Readonly<Record<string, number>>): number {
    const v = resolveTimeSpec(spec, section);
    if (v === undefined) throw new RuntimeError(`No world-rules time for ${JSON.stringify(spec)}`);
    return v;
  }

  travelFromPlayer(to: LocId): number {
    const from = this.s.player.location;
    return from === undefined ? this.b.worldRules.travel.defaultMinutes : this.travel(from, to);
  }

  /** Where the player would go for an on-site action: a place itself, or where they last saw a thing. */
  siteFor(target: Entity | Character): LocId | undefined {
    if (target.kind === "location") return target.id as LocId;
    return this.s.player.knownLocations[target.id as EntityId];
  }

  targetMatches(action: ActionDef, e: Entity | Character): boolean {
    return this.fits(action.target, e);
  }

  fits(t: ActionTarget | undefined, e: Entity | Character): boolean {
    if (!t) return false;
    if (!t.kinds.includes(e.kind)) return false;
    if (t.held !== undefined && t.held !== this.s.player.held.some((h) => h.what === e.id)) return false;
    if (t.has?.some((k) => e.attrs[k] === undefined)) return false;
    if (t.lacks?.some((k) => e.attrs[k] !== undefined)) return false;
    for (const [k, v] of Object.entries(t.attrs ?? {})) {
      const have = e.attrs[k];
      if (have === undefined || canonicalJson(have) !== canonicalJson(v)) return false;
    }
    return true;
  }

  /** Whether two things make sense together for an action that takes two. */
  pairs(action: ActionDef, target: string, against: string): boolean {
    const [a, b] = [this.b.entities.get(target), this.b.entities.get(against)];
    return a !== undefined && b !== undefined && a !== b && (SUBSYSTEMS[action.subsystem]?.pairs?.[action.resolve]?.(this.b.entities, a, b) ?? true);
  }

  /** Why the command can't be performed now; empty if it can. */
  check(cmd: ActCommand): string[] {
    if (this.ended) return ["The case is over"];
    const action = this.b.actions.get(cmd.action);
    if (!action) return [`"${cmd.action}" is not an action in this case`];
    const errors: string[] = [];
    if (!this.allHold(action.prerequisites) || !this.allHold(action.availability)) errors.push(`"${action.label}" is not available now`);

    if (action.target) {
      if (!cmd.target) errors.push(`"${action.label}" needs a target`);
      else {
        const e = this.b.entities.get(cmd.target);
        if (!e || !this.s.player.knownEntities.includes(cmd.target)) errors.push(`Unknown target "${cmd.target}"`);
        else if (!this.targetMatches(action, e)) errors.push(`"${action.label}" can't be aimed at "${cmd.target}"`);
        else if (action.onSite && !this.siteFor(e)) errors.push(`You don't know where "${cmd.target}" is`);
      }
    } else if (cmd.target) errors.push(`"${action.label}" takes no target`);

    if (action.params.against) {
      const e = cmd.against ? this.b.entities.get(cmd.against) : undefined;
      if (!cmd.against) errors.push(`"${action.label}" needs something to compare it with`);
      else if (!e || !this.s.player.knownEntities.includes(cmd.against)) errors.push(`Unknown "${cmd.against}"`);
      else if (!this.fits(action.params.against, e)) errors.push(`"${action.label}" can't compare with "${cmd.against}"`);
      else if (cmd.target && !this.pairs(action, cmd.target, cmd.against)) errors.push("Those two can't be compared with each other");
    } else if (cmd.against) errors.push(`"${action.label}" takes one target`);

    if (action.params.window) {
      if (!cmd.window) errors.push(`"${action.label}" needs a time window`);
      else if (cmd.window.to > this.now) errors.push("The time window can't reach into the future");
    } else if (cmd.window) errors.push(`"${action.label}" takes no time window`);

    if (action.params.query !== undefined) {
      const spec = querySpec(action.subsystem, action.params.query);
      const r = spec?.schema.safeParse(cmd.query ?? {});
      if (!r || !r.success) errors.push(...(r?.error.issues.map((i) => `${["query", ...i.path].join(".")}: ${i.message}`) ?? [`No query "${action.params.query}"`]));
      else {
        for (const f of spec!.fields(this.queryContext())) {
          const v = (cmd.query ?? {})[f.name];
          if (f.kind === "select" && v !== undefined && !f.options!.includes(String(v))) errors.push(`query.${f.name}: "${String(v)}" is not one of the choices (${f.options!.join(", ")})`);
        }
        const under = this.s.player.pendingRequests.filter((p) => p.actionId === action.id && p.query).map((p) => ({ query: p.query!, readyAt: p.readyAt }));
        if (errors.length === 0) errors.push(...(spec!.problems?.(r.data as Record<string, unknown>, { rules: this.b.worldRules, under }) ?? []));
      }
    } else if (cmd.query) errors.push(`"${action.label}" takes no query`);

    if (action.authorization?.needsCharge && arrestedAt(this, cmd.target) !== undefined) errors.push("They are already under arrest");
    errors.push(...legal.checkBasis(this, action, cmd.target ? this.b.entities.get(cmd.target) : undefined, cmd));
    for (const c of cmd.citations) if (!Object.hasOwn(this.s.player.evidence, c)) errors.push(`You don't hold evidence "${c}"`);
    return errors;
  }

  /** What the fields of a query may depend on: rules, names and what the player knows. */
  queryContext(): QueryFieldContext {
    const known = this.s.player.knownEntities.map((id) => this.b.entities.get(id)).filter((e) => e !== undefined);
    const weather = weatherAt(this.b.manifest.weather, this.now);
    return { rules: this.b.worldRules, vocabulary: this.b.vocabulary, known, ...(weather === undefined ? {} : { weather }) };
  }

  /** Starts and runs an action to completion (or until the case ends). Call `check` first. */
  perform(cmd: ActCommand): void {
    if (conversation.isInterview(this, cmd)) return conversation.begin(this, cmd);
    const action = this.b.actions.get(cmd.action)!;
    const start = this.now;
    const target = cmd.target ? this.b.entities.get(cmd.target) : undefined;
    // Nobody drives out on the strength of a warrant they don't have yet: ask first, then go.
    const filing = action.onSite && legal.awaits(this, action, target, cmd) !== undefined;
    const f: InFlight = { cmd, action, startedAt: start, notThere: false, filing };
    if (filing) return this.runSteps([{ at: start + this.timeOf({ rule: FILING }, this.b.worldRules.actionTimes), run: () => this.complete(f) }]);
    const steps: Step[] = [];
    let arrive = start;
    if (action.onSite && target) {
      const site = this.siteFor(target)!;
      arrive = start + (this.s.player.location === site ? 0 : this.travelFromPlayer(site));
      steps.push({ at: arrive, run: () => this.arrive(f, site) });
    }
    const complete = arrive + this.timeOf(action.timeCost, this.b.worldRules.actionTimes);
    steps.push({ at: complete, run: () => this.complete(f) });
    this.runSteps(steps);
  }

  /** Runs what the player is doing to its end, or until the case ends. Steps come in time order. */
  runSteps(steps: Step[]): void {
    const start = this.now;
    const last = steps.at(-1)!.at;
    this.steps = steps;
    this.lastResult = undefined;
    // Steps due right now (no travel, no cost) run at this instant; the rest as time passes.
    if (steps.some((s) => s.at === start)) this.processInstant();
    this.advance(last);
  }

  private runPlayerSteps(): boolean {
    let any = false;
    while (this.steps.length > 0 && this.steps[0]!.at <= this.now) {
      this.steps.shift()!.run();
      any = true;
    }
    return any;
  }

  private arrive(f: InFlight, location: LocId): void {
    const p = this.s.player;
    p.location = location;
    if (!p.visited.includes(location)) p.visited.push(location);
    const target = f.cmd.target;
    if (target && target !== location && this.s.world.entityLocations[target] !== location) {
      f.notThere = true;
      delete p.knownLocations[target];
    }
  }

  private complete(f: InFlight): void {
    const p = this.s.player;
    const seq = p.log.length;
    const target = f.cmd.target ? this.b.entities.get(f.cmd.target) : undefined;
    const gone = f.action.resolve === SAMPLE_RESOLVER && target?.kind === "character" && conversation.outOfReach(this, target as Character, f.startedAt);
    const code = f.notThere ? "not_there" : gone ? "unreachable" : "ok";
    p.log.push({
      seq,
      actionId: f.action.id as ActId,
      ...(f.cmd.target ? { target: f.cmd.target } : {}),
      ...(f.cmd.against ? { against: f.cmd.against } : {}),
      startedAt: f.startedAt,
      at: this.now,
      ...(f.cmd.window ? { window: f.cmd.window } : {}),
      ...(f.cmd.query ? { query: jsonClone(f.cmd.query) } : {}),
      ...(f.cmd.authorization ? { authorization: f.cmd.authorization } : {}),
      ...(f.cmd.consentFrom ? { consentFrom: f.cmd.consentFrom } : {}),
      citations: [...f.cmd.citations],
      result: code,
      ...(f.filing ? { filed: true as const } : {}),
    });
    const result: ActionResult = { seq, code, evidence: [], notes: [] };
    if (code === "ok") {
      if (!f.filing) this.applyActionEffects(f.action);
      const improper = legal.improperReason(this, f.action, target, f.cmd.authorization, f.cmd.consentFrom) ?? legal.taintOf(this, f.action, f.cmd);
      if (improper) this.s.world.improperRequests[String(seq)] = improper;
      const decision = legal.awaits(this, f.action, target, f.cmd);
      if (decision || f.action.processingTime !== undefined) {
        const readyAt = this.now + (decision?.minutes ?? this.processing(f.action, f.cmd.query));
        p.pendingRequests.push({
          seq,
          stage: decision ? "authorization" : "records",
          actionId: f.action.id as ActId,
          ...(f.cmd.target ? { target: f.cmd.target } : {}),
          ...(f.cmd.against ? { against: f.cmd.against } : {}),
          ...(f.cmd.window ? { window: f.cmd.window } : {}),
          ...(f.cmd.query ? { query: jsonClone(f.cmd.query) } : {}),
          requestedAt: this.now,
          readyAt,
        });
        result.readyAt = readyAt;
        if (decision) result.awaiting = decision.by;
      } else {
        const r =
          f.action.resolve === CANVASS_RESOLVER && target
            ? canvass(this, target, seq, this.now - this.timeOf(f.action.timeCost, this.b.worldRules.actionTimes))
            : this.resolve(f.action, f.cmd.target, f.cmd.window, f.cmd.query, this.now, seq, f.cmd.against);
        result.evidence = r.evidence;
        result.notes = r.notes;
        if (r.notes.some((n) => n.code === "too_many_matches")) p.log[seq]!.tooBroad = true;
      }
    }
    this.lastResult = result;
  }

  /** How long an action's results take, with what the player chose (hours of searching). */
  processing(action: ActionDef, query: Readonly<Record<string, unknown>> | undefined): number {
    const base = this.timeOf(action.processingTime!, this.b.worldRules.requestTimes);
    const spec = action.params.query === undefined ? undefined : querySpec(action.subsystem, action.params.query);
    return base + (spec?.minutes?.(query ?? {}) ?? 0);
  }

  /** The counter changes an action makes when it is done. */
  applyActionEffects(action: ActionDef): void {
    for (const d of action.effects) this.applyEffects([{ type: "adjustCounter", counter: d.counter, delta: d.delta }], 1, false);
  }

  // ---------- 3. Inbox ----------

  private deliverInbox(): boolean {
    const p = this.s.player;
    const ready = p.pendingRequests.filter((r) => r.readyAt <= this.now).sort((x, y) => x.readyAt - y.readyAt || x.seq - y.seq);
    if (ready.length === 0) return false;
    p.pendingRequests = p.pendingRequests.filter((r) => r.readyAt > this.now);
    for (const r of ready) {
      const action = this.b.actions.get(r.actionId)!;
      const item: RequestItem = { kind: "request", seq: r.seq, actionId: r.actionId, ...(r.target ? { target: r.target } : {}), at: this.now, evidence: [], notes: [] };
      p.inbox.push(item);
      if (r.stage === "authorization" && !this.allowed(r, item)) continue;
      const out = this.resolve(action, r.target, r.window, r.query, r.requestedAt, r.seq, r.against);
      item.evidence = out.evidence;
      item.notes.push(...out.notes);
    }
    return true;
  }

  /** Notes the answer to a request. Whether its records are ready now: no if it was refused, or if they take time. */
  private allowed(r: PendingRequest, item: RequestItem): boolean {
    const action = this.b.actions.get(r.actionId)!;
    const entry = this.s.player.log[r.seq]!;
    const denied = legal.decide(this, action, entry);
    if (denied) {
      item.notes.push(denied);
      return false;
    }
    const { by } = legal.decisionFor(this, entry.authorization, entry.consentFrom)!;
    if (entry.filed) {
      this.s.player.authorities.push({ subsystem: action.subsystem, target: r.target!, basis: entry.authorization!, ...(entry.consentFrom ? { from: entry.consentFrom } : {}), at: this.now, seq: r.seq });
      item.notes.push({ code: "granted", by, standing: true });
      return false;
    }
    const wait = action.processingTime === undefined ? 0 : this.processing(action, r.query);
    item.notes.push({ code: "granted", by, ...(wait > 0 ? { readyAt: this.now + wait } : {}) });
    if (wait > 0) this.s.player.pendingRequests.push({ ...r, stage: "records", readyAt: this.now + wait });
    return wait === 0;
  }

  // ---------- Resolution ----------

  /** How long a source keeps records: world rules `retention[attrs.retention ?? attrs.sourceType]`. */
  retentionOf(e: Entity | Character): number | undefined {
    return sourceRetention(this.b.worldRules.retention, e);
  }

  private resolve(
    action: ActionDef,
    targetId: EntityId | undefined,
    window: TimeWindow | undefined,
    query: Readonly<Record<string, unknown>> | undefined,
    requestedAt: GameTime,
    seq: number,
    againstId?: EntityId,
  ): { evidence: EvId[]; notes: ResultNote[] } {
    const resolver = this.resolvers[action.resolve];
    if (!resolver) throw new RuntimeError(`No resolver "${action.resolve}"`);
    const target = targetId ? this.b.entities.get(targetId) : undefined;
    const retention = target ? this.retentionOf(target) : undefined;
    const p = this.s.player;
    const out = resolver(
      {
        action,
        target,
        against: againstId ? this.b.entities.get(againstId) : undefined,
        seq,
        window,
        query,
        requestedAt,
        now: this.now,
        retainedFrom: retention === undefined ? undefined : requestedAt - retention,
        known: new Set(p.knownEntities),
        held: new Set(p.held.map((h) => h.what)),
        already: (subtype, eventId) => this.hasRecordOf(action.subsystem, subtype, eventId, this.grantOf(seq)),
        reachable: (who) => (arrestedAt(this, who) !== undefined ? "custody" : conversation.isAway(this, this.b.entities.get(who) as Character) ? "no" : "yes"),
        cited: () => legal.usableSupport(this, p.log[seq]?.citations ?? []),
      },
      this.resolverWorld(),
    );
    (out.happens ?? []).forEach((e, i) => {
      const id = actionEventId({ baked: this.b }, seq, i + 1);
      this.appendEvent({ id, t: this.now, ...jsonClone(e), tags: ["background"], facts: [], conveys: [] });
    });
    const evidence = this.store(out, `Resolver "${action.resolve}"`, (i) => `r${seq}_${i}`, this.grantOf(seq), seq);
    for (const what of out.takes ?? []) p.held.push({ what, seq });
    for (const who of out.finds ?? []) if (!p.found.some((f) => f.who === who)) this.find(who);
    if (out.arrests) takeIntoCustody(this, out.arrests);
    return { evidence, notes: jsonClone(out.notes ?? []) };
  }

  /** Once someone missing is found, nothing already on its way to them can happen any more. What others do goes on. */
  private find(who: CharId): void {
    this.s.player.found.push({ who, at: this.now });
    this.dropEvents(new Set(this.s.world.appendedEvents.filter((e) => e.t > this.now && e.actors.includes(who)).map((e) => e.id)));
  }

  /** The player can't tell a record got properly from one that wasn't, so only the basis they gave counts. */
  private hasRecordOf(category: string, subtype: string, eventId: string, grant: Grant | undefined): boolean {
    return Object.entries(this.s.player.evidence).some(
      ([id, { item }]) => item.category === category && item.subtype === subtype && item.legalBasis === (grant?.basis ?? "none") && item.consentBy === grant?.consentBy && this.s.world.evidenceProvenance[id as EvId]?.derivedFrom.includes(eventId as EvtId),
    );
  }

  /** On what authority a request got its records. */
  private grantOf(seq: number): Grant | undefined {
    const entry = this.s.player.log[seq];
    const improper = this.s.world.improperRequests[String(seq)];
    if (!entry?.authorization) return improper ? { basis: "none", improper } : undefined;
    return { basis: entry.authorization, consentBy: entry.consentFrom, improper };
  }

  /** Hands the player the records of events that happened before the case opened (manifest `recordsAtStart`). */
  holdRecords(eventIds: readonly EvtId[]): void {
    const world = this.resolverWorld();
    const drafts: EvidenceDraft[] = [];
    const reveals: EntityId[] = [];
    for (const id of eventIds) {
      const e = this.a.bakedEvents.get(id);
      const def = Object.values(SUBSYSTEMS).find((s) => e && s.recordTypes?.includes(e.type));
      const r = e && def?.recordOf?.(e, world);
      if (!r) throw new RuntimeError(`No subsystem makes a record of ${id}`);
      drafts.push(r.draft);
      reveals.push(...r.reveals);
    }
    this.store({ evidence: drafts, reveals }, "recordsAtStart", (i) => `start_${i}`, undefined, undefined);
  }

  /**
   * Puts records in the player's hands: checks each against its spec, gives it an id, files its
   * hidden provenance apart, and adds what it reveals to what the player knows.
   */
  store(
    out: ResolverOutput,
    from: string,
    slug: (i: number) => string,
    grant: Grant | undefined,
    seq: number | undefined,
  ): EvId[] {
    const p = this.s.player;
    const ids: EvId[] = [];
    for (const e of out.background ?? []) {
      if (this.ordinaryById.has(e.id)) continue;
      this.ordinaryById.set(e.id, e);
      this.s.world.ordinaryEvents.push(e);
    }
    // A record's places are what it shows (the street a camera covers): the player learns they exist.
    const placesShown = out.evidence.flatMap((d) => d.view.locations);
    const knownAfter = new Set<string>([...p.knownEntities, ...out.reveals, ...placesShown]);
    out.evidence.forEach((d, i) => {
      const spec = evidenceSpec(this.b.vocabulary, d.view.category, d.view.subtype);
      if (!spec) throw new RuntimeError(`${from} made "${d.view.category}/${d.view.subtype}" evidence, which no subsystem registers`);
      const checked = spec.data.safeParse(d.view.data);
      if (!checked.success) {
        throw new RuntimeError(`${from} made invalid ${d.view.category}/${d.view.subtype} data: ${checked.error.issues.map((x) => `${x.path.join(".")}: ${x.message}`).join("; ")}`);
      }
      // Every entity a record names must be one the player knows once the result lands, so no
      // unknown entity's id reaches the UI.
      const unknown = namedEntities(d.view, spec).filter((x) => !knownAfter.has(x));
      if (unknown.length) {
        throw new RuntimeError(`${from} made ${d.view.category}/${d.view.subtype} evidence naming entities the player doesn't know: ${unknown.join(", ")}`);
      }
      const id = `${this.s.caseId}:ev.${slug(i + 1)}` as EvId;
      p.evidence[id] = {
        item: { ...jsonClone(d.view), id, acquiredAt: this.now, legalBasis: grant?.basis ?? "none", ...(grant?.consentBy ? { consentBy: grant.consentBy } : {}) },
        flagged: false,
        notes: "",
        tags: [],
      };
      this.s.world.evidenceProvenance[id] = {
        evidenceId: id,
        derivedFrom: [...d.derivedFrom],
        relevance: d.relevance,
        identifies: [...(d.identifies ?? [])],
        ...(d.supports === undefined ? {} : { supports: [...d.supports] }),
        ...(seq === undefined ? {} : { requestSeq: seq }),
        ...(grant?.improper ? { improper: grant.improper } : {}),
      };
      ids.push(id);
    });
    this.learnOf([...out.reveals, ...placesShown]);
    if (out.lookedRound !== undefined) {
      const seen = new Set<string>((out.locates ?? []).map((l) => l.entity));
      for (const [e, at] of Object.entries(p.knownLocations)) if (at === out.lookedRound && !seen.has(e)) delete p.knownLocations[e as EntityId];
    }
    for (const { entity, location, asOf } of out.locates ?? []) {
      const places = [location, p.knownLocations[entity]];
      if (asOf === undefined || !p.log.some((x) => x.at >= asOf && x.target !== undefined && places.includes(x.target as never) && this.b.actions.get(x.actionId)?.onSite)) p.knownLocations[entity] = location;
    }
    return ids;
  }

  /** The player learns that these exist. */
  learnOf(ids: readonly EntityId[]): void {
    const p = this.s.player;
    for (const id of ids) if (!p.knownEntities.includes(id)) p.knownEntities.push(id);
    p.knownEntities.sort(cmpStr);
  }

  /** The world as resolvers see it, at this moment: nothing happens while one works. */
  resolverWorld(): ResolverWorld {
    let log: readonly WorldEvent[] | undefined;
    return {
      baked: this.b,
      events: () => (log ??= [...this.b.events, ...this.s.world.appendedEvents].filter((e) => e.t <= this.now && !prevented(this, e, e.t)).sort(byTimeThenId)),
      entity: (id) => this.b.entities.get(id),
      entityLocation: (id) => this.s.world.entityLocations[id as EntityId],
      retentionOf: (e) => this.retentionOf(e),
    };
  }
}

/**
 * Entity ids a record shows: its source, people, places and `entity` columns. Such a column may hold a
 * plain name instead (a payee who isn't in the case), which names nothing the player could look up.
 */
export function namedEntities(view: EvidenceDraft["view"], spec: EvidenceSpec): string[] {
  const out = [view.source, ...view.characters, ...view.locations];
  for (const c of spec.columns) {
    if (c.format !== "entity") continue;
    const v = view.data[c.key];
    for (const x of Array.isArray(v) ? v : [v]) if (typeof x === "string" && parseId(x)) out.push(x);
  }
  return out;
}
