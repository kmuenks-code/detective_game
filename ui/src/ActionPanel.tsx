import { useEffect, useState } from "react";
import type { ActInput, ActionOffer, AuthorizationKind, PlayerState, QueryValues, ResultNote, Session } from "../../engine/public";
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
  const [target, setTarget] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [auth, setAuth] = useState("");
  const [query, setQuery] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<{ ok: boolean; lines: string[] } | null>(null);

  // A new action starts from its first target and a window ending now.
  useEffect(() => {
    if (!offer) return;
    setTarget(offer.targets?.[0]?.id ?? "");
    setAuth(offer.authorization?.[0] ?? "");
    setQuery({});
    setFrom(session.formatTime(player.clock - 360));
    setTo(session.formatTime(player.clock));
  }, [actionId]);

  const travel = offer?.targets?.find((t) => t.id === target)?.travelMinutes ?? 0;

  const submit = () => {
    if (!offer) return;
    const input: ActInput = { action: offer.id };
    if (offer.targets) input.target = target;
    if (offer.needsWindow) {
      const f = session.parseTime(from);
      const t = session.parseTime(to);
      if (typeof f !== "number" || typeof t !== "number") {
        setMessage({ ok: false, lines: [typeof f !== "number" ? f.error : "", typeof t !== "number" ? t.error : ""].filter(Boolean) });
        return;
      }
      input.window = { from: f, to: t };
    }
    if (offer.authorization) input.authorization = auth as AuthorizationKind;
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
      const lines = [talking ? `You are talking to ${labelOf(session, talking.character)}: see Interviews.` : `${offer.label}: done at ${session.formatTime(session.player().clock)}.`];
      if (res?.code === "not_there") lines.push("It wasn't there.");
      if (res?.code === "unreachable") lines.push(`You couldn't reach ${labelOf(session, target)}. Try again later.`);
      if (res?.code === "refused") lines.push(`${labelOf(session, target)} wouldn't talk to you.`);
      if (res?.readyAt !== undefined) lines.push(`Results will arrive at ${session.formatTime(res.readyAt)}.`);
      else if (res && res.evidence.length && !talking) lines.push(`${res.evidence.length} record(s) received.`);
      for (const n of res?.notes ?? []) lines.push(noteText(session, n));
      setMessage({ ok: true, lines });
    }
  };

  const wait = (how: number | "inbox") => {
    const r = session.wait(how);
    setMessage(r.ok ? { ok: true, lines: [`Waited until ${session.formatTime(session.player().clock)}.`] } : { ok: false, lines: r.errors });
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
            <OfferFields session={session} offer={offer} {...{ target, setTarget, from, setFrom, to, setTo, auth, setAuth, query, setQuery }} />
            <p className="cost">
              Takes {formatDuration(offer.timeCost + travel)}
              {travel ? ` (${formatDuration(travel)} travel)` : ""}
              {offer.processingTime !== undefined ? `; results ${formatDuration(offer.processingTime)} later` : ""}
            </p>
            <button type="button" onClick={submit}>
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
  from: string;
  setFrom: (v: string) => void;
  to: string;
  setTo: (v: string) => void;
  auth: string;
  setAuth: (v: string) => void;
  query: Record<string, string>;
  setQuery: (v: Record<string, string>) => void;
}

function OfferFields(p: FieldProps) {
  const { session, offer } = p;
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
      {offer.authorization && (
        <label>
          Legal basis{" "}
          <select value={p.auth} onChange={(e) => p.setAuth(e.target.value)}>
            {offer.authorization.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        </label>
      )}
      {offer.queryFields?.map((f) => (
        <label key={f.name}>
          {f.label}
          {f.optional ? "" : " *"}{" "}
          {f.kind === "select" ? (
            <select value={p.query[f.name] ?? ""} onChange={(e) => p.setQuery({ ...p.query, [f.name]: e.target.value })}>
              <option value="">any</option>
              {(f.options ?? []).map((o) => (
                <option key={o} value={o}>
                  {o.replace(/_/g, " ")}
                </option>
              ))}
            </select>
          ) : (
            <input value={p.query[f.name] ?? ""} placeholder={f.hint ?? ""} onChange={(e) => p.setQuery({ ...p.query, [f.name]: e.target.value })} />
          )}
        </label>
      ))}
    </div>
  );
}

/** The cost line on an action card: time taken, plus travel or a wait for results. */
function costHint(o: ActionOffer): string {
  const parts = [formatDuration(o.timeCost)];
  if (o.onSite) parts.push("+ travel");
  if (o.processingTime !== undefined) parts.push(`· results ${formatDuration(o.processingTime)} later`);
  return parts.join(" ");
}

/** Result notes are codes; the wording is the UI's. */
export function noteText(session: Session, n: ResultNote): string {
  switch (n.code) {
    case "overwritten":
      return `Records before ${session.formatTime(n.to)} were already overwritten${n.source ? ` at ${labelOf(session, n.source)}` : ""}.`;
    case "too_many_matches":
      return `${n.count} records match: too many to list (limit ${n.limit}). Narrow the search.`;
    case "no_records":
      return "No records found.";
  }
}
