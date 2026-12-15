import { useState } from "react";
import type { Session } from "../../engine/public";
import { ActionPanel } from "./ActionPanel";
import { EvidenceBrowser } from "./EvidenceBrowser";
import { EMPTY_FILTER, type Filter, pivotOn } from "./filter";
import { Inbox } from "./Inbox";
import { KnownEntities } from "./KnownEntities";
import { formatDuration, labelOf, usePlayer } from "./useSession";

/** The workspaces in the main area. Timeline and Notebook join them in milestone 6. */
const WORKSPACES = [
  { id: "evidence", label: "Evidence" },
  { id: "known", label: "Known" },
] as const;
type Workspace = (typeof WORKSPACES)[number]["id"];

export function GameScreen({ session, onClose }: { session: Session; onClose: () => void }) {
  const player = usePlayer(session);
  const info = session.caseInfo();
  const [filter, setFilter] = useState<Filter>(EMPTY_FILTER);
  const [view, setView] = useState<Workspace>("evidence");
  const showEvidence = (f: Filter) => {
    setFilter(f);
    setView("evidence");
  };

  return (
    <div className="game">
      <header className="top">
        <div>
          <strong>{info.title}</strong>
          <span className="muted"> {info.id}</span>
        </div>
        <div className="clock" aria-label="Clock">
          {session.formatTime(player.clock)}
        </div>
        <div className="muted">{formatDuration(info.timeLimit - player.clock)} left</div>
        <div className="muted">{player.location ? `at ${labelOf(session, player.location)}` : ""}</div>
        <button type="button" onClick={onClose}>
          Close case
        </button>
      </header>

      {player.ended && (
        <div className="ended" role="status">
          Case closed at {session.formatTime(player.ended.at)}: {player.ended.label}
        </div>
      )}

      <details className="briefing">
        <summary>Briefing</summary>
        <p>{info.briefing}</p>
      </details>

      <div className="columns">
        <aside className="left">
          <ActionPanel session={session} player={player} />
          <Inbox session={session} player={player} onShow={(label, ids) => showEvidence({ ...EMPTY_FILTER, only: { label, ids } })} />
        </aside>
        <section className="main">
          <nav className="workspace-tabs" role="tablist" aria-label="Workspaces">
            {WORKSPACES.map((w) => (
              <button
                key={w.id}
                type="button"
                role="tab"
                id={`ws-${w.id}`}
                aria-selected={w.id === view}
                className={w.id === view ? "workspace-tab active" : "workspace-tab"}
                onClick={() => setView(w.id)}
              >
                {w.label}
                {w.id === "known" ? ` (${player.knownEntities.length})` : ""}
              </button>
            ))}
          </nav>
          {/* Both stay mounted, so switching keeps the browser's sort, grouping and open record. */}
          <div role="tabpanel" aria-labelledby="ws-evidence" hidden={view !== "evidence"}>
            <EvidenceBrowser session={session} player={player} filter={filter} setFilter={setFilter} />
          </div>
          <div role="tabpanel" aria-labelledby="ws-known" hidden={view !== "known"}>
            <KnownEntities session={session} player={player} onRecords={(id) => showEvidence(pivotOn(id))} />
          </div>
        </section>
      </div>
    </div>
  );
}
