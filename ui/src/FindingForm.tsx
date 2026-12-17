import { useState, type ReactNode } from "react";
import type { Answer, FindingDraft, PlayerState, ReportDesk, ReportSentence, SentenceBlank, Session } from "../../engine/public";
import { CitedRecords, EntityChecks, Errors, Fold, keepForm, knownCards } from "./parts";
import { RecordPicker } from "./RecordPicker";
import { formatDuration } from "./useSession";

/** How many of the player's checks are listed at once. */
const LIMIT = 8;

interface Props {
  session: Session;
  player: PlayerState;
  desk: ReportDesk;
  /** The finding being edited, if it exists already. */
  id?: string;
  draft: FindingDraft;
  onDone: () => void;
}

/** What a sentence takes to stand up, in words. */
export const takes = (s: ReportSentence): string =>
  [
    s.records === 1 ? "Cite at least one record that shows this." : `Cite at least ${s.records} records, and at least one that shows this.`,
    `Records that only point to it (a car going by, a call nobody heard) are enough together if they are of ${s.pointerKinds} different kinds.`,
    ...(s.testimonyAlone ? [] : ["They can't all be somebody's word (a statement or a tip)."]),
  ].join(" ");

/**
 * Writing or editing one finding: a sentence from the shared list, what fills its blanks, the
 * player's reasoning, and the records and checks it rests on. The engine checks only that it is
 * complete and names what the player knows; whether it is right comes out once the report is filed.
 */
export function FindingForm({ session, player, desk, id, draft, onDone }: Props) {
  const [sentence, setSentence] = useState<string>(draft.sentence);
  const s = desk.sentences.find((x) => x.id === sentence);
  const [answers, setAnswers] = useState<Record<string, Answer>>({ ...draft.answers });
  const [times, setTimes] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(draft.answers).flatMap(([k, v]) => (typeof v === "number" ? [[k, session.formatTime(v)]] : []))));
  const [reasoning, setReasoning] = useState(draft.reasoning ?? "");
  const [evidence, setEvidence] = useState<string[]>([...(draft.evidence ?? [])]);
  const [against, setAgainst] = useState<string[]>([...(draft.against ?? [])]);
  const [checks, setChecks] = useState<number[]>([...(draft.checks ?? [])]);
  const [inReport, setInReport] = useState(draft.inReport ?? false);
  const [errors, setErrors] = useState<string[]>([]);
  const cited = evidence.length + checks.length;
  const full = cited >= desk.maxCitations;

  /** The filled blanks of the sentence chosen now, with typed times read. */
  const filled = (): { answers: Record<string, Answer>; problems: string[] } => {
    const out: Record<string, Answer> = {};
    const problems: string[] = [];
    for (const b of s?.blanks ?? []) {
      if (b.type === "time") {
        const typed = times[b.key]?.trim();
        const t = typed ? session.parseTime(typed) : undefined;
        if (typeof t === "number") out[b.key] = t;
        else if (t) problems.push(`${b.label}: ${t.error}`);
      } else if (answers[b.key] !== undefined) out[b.key] = answers[b.key]!;
    }
    return { answers: out, problems };
  };
  const now = filled();
  const set = (key: string, v: Answer | undefined) =>
    setAnswers((before) => ({ ...Object.fromEntries(Object.entries(before).filter(([k]) => k !== key)), ...(v === undefined ? {} : { [key]: v }) }));

  return (
    <form
      className="tl-form"
      aria-label={id === undefined ? "New finding" : "Edit finding"}
      onSubmit={(e) => {
        e.preventDefault();
        if (now.problems.length) return setErrors(now.problems);
        const finding: FindingDraft = { sentence, answers: now.answers, reasoning, evidence: evidence as never, against: against as never, checks, inReport };
        const r = id === undefined ? session.addFinding(finding) : session.editFinding(id, finding);
        if (r.ok) onDone();
        else setErrors(r.errors);
      }}
    >
      <h3>{id === undefined ? "New finding" : "Edit finding"}</h3>
      <label>
        What it says{" "}
        <select
          value={sentence}
          autoFocus
          onChange={(e) => {
            // Another sentence asks for other things: what doesn't fit it is dropped.
            const next = desk.sentences.find((x) => x.id === e.target.value);
            setAnswers((before) => Object.fromEntries(Object.entries(before).filter(([k, v]) => next?.blanks.some((b) => b.key === k && fits(session, b, v)))));
            setSentence(e.target.value);
          }}
        >
          <option value="">Choose a sentence…</option>
          {desk.sentences.map((x) => (
            <option key={x.id} value={x.id}>
              {x.label}
            </option>
          ))}
        </select>
      </label>
      {s && (
        <>
          <p className="finding-text">{session.findingText({ sentence, answers: now.answers })}</p>
          <div className="filters blanks">
            {s.blanks.map((b) => (
              <Blank key={`${s.id}.${b.key}`} session={session} player={player} desk={desk} blank={b} value={answers[b.key]} typed={times[b.key] ?? ""} onType={(v) => setTimes({ ...times, [b.key]: v })} onSet={(v) => set(b.key, v)} />
            ))}
          </div>
          <p className="muted">{takes(s)}</p>
          <label className="tl-what">
            Your reasoning <textarea value={reasoning} onChange={(e) => setReasoning(e.target.value)} rows={3} placeholder="Why you think so. For yourself: it isn't graded." />
          </label>
          <fieldset>
            <legend>
              What shows it ({cited} of at most {desk.maxCitations})
            </legend>
            <CitedRecords session={session} ids={evidence} setIds={setEvidence} empty={checks.length ? "No records." : "Nothing yet. A finding without records counts as unproven."} />
            <CitedChecks session={session} seqs={checks} setSeqs={setChecks} />
            <Fold title="Cite a record">
              {() => <RecordPicker session={session} findLabel="Find a record that shows it" listLabel="Records that could show it" control={(r) => <CiteButton done={evidence.includes(r)} disabled={full || against.includes(r)} onCite={() => setEvidence([...evidence, r])} />} />}
            </Fold>
            <Fold title="Cite a check that found nothing">
              {() => <CheckPicker session={session} control={(seq) => <CiteButton done={checks.includes(seq)} disabled={full} onCite={() => setChecks([...checks, seq])} />} />}
            </Fold>
          </fieldset>
          <fieldset>
            <legend>What speaks against it ({against.length})</legend>
            <CitedRecords session={session} ids={against} setIds={setAgainst} empty="Nothing noted. This is for yourself: it isn't graded." />
            <Fold title="Note a record against it">
              {() => <RecordPicker session={session} findLabel="Find a record against it" listLabel="Records that could speak against it" control={(r) => <CiteButton word="Note" done={against.includes(r)} disabled={evidence.includes(r)} onCite={() => setAgainst([...against, r])} />} />}
            </Fold>
          </fieldset>
          <label>
            <input type="checkbox" checked={inReport} onChange={(e) => setInReport(e.target.checked)} /> Put it in the report. Until then it is a theory, and nobody grades it.
          </label>
        </>
      )}
      <Errors errors={errors} />
      <div className="tl-form-buttons">
        <button type="submit" disabled={!s}>
          Save finding
        </button>
        <button type="button" onClick={onDone}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function CiteButton({ word = "Cite", done, disabled, onCite }: { word?: string; done: boolean; disabled: boolean; onCite: () => void }) {
  return (
    <button type="button" disabled={done || disabled} onClick={onCite}>
      {word}
    </button>
  );
}

/** Whether an answer still fits a blank of another sentence. */
function fits(session: Session, b: SentenceBlank, v: Answer): boolean {
  if (b.type === "entity") return Array.isArray(v) && (b.many || v.length === 1) && v.every((id) => (b.kinds as readonly string[]).includes(session.entityCard(id)?.kind ?? ""));
  return b.type === "choice" && b.options.some((o) => o.value === v);
}

interface BlankProps {
  session: Session;
  player: PlayerState;
  desk: ReportDesk;
  blank: SentenceBlank;
  value: Answer | undefined;
  typed: string;
  onType: (v: string) => void;
  onSet: (v: Answer | undefined) => void;
}

function Blank({ session, player, desk, blank: b, value, typed, onType, onSet }: BlankProps) {
  if (b.type === "time") {
    return (
      <label>
        {b.label} <input className="time" value={typed} onChange={(e) => onType(e.target.value)} placeholder="D-1 21:00" />{" "}
        <span className="muted">counts as right within {formatDuration(desk.timeTolerance)}</span>
      </label>
    );
  }
  if (b.type === "entity") {
    const cards = knownCards(session, player).filter((c) => (b.kinds as readonly string[]).includes(c.kind));
    const picked = Array.isArray(value) ? value : [];
    const pick = (ids: readonly string[]) => onSet(ids.length ? (ids as never) : undefined);
    if (b.many) return <EntityChecks legend={`${b.label} (everyone who took part)`} cards={cards} picked={picked} setPicked={pick} />;
    return (
      <label>
        {b.label}{" "}
        <select value={picked[0] ?? ""} onChange={(e) => pick(e.target.value ? [e.target.value] : [])}>
          <option value="">—</option>
          {cards.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
      </label>
    );
  }
  const options = b.type === "choice" ? b.options : desk.offenses.map((o) => ({ value: o.name, label: o.name }));
  const about = b.type === "offense" ? desk.offenses.find((o) => o.name === value)?.about : undefined;
  return (
    <label>
      {b.label}{" "}
      <select value={typeof value === "string" ? value : ""} onChange={(e) => onSet(e.target.value || undefined)}>
        <option value="">—</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>{" "}
      {about && <span className="muted">{about}</span>}
    </label>
  );
}

type Check = ReturnType<Session["citableChecks"]>[number];

/** A check in one line: what was asked, of whom, over what time, and what came back. */
const checkLine = (session: Session, c: Check): string =>
  [c.label, c.window ? `${session.formatTime(c.window.from)} to ${session.formatTime(c.window.to)}` : "", `asked ${session.formatTime(c.at)}`, c.records === 0 ? "nothing found" : `${c.records} record${c.records === 1 ? "" : "s"}`].filter(Boolean).join(" · ");

/** The checks a finding rests on, each with a way to take it off if `setSeqs` is given. */
export function CitedChecks({ session, seqs, setSeqs }: { session: Session; seqs: readonly number[]; setSeqs?: (seqs: number[]) => void }) {
  if (seqs.length === 0) return null;
  const all = session.citableChecks();
  return (
    <ul className="tl-records" aria-label="Checks cited">
      {seqs.map((seq) => {
        const c = all.find((x) => x.seq === seq);
        return (
          <li key={seq}>
            <span className="muted">Check</span> {c ? checkLine(session, c) : `#${seq}`}{" "}
            {setSeqs && (
              <button type="button" className="link small" onClick={() => setSeqs(seqs.filter((x) => x !== seq))}>
                remove
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Finds checks the player made, newest first. Those that found nothing come first: that is what they are cited for. */
function CheckPicker({ session, control }: { session: Session; control: (seq: number) => ReactNode }) {
  const [find, setFind] = useState("");
  const words = find.trim().toLowerCase();
  const all = session.citableChecks();
  const rows = all.filter((c) => !words || checkLine(session, c).toLowerCase().includes(words)).sort((a, b) => Number(a.records > 0) - Number(b.records > 0));
  return (
    <>
      <p className="muted">There is no record of something that didn't happen. A check that should have found it, and didn't, can stand in for one. One that found other things still counts, if it covers the time.</p>
      <input aria-label="Find a check" placeholder="find a check…" value={find} onChange={(e) => setFind(e.target.value)} onKeyDown={keepForm} />
      {rows.length === 0 ? (
        <p className="muted">{all.length ? "No checks match." : "You haven't checked anything yet."}</p>
      ) : (
        <ul className="to-show" aria-label="Checks to cite">
          {rows.slice(0, LIMIT).map((c) => (
            <li key={c.seq}>
              {control(c.seq)} {checkLine(session, c)}
            </li>
          ))}
        </ul>
      )}
      {rows.length > LIMIT && <p className="muted">{rows.length - LIMIT} more: search to narrow them down.</p>}
    </>
  );
}
