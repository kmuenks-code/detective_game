import { useMemo, useState } from "react";
import type { Finding, FindingDraft, PlayerState, ReportDesk, Session } from "../../engine/public";
import { CitedChecks, FindingForm } from "./FindingForm";
import { ConfirmDelete, Errors } from "./parts";
import { recordLine } from "./RecordPicker";
import { formatDuration } from "./useSession";

interface Writing {
  id?: string;
  draft: FindingDraft;
  key: number;
}

const draftOf = ({ sentence, answers, reasoning, evidence, against, checks, inReport }: Finding): FindingDraft => ({ sentence, answers, reasoning, evidence, against, checks, inReport });

interface Props {
  session: Session;
  player: PlayerState;
  onShowRecords: (label: string, ids: readonly string[]) => void;
}

/**
 * The player's findings and their report (DESIGN §6.7). A finding is a theory until the player puts
 * it in the report; filing the report closes the case. Once filed, each finding shows its grade,
 * and nothing can be changed.
 */
export function Report({ session, player, onShowRecords }: Props) {
  const [editing, setEditing] = useState<Writing | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const filed = player.filedAt !== undefined;
  const grades = useMemo(() => new Map(filed ? session.debrief()?.report?.findings.map((f) => [f.id, f.grade]) : []), [session, filed]);
  const desk = session.reportDesk();
  if (!desk) return null;
  const write = (draft: FindingDraft, id?: string) => setEditing({ draft, key: (editing?.key ?? 0) + 1, ...(id === undefined ? {} : { id }) });
  const run = (r: { ok: boolean; errors?: string[] }) => setErrors(r.ok ? [] : (r.errors ?? []));
  const list = (findings: readonly Finding[]) =>
    findings.map((f) => (
      <article key={f.id} className="finding" aria-label={session.findingText(f)}>
        <div className="finding-text">
          {session.findingText(f)}
          {grades.has(f.id) && <span className={`grade ${grades.get(f.id)}`}>{grades.get(f.id)}</span>}
        </div>
        {f.reasoning && <div className="written">{f.reasoning}</div>}
        <Cited session={session} title="Shown by" ids={f.evidence} onShow={() => onShowRecords("Report: what shows it", f.evidence)} />
        <CitedChecks session={session} seqs={f.checks} />
        <Cited session={session} title="Against it" ids={f.against} onShow={() => onShowRecords("Report: what speaks against it", f.against)} />
        {f.evidence.length + f.checks.length === 0 && <p className="muted">Nothing cited: it counts as unproven.</p>}
        {!filed && (
          <div className="finding-links">
            <button type="button" className="link small" onClick={() => run(session.editFinding(f.id, { ...draftOf(f), inReport: !f.inReport }))}>
              {f.inReport ? "take out of the report" : "put in the report"}
            </button>{" "}
            <button type="button" className="link small" onClick={() => write(draftOf(f), f.id)}>
              edit
            </button>{" "}
            <ConfirmDelete onDelete={() => run(session.deleteFinding(f.id))} />
          </div>
        )}
      </article>
    ));
  const inReport = player.findings.filter((f) => f.inReport);
  const theories = player.findings.filter((f) => !f.inReport);
  return (
    <section className="panel report">
      <h2>Report</h2>
      {desk.questions.length > 0 && (
        <section aria-label="What the report has to answer">
          <h3>What the report has to answer</h3>
          <ul>
            {desk.questions.map((q) => (
              <li key={q}>{q}</li>
            ))}
          </ul>
        </section>
      )}
      {!filed && (
        <button type="button" onClick={() => write({ sentence: "", answers: {} })}>
          New finding
        </button>
      )}
      {editing && !filed && <FindingForm key={editing.key} session={session} player={player} desk={desk} draft={editing.draft} {...(editing.id === undefined ? {} : { id: editing.id })} onDone={() => setEditing(null)} />}
      <Errors errors={errors} />
      <section aria-label="In the report">
        <h3>
          In the report ({inReport.length}
          {filed ? "" : ` of at most ${desk.maxFindings}`})
        </h3>
        {inReport.length === 0 && <p className="muted">{filed ? "You filed an empty report." : "Nothing yet. Write a finding and put it in the report."}</p>}
        {list(inReport)}
      </section>
      <section aria-label="Theories">
        <h3>Theories ({theories.length})</h3>
        {theories.length === 0 && <p className="muted">{filed ? "None." : "Findings you aren't ready to stand behind. Only you see them."}</p>}
        {list(theories)}
      </section>
      {!filed && <Filing session={session} player={player} desk={desk} writing={editing !== null} theories={theories.length} />}
    </section>
  );
}

function Cited({ session, title, ids, onShow }: { session: Session; title: string; ids: readonly string[]; onShow: () => void }) {
  if (ids.length === 0) return null;
  return (
    <div>
      <button type="button" className="link small" onClick={onShow}>
        {title} ({ids.length})
      </button>
      <ul className="tl-records">
        {ids.map((id) => (
          <li key={id}>{recordLine(session, id)}</li>
        ))}
      </ul>
    </div>
  );
}

/** Filing is final, so it asks once more and says what it does. */
function Filing({ session, player, desk, writing, theories }: { session: Session; player: PlayerState; desk: ReportDesk; writing: boolean; theories: number }) {
  const [asking, setAsking] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const findings = player.findings.filter((f) => f.inReport);
  const unproven = findings.filter((f) => f.evidence.length + f.checks.length === 0).length;
  const thin = findings.filter((f) => {
    const n = f.evidence.length + f.checks.length;
    return n > 0 && n < (desk.sentences.find((s) => s.id === f.sentence)?.records ?? 1);
  }).length;
  const left = session.caseInfo().timeLimit - player.clock;
  if (!asking) {
    return (
      <p>
        <button type="button" disabled={writing} onClick={() => setAsking(true)}>
          File the report…
        </button>{" "}
        {writing && <span className="muted">Save or cancel the finding you are writing first.</span>}
      </p>
    );
  }
  return (
    <div className="message filing" role="alertdialog" aria-label="File the report">
      <p>
        <strong>Filing is final.</strong> The report says {findings.length === 0 ? "nothing" : findings.length === 1 ? "one thing" : `${findings.length} things`}.
        {theories > 0 && ` Your ${theories === 1 ? "theory stays" : `${theories} theories stay`} out of it.`}
        {unproven > 0 && ` ${unproven === 1 ? "One finding cites" : `${unproven} findings cite`} nothing.`}
        {thin > 0 && ` ${thin === 1 ? "One finding cites" : `${thin} findings cite`} fewer records than it takes.`}
      </p>
      {!player.ended && <p>You stop investigating, and nobody takes over. The {formatDuration(left)} left pass without you, and whatever was going to happen happens. Requests still on their way won't reach you.</p>}
      <Errors errors={errors} />
      <button
        type="button"
        onClick={() => {
          const r = session.fileReport();
          if (!r.ok) setErrors(r.errors);
        }}
      >
        File it
      </button>{" "}
      <button type="button" onClick={() => setAsking(false)}>
        Not yet
      </button>
    </div>
  );
}
