import { useMemo } from "react";
import type { PlayerState, Session } from "../../engine/public";

/**
 * How the case came out (DESIGN §6.7): the ending, what the report was worth as a whole, how much
 * it left out, and hints at what could have gone better. Each finding's grade is on it in the
 * Report tab. It never says what was true, or why a finding isn't supported.
 */
export function Debrief({ session, player, onReport }: { session: Session; player: PlayerState; onReport: () => void }) {
  // Grading goes through every record cited: once per change is enough.
  const d = useMemo(() => (player.ended ? session.debrief() : undefined), [session, player]);
  if (!d) return null;
  const { report } = d;
  const supported = report?.findings.filter((f) => f.grade === "supported").length ?? 0;
  const closed = { event: "Case closed", clock: "Time ran out", filed: "Case closed" }[d.by];
  return (
    <section className="ended" role="status" aria-label="Debrief">
      <p>
        <strong>
          {closed} at {session.formatTime(d.at)}.
        </strong>{" "}
        {d.ending}
      </p>
      {!report && session.reportDesk() && (
        <p>
          {d.ending === undefined ? "What you can still show decides how this ends. " : "The case is over, but the report isn't in. "}
          <button type="button" className="link" onClick={onReport}>
            Finish your report and file it
          </button>
        </p>
      )}
      {report && (
        <>
          <p>{report.overall}</p>
          <p>
            {report.findings.length === 0 ? "Your report made no findings." : `${supported} of ${report.findings.length} finding${report.findings.length === 1 ? "" : "s"} supported.`}{" "}
            {report.missing === 0 ? "Nothing important was left out." : `${report.missing} important matter${report.missing === 1 ? " isn't" : "s aren't"} in it.`}{" "}
            {report.findings.length > 0 && (
              <button type="button" className="link" onClick={onReport}>
                See the grades
              </button>
            )}
          </p>
          {report.hints.length > 0 && (
            <>
              <h3>What could have gone better</h3>
              <ul aria-label="Hints">
                {report.hints.map((h) => (
                  <li key={h}>{h}</li>
                ))}
              </ul>
            </>
          )}
          <p className="muted">Filed at {session.formatTime(report.filedAt)}. You can still look through everything you gathered.</p>
        </>
      )}
    </section>
  );
}
