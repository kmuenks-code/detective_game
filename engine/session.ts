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
import type { EvidenceView } from "./model/evidence";
import { EvidenceQuery, type EvidenceQueryInput, type KindRef } from "./model/query";
import { cellText as renderCell, columnsOf, groupBy as group, nearby as near, runQuery, summary as renderSummary, type Group, type NearbyRow, type NearbyScope, type QueryContext, type QueryResult } from "./query";
import type { KnownEntity } from "./query/context";
import { PART_OF } from "./subsystems/core.vocab";
import { attrsFor } from "./subsystems/vocabulary";
import { DESKS } from "./subsystems/desks";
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
  /** The desks the case's actions sit on, in display order. */
  desks: { id: string; label: string }[];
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

/** One kind of record the case's subsystems can produce. */
export interface EvidenceKind extends KindRef, EvidenceColumns {}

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
  #ctx: QueryContext | undefined;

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
      desks: deskList(new Set([...this.#rt.baked.actions.values()].map((a) => subsystemDef(a.subsystem)?.desk).filter((d) => d !== undefined))),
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

  /** Every kind of record the case's subsystems produce, in subsystem order. */
  evidenceKinds(): EvidenceKind[] {
    return this.#rt.baked.manifest.subsystems.flatMap((id) =>
      Object.entries(subsystemDef(id)?.evidence ?? {}).map(([subtype, spec]) => ({ category: id, subtype, label: spec.label, columns: spec.columns }) as EvidenceKind),
    );
  }

  /**
   * Runs an evidence query over the records the player holds (DESIGN §6.5). Reads only what the
   * player can see. Ids the player doesn't know match nothing and are listed in `unknown`.
   */
  query(q: EvidenceQueryInput = {}): QueryResult {
    return runQuery(this.#records(), EvidenceQuery.parse(q), this.#context());
  }

  /** Everything involving one known entity: the pivot. */
  involving(id: string, q: EvidenceQueryInput = {}): QueryResult {
    return this.query({ ...q, involving: [id] });
  }

  /** The records a query finds, grouped by one column (`@source`, `@place`, `@person`, `@day`, `@kind` or a column key). */
  groupBy(q: EvidenceQueryInput, key: string): Group[] {
    const held = this.#state.player.evidence;
    const items = this.query(q).rows.map((r) => held[r.id as keyof typeof held]!.item);
    return group(items, key, this.#context());
  }

  /** The player's other records within `minutes` of one record, at the same place or from the same source. */
  nearby(evidenceId: string, minutes: number, scope: NearbyScope): NearbyRow[] {
    const item = this.#state.player.evidence[evidenceId as keyof PlayerState["evidence"]]?.item;
    return item ? near(item, this.#records(), minutes, scope, this.#context()) : [];
  }

  /** The record's columns: the fixed ones (`@time`, `@kind`, `@source`, …) then its kind's own. */
  columnsOf(v: EvidenceView): readonly ColumnSpec[] {
    return columnsOf(v, this.#context());
  }

  /** One value of a record as the player sees it (the same text search and grouping use). */
  cellText(v: EvidenceView, c: ColumnSpec): string {
    return renderCell(v, c, this.#context());
  }

  /** The record's own columns as `Label: value` pairs. */
  summary(v: EvidenceView): string {
    return renderSummary(v, this.#context());
  }

  /** A record's reliability in words (world rules `reliabilityBands`), or undefined if the rules give none. */
  reliabilityLabel(r: number): string | undefined {
    const bands = [...this.#rt.baked.worldRules.reliabilityBands].sort((a, b) => b.min - a.min);
    return bands.find((b) => r >= b.min)?.label;
  }

  /** Saves an evidence filter. No game time passes. */
  saveQuery(name: string, query: EvidenceQueryInput): SessionStep {
    return this.#workspace({ type: "save_query", name, query: query as EvidenceQuery });
  }

  deleteQuery(id: string): SessionStep {
    return this.#workspace({ type: "delete_query", id });
  }

  /** `D-1 23:30` when the case has a calendar anchor, else `T-0d 23:30`. */
  formatTime(t: GameTime): string {
    return this.#anchor ? formatDayTime(t, this.#anchor) : formatGameTime(t);
  }

  /** Parses the forms `formatTime` writes. */
  parseTime(s: string): number | { error: string } {
    return parseGameTime(s.trim(), this.#anchor);
  }

  #workspace(cmd: Parameters<typeof step>[2]): SessionStep {
    const r = step(this.#rt, this.#state, cmd);
    if (!r.ok) return { ok: false, errors: r.errors };
    this.#commit(r.state);
    return { ok: true };
  }

  #records(): EvidenceView[] {
    return Object.values(this.#state.player.evidence).map((e) => e.item);
  }

  /** What queries may know: built from the entities the player knows, and nothing else. */
  #context(): QueryContext {
    if (this.#ctx) return this.#ctx;
    const known = new Set<string>(this.#state.player.knownEntities);
    const entities = new Map<string, KnownEntity>();
    const children = new Map<string, string[]>();
    for (const id of known) {
      const e = this.#rt.baked.entities.get(id);
      if (!e) continue;
      entities.set(id, { id, kind: e.kind, label: entityLabel(e), identifiers: identifiersOf(e) });
      if (e.kind !== "location") continue;
      for (const l of e.links) {
        if (l.rel === PART_OF && known.has(l.to)) children.set(l.to, [...(children.get(l.to) ?? []), id]);
      }
    }
    const parts = (id: string): Set<string> => {
      const out = new Set<string>([id]);
      const walk = (p: string) => {
        for (const c of children.get(p) ?? []) {
          if (out.has(c)) continue;
          out.add(c);
          walk(c);
        }
      };
      walk(id);
      return out;
    };
    this.#ctx = {
      spec: (category, subtype) => this.evidenceColumns(category, subtype),
      entity: (id) => entities.get(id),
      placeWithParts: parts,
      formatTime: (t) => this.formatTime(t),
      dayOf: (t) => this.formatTime(t).split(" ")[0]!,
    };
    return this.#ctx;
  }

  #commit(state: GameState): void {
    this.#state = state;
    this.#ctx = undefined;
    this.#snapshot = Object.freeze(jsonClone(state.player));
    for (const l of this.#listeners) l();
  }
}

/** The desks in `used`, in display order. */
function deskList(used: ReadonlySet<string>): { id: string; label: string }[] {
  return DESKS.filter((d) => used.has(d.id)).map((d) => ({ id: d.id, label: d.label }));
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

/** An entity's public identifier attributes (a vehicle's plate), for cross-referencing records. */
function identifiersOf(e: Entity | Character): KnownEntity["identifiers"] {
  const st = e.attrs["sourceType"];
  const out: KnownEntity["identifiers"][number][] = [];
  for (const a of attrsFor(e.kind, typeof st === "string" ? st : undefined)) {
    const v = e.attrs[a.def.name];
    if (!a.def.identifier || !a.def.public || typeof v !== "string") continue;
    const q = a.def.qualifiedBy === undefined ? undefined : e.attrs[a.def.qualifiedBy];
    out.push({ format: a.def.identifier, value: v, ...(typeof q === "string" ? { qualifier: q } : {}) });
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
    const state = e.attrs["plateState"];
    if (parts.length) return parts.join(" ").replace(/_/g, " ") + (typeof state === "string" && typeof e.attrs["plate"] === "string" ? ` (${state})` : "");
  }
  const slug = e.id.slice(e.id.indexOf(".") + 1);
  return slug.replace(/[._]/g, " ");
}
