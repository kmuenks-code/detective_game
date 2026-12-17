import { bakeCase } from "./bake/bake";
import { buildCase, parseSharedVocabulary, parseStandardActions, parseWorldRules, type RawCaseFiles, type RawFile } from "./load/case-package";
import type { LoadError } from "./load/errors";
import { anchorFrom, parseGameTime, type TimeAnchor } from "./load/time-notation";
import type { Character } from "./model/character";
import type { Entity } from "./model/entity";
import type { EntityKind } from "./model/ids";
import { CaseSave, migrateSave, type PlayerState, type QueryValues, type TimeWindow } from "./model/state";
import type { GameTime } from "./model/time";
import type { Debrief } from "./assessment/debrief";
import type { AssessmentRules, Finding, FindingInput, Sentence } from "./model/finding";
import type { AuthorizationKind } from "./model/legal";
import { act, availableActions, debriefOf, fromSave, interviewQuestions, makeRuntime, SaveError, startGame, step, toSave, type ActionOffer, type ActionResult, type GameState, type QuestionOffer, type Runtime } from "./runtime/game";
import type { Command, WorkspaceCommand } from "./runtime/commands";
import type { EvidenceView } from "./model/evidence";
import { EvidenceQuery, type EvidenceQueryInput, type KindRef } from "./model/query";
import type { BoardEdgeInput, BoardNode, BoardPosition, BoardRefInput } from "./model/board";
import type { NotebookEntry, NotebookEntryInput, RecordMarksInput } from "./model/notebook";
import type { TimelineEntry, TimelineEntryInput } from "./model/timeline";
import { boardCards, nodeFor, type BoardCard } from "./player/board";
import { found, tagCounts, type TagCount } from "./player/notebook";
import { analyzeTimeline, type TimelineOptions, type TimelineView } from "./player/timeline";
import { writeOut } from "./player/report";
import { personPage, type PersonCheck, type PersonPage } from "./player/person";
import type { PersonFieldId } from "./model/person";
import { cellText as renderCell, columnsOf, groupBy as group, nearby as near, runQuery, summary as renderSummary, type Group, type Match, type NearbyRow, type NearbyScope, type QueryContext, type QueryResult } from "./query";
import { identifierMatch } from "./query/identifiers";
import { canCite, recordsOf } from "./runtime/checks";
import { boardCheck } from "./runtime/workspace";
import { playerTimeFormatter, entityLabel, knownContext, playerLabel } from "./runtime/known";
import type { CaseVocabulary } from "./subsystems/case-vocabulary";
import { DESKS } from "./subsystems/desks";
import { evidenceOf, evidenceSpec, subsystemDef } from "./subsystems/registry";
import type { ColumnSpec } from "./subsystems/types";
import { jsonClone } from "./util/clone";

/**
 * The UI-safe game facade (DESIGN §9 milestone 4). A Session holds the runtime and the full game
 * state in ES private fields and hands out only player-facing data: the briefing, PlayerState,
 * offers, entity cards built from public attributes, and evidence column specs. Nothing it returns
 * carries derivedFrom, relevance, identifies, counters, facts, rules or character knowledge.
 *
 * A save holds the world runtime, which is hidden, so `save()` hands it out as an opaque blob: the
 * UI stores it and gives it back to `openCase`, and never reads it.
 */

declare const saveBrand: unique symbol;
/** A saved game. Opaque to the UI: store it, give it back to `openCase`, never read it. */
export type SaveBlob = string & { readonly [saveBrand]: true };

export interface CaseFiles {
  case: RawCaseFiles;
  worldRules: RawFile;
  actions: RawFile;
  /** The shared vocabulary, `rules/vocabulary.json`. */
  vocabulary?: RawFile | undefined;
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
  /** For actions that compare two things: the second one. */
  against?: string;
  window?: TimeWindow;
  query?: QueryValues;
  authorization?: AuthorizationKind;
  /** For consent: the person who agreed, or the organization to ask. */
  consentFrom?: string;
  /** For a subpoena, a warrant or an emergency: ids of the records cited as grounds. */
  citations?: string[];
}

/** A question for the person being interviewed (see `interviewQuestions`). */
export interface AskInput {
  topic: string;
  subject?: string;
  window?: TimeWindow;
  /** Ask harder. */
  press?: boolean;
}

export type SessionStep = { ok: true; result?: ActionResult } | { ok: false; errors: string[] };

export type OpenResult = { ok: true; session: Session } | { ok: false; errors: LoadError[] };

/** A timeline entry the player is writing: what `addTimelineEntry` and `editTimelineEntry` take. */
export type TimelineDraft = TimelineEntryInput;
/** A connection the player is drawing, and a notebook entry they are writing. */
export type ConnectionDraft = BoardEdgeInput;
export type NotebookDraft = NotebookEntryInput;

/** A finding the player is writing. */
export type FindingDraft = FindingInput;

/** What a sentence for a finding looks like, and what it takes to stand up. */
export type ReportSentence = Pick<Sentence, "id" | "label" | "text" | "blanks" | "records" | "testimonyAlone" | "pointerKinds">;

/** A check the player made, which a finding can cite for what it didn't find. */
export interface CitableCheck {
  seq: number;
  label: string;
  at: GameTime;
  window?: TimeWindow;
  /** How many records it brought in. */
  records: number;
}

/** What the report asks and takes. The same at every point of a case, whatever is true. */
export interface ReportDesk {
  /** The case's own questions. */
  questions: readonly string[];
  sentences: readonly ReportSentence[];
  offenses: AssessmentRules["offenses"];
  maxCitations: number;
  maxFindings: number;
  /** How far off a time may be, in minutes. */
  timeTolerance: number;
}

/** A record offered for a connection, and how it involves the two things connected. */
export interface SharedRecord {
  id: string;
  matches: Match[];
}

/** Everything in the notebook, or what a search of it finds. */
export interface NotebookView {
  entries: NotebookEntry[];
  /** Records the player flagged, noted or tagged, in time order. */
  marked: string[];
  /** The player's notes on people and things, by name. */
  about: { id: string; label: string; text: string }[];
}

/**
 * Loads, checks and bakes a case, and starts a game at T0, or, given a `save` from `Session.save`,
 * continues that game. A save that doesn't fit the case (another case, or case data that changed
 * since) is refused with an error for the file "save".
 */
export function openCase(files: CaseFiles, opts: { seed?: string; save?: SaveBlob } = {}): OpenResult {
  let saved: unknown;
  let seed = opts.seed;
  if (opts.save !== undefined) {
    try {
      saved = migrateSave(JSON.parse(opts.save));
    } catch {
      return { ok: false, errors: [{ file: "save", path: "", message: "The save is damaged and can't be read" }] };
    }
    const s = CaseSave.safeParse(saved);
    if (s.success) seed ??= s.data.seed;
  }
  const rules = parseWorldRules(files.worldRules);
  if (!rules.rules) return { ok: false, errors: rules.errors };
  const actions = parseStandardActions(files.actions);
  if (!actions.actions) return { ok: false, errors: actions.errors };
  const shared = files.vocabulary ? parseSharedVocabulary(files.vocabulary) : undefined;
  if (shared && !shared.vocabulary) return { ok: false, errors: shared.errors };
  const loaded = buildCase(files.case, rules.rules, files.campaign, actions.actions, shared?.vocabulary);
  if (!loaded.ok) return { ok: false, errors: loaded.errors };
  const baked = bakeCase(loaded.case, seed === undefined ? {} : { seed });
  if (!baked.ok) return { ok: false, errors: baked.errors };
  const rt = makeRuntime(baked.baked);
  if (saved === undefined) return { ok: true, session: new Session(rt, startGame(rt, files.campaign === undefined ? {} : { campaign: files.campaign })) };
  try {
    return { ok: true, session: new Session(rt, fromSave(rt, saved)) };
  } catch (e) {
    if (e instanceof SaveError) return { ok: false, errors: [{ file: "save", path: "", message: e.message }] };
    throw e;
  }
}

export class Session {
  readonly #rt: Runtime;
  #state: GameState;
  #snapshot: PlayerState;
  readonly #anchor: TimeAnchor | undefined;
  readonly #format: (t: number) => string;
  readonly #listeners = new Set<() => void>();
  #ctx: QueryContext | undefined;
  #offers: { world: GameState["world"]; list: ActionOffer[] } | undefined;

  /** Use `openCase`. */
  constructor(rt: Runtime, state: GameState) {
    this.#rt = rt;
    this.#state = state;
    this.#snapshot = Object.freeze(shown(jsonClone(state.player)));
    const m = rt.baked.manifest;
    this.#anchor = anchorFrom(m.t0Calendar, m.t0DayNumber);
    this.#format = playerTimeFormatter(rt.baked);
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

  /** What the player can do now. Workspace changes can't affect it (they leave the world alone), so it is kept through them. */
  offers(): ActionOffer[] {
    const { world } = this.#state;
    if (this.#offers?.world !== world) this.#offers = { world, list: availableActions(this.#rt, this.#state) };
    return [...this.#offers.list];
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

  // ---------- Interviews (milestone 7) ----------

  /**
   * The questions the player can ask now. They depend only on what the player knows and has done,
   * never on who is being interviewed. Transcripts are in `player().interviews`; the one without an
   * `endedAt` is going on now. Start one with `act`.
   */
  interviewQuestions(): QuestionOffer[] {
    return interviewQuestions(this.#rt, this.#state);
  }

  ask(q: AskInput): SessionStep {
    return this.#step({ type: "interview_ask", press: false, ...q } as Command);
  }

  /** Shows a held record to the person being interviewed. */
  showRecord(evidenceId: string): SessionStep {
    return this.#step({ type: "interview_present", evidence: evidenceId } as Command);
  }

  endInterview(): SessionStep {
    return this.#step({ type: "interview_end" });
  }

  /** A known entity's card, or undefined for one the player doesn't know. */
  entityCard(id: string): EntityCard | undefined {
    if (!(this.#state.player.knownEntities as readonly string[]).includes(id)) return undefined;
    const e = this.#rt.baked.entities.get(id);
    if (!e) return undefined;
    return { id: e.id, kind: e.kind, label: playerLabel(this.#rt.baked, new Set<string>(this.#state.player.knownEntities), e), attrs: publicAttrs(this.#rt.baked.vocabulary, e) };
  }

  /** An action's label (for log and inbox entries). */
  actionLabel(id: string): string {
    return this.#rt.baked.actions.get(id)?.label ?? id;
  }

  /** How the evidence browser shows one kind of item. */
  evidenceColumns(category: string, subtype: string): EvidenceColumns | undefined {
    const spec = evidenceSpec(this.#rt.baked.vocabulary, category, subtype);
    return spec ? { label: spec.label, columns: spec.columns } : undefined;
  }

  /**
   * Every kind of record the case's subsystems produce, in subsystem order. A kind declared as data
   * is listed once the player holds one: before that, its name would say what there is to find.
   */
  evidenceKinds(): EvidenceKind[] {
    const { manifest, vocabulary } = this.#rt.baked;
    const held = new Set(this.#records().map((v) => `${v.category}/${v.subtype}`));
    return manifest.subsystems.flatMap((id) =>
      Object.entries(evidenceOf(vocabulary, id)).filter(([subtype]) => subsystemDef(id)!.evidence[subtype] !== undefined || held.has(`${id}/${subtype}`)).map(([subtype, spec]) => ({ category: id, subtype, label: spec.label, columns: spec.columns }) as EvidenceKind),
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

  // ---------- Timeline (milestone 6) ----------

  /** The player's timeline laid out in rows, with conflicts and gaps (see engine/player/timeline). */
  timeline(opts: TimelineOptions = {}): TimelineView {
    return analyzeTimeline(this.#state.player.timeline, this.#context(), opts);
  }

  /** Adds an entry. No game time passes. */
  addTimelineEntry(entry: TimelineDraft): SessionStep {
    return this.#workspace({ type: "timeline_add", entry: entry as never });
  }

  /** Replaces an entry's contents. */
  editTimelineEntry(id: string, entry: TimelineDraft): SessionStep {
    return this.#workspace({ type: "timeline_edit", id, entry: entry as never });
  }

  deleteTimelineEntry(id: string): SessionStep {
    return this.#workspace({ type: "timeline_delete", id });
  }

  /** The timeline entries that cite a record. */
  entriesLinking(evidenceId: string): TimelineEntry[] {
    return this.#state.player.timeline.filter((e) => (e.evidence as readonly string[]).includes(evidenceId));
  }

  /**
   * A new entry filled in from a held record: its time, the known people and things it names, its
   * first place, and the record itself, in the unverified lane. The player decides the rest.
   */
  draftFromRecord(evidenceId: string): TimelineDraft | undefined {
    const v = this.#state.player.evidence[evidenceId as keyof PlayerState["evidence"]]?.item;
    if (!v) return undefined;
    const ctx = this.#context();
    const named = new Set<string>(v.characters);
    for (const c of columnsOf(v, ctx)) {
      if (c.format !== "entity" || c.key.startsWith("@")) continue;
      const x = v.data[c.key];
      for (const id of Array.isArray(x) ? x : [x]) if (typeof id === "string") named.add(id);
    }
    const entities = [...named].filter((id) => {
      const k = ctx.entity(id)?.kind;
      return k !== undefined && k !== "location" && k !== "source";
    });
    const place = v.locations.find((id) => ctx.entity(id)?.kind === "location");
    const kind = ctx.spec(v.category, v.subtype)?.label ?? `${v.category}/${v.subtype}`;
    const said = renderSummary(v, ctx);
    return {
      lane: "unverified",
      from: v.eventTime ?? v.acquiredAt,
      text: said ? `${kind}: ${said}` : kind,
      ...(place !== undefined ? { place } : {}),
      entities,
      evidence: [v.id],
    };
  }

  // ---------- People (milestone 6.5) ----------

  /** Everyone the player knows of, by name. */
  people(): { id: string; label: string }[] {
    const ctx = this.#context();
    return this.#state.player.knownEntities
      .map((id) => ctx.entity(id))
      .filter((e) => e?.kind === "character")
      .map((e) => ({ id: e!.id, label: e!.label }))
      .sort((a, b) => (a.label < b.label ? -1 : a.label > b.label ? 1 : a.id < b.id ? -1 : 1));
  }

  /** What the player's records say about one person they know, or undefined for anyone else (see engine/player/person). */
  personPage(id: string): PersonPage | undefined {
    const ctx = this.#context();
    if (ctx.entity(id)?.kind !== "character") return undefined;
    const { player } = this.#state;
    const { subsystems } = this.#rt.baked.manifest;
    const fields = new Set<PersonFieldId>();
    for (const s of subsystems) {
      for (const spec of Object.values(subsystemDef(s)?.evidence ?? {})) {
        for (const a of spec.about ?? []) for (const f of Object.keys(a.fields)) fields.add(f as PersonFieldId);
      }
    }
    // Requests still on their way, or refused, have answered nothing.
    const refused = player.inbox.filter((i) => i.kind === "request").filter((i) => i.notes.some((n) => n.code === "denied"));
    const unanswered = new Set([...player.pendingRequests, ...refused].map((r) => r.seq));
    const checks: PersonCheck[] = [];
    const name = ctx.entity(id)!.identifiers.find((i) => i.format === "name")?.value;
    const sameName = (typed: string) => name !== undefined && !typed.includes("*") && identifierMatch("name", typed, name) !== undefined;
    for (const e of player.log) {
      const action = this.#rt.baked.actions.get(e.actionId);
      const answers = action && subsystemDef(action.subsystem)?.personChecks?.[action.resolve];
      if (answers && e.target && e.result === "ok" && !unanswered.has(e.seq)) checks.push({ person: e.target, at: e.at, fields: answers });
      // A search by exactly this name, and nothing else, answers for them too.
      const named = action && subsystemDef(action.subsystem)?.nameChecks?.[action.resolve];
      const searched = Object.entries(e.query ?? {});
      if (named && !e.tooBroad && searched.length === 1 && searched[0]![0] === "name" && sameName(String(searched[0]![1]))) checks.push({ person: id, at: e.at, fields: named });
    }
    return personPage(id, { records: this.#records(), ctx, fields, checks, notes: player.entityNotes[id as keyof typeof player.entityNotes] ?? "" });
  }

  /** Replaces the player's notes on something they know. No game time passes. */
  setNote(entity: string, text: string): SessionStep {
    return this.#workspace({ type: "set_note", entity: entity as never, text });
  }

  // ---------- Board and notebook (milestone 9) ----------

  /** The cards on the board, with the words on them. Connections are in `player().board.edges`. */
  boardCards(): BoardCard[] {
    return boardCards(this.#state.player.board, boardCheck(this.#rt.baked, this.#state.player));
  }

  /** The card that stands for something, if it is on the board. */
  cardFor(ref: BoardRefInput): BoardNode | undefined {
    return nodeFor(this.#state.player.board, ref as BoardNode["ref"]);
  }

  /** Puts a known entity, a held record, a timeline entry or the player's own words on the board. No game time passes. */
  addToBoard(ref: BoardRefInput, at?: BoardPosition): SessionStep {
    return this.#workspace({ type: "board_add", ref: ref as never, ...(at ? { at } : {}) });
  }

  moveCard(id: string, at: BoardPosition): SessionStep {
    return this.#workspace({ type: "board_edit", id, at });
  }

  /** Rewrites a card in the player's own words. */
  rewriteCard(id: string, text: string): SessionStep {
    return this.#workspace({ type: "board_edit", id, text });
  }

  /** Takes a card off the board, with its connections. */
  removeCard(id: string): SessionStep {
    return this.#workspace({ type: "board_remove", id });
  }

  connect(edge: ConnectionDraft): SessionStep {
    return this.#workspace({ type: "board_connect", edge: edge as never });
  }

  editConnection(id: string, edge: ConnectionDraft): SessionStep {
    return this.#workspace({ type: "board_edit_connection", id, edge: edge as never });
  }

  disconnect(id: string): SessionStep {
    return this.#workspace({ type: "board_disconnect", id });
  }

  /**
   * Held records to offer when the player connects two cards, in time order: those involving both
   * things, the record a card stands for, and the records a timeline entry cites. Nothing for a
   * card in the player's own words. What the records mean is for the player to say.
   */
  recordsFor(a: string, b: string): SharedRecord[] {
    const { board, timeline } = this.#state.player;
    const refs = [a, b].map((id) => board.nodes.find((n) => n.id === id)?.ref);
    const matches = new Map<string, Match[]>();
    const [x, y] = refs;
    if (x?.kind === "entity" && y?.kind === "entity") {
      const second = new Map(this.involving(y.entity).rows.map((r) => [r.id, r.matches]));
      for (const r of this.involving(x.entity).rows) if (second.has(r.id)) matches.set(r.id, [...r.matches, ...second.get(r.id)!]);
    }
    for (const r of refs) {
      const own = r?.kind === "record" ? [r.evidence] : r?.kind === "event" ? (timeline.find((e) => e.id === r.entry)?.evidence ?? []) : [];
      for (const id of own) if (!matches.has(id)) matches.set(id, []);
    }
    return this.query({ ids: [...matches.keys()] }).rows.map((r) => ({ id: r.id, matches: matches.get(r.id)! }));
  }

  /** Replaces the flag, note and tags on a held record. No game time passes. */
  markRecord(evidenceId: string, marks: RecordMarksInput): SessionStep {
    return this.#workspace({ type: "mark_record", evidence: evidenceId as never, marks: marks as never });
  }

  /** Every tag in use and how many records have it. */
  tags(): TagCount[] {
    return tagCounts(Object.values(this.#state.player.evidence));
  }

  addNotebookEntry(entry: NotebookDraft): SessionStep {
    return this.#workspace({ type: "notebook_add", entry: entry as never });
  }

  editNotebookEntry(id: string, entry: NotebookDraft): SessionStep {
    return this.#workspace({ type: "notebook_edit", id, entry: entry as never });
  }

  deleteNotebookEntry(id: string): SessionStep {
    return this.#workspace({ type: "notebook_delete", id });
  }

  /** The notebook: entries as written, marked records and notes on people and things, narrowed to those with every word of `find`. */
  notebook(find = ""): NotebookView {
    const ctx = this.#context();
    const { player } = this.#state;
    const label = (id: string) => ctx.entity(id)?.label ?? id;
    const said = (id: string) => {
      const v = player.evidence[id as keyof typeof player.evidence]!.item;
      return `${ctx.spec(v.category, v.subtype)?.label ?? ""} ${label(v.source)} ${renderSummary(v, ctx)}`;
    };
    const marked = Object.entries(player.evidence).filter(([id, e]) => (e.flagged || e.notes !== "" || e.tags.length > 0) && found(find, [e.notes, ...e.tags, said(id)]));
    return {
      entries: player.notebook.filter((e) => found(find, [e.text, e.answer, ...e.entities.map(label), ...e.evidence.map(said)])),
      marked: marked.length ? this.query({ ids: marked.map(([id]) => id) }).rows.map((r) => r.id) : [],
      about: Object.entries(player.entityNotes)
        .map(([id, text]) => ({ id, label: label(id), text }))
        .filter((n) => found(find, [n.label, n.text]))
        .sort((a, b) => (a.label < b.label ? -1 : a.label > b.label ? 1 : 0)),
    };
  }

  // ---------- Report (milestone 10) ----------

  /** The sentences findings are built from and the report's questions, or undefined if the rules have no report. */
  reportDesk(): ReportDesk | undefined {
    const { manifest, worldRules } = this.#rt.baked;
    const rules = worldRules.assessment;
    if (!rules) return undefined;
    return {
      questions: [...manifest.report.questions],
      sentences: rules.sentences.map(({ id, label, text, blanks, records, testimonyAlone, pointerKinds }) => jsonClone({ id, label, text, blanks, records, testimonyAlone, pointerKinds })),
      offenses: jsonClone(rules.offenses),
      maxCitations: rules.maxCitations,
      maxFindings: rules.maxFindings,
      timeTolerance: rules.timeTolerance,
    };
  }

  /** A finding in words. Blanks still open show as "…". */
  findingText(f: Pick<FindingDraft, "sentence" | "answers">): string {
    const s = this.#rt.baked.worldRules.assessment?.sentences.find((x) => x.id === f.sentence);
    return s ? writeOut(s, f.answers as Finding["answers"], this.#context()) : "";
  }

  /** The checks that have had their answer, newest first. */
  citableChecks(): CitableCheck[] {
    const { baked } = this.#rt;
    const { player } = this.#state;
    const ctx = this.#context();
    const label = (id: string) => ctx.entity(id)?.label ?? id;
    return player.log
      .filter((e) => canCite(baked, player, e.seq))
      .map((e) => {
        const typed = Object.values(e.query ?? {}).map(String);
        const about = [e.target, e.against].filter((id) => id !== undefined).map(label);
        return {
          seq: e.seq,
          label: [this.actionLabel(e.actionId), [...about, ...typed].join(", ")].filter(Boolean).join(": "),
          at: e.at,
          ...(e.window ? { window: { ...e.window } } : {}),
          records: recordsOf(player, e.seq).length,
        };
      })
      .reverse();
  }

  addFinding(finding: FindingDraft): SessionStep {
    return this.#workspace({ type: "finding_add", finding: finding as never });
  }

  editFinding(id: string, finding: FindingDraft): SessionStep {
    return this.#workspace({ type: "finding_edit", id, finding: finding as never });
  }

  deleteFinding(id: string): SessionStep {
    return this.#workspace({ type: "finding_delete", id });
  }

  /** Files the report. Final: if the case is still open, the rest of its time passes without the player. */
  fileReport(): SessionStep {
    return this.#step({ type: "file_report" });
  }

  /** How the case came out, once it is over. Its ids are the findings' own: nothing says why one isn't supported. */
  debrief(): Debrief | undefined {
    const d = debriefOf(this.#rt, this.#state);
    return d && jsonClone(d);
  }

  // ---------- Saving ----------

  /** The game so far, to give back to `openCase` later. Opaque: the UI must not read it. */
  save(): SaveBlob {
    return JSON.stringify(toSave(this.#rt, this.#state)) as SaveBlob;
  }

  /** `D-1 23:30` when the case has a calendar anchor, else `T-0d 23:30`. */
  formatTime(t: GameTime): string {
    return this.#format(t);
  }

  /** Parses the forms `formatTime` writes. */
  parseTime(s: string): number | { error: string } {
    return parseGameTime(s.trim(), this.#anchor);
  }

  #step(cmd: Command): SessionStep {
    const r = step(this.#rt, this.#state, cmd);
    if (!r.ok) return { ok: false, errors: r.errors };
    this.#commit(r.state);
    return { ok: true, ...(r.result ? { result: jsonClone(r.result) } : {}) };
  }

  #workspace(cmd: WorkspaceCommand): SessionStep {
    return this.#step(cmd);
  }

  #records(): EvidenceView[] {
    return Object.values(this.#state.player.evidence).map((e) => e.item);
  }

  /** What queries may know: built from the entities the player knows, and nothing else. */
  #context(): QueryContext {
    this.#ctx ??= knownContext(this.#rt.baked, this.#state.player, this.#format);
    return this.#ctx;
  }

  #commit(state: GameState): void {
    const before = this.#state.player.evidence;
    this.#state = state;
    this.#ctx = undefined;
    // A workspace command shares the records it leaves alone, so their copies are kept too. An action copies them all.
    const { evidence, ...rest } = state.player;
    const shared = this.#snapshot.evidence;
    const copies = evidence === before ? shared : Object.fromEntries(Object.entries(evidence).map(([id, e]) => [id, e === before[id as keyof typeof before] ? shared[id as keyof typeof shared] : jsonClone(e)]));
    this.#snapshot = Object.freeze(shown({ ...jsonClone(rest), evidence: copies } as PlayerState));
    for (const l of this.#listeners) l();
  }
}

/** What the UI may see of the player's state: which ending it was is told by `debrief`, in words. */
function shown(player: PlayerState): PlayerState {
  if (!player.ended) return player;
  const { at, by } = player.ended;
  return { ...player, ended: { at, by } };
}

/** The desks in `used`, in display order. */
function deskList(used: ReadonlySet<string>): { id: string; label: string }[] {
  return DESKS.filter((d) => used.has(d.id)).map((d) => ({ id: d.id, label: d.label }));
}

function publicAttrs(vocabulary: CaseVocabulary, e: Entity | Character): Record<string, string | number | boolean> {
  const allowed = new Set(vocabulary.attrsFor(e.kind, e.attrs["sourceType"]).filter((a) => a.def.public).map((a) => a.def.name));
  const out: Record<string, string | number | boolean> = {};
  for (const [k, v] of Object.entries(e.attrs)) {
    if (allowed.has(k) && (typeof v === "string" || typeof v === "number" || typeof v === "boolean")) out[k] = v;
  }
  return out;
}

export { entityLabel };
