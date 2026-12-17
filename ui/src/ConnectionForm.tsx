import { useMemo, useState } from "react";
import type { BoardBasis, BoardEdge, ConnectionDraft, Session } from "../../engine/public";
import { CitedRecords, Errors, Fold, matchWords } from "./parts";
import { RecordPicker, recordLine } from "./RecordPicker";

interface Props {
  session: Session;
  titles: ReadonlyMap<string, string>;
  from: string;
  to: string;
  /** The connection being edited, if it exists already. */
  edge?: BoardEdge;
  onDone: () => void;
}

/** How many of the records that involve both are listed. */
const LIMIT = 50;

/**
 * Drawing or editing one connection: what connects the two, which way it points, whether it rests
 * on records or is a theory, and the records cited. The records the player already holds that
 * involve both are listed in time order, with how each one matched; the player decides what they show.
 */
export function ConnectionForm({ session, titles, from, to, edge, onDone }: Props) {
  const [ends, setEnds] = useState({ from, to });
  const [label, setLabel] = useState(edge?.label ?? "");
  const [arrow, setArrow] = useState(edge?.arrow ?? false);
  const [basis, setBasis] = useState<BoardBasis>(edge?.basis ?? "theory");
  const [evidence, setEvidence] = useState<string[]>([...(edge?.evidence ?? [])]);
  const [errors, setErrors] = useState<string[]>([]);
  const shared = useMemo(() => session.recordsFor(from, to), [session, from, to]);
  const cite = (id: string, on: boolean) => setEvidence(on ? [...evidence, id] : evidence.filter((x) => x !== id));
  return (
    <form
      className="tl-form"
      aria-label={edge ? "Edit connection" : "New connection"}
      onSubmit={(e) => {
        e.preventDefault();
        const draft: ConnectionDraft = { ...ends, label, arrow, basis, evidence };
        const r = edge ? session.editConnection(edge.id, draft) : session.connect(draft);
        if (r.ok) onDone();
        else setErrors(r.errors);
      }}
    >
      <h3>
        {titles.get(ends.from)} {arrow ? "→" : "–"} {titles.get(ends.to)}
      </h3>
      <div className="filters">
        <label>
          Connection <input className="search" autoFocus value={label} onChange={(e) => setLabel(e.target.value)} placeholder="owns, paid, saw…" />
        </label>
        <label>
          <input type="checkbox" checked={arrow} onChange={(e) => setArrow(e.target.checked)} /> Arrow
        </label>
        {arrow && (
          <button type="button" onClick={() => setEnds({ from: ends.to, to: ends.from })}>
            Turn around
          </button>
        )}
        <label>
          <input type="radio" name="basis" checked={basis === "evidence"} onChange={() => setBasis("evidence")} /> Backed by records
        </label>
        <label>
          <input type="radio" name="basis" checked={basis === "theory"} onChange={() => setBasis("theory")} /> Theory
        </label>
      </div>
      <fieldset>
        <legend>Records cited ({evidence.length})</legend>
        <CitedRecords session={session} ids={evidence} setIds={setEvidence} empty="None. Only a theory can stand without one." />
        {shared.length > 0 && (
          <>
            <h4>Records you hold that involve both ({shared.length})</h4>
            <ul className="shared-records" aria-label="Records that involve both">
              {shared.slice(0, LIMIT).map((r) => (
                <li key={r.id}>
                  <label>
                    <input type="checkbox" checked={evidence.includes(r.id)} onChange={(e) => cite(r.id, e.target.checked)} /> {recordLine(session, r.id)}
                    {r.matches.length > 0 && <span className="muted"> ({matchWords(r.matches)})</span>}
                  </label>
                </li>
              ))}
            </ul>
            {shared.length > LIMIT && <p className="muted">{shared.length - LIMIT} more: search for them below.</p>}
          </>
        )}
        <Fold title="Cite another record">
          {() => (
            <RecordPicker
              session={session}
              findLabel="Find a record to cite"
              listLabel="Records to cite"
              control={(id) => (
                <button type="button" disabled={evidence.includes(id)} onClick={() => cite(id, true)}>
                  Cite
                </button>
              )}
            />
          )}
        </Fold>
      </fieldset>
      <Errors errors={errors} />
      <div className="tl-form-buttons">
        <button type="submit">{edge ? "Save connection" : "Connect"}</button>
        <button type="button" onClick={onDone}>
          Cancel
        </button>
      </div>
    </form>
  );
}
