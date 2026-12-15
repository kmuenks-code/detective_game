import type { z } from "zod";
import type { BakedCase } from "../bake/bake";
import type { Character } from "../model/character";
import type { Entity } from "../model/entity";
import type { WorldEvent } from "../model/event";
import type { EvidenceHidden, EvidenceView } from "../model/evidence";
import type { DataPath } from "../load/errors";
import type { ActionLogEntry } from "../model/state";
import type { WorldRules } from "../model/world-rules";
import type { Resolver } from "../runtime/resolvers";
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
export type FieldFormat = "time" | "text" | "number" | "enum" | "entity" | IdentifierFormat;

/**
 * Formats:
 *   time    game time (minutes); shown in the case's day notation
 *   text, number, enum  plain values (enum slugs show with spaces)
 *   plate   a license plate as read: full, or partial with `?` for unreadable characters. Matched
 *           against known entities whose identifier attribute has the same format (see AttrDef.identifier)
 *   entity  an entity id, or an array of them, that the record names. Only entities the player
 *           knows by then (the engine checks); the UI shows their labels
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
}

export interface EvidenceSpec {
  /** What one item is, for the viewer ("vehicle seen on camera"). */
  label: string;
  /** Schema for `EvidenceView.data`. Checked whenever the engine stores an item. */
  data: z.ZodType;
  /** Columns the evidence browser shows, in order. Source and event time are always shown. */
  columns: readonly ColumnSpec[];
}

/** One input of a query (a plate pattern, a color), described for the UI. */
export interface QueryField {
  name: string;
  label: string;
  kind: "text" | "select";
  optional: boolean;
  /** For `select`. */
  options?: readonly string[];
  hint?: string;
}

export interface QuerySpec {
  schema: z.ZodType;
  /** Fields for the UI. Options can come from world rules (the vehicle color catalog...). */
  fields(rules: WorldRules): QueryField[];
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
  /** Evidence subtypes this subsystem produces. */
  evidence: Readonly<Record<string, EvidenceSpec>>;
  /** Load-time checks on one entity of a kind this subsystem reads (after overrides). */
  checkEntity?(e: Entity | Character, rules: WorldRules, err: (path: DataPath, message: string) => void): void;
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
  /** Who may consent to release this subsystem's records (legal process, milestone 8). */
  consent?: undefined;
}
