import type { EvidenceView } from "../model/evidence";
import { PERSON_SECTIONS, type PersonFieldId } from "../model/person";
import type { GameTime } from "../model/time";
import type { QueryContext, Records } from "../query/context";
import { identifierMatch } from "../query/identifiers";
import { EMPTY, cellText, columnsOf } from "../query/render";

/**
 * A person's page (DESIGN §6.6): everything the player's own records say about one known person,
 * field by field. Built only from records the player holds and checks they ran.
 *
 * - Everyone gets the same fields, so a page never hints at who matters.
 * - A field nothing has filled is blank, and stays silent about how it could be filled.
 * - Every value names the records it came from. Records that disagree give separate values; the
 *   page never picks one.
 * - A check that found nothing is a result too: the field says when it was made.
 */

export interface PersonValue {
  text: string;
  /** The records that say so, in the order the player got them. */
  evidence: string[];
}

export interface PersonField {
  id: PersonFieldId;
  label: string;
  values: PersonValue[];
  /** When a check that answers this field last came back with nothing. Only when there are no values. */
  nothingOnFileAt?: GameTime;
}

export interface PersonSection {
  id: string;
  label: string;
  fields: PersonField[];
}

export interface PersonPage {
  id: string;
  label: string;
  sections: PersonSection[];
  /** The player's own notes on this person. */
  notes: string;
}

/** A completed action of the player's that answers some fields of someone's page. */
export interface PersonCheck {
  person: string;
  at: GameTime;
  fields: readonly PersonFieldId[];
}

export interface PersonInput {
  records: Records;
  ctx: QueryContext;
  /** The fields the case's subsystems can fill: the same for everyone. */
  fields: ReadonlySet<PersonFieldId>;
  checks: readonly PersonCheck[];
  notes: string;
}

const MONTH = 30 * 1440;
const YEAR = 365 * 1440;

/** A time as the page shows it: long-past ones in words, since day counts in the thousands say little. */
function when(t: GameTime, ctx: QueryContext): string {
  if (t > -YEAR) return ctx.formatTime(t);
  return t > -2 * YEAR ? `about ${Math.round(-t / MONTH)} months ago` : `about ${Math.round(-t / YEAR)} years ago`;
}

/**
 * One record's value for a field of `id`'s page. Where the record lists `id` among others (the
 * people at a contact, under `subject`), the page names the others: "with …".
 */
function valueText(id: string, v: EvidenceView, subject: string, field: { columns: readonly string[]; join?: string; note?: string }, ctx: QueryContext): string | undefined {
  const all = columnsOf(v, ctx);
  const parts = field.columns.flatMap((key) => {
    if (key === "@time") return v.eventTime === undefined ? [] : [when(v.eventTime, ctx)];
    const col = all.find((c) => c.key === key);
    if (!col) return [];
    const list = key === subject ? v.data[key] : undefined;
    const text = cellText(Array.isArray(list) ? { ...v, data: { ...v.data, [key]: list.filter((x) => x !== id) } } : v, col, ctx);
    return text === EMPTY || text === "" ? [] : [Array.isArray(list) ? `with ${text}` : text];
  });
  if (parts.length === 0) return undefined;
  return parts.join(field.join ?? ", ") + (field.note === undefined ? "" : ` (${field.note})`);
}

/** Whether a record is in this person's name: all it can say is the name. */
function inName(written: unknown, id: string, ctx: QueryContext): boolean {
  const name = ctx.entity(id)?.identifiers.find((i) => i.format === "name")?.value;
  return name !== undefined && (Array.isArray(written) ? written : [written]).some((w) => typeof w === "string" && identifierMatch("name", w, name) !== undefined);
}

export function personPage(id: string, input: PersonInput): PersonPage {
  const { ctx } = input;
  const values = new Map<PersonFieldId, PersonValue[]>();
  const records = [...input.records].sort((a, b) => a.acquiredAt - b.acquiredAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const v of records) {
    for (const about of ctx.spec(v.category, v.subtype)?.about ?? []) {
      const who = v.data[about.subject];
      const byName = ctx.spec(v.category, v.subtype)?.columns.find((c) => c.key === about.subject)?.format === "name";
      if (byName ? !inName(who, id, ctx) : !(Array.isArray(who) ? who.includes(id) : who === id)) continue;
      for (const [field, f] of Object.entries(about.fields) as [PersonFieldId, (typeof about.fields)[PersonFieldId]][]) {
        if (!f) continue;
        const text = valueText(id, v, about.subject, f, ctx);
        if (text === undefined) continue;
        const list = values.get(field) ?? [];
        const same = list.find((x) => x.text === text);
        if (same) same.evidence.push(v.id);
        else list.push({ text, evidence: [v.id] });
        values.set(field, list);
      }
    }
  }
  const sections: PersonSection[] = [];
  for (const s of PERSON_SECTIONS) {
    const fields: PersonField[] = [];
    for (const f of s.fields) {
      if (!input.fields.has(f.id)) continue;
      const vals = values.get(f.id) ?? [];
      const checked = input.checks.filter((c) => c.person === id && (c.fields as readonly string[]).includes(f.id)).map((c) => c.at);
      fields.push({ id: f.id, label: f.label, values: vals, ...(vals.length === 0 && checked.length ? { nothingOnFileAt: Math.max(...checked) } : {}) });
    }
    if (fields.length) sections.push({ id: s.id, label: s.label, fields });
  }
  return { id, label: ctx.entity(id)?.label ?? id, sections, notes: input.notes };
}
