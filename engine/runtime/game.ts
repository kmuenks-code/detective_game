import type { BakedCase } from "../bake/bake";
import type { AuthorizationKind } from "../model/legal";
import type { EntityId, LocId } from "../model/ids";
import { CampaignContext, CaseSave, emptyCampaignContext, migrateSave, SAVE_VERSION, type PlayerState } from "../model/state";
import type { GameTime } from "../model/time";
import { Rng } from "../rng/rng";
import { stateHash } from "../util/hash";
import { jsonClone } from "../util/clone";
import { checkEntry, nextEntryId, normalizeEntry, withoutEntry } from "../player/timeline";
import { Command, INTERVIEW_COMMANDS, WORKSPACE_COMMANDS, type ActCommand, type InterviewCommand, type WorkspaceCommand } from "./commands";
import { checkInterview, converse, endByPlayer, offeredTopics, openInterview, subjectsFor } from "./conversation";
import { knownContext } from "./known";
import { basesFor, type BasisOffer } from "./legal";
import { INTERVIEW_TIMES } from "../subsystems/interviews";
import { querySpec, subsystemDef } from "../subsystems/registry";
import type { QueryField } from "../subsystems/types";
import { resolverTable, type Resolver } from "./resolvers";
import { Sim, type ActionResult, type GameState } from "./sim";

/**
 * The game API: pure functions from (runtime, state, command) to a new state. The state passed in
 * is never mutated. Everything a run needs to continue is in GameState (see `toSave`); the
 * Runtime is the fixed part: the baked case and the resolvers.
 */

export type { ActionResult, GameState } from "./sim";
export { RuntimeError } from "./sim";

/** The fixed part of a game: the baked case and the resolvers its actions use. */
export interface Runtime {
  readonly baked: BakedCase;
  readonly resolvers: Readonly<Record<string, Resolver>>;
}

/** `extraResolvers` add to or replace built-ins by key (tests use this to stand in for later subsystems). */
export function makeRuntime(baked: BakedCase, extraResolvers: Readonly<Record<string, Resolver>> = {}): Runtime {
  return { baked, resolvers: resolverTable(extraResolvers) };
}

export interface GameOptions {
  /** Seed for in-game randomness. Defaults to the case's bake seed. */
  seed?: string;
  campaign?: unknown;
}

/** Something the player can aim an action at. */
export interface ActionTargetOffer {
  id: EntityId;
  /** Shown only for places. */
  travelMinutes?: number;
  /** For actions with `authorization`: every basis open to the player for this target. `none` alone: it needs none. */
  bases?: BasisOffer[];
  /** For actions that compare two things: what this one can be compared with. */
  against?: EntityId[];
}

/** An action the player can take now, as the UI shows it. Contains no hidden data. */
export interface ActionOffer {
  id: string;
  label: string;
  subsystem: string;
  /** The desk the UI groups it under (its subsystem's desk). */
  desk: string;
  /** Player time, not counting travel. */
  timeCost: number;
  /** For records requests: how long results take to arrive. */
  processingTime?: number;
  onSite: boolean;
  needsWindow: boolean;
  authorization?: AuthorizationKind[];
  /** Known entities it can be aimed at (absent for untargeted actions). Travel is shown only for places. */
  targets?: ActionTargetOffer[];
  /** For actions that take a query (a plate search): its inputs, for the UI. */
  queryFields?: QueryField[];
}

export type StepResult =
  | { ok: true; state: GameState; result?: ActionResult }
  | { ok: false; state: GameState; errors: string[] };

function sim(rt: Runtime, state: GameState): Sim {
  return new Sim(rt.baked, jsonClone(state), rt.resolvers);
}

/** Opens the case at T0: initial counters and locations, the briefing's entities, then the T0 instant. */
export function startGame(rt: Runtime, opts: GameOptions = {}): GameState {
  const b = rt.baked;
  const campaign = CampaignContext.parse(opts.campaign ?? emptyCampaignContext());
  const seed = opts.seed ?? b.bake.seed;
  const entityLocations: Record<string, LocId> = {};
  for (const e of b.entities.values()) if (e.initialLocation) entityLocations[e.id] = e.initialLocation;

  const start = b.manifest.startLocation;
  const known = new Set<string>(b.manifest.knownAtStart);
  if (start) known.add(start);

  const player: PlayerState = {
    clock: 0,
    evidence: {},
    knownEntities: [...known].sort() as EntityId[],
    knownLocations: {},
    ...(start ? { location: start } : {}),
    visited: start ? [start] : [],
    pendingRequests: [],
    inbox: [],
    log: [],
    savedQueries: [],
    timeline: [],
    entityNotes: {},
    interviews: [],
    consents: [],
    authorities: [],
    found: [],
    held: [],
    custody: [],
  };
  const state: GameState = {
    caseId: b.manifest.id,
    seed,
    rng: new Rng(seed).getState(),
    campaign,
    world: {
      counters: Object.fromEntries(b.manifest.counters.map((c) => [c.id, c.initial])),
      firedRules: [],
      ruleState: {},
      pendingEffects: [],
      scheduleDone: {},
      appendedEvents: [],
      ordinaryEvents: [],
      entityLocations,
      scheduleShifts: {},
      evidenceProvenance: {},
      interviews: {},
      improperRequests: {},
    },
    player,
  };
  const s = new Sim(b, state, rt.resolvers);
  s.holdRecords(b.manifest.recordsAtStart);
  s.processInstant();
  return s.s;
}

/** Performs one player command. On a player error the state comes back unchanged with the reasons. */
export function step(rt: Runtime, state: GameState, command: Command): StepResult {
  const parsed = Command.safeParse(command);
  if (!parsed.success) return { ok: false, state, errors: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) };
  const cmd = parsed.data;
  // Workspace commands: they change only the player's own notes on the case, take no time and
  // work even once the case is over.
  if (isWorkspace(cmd)) return workspace(rt, state, cmd);
  if (state.player.ended) return { ok: false, state, errors: ["The case is over"] };

  const s = sim(rt, state);
  if (isInterviewCommand(cmd)) {
    const errors = checkInterview(s, cmd);
    if (errors.length) return { ok: false, state, errors };
    converse(s, cmd);
    return { ok: true, state: s.s, ...(s.lastResult ? { result: s.lastResult } : {}) };
  }
  // Doing anything else ends an interview first, with whatever people do about it.
  if (openInterview(s)) {
    endByPlayer(s);
    if (s.ended) return { ok: true, state: s.s };
  }
  if (cmd.type === "act") {
    const errors = s.check(cmd);
    if (errors.length) return { ok: false, state, errors };
    s.perform(cmd);
    return { ok: true, state: s.s, ...(s.lastResult ? { result: s.lastResult } : {}) };
  }
  if ("minutes" in cmd) {
    s.advance(s.now + cmd.minutes);
    return { ok: true, state: s.s };
  }
  const next = Math.min(...s.s.player.pendingRequests.map((r) => r.readyAt));
  if (!Number.isFinite(next)) return { ok: false, state, errors: ["Nothing is on its way to the inbox"] };
  s.advance(next);
  return { ok: true, state: s.s };
}

function isInterviewCommand(cmd: Command): cmd is InterviewCommand {
  return INTERVIEW_COMMANDS.includes(cmd.type);
}

function isWorkspace(cmd: Command): cmd is WorkspaceCommand {
  return WORKSPACE_COMMANDS.includes(cmd.type);
}

function workspace(rt: Runtime, state: GameState, cmd: WorkspaceCommand): StepResult {
  const next = jsonClone(state);
  const player = next.player;
  switch (cmd.type) {
    case "set_note": {
      if (!player.knownEntities.includes(cmd.entity)) return { ok: false, state, errors: [`You don't know of "${cmd.entity}"`] };
      if (cmd.text.trim()) player.entityNotes[cmd.entity] = cmd.text;
      else delete player.entityNotes[cmd.entity];
      return { ok: true, state: next };
    }
    case "save_query": {
      const saved = player.savedQueries;
      const n = Math.max(0, ...saved.map((q) => Number(q.id.slice(1)))) + 1;
      saved.push({ id: `q${n}`, name: cmd.name, query: cmd.query });
      return { ok: true, state: next };
    }
    case "delete_query": {
      const i = player.savedQueries.findIndex((q) => q.id === cmd.id);
      if (i < 0) return { ok: false, state, errors: [`No saved filter "${cmd.id}"`] };
      player.savedQueries.splice(i, 1);
      return { ok: true, state: next };
    }
    case "timeline_add":
    case "timeline_edit": {
      const self = cmd.type === "timeline_edit" ? cmd.id : undefined;
      const i = self === undefined ? -1 : player.timeline.findIndex((e) => e.id === self);
      if (self !== undefined && i < 0) return { ok: false, state, errors: [`No timeline entry "${self}"`] };
      const errors = checkEntry(cmd.entry, { ctx: knownContext(rt.baked, player), holds: (id) => id in player.evidence, entries: player.timeline }, self);
      if (errors.length) return { ok: false, state, errors };
      if (self === undefined) player.timeline.push(normalizeEntry(nextEntryId(player.timeline), cmd.entry));
      else player.timeline[i] = normalizeEntry(self, cmd.entry);
      return { ok: true, state: next };
    }
    case "timeline_delete": {
      if (!player.timeline.some((e) => e.id === cmd.id)) return { ok: false, state, errors: [`No timeline entry "${cmd.id}"`] };
      player.timeline = withoutEntry(player.timeline, cmd.id);
      return { ok: true, state: next };
    }
  }
}

/** Shorthand for an act command. */
export function act(rt: Runtime, state: GameState, cmd: Omit<ActCommand, "type" | "citations"> & { citations?: ActCommand["citations"] }): StepResult {
  return step(rt, state, { type: "act", citations: [], ...cmd });
}

/** Actions the player can take now, with their targets and costs. */
export function availableActions(rt: Runtime, state: GameState): ActionOffer[] {
  if (state.player.ended) return [];
  const b = rt.baked;
  const s = sim(rt, state);
  const offers: ActionOffer[] = [];
  const actions = [...b.actions.values()].sort((x, y) => (x.id < y.id ? -1 : 1));
  for (const a of actions) {
    if (!s.allHold(a.prerequisites) || !s.allHold(a.availability)) continue;
    const offer: ActionOffer = {
      id: a.id,
      label: a.label,
      subsystem: a.subsystem,
      desk: subsystemDef(a.subsystem)?.desk ?? a.subsystem,
      timeCost: s.timeOf(a.timeCost, b.worldRules.actionTimes),
      onSite: a.onSite,
      needsWindow: a.params.window,
      ...(a.processingTime !== undefined ? { processingTime: s.timeOf(a.processingTime, b.worldRules.requestTimes) } : {}),
      ...(a.authorization ? { authorization: [...a.authorization.kinds] } : {}),
    };
    const q = a.params.query === undefined ? undefined : querySpec(a.subsystem, a.params.query);
    if (q) offer.queryFields = q.fields(s.queryContext());
    if (a.target) {
      const targets: ActionTargetOffer[] = [];
      for (const id of state.player.knownEntities) {
        const e = b.entities.get(id);
        if (!e || !s.targetMatches(a, e)) continue;
        const target: ActionTargetOffer = { id, ...(a.authorization ? { bases: basesFor(s, a, e) } : {}) };
        if (a.params.against) {
          target.against = state.player.knownEntities.filter((x) => s.fits(a.params.against, b.entities.get(x)!) && s.pairs(a, id, x));
          if (target.against.length === 0) continue;
        }
        if (a.onSite) {
          const site = s.siteFor(e);
          if (!site) continue;
          if (e.kind === "location") target.travelMinutes = state.player.location === site ? 0 : s.travelFromPlayer(site);
        }
        targets.push(target);
      }
      if (targets.length === 0) continue;
      offer.targets = targets;
    }
    offers.push(offer);
  }
  return offers;
}

/** A question the player can ask, as the UI shows it. */
export interface QuestionOffer {
  topic: string;
  label: string;
  /** Known people and things it can be about (absent if it takes no subject). */
  subjects?: EntityId[];
  needsWindow: boolean;
  /** Player time. */
  minutes: number;
}

/**
 * The questions the player can ask in an interview now. They depend on what the player knows and
 * has done, never on who is asked, so the list says nothing about who knows what.
 */
export function interviewQuestions(rt: Runtime, state: GameState): QuestionOffer[] {
  if (state.player.ended || !rt.baked.worldRules.interviews) return [];
  const s = sim(rt, state);
  const minutes = s.timeOf({ rule: INTERVIEW_TIMES.question }, rt.baked.worldRules.actionTimes);
  return offeredTopics(s).map((t) => ({
    topic: t.id,
    label: t.label,
    ...(t.subject ? { subjects: subjectsFor(s, t) } : {}),
    needsWindow: t.window,
    minutes,
  }));
}

/** Same seed + same commands = same hash (DESIGN §10, determinism). Covers world and player state. */
export function gameHash(state: GameState): string {
  return stateHash(state);
}

const fingerprints = new WeakMap<BakedCase, string>();

/**
 * A hash of everything about the baked case a game depends on: manifest, world rules, entities,
 * facts, the event log, behavior rules, schedule, actions, outcomes, travel, questions, interview
 * text, declared vocabulary and generators (phone calls are worked out as the game goes, from their
 * config). A save records it, so a save made before the case data changed is refused rather than continued in another world.
 * (The bake hash covers only the log and generated entities.)
 */
export function caseFingerprint(baked: BakedCase): string {
  let f = fingerprints.get(baked);
  if (f === undefined) {
    const values = <T>(m: ReadonlyMap<string, T>) => [...m.keys()].sort().map((k) => m.get(k)!);
    f = stateHash({
      manifest: baked.manifest,
      worldRules: baked.worldRules,
      entities: values(baked.entities),
      facts: values(baked.facts),
      events: baked.events,
      behaviorRules: baked.behaviorRules,
      schedule: baked.schedule,
      actions: values(baked.actions),
      outcomes: baked.outcomes,
      travel: baked.travel,
      topics: baked.topics,
      interviewText: values(baked.interviewText),
      vocabulary: baked.vocabulary.declared,
      generators: baked.generators,
    });
    fingerprints.set(baked, f);
  }
  return f;
}

export function toSave(rt: Runtime, state: GameState): CaseSave {
  return CaseSave.parse({ schemaVersion: SAVE_VERSION, caseHash: caseFingerprint(rt.baked), ...jsonClone(state) });
}

/** Thrown when a save can't be restored on this runtime. */
export class SaveError extends Error {}

/**
 * Restores a saved game, upgrading older save versions first. The baked case must be the one the
 * save was made with: same case, and (when the save records it) the same baked world.
 */
export function fromSave(rt: Runtime, save: unknown): GameState {
  const parsed = CaseSave.safeParse(migrateSave(save));
  if (!parsed.success) throw new SaveError(`Not a save this version can read: ${parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
  const s = parsed.data;
  if (s.caseId !== rt.baked.manifest.id) throw new SaveError(`This save is for ${s.caseId}, not ${rt.baked.manifest.id}`);
  if (s.caseHash !== null && s.caseHash !== caseFingerprint(rt.baked)) throw new SaveError("This case's data has changed since the save was made");
  return { caseId: s.caseId, seed: s.seed, rng: s.rng, campaign: s.campaign, world: s.world, player: s.player };
}

/** Current game time. */
export function clockOf(state: GameState): GameTime {
  return state.player.clock;
}
