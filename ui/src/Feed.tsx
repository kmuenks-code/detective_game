import type { EvidenceView, Session } from "../../engine/public";
import { labelOf } from "./useSession";

const STATUS: Record<string, string> = { connections: "Shown to connections only", deleted: "Deleted" };
const words = (v: unknown): string | null => (typeof v === "string" ? v : null);

/** Posts as their platform would show them: the wording, the photo (in words) and what was shared or answered. */
export function Feed({ session, posts, selected, onSelect }: { session: Session; posts: readonly EvidenceView[]; selected: string | null; onSelect: (id: string | null) => void }) {
  return (
    <ul className="feed" aria-label="Posts">
      {posts.map((v) => {
        const d = v.data;
        const [text, photo, sharedFrom, replyTo, place] = [words(d["text"]), words(d["photo"]), words(d["sharedFrom"]), words(d["replyTo"]), words(d["place"])];
        const status = STATUS[String(d["state"])];
        return (
          <li key={v.id} className={v.id === selected ? "post selected" : "post"}>
            <button type="button" className="link" aria-label={`Open the post of ${v.eventTime === undefined ? "an unknown time" : session.formatTime(v.eventTime)}`} onClick={() => onSelect(v.id === selected ? null : v.id)}>
              <strong>{words(d["postedAs"])}</strong> {labelOf(session, String(d["account"]))}
            </button>{" "}
            <span className="muted">
              {v.eventTime === undefined ? "" : session.formatTime(v.eventTime)}
              {place ? ` · at ${labelOf(session, place)}` : ""}
            </span>
            {replyTo && (
              <blockquote>
                <div className="muted">In reply to {replyTo}</div>
                {words(d["replyToText"])}
              </blockquote>
            )}
            {text && <p>{text}</p>}
            {photo && <p className="photo">Photo: {photo}</p>}
            {sharedFrom && (
              <blockquote>
                <div className="muted">Shared from {sharedFrom}</div>
                {words(d["sharedText"])}
              </blockquote>
            )}
            {status && (
              <div className="note">
                {status}
                {typeof d["deletedAt"] === "number" ? ` ${session.formatTime(d["deletedAt"])}` : ""}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
