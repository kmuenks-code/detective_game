import { useState } from "react";
import type { PersonPage, PlayerState, Session } from "../../engine/public";
import { BoardButton, EntityNote } from "./parts";

interface Props {
  session: Session;
  player: PlayerState;
  selected: string | null;
  setSelected: (id: string) => void;
  /** Show records in the evidence browser; one record opens. */
  onShowRecords: (label: string, ids: readonly string[]) => void;
  /** Everything involving this person. */
  onInvolving: (id: string) => void;
  /** Show a card on the board. */
  onShowCard: (cardId: string) => void;
}

/**
 * Everyone the player knows of, and a page for one of them: what the player's own records say,
 * field by field, each value linked to the records behind it. Every page has the same fields. A
 * blank one is just blank: the page doesn't say how to fill it.
 */
export function People({ session, player, selected, setSelected, onShowRecords, onInvolving, onShowCard }: Props) {
  const [find, setFind] = useState("");
  const people = session.people();
  const want = find.trim().toLowerCase();
  const shown = people.filter((p) => !want || p.label.toLowerCase().includes(want));
  const page = session.personPage(selected ?? people[0]?.id ?? "");

  return (
    <section className="panel">
      <h2>People</h2>
      {!page ? (
        <p className="muted">You don't know of anyone yet.</p>
      ) : (
        <div className="people">
          <div className="people-list">
            <input aria-label="Find a person" placeholder="Find a person" value={find} onChange={(e) => setFind(e.target.value)} />
            <ul aria-label="Known people">
              {shown.map((p) => (
                <li key={p.id}>
                  <button type="button" className={p.id === page.id ? "person-pick active" : "person-pick"} aria-pressed={p.id === page.id} onClick={() => setSelected(p.id)}>
                    {p.label}
                  </button>
                </li>
              ))}
            </ul>
            {shown.length === 0 && <p className="muted">Nobody by that name.</p>}
          </div>
          <Page key={page.id} session={session} player={player} page={page} onShowRecords={onShowRecords} onInvolving={onInvolving} onShowCard={onShowCard} />
        </div>
      )}
    </section>
  );
}

function Page({ session, player, page, onShowRecords, onInvolving, onShowCard }: { page: PersonPage } & Pick<Props, "session" | "player" | "onShowRecords" | "onInvolving" | "onShowCard">) {
  const custody = player.custody.find((c) => c.who === page.id);
  return (
    <article className="person-page" aria-label={page.label}>
      <div className="detail-head">
        <h2>{page.label}</h2>
        <div>
          <BoardButton session={session} to={{ kind: "entity", entity: page.id }} onShowCard={onShowCard} small about={page.label} />{" "}
          <button type="button" className="link small" onClick={() => onInvolving(page.id)}>
            all records
          </button>
        </div>
      </div>
      {custody && <p className="custody">In custody since {session.formatTime(custody.at)}</p>}
      {page.sections.map((s) => (
        <section key={s.id} aria-label={s.label}>
          <h3>{s.label}</h3>
          <dl>
            {s.fields.map((f) => (
              <div key={f.id}>
                <dt>{f.label}</dt>
                <dd>
                  {f.values.map((v) => (
                    <div key={v.text}>
                      {v.text}{" "}
                      <button
                        type="button"
                        className="link small"
                        aria-label={`Source of ${f.label.toLowerCase()}: ${v.text}`}
                        onClick={() => onShowRecords(`${page.label}: ${f.label.toLowerCase()}`, v.evidence)}
                      >
                        {sourceLabel(session, player, v.evidence)}
                      </button>
                    </div>
                  ))}
                  {f.nothingOnFileAt !== undefined && <span className="muted">Nothing on file (checked {session.formatTime(f.nothingOnFileAt)})</span>}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
      <h3>Your notes</h3>
      <EntityNote session={session} player={player} id={page.id} />
    </article>
  );
}

/** The kinds of record a value came from: "Driver's license", or "Driver's license, Missing-person report". */
function sourceLabel(session: Session, player: PlayerState, ids: readonly string[]): string {
  const kinds = ids.flatMap((id) => {
    const v = player.evidence[id as keyof typeof player.evidence]?.item;
    return v ? [session.evidenceColumns(v.category, v.subtype)?.label ?? v.category] : [];
  });
  return [...new Set(kinds)].join(", ");
}
