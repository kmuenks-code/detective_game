import type { BakedCase } from "../../engine/bake/bake";
import { caseTimeFormatter } from "../../engine/model/calendar";
import { DEATH, deathIn, deathsIn } from "../../engine/model/death";
import { phoneOwner } from "../../engine/generators/phone-life";
import { parseId } from "../../engine/model/ids";
import { findingAt, type Finding } from "./types";

/**
 * The dead stay dead: after someone's `death` event, none of the event types that take a living
 * person (`living` in the vocabulary: calls, texts, conversations, sales…) has them as an actor,
 * and nobody dies twice. Their body can be moved, seen and found. What they could have learned
 * afterwards is the knowledge check's (bake/knowledge.ts): the dead learn nothing.
 */
export function checkDeaths(b: BakedCase): Finding[] {
  const died = deathsIn(b.events);
  if (died.size === 0) return [];
  const at = caseTimeFormatter(b.manifest);
  const out: Finding[] = [];
  const seen = new Set<string>();
  const tracksPhones = b.manifest.subsystems.includes("location_data" as never);
  for (const e of b.events) {
    const d = deathIn(e);
    if (d) {
      if (seen.has(d.who)) out.push(findingAt(b, "deaths", e.id, `${d.who} dies twice (already dead at ${at(died.get(d.who)!)})`));
      seen.add(d.who);
      // With a location, the phones check asks the same of this event as of any other.
      const phone = [...b.entities.values()].find((x) => x.kind === "phone" && phoneOwner(x) === d.who)?.id as string | undefined;
      if (tracksPhones && e.location === undefined && phone !== undefined && !(e.actors as readonly string[]).includes(phone)) {
        out.push(findingAt(b, "deaths", e.id, `Nothing says where ${d.who} dies, so their phone (${phone}) stays wherever an ordinary day has it: give the event a location and the phone as an actor, or log the phone somewhere else`, { severity: "warning" }));
      }
    }
    if (e.type === DEATH || b.vocabulary.eventType(e.type)?.living !== true) continue;
    e.actors.forEach((a, i) => {
      const t = died.get(a);
      if (parseId(a)?.kind !== "char" || t === undefined || (e.tEnd ?? e.t) <= t) return;
      const phones = e.actors.some((x) => parseId(x)?.kind === "phone");
      const how = phones ? ". To have their phone ring or get a text, leave the phone and take them out" : "";
      out.push(findingAt(b, "deaths", e.id, `${a} takes part in "${e.type}" at ${at(e.t)}, but is dead from ${at(t)}${how}`, { subpath: `actors[${i}]` }));
    });
  }
  return out;
}
