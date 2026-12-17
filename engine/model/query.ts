import { z } from "zod";
import { EntityId, EvId, LocId, Slug, SubsystemId } from "./ids";
import { GameTime } from "./time";

/**
 * Evidence queries (DESIGN §6.5): what the evidence browser asks of the player's held records.
 * Plain JSON, so a query can be saved in PlayerState and replayed. A query reads only what the
 * player can see (engine/query); it never touches hidden provenance or the event log.
 *
 * All filters combine with AND; the values inside one filter combine with OR.
 */

export const KindRef = z.strictObject({ category: SubsystemId, subtype: Slug });
export type KindRef = z.infer<typeof KindRef>;

/**
 * A filter on one column, by key, across every kind of record that has the column (`plate`
 * covers camera vehicles, plate reads and registrations alike). Records without it don't match.
 *   eq        the shown value equals `value` (case and spaces ignored)
 *   contains  the shown value contains `value`
 *   plate     the plate as read could be `value`: `?` is one unknown character, `*` any run, and a
 *             character the record couldn't read (`?` in a partial plate) fits anything
 */
export const FieldFilter = z.strictObject({
  key: z.string().min(1),
  op: z.enum(["eq", "contains", "plate"]),
  value: z.string().trim().min(1),
});
export type FieldFilter = z.infer<typeof FieldFilter>;

/** Sort keys: a column key, or `@time`, `@acquired`, `@source`, `@kind`, `@place`. */
export const SortSpec = z.strictObject({ key: z.string().min(1), dir: z.union([z.literal(1), z.literal(-1)]) });
export type SortSpec = z.infer<typeof SortSpec>;

export const EvidenceQuery = z.strictObject({
  /** Words to find anywhere in a record as shown (every word must appear). */
  text: z.string().optional(),
  kinds: z.array(KindRef).optional(),
  sources: z.array(EntityId).optional(),
  /** Records at these places, or at any place the player knows is part of one. */
  places: z.array(LocId).optional(),
  /** Records involving any of these entities (the pivot): see engine/query/run.ts. */
  involving: z.array(EntityId).optional(),
  /** Event time, inclusive. Records without an event time don't match a window. */
  window: z.strictObject({ from: GameTime.optional(), to: GameTime.optional() }).optional(),
  fields: z.array(FieldFilter).optional(),
  /** Only records the player flagged. */
  flagged: z.literal(true).optional(),
  /** Records with any of these tags of the player's (case ignored). */
  tags: z.array(z.string().trim().min(1)).optional(),
  /** Only these records (one inbox delivery, one group). */
  ids: z.array(EvId).optional(),
  sort: SortSpec.optional(),
});
export type EvidenceQuery = z.infer<typeof EvidenceQuery>;
/** A query as the UI writes it (plain strings for ids). */
export type EvidenceQueryInput = z.input<typeof EvidenceQuery>;

/** A filter the player saved. Saving one costs no game time. */
export const SavedQuery = z.strictObject({
  id: z.string().regex(/^q\d+$/),
  name: z.string().trim().min(1),
  query: EvidenceQuery,
});
export type SavedQuery = z.infer<typeof SavedQuery>;

/** Group keys: a column key, or `@source`, `@place`, `@person`, `@day`, `@kind`. */
export const GroupKey = z.string().min(1);
