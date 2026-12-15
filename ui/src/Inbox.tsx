import type { PlayerState, Session } from "../../engine/public";
import { noteText } from "./ActionPanel";
import { labelOf } from "./useSession";

/** Records requests that came back, newest first. "Show" narrows the evidence browser to one. */
export function Inbox({ session, player, onShow }: { session: Session; player: PlayerState; onShow: (label: string, ids: readonly string[]) => void }) {
  const items = [...player.inbox].reverse();
  return (
    <section className="panel">
      <h2>Inbox</h2>
      {items.length === 0 && <p className="muted">Nothing yet.</p>}
      <ul className="inbox">
        {items.map((i) => {
          const label = `${session.actionLabel(i.actionId)}${i.target ? `: ${labelOf(session, i.target)}` : ""}`;
          return (
            <li key={i.seq}>
              <div>
                <span className="time">{session.formatTime(i.at)}</span> {label}
              </div>
              <div className="muted">
                {i.evidence.length} record(s){" "}
                {i.evidence.length > 0 && (
                  <button type="button" className="link" onClick={() => onShow(label, i.evidence)}>
                    Show
                  </button>
                )}
              </div>
              {i.notes.map((n, k) => (
                <div key={k} className="note">
                  {noteText(session, n)}
                </div>
              ))}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
