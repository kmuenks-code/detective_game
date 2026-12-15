import { useMemo, useState } from "react";
import { openCase, type LoadError, type Session } from "../../engine/public";
import { listCases } from "./caseFiles";
import { GameScreen } from "./GameScreen";

/** Case picker, then one game screen. */
export function App() {
  const cases = useMemo(() => listCases(), []);
  const [session, setSession] = useState<Session | null>(null);
  const [errors, setErrors] = useState<LoadError[]>([]);
  const [opening, setOpening] = useState<string | null>(null);

  if (session) return <GameScreen session={session} onClose={() => setSession(null)} />;

  const open = (id: string) => {
    const entry = cases.find((c) => c.id === id);
    if (!entry) return;
    setOpening(id);
    // Let the "Opening…" state paint before the bake blocks the main thread.
    setTimeout(() => {
      const r = openCase(entry.files);
      setOpening(null);
      if (r.ok) {
        setErrors([]);
        setSession(r.session);
      } else setErrors(r.errors);
    }, 0);
  };

  return (
    <main className="picker">
      <h1>The Missing</h1>
      <p className="muted">Choose a case.</p>
      <ul className="case-list">
        {cases.map((c) => (
          <li key={c.id}>
            <button type="button" onClick={() => open(c.id)} disabled={opening !== null}>
              {c.title}
            </button>
            <span className="muted"> {c.id}</span>
            {opening === c.id && <span className="muted"> Opening…</span>}
          </li>
        ))}
      </ul>
      {errors.length > 0 && (
        <section className="errors" role="alert">
          <h2>This case doesn't load</h2>
          <ul>
            {errors.map((e, i) => (
              <li key={i}>
                <code>
                  {e.file}
                  {e.path ? `: ${e.path}` : ""}
                </code>{" "}
                {e.message}
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
