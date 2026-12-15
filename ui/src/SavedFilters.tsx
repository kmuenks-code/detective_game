import { useState } from "react";
import type { EvidenceQueryInput, PlayerState, Session } from "../../engine/public";
import { type Filter, fromQuery } from "./filter";

interface Props {
  session: Session;
  player: PlayerState;
  filter: Filter;
  query: EvidenceQueryInput;
  setFilter: (f: Filter) => void;
}

/** Save the current filter under a name; apply or delete saved ones. Saving takes no game time. */
export function SavedFilters({ session, player, filter, query, setFilter }: Props) {
  const [name, setName] = useState("");
  const [pick, setPick] = useState("");
  const [error, setError] = useState<string | null>(null);
  const saved = player.savedQueries;
  const chosen = saved.find((q) => q.id === pick) ?? saved[0];

  const save = () => {
    const r = session.saveQuery(name || (filter.only?.label ?? "Filter"), query);
    if (r.ok) {
      setName("");
      setError(null);
    } else setError(r.errors.join("; "));
  };

  return (
    <div className="filters saved">
      <label>
        Save as <input aria-label="Filter name" value={name} onChange={(e) => setName(e.target.value)} placeholder="name" />
      </label>
      <button type="button" onClick={save}>
        Save filter
      </button>
      {saved.length > 0 && chosen && (
        <>
          <label>
            Saved{" "}
            <select value={chosen.id} onChange={(e) => setPick(e.target.value)}>
              {saved.map((q) => (
                <option key={q.id} value={q.id}>
                  {q.name}
                </option>
              ))}
            </select>
          </label>
          <button type="button" onClick={() => setFilter(fromQuery(chosen.query, session, chosen.name))}>
            Apply
          </button>
          <button type="button" onClick={() => session.deleteQuery(chosen.id)}>
            Delete
          </button>
        </>
      )}
      {error && <span className="error">{error}</span>}
    </div>
  );
}
