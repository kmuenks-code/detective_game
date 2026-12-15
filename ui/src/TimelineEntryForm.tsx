import { useState } from "react";
import type { EntityCard, PlayerState, Session, TimelineDraft, TimelineLane } from "../../engine/public";
import { TIMELINE_LANES } from "../../engine/public";
import { LANE_LABELS, type Editing } from "./timelineDraft";
import { labelOf } from "./useSession";

interface Props {
  session: Session;
  player: PlayerState;
  editing: Editing;
  onDone: () => void;
}

/**
 * Writing or editing one timeline entry: the lane (the player's call), when, what happened, where,
 * who and what was involved, the records it rests on, and whether it is another account of an
 * entry already on the timeline. The engine checks only that everything named is known or held.
 */
export function TimelineEntryForm({ session, player, editing, onDone }: Props) {
  const d = editing.draft;
  const [lane, setLane] = useState<TimelineLane>(d.lane);
  const [from, setFrom] = useState(session.formatTime(d.from));
  const [to, setTo] = useState(d.to === undefined ? "" : session.formatTime(d.to));
  const [text, setText] = useState(d.text);
  const [place, setPlace] = useState<string>(d.place ?? "");
  const [entities, setEntities] = useState<string[]>([...(d.entities ?? [])]);
  const [evidence, setEvidence] = useState<string[]>([...(d.evidence ?? [])]);
  const [sameAs, setSameAs] = useState(d.sameAs ?? "");
  const [who, setWho] = useState("");
  const [errors, setErrors] = useState<string[]>([]);

  const cards = player.knownEntities.map((id) => session.entityCard(id)).filter((c): c is EntityCard => c !== undefined);
  const places = cards.filter((c) => c.kind === "location").sort((a, b) => a.label.localeCompare(b.label));
  const involved = cards
    .filter((c) => c.kind !== "location" && c.kind !== "source")
    .filter((c) => entities.includes(c.id) || !who.trim() || c.label.toLowerCase().includes(who.trim().toLowerCase()))
    .sort((a, b) => Number(entities.includes(b.id)) - Number(entities.includes(a.id)) || a.label.localeCompare(b.label));
  const others = player.timeline.filter((e) => e.id !== editing.id);

  const submit = () => {
    const errs: string[] = [];
    const start = session.parseTime(from);
    if (typeof start !== "number") errs.push(`Start: ${start.error}`);
    const end = to.trim() ? session.parseTime(to) : undefined;
    if (end !== undefined && typeof end !== "number") errs.push(`End: ${end.error}`);
    if (errs.length || typeof start !== "number") return setErrors(errs);
    const entry: TimelineDraft = {
      lane,
      from: start,
      ...(typeof end === "number" ? { to: end } : {}),
      text,
      ...(place ? { place } : {}),
      entities,
      evidence,
      ...(sameAs ? { sameAs } : {}),
    };
    const r = editing.id === undefined ? session.addTimelineEntry(entry) : session.editTimelineEntry(editing.id, entry);
    if (!r.ok) return setErrors(r.errors);
    onDone();
  };

  return (
    <form
      className="tl-form"
      aria-label={editing.id === undefined ? "New timeline entry" : `Edit timeline entry ${editing.id}`}
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <h3>{editing.id === undefined ? "New entry" : `Edit entry ${editing.id}`}</h3>
      <div className="filters">
        <label>
          Lane{" "}
          <select value={lane} onChange={(e) => setLane(e.target.value as TimelineLane)}>
            {TIMELINE_LANES.map((l) => (
              <option key={l} value={l}>
                {LANE_LABELS[l]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Start <input className="time" value={from} onChange={(e) => setFrom(e.target.value)} placeholder="D-1 21:00" />
        </label>
        <label>
          End <input className="time" value={to} onChange={(e) => setTo(e.target.value)} placeholder="(a moment)" />
        </label>
        <label>
          Place{" "}
          <select value={place} onChange={(e) => setPlace(e.target.value)}>
            <option value="">—</option>
            {places.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="tl-what">
        What happened <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} />
      </label>

      <fieldset>
        <legend>Who and what</legend>
        <input className="search" aria-label="Find" placeholder="find…" value={who} onChange={(e) => setWho(e.target.value)} />
        <div className="tl-checks">
          {involved.map((c) => (
            <label key={c.id}>
              <input
                type="checkbox"
                checked={entities.includes(c.id)}
                onChange={(e) => setEntities(e.target.checked ? [...entities, c.id] : entities.filter((x) => x !== c.id))}
              />{" "}
              {c.label}
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend>Records ({evidence.length})</legend>
        {evidence.length === 0 ? (
          <p className="muted">None. Add records from a record's detail in Evidence. Only a hypothesis can stand without one.</p>
        ) : (
          <ul className="tl-records">
            {evidence.map((id) => {
              const v = player.evidence[id as keyof typeof player.evidence]?.item;
              return (
                <li key={id}>
                  {v ? (
                    <>
                      <span className="muted">{session.evidenceColumns(v.category, v.subtype)?.label}</span> {labelOf(session, v.source)} · {v.eventTime === undefined ? "" : `${session.formatTime(v.eventTime)} · `}
                      {session.summary(v)}
                    </>
                  ) : (
                    id
                  )}{" "}
                  <button type="button" className="link small" onClick={() => setEvidence(evidence.filter((x) => x !== id))}>
                    remove
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </fieldset>

      {others.length > 0 && (
        <label>
          Same event as{" "}
          <select value={sameAs} onChange={(e) => setSameAs(e.target.value)}>
            <option value="">— (its own event)</option>
            {others.map((e) => (
              <option key={e.id} value={e.id}>
                {session.formatTime(e.from)} · {e.text}
              </option>
            ))}
          </select>
        </label>
      )}

      {errors.map((e) => (
        <div key={e} className="error">
          {e}
        </div>
      ))}
      <div className="tl-form-buttons">
        <button type="submit">{editing.id === undefined ? "Add to timeline" : "Save entry"}</button>
        <button type="button" onClick={onDone}>
          Cancel
        </button>
      </div>
    </form>
  );
}
