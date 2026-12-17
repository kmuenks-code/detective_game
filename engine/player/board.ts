import { BOARD_LIMIT, type Board, type BoardEdge, type BoardEdgeData, type BoardNode, type BoardPosition, type BoardRef } from "../model/board";
import type { EvidenceView } from "../model/evidence";
import type { EntityKind } from "../model/ids";
import type { TimelineEntry } from "../model/timeline";
import type { QueryContext } from "../query/context";
import { summary } from "../query/render";

/**
 * The player's board (DESIGN §6.6): checking cards and connections, and laying out what they say.
 *
 * Reads only player data: the board, the entities the player knows (through the QueryContext), the
 * records they hold and their timeline. It never proposes a connection and never says whether one
 * is right.
 */

export interface BoardCheck {
  ctx: QueryContext;
  record(evidenceId: string): EvidenceView | undefined;
  entries: readonly TimelineEntry[];
}

/** One string per thing a card can stand for, or undefined for the player's own words (any number may be alike). */
function refKey(r: BoardRef): string | undefined {
  if (r.kind === "entity") return r.entity;
  if (r.kind === "record") return r.evidence;
  return r.kind === "event" ? r.entry : undefined;
}

/** The card that stands for something already, if there is one. */
export function nodeFor(board: Board, ref: BoardRef): BoardNode | undefined {
  const key = refKey(ref);
  return key === undefined ? undefined : board.nodes.find((n) => refKey(n.ref) === key);
}

/** Problems with a new card, in words for the player. */
export function checkRef(ref: BoardRef, board: Board, check: BoardCheck): string[] {
  if (ref.kind === "entity" && !check.ctx.entity(ref.entity)) return [`You don't know "${ref.entity}"`];
  if (ref.kind === "record" && !check.record(ref.evidence)) return [`You don't hold record "${ref.evidence}"`];
  if (ref.kind === "event" && !check.entries.some((e) => e.id === ref.entry)) return [`No timeline entry "${ref.entry}"`];
  return nodeFor(board, ref) ? ["That is on the board already"] : [];
}

/** Problems with a connection, in words for the player. */
export function checkEdge(e: BoardEdgeData, board: Board, check: BoardCheck): string[] {
  const errors: string[] = [];
  for (const id of new Set([e.from, e.to])) if (!board.nodes.some((n) => n.id === id)) errors.push(`No card "${id}" on the board`);
  if (e.from === e.to) errors.push("A card can't be connected to itself");
  if (e.basis === "evidence" && e.evidence.length === 0) errors.push("A connection backed by evidence needs at least one record. Only a theory can stand without one.");
  for (const id of e.evidence) if (!check.record(id)) errors.push(`You don't hold record "${id}"`);
  return errors;
}

/** The connection as stored: records cited twice count once. */
export const normalizeEdge = (id: string, e: BoardEdgeData): BoardEdge => ({ id, from: e.from, to: e.to, label: e.label, arrow: e.arrow, basis: e.basis, evidence: [...new Set(e.evidence)] });

const nextId = (prefix: string, items: readonly { id: string }[]) => `${prefix}${Math.max(0, ...items.map((x) => Number(x.id.slice(1)))) + 1}`;
export const nextNodeId = (b: Board): string => nextId("b", b.nodes);
export const nextEdgeId = (b: Board): string => nextId("l", b.edges);

/** Takes a card off the board, with its connections. */
export function withoutNode(board: Board, id: string): Board {
  return { nodes: board.nodes.filter((n) => n.id !== id), edges: board.edges.filter((e) => e.from !== id && e.to !== id) };
}

/** For a timeline entry about to be deleted: its card keeps the entry's words and its connections. */
export function keepingWords(board: Board, entry: TimelineEntry): Board {
  return { ...board, nodes: board.nodes.map((n) => (n.ref.kind === "event" && n.ref.entry === entry.id ? { ...n, ref: { kind: "text", text: entry.text } } : n)) };
}

// ---------- Placing new cards ----------

/** The space a card takes, and the grid new ones are placed on. */
export const CARD_SIZE = { width: 190, height: 84 } as const;
const STEP = { x: 250, y: 130 };
const MARGIN = 20;
const PER_ROW = 4;

/** The first spot on the grid that no card covers, row by row. */
export function freeSpot(board: Board): BoardPosition {
  for (let i = 0; ; i++) {
    const at = { x: MARGIN + (i % PER_ROW) * STEP.x, y: MARGIN + Math.floor(i / PER_ROW) * STEP.y };
    // Past the edge (hundreds of cards): stack them there instead of refusing.
    if (at.y > BOARD_LIMIT) return { x: MARGIN, y: MARGIN };
    if (!board.nodes.some((n) => Math.abs(n.at.x - at.x) < CARD_SIZE.width && Math.abs(n.at.y - at.y) < CARD_SIZE.height)) return at;
  }
}

// ---------- What the board shows ----------

export interface BoardCard {
  node: BoardNode;
  /** What it is, in a word or two ("person", "timeline, confirmed"). */
  what: string;
  entityKind?: EntityKind;
  title: string;
  /** More about a record or an entry: when, where and what it says. */
  detail: string;
}

const KIND_WORDS: Partial<Record<EntityKind, string>> = { character: "person", location: "place", source: "records source" };

/** Every card with the words on it, in the order they were added. */
export function boardCards(board: Board, check: BoardCheck): BoardCard[] {
  const { ctx } = check;
  return board.nodes.map((node) => {
    const { ref } = node;
    if (ref.kind === "entity") {
      const e = ctx.entity(ref.entity);
      return { node, what: e ? (KIND_WORDS[e.kind] ?? e.kind.replace(/_/g, " ")) : "", ...(e ? { entityKind: e.kind } : {}), title: e?.label ?? ref.entity, detail: "" };
    }
    if (ref.kind === "record") {
      const v = check.record(ref.evidence);
      if (!v) return { node, what: "record", title: ref.evidence, detail: "" };
      const when = v.eventTime === undefined ? [] : [ctx.formatTime(v.eventTime)];
      return { node, what: "record", title: ctx.spec(v.category, v.subtype)?.label ?? `${v.category}/${v.subtype}`, detail: [...when, summary(v, ctx)].filter(Boolean).join(" · ") };
    }
    if (ref.kind === "event") {
      const e = check.entries.find((x) => x.id === ref.entry);
      if (!e) return { node, what: "timeline", title: ref.entry, detail: "" };
      const place = e.place === undefined ? [] : [ctx.entity(e.place)?.label ?? e.place];
      return { node, what: `timeline, ${e.lane}`, title: e.text, detail: [ctx.formatTime(e.from), ...place].join(" · ") };
    }
    return { node, what: "your words", title: ref.text, detail: "" };
  });
}
