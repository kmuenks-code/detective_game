import type { BakedCase } from "../../engine/bake/bake";
import { caseTimeFormatter } from "../../engine/model/calendar";
import { placementsOf, type Placement } from "../../engine/model/event-types";
import { parseId } from "../../engine/model/ids";

/**
 * Co-presence report (`case:check --copresence`): pairs of characters that the log places at the
 * same location at overlapping times, with no event that has both of them as actors around then.
 *
 * Not an error. Knowledge only comes from events (CASE_AUTHORING §6.3), so two people at the same
 * place at once learn nothing about each other unless an event says so. The report is a prompt
 * to confirm that they really didn't see each other (then list one in the other's event `unseen`),
 * or to log the encounter. Background events (colleagues on the same shift) are left out: there is
 * nothing for an author to review in them.
 */

export interface CopresenceNote {
  a: string;
  b: string;
  location: string;
  /** The first overlap. */
  from: number;
  to: number;
  eventA: string;
  eventB: string;
  /** Further overlaps of the same pair at the same place. */
  more: number;
}

const isCharacter = (id: string) => parseId(id)?.kind === "char";

export function findCopresence(b: BakedCase): CopresenceNote[] {
  const byLocation = new Map<string, Placement[]>();
  const together = new Map<string, { t: number; tEnd: number }[]>(); // "a|b" → events with both
  for (const e of b.events) {
    const people = [...new Set(e.actors.filter(isCharacter))].sort();
    for (let i = 0; i < people.length; i++) {
      for (let j = i + 1; j < people.length; j++) {
        const k = `${people[i]}|${people[j]}`;
        const list = together.get(k) ?? [];
        list.push({ t: e.t, tEnd: e.tEnd ?? e.t });
        together.set(k, list);
      }
    }
    if (b.generatedBy.has(e.id)) continue;
    for (const p of placementsOf(b.vocabulary, e)) {
      if (!isCharacter(p.entity)) continue;
      const list = byLocation.get(p.location) ?? [];
      list.push(p);
      byLocation.set(p.location, list);
    }
  }

  const unseen = new Map<string, readonly string[]>();
  for (const e of b.events) if (e.unseen?.length) unseen.set(e.id, e.unseen);
  const reviewed = (p: Placement, q: Placement) => (unseen.get(p.eventId)?.includes(q.entity) ?? false) || (unseen.get(q.eventId)?.includes(p.entity) ?? false);

  const notes = new Map<string, CopresenceNote>();
  for (const [location, list] of [...byLocation].sort(([x], [y]) => (x < y ? -1 : 1))) {
    list.sort((p, q) => p.t - q.t || p.tEnd - q.tEnd || (p.eventId < q.eventId ? -1 : 1));
    for (let i = 0; i < list.length; i++) {
      const p = list[i]!;
      for (let j = i + 1; j < list.length; j++) {
        const q = list[j]!;
        if (q.t > p.tEnd) break;
        if (p.entity === q.entity || reviewed(p, q)) continue;
        const [a, c] = p.entity < q.entity ? [p, q] : [q, p];
        const from = Math.max(p.t, q.t);
        const to = Math.min(p.tEnd, q.tEnd);
        const met = (together.get(`${a.entity}|${c.entity}`) ?? []).some((x) => x.t <= to && from <= x.tEnd);
        if (met) continue;
        const key = `${a.entity}|${c.entity}|${location}`;
        const prev = notes.get(key);
        if (prev) prev.more++;
        else notes.set(key, { a: a.entity, b: c.entity, location, from, to, eventA: a.eventId, eventB: c.eventId, more: 0 });
      }
    }
  }
  return [...notes.values()].sort((x, y) => x.from - y.from || (x.a < y.a ? -1 : 1));
}

export function formatCopresence(b: BakedCase, notes: readonly CopresenceNote[]): string[] {
  const t = caseTimeFormatter(b.manifest);
  return notes.map((n) => {
    const when = n.from === n.to ? `at ${t(n.from)}` : `${t(n.from)} to ${t(n.to)}`;
    const again = n.more ? `; ${n.more} more time${n.more === 1 ? "" : "s"} there` : "";
    return `${n.a} and ${n.b} are both at ${n.location} ${when} (${n.eventA}, ${n.eventB}) with no event between them${again}`;
  });
}
