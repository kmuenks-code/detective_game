import { useState, type ReactNode } from "react";
import type { Session } from "../../engine/public";
import { labelOf } from "./useSession";

/** How many records the list offers at once. */
const LIMIT = 8;

/** A record in one line: when, where from, and what it says. */
export function recordLine(session: Session, id: string): string {
  const { evidence } = session.player();
  const v = evidence[id as keyof typeof evidence]?.item;
  if (!v) return id;
  return [v.eventTime === undefined ? "" : session.formatTime(v.eventTime), labelOf(session, v.source), session.summary(v)].filter(Boolean).join(" · ");
}

/** Finds records the player holds, newest first, with a button for each (`control`). */
export function RecordPicker({ session, findLabel, listLabel, control }: { session: Session; findLabel: string; listLabel: string; control: (id: string) => ReactNode }) {
  const [find, setFind] = useState("");
  const rows = session.query({ ...(find.trim() ? { text: find.trim() } : {}), sort: { key: "@time", dir: -1 } }).rows;
  const { evidence } = session.player();
  return (
    <>
      <input aria-label={findLabel} placeholder="find a record…" value={find} onChange={(e) => setFind(e.target.value)} onKeyDown={(e) => e.key === "Enter" && e.preventDefault()} />
      {rows.length === 0 ? (
        <p className="muted">{find.trim() ? "No records match." : "You have no records yet."}</p>
      ) : (
        <ul className="to-show" aria-label={listLabel}>
          {rows.slice(0, LIMIT).map((r) => {
            const v = evidence[r.id as keyof typeof evidence]!.item;
            return (
              <li key={r.id}>
                {control(r.id)} <span className="muted">{session.evidenceColumns(v.category, v.subtype)?.label}</span> {recordLine(session, r.id)}
              </li>
            );
          })}
        </ul>
      )}
      {rows.length > LIMIT && <p className="muted">{rows.length - LIMIT} more: search to narrow them down.</p>}
    </>
  );
}
