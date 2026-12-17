import { useState } from "react";
import type { EntityCard, PlayerState, Session } from "../../engine/public";
import { BoardButton, EntityNote } from "./parts";

const KIND_LABELS: Record<string, string> = {
  location: "Places",
  organization: "Organizations",
  vehicle: "Vehicles",
  source: "Records sources",
};

/** An attribute name as words: `plateState` → "plate state". */
const attrLabel = (name: string) => name.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();

/** The places, things and sources the player knows about (people have their own tab), grouped by kind, with each entity's public attributes, a link to every record involving it, and the player's notes on it. */
export function KnownEntities({ session, player, onRecords, onShowCard }: { session: Session; player: PlayerState; onRecords: (id: string) => void; onShowCard: (cardId: string) => void }) {
  const cards = player.knownEntities.map((id) => session.entityCard(id)).filter((c): c is EntityCard => c !== undefined && c.kind !== "character");
  const kinds = [...new Set(cards.map((c) => c.kind))].sort();
  return (
    <section className="panel">
      <h2>Known</h2>
      {kinds.map((k) => (
        <details key={k} open={k !== "location"}>
          <summary>
            {KIND_LABELS[k] ?? k.replace(/_/g, " ")} ({cards.filter((c) => c.kind === k).length})
          </summary>
          <ul className="known">
            {cards
              .filter((c) => c.kind === k)
              .sort((a, b) => a.label.localeCompare(b.label))
              .map((c) => (
                <li key={c.id}>
                  {c.label}{" "}
                  <button type="button" className="link small" aria-label={`Records involving ${c.label}`} onClick={() => onRecords(c.id)}>
                    records
                  </button>{" "}
                  <BoardButton session={session} to={{ kind: "entity", entity: c.id }} onShowCard={onShowCard} small about={c.label} />{" "}
                  <ThingNote session={session} player={player} id={c.id} label={c.label} />
                  {Object.entries(c.attrs)
                    .filter(([name]) => name !== "name")
                    .map(([name, v]) => (
                      <div key={name} className="attr">
                        {attrLabel(name)}: {String(v).replace(/_/g, " ")}
                      </div>
                    ))}
                </li>
              ))}
          </ul>
        </details>
      ))}
    </section>
  );
}

/** The note on one item: shown as text, and opened in a box to write. */
function ThingNote({ session, player, id, label }: { session: Session; player: PlayerState; id: string; label: string }) {
  const [open, setOpen] = useState(false);
  const text = player.entityNotes[id as keyof typeof player.entityNotes];
  return (
    <>
      <button type="button" className="link small" aria-label={`${open ? "Close the note" : text ? "Edit the note" : "Write a note"} on ${label}`} onClick={() => setOpen(!open)}>
        {open ? "done" : text ? "edit note" : "note"}
      </button>
      {open ? <EntityNote session={session} player={player} id={id} /> : text && <div className="written">{text}</div>}
    </>
  );
}
