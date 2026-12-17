import type { CalendarAnchor } from "../model/calendar";
import type { z } from "zod";
import type { BakedCase } from "../bake/bake";
import type { Town } from "../bake/town";
import type { Character } from "../model/character";
import type { Entity } from "../model/entity";
import type { WorldEvent } from "../model/event";
import type { EvidenceHidden, EvidenceView } from "../model/evidence";
import type { DataPath } from "../load/errors";
import type { ActionLogEntry } from "../model/state";
import type { WorldRules } from "../model/world-rules";
import type { EntityId } from "../model/ids";
import type { PersonFieldId } from "../model/person";
import type { EvidenceDraft, Resolver, ResolverWorld } from "../runtime/resolvers";
import type { CaseVocabulary } from "./case-vocabulary";
import type { DeskId } from "./desks";
import type { IdentifierFormat, Vocabulary } from "./vocab-types";

/**
 * The subsystem contract (DESIGN §6.2, §11.1). Every evidence category is a plugin of this shape,
 * like a generator: what it reads (its vocabulary), what the player can ask of it (resolvers and
 * queries for the standard actions in rules/actions.json), what its evidence looks like (typed
 * data and viewer columns), and its own checks. A subsystem is written once and works for every
 * case; nothing in it names case data.
 */

/** How a viewer shows a value. The UI formats by kind; it never needs to know the subsystem. */
export type FieldFormat = "time" | "text" | "number" | "enum" | "entity" | "height" | "weight" | "money" | IdentifierFormat;

/**
 * Formats:
 *   time    game time (minutes); shown in the case's day notation
 *   text, number, enum  plain values (enum slugs show with spaces)
 *   plate   a license plate as read: full, or partial with `?` for unreadable characters. Matched
 *           against known entities whose identifier attribute has the same format (see AttrDef.identifier)
 *   entity  an entity id, or an array of them, that the record names. Only entities the player
 *           knows by then (the engine checks); the UI shows their labels
 *   name    a person's name as written in a record. Only text: it doesn't make anyone known. Matched
 *           against known characters' names, and never proof of who it is (people share names)
 *   height  centimeters; shown in feet and inches too, with the word a camera would use
 *   weight  kilograms; shown in pounds too
 *   money   dollars; below zero is money out, or owed
 *   account the last four digits of a card or account, as records show them
 */
export interface ColumnSpec {
  /** Key in `EvidenceView.data`. */
  key: string;
  label: string;
  format: FieldFormat;
  /**
   * For an identifier column: the key of the column holding its qualifier (a plate's state). When
   * that column has a value, a known entity matches only if its qualifier agrees (AttrDef.qualifiedBy).
   */
  qualifier?: string;
  /** For an `entity` column: it names someone in passing (an employer), which doesn't make the record about them in court. */
  aside?: boolean;
  /** For a `phone` column: once the player knows whose number it is, the name is shown next to it. */
  showOwner?: boolean;
}

/**
 * What a record says about a person, for their page (engine/player/person.ts). `subject` is the
 * `entity` column naming them (each person in it, if it holds a list), or a `name` column: the page
 * then shows every record in that name, and says that this is all it goes by. Each field lists the columns
 * that make up its value, joined with `join` (default ", "); `@time` is the record's event time.
 */
export interface AboutPerson {
  subject: string;
  fields: Partial<Record<PersonFieldId, { columns: readonly string[]; join?: string; note?: string }>>;
}

/** One event's record, made outside a request (`SubsystemDef.recordOf`). */
export interface RecordOfEvent {
  draft: EvidenceDraft;
  reveals: EntityId[];
}

export interface EvidenceSpec {
  /** What one item is, for the viewer ("vehicle seen on camera"). */
  label: string;
  /** Schema for `EvidenceView.data`. Checked whenever the engine stores an item. */
  data: z.ZodType;
  /** Columns the evidence browser shows, in order. Source and event time are always shown. */
  columns: readonly ColumnSpec[];
  /** A plain lookup (a registration, a license): it says who someone is, so it can't be cited as grounds. */
  reference?: boolean;
  /** Somebody's word. Some findings take more than that (world rules `assessment`). */
  testimony?: boolean;
  /** The people a record describes, and which fields of their page it fills. */
  about?: readonly AboutPerson[];
}

/** One input of a query (a plate pattern, a color), described for the UI. */
export interface QueryField {
  name: string;
  label: string;
  kind: "text" | "select";
  optional: boolean;
  /** For `text`: what it is meant to be given, if that is an identifier records show (a plate, a number, a name). */
  takes?: IdentifierFormat;
  /** For `select`. */
  options?: readonly string[];
  hint?: string;
}

/** What a query's fields may depend on. The player sees them, so only what they know counts. */
export interface QueryFieldContext {
  rules: WorldRules;
  vocabulary: CaseVocabulary;
  /** The entities the player knows. */
  known: readonly (Entity | Character)[];
  /** The weather now, where the case says. */
  weather?: string;
}

export interface QuerySpec {
  schema: z.ZodType;
  /**
   * Fields for the UI. Options can come from world rules (the vehicle color catalog...). A value
   * for a `select` field must be one of its options.
   */
  fields(ctx: QueryFieldContext): QueryField[];
  /** More minutes the results take, for what was chosen (how long a search goes on). */
  minutes?(query: Readonly<Record<string, unknown>>): number;
  /** Why this can't be asked now, given what the player already has under way with the same action. */
  problems?(query: Readonly<Record<string, unknown>>, ctx: { rules: WorldRules; under: readonly { query: Readonly<Record<string, unknown>>; readyAt: number }[] }): string[];
}

/** What a run-time provenance check sees for one evidence item. */
export interface ProvenanceInput {
  view: EvidenceView;
  hidden: EvidenceHidden;
  /** The events it derives from (all exist: the generic check already confirmed that). */
  events: readonly WorldEvent[];
  /** The action log entry of the request that produced it. */
  request: ActionLogEntry | undefined;
  baked: BakedCase;
  /** How long a source keeps records (world rules, after overrides). */
  retentionOf(e: Entity | Character): number | undefined;
}

export interface BakeEventsContext {
  namespace: string;
  rules: WorldRules;
  entities: ReadonlyMap<string, Entity | Character>;
  /** The log so far: authored, series and generated events. */
  events: readonly WorldEvent[];
  /** The town: the streams for what people and things are, and when its old records date from. */
  town: Town;
  /** The calendar: what day of the week and hour a game time is. */
  anchor: CalendarAnchor;
}

export interface SubsystemDef {
  id: string;
  label: string;
  /** The desk its actions are grouped under in the UI (desks.ts). */
  desk: DeskId;
  vocabulary: Vocabulary;
  /** Resolver keys this subsystem answers (the `resolve` of its actions). */
  resolvers: Readonly<Record<string, Resolver>>;
  /** Query schemas actions can name with `params.query`. */
  queries?: Readonly<Record<string, QuerySpec>>;
  /** Resolver key → whether two things make sense together, for actions that take two (`params.against`). As anyone can see. */
  pairs?: Readonly<Record<string, (entities: ReadonlyMap<string, Entity | Character>, target: Entity | Character, against: Entity | Character) => boolean>>;
  /** Evidence subtypes this subsystem produces. */
  evidence: Readonly<Record<string, EvidenceSpec>>;
  /** More subtypes, from what the case declares as data. */
  declaredEvidence?(vocabulary: CaseVocabulary): Readonly<Record<string, EvidenceSpec>>;
  /** Load-time checks on one entity of a kind this subsystem reads (after overrides). */
  checkEntity?(e: Entity | Character, rules: WorldRules, err: (path: DataPath, message: string) => void, vocabulary: CaseVocabulary): void;
  /**
   * Load-time checks across all of a case's entities (setting included), e.g. "exactly one registry".
   * `err` names the entity the problem is reported at.
   */
  checkCase?(entities: readonly (Entity | Character)[], rules: WorldRules, err: (entityId: string, path: DataPath, message: string) => void): void;
  /** Run-time check: was this item really visible to its source? Returns problems. */
  checkProvenance?(input: ProvenanceInput): string[];
  /**
   * World events derived from entity data at bake time (a registration for each `registered_to`
   * link). Deterministic. `origin` names the entity each event came from, for error messages.
   */
  bakeEvents?(ctx: BakeEventsContext): { events: WorldEvent[]; origin: Map<string, string> };
  /**
   * The record of one event by itself, for records the player holds when the case opens
   * (manifest `recordsAtStart`). `recordTypes` are the event types it can do.
   */
  recordOf?(event: WorldEvent, world: ResolverWorld): RecordOfEvent | undefined;
  recordTypes?: readonly string[];
  /**
   * Resolver key → the fields of the target's page that action answers. When it found nothing, the
   * page can say so ("nothing on file") instead of leaving them blank.
   */
  personChecks?: Readonly<Record<string, readonly PersonFieldId[]>>;
  /** The same for searches by name (the query's `name`, and nothing else): they answer for anyone with exactly that name. */
  nameChecks?: Readonly<Record<string, readonly PersonFieldId[]>>;
}
