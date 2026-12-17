import type { EvidenceQueryInput, Session, SortSpec } from "../../engine/public";

/**
 * The evidence browser's filter as the player edits it (strings straight from the inputs), and its
 * translation to and from an engine query. Saved filters store the query; applying one turns it
 * back into this.
 */
export interface Filter {
  text: string;
  /** "" for every kind, else `category/subtype`. */
  kind: string;
  source: string;
  place: string;
  /** An entity id: the pivot. */
  involving: string;
  from: string;
  to: string;
  /** One column filter. */
  fieldKey: string;
  fieldOp: "contains" | "eq" | "plate";
  fieldValue: string;
  /** Only records the player flagged. */
  flagged: boolean;
  /** One of the player's tags, or "". */
  tag: string;
  /** Narrowed to a set of records (one inbox delivery, one group). */
  only: { label: string; ids: readonly string[] } | null;
  sort: SortSpec;
}

export const EMPTY_FILTER: Filter = {
  text: "",
  kind: "",
  source: "",
  place: "",
  involving: "",
  from: "",
  to: "",
  fieldKey: "",
  fieldOp: "contains",
  fieldValue: "",
  flagged: false,
  tag: "",
  only: null,
  sort: { key: "@time", dir: 1 },
};

export function toQuery(f: Filter, session: Session): { query: EvidenceQueryInput; errors: string[] } {
  const q: EvidenceQueryInput = { sort: f.sort };
  const errors: string[] = [];
  if (f.text.trim()) q.text = f.text.trim();
  if (f.kind) {
    const [category, subtype] = f.kind.split("/") as [string, string];
    q.kinds = [{ category, subtype }];
  }
  if (f.source) q.sources = [f.source];
  if (f.place) q.places = [f.place];
  if (f.involving) q.involving = [f.involving];
  const window: { from?: number; to?: number } = {};
  for (const [k, s] of [["from", f.from], ["to", f.to]] as const) {
    if (!s.trim()) continue;
    const t = session.parseTime(s);
    if (typeof t === "number") window[k] = t;
    else errors.push(t.error);
  }
  if (window.from !== undefined || window.to !== undefined) q.window = window;
  if (f.fieldKey && f.fieldValue.trim()) q.fields = [{ key: f.fieldKey, op: f.fieldOp, value: f.fieldValue.trim() }];
  if (f.flagged) q.flagged = true;
  if (f.tag) q.tags = [f.tag];
  if (f.only) q.ids = [...f.only.ids];
  return { query: q, errors };
}

export function fromQuery(q: EvidenceQueryInput, session: Session, label: string): Filter {
  const field = q.fields?.[0];
  const kind = q.kinds?.[0];
  return {
    text: q.text ?? "",
    kind: kind ? `${kind.category}/${kind.subtype}` : "",
    source: q.sources?.[0] ?? "",
    place: q.places?.[0] ?? "",
    involving: q.involving?.[0] ?? "",
    from: q.window?.from === undefined ? "" : session.formatTime(q.window.from),
    to: q.window?.to === undefined ? "" : session.formatTime(q.window.to),
    fieldKey: field?.key ?? "",
    fieldOp: field?.op ?? "contains",
    fieldValue: field?.value ?? "",
    flagged: q.flagged ?? false,
    tag: q.tags?.[0] ?? "",
    only: q.ids ? { label, ids: q.ids } : null,
    sort: q.sort ?? EMPTY_FILTER.sort,
  };
}

/** Narrows to records involving one entity, keeping nothing else. */
export function pivotOn(id: string): Filter {
  return { ...EMPTY_FILTER, involving: id };
}
