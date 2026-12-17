import type { Condition, EvidenceMatch } from "../model/condition";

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

/** The same for a description of a record on its own. */
export function matchRefs(m: EvidenceMatch, path: RefPath = []): ConditionRef[] {
  const ids = (["establishesFact", "derivedFromEvent", "source", "shows"] as const).flatMap((k): ConditionRef[] => (m[k] === undefined ? [] : [{ id: m[k], role: "id", path: [...path, k] }]));
  return m.category === undefined ? ids : [...ids, { id: m.category, role: "subsystem", path: [...path, "category"] }];
}

function walk(cond: Condition, path: RefPath, out: ConditionRef[]): void {
  const id = (v: string, p: RefPath): void => {
    out.push({ id: v, role: "id", path: p });
  };

  if ("all" in cond) return cond.all.forEach((c, i) => walk(c, [...path, "all", i], out));
  if ("any" in cond) return cond.any.forEach((c, i) => walk(c, [...path, "any", i], out));
  if ("not" in cond) return walk(cond.not, [...path, "not"], out);

  if ("hasEvidenceMatching" in cond) {
    out.push(...matchRefs(cond.hasEvidenceMatching, [...path, "hasEvidenceMatching"]));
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
  if ("personFound" in cond) {
    const v = cond.personFound;
    return typeof v === "string" ? id(v, [...path, "personFound"]) : id(v.id, [...path, "personFound", "id"]);
  }
  if ("inCustody" in cond) return id(cond.inCustody, [...path, "inCustody"]);
  if ("established" in cond) return id(cond.established, [...path, "established"]);
  if ("reported" in cond) return cond.reported.fact ? id(cond.reported.fact, [...path, "reported", "fact"]) : undefined;
  if ("requestNote" in cond) {
    const v = cond.requestNote;
    if (v.action) id(v.action, [...path, "requestNote", "action"]);
    if (v.target) id(v.target, [...path, "requestNote", "target"]);
  }
}

/** Where a condition uses any of these operators. */
export function pathsOf(cond: Condition, operators: ReadonlySet<string>, base: RefPath = []): RefPath[] {
  if ("all" in cond) return cond.all.flatMap((c, i) => pathsOf(c, operators, [...base, "all", i]));
  if ("any" in cond) return cond.any.flatMap((c, i) => pathsOf(c, operators, [...base, "any", i]));
  if ("not" in cond) return pathsOf(cond.not, operators, [...base, "not"]);
  const op = Object.keys(cond)[0]!;
  return operators.has(op) ? [[...base, op]] : [];
}
