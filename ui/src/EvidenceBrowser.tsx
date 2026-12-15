import { useMemo, useState } from "react";
import type { ColumnSpec, EvidenceView, PlayerState, Session } from "../../engine/public";
import { labelOf } from "./useSession";

interface Props {
  session: Session;
  player: PlayerState;
  /** Narrow to these items (one inbox delivery). */
  only: { label: string; ids: readonly string[] } | null;
  onClearOnly: () => void;
}

type Sort = { key: string; dir: 1 | -1 };

/** Fixed columns before the subsystem's own. */
const TIME: ColumnSpec = { key: "@time", label: "Time", format: "time" };
const SOURCE: ColumnSpec = { key: "@source", label: "Source", format: "text" };

/**
 * Held evidence as record tables, one tab per kind of record (camera vehicles, plate reads,
 * registrations...). Columns come from the subsystem registry; text filter, source filter, time
 * range and click-to-sort.
 */
export function EvidenceBrowser({ session, player, only, onClearOnly }: Props) {
  const all = useMemo(() => Object.values(player.evidence).map((e) => e.item), [player.evidence]);
  const kinds = useMemo(() => {
    const m = new Map<string, number>();
    for (const v of all) m.set(`${v.category}/${v.subtype}`, (m.get(`${v.category}/${v.subtype}`) ?? 0) + 1);
    return [...m.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [all]);

  const [kindPick, setKind] = useState("");
  const kind = kinds.some(([k]) => k === kindPick) ? kindPick : (kinds[0]?.[0] ?? "");
  const [text, setText] = useState("");
  const [source, setSource] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [sort, setSort] = useState<Sort>({ key: "@time", dir: 1 });

  if (kinds.length === 0) {
    return (
      <section className="panel evidence">
        <h2>Evidence</h2>
        <p className="muted">No records yet. Request footage or records, then wait for results.</p>
      </section>
    );
  }

  const [category, subtype] = kind.split("/") as [string, string];
  const spec = session.evidenceColumns(category, subtype);
  const columns = [TIME, SOURCE, ...(spec?.columns ?? [])];
  const onlyIds = only ? new Set(only.ids) : undefined;
  const ofKind = all.filter((v) => v.category === category && v.subtype === subtype && (!onlyIds || onlyIds.has(v.id)));
  const sources = [...new Set(ofKind.map((v) => v.source))].sort();

  const fromT = from.trim() ? session.parseTime(from) : undefined;
  const toT = to.trim() ? session.parseTime(to) : undefined;
  const timeError = [fromT, toT].find((x): x is { error: string } => typeof x === "object");

  const cell = (v: EvidenceView, c: ColumnSpec): string => {
    if (c.key === "@time") return v.eventTime === undefined ? "" : session.formatTime(v.eventTime);
    if (c.key === "@source") return labelOf(session, v.source);
    const x = v.data[c.key];
    if (x === null || x === undefined) return "—";
    if (c.format === "time" && typeof x === "number") return session.formatTime(x);
    if (c.format === "enum" && typeof x === "string") return x.replace(/_/g, " ");
    return typeof x === "object" ? JSON.stringify(x) : String(x);
  };
  const sortValue = (v: EvidenceView, c: ColumnSpec): string | number => {
    if (c.key === "@time") return v.eventTime ?? -Infinity;
    const x = c.key === "@source" ? undefined : v.data[c.key];
    if (c.format === "time" || c.format === "number") return typeof x === "number" ? x : -Infinity;
    return cell(v, c);
  };

  const needle = text.trim().toLowerCase();
  const rows = ofKind
    .filter((v) => !source || v.source === source)
    .filter((v) => typeof fromT !== "number" || (v.eventTime ?? -Infinity) >= fromT)
    .filter((v) => typeof toT !== "number" || (v.eventTime ?? Infinity) <= toT)
    .filter((v) => !needle || columns.some((c) => cell(v, c).toLowerCase().includes(needle)));
  const sortCol = columns.find((c) => c.key === sort.key) ?? TIME;
  rows.sort((a, b) => {
    const x = sortValue(a, sortCol);
    const y = sortValue(b, sortCol);
    return (x < y ? -1 : x > y ? 1 : a.id < b.id ? -1 : 1) * sort.dir;
  });

  const clickSort = (key: string) => setSort((s) => (s.key === key ? { key, dir: s.dir === 1 ? -1 : 1 } : { key, dir: 1 }));

  return (
    <section className="panel evidence">
      <h2>Evidence</h2>
      <div className="tabs" role="tablist">
        {kinds.map(([k, n]) => {
          const [c, s] = k.split("/") as [string, string];
          return (
            <button key={k} type="button" role="tab" aria-selected={k === kind} className={k === kind ? "tab active" : "tab"} onClick={() => setKind(k)}>
              {session.evidenceColumns(c, s)?.label ?? k} ({n})
            </button>
          );
        })}
      </div>
      {only && (
        <div className="only">
          Showing only: {only.label}{" "}
          <button type="button" className="link" onClick={onClearOnly}>
            show all
          </button>
        </div>
      )}
      <div className="filters">
        <label>
          Filter <input value={text} onChange={(e) => setText(e.target.value)} placeholder="plate, color…" />
        </label>
        <label>
          Source{" "}
          <select value={source} onChange={(e) => setSource(e.target.value)}>
            <option value="">all</option>
            {sources.map((s) => (
              <option key={s} value={s}>
                {labelOf(session, s)}
              </option>
            ))}
          </select>
        </label>
        <label>
          From <input className="time" value={from} onChange={(e) => setFrom(e.target.value)} placeholder="D-1 21:00" />
        </label>
        <label>
          To <input className="time" value={to} onChange={(e) => setTo(e.target.value)} placeholder="D-1 22:00" />
        </label>
        {timeError && <span className="error">{timeError.error}</span>}
      </div>
      <p className="muted">
        {rows.length} of {ofKind.length} {spec?.label.toLowerCase() ?? "records"}
      </p>
      <table className="records">
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.key} onClick={() => clickSort(c.key)} aria-sort={sort.key === c.key ? (sort.dir === 1 ? "ascending" : "descending") : "none"}>
                {c.label}
                {sort.key === c.key ? (sort.dir === 1 ? " ▲" : " ▼") : ""}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((v) => (
            <tr key={v.id}>
              {columns.map((c) => (
                <td key={c.key} className={c.format === "plate" ? "plate" : undefined}>
                  {cell(v, c)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
