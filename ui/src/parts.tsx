import { useState, type ReactNode } from "react";
import type { BoardRefInput, EntityCard, Match, PlayerState, Session } from "../../engine/public";
import { recordLine } from "./RecordPicker";
import { labelOf } from "./useSession";

/** Small pieces the workspaces share. */

/** For a search box inside a form: Enter searches, it doesn't send the form. */
export const keepForm = (e: { key: string; preventDefault: () => void }) => {
  if (e.key === "Enter") e.preventDefault();
};

/** Everything the player knows, by name. */
export function knownCards(session: Session, player: PlayerState): EntityCard[] {
  return player.knownEntities
    .map((id) => session.entityCard(id))
    .filter((c): c is EntityCard => c !== undefined)
    .sort((a, b) => a.label.localeCompare(b.label));
}

const VIA: Record<Match["via"], string> = { source: "source", person: "person", place: "place", named: "named", plate: "plate", phone: "phone number", account: "account digits", name: "same name" };

/** How a record involves something, in words ("plate (partly read)"). Never whether it matters. */
export const matchWords = (matches: readonly Match[]): string => matches.map((m) => (m.partial ? `${VIA[m.via]} (partly read)` : VIA[m.via])).join(", ");

/** A folded part, built only once it is opened: a list of records takes time in a long case. */
export function Fold({ title, children }: { title: string; children: () => ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>{title}</summary>
      {open && children()}
    </details>
  );
}

export function Errors({ errors }: { errors: readonly string[] }) {
  return errors.map((e) => (
    <div key={e} className="error" role="alert">
      {e}
    </div>
  ));
}

/** A delete link that asks once more. */
export function ConfirmDelete({ onDelete, label = "delete", sure = "delete it" }: { onDelete: () => void; label?: string; sure?: string }) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <button type="button" className="link small" onClick={() => setAsking(true)}>
        {label}
      </button>
    );
  }
  return (
    <>
      <button type="button" className="link small danger" onClick={onDelete}>
        {sure}
      </button>{" "}
      <button type="button" className="link small" onClick={() => setAsking(false)}>
        keep
      </button>
    </>
  );
}

/** Ticks known people and things. Those ticked come first; the rest narrow as the player types. */
export function EntityChecks({ legend, cards, picked, setPicked }: { legend: string; cards: readonly EntityCard[]; picked: readonly string[]; setPicked: (ids: string[]) => void }) {
  const [find, setFind] = useState("");
  const want = find.trim().toLowerCase();
  const shown = cards
    .filter((c) => picked.includes(c.id) || !want || c.label.toLowerCase().includes(want))
    .sort((a, b) => Number(picked.includes(b.id)) - Number(picked.includes(a.id)) || a.label.localeCompare(b.label));
  return (
    <fieldset>
      <legend>{legend}</legend>
      <input className="search" aria-label="Find" placeholder="find…" value={find} onChange={(e) => setFind(e.target.value)} onKeyDown={keepForm} />
      <div className="tl-checks">
        {shown.map((c) => (
          <label key={c.id}>
            <input type="checkbox" checked={picked.includes(c.id)} onChange={(e) => setPicked(e.target.checked ? [...picked, c.id] : picked.filter((x) => x !== c.id))} /> {c.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** The records something rests on, each with a way to take it off. */
export function CitedRecords({ session, ids, setIds, empty }: { session: Session; ids: readonly string[]; setIds: (ids: string[]) => void; empty: string }) {
  const { evidence } = session.player();
  if (ids.length === 0) return <p className="muted">{empty}</p>;
  return (
    <ul className="tl-records" aria-label="Records cited">
      {ids.map((id) => {
        const v = evidence[id as keyof typeof evidence]?.item;
        return (
          <li key={id}>
            {v && <span className="muted">{session.evidenceColumns(v.category, v.subtype)?.label}</span>} {recordLine(session, id)}{" "}
            <button type="button" className="link small" onClick={() => setIds(ids.filter((x) => x !== id))}>
              remove
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** Puts something on the board, or goes to its card if it is there. */
export function BoardButton({ session, to, onShowCard, small = false, about }: { session: Session; to: BoardRefInput; onShowCard: (id: string) => void; small?: boolean; about?: string }) {
  const [errors, setErrors] = useState<string[]>([]);
  const card = session.cardFor(to);
  const className = small ? "link small" : undefined;
  if (card) {
    return (
      <button type="button" className={small ? "link small" : "link"} aria-label={about && `Show ${about} on the board`} onClick={() => onShowCard(card.id)}>
        on the board
      </button>
    );
  }
  return (
    <>
      <button
        type="button"
        className={className}
        aria-label={about && `Add ${about} to the board`}
        onClick={() => {
          const r = session.addToBoard(to);
          setErrors(r.ok ? [] : r.errors);
        }}
      >
        {small ? "add to board" : "Add to board"}
      </button>
      <Errors errors={errors} />
    </>
  );
}

/** The player's notes on someone or something, kept when they leave the box. */
export function EntityNote({ session, player, id }: { session: Session; player: PlayerState; id: string }) {
  const saved = player.entityNotes[id as keyof typeof player.entityNotes] ?? "";
  const [notes, setNotes] = useState(saved);
  const [errors, setErrors] = useState<string[]>([]);
  return (
    <>
      <textarea
        aria-label={`Notes on ${labelOf(session, id)}`}
        rows={4}
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        onBlur={() => {
          if (notes === saved) return;
          const r = session.setNote(id, notes);
          setErrors(r.ok ? [] : r.errors);
        }}
      />
      <Errors errors={errors} />
    </>
  );
}
