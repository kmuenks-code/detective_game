import { useEffect, useRef, useState } from "react";
import type { InterviewExchange, InterviewRecord, PlayerState, QuestionOffer, Session } from "../../engine/public";
import { formatDuration, labelOf } from "./useSession";

interface Props {
  session: Session;
  player: PlayerState;
  /** Open a record in the evidence browser. */
  onShowRecords: (label: string, ids: readonly string[]) => void;
  onOpenPerson: (id: string) => void;
}

/** How many records the "show a record" list offers at once. */
const SHOW_LIMIT = 8;

/**
 * The interview going on (its transcript, the questions, and records to show) and the transcripts
 * of past ones. The question list is the same for everyone the player talks to: it never hints at
 * who knows what.
 */
export function Interviews({ session, player, onShowRecords, onOpenPerson }: Props) {
  const all = player.interviews;
  const open = all.find((i) => i.endedAt === undefined);
  const [picked, setPicked] = useState<number | null>(null);
  // A new interview comes to the front.
  useEffect(() => setPicked(null), [open?.seq]);
  const shown = all.find((i) => i.seq === picked) ?? open ?? all.at(-1);

  return (
    <section className="panel">
      <h2>Interviews</h2>
      {!shown ? (
        <p className="muted">You haven't interviewed anyone yet. Start one from the People desk.</p>
      ) : (
        <div className="people">
          <div className="people-list">
            <ul aria-label="All interviews">
              {[...all].reverse().map((i) => (
                <li key={i.seq}>
                  <button type="button" className={i.seq === shown.seq ? "person-pick active" : "person-pick"} aria-pressed={i.seq === shown.seq} onClick={() => setPicked(i.seq)}>
                    {labelOf(session, i.character)}
                    <br />
                    <span className="time small">{session.formatTime(i.startedAt)}</span> {i.endedAt === undefined && <span className="small">now</span>}
                  </button>
                </li>
              ))}
            </ul>
          </div>
          <article className="interview" aria-label={`Interview with ${labelOf(session, shown.character)}`}>
            <div className="detail-head">
              <h2>{labelOf(session, shown.character)}</h2>
              <button type="button" className="link" onClick={() => onOpenPerson(shown.character)}>
                page
              </button>
            </div>
            <Transcript session={session} interview={shown} onShowRecords={onShowRecords} />
            {shown === open && !player.ended && <Talk key={open.seq} session={session} player={player} interview={open} />}
          </article>
        </div>
      )}
    </section>
  );
}

const ENDED: Record<NonNullable<InterviewRecord["endedBy"]>, string> = {
  player: "You ended the interview",
  character: "They ended the interview",
  left: "They had to leave",
};

function Transcript({ session, interview, onShowRecords }: { session: Session; interview: InterviewRecord } & Pick<Props, "onShowRecords">) {
  const box = useRef<HTMLDivElement>(null);
  const count = interview.exchanges.length;
  // The latest answer stays in view.
  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [count, interview.seq]);
  const who = labelOf(session, interview.character);
  return (
    <div ref={box} className="transcript" role="log" aria-label="Transcript">
      {interview.exchanges.map((x, n) => (
        <div key={n} className="exchange">
          {x.question !== undefined && (
            <p className="asked">
              <span className="time">{session.formatTime(x.at)}</span> {x.kind === "press" && <span className="tag">pressed</span>} {x.kind === "show" ? <Shown session={session} x={x} onShowRecords={onShowRecords} /> : x.question}
            </p>
          )}
          {x.answer.map((line, k) => (
            <p key={k} className="answer">
              {line}
            </p>
          ))}
          {x.evidence.length > 0 && (
            <button type="button" className="link small" onClick={() => onShowRecords(`What ${who} said`, x.evidence)}>
              {x.evidence.length === 1 ? "statement taken" : `${x.evidence.length} statements taken`}
            </button>
          )}
        </div>
      ))}
      {interview.endedAt !== undefined && (
        <p className="muted">
          {interview.endedBy ? ENDED[interview.endedBy] : "The case ended"} at {session.formatTime(interview.endedAt)}.
        </p>
      )}
    </div>
  );
}

/** The record the player showed, as a link to it. */
function Shown({ session, x, onShowRecords }: { session: Session; x: InterviewExchange } & Pick<Props, "onShowRecords">) {
  const v = x.shown === undefined ? undefined : session.player().evidence[x.shown]?.item;
  if (!v) return <>{x.question}</>;
  return (
    <>
      {x.question}{" "}
      <button type="button" className="link small" onClick={() => onShowRecords("What you showed", [v.id])}>
        {recordLine(session, v.id)}
      </button>
    </>
  );
}

/** A record in one line: when, where from, and what it says. */
function recordLine(session: Session, id: string): string {
  const { evidence } = session.player();
  const v = evidence[id as keyof typeof evidence]?.item;
  if (!v) return id;
  return [v.eventTime === undefined ? "" : session.formatTime(v.eventTime), labelOf(session, v.source), session.summary(v)].filter(Boolean).join(" · ");
}

function Talk({ session, player, interview }: { session: Session; player: PlayerState; interview: InterviewRecord }) {
  const [errors, setErrors] = useState<string[]>([]);
  const who = labelOf(session, interview.character);
  const tell = (r: ReturnType<Session["endInterview"]>) => setErrors(r.ok ? [] : r.errors);
  const questions = session.interviewQuestions();
  return (
    <div className="talk">
      <AskForm session={session} player={player} questions={questions} onStep={tell} setErrors={setErrors} />
      <ShowForm session={session} minutes={questions[0]?.minutes ?? 0} onStep={tell} />
      {errors.map((e) => (
        <div key={e} className="error" role="alert">
          {e}
        </div>
      ))}
      <div className="talk-end">
        <button type="button" onClick={() => tell(session.endInterview())}>
          End the interview
        </button>{" "}
        <span className="muted">Anything else you do, or waiting, also ends it with {who}.</span>
      </div>
    </div>
  );
}

type StepDone = (r: ReturnType<Session["endInterview"]>) => void;

function AskForm({ session, player, questions, onStep, setErrors }: { session: Session; player: PlayerState; questions: QuestionOffer[]; onStep: StepDone; setErrors: (e: string[]) => void }) {
  const [topic, setTopic] = useState("");
  const [subject, setSubject] = useState("");
  const [from, setFrom] = useState(() => session.formatTime(player.clock - 720));
  const [to, setTo] = useState(() => session.formatTime(player.clock));
  const q = questions.find((x) => x.topic === topic) ?? questions[0];
  if (!q) return null;
  const subjects = (q.subjects ?? []).map((id) => ({ id: id as string, label: labelOf(session, id), kind: session.entityCard(id)?.kind ?? "" })).sort((a, b) => a.label.localeCompare(b.label));
  const about = subjects.some((s) => s.id === subject) ? subject : (subjects[0]?.id ?? "");
  const groups = SUBJECT_GROUPS.map((g) => ({ ...g, subjects: subjects.filter((s) => s.kind === g.kind) })).filter((g) => g.subjects.length > 0);

  const ask = (press: boolean) => {
    const input: Parameters<Session["ask"]>[0] = { topic: q.topic, press };
    if (q.subjects) input.subject = about;
    if (q.needsWindow) {
      const f = session.parseTime(from);
      const t = session.parseTime(to);
      if (typeof f !== "number" || typeof t !== "number") return setErrors([f, t].flatMap((x) => (typeof x === "number" ? [] : [x.error])));
      input.window = { from: f, to: t };
    }
    onStep(session.ask(input));
  };

  return (
    <fieldset>
      <legend>Ask</legend>
      <div className="filters">
        <label>
          Question{" "}
          <select value={q.topic} onChange={(e) => setTopic(e.target.value)}>
            {questions.map((x) => (
              <option key={x.topic} value={x.topic}>
                {x.label}
              </option>
            ))}
          </select>
        </label>
        {q.subjects && (
          <label>
            About{" "}
            <select value={about} onChange={(e) => setSubject(e.target.value)}>
              {groups.map((g) => (
                <optgroup key={g.kind} label={g.label}>
                  {g.subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
        )}
        {q.needsWindow && (
          <>
            <label>
              Between <input className="time" value={from} onChange={(e) => setFrom(e.target.value)} />
            </label>
            <label>
              and <input className="time" value={to} onChange={(e) => setTo(e.target.value)} />
            </label>
          </>
        )}
      </div>
      <button type="button" onClick={() => ask(false)}>
        Ask ({formatDuration(q.minutes)})
      </button>{" "}
      <button type="button" onClick={() => ask(true)} title="Ask harder. People open up, or shut down.">
        Press ({formatDuration(q.minutes)})
      </button>
    </fieldset>
  );
}

const SUBJECT_GROUPS = [
  { kind: "character", label: "People" },
  { kind: "location", label: "Places" },
  { kind: "vehicle", label: "Vehicles" },
  { kind: "object", label: "Things" },
  { kind: "phone", label: "Phones" },
  { kind: "organization", label: "Organizations" },
];

/** Finds one of the player's records and shows it to the person. */
function ShowForm({ session, minutes, onStep }: { session: Session; minutes: number; onStep: StepDone }) {
  const [find, setFind] = useState("");
  const rows = session.query({ ...(find.trim() ? { text: find.trim() } : {}), sort: { key: "@time", dir: -1 } }).rows;
  return (
    <fieldset>
      <legend>Show a record</legend>
      <input aria-label="Find a record to show" placeholder="find a record…" value={find} onChange={(e) => setFind(e.target.value)} />
      {rows.length === 0 ? (
        <p className="muted">{find.trim() ? "No records match." : "You have no records yet."}</p>
      ) : (
        <ul className="to-show" aria-label="Records to show">
          {rows.slice(0, SHOW_LIMIT).map((r) => {
            const { evidence } = session.player();
            const v = evidence[r.id as keyof typeof evidence]!.item;
            return (
              <li key={r.id}>
                <button type="button" onClick={() => onStep(session.showRecord(r.id))}>
                  Show ({formatDuration(minutes)})
                </button>{" "}
                <span className="muted">{session.evidenceColumns(v.category, v.subtype)?.label}</span> {recordLine(session, r.id)}
              </li>
            );
          })}
        </ul>
      )}
      {rows.length > SHOW_LIMIT && <p className="muted">{rows.length - SHOW_LIMIT} more: search to narrow them down, or open a record and show it from there.</p>}
    </fieldset>
  );
}
