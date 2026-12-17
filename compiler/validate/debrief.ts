import { factMatters } from "../../engine/assessment/grade";
import type { BakedCase } from "../../engine/bake/bake";
import { collectRefs } from "../../engine/conditions/refs";
import { hintKey } from "../../engine/load/case-package";
import { characterNames } from "../../engine/load/names";
import type { Condition } from "../../engine/model/condition";
import { isGeneratedId, type EntityId } from "../../engine/model/ids";
import { findingAt, type Finding } from "./types";

const CHECK = "debrief";

/**
 * The report and the debrief (DESIGN §6.7):
 *   - every critical fact can be stated in a report, and so can every fact an ending or a hint asks about
 *   - what the player reads (the report's questions, the endings, the hints) names nobody and nothing
 *     they might not know of yet: only what they know at the start, or what its own condition takes
 *     them to know. What else a text gives away is for the author to judge.
 */
export function checkDebrief(b: BakedCase): Finding[] {
  const rules = b.worldRules.assessment;
  if (!rules) return [];
  const out: Finding[] = [];
  const statable = new Set([...b.facts.values()].filter((f) => factMatters(b, rules, f).size > 0).map((f) => f.id as string));
  for (const f of b.facts.values()) {
    if (f.truth && f.importance === "critical" && !statable.has(f.id)) out.push(findingAt(b, CHECK, f.id, "No finding can state this critical fact: give it claims, or make it part of somebody's charges"));
  }
  const asked = (c: Condition, origin: string, subpath: string) => {
    for (const r of collectRefs(c)) {
      const op = r.path.at(-1) === "fact" ? r.path.at(-2) : r.path.at(-1);
      if ((op === "established" || op === "reported") && !statable.has(r.id)) out.push(findingAt(b, CHECK, origin, `No finding can state "${r.id}": give it claims, or make it part of somebody's charges`, { subpath }));
    }
  };
  for (const o of b.outcomes) asked(o.trigger, o.id, "trigger");
  b.hints.forEach((h, i) => asked(h.when, hintKey(i), "when"));

  const names = namesOf(b);
  const atStart = new Set<string>([...b.manifest.knownAtStart, ...(b.manifest.startLocation ? [b.manifest.startLocation] : [])]);
  /** The names in a text that belong to nothing the player is sure to know. */
  const unknownIn = (text: string, known: ReadonlySet<string>): string[] => names.filter((n) => n.words.test(text) && !n.ids.some((id) => known.has(id))).map((n) => `"${n.name}" (${n.ids.join(", ")})`);
  const message = (found: string[], fix: string) => `The player may not know of ${found.join(" or ")} when they read this${fix}`;
  b.manifest.report.questions.forEach((q, i) => {
    const found = unknownIn(q, atStart);
    if (found.length) out.push({ severity: "error", check: CHECK, file: "manifest.json", path: `report.questions[${i}]`, message: message(found, "") });
  });
  for (const o of b.outcomes) {
    const found = unknownIn(o.text, new Set([...atStart, ...takenToKnow(o.trigger)]));
    if (found.length) out.push(findingAt(b, CHECK, o.id, message(found, ""), { subpath: "text" }));
  }
  b.hints.forEach((h, i) => {
    const found = unknownIn(h.text, new Set([...atStart, ...takenToKnow(h.when)]));
    if (found.length) out.push(findingAt(b, CHECK, hintKey(i), message(found, ": leave it out, or add a knowsEntity condition"), { subpath: "text" }));
  });
  return out;
}

/** What the player must know of for a condition to hold. */
function takenToKnow(c: Condition): Set<string> {
  if ("all" in c) return new Set(c.all.flatMap((x) => [...takenToKnow(x)]));
  if ("any" in c) return c.any.map(takenToKnow).reduce((x, y) => new Set([...x].filter((id) => y.has(id))));
  if ("not" in c) return new Set();
  const ids: (EntityId | undefined)[] = [];
  if ("knowsEntity" in c) ids.push(c.knowsEntity);
  else if ("visited" in c) ids.push(c.visited);
  else if ("inCustody" in c) ids.push(c.inCustody);
  else if ("personFound" in c) ids.push(typeof c.personFound === "string" ? c.personFound : c.personFound.id);
  else if ("actionTaken" in c && typeof c.actionTaken !== "string") ids.push(c.actionTaken.target);
  else if ("requestNote" in c) ids.push(c.requestNote.target);
  else if ("hasEvidenceMatching" in c) ids.push(c.hasEvidenceMatching.source, c.hasEvidenceMatching.shows);
  return new Set(ids.filter((id) => id !== undefined));
}

interface Named {
  name: string;
  ids: string[];
  words: RegExp;
}

/** Attributes that say which thing it is. */
const NAMING = ["name", "plate", "number", "handle", "ending"] as const;

/** Every name in the case that a text could give away, with whose it is. Background people's names are ordinary words too often. */
function namesOf(b: BakedCase): Named[] {
  const out = new Map<string, Named>();
  const add = (name: string, id: string, words: RegExp) => {
    const seen = out.get(name);
    if (seen) seen.ids.push(id);
    else out.set(name, { name, ids: [id], words });
  };
  for (const n of characterNames([...b.characters.values()].filter((c) => !isGeneratedId(c.id)))) add(n.name, n.id, n.words);
  for (const e of b.entities.values()) {
    if (isGeneratedId(e.id) || e.kind === "character") continue;
    for (const key of NAMING) {
      const v = e.attrs[key];
      if (typeof v !== "string" || v.length < 3) continue;
      add(v, e.id, new RegExp(`(^|[^\\p{L}\\p{N}])${v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "iu"));
    }
  }
  return [...out.values()];
}
