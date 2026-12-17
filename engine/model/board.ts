import { z } from "zod";
import { EntityId, EvId } from "./ids";
import { TimelineEntryId } from "./timeline";

/**
 * The player's board (DESIGN §6.6): cards for people, places, things, records and timeline entries,
 * and the connections the player draws between them. Player state only: the engine checks that what
 * a card or a connection names is known or held, never whether a connection is true or matters.
 */

export const BoardNodeId = z.string().regex(/^b\d+$/, 'Expected a board card id like "b1"');
export type BoardNodeId = z.infer<typeof BoardNodeId>;
export const BoardEdgeId = z.string().regex(/^l\d+$/, 'Expected a board connection id like "l1"');
export type BoardEdgeId = z.infer<typeof BoardEdgeId>;

/** What a card stands for. */
export const BoardRef = z.discriminatedUnion("kind", [
  /** A person, place or thing the player knows. */
  z.strictObject({ kind: z.literal("entity"), entity: EntityId }),
  /** A record the player holds. */
  z.strictObject({ kind: z.literal("record"), evidence: EvId }),
  /** An entry on the player's timeline. */
  z.strictObject({ kind: z.literal("event"), entry: TimelineEntryId }),
  /** The player's own words: someone or something with no page of its own. */
  z.strictObject({ kind: z.literal("text"), text: z.string().trim().min(1, "Write something on the card") }),
]);
export type BoardRef = z.infer<typeof BoardRef>;
export type BoardRefInput = z.input<typeof BoardRef>;

/** How far the board reaches, in its own units (one is a pixel at normal size). */
export const BOARD_LIMIT = 20_000;

/** Where a card's top left corner is. Whole numbers, so a game hashes the same everywhere. */
export const BoardPosition = z.strictObject({
  x: z.number().int().min(0).max(BOARD_LIMIT),
  y: z.number().int().min(0).max(BOARD_LIMIT),
});
export type BoardPosition = z.infer<typeof BoardPosition>;

export const BoardNode = z.strictObject({ id: BoardNodeId, ref: BoardRef, at: BoardPosition });
export type BoardNode = z.infer<typeof BoardNode>;

/**
 * What a connection rests on, as the player sees it: records they cite (`evidence`), or their own
 * idea (`theory`). Like a timeline lane, it is the player's judgment.
 */
export const BOARD_BASES = ["evidence", "theory"] as const;
export const BoardBasis = z.enum(BOARD_BASES);
export type BoardBasis = z.infer<typeof BoardBasis>;

const edgeFields = {
  from: BoardNodeId,
  to: BoardNodeId,
  /** What connects them, in the player's words ("owns"). May be empty. */
  label: z.string().trim().default(""),
  /** Whether the connection points from `from` to `to`. */
  arrow: z.boolean().default(false),
  basis: BoardBasis,
  /** Records cited. At least one when the basis is `evidence`. */
  evidence: z.array(EvId).default([]),
};

/** A connection as the player draws it (no id yet). */
export const BoardEdgeInput = z.strictObject(edgeFields);
export type BoardEdgeInput = z.input<typeof BoardEdgeInput>;
export type BoardEdgeData = z.infer<typeof BoardEdgeInput>;

export const BoardEdge = z.strictObject({ id: BoardEdgeId, ...edgeFields });
export type BoardEdge = z.infer<typeof BoardEdge>;

export const Board = z.strictObject({
  nodes: z.array(BoardNode).default([]),
  edges: z.array(BoardEdge).default([]),
});
export type Board = z.infer<typeof Board>;
