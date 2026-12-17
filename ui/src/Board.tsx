import { useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { BoardCard, BoardEdge, BoardPosition, BoardRefInput, PlayerState, Session } from "../../engine/public";
import { BOARD_LIMIT, CARD_SIZE } from "../../engine/public";
import { ConnectionForm } from "./ConnectionForm";
import { ConfirmDelete, Errors, Fold, keepForm, knownCards } from "./parts";
import { RecordPicker } from "./RecordPicker";

interface Props {
  session: Session;
  player: PlayerState;
  /** The card picked out (shared, so other workspaces can show one). */
  selected: string | null;
  setSelected: (id: string | null) => void;
  onShowRecords: (label: string, ids: readonly string[]) => void;
  /** Open a person's page, or everything involving a place or thing. */
  onOpenEntity: (id: string) => void;
  onOpenEntry: (entryId: string) => void;
}

/** A connection being drawn (no id yet) or edited. */
interface Linking {
  from: string;
  to: string;
  id?: string;
}

/** How far a pointer must move before a press is a drag, and how far an arrow key moves a card. */
const DRAG_FROM = 4;
const NUDGE = 10;
/** Room kept free right of and below the last card. */
const ROOM = 260;
const clamp = (n: number) => Math.min(BOARD_LIMIT, Math.max(0, Math.round(n)));

/**
 * The player's board (DESIGN §6.6): cards for people, places, things, records, timeline entries and
 * their own words, with the connections they draw. A solid line rests on records, a dashed one is
 * a theory. The board never draws, suggests or judges a connection. Everything the pointer does can
 * also be done with the keyboard: arrow keys move a card, and the lists beside it do the rest.
 */
export function Board({ session, player, selected, setSelected, onShowRecords, onOpenEntity, onOpenEntry }: Props) {
  const { nodes, edges } = player.board;
  const cards = useMemo(() => session.boardCards(), [session, player]);
  const [drag, setDrag] = useState<{ id: string; at: BoardPosition } | null>(null);
  const [theories, setTheories] = useState(true);
  /** The card whose connection is being drawn: the next card picked is its other end. */
  const [from, setFrom] = useState<string | null>(null);
  const [linking, setLinking] = useState<Linking | null>(null);
  const [errors, setErrors] = useState<string[]>([]);

  const at = (id: string): BoardPosition => (drag?.id === id ? drag.at : nodes.find((n) => n.id === id)!.at);
  const titles = new Map(cards.map((c) => [c.node.id as string, c.title]));
  const shown = edges.filter((e) => theories || e.basis === "evidence");
  const current = cards.find((c) => c.node.id === selected);
  const listed = current ? shown.filter((e) => e.from === selected || e.to === selected) : shown;
  const size = (axis: "x" | "y", card: number) => Math.max(0, ...nodes.map((n) => at(n.id)[axis])) + card + ROOM;

  const link = (to: string, start = from) => {
    setFrom(null);
    if (start && start !== to) setLinking({ from: start, to });
  };
  const pick = (id: string) => (from ? link(id) : setSelected(id));
  const add = (ref: BoardRefInput): boolean => {
    const r = session.addToBoard(ref);
    setErrors(r.ok ? [] : r.errors);
    if (r.ok) setSelected(session.player().board.nodes.at(-1)!.id);
    return r.ok;
  };
  const open = ({ node: { ref } }: BoardCard) => {
    if (ref.kind === "entity") onOpenEntity(ref.entity);
    if (ref.kind === "record") onShowRecords("From the board", [ref.evidence]);
    if (ref.kind === "event") onOpenEntry(ref.entry);
  };
  const editing = linking?.id === undefined ? undefined : edges.find((e) => e.id === linking.id);

  return (
    <section className="panel" aria-label="Board">
      <h2>Board</h2>
      <AddCards session={session} player={player} onAdd={add} />
      <Errors errors={errors} />
      <div className="filters">
        <label>
          <input type="checkbox" checked={theories} onChange={(e) => setTheories(e.target.checked)} /> Show theories
        </label>
        {from && titles.has(from) && (
          <span>
            Pick the card to connect “{titles.get(from)}” to.{" "}
            <button type="button" className="link" onClick={() => setFrom(null)}>
              cancel
            </button>
          </span>
        )}
      </div>

      {linking && titles.has(linking.from) && titles.has(linking.to) && (linking.id === undefined || editing) && (
        <ConnectionForm
          key={`${linking.id ?? "new"}-${linking.from}-${linking.to}`}
          session={session}
          titles={titles}
          from={linking.from}
          to={linking.to}
          {...(editing ? { edge: editing } : {})}
          onDone={() => setLinking(null)}
        />
      )}

      {nodes.length === 0 ? (
        <p className="muted">Nothing on the board yet. Add people, places, records and timeline entries from their own pages, or find them above.</p>
      ) : (
        <div className="board-area">
          <div className="board-scroll">
            <div className="board" style={{ width: size("x", CARD_SIZE.width), height: size("y", CARD_SIZE.height) }}>
              <Lines edges={shown} at={at} titles={titles} selected={selected} onPick={(e) => setLinking({ from: e.from, to: e.to, id: e.id })} />
              {cards.map((c) => (
                <Card
                  key={c.node.id}
                  card={c}
                  at={at(c.node.id)}
                  selected={c.node.id === selected}
                  connecting={from !== null}
                  onPick={() => pick(c.node.id)}
                  onDrag={(to) => setDrag({ id: c.node.id, at: to })}
                  onDrop={(to) => {
                    setDrag(null);
                    if (to) session.moveCard(c.node.id, to);
                  }}
                />
              ))}
            </div>
          </div>
          <aside className="board-side">
            {current && (
              <Picked
                key={current.node.id}
                session={session}
                card={current}
                others={cards.filter((c) => c !== current)}
                onOpen={() => open(current)}
                onConnect={() => setFrom(current.node.id)}
                onConnectTo={(id) => link(id, current.node.id)}
                onClose={() => setSelected(null)}
              />
            )}
            <h3>
              {current ? "Its connections" : "Connections"} ({listed.length})
            </h3>
            {listed.length === 0 && <p className="muted">None{theories ? "" : " backed by records"}.</p>}
            <ul className="pivots" aria-label="Connections">
              {listed.map((e) => (
                <li key={e.id} className={`board-link ${e.basis}`}>
                  {titles.get(e.from)} {e.arrow ? "→" : "–"} {titles.get(e.to)}
                  {e.label && <strong>: {e.label}</strong>}
                  <div className="tl-meta">
                    {e.basis === "theory" ? "theory" : "backed by records"}
                    {e.evidence.length > 0 && (
                      <>
                        {" · "}
                        <button type="button" className="link small" onClick={() => onShowRecords(`Board: ${e.label || "a connection"}`, e.evidence)}>
                          {records(e)}
                        </button>
                      </>
                    )}
                    {" · "}
                    <button type="button" className="link small" aria-label={`Edit the connection from ${titles.get(e.from)} to ${titles.get(e.to)}`} onClick={() => setLinking({ from: e.from, to: e.to, id: e.id })}>
                      edit
                    </button>
                    {" · "}
                    <ConfirmDelete onDelete={() => session.disconnect(e.id)} />
                  </div>
                </li>
              ))}
            </ul>
          </aside>
        </div>
      )}
    </section>
  );
}

const records = (e: BoardEdge) => (e.evidence.length === 1 ? "1 record" : `${e.evidence.length} records`);

/** Finds something known or a held record to put on the board, or writes a card. */
function AddCards({ session, player, onAdd }: { session: Session; player: PlayerState; onAdd: (ref: BoardRefInput) => boolean }) {
  const [find, setFind] = useState("");
  const [text, setText] = useState("");
  const want = find.trim().toLowerCase();
  const hits = want ? knownCards(session, player).filter((c) => c.label.toLowerCase().includes(want)) : [];
  return (
    <>
      <div className="filters">
        <input className="search" aria-label="Find someone or something to add" placeholder="add a person, place or thing…" value={find} onChange={(e) => setFind(e.target.value)} onKeyDown={keepForm} />
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim() && onAdd({ kind: "text", text })) setText("");
          }}
        >
          <input className="search" aria-label="A card in your own words" placeholder="or write a card…" value={text} onChange={(e) => setText(e.target.value)} />{" "}
          <button type="submit" disabled={!text.trim()}>
            Add card
          </button>
        </form>
      </div>
      {want && (
        <ul className="board-hits" aria-label="Found to add">
          {hits.slice(0, 12).map((c) => (
            <li key={c.id}>
              <button
                type="button"
                disabled={session.cardFor({ kind: "entity", entity: c.id }) !== undefined}
                onClick={() => {
                  if (onAdd({ kind: "entity", entity: c.id })) setFind("");
                }}
              >
                {c.label}
              </button>
            </li>
          ))}
          {hits.length === 0 && <li className="muted">You know nobody and nothing by that name.</li>}
          {hits.length > 12 && <li className="muted">{hits.length - 12} more: keep typing.</li>}
        </ul>
      )}
      <Fold title="Add a record">
        {() => (
          <RecordPicker
            session={session}
            findLabel="Find a record to add"
            listLabel="Records to add"
            control={(id) => (
              <button type="button" disabled={session.cardFor({ kind: "record", evidence: id }) !== undefined} onClick={() => onAdd({ kind: "record", evidence: id })}>
                Add
              </button>
            )}
          />
        )}
      </Fold>
    </>
  );
}

const ARROWS: Record<string, readonly [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

interface CardProps {
  card: BoardCard;
  at: BoardPosition;
  selected: boolean;
  connecting: boolean;
  onPick: () => void;
  onDrag: (to: BoardPosition) => void;
  /** The card was let go at a new place, or the drag was called off (null). */
  onDrop: (to: BoardPosition | null) => void;
}

function Card({ card, at, selected, connecting, onPick, onDrag, onDrop }: CardProps) {
  const press = useRef<{ x: number; y: number; at: BoardPosition; moved: boolean } | null>(null);
  /** A drag ends in a click too: that one doesn't pick the card. */
  const dragged = useRef(false);
  /** Where arrow keys have moved it so far: kept when the key is let go, so holding one down saves once. */
  const nudged = useRef<BoardPosition | null>(null);
  const settle = () => {
    if (nudged.current) onDrop(nudged.current);
    nudged.current = null;
  };
  const where = (e: PointerEvent, p: { x: number; y: number; at: BoardPosition }) => ({ x: clamp(p.at.x + e.clientX - p.x), y: clamp(p.at.y + e.clientY - p.y) });
  return (
    <button
      type="button"
      className={["board-card", card.node.ref.kind, selected ? "selected" : "", connecting ? "connecting" : ""].filter(Boolean).join(" ")}
      style={{ left: at.x, top: at.y, width: CARD_SIZE.width, height: CARD_SIZE.height }}
      title={[card.title, card.detail].filter(Boolean).join("\n")}
      aria-label={`Card: ${card.title}`}
      aria-pressed={selected}
      onPointerDown={(e) => {
        dragged.current = false;
        if (e.button !== 0) return;
        press.current = { x: e.clientX, y: e.clientY, at, moved: false };
        e.currentTarget.setPointerCapture?.(e.pointerId);
      }}
      onPointerMove={(e) => {
        const p = press.current;
        if (!p) return;
        p.moved ||= Math.abs(e.clientX - p.x) + Math.abs(e.clientY - p.y) >= DRAG_FROM;
        if (p.moved) onDrag(where(e, p));
      }}
      onPointerUp={(e) => {
        const p = press.current;
        press.current = null;
        if (!p?.moved) return;
        dragged.current = true;
        onDrop(where(e, p));
      }}
      onPointerCancel={() => {
        press.current = null;
        onDrop(null);
      }}
      onKeyDown={(e: KeyboardEvent) => {
        const by = ARROWS[e.key];
        if (!by) return;
        e.preventDefault();
        nudged.current = { x: clamp(at.x + by[0] * NUDGE), y: clamp(at.y + by[1] * NUDGE) };
        onDrag(nudged.current);
      }}
      onKeyUp={settle}
      onBlur={settle}
      onClick={() => {
        if (dragged.current) dragged.current = false;
        else onPick();
      }}
    >
      <span className="what">{card.what}</span>
      <span className="title">{card.title}</span>
      {card.detail && <span className="more-detail">{card.detail}</span>}
    </button>
  );
}

interface PickedProps {
  session: Session;
  card: BoardCard;
  others: readonly BoardCard[];
  onOpen: () => void;
  /** Pick the other end on the board. */
  onConnect: () => void;
  onConnectTo: (id: string) => void;
  onClose: () => void;
}

/** The card picked out: what it says in full, and what can be done with it. */
function Picked({ session, card, others, onOpen, onConnect, onConnectTo, onClose }: PickedProps) {
  const { id, ref } = card.node;
  const [text, setText] = useState(ref.kind === "text" ? ref.text : "");
  const openLabel = { entity: card.entityKind === "character" ? "Open page" : "All records", record: "Open record", event: "Open entry" } as const;
  return (
    <div className="board-picked" role="group" aria-label="Picked card">
      <div className="detail-head">
        <strong>{card.title}</strong>
        <button type="button" className="link small" onClick={onClose}>
          done
        </button>
      </div>
      <div className="tl-meta">{[card.what, card.detail].filter(Boolean).join(" · ")}</div>
      {ref.kind === "text" && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            session.rewriteCard(id, text);
          }}
        >
          <textarea aria-label="Words on the card" rows={2} value={text} onChange={(e) => setText(e.target.value)} />
          <button type="submit" disabled={!text.trim() || text.trim() === ref.text}>
            Save words
          </button>
        </form>
      )}
      <div className="tl-form-buttons">
        {ref.kind !== "text" && (
          <button type="button" onClick={onOpen}>
            {openLabel[ref.kind]}
          </button>
        )}
        {others.length > 0 && (
          <button type="button" onClick={onConnect}>
            Connect…
          </button>
        )}
      </div>
      {others.length > 0 && (
        <select aria-label="Connect to" value="" onChange={(e) => e.target.value && onConnectTo(e.target.value)}>
          <option value="">or connect to…</option>
          {[...others]
            .sort((a, b) => a.title.localeCompare(b.title))
            .map((c) => (
              <option key={c.node.id} value={c.node.id}>
                {c.title}
              </option>
            ))}
        </select>
      )}
      <div>
        <ConfirmDelete label="take off the board" sure="take it off, with its connections" onDelete={() => session.removeCard(id)} />
      </div>
    </div>
  );
}

interface Point {
  x: number;
  y: number;
}
const centre = (p: BoardPosition): Point => ({ x: p.x + CARD_SIZE.width / 2, y: p.y + CARD_SIZE.height / 2 });

/** Where the line from the middle of a card towards `out` crosses its edge. */
function edgeOfCard(mid: Point, out: Point): Point {
  const dx = out.x - mid.x;
  const dy = out.y - mid.y;
  const reach = Math.min(dx ? (CARD_SIZE.width / 2 + 4) / Math.abs(dx) : Infinity, dy ? (CARD_SIZE.height / 2 + 4) / Math.abs(dy) : Infinity, 1);
  return { x: mid.x + dx * reach, y: mid.y + dy * reach };
}

/** How far apart several connections between the same two cards bow. */
const BOW = 56;

/** The lines, under the cards, each with its label on it. */
function Lines({ edges, at, titles, selected, onPick }: { edges: readonly BoardEdge[]; at: (id: string) => BoardPosition; titles: ReadonlyMap<string, string>; selected: string | null; onPick: (e: BoardEdge) => void }) {
  const pair = (e: BoardEdge) => [e.from, e.to].sort().join(" ");
  const pairs = new Map<string, string[]>();
  for (const e of edges) pairs.set(pair(e), [...(pairs.get(pair(e)) ?? []), e.id]);
  const lines = edges.map((e) => {
    const a = centre(at(e.from));
    const b = centre(at(e.to));
    const among = pairs.get(pair(e))!;
    // Measured from the same end for every line of the pair, so they don't fall on each other.
    const bow = (among.indexOf(e.id) - (among.length - 1) / 2) * BOW * (e.from < e.to ? 1 : -1);
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const bend = { x: (a.x + b.x) / 2 - ((b.y - a.y) / length) * bow, y: (a.y + b.y) / 2 + ((b.x - a.x) / length) * bow };
    const start = edgeOfCard(a, bend);
    const end = edgeOfCard(b, bend);
    return { e, path: `M ${start.x} ${start.y} Q ${bend.x} ${bend.y} ${end.x} ${end.y}`, label: { x: (start.x + 2 * bend.x + end.x) / 4, y: (start.y + 2 * bend.y + end.y) / 4 } };
  });
  return (
    <>
      <svg className="board-lines" aria-hidden="true">
        <defs>
          {(["evidence", "theory"] as const).map((b) => (
            <marker key={b} id={`arrow-${b}`} className={b} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="11" markerHeight="11" markerUnits="userSpaceOnUse" orient="auto">
              <path d="M 0 0 L 10 5 L 0 10 z" />
            </marker>
          ))}
        </defs>
        {lines.map(({ e, path }) => (
          <path key={e.id} d={path} className={e.from === selected || e.to === selected ? `${e.basis} near` : e.basis} {...(e.arrow ? { markerEnd: `url(#arrow-${e.basis})` } : {})} />
        ))}
      </svg>
      {lines.map(({ e, label }) => (
        <button
          key={e.id}
          type="button"
          className={`board-label ${e.basis}`}
          style={{ left: label.x, top: label.y }}
          title={e.label}
          aria-label={`Connection from ${titles.get(e.from)} to ${titles.get(e.to)}${e.label ? `: ${e.label}` : ""}, ${e.basis === "theory" ? "a theory" : "backed by records"}`}
          onClick={() => onPick(e)}
        >
          {e.label || (e.basis === "theory" ? "theory" : records(e))}
        </button>
      ))}
    </>
  );
}
