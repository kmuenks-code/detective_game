import type { NotebookEntry, NotebookEntryData } from "../model/notebook";
import type { QueryContext } from "../query/context";

/**
 * The player's notebook (DESIGN §6.6): checking entries, tidying tags, and searching everything the
 * player wrote. Reads only player data, like the timeline and the board.
 */

/** Problems with an entry, in words for the player. */
export function checkNotebookEntry(e: NotebookEntryData, ctx: QueryContext, holds: (evidenceId: string) => boolean): string[] {
  return [
    ...e.entities.filter((id) => !ctx.entity(id)).map((id) => `You don't know "${id}"`),
    ...e.evidence.filter((id) => !holds(id)).map((id) => `You don't hold record "${id}"`),
  ];
}

/** The entry as stored: duplicates in its lists removed, order kept. */
export function normalizeNotebookEntry(id: string, at: number, e: NotebookEntryData): NotebookEntry {
  return { id, at, kind: e.kind, text: e.text, entities: [...new Set(e.entities)], evidence: [...new Set(e.evidence)], ...(e.answer !== undefined ? { answer: e.answer } : {}) };
}

export function nextNotebookId(entries: readonly NotebookEntry[]): string {
  return `n${Math.max(0, ...entries.map((e) => Number(e.id.slice(1)))) + 1}`;
}

/** Tags without repeats, ignoring case, each spelled as the player first spelled it on any record. */
export function tidyTags(tags: readonly string[], inUse: readonly string[]): string[] {
  const spelling = new Map<string, string>();
  for (const t of [...inUse, ...tags]) if (!spelling.has(t.toLowerCase())) spelling.set(t.toLowerCase(), t);
  return [...new Set(tags.map((t) => spelling.get(t.toLowerCase())!))];
}

export interface TagCount {
  tag: string;
  count: number;
}

/** Every tag in use and how many records have it, by name. */
export function tagCounts(records: readonly { tags: readonly string[] }[]): TagCount[] {
  const counts = new Map<string, number>();
  for (const r of records) for (const t of r.tags) counts.set(t, (counts.get(t) ?? 0) + 1);
  const key = (t: string) => t.toLowerCase();
  return [...counts].map(([tag, count]) => ({ tag, count })).sort((a, b) => (key(a.tag) < key(b.tag) ? -1 : 1));
}

/** Whether every word of `find` appears somewhere in `texts` (case ignored). An empty search finds everything. */
export function found(find: string, texts: readonly (string | undefined)[]): boolean {
  const hay = texts.filter((t) => t !== undefined).join("\n").toLowerCase();
  return find.toLowerCase().split(/\s+/).every((w) => hay.includes(w));
}
