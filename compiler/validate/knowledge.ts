import type { BakedCase } from "../../engine/bake/bake";
import { traceKnowledge } from "../../engine/bake/knowledge";
import { knowledgeKey } from "../../engine/load/case-package";
import { caseTimeFormatter } from "../../engine/model/calendar";
import { deathsIn } from "../../engine/model/death";
import { findingAt, type Finding } from "./types";

/**
 * Knowledge consistency (DESIGN §10): every knowledge entry needs a source in the event log, and
 * every `conveys` needs someone in the event who already knew the fact (or is lying with it).
 *
 * Knowledge that only a rule's or scheduled change's event would bring is fine when that event
 * hasn't happened in this log: the character doesn't have it yet, and says nothing about it.
 */
export function checkKnowledge(b: BakedCase): Finding[] {
  const fmt = caseTimeFormatter(b.manifest);
  const died = deathsIn(b.events);
  const { problems } = traceKnowledge(b.events, b.characters);
  const conveys = new Map<string, readonly string[]>(b.events.map((e) => [e.id, e.conveys]));
  const mayLearn = new Set<string>();
  for (const x of [...b.behaviorRules, ...b.schedule]) {
    for (const eff of x.effects) {
      if (eff.type !== "appendEvents") continue;
      for (const e of eff.events) for (const who of e.actors) for (const f of [...e.facts, ...e.conveys]) mayLearn.add(knowledgeKey(who, f));
    }
  }
  return problems.filter((p) => p.kind !== "no_source" || !mayLearn.has(knowledgeKey(p.character, p.fact))).map((p) => {
    if (p.kind === "no_source") {
      const isTrue = b.facts.get(p.fact)?.truth !== false;
      const how = isTrue
        ? "no event that establishes it lists them as an actor, and no event conveys it to them"
        : "it's false, so it can only reach them through an event that conveys it";
      const dead = died.get(p.character);
      const until = dead === undefined ? "" : ` (they are dead from ${fmt(dead)}, and learn nothing after that)`;
      return findingAt(b, "knowledge", knowledgeKey(p.character, p.fact), `${p.character} knows "${p.fact}" but has no source: ${how}${until}`, {
        subpath: "factId",
      });
    }
    const i = conveys.get(p.eventId)?.indexOf(p.fact) ?? -1;
    return findingAt(
      b,
      "knowledge",
      p.eventId,
      `Nobody in this event knew "${p.fact}" by ${fmt(p.t)}, so nobody could pass it on`,
      { subpath: i >= 0 ? `conveys[${i}]` : "conveys" },
    );
  });
}
