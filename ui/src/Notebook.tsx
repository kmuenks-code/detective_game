import { useState } from "react";
import type { NotebookDraft, NotebookEntry, PlayerState, Session } from "../../engine/public";
import { CitedRecords, ConfirmDelete, EntityChecks, Errors, Fold, knownCards } from "./parts";
import { RecordPicker, recordLine } from "./RecordPicker";
import { labelOf } from "./useSession";

/** An entry being written: new (no id) or an edit of an existing one. `key` makes each one start fresh. */
export interface Writing {
  id?: string;
  draft: NotebookDraft;
  key: number;
}
let counter = 0;
export const writing = (draft: NotebookDraft, id?: string): Writing => ({ draft, key: ++counter, ...(id === undefined ? {} : { id }) });

const draftOf = ({ kind, text, entities, evidence, answer }: NotebookEntry): NotebookDraft => ({ kind, text, entities, evidence, ...(answer === undefined ? {} : { answer }) });

interface Props {
  session: Session;
  player: PlayerState;
  editing: Writing | null;
  setEditing: (w: Writing | null) => void;
  onShowRecords: (label: string, ids: readonly string[]) => void;
  /** Open what an entry is about: a person's page, or everything involving a place or thing. */
  onOpenEntity: (id: string) => void;
}

/**
 * The player's notebook (DESIGN §6.6): questions still open, answered ones, free notes, the records
 * they marked and their notes on people and things, with one search over all of it. All of it is
 * the player's own writing: nothing here is prompted, checked or graded.
 */
export function Notebook({ session, player, editing, setEditing, onShowRecords, onOpenEntity }: Props) {
  const [find, setFind] = useState("");
  const book = session.notebook(find);
  const questions = book.entries.filter((e) => e.kind === "question");
  const lists = [
    { title: "Open questions", entries: questions.filter((e) => e.answer === undefined), empty: "No open questions." },
    { title: "Answered", entries: questions.filter((e) => e.answer !== undefined), empty: "" },
    { title: "Notes", entries: book.entries.filter((e) => e.kind === "note"), empty: "No notes." },
  ];
  return (
    <section className="panel notebook">
      <h2>Notebook</h2>
      <div className="filters">
        <input className="search" aria-label="Search the notebook" placeholder="search the notebook…" value={find} onChange={(e) => setFind(e.target.value)} />
        <button type="button" onClick={() => setEditing(writing({ kind: "question", text: "" }))}>
          New question
        </button>
        <button type="button" onClick={() => setEditing(writing({ kind: "note", text: "" }))}>
          New note
        </button>
      </div>
      {editing && <EntryForm key={editing.key} session={session} player={player} editing={editing} onDone={() => setEditing(null)} />}

      {lists.map(({ title, entries, empty }) =>
        entries.length === 0 && !empty ? null : (
          <section key={title} aria-label={title}>
            <h3>
              {title} ({entries.length})
            </h3>
            {entries.length === 0 && <p className="muted">{find.trim() ? "None match." : empty}</p>}
            {entries.map((e) => (
              <Entry key={e.id} session={session} entry={e} onEdit={() => setEditing(writing(draftOf(e), e.id))} onShowRecords={onShowRecords} onOpenEntity={onOpenEntity} />
            ))}
          </section>
        ),
      )}

      <section aria-label="Marked records">
        <h3>Marked records ({book.marked.length})</h3>
        {book.marked.length === 0 && <p className="muted">{find.trim() ? "None match." : "Records you flag, tag or write a note on are listed here."}</p>}
        <ul className="pivots">
          {book.marked.map((id) => {
            const e = player.evidence[id as keyof typeof player.evidence]!;
            return (
              <li key={id} className="marked">
                <span className={e.flagged ? "flag on" : "flag off"} aria-label={e.flagged ? "flagged" : undefined}>
                  {e.flagged ? "⚑" : ""}
                </span>
                <div>
                  <button type="button" className="link" onClick={() => onShowRecords("Notebook: marked record", [id])}>
                    {session.evidenceColumns(e.item.category, e.item.subtype)?.label}
                  </button>{" "}
                  {recordLine(session, id)}
                  {e.tags.map((t) => (
                    <span key={t} className="chip">
                      {t}
                    </span>
                  ))}
                  {e.notes && <div className="written">{e.notes}</div>}
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      {book.about.length > 0 && (
        <section aria-label="Notes on people and things">
          <h3>Notes on people and things ({book.about.length})</h3>
          <ul className="pivots">
            {book.about.map((n) => (
              <li key={n.id}>
                <button type="button" className="link" onClick={() => onOpenEntity(n.id)}>
                  {n.label}
                </button>
                <div className="written">{n.text}</div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </section>
  );
}

function Entry({ session, entry: e, onEdit, onShowRecords, onOpenEntity }: { session: Session; entry: NotebookEntry; onEdit: () => void } & Pick<Props, "onShowRecords" | "onOpenEntity">) {
  const [answer, setAnswer] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const { answer: _old, ...open } = draftOf(e);
  void _old;
  const save = (draft: NotebookDraft) => {
    const r = session.editNotebookEntry(e.id, draft);
    setErrors(r.ok ? [] : r.errors);
    if (r.ok) setAnswer(null);
  };
  return (
    <article className="tl-card" aria-label={`Notebook entry ${e.id}`}>
      <div className="written">{e.text}</div>
      {e.answer !== undefined && <div className="written answer">{e.answer}</div>}
      <div className="tl-meta">
        {session.formatTime(e.at)}
        {e.entities.map((id) => (
          <span key={id}>
            {" · "}
            <button type="button" className="link small" onClick={() => onOpenEntity(id)}>
              {labelOf(session, id)}
            </button>
          </span>
        ))}
        {e.evidence.length > 0 && (
          <>
            {" · "}
            <button type="button" className="link small" onClick={() => onShowRecords(`Notebook: ${e.text}`, e.evidence)}>
              {e.evidence.length === 1 ? "1 record" : `${e.evidence.length} records`}
            </button>
          </>
        )}
      </div>
      {answer !== null && (
        <form
          onSubmit={(x) => {
            x.preventDefault();
            if (answer.trim()) save({ ...open, answer });
          }}
        >
          <textarea aria-label="Answer" rows={2} autoFocus value={answer} onChange={(x) => setAnswer(x.target.value)} />
          <div className="tl-form-buttons">
            <button type="submit" disabled={!answer.trim()}>
              Save answer
            </button>
            <button type="button" onClick={() => setAnswer(null)}>
              Cancel
            </button>
          </div>
        </form>
      )}
      <Errors errors={errors} />
      <div className="tl-actions">
        {e.kind === "question" && e.answer === undefined && answer === null && (
          <button type="button" className="link small" onClick={() => setAnswer("")}>
            answer
          </button>
        )}
        {e.answer !== undefined && <ConfirmDelete label="reopen" sure="reopen, dropping the answer" onDelete={() => save(open)} />}
        <button type="button" className="link small" onClick={onEdit}>
          edit
        </button>
        <ConfirmDelete onDelete={() => session.deleteNotebookEntry(e.id)} />
      </div>
    </article>
  );
}

function EntryForm({ session, player, editing, onDone }: { session: Session; player: PlayerState; editing: Writing; onDone: () => void }) {
  const d = editing.draft;
  const [text, setText] = useState(d.text);
  const [answer, setAnswer] = useState(d.answer ?? "");
  const [entities, setEntities] = useState<string[]>([...(d.entities ?? [])]);
  const [evidence, setEvidence] = useState<string[]>([...(d.evidence ?? [])]);
  const [errors, setErrors] = useState<string[]>([]);
  const title = editing.id === undefined ? `New ${d.kind}` : `Edit ${d.kind}`;
  return (
    <form
      className="tl-form"
      aria-label={title}
      onSubmit={(e) => {
        e.preventDefault();
        const entry: NotebookDraft = { kind: d.kind, text, entities, evidence, ...(answer.trim() ? { answer } : {}) };
        const r = editing.id === undefined ? session.addNotebookEntry(entry) : session.editNotebookEntry(editing.id, entry);
        if (r.ok) onDone();
        else setErrors(r.errors);
      }}
    >
      <h3>{title}</h3>
      <label className="tl-what">
        {d.kind === "question" ? "Question" : "Note"} <textarea rows={3} autoFocus value={text} onChange={(e) => setText(e.target.value)} />
      </label>
      {d.answer !== undefined && (
        <label className="tl-what">
          Answer <textarea rows={2} value={answer} onChange={(e) => setAnswer(e.target.value)} />
        </label>
      )}
      <EntityChecks legend="About" cards={knownCards(session, player)} picked={entities} setPicked={setEntities} />
      <fieldset>
        <legend>Records ({evidence.length})</legend>
        <CitedRecords session={session} ids={evidence} setIds={setEvidence} empty="None linked." />
        <Fold title="Link a record">
          {() => (
            <RecordPicker
              session={session}
              findLabel="Find a record to link"
              listLabel="Records to link"
              control={(id) => (
                <button type="button" disabled={evidence.includes(id)} onClick={() => setEvidence([...evidence, id])}>
                  Link
                </button>
              )}
            />
          )}
        </Fold>
      </fieldset>
      <Errors errors={errors} />
      <div className="tl-form-buttons">
        <button type="submit" disabled={!text.trim()}>
          Save
        </button>
        <button type="button" onClick={onDone}>
          Cancel
        </button>
      </div>
    </form>
  );
}
