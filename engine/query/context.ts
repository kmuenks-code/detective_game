import type { EntityKind } from "../model/ids";
import type { EvidenceView } from "../model/evidence";
import type { AboutPerson, ColumnSpec } from "../subsystems/types";
import type { IdentifierFormat } from "../subsystems/vocab-types";

/**
 * What a query may know besides the records themselves: only player-visible data. The Session
 * builds it from the entities the player knows (labels, public identifier attributes), the nesting
 * of known places, and the subsystems' column specs. Nothing here comes from hidden provenance,
 * the event log or truth data, and engine/query imports nothing that could (ESLint enforces it).
 */

export interface KnownEntity {
  id: string;
  kind: EntityKind;
  label: string;
  /** Public attributes that identify it in records (a vehicle's plate). */
  identifiers: readonly { format: IdentifierFormat; value: string; qualifier?: string }[];
}

export interface KindSpec {
  label: string;
  columns: readonly ColumnSpec[];
  /** What the record says about people, for their pages. */
  about?: readonly AboutPerson[];
}

export interface QueryContext {
  /** How one kind of record is shown, or undefined for a kind no subsystem registers. */
  spec(category: string, subtype: string): KindSpec | undefined;
  /** A known entity, or undefined. */
  entity(id: string): KnownEntity | undefined;
  /** Whose phone a number is, if the player knows. */
  phoneOwner?(number: string): string | undefined;
  /** What the player put on a record they hold: whether it is flagged, and their tags. */
  marks?(evidenceId: string): { flagged: boolean; tags: readonly string[] } | undefined;
  /** The place and every known place inside it (`part_of`, any depth). Just the place if it has none. */
  placeWithParts(id: string): ReadonlySet<string>;
  /** Time as the case writes it (`D-1 23:30`). */
  formatTime(t: number): string;
  /** The day part of a time (`D-1`), for grouping by day. */
  dayOf(t: number): string;
}

/** A label for any id: the known entity's label, else the id (the engine never stores unknown ids in records). */
export function labelIn(ctx: QueryContext, id: string): string {
  return ctx.entity(id)?.label ?? id;
}

export type Records = readonly EvidenceView[];
