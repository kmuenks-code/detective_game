import { useEffect, useState } from "react";
import type { ActInput, ActionOffer, BasisOffer, PlayerState, QueryValues, ResultNote, Session } from "../../engine/public";
import { RecordPicker, recordLine } from "./RecordPicker";
import { formatDuration, labelOf } from "./useSession";

/**
 * Actions grouped by desk (the office the player goes to: Field, Vehicles / DMV, Cameras…). Pick a
 * desk, then an action card; fill in its target, window, legal basis and query; see the cost; do it.
 * Waiting sits under the desks, always in reach.
 */
export function ActionPanel({ session, player }: { session: Session; player: PlayerState }) {
  const desks = session.caseInfo().desks;
  const offers = player.ended ? [] : session.offers();
  const [deskId, setDeskId] = useState("");
  const [actionId, setActionId] = useState("");
  const open = (d: string) => offers.some((o) => o.desk === d);
  const desk = deskId && open(deskId) ? deskId : (desks.find((d) => open(d.id))?.id ?? "");
  const deskOffers = offers.filter((o) => o.desk === desk);
  const offer = deskOffers.find((o) => o.id === actionId);
  const [picked, setTarget] = useState("");
  const [pickedAgainst, setAgainst] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [basisKey, setBasisKey] = useState("");
  const [citations, setCitations] = useState<string[]>([]);
  const [query, setQuery] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<{ ok: boolean; lines: string[] } | null>(null);

  // A new action starts from its first target and a window ending now.
  useEffect(() => {
    if (!offer) return;
    setTarget(offer.targets?.[0]?.id ?? "");
    setAgainst("");
    setBasisKey("");
    setCitations([]);
    setQuery({});
    setFrom(session.formatTime(player.clock - 360));
    setTo(session.formatTime(player.clock));
  }, [actionId]);

  // What was picked may be gone by now (an item the police have since taken).
  const chosen = offer?.targets?.find((t) => t.id === picked) ?? offer?.targets?.[0];
  const target: string = chosen?.id ?? "";
  const against: string = chosen?.against?.find((id) => id === pickedAgainst) ?? chosen?.against?.[0] ?? "";
  const travel = chosen?.travelMinutes ?? 0;
  const bases = chosen?.bases ?? [];
  const basis = bases.find((b) => keyOf(b) === basisKey) ?? bases[0];
  const cites = basis?.minCitations !== undefined;
  // Leave to do something on site is asked for first; going there comes once it is given.
  const filing = offer?.onSite === true && basis?.minutes !== undefined;

  const submit = () => {
    if (!offer) return;
    const input: ActInput = { action: offer.id };
    if (offer.targets) input.target = target;
    if (against) input.against = against;
    if (offer.needsWindow) {
      const f = session.parseTime(from);
      const t = session.parseTime(to);
      if (typeof f !== "number" || typeof t !== "number") {
        setMessage({ ok: false, lines: [typeof f !== "number" ? f.error : "", typeof t !== "number" ? t.error : ""].filter(Boolean) });
        return;
      }
      input.window = { from: f, to: t };
    }
    if (basis && basis.kind !== "none") input.authorization = basis.kind;
    if (basis?.from !== undefined) input.consentFrom = basis.from;
    if (cites && citations.length > 0) input.citations = citations;
    if (offer.queryFields) {
      const q: QueryValues = {};
      for (const f of offer.queryFields) if (query[f.name]) q[f.name] = query[f.name]!;
      input.query = q;
    }
    const r = session.act(input);
    if (!r.ok) setMessage({ ok: false, lines: r.errors });
    else {
      const res = r.result;
      const talking = session.player().interviews.find((i) => i.endedAt === undefined);
      const lines = [talking ? `You are talking to ${labelOf(session, talking.character)}: see Interviews.` : filing ? `${offer.label}: asked for at ${session.formatTime(session.player().clock)}. You haven't gone there yet.` : `${offer.label}: done at ${session.formatTime(session.player().clock)}.`];
      if (res?.code === "not_there") lines.push("It wasn't there.");
      if (res?.code === "unreachable") lines.push(`You couldn't reach ${labelOf(session, target)}. Try again later.`);
      if (res?.code === "refused") lines.push(`${labelOf(session, target)} wouldn't talk to you.`);
      if (res?.awaiting) lines.push(`${res.awaiting === "court" ? "The court" : labelOf(session, basis?.from ?? "")} will answer by ${session.formatTime(res.readyAt!)}.`);
      else if (res?.readyAt !== undefined) lines.push(`Results will arrive at ${session.formatTime(res.readyAt)}.`);
      else if (res && res.evidence.length && !talking) lines.push(`${res.evidence.length} record(s) received.`);
      for (const n of res?.notes ?? []) lines.push(noteText(session, n));
      setMessage({ ok: true, lines });
      setCitations([]);
    }
  };

  const wait = (how: number | "inbox") => {
    const tips = () => session.player().inbox.filter((i) => i.kind === "tip").length;
    const before = tips();
    const r = session.wait(how);
    const came = tips() - before;
    const lines = [`Waited until ${session.formatTime(session.player().clock)}.`, ...(came === 0 ? [] : [came === 1 ? "A tip came in." : `${came} tips came in.`])];
    setMessage(r.ok ? { ok: true, lines } : { ok: false, lines: r.errors });
  };

  const talking = player.ended ? undefined : player.interviews.find((i) => i.endedAt === undefined);

  return (
    <section className="panel act">
      <h2>Act</h2>
      {talking && <p className="note">You are talking to {labelOf(session, talking.character)}. Doing anything here ends the interview.</p>}
      <div className="desk-tabs" role="tablist" aria-label="Desks">
        {desks.map((d) => (
          <button
            key={d.id}
            type="button"
            role="tab"
            id={`desk-${d.id}`}
            aria-selected={d.id === desk}
            className={d.id === desk ? "desk-tab active" : "desk-tab"}
            disabled={!open(d.id)}
            onClick={() => {
              setDeskId(d.id);
              setActionId("");
            }}
          >
            {d.label}
          </button>
        ))}
      </div>

      <div role="tabpanel" aria-labelledby={desk ? `desk-${desk}` : undefined} className="desk">
        {deskOffers.length === 0 && <p className="muted">{player.ended ? "The case is closed." : "Nothing to do here yet."}</p>}
        <ul className="action-cards">
          {deskOffers.map((o) => (
            <li key={o.id}>
              <button type="button" className={o.id === actionId ? "action-card selected" : "action-card"} aria-pressed={o.id === actionId} onClick={() => setActionId(o.id === actionId ? "" : o.id)}>
                <span className="action-label">{o.label}</span> <span className="action-cost">{costHint(o)}</span>
              </button>
            </li>
          ))}
        </ul>

        {offer && (
          <div className="action-form">
            <OfferFields session={session} offer={offer} {...{ target, setTarget, against, setAgainst, from, setFrom, to, setTo, query, setQuery }} />
            {offer.authorization && <Basis {...{ session, offer, bases, basis, setBasisKey, citations, setCitations }} />}
            <p className="cost">
              {filing ? "Asking takes a few minutes. Once the answer is yes, do this again to go there." : `Takes ${formatDuration(offer.timeCost + travel)}`}
              {travel && !filing ? ` (${formatDuration(travel)} travel)` : ""}
              {offer.processingTime !== undefined ? `; results ${formatDuration(offer.processingTime)} later${basis?.minutes === undefined ? "" : ", once granted"}` : ""}
            </p>
            <button type="button" onClick={submit} disabled={offer.authorization !== undefined && basis === undefined}>
              Do it
            </button>
          </div>
        )}
      </div>

      <div className="wait">
        Wait:{" "}
        <button type="button" disabled={!!player.ended} onClick={() => wait(30)}>
          30 min
        </button>{" "}
        <button type="button" disabled={!!player.ended} onClick={() => wait(60)}>
          1 h
        </button>{" "}
        <button type="button" disabled={!!player.ended || player.pendingRequests.length === 0} onClick={() => wait("inbox")}>
          Until results arrive
        </button>
      </div>
      {player.pendingRequests.length > 0 && (
        <p className="muted">
          Waiting on {player.pendingRequests.length} request(s); next at {session.formatTime(Math.min(...player.pendingRequests.map((r) => r.readyAt)))}.
        </p>
      )}

      {message && (
        <div className={message.ok ? "message" : "message error"} role={message.ok ? "status" : "alert"}>
          {message.lines.map((l, i) => (
            <div key={i}>{l}</div>
          ))}
        </div>
      )}
    </section>
  );
}

interface FieldProps {
  session: Session;
  offer: ActionOffer;
  target: string;
  setTarget: (v: string) => void;
  against: string;
  setAgainst: (v: string) => void;
  from: string;
  setFrom: (v: string) => void;
  to: string;
  setTo: (v: string) => void;
  query: Record<string, string>;
  setQuery: (v: Record<string, string>) => void;
}

function OfferFields(p: FieldProps) {
  const { session, offer } = p;
  const against = offer.targets?.find((t) => t.id === p.target)?.against;
  return (
    <div className="fields">
      {offer.targets && (
        <label>
          Target{" "}
          <select value={p.target} onChange={(e) => p.setTarget(e.target.value)}>
            {offer.targets.map((t) => (
              <option key={t.id} value={t.id}>
                {labelOf(session, t.id)}
                {t.travelMinutes ? ` (${formatDuration(t.travelMinutes)} away)` : ""}
              </option>
            ))}
          </select>
        </label>
      )}
      {against && (
        <label>
          Compare with{" "}
          <select value={p.against} onChange={(e) => p.setAgainst(e.target.value)}>
            {against.map((id) => (
              <option key={id} value={id}>
                {labelOf(session, id)}
              </option>
            ))}
          </select>
        </label>
      )}
      {offer.needsWindow && (
        <>
          <label>
            From <input className="time" value={p.from} onChange={(e) => p.setFrom(e.target.value)} />
          </label>
          <label>
            To <input className="time" value={p.to} onChange={(e) => p.setTo(e.target.value)} />
          </label>
        </>
      )}
      {offer.queryFields?.map((f) => (
        <label key={f.name}>
          {f.label}
          {f.optional ? "" : " *"}{" "}
          {f.kind === "select" ? (
            <select value={p.query[f.name] ?? ""} onChange={(e) => p.setQuery({ ...p.query, [f.name]: e.target.value })}>
              <option value="">{f.optional ? "any" : "choose"}</option>
              {(f.options ?? []).map((o) => (
                <option key={o} value={o}>
                  {o.replace(/_/g, " ")}
                </option>
              ))}
            </select>
          ) : (
            <input value={p.query[f.name] ?? ""} placeholder={f.hint ?? ""} onChange={(e) => p.setQuery({ ...p.query, [f.name]: e.target.value })} />
          )}
          {f.kind === "select" && f.hint && <span className="muted"> {f.hint}</span>}
        </label>
      ))}
    </div>
  );
}

const keyOf = (b: BasisOffer) => `${b.kind}|${b.from ?? ""}`;

function basisText(session: Session, b: BasisOffer): string {
  if (b.granted) return b.from === undefined ? "Warrant: granted" : `Consent: ${labelOf(session, b.from)} agreed`;
  const answer = b.minutes === undefined ? "" : ` (answer in ${formatDuration(b.minutes)})`;
  switch (b.kind) {
    case "none":
      return "None needed";
    case "consent":
      return b.minutes === undefined ? `Consent: ${labelOf(session, b.from ?? "")} agreed` : `Consent: ask ${labelOf(session, b.from ?? "")}${answer}`;
    case "subpoena":
      return `Subpoena${answer}`;
    case "warrant":
      return `Warrant${answer}`;
    case "exigent":
      return "Emergency: someone is in danger now";
  }
}

/** The standard arrest action: its grounds are worded differently. */
const ARREST = "campaign:act.arrest";

interface BasisProps {
  session: Session;
  offer: ActionOffer;
  bases: readonly BasisOffer[];
  basis: BasisOffer | undefined;
  setBasisKey: (k: string) => void;
  citations: string[];
  setCitations: (ids: string[]) => void;
}

/** What entitles the player to the records: only what is open to them now, and the records to cite to a court. */
function Basis({ session, offer, bases, basis, setBasisKey, citations, setCitations }: BasisProps) {
  const free = basis?.kind === "none";
  const askSomeone = !free && offer.authorization!.includes("consent") && !bases.some((b) => b.kind === "consent" && b.minutes === undefined);
  const toggle = (id: string) => setCitations(citations.includes(id) ? citations.filter((c) => c !== id) : [...citations, id]);
  return (
    <div className="basis">
      {basis === undefined ? (
        <p className="muted">You have no legal basis for this yet.</p>
      ) : free ? (
        <p className="muted">{offer.onSite ? "No legal basis needed: anyone may look around there." : "No legal basis needed: they give this to the police freely."}</p>
      ) : (
        <label>
          Legal basis{" "}
          <select value={keyOf(basis)} onChange={(e) => setBasisKey(e.target.value)}>
            {bases.map((b) => (
              <option key={keyOf(b)} value={keyOf(b)}>
                {basisText(session, b)}
              </option>
            ))}
          </select>
        </label>
      )}
      {basis?.granted && basis.kind === "warrant" && <p className="muted">The court has granted this: go ahead.</p>}
      {askSomeone && <p className="muted">Someone may also agree to it in an interview: ask for their consent.</p>}
      {basis?.minCitations !== undefined && (
        <fieldset>
          <legend>Records to cite</legend>
          <p className="muted">
            {offer.id === ARREST ? `Cite at least ${basis.minCitations} records about them that show what they did.` : `Cite at least ${basis.minCitations} record(s) that connect this to your case.`} A plain lookup doesn't count.
          </p>
          {citations.length > 0 && (
            <ul className="to-show" aria-label="Cited records">
              {citations.map((id) => (
                <li key={id}>
                  <button type="button" onClick={() => toggle(id)}>
                    Remove
                  </button>{" "}
                  {recordLine(session, id)}
                </li>
              ))}
            </ul>
          )}
          <RecordPicker
            session={session}
            findLabel="Find a record to cite"
            listLabel="Records to cite"
            control={(id) => (
              <button type="button" disabled={citations.includes(id)} onClick={() => toggle(id)}>
                {citations.includes(id) ? "Cited" : "Cite"}
              </button>
            )}
          />
        </fieldset>
      )}
    </div>
  );
}

/** The cost line on an action card: time taken, plus travel or a wait for results. */
function costHint(o: ActionOffer): string {
  const parts = [formatDuration(o.timeCost)];
  if (o.onSite) parts.push("+ travel");
  if (o.processingTime) parts.push(`· results ${formatDuration(o.processingTime)} later`);
  return parts.join(" ");
}

/** Why a request was refused: the procedure only, never what would have been found. */
const DENIED = {
  insufficient: "Denied: not enough records were cited that count as grounds.",
  unconnected: "Denied: the records cited don't show a connection to what you asked for.",
  declined: "They won't hand this over without a court order.",
} as const;

/** Result notes are codes; the wording is the UI's. */
export function noteText(session: Session, n: ResultNote): string {
  switch (n.code) {
    case "overwritten":
      return `Records before ${session.formatTime(n.to)} were already overwritten${n.source ? ` at ${labelOf(session, n.source)}` : ""}.`;
    case "too_many_matches":
      return `More than ${n.limit} records match: too many to list. Narrow the search.`;
    case "no_records":
      return "No records found.";
    case "granted": {
      const who = n.by === "court" ? "The court granted it." : "They agreed.";
      if (n.standing) return `${who} You can go ahead whenever you are ready: pick the action again.`;
      return n.readyAt === undefined ? who : `${who} What comes of it arrives at ${session.formatTime(n.readyAt)}.`;
    }
    case "denied":
      return DENIED[n.reason];
    case "canvassed":
      if (n.doors === 0) return "Nobody lives or works here.";
      return `You asked for ${n.doors} ${n.doors === 1 ? "person" : "people"}. ${n.answered} answered, and ${n.told === 0 ? "nobody" : n.told} had something to say.${n.answered < n.doors ? " Others may be in at another time." : ""}`;
    case "private_account":
      return "This account shows its posts only to its own connections.";
    case "private_place":
      return "This is a private place: you saw it from outside. Going in takes consent, a warrant or an emergency.";
    case "nothing_found":
      return "Nobody was there, and nothing that matters turned up.";
    case "search_empty":
      return "The search found nothing. That doesn't rule the area out: more hours, or another kind of unit, may still find something.";
    case "arrested":
      return "They are under arrest.";
    case "not_located":
      return "They couldn't be found, so nobody was arrested.";
  }
}
