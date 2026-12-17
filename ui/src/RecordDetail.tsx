import { useState } from "react";
import type { EvidenceView, NearbyScope, PlayerState, Session } from "../../engine/public";
import { EMPTY_FILTER, type Filter, pivotOn } from "./filter";
import { BoardButton } from "./parts";
import { RecordMarks } from "./RecordMarks";
import { draftOf } from "./timelineDraft";
import { labelOf } from "./useSession";

interface Props {
  session: Session;
  player: PlayerState;
  item: EvidenceView;
  onClose: () => void;
  onSelect: (id: string) => void;
  onFilter: (f: Filter) => void;
  /** Start a timeline entry from this record. */
  onAddToTimeline: () => void;
  /** Start a notebook question about this record. */
  onWrite: () => void;
  /** Show a card on the board. */
  onShowCard: (cardId: string) => void;
  /** Open a timeline entry for editing. */
  onOpenEntry: (entryId: string) => void;
  /** Open a person's page. */
  onOpenPerson: (id: string) => void;
  /** The record was shown to the person being interviewed. */
  onShownTo: () => void;
}

const signed = (m: number) => (m === 0 ? "same time" : m > 0 ? `+${m} min` : `${m} min`);

/**
 * One record in full: every field, where it came from, its reliability in words and how it was
 * obtained. From here the player can pivot to everything involving what it names, and list what
 * else they hold from around the same time and place.
 */
export function RecordDetail({ session, player, item, onClose, onSelect, onFilter, onAddToTimeline, onWrite, onShowCard, onOpenEntry, onOpenPerson, onShownTo }: Props) {
  const [minutes, setMinutes] = useState("15");
  const [linkError, setLinkError] = useState<string[]>([]);
  const [scope, setScope] = useState<NearbyScope>("place");
  const cols = session.columnsOf(item);
  const kind = session.evidenceColumns(item.category, item.subtype)?.label ?? `${item.category}/${item.subtype}`;
  const delivery = player.inbox.find((i) => i.evidence.includes(item.id));
  const talking = player.ended ? undefined : player.interviews.find((i) => i.endedAt === undefined);
  const [showErrors, setShowErrors] = useState<string[]>([]);
  const reliability = session.reliabilityLabel(item.reliability);

  // Everything this record names that the player can pivot on.
  const named = new Set<string>([item.source, ...item.locations, ...item.characters]);
  for (const c of cols) {
    if (c.format !== "entity" || c.key.startsWith("@")) continue;
    const v = item.data[c.key];
    for (const x of Array.isArray(v) ? v : [v]) if (typeof x === "string" && session.entityCard(x)) named.add(x);
  }
  const plates = cols.filter((c) => c.format === "plate" && typeof item.data[c.key] === "string").map((c) => ({ key: c.key, value: item.data[c.key] as string }));

  const numbers = [...new Set(cols.filter((c) => c.format === "phone" || c.format === "account").flatMap((c) => (typeof item.data[c.key] === "string" ? [item.data[c.key] as string] : [])))];
  const names = cols.filter((c) => c.format === "name" && typeof item.data[c.key] === "string").map((c) => ({ key: c.key, label: c.label, value: item.data[c.key] as string }));

  const span = Number.parseInt(minutes, 10);
  const near = Number.isFinite(span) && span >= 0 ? session.nearby(item.id, span, scope) : [];
  const held = player.evidence;

  return (
    <aside className="panel detail" aria-label="Record">
      <div className="detail-head">
        <h2>{kind}</h2>
        <button type="button" className="link" onClick={onClose}>
          close
        </button>
      </div>
      {talking && (
        <div className="filters">
          <button
            type="button"
            onClick={() => {
              const r = session.showRecord(item.id);
              setShowErrors(r.ok ? [] : r.errors);
              if (r.ok) onShownTo();
            }}
          >
            Show to {labelOf(session, talking.character)}
          </button>
          {showErrors.map((e) => (
            <div key={e} className="error">
              {e}
            </div>
          ))}
        </div>
      )}
      <dl>
        {cols
          .filter((c) => c.key !== "@kind")
          .map((c) => (
            <div key={c.key}>
              <dt>{c.label}</dt>
              <dd className={c.format === "plate" ? "plate" : undefined}>{session.cellText(item, c)}</dd>
            </div>
          ))}
        <div>
          <dt>Reliability</dt>
          <dd>{reliability ?? "—"}</dd>
        </div>
        <div>
          <dt>Legal basis</dt>
          <dd>
            {item.legalBasis ?? "none"}
            {item.consentBy ? `: ${labelOf(session, item.consentBy)} agreed` : ""}
          </dd>
        </div>
        {delivery && (
          <div>
            <dt>From</dt>
            <dd>
              {delivery.kind === "tip" ? "A call to the tip line" : session.actionLabel(delivery.actionId)}
              {delivery.kind === "request" && delivery.target ? `: ${labelOf(session, delivery.target)}` : ""}, arrived {session.formatTime(delivery.at)}
            </dd>
          </div>
        )}
      </dl>

      <h3>Your marks</h3>
      <RecordMarks key={`marks-${item.id}`} session={session} player={player} id={item.id} />
      <div className="filters">
        <BoardButton key={`board-${item.id}`} session={session} to={{ kind: "record", evidence: item.id }} onShowCard={onShowCard} />
        <button type="button" onClick={onWrite}>
          Ask in notebook
        </button>
      </div>

      <h3>Timeline</h3>
      <TimelineLinks session={session} player={player} item={item} onAdd={onAddToTimeline} onOpen={onOpenEntry} errors={linkError} setErrors={setLinkError} />

      <h3>Pivot</h3>
      <ul className="pivots">
        {[...named].map((id) => (
          <li key={id}>
            <button type="button" className="link" onClick={() => onFilter(pivotOn(id))}>
              Everything involving {labelOf(session, id)}
            </button>
            {session.entityCard(id)?.kind === "character" && (
              <>
                {" · "}
                <button type="button" className="link" aria-label={`Open ${labelOf(session, id)}'s page`} onClick={() => onOpenPerson(id)}>
                  page
                </button>
              </>
            )}
          </li>
        ))}
        {names.map((n) => (
          <li key={n.key}>
            <button type="button" className="link" onClick={() => onFilter({ ...EMPTY_FILTER, fieldKey: n.key, fieldOp: "eq", fieldValue: n.value })}>
              Every record with {n.label.toLowerCase()} {n.value}
            </button>
          </li>
        ))}
        {plates.map((p) => (
          <li key={p.key}>
            <button type="button" className="link" onClick={() => onFilter({ ...EMPTY_FILTER, fieldKey: p.key, fieldOp: "plate", fieldValue: p.value })}>
              Every record whose plate could be {p.value}
            </button>
          </li>
        ))}
        {numbers.map((n) => (
          <li key={n}>
            <button type="button" className="link" onClick={() => onFilter({ ...EMPTY_FILTER, text: n })}>
              Every record with the number {n}
            </button>
          </li>
        ))}
      </ul>

      <h3>Nearby</h3>
      {item.eventTime === undefined ? (
        <p className="muted">This record has no time.</p>
      ) : (
        <>
          <div className="filters">
            <label>
              ± <input className="minutes" aria-label="Minutes" value={minutes} onChange={(e) => setMinutes(e.target.value)} /> min
            </label>
            <select aria-label="Nearby scope" value={scope} onChange={(e) => setScope(e.target.value as NearbyScope)}>
              <option value="place">same place</option>
              <option value="source">same source</option>
            </select>
          </div>
          {near.length === 0 ? (
            <p className="muted">No other records you hold.</p>
          ) : (
            <ul className="nearby">
              {near.map((r) => {
                const v = held[r.id as keyof typeof held]?.item;
                if (!v) return null;
                return (
                  <li key={r.id}>
                    <button type="button" className="link" onClick={() => onSelect(r.id)}>
                      {signed(r.offset)}
                    </button>{" "}
                    <span className="muted">{session.evidenceColumns(v.category, v.subtype)?.label}</span> {labelOf(session, v.source)} · {session.summary(v)}
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </aside>
  );
}

/** Which timeline entries cite this record, and adding it to one (new or existing). */
function TimelineLinks({
  session,
  player,
  item,
  onAdd,
  onOpen,
  errors,
  setErrors,
}: {
  session: Session;
  player: PlayerState;
  item: EvidenceView;
  onAdd: () => void;
  onOpen: (id: string) => void;
  errors: string[];
  setErrors: (e: string[]) => void;
}) {
  const linked = session.entriesLinking(item.id);
  const others = player.timeline.filter((e) => !linked.includes(e));
  return (
    <>
      {linked.length > 0 && (
        <ul className="pivots" aria-label="On your timeline">
          {linked.map((e) => (
            <li key={e.id}>
              <button type="button" className="link" onClick={() => onOpen(e.id)}>
                {session.formatTime(e.from)} · {e.text}
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="filters">
        <button type="button" onClick={onAdd}>
          Add to timeline
        </button>
        {others.length > 0 && (
          <select
            aria-label="Link to entry"
            value=""
            onChange={(e) => {
              const entry = others.find((x) => x.id === e.target.value);
              if (!entry) return;
              const r = session.editTimelineEntry(entry.id, { ...draftOf(entry), evidence: [...entry.evidence, item.id] });
              setErrors(r.ok ? [] : r.errors);
            }}
          >
            <option value="">link to an entry…</option>
            {others.map((e) => (
              <option key={e.id} value={e.id}>
                {session.formatTime(e.from)} · {e.text}
              </option>
            ))}
          </select>
        )}
      </div>
      {errors.map((e) => (
        <div key={e} className="error">
          {e}
        </div>
      ))}
    </>
  );
}
