import { useState } from "react";
import type { EvidenceQueryInput, Session } from "../../engine/public";

interface Props {
  session: Session;
  query: EvidenceQueryInput;
  groupKey: string;
  /** What the grouped column is called ("Plate"). */
  label: string;
  onPick: (label: string, ids: readonly string[]) => void;
}

/**
 * The current results grouped by one column: each value, how many records show it, from which
 * sources, first and last seen. Sorted by value; the player may sort by count. Picking a group
 * narrows the browser to its records.
 */
export function GroupTable({ session, query, groupKey, label, onPick }: Props) {
  const [byCount, setByCount] = useState(false);
  const groups = session.groupBy(query, groupKey);
  const sorted = byCount ? [...groups].sort((a, b) => b.count - a.count || 0) : groups;
  return (
    <table className="records groups">
      <thead>
        <tr>
          <th onClick={() => setByCount(false)} aria-sort={byCount ? "none" : "ascending"}>
            {label}
            {byCount ? "" : " ▲"}
          </th>
          <th onClick={() => setByCount(true)} aria-sort={byCount ? "descending" : "none"}>
            Records{byCount ? " ▼" : ""}
          </th>
          <th>Sources</th>
          <th>First</th>
          <th>Last</th>
        </tr>
      </thead>
      <tbody>
        {sorted.map((g) => (
          <tr key={g.value} onClick={() => onPick(`${label}: ${g.value}`, g.ids)}>
            <td>{g.value}</td>
            <td>{g.count}</td>
            <td>
              {g.sources.length} ({g.sources.join(", ")})
            </td>
            <td>{g.first === undefined ? "—" : session.formatTime(g.first)}</td>
            <td>{g.last === undefined ? "—" : session.formatTime(g.last)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
