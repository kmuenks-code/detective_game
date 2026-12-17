import { memo, useState, type ReactNode } from "react";
import type { Session } from "../../engine/public";
import { ActionPanel } from "./ActionPanel";
import { Board } from "./Board";
import { Debrief } from "./Debrief";
import { EvidenceBrowser } from "./EvidenceBrowser";
import { EMPTY_FILTER, type Filter, pivotOn } from "./filter";
import { Inbox } from "./Inbox";
import { Interviews } from "./Interviews";
import { KnownEntities } from "./KnownEntities";
import { Notebook, writing, type Writing } from "./Notebook";
import { People } from "./People";
import { Report } from "./Report";
import { Timeline } from "./Timeline";
import { draftOf, editing as startEditing, type Editing } from "./timelineDraft";
import { formatDuration, labelOf, usePlayer } from "./useSession";

/** The workspaces in the main area. */
const WORKSPACES = [
  { id: "evidence", label: "Evidence" },
  { id: "timeline", label: "Timeline" },
  { id: "board", label: "Board" },
  { id: "notebook", label: "Notebook" },
  { id: "people", label: "People" },
  { id: "interviews", label: "Interviews" },
  { id: "known", label: "Known" },
  { id: "report", label: "Report" },
] as const;
type Workspace = (typeof WORKSPACES)[number]["id"];

/** One workspace. While hidden it keeps its state but isn't redrawn: a long case has thousands of records to go through. */
const Panel = memo(
  function Panel({ id, shown, children }: { id: Workspace; shown: boolean; children: ReactNode }) {
    return (
      <div role="tabpanel" aria-labelledby={`ws-${id}`} hidden={!shown}>
        {children}
      </div>
    );
  },
  (before, now) => !before.shown && !now.shown,
);

export function GameScreen({ session, onClose, saveFailed = false }: { session: Session; onClose: () => void; saveFailed?: boolean }) {
  const player = usePlayer(session);
  const info = session.caseInfo();
  const [filter, setFilter] = useState<Filter>(EMPTY_FILTER);
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [person, setPerson] = useState<string | null>(null);
  const [card, setCard] = useState<string | null>(null);
  const [page, setPage] = useState<Writing | null>(null);
  // A new game starts with the briefing open. From then on it is as the player leaves it.
  const [isNew] = useState(player.log.length === 0);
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
  const openEntity = (id: string) => (session.entityCard(id)?.kind === "character" ? openPerson(id) : showEvidence(pivotOn(id), null));
  const openEntry = (id: string) => {
    const e = player.timeline.find((x) => x.id === id);
    if (e) editEntry(startEditing(draftOf(e), e.id));
  };
  const showCard = (id: string) => {
    setCard(id);
    setView("board");
  };
  const people = session.people().length;
  const counts: Partial<Record<Workspace, number>> = { timeline: player.timeline.length, board: player.board.nodes.length, notebook: player.notebook.length, people, interviews: player.interviews.length, known: player.knownEntities.length - people, report: player.findings.length };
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

      <Debrief session={session} player={player} onReport={() => setView("report")} />

      <details className="briefing" open={isNew}>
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
          {/* All stay mounted, so switching keeps the browser's sort, grouping and open record. Hidden ones aren't redrawn. */}
          <Panel id="evidence" shown={view === "evidence"}>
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
              onWrite={(id) => {
                setPage(writing({ kind: "question", text: "", evidence: [id] }));
                setView("notebook");
              }}
              onShowCard={showCard}
              onOpenEntry={openEntry}
              onOpenPerson={openPerson}
              onShownTo={() => setView("interviews")}
            />
          </Panel>
          <Panel id="timeline" shown={view === "timeline"}>
            <Timeline
              session={session}
              player={player}
              editing={editing}
              setEditing={setEditing}
              onShowRecords={showRecords}
              onShowCard={showCard}
            />
          </Panel>
          <Panel id="board" shown={view === "board"}>
            <Board session={session} player={player} selected={card} setSelected={setCard} onShowRecords={showRecords} onOpenEntity={openEntity} onOpenEntry={openEntry} />
          </Panel>
          <Panel id="notebook" shown={view === "notebook"}>
            <Notebook session={session} player={player} editing={page} setEditing={setPage} onShowRecords={showRecords} onOpenEntity={openEntity} />
          </Panel>
          <Panel id="people" shown={view === "people"}>
            <People session={session} player={player} selected={person} setSelected={setPerson} onShowRecords={showRecords} onInvolving={(id) => showEvidence(pivotOn(id))} onShowCard={showCard} />
          </Panel>
          <Panel id="interviews" shown={view === "interviews"}>
            <Interviews session={session} player={player} onShowRecords={showRecords} onOpenPerson={openPerson} />
          </Panel>
          <Panel id="known" shown={view === "known"}>
            <KnownEntities session={session} player={player} onRecords={(id) => showEvidence(pivotOn(id))} onShowCard={showCard} />
          </Panel>
          <Panel id="report" shown={view === "report"}>
            <Report session={session} player={player} onShowRecords={showRecords} />
          </Panel>
        </section>
      </div>
    </div>
  );
}
