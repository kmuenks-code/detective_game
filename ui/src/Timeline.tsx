import { useMemo, useState } from "react";
import type { EntityCard, PlayerState, Session, TimelineCard, TimelineLane } from "../../engine/public";
import { DEFAULT_GAP_MINUTES, TIMELINE_LANES } from "../../engine/public";
import { TimelineEntryForm } from "./TimelineEntryForm";
import { editing as startEditing, draftOf, LANE_LABELS, type Editing } from "./timelineDraft";
import { formatDuration, labelOf } from "./useSession";

interface Props {
  session: Session;
  player: PlayerState;
  editing: Editing | null;
  setEditing: (e: Editing | null) => void;
  onShowRecords: (label: string, ids: readonly string[]) => void;
}

/**
 * The player's timeline (DESIGN §6.6): time runs down the page, one column per lane, one row per
 * start time. A row also lists the entries still going on then, so overlaps (and two entries that
 * put the same person in two places) sit side by side; stretches with nothing on them show as gaps. Everything here is the player's own work: the lane
 * is their call, and a conflict only means two of their entries disagree.
 */
export function Timeline({ session, player, editing, setEditing, onShowRecords }: Props) {
  const [focus, setFocus] = useState("");
  const [gap, setGap] = useState(String(DEFAULT_GAP_MINUTES));
  const [lanes, setLanes] = useState<TimelineLane[]>([...TIMELINE_LANES]);
  const [confirming, setConfirming] = useState<string | null>(null);

  const gapMinutes = Number.parseInt(gap, 10);
  const view = useMemo(
    () => session.timeline({ ...(focus ? { focus } : {}), lanes, ...(Number.isFinite(gapMinutes) && gapMinutes > 0 ? { gapMinutes } : {}) }),
    [session, player, focus, lanes, gapMinutes],
  );
  const byId = new Map(player.timeline.map((e) => [e.id, e]));
  const known = player.knownEntities
    .map((id) => session.entityCard(id))
    .filter((c): c is EntityCard => c !== undefined && c.kind !== "source")
    .sort((a, b) => a.label.localeCompare(b.label));
  const t = (x: number) => session.formatTime(x);
  const span = (from: number, to: number) => (to === from ? t(from) : `${t(from)} – ${t(to)}`);

  const card = (c: TimelineCard, rowFrom: number) => {
    const e = c.entry;
    const end = e.to ?? e.from;
    return (
      <article key={e.id} className={c.conflicts.length ? "tl-card conflict" : "tl-card"} aria-label={`Entry ${e.id}`}>
        <div className="tl-text">
          {c.conflicts.length > 0 && (
            <span className="warn" aria-label="conflict">
              ⚠{" "}
            </span>
          )}
          {e.text}
        </div>
        <div className="tl-meta">
          {(e.from !== rowFrom || end !== e.from) && <span>{span(e.from, end)} </span>}
          {e.place && <span>· at {labelOf(session, e.place)} </span>}
          {e.entities.length > 0 && <span>· {e.entities.map((id) => labelOf(session, id)).join(", ")}</span>}
        </div>
        {c.group !== undefined && (
          <div className="tl-meta tl-group">{c.offset ? `another account, ${formatDuration(c.offset)} after the earliest` : "earliest account of this event"}</div>
        )}
        {c.conflicts.length > 0 && (
          <div className="tl-conflict">
            Conflicts with:{" "}
            {c.conflicts.map((id) => {
              const o = byId.get(id);
              return o ? `${o.text} (${o.place ? labelOf(session, o.place) : "?"}, ${t(o.from)})` : id;
            }).join("; ")}
          </div>
        )}
        <div className="tl-actions">
          {e.evidence.length > 0 && (
            <button type="button" className="link small" onClick={() => onShowRecords(`Timeline: ${e.text}`, e.evidence)}>
              {e.evidence.length === 1 ? "1 record" : `${e.evidence.length} records`}
            </button>
          )}
          <button type="button" className="link small" onClick={() => setEditing(startEditing(draftOf(e), e.id))}>
            edit
          </button>
          {confirming === e.id ? (
            <>
              <button
                type="button"
                className="link small danger"
                onClick={() => {
                  session.deleteTimelineEntry(e.id);
                  setConfirming(null);
                }}
              >
                delete it
              </button>
              <button type="button" className="link small" onClick={() => setConfirming(null)}>
                keep
              </button>
            </>
          ) : (
            <button type="button" className="link small" onClick={() => setConfirming(e.id)}>
              delete
            </button>
          )}
        </div>
      </article>
    );
  };

  return (
    <section className="panel timeline" aria-label="Timeline">
      <h2>Timeline</h2>
      <div className="filters">
        <label>
          Focus{" "}
          <select value={focus} onChange={(e) => setFocus(e.target.value)}>
            <option value="">everything</option>
            {known.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Gaps over <input className="minutes" aria-label="Gap minutes" value={gap} onChange={(e) => setGap(e.target.value)} /> min
        </label>
        {TIMELINE_LANES.map((l) => (
          <label key={l}>
            <input type="checkbox" checked={lanes.includes(l)} onChange={(e) => setLanes(e.target.checked ? TIMELINE_LANES.filter((x) => x === l || lanes.includes(x)) : lanes.filter((x) => x !== l))} /> {LANE_LABELS[l]}
          </label>
        ))}
        <button type="button" onClick={() => setEditing(startEditing({ lane: "hypothesis", from: player.clock, text: "" }))}>
          New entry
        </button>
      </div>

      {editing && <TimelineEntryForm key={editing.key} session={session} player={player} editing={editing} onDone={() => setEditing(null)} />}

      {player.timeline.length === 0 ? (
        <p className="muted">No entries yet. Open a record in Evidence and add it to the timeline, or write a hypothesis.</p>
      ) : (
        <>
          <p className="muted" aria-live="polite">
            {view.shown} of {view.total} entries{view.conflicts.length ? ` · ${view.conflicts.length === 1 ? "1 conflict" : `${view.conflicts.length} conflicts`}` : ""}
          </p>
          <table className="timeline-grid">
            <thead>
              <tr>
                <th>Time</th>
                {lanes.map((l) => (
                  <th key={l}>{LANE_LABELS[l]}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {view.rows.map((r) =>
                r.kind === "gap" ? (
                  <tr key={`gap-${r.from}`} className="tl-gap">
                    <td colSpan={lanes.length + 1}>
                      No entries for {formatDuration(r.minutes)}
                      {focus ? ` involving ${labelOf(session, focus)}` : ""}
                    </td>
                  </tr>
                ) : (
                  <tr key={`row-${r.cards[0]!.entry.id}`}>
                    <td className="time">{span(r.from, r.to)}</td>
                    {lanes.map((l) => (
                      <td key={l}>
                        {r.ongoing
                          .filter((c) => c.entry.lane === l)
                          .map((c) => (
                            <div key={c.entry.id} className={c.conflicts.some((id) => r.cards.some((x) => x.entry.id === id)) ? "tl-ongoing conflict" : "tl-ongoing"}>
                              still going on: {c.entry.text} <span className="muted">(until {t(c.entry.to ?? c.entry.from)})</span>
                            </div>
                          ))}
                        {r.cards.filter((c) => c.entry.lane === l).map((c) => card(c, r.from))}
                      </td>
                    ))}
                  </tr>
                ),
              )}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}
