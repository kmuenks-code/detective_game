import type { PlayerState, Session } from "../../engine/public";
import { noteText } from "./ActionPanel";
import { labelOf } from "./useSession";

/** Requests that came back and calls to the tip line, newest first. "Show" narrows the evidence browser to one. */
export function Inbox({ session, player, onShow }: { session: Session; player: PlayerState; onShow: (label: string, ids: readonly string[]) => void }) {
  const items = [...player.inbox].reverse();
  return (
    <section className="panel">
      <h2>Inbox</h2>
      {player.pendingRequests.length > 0 && (
        <ul className="inbox" aria-label="Waiting">
          {player.pendingRequests.map((r) => (
            <li key={r.seq} className="muted">
              {session.actionLabel(r.actionId)}
              {r.target ? `: ${labelOf(session, r.target)}` : ""}. {r.stage === "authorization" ? "Decision" : "Result"} due at {session.formatTime(r.readyAt)}.
            </li>
          ))}
        </ul>
      )}
      {items.length === 0 && <p className="muted">Nothing yet.</p>}
      <ul className="inbox">
        {items.map((i, at) => {
          if (i.kind === "tip") {
            const tip = player.evidence[i.evidence[0]!]!.item;
            const text = (key: string) => session.cellText(tip, session.columnsOf(tip).find((c) => c.key === key)!);
            return (
              <li key={player.inbox.length - at} className="tip">
                <div>
                  <span className="time">{session.formatTime(i.at)}</span> Tip from {tip.data["name"] ? `${text("name")}, ` : "a caller who gave no name, "}
                  {tip.data["from"] ? text("from") : "number withheld"}
                </div>
                <div>“{text("tip")}”</div>
                <button type="button" className="link" onClick={() => onShow(`Tip, ${session.formatTime(i.at)}`, i.evidence)}>
                  Show
                </button>
              </li>
            );
          }
          const label = `${session.actionLabel(i.actionId)}${i.target ? `: ${labelOf(session, i.target)}` : ""}`;
          return (
            <li key={player.inbox.length - at}>
              <div>
                <span className="time">{session.formatTime(i.at)}</span> {label}
              </div>
              {!i.notes.some((n) => n.code === "denied" || (n.code === "granted" && (n.readyAt !== undefined || n.standing))) && <div className="muted">
                {i.evidence.length} record(s){" "}
                {i.evidence.length > 0 && (
                  <button type="button" className="link" onClick={() => onShow(label, i.evidence)}>
                    Show
                  </button>
                )}
              </div>}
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
