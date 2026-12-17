import { useEffect, useMemo, useState } from "react";
import { openCase, type LoadError, type Session } from "../../engine/public";
import { listCases } from "./caseFiles";
import { GameScreen } from "./GameScreen";
import { autosaver, discardSave, listSaves, readSave, type SaveInfo } from "./saves";

const STAGES = { closed: "closed, no report filed yet", filed: "report filed" } as const;

/**
 * Case picker, then one game screen. Each case autosaves to the browser on every change; the
 * picker offers to resume a saved game or start over.
 */
export function App() {
  const cases = useMemo(() => listCases(), []);
  const [session, setSession] = useState<Session | null>(null);
  const [errors, setErrors] = useState<{ caseId: string; fromSave: boolean; list: LoadError[] } | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const [confirmNew, setConfirmNew] = useState<string | null>(null);
  const [saveFailed, setSaveFailed] = useState(false);
  const [saves, setSaves] = useState<ReadonlyMap<string, SaveInfo>>(new Map());

  useEffect(() => {
    if (!session) return;
    const id = session.caseInfo().id;
    const write = autosaver(
      id,
      () => {
        const { clock, ended, filedAt } = session.player();
        const stage = filedAt !== undefined ? { stage: "filed" as const } : ended ? { stage: "closed" as const } : {};
        return { blob: session.save(), info: { clock: session.formatTime(clock), savedAt: new Date().toISOString(), ...stage } };
      },
      (ok) => setSaveFailed(!ok),
    );
    write();
    return session.subscribe(write);
  }, [session]);

  useEffect(() => {
    if (session) return;
    let current = true;
    void listSaves().then((found) => current && setSaves(found));
    return () => {
      current = false;
    };
  }, [session, errors]);

  if (session) return <GameScreen session={session} onClose={() => setSession(null)} saveFailed={saveFailed} />;

  /** Opens a case: its saved game if there is one, unless starting over. */
  const open = (id: string, startOver: boolean) => {
    const entry = cases.find((c) => c.id === id);
    if (!entry) return;
    setOpening(id);
    setConfirmNew(null);
    // Let the "Opening…" state paint before the bake blocks the main thread.
    setTimeout(async () => {
      const save = startOver ? undefined : await readSave(id);
      const r = openCase(entry.files, save ? { save } : {});
      setOpening(null);
      if (r.ok) {
        setErrors(null);
        setSession(r.session);
      } else setErrors({ caseId: id, fromSave: save !== undefined, list: r.errors });
    }, 0);
  };

  return (
    <main className="picker">
      <h1>The Missing</h1>
      <p className="muted">Choose a case.</p>
      <ul className="case-list">
        {cases.map((c) => {
          const saved = saves.get(c.id);
          return (
            <li key={c.id}>
              <button type="button" onClick={() => open(c.id, false)} disabled={opening !== null}>
                {c.title}
              </button>
              <span className="muted"> {c.id}</span>
              {saved && (
                <>
                  <span className="muted"> · {saved.stage ? STAGES[saved.stage] : "in progress"}{saved.clock ? `, ${saved.clock}` : ""} </span>
                  {confirmNew === c.id ? (
                    <span className="confirm">
                      Start over? Your saved game will be replaced.{" "}
                      <button type="button" onClick={() => open(c.id, true)} disabled={opening !== null}>
                        Start over
                      </button>{" "}
                      <button type="button" onClick={() => setConfirmNew(null)}>
                        Cancel
                      </button>
                    </span>
                  ) : (
                    <button type="button" className="link small" onClick={() => setConfirmNew(c.id)} disabled={opening !== null}>
                      start over
                    </button>
                  )}
                </>
              )}
              {opening === c.id && <span className="muted"> Opening…</span>}
            </li>
          );
        })}
      </ul>
      {errors && (
        <section className="errors" role="alert">
          <h2>{errors.fromSave ? "The saved game can't be continued" : "This case doesn't load"}</h2>
          <ul>
            {errors.list.map((e, i) => (
              <li key={i}>
                <code>
                  {e.file}
                  {e.path ? `: ${e.path}` : ""}
                </code>{" "}
                {e.message}
              </li>
            ))}
          </ul>
          {errors.fromSave && (
            <button
              type="button"
              onClick={() => {
                void discardSave(errors.caseId).then(() => setErrors(null));
              }}
            >
              Discard the save
            </button>
          )}
        </section>
      )}
    </main>
  );
}
