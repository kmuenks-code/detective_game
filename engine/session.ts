import { bakeCase } from "./bake/bake";
import { buildCase, parseStandardActions, parseWorldRules, type RawCaseFiles, type RawFile } from "./load/case-package";
import type { LoadError } from "./load/errors";
import { anchorFrom, formatDayTime, parseGameTime, type TimeAnchor } from "./load/time-notation";
import type { Character } from "./model/character";
import type { Entity } from "./model/entity";
import type { EntityKind } from "./model/ids";
import type { PlayerState, QueryValues, TimeWindow } from "./model/state";
import { formatGameTime, type GameTime } from "./model/time";
import type { AuthorizationKind } from "./model/legal";
import { act, availableActions, makeRuntime, startGame, step, type ActionOffer, type ActionResult, type GameState, type Runtime } from "./runtime/game";
import { attrsFor } from "./subsystems/vocabulary";
import { evidenceSpec, subsystemDef } from "./subsystems/registry";
import type { ColumnSpec } from "./subsystems/types";
import { jsonClone } from "./util/clone";

/**
 * The UI-safe game facade (DESIGN §9 milestone 4). A Session holds the runtime and the full game
 * state in ES private fields and hands out only player-facing data: the briefing, PlayerState,
 * offers, entity cards built from public attributes, and evidence column specs. Nothing it returns
 * carries derivedFrom, relevance, identifies, counters, facts, rules or character knowledge.
 *
 * Saving is not offered yet: a save holds the world runtime, which is hidden; it comes back with
 * the save format work (milestone 6), as an opaque blob.
 */

export interface CaseFiles {
  case: RawCaseFiles;
  worldRules: RawFile;
  actions: RawFile;
  campaign?: unknown;
}

export interface CaseInfo {
  id: string;
  title: string;
  briefing: string;
  timeLimit: number;
  /** The subsystems the case uses, for grouping evidence. */
  subsystems: { id: string; label: string }[];
}

export interface EntityCard {
  id: string;
  kind: EntityKind;
  label: string;
  /** Attributes the vocabulary marks public, by name. */
  attrs: Record<string, string | number | boolean>;
}

export interface EvidenceColumns {
  label: string;
  columns: readonly ColumnSpec[];
}

export interface ActInput {
  action: string;
  target?: string;
  window?: TimeWindow;
  query?: QueryValues;
  authorization?: AuthorizationKind;
}

export type SessionStep = { ok: true; result?: ActionResult } | { ok: false; errors: string[] };

export type OpenResult = { ok: true; session: Session } | { ok: false; errors: LoadError[] };

/** Loads, checks and bakes a case, and starts a game at T0. */
export function openCase(files: CaseFiles, opts: { seed?: string } = {}): OpenResult {
  const rules = parseWorldRules(files.worldRules);
  if (!rules.rules) return { ok: false, errors: rules.errors };
  const actions = parseStandardActions(files.actions);
  if (!actions.actions) return { ok: false, errors: actions.errors };
  const loaded = buildCase(files.case, rules.rules, files.campaign, actions.actions);
  if (!loaded.ok) return { ok: false, errors: loaded.errors };
  const baked = bakeCase(loaded.case, opts.seed === undefined ? {} : { seed: opts.seed });
  if (!baked.ok) return { ok: false, errors: baked.errors };
  const rt = makeRuntime(baked.baked);
  return { ok: true, session: new Session(rt, startGame(rt, files.campaign === undefined ? {} : { campaign: files.campaign })) };
}

export class Session {
  readonly #rt: Runtime;
  #state: GameState;
  #snapshot: PlayerState;
  readonly #anchor: TimeAnchor | undefined;
  readonly #listeners = new Set<() => void>();

  /** Use `openCase`. */
  constructor(rt: Runtime, state: GameState) {
    this.#rt = rt;
    this.#state = state;
    this.#snapshot = Object.freeze(jsonClone(state.player));
    const m = rt.baked.manifest;
    this.#anchor = anchorFrom(m.t0Calendar, m.t0DayNumber);
  }

  caseInfo(): CaseInfo {
    const m = this.#rt.baked.manifest;
    return {
      id: m.id,
      title: m.title,
      briefing: m.briefing,
      timeLimit: m.timeLimit,
      subsystems: m.subsystems.map((id) => ({ id, label: subsystemDef(id)?.label ?? id })),
    };
  }

  /** The player's state: the same object until something changes (for `useSyncExternalStore`). */
  player(): PlayerState {
    return this.#snapshot;
  }

  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  offers(): ActionOffer[] {
    return availableActions(this.#rt, this.#state);
  }

  act(input: ActInput): SessionStep {
    const r = act(this.#rt, this.#state, input as Parameters<typeof act>[2]);
    if (!r.ok) return { ok: false, errors: r.errors };
    this.#commit(r.state);
    return { ok: true, ...(r.result ? { result: jsonClone(r.result) } : {}) };
  }

  /** Waits some minutes, or until the next records request arrives. */
  wait(how: number | "inbox"): SessionStep {
    const r = step(this.#rt, this.#state, how === "inbox" ? { type: "wait", until: "inbox" } : { type: "wait", minutes: how });
    if (!r.ok) return { ok: false, errors: r.errors };
    this.#commit(r.state);
    return { ok: true };
  }

  /** A known entity's card, or undefined for one the player doesn't know. */
  entityCard(id: string): EntityCard | undefined {
    if (!(this.#state.player.knownEntities as readonly string[]).includes(id)) return undefined;
    const e = this.#rt.baked.entities.get(id);
    if (!e) return undefined;
    return { id: e.id, kind: e.kind, label: entityLabel(e), attrs: publicAttrs(e) };
  }

  /** An action's label (for log and inbox entries). */
  actionLabel(id: string): string {
    return this.#rt.baked.actions.get(id)?.label ?? id;
  }

  /** How the evidence browser shows one kind of item. */
  evidenceColumns(category: string, subtype: string): EvidenceColumns | undefined {
    const spec = evidenceSpec(category, subtype);
    return spec ? { label: spec.label, columns: spec.columns } : undefined;
  }

  /** `D-1 23:30` when the case has a calendar anchor, else `T-0d 23:30`. */
  formatTime(t: GameTime): string {
    return this.#anchor ? formatDayTime(t, this.#anchor) : formatGameTime(t);
  }

  /** Parses the forms `formatTime` writes. */
  parseTime(s: string): number | { error: string } {
    return parseGameTime(s.trim(), this.#anchor);
  }

  #commit(state: GameState): void {
    this.#state = state;
    this.#snapshot = Object.freeze(jsonClone(state.player));
    for (const l of this.#listeners) l();
  }
}

function publicAttrs(e: Entity | Character): Record<string, string | number | boolean> {
  const st = e.attrs["sourceType"];
  const allowed = new Set(attrsFor(e.kind, typeof st === "string" ? st : undefined).filter((a) => a.def.public).map((a) => a.def.name));
  const out: Record<string, string | number | boolean> = {};
  for (const [k, v] of Object.entries(e.attrs)) {
    if (allowed.has(k) && (typeof v === "string" || typeof v === "number" || typeof v === "boolean")) out[k] = v;
  }
  return out;
}

/** What the UI calls an entity: a character's name, a `name` attribute, a vehicle's look and plate, else its id's slug. */
export function entityLabel(e: Entity | Character): string {
  if (e.kind === "character") return (e as Character).name;
  const name = e.attrs["name"];
  if (typeof name === "string") return name;
  if (e.kind === "vehicle") {
    const parts = [e.attrs["color"], e.attrs["make"] ?? e.attrs["bodyType"], e.attrs["plate"]].filter((x): x is string => typeof x === "string");
    if (parts.length) return parts.join(" ").replace(/_/g, " ");
  }
  const slug = e.id.slice(e.id.indexOf(".") + 1);
  return slug.replace(/[._]/g, " ");
}
