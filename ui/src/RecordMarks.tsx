import { useState } from "react";
import type { PlayerState, Session } from "../../engine/public";
import { Errors } from "./parts";

/** What the player puts on one record: a flag, their own tags and a note. Give it the record's id as `key`. */
export function RecordMarks({ session, player, id }: { session: Session; player: PlayerState; id: string }) {
  const marks = player.evidence[id as keyof typeof player.evidence]!;
  const [notes, setNotes] = useState(marks.notes);
  const [tag, setTag] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const set = (patch: { flagged?: boolean; notes?: string; tags?: string[] }) => {
    const r = session.markRecord(id, { flagged: marks.flagged, notes: marks.notes, tags: marks.tags, ...patch });
    setErrors(r.ok ? [] : r.errors);
    return r.ok;
  };
  return (
    <section className="marks" aria-label="Your marks">
      <div className="filters">
        <button type="button" aria-pressed={marks.flagged} className={marks.flagged ? "flag on" : "flag"} onClick={() => set({ flagged: !marks.flagged })}>
          ⚑ {marks.flagged ? "Flagged" : "Flag"}
        </button>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (tag.trim() && set({ tags: [...marks.tags, tag] })) setTag("");
          }}
        >
          <input aria-label="New tag" list="known-tags" placeholder="add a tag" value={tag} onChange={(e) => setTag(e.target.value)} /> <button type="submit">Add</button>
          <datalist id="known-tags">
            {session.tags().map((t) => (
              <option key={t.tag} value={t.tag} />
            ))}
          </datalist>
        </form>
      </div>
      {marks.tags.length > 0 && (
        <ul className="tags" aria-label="Tags">
          {marks.tags.map((t) => (
            <li key={t} className="chip">
              {t}{" "}
              <button type="button" className="link" aria-label={`Remove tag ${t}`} onClick={() => set({ tags: marks.tags.filter((x) => x !== t) })}>
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      <textarea
        aria-label="Note on this record"
        placeholder="your note"
        rows={2}
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        onBlur={() => {
          if (notes !== marks.notes) set({ notes });
        }}
      />
      <Errors errors={errors} />
    </section>
  );
}
