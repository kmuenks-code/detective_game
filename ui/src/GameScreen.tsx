import { useState } from "react";
import type { Session } from "../../engine/public";
import { ActionPanel } from "./ActionPanel";
import { EvidenceBrowser } from "./EvidenceBrowser";
import { EMPTY_FILTER, type Filter, pivotOn } from "./filter";
import { Inbox } from "./Inbox";
import { Interviews } from "./Interviews";
import { KnownEntities } from "./KnownEntities";
import { People } from "./People";
import { Timeline } from "./Timeline";
import { draftOf, editing as startEditing, type Editing } from "./timelineDraft";
import { formatDuration, labelOf, usePlayer } from "./useSession";

/** The workspaces in the main area. The board and notebook join them in milestone 9. */
const WORKSPACES = [
  { id: "evidence", label: "Evidence" },
  { id: "timeline", label: "Timeline" },
  { id: "people", label: "People" },
  { id: "interviews", label: "Interviews" },
  { id: "known", label: "Known" },
] as const;
type Workspace = (typeof WORKSPACES)[number]["id"];

export function GameScreen({ session, onClose, saveFailed = false }: { session: Session; onClose: () => void; saveFailed?: boolean }) {
  const player = usePlayer(session);
  const info = session.caseInfo();
  const [filter, setFilter] = useState<Filter>(EMPTY_FILTER);
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [person, setPerson] = useState<string | null>(null);
  // Starting an interview, or coming back to one, brings it up.
  const talkingSeq = player.interviews.find((i) => i.endedAt === undefined)?.seq;
  const [view, setView] = useState<Workspace>(talkingSeq === undefined ? "evidence" : "interviews");
  // While rendering, not in an effect: one would run after the first paint, over a tab just clicked.
  const [shownSeq, setShownSeq] = useState(talkingSeq);
  if (talkingSeq !== shownSeq) {
    setShownSeq(talkingSeq);
    if (talkingSeq !== undefined) setView("interviews");
  }
  const openPerson = (id: string) => {
    setPerson(id);
    setView("people");
  };
  const showEvidence = (f: Filter, open?: string | null) => {
    setFilter(f);
    if (open !== undefined) setSelected(open);
    setView("evidence");
  };
  const editEntry = (e: Editing) => {
    setEditing(e);
    setView("timeline");
  };
  const showRecords = (label: string, ids: readonly string[]) => showEvidence({ ...EMPTY_FILTER, only: { label, ids } }, ids.length === 1 ? ids[0]! : null);
  const people = session.people().length;
  const counts: Partial<Record<Workspace, number>> = { timeline: player.timeline.length, people, interviews: player.interviews.length, known: player.knownEntities.length - people };
  const count = (id: Workspace) => (counts[id] === undefined ? "" : ` (${counts[id]})`);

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
        {saveFailed && (
          <div className="error" role="alert">
            Autosave failed: progress isn't being kept
          </div>
        )}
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
                {count(w.id)}
              </button>
            ))}
          </nav>
          {/* All stay mounted, so switching keeps the browser's sort, grouping and open record. */}
          <div role="tabpanel" aria-labelledby="ws-evidence" hidden={view !== "evidence"}>
            <EvidenceBrowser
              session={session}
              player={player}
              filter={filter}
              setFilter={setFilter}
              selected={selected}
              setSelected={setSelected}
              onAddToTimeline={(id) => {
                const draft = session.draftFromRecord(id);
                if (draft) editEntry(startEditing(draft));
              }}
              onOpenEntry={(id) => {
                const e = player.timeline.find((x) => x.id === id);
                if (e) editEntry(startEditing(draftOf(e), e.id));
              }}
              onOpenPerson={openPerson}
              onShownTo={() => setView("interviews")}
            />
          </div>
          <div role="tabpanel" aria-labelledby="ws-timeline" hidden={view !== "timeline"}>
            <Timeline
              session={session}
              player={player}
              editing={editing}
              setEditing={setEditing}
              onShowRecords={showRecords}
            />
          </div>
          <div role="tabpanel" aria-labelledby="ws-people" hidden={view !== "people"}>
            <People session={session} player={player} selected={person} setSelected={setPerson} onShowRecords={showRecords} onInvolving={(id) => showEvidence(pivotOn(id))} />
          </div>
          <div role="tabpanel" aria-labelledby="ws-interviews" hidden={view !== "interviews"}>
            <Interviews session={session} player={player} onShowRecords={showRecords} onOpenPerson={openPerson} />
          </div>
          <div role="tabpanel" aria-labelledby="ws-known" hidden={view !== "known"}>
            <KnownEntities session={session} player={player} onRecords={(id) => showEvidence(pivotOn(id))} />
          </div>
        </section>
      </div>
    </div>
  );
}
