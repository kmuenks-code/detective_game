import type { EvidenceView } from "../model/evidence";
import { heightBand } from "../model/person";
import type { ColumnSpec } from "../subsystems/types";
import { labelIn, type QueryContext } from "./context";

/**
 * How a record's values read as text: the same for the evidence browser's cells, text search,
 * grouping and sorting, so what the player searches is exactly what they see.
 *
 * Fixed columns every record has: `@time` (event time), `@acquired`, `@source`, `@kind`, `@place`,
 * `@person`. The rest are the kind's own columns (`EvidenceSpec.columns`).
 */

export const FIXED_COLUMNS: readonly ColumnSpec[] = [
  { key: "@time", label: "Time", format: "time" },
  { key: "@kind", label: "Record", format: "text" },
  { key: "@source", label: "Source", format: "entity" },
  { key: "@place", label: "Place", format: "entity" },
  { key: "@person", label: "People", format: "entity" },
  { key: "@acquired", label: "Acquired", format: "time" },
];

export const EMPTY = "—";

/** `6'0" (183 cm), tall`: the last word is the one a camera record would use. */
function heightText(cm: number): string {
  const inches = Math.round(cm / 2.54);
  return `${Math.floor(inches / 12)}'${inches % 12}" (${cm} cm), ${heightBand(cm)}`;
}

/** `$1,234.50`, with a minus for money out. */
export function moneyText(dollars: number): string {
  const cents = Math.round(Math.abs(dollars) * 100);
  const whole = String(Math.floor(cents / 100)).replace(/\B(?=(\d{3})+$)/g, ",");
  return `${dollars < 0 && cents > 0 ? "−" : ""}$${whole}.${String(cents % 100).padStart(2, "0")}`;
}

/** The last digits of an account, as a receipt shows them. */
export const accountText = (ending: string): string => `••${ending}`;

/** The raw value of a column: fixed columns from the record, others from its data. */
export function rawValue(v: EvidenceView, key: string): unknown {
  switch (key) {
    case "@time":
      return v.eventTime ?? null;
    case "@acquired":
      return v.acquiredAt;
    case "@source":
      return v.source;
    case "@place":
      return v.locations;
    case "@person":
      return v.characters;
    case "@kind":
      return `${v.category}/${v.subtype}`;
    default:
      return Object.hasOwn(v.data, key) ? v.data[key] : undefined;
  }
}

/** Each shown value of a column (lists give one per entry). Empty when the record has none. */
export function cellValues(v: EvidenceView, c: ColumnSpec, ctx: QueryContext): string[] {
  if (c.key === "@kind") return [ctx.spec(v.category, v.subtype)?.label ?? `${v.category}/${v.subtype}`];
  const x = rawValue(v, c.key);
  const one = (y: unknown): string | undefined => {
    if (y === null || y === undefined || y === "") return undefined;
    if (c.format === "entity" && typeof y === "string") return labelIn(ctx, y);
    if (c.format === "phone" && c.showOwner && typeof y === "string") {
      const owner = ctx.phoneOwner?.(y);
      return owner === undefined ? y : `${y} (${owner})`;
    }
    if (c.format === "time" && typeof y === "number") return ctx.formatTime(y);
    if (c.format === "enum" && typeof y === "string") return y.replace(/_/g, " ");
    if (c.format === "height" && typeof y === "number") return heightText(y);
    if (c.format === "weight" && typeof y === "number") return `${Math.round(y / 0.45359237)} lb (${y} kg)`;
    if (c.format === "money" && typeof y === "number") return moneyText(y);
    if (c.format === "account" && typeof y === "string") return accountText(y);
    return typeof y === "object" ? JSON.stringify(y) : String(y);
  };
  const list = Array.isArray(x) ? x.map(one) : [one(x)];
  return list.filter((s): s is string => s !== undefined);
}

/** A column's value as one cell of text. */
export function cellText(v: EvidenceView, c: ColumnSpec, ctx: QueryContext): string {
  const vals = cellValues(v, c, ctx);
  return vals.length ? vals.join(", ") : EMPTY;
}

/** Every column a record shows: the fixed ones, then its kind's own. */
export function columnsOf(v: EvidenceView, ctx: QueryContext): readonly ColumnSpec[] {
  return [...FIXED_COLUMNS, ...(ctx.spec(v.category, v.subtype)?.columns ?? [])];
}

/** The record's own columns as `Label: value` pairs, for one-line summaries. Empty values left out. */
export function summary(v: EvidenceView, ctx: QueryContext): string {
  const cols = ctx.spec(v.category, v.subtype)?.columns ?? [];
  return cols
    .map((c) => [c.label, cellText(v, c, ctx)] as const)
    .filter(([, t]) => t !== EMPTY)
    .map(([l, t]) => `${l}: ${t}`)
    .join(" · ");
}

/** The value a column sorts by: numbers for times and numbers, else the shown text. */
export function sortValue(v: EvidenceView, c: ColumnSpec, ctx: QueryContext): number | string | undefined {
  const x = rawValue(v, c.key);
  if (c.format === "time" || c.format === "number" || c.format === "height" || c.format === "weight" || c.format === "money") return typeof x === "number" ? x : undefined;
  const t = cellText(v, c, ctx);
  return t === EMPTY ? undefined : t.toLowerCase();
}
