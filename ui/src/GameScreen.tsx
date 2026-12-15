import { useState } from "react";
import type { Session } from "../../engine/public";
import { ActionPanel } from "./ActionPanel";
import { EvidenceBrowser } from "./EvidenceBrowser";
import { EMPTY_FILTER, type Filter, pivotOn } from "./filter";
import { Inbox } from "./Inbox";
import { KnownEntities } from "./KnownEntities";
import { formatDuration, labelOf, usePlayer } from "./useSession";

export function GameScreen({ session, onClose }: { session: Session; onClose: () => void }) {
  const player = usePlayer(session);
  const info = session.caseInfo();
  const [filter, setFilter] = useState<Filter>(EMPTY_FILTER);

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
          <Inbox session={session} player={player} onShow={(label, ids) => setFilter({ ...EMPTY_FILTER, only: { label, ids } })} />
          <KnownEntities session={session} player={player} onRecords={(id) => setFilter(pivotOn(id))} />
        </aside>
        <section className="main">
          <EvidenceBrowser session={session} player={player} filter={filter} setFilter={setFilter} />
        </section>
      </div>
    </div>
  );
}
