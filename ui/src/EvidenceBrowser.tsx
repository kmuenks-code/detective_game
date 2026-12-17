import { useMemo, useState } from "react";
import type { ColumnSpec, EvidenceView, PlayerState, Session } from "../../engine/public";
import { FIXED_COLUMNS } from "../../engine/public";
import { Feed } from "./Feed";
import { EMPTY_FILTER, type Filter, toQuery } from "./filter";
import { GroupTable } from "./GroupTable";
import { matchWords } from "./parts";
import { RecordDetail } from "./RecordDetail";
import { SavedFilters } from "./SavedFilters";
import { labelOf } from "./useSession";

interface Props {
  session: Session;
  player: PlayerState;
  filter: Filter;
  setFilter: (f: Filter) => void;
  /** The open record (shared, so other workspaces can open one). */
  selected: string | null;
  setSelected: (id: string | null) => void;
  onAddToTimeline: (evidenceId: string) => void;
  /** Start a notebook question about a record. */
  onWrite: (evidenceId: string) => void;
  onShowCard: (cardId: string) => void;
  onOpenEntry: (entryId: string) => void;
  onOpenPerson: (id: string) => void;
  onShownTo: () => void;
}

const PAGE = 200;
/** The kind of record that can also be read as a feed. */
const POSTS = "social/post";
const fixed = (key: string) => FIXED_COLUMNS.find((c) => c.key === key)!;
const SUMMARY: ColumnSpec = { key: "@summary", label: "Details", format: "text" };
/** Columns that hold a plate or number, which can be followed to other records. */
const isNumber = (c: ColumnSpec) => c.format === "plate" || c.format === "phone" || c.format === "account";

/**
 * Every record the player holds, in one browser (DESIGN §6.5, §7): search across all kinds; filter
 * by kind, source, place, time, one column, or "involving" a known entity (the pivot); sort; group
 * by a column; open a record for its details and what else was nearby; save filters. It shows
 * how a record matched (the plate, the source…) but never whether it matters.
 */
export function EvidenceBrowser({ session, player, filter, setFilter, selected, setSelected, onAddToTimeline, onWrite, onShowCard, onOpenEntry, onOpenPerson, onShownTo }: Props) {
  const [groupKey, setGroupKey] = useState("");
  const [shown, setShown] = useState(PAGE);
  const [asFeed, setAsFeed] = useState(true);
  const set = (patch: Partial<Filter>) => {
    setShown(PAGE);
    setFilter({ ...filter, ...patch });
  };

  const all = useMemo(() => Object.values(player.evidence).map((e) => e.item), [player.evidence]);
  const byId = useMemo(() => new Map(all.map((v) => [v.id as string, v])), [all]);
  const kinds = useMemo(() => {
    const counts = new Map<string, number>();
    for (const v of all) counts.set(`${v.category}/${v.subtype}`, (counts.get(`${v.category}/${v.subtype}`) ?? 0) + 1);
    return session
      .evidenceKinds()
      .map((k) => ({ key: `${k.category}/${k.subtype}`, label: k.label, columns: k.columns, count: counts.get(`${k.category}/${k.subtype}`) ?? 0 }))
      .filter((k) => k.count > 0);
  }, [all, session]);

  const { query, errors } = toQuery(filter, session);
  const result = useMemo(() => session.query(query), [session, player, JSON.stringify(query)]);
  const rows = result.rows.map((r) => ({ v: byId.get(r.id)!, matches: r.matches })).filter((r) => r.v);

  if (all.length === 0) {
    return (
      <section className="panel evidence">
        <h2>Evidence</h2>
        <p className="muted">No records yet. Request footage or records, then wait for results.</p>
      </section>
    );
  }

  const kind = kinds.find((k) => k.key === filter.kind);
  const columns: ColumnSpec[] = kind
    ? [fixed("@time"), fixed("@source"), ...kind.columns]
    : [fixed("@time"), fixed("@kind"), fixed("@source"), fixed("@place"), SUMMARY];
  // Columns to filter or group by: the kind's own, or every kind's (by key) when showing all.
  const kindColumns = new Map<string, ColumnSpec>();
  for (const k of kind ? [kind] : kinds) for (const c of k.columns) if (!kindColumns.has(c.key)) kindColumns.set(c.key, c);
  const groupKeys: ColumnSpec[] = [fixed("@source"), fixed("@place"), fixed("@person"), { key: "@day", label: "Day", format: "text" }, fixed("@kind"), ...kindColumns.values()];
  const sources = [...new Set(all.map((v) => v.source))].sort((a, b) => labelOf(session, a).localeCompare(labelOf(session, b)));
  const places = [...new Set(all.flatMap((v) => v.locations))].sort((a, b) => labelOf(session, a).localeCompare(labelOf(session, b)));
  const tags = session.tags();
  const known = player.knownEntities.map((id) => session.entityCard(id)).filter((c) => c !== undefined);

  const cell = (v: EvidenceView, c: ColumnSpec) => (c.key === "@summary" ? session.summary(v) : session.cellText(v, c));
  const clickSort = (key: string) => {
    if (key === "@summary") return;
    set({ sort: filter.sort.key === key ? { key, dir: filter.sort.dir === 1 ? -1 : 1 } : { key, dir: 1 } });
  };
  const pivotCell = (v: EvidenceView, c: ColumnSpec) => {
    if (c.format === "plate") {
      const plate = v.data[c.key];
      if (typeof plate === "string") set({ fieldKey: c.key, fieldOp: "plate", fieldValue: plate, kind: "", only: null });
    }
    // A number can stand in several columns (who called, who was called), so this searches them all.
    if (c.format === "phone" || c.format === "account") {
      const number = v.data[c.key];
      if (typeof number === "string") setFilter({ ...EMPTY_FILTER, text: number });
    }
  };
  const selectedItem = selected ? byId.get(selected) : undefined;

  return (
    <div className={selectedItem ? "browser with-detail" : "browser"}>
      <section className="panel evidence">
        <h2>Evidence</h2>
        <div className="tabs" role="tablist">
          <button type="button" role="tab" aria-selected={!filter.kind} className={!filter.kind ? "tab active" : "tab"} onClick={() => set({ kind: "", fieldKey: "" })}>
            All records ({all.length})
          </button>
          {kinds.map((k) => (
            <button key={k.key} type="button" role="tab" aria-selected={k.key === filter.kind} className={k.key === filter.kind ? "tab active" : "tab"} onClick={() => set({ kind: k.key })}>
              {k.label} ({k.count})
            </button>
          ))}
        </div>

        <div className="filters">
          <label>
            Search <input className="search" value={filter.text} onChange={(e) => set({ text: e.target.value })} placeholder="search all records…" />
          </label>
          <label>
            Involving{" "}
            <select value={filter.involving} onChange={(e) => set({ involving: e.target.value })}>
              <option value="">anyone or anything</option>
              {known
                .sort((a, b) => a.label.localeCompare(b.label))
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
            </select>
          </label>
          <label>
            Source{" "}
            <select value={filter.source} onChange={(e) => set({ source: e.target.value })}>
              <option value="">all</option>
              {sources.map((s) => (
                <option key={s} value={s}>
                  {labelOf(session, s)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Place{" "}
            <select value={filter.place} onChange={(e) => set({ place: e.target.value })}>
              <option value="">all</option>
              {places.map((s) => (
                <option key={s} value={s}>
                  {labelOf(session, s)}
                </option>
              ))}
            </select>
          </label>
          <label>
            From <input className="time" value={filter.from} onChange={(e) => set({ from: e.target.value })} placeholder="D-1 21:00" />
          </label>
          <label>
            To <input className="time" value={filter.to} onChange={(e) => set({ to: e.target.value })} placeholder="D-1 22:00" />
          </label>
        </div>
        <div className="filters">
          <label>
            Column{" "}
            <select value={filter.fieldKey} onChange={(e) => set({ fieldKey: e.target.value, fieldOp: kindColumns.get(e.target.value)?.format === "plate" ? "plate" : "contains" })}>
              <option value="">—</option>
              {[...kindColumns.values()].map((c) => (
                <option key={c.key} value={c.key}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
          {filter.fieldKey && (
            <>
              <select aria-label="Match" value={filter.fieldOp} onChange={(e) => set({ fieldOp: e.target.value as Filter["fieldOp"] })}>
                <option value="contains">contains</option>
                <option value="eq">is</option>
                {kindColumns.get(filter.fieldKey)?.format === "plate" && <option value="plate">plate could be</option>}
              </select>
              <input aria-label="Value" value={filter.fieldValue} onChange={(e) => set({ fieldValue: e.target.value })} placeholder={filter.fieldOp === "plate" ? "AB?-12*" : ""} />
            </>
          )}
          <label>
            <input type="checkbox" checked={filter.flagged} onChange={(e) => set({ flagged: e.target.checked })} /> Flagged
          </label>
          {(tags.length > 0 || filter.tag) && (
            <label>
              Tag{" "}
              <select value={filter.tag} onChange={(e) => set({ tag: e.target.value })}>
                <option value="">any</option>
                {/* A saved filter can name a tag no record has any more. */}
                {filter.tag && !tags.some((t) => t.tag === filter.tag) && <option value={filter.tag}>{filter.tag}</option>}
                {tags.map((t) => (
                  <option key={t.tag} value={t.tag}>
                    {t.tag} ({t.count})
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            Group by{" "}
            <select value={groupKey} onChange={(e) => setGroupKey(e.target.value)}>
              <option value="">—</option>
              {groupKeys.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={() => {
              setFilter({ ...EMPTY_FILTER, kind: filter.kind });
              setGroupKey("");
            }}
          >
            Clear filters
          </button>
        </div>
        <SavedFilters session={session} player={player} filter={filter} query={query} setFilter={(f) => {
            setShown(PAGE);
            setFilter(f);
          }}
        />

        {filter.only && (
          <div className="only">
            Showing only: {filter.only.label}{" "}
            <button type="button" className="link" onClick={() => set({ only: null })}>
              show all
            </button>
          </div>
        )}
        {errors.map((e) => (
          <div key={e} className="error">
            {e}
          </div>
        ))}
        <p className="muted" aria-live="polite">
          {rows.length} of {all.length} records
          {filter.kind === POSTS && !groupKey && (
            <>
              {" · "}
              <button type="button" className="link" onClick={() => setAsFeed(!asFeed)}>
                {asFeed ? "show as a table" : "show as a feed"}
              </button>
            </>
          )}
        </p>

        {groupKey ? (
          <GroupTable
            session={session}
            query={query}
            groupKey={groupKey}
            label={groupKeys.find((c) => c.key === groupKey)?.label ?? groupKey}
            onPick={(label, ids) => {
              setGroupKey("");
              set({ only: { label, ids } });
            }}
          />
        ) : (
          <>
            {filter.kind === POSTS && asFeed ? (
              <Feed session={session} posts={rows.slice(0, shown).map((r) => r.v)} selected={selected} onSelect={setSelected} />
            ) : (
            <div className="records-scroll">
              <table className="records">
                <thead>
                  <tr>
                    {columns.map((c) => (
                      <th key={c.key} onClick={() => clickSort(c.key)} aria-sort={filter.sort.key === c.key ? (filter.sort.dir === 1 ? "ascending" : "descending") : "none"}>
                        {c.label}
                        {filter.sort.key === c.key ? (filter.sort.dir === 1 ? " ▲" : " ▼") : ""}
                      </th>
                    ))}
                    {filter.involving && <th>Involves</th>}
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(0, shown).map(({ v, matches }) => (
                    <tr key={v.id} className={v.id === selected ? "selected" : undefined} onClick={() => setSelected(v.id === selected ? null : v.id)}>
                      {columns.map((c, i) => (
                        <td key={c.key} className={isNumber(c) ? "plate" : c.format === "money" ? "money" : c.key === "@summary" ? "summary" : undefined}>
                          {i === 0 && player.evidence[v.id]?.flagged && (
                            <span className="flag" role="img" aria-label="flagged">
                              ⚑{" "}
                            </span>
                          )}
                          {isNumber(c) && typeof v.data[c.key] === "string" ? (
                            <button
                              type="button"
                              className="link"
                              title={c.format === "plate" ? "Records whose plate could be this" : c.format === "account" ? "Records with these digits" : "Records with this number"}
                              onClick={(e) => {
                                e.stopPropagation();
                                pivotCell(v, c);
                              }}
                            >
                              {cell(v, c)}
                            </button>
                          ) : (
                            cell(v, c)
                          )}
                        </td>
                      ))}
                      {filter.involving && <td className="muted">{matchWords(matches)}</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            )}
            {rows.length > shown && (
              <button type="button" className="more" onClick={() => setShown(shown + PAGE)}>
                Show {Math.min(PAGE, rows.length - shown)} more
              </button>
            )}
          </>
        )}
      </section>
      {selectedItem && (
        <RecordDetail
          session={session}
          player={player}
          item={selectedItem}
          onClose={() => setSelected(null)}
          onSelect={setSelected}
          onAddToTimeline={() => onAddToTimeline(selectedItem.id)}
          onWrite={() => onWrite(selectedItem.id)}
          onShowCard={onShowCard}
          onOpenEntry={onOpenEntry}
          onOpenPerson={onOpenPerson}
          onShownTo={onShownTo}
          onFilter={(f) => {
            setShown(PAGE);
            setFilter(f);
          }}
        />
      )}
    </div>
  );
}
