import type { BakedCase } from "../../engine/bake/bake";
import { caseTimeFormatter } from "../../engine/model/calendar";
import { placementsOf } from "../../engine/model/event-types";
import { PhoneLife, phoneOwner, StoryLog } from "../../engine/generators/phone-life";
import { parseId } from "../../engine/model/ids";
import { findingAt, type Finding } from "./types";

/**
 * Where was their phone? A story event that puts someone somewhere says nothing about their phone
 * unless the phone is one of its actors. Left out, location records give the phone an ordinary day
 * meanwhile, which can look like an alibi the author never meant. So the event either lists the
 * phone, or the log says where it was instead: switched off, left lying (`phone_stationary`), or
 * an actor of another event at that moment. A warning, since only the author knows.
 */
export function checkPhones(b: BakedCase): Finding[] {
  if (!b.manifest.subsystems.includes("location_data" as never)) return [];
  const generated = { has: (id: string) => b.generatedBy.has(id) || b.derivedBy.has(id) };
  const life = PhoneLife.of(b);
  const story = new StoryLog(b, b.events);
  const background = new Set(b.generatedEntities.map((e) => e.id as string));
  const phoneOf = new Map<string, string>();
  for (const e of b.entities.values()) {
    if (e.kind !== "phone" || e.links.some((l) => parseId(l.to)?.kind === "org")) continue;
    const who = phoneOwner(e);
    if (who && !background.has(who) && b.entities.get(who)?.attrs["outOfArea"] !== true) phoneOf.set(who, e.id);
  }
  /** When each phone is in some story event, on the move included. */
  const accounted = new Map<string, { from: number; to: number }[]>();
  for (const e of b.events) {
    if (generated.has(e.id) || placementsOf(b.vocabulary, e).length === 0) continue;
    for (const a of e.actors) if (parseId(a)?.kind === "phone") accounted.set(a, [...(accounted.get(a) ?? []), { from: e.t, to: e.tEnd ?? e.t }]);
  }
  const at = caseTimeFormatter(b.manifest);
  // Events a series makes are reported once, where the first of them was authored.
  const missing = new Map<string, { eventId: string; who: string; t: number; count: number }>();
  for (const e of b.events) {
    if (generated.has(e.id)) continue;
    for (const p of placementsOf(b.vocabulary, e)) {
      const phone = phoneOf.get(p.entity);
      if (!phone || e.actors.includes(phone as never) || !life.towerOf.has(p.location)) continue;
      const elsewhere = (accounted.get(phone) ?? []).some((f) => f.from <= p.tEnd && p.t <= f.to);
      if (elsewhere || story.silent(phone, p.t) || story.silent(phone, p.tEnd)) continue;
      const o = b.origins.get(e.id);
      const key = `${o ? `${o.file}:${o.path}` : e.id}|${p.entity}`;
      const seen = missing.get(key);
      if (seen) seen.count++;
      else missing.set(key, { eventId: e.id, who: p.entity, t: p.t, count: 1 });
    }
  }
  return [...missing.values()].map((m) =>
    findingAt(b, "phones", m.eventId, `${m.who} is here at ${at(m.t)}${m.count > 1 ? ` (and ${m.count - 1} more times)` : ""}, but nothing says where their phone was: add it as an actor, or say it was off or left somewhere`, { severity: "warning" }),
  );
}
