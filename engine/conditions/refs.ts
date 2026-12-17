import type { Condition } from "../model/condition";

export type RefPath = (string | number)[];

/** One reference a condition makes. `role` tells integrity checks what the id must resolve to. */
export interface ConditionRef {
  id: string;
  role: "id" | "location" | "subsystem";
  path: RefPath;
}

/** Every id (and subsystem) a condition mentions, with its path inside the condition. */
export function collectRefs(cond: Condition, base: RefPath = []): ConditionRef[] {
  const out: ConditionRef[] = [];
  walk(cond, base, out);
  return out;
}

function walk(cond: Condition, path: RefPath, out: ConditionRef[]): void {
  const id = (v: string, p: RefPath): void => {
    out.push({ id: v, role: "id", path: p });
  };

  if ("all" in cond) return cond.all.forEach((c, i) => walk(c, [...path, "all", i], out));
  if ("any" in cond) return cond.any.forEach((c, i) => walk(c, [...path, "any", i], out));
  if ("not" in cond) return walk(cond.not, [...path, "not"], out);

  if ("hasEvidenceMatching" in cond) {
    const m = cond.hasEvidenceMatching;
    const p = [...path, "hasEvidenceMatching"];
    if (m.establishesFact) id(m.establishesFact, [...p, "establishesFact"]);
    if (m.derivedFromEvent) id(m.derivedFromEvent, [...p, "derivedFromEvent"]);
    if (m.category) out.push({ id: m.category, role: "subsystem", path: [...p, "category"] });
    if (m.source) id(m.source, [...p, "source"]);
    if (m.shows) id(m.shows, [...p, "shows"]);
    return;
  }
  if ("knowsEntity" in cond) return id(cond.knowsEntity, [...path, "knowsEntity"]);
  if ("visited" in cond) {
    out.push({ id: cond.visited, role: "location", path: [...path, "visited"] });
    return;
  }
  if ("timeBefore" in cond || "timeAfter" in cond) return;
  if ("counterAtLeast" in cond) return id(cond.counterAtLeast[0], [...path, "counterAtLeast", 0]);
  if ("counterBelow" in cond) return id(cond.counterBelow[0], [...path, "counterBelow", 0]);
  if ("eventOccurred" in cond) {
    const v = cond.eventOccurred;
    return typeof v === "string" ? id(v, [...path, "eventOccurred"]) : id(v.id, [...path, "eventOccurred", "id"]);
  }
  if ("ruleFired" in cond) {
    const v = cond.ruleFired;
    return typeof v === "string" ? id(v, [...path, "ruleFired"]) : id(v.id, [...path, "ruleFired", "id"]);
  }
  if ("actionTaken" in cond) {
    const v = cond.actionTaken;
    if (typeof v === "string") return id(v, [...path, "actionTaken"]);
    id(v.id, [...path, "actionTaken", "id"]);
    if (v.target) id(v.target, [...path, "actionTaken", "target"]);
    return;
  }
  if ("entityAt" in cond) {
    id(cond.entityAt[0], [...path, "entityAt", 0]);
    out.push({ id: cond.entityAt[1], role: "location", path: [...path, "entityAt", 1] });
    return;
  }
  if ("campaignFlag" in cond) return id(cond.campaignFlag, [...path, "campaignFlag"]);
  if ("stance" in cond) return id(cond.stance.character, [...path, "stance", "character"]);
  if ("personFound" in cond) return id(cond.personFound, [...path, "personFound"]);
  if ("inCustody" in cond) return id(cond.inCustody, [...path, "inCustody"]);
}
