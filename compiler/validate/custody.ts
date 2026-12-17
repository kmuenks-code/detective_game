import type { BakedCase } from "../../engine/bake/bake";
import { collectRefs } from "../../engine/conditions/refs";
import type { Condition } from "../../engine/model/condition";
import type { Effect } from "../../engine/model/effect";
import { findingAt, type Finding } from "./types";

const CHECK = "custody";

/**
 * Arrests (DESIGN §6.3) stop what the arrested person would have done, but not what others do. A rule
 * or scheduled change that is partly theirs would then half happen: a delivery nobody ordered. Warns
 * about each one that mixes events of somebody who can be arrested (`charges`) with events of others,
 * unless they own the rule or it has a condition on their being in custody.
 */
export function checkCustody(b: BakedCase): Finding[] {
  const chargeable = new Set<string>([...b.characters.values()].filter((c) => c.charges).map((c) => c.id));
  const out: Finding[] = [];
  const check = (id: string, effects: readonly Effect[], owner: string | undefined, guards: readonly (Condition | undefined)[]) => {
    const guarded = new Set<string>(guards.flatMap((c) => (c ? collectRefs(c, []).filter((r) => r.path.at(-1) === "inCustody").map((r) => r.id) : [])));
    const events = effects.flatMap((e) => (e.type === "appendEvents" ? e.events : []));
    for (const who of chargeable) {
      if (who === owner || guarded.has(who)) continue;
      const theirs = events.filter((e) => e.actors.some((a) => a === who || b.entities.get(a)?.links.some((l) => ["used_by", "owned_by", "held_by", "registered_to"].includes(l.rel) && l.to === who)));
      const others = events.filter((e) => !theirs.includes(e) && e.actors.some((a) => b.entities.get(a)?.kind === "character"));
      if (theirs.length === 0 || others.length === 0) continue;
      out.push(findingAt(b, CHECK, id, `${who} can be arrested: then ${theirs[0]!.id} doesn't happen, but ${others[0]!.id} does. Split it, or give it an inCustody condition`, { severity: "warning" }));
    }
  };
  for (const r of b.behaviorRules) check(r.id, r.effects, r.owner, [r.trigger, r.unless]);
  for (const s of b.schedule) check(s.id, s.effects, undefined, [s.when]);
  return out;
}
