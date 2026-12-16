import { NO_DECLARATIONS, type CaseVocabulary } from "../engine/subsystems/case-vocabulary";
import { recordKindsIn } from "../engine/subsystems/business-records";
import { filingKindsIn } from "../engine/subsystems/public-records";
import { RECORD_KINDS } from "../engine/subsystems/business-records.vocab";
import { SOURCE_TYPE_REGISTRY, isImplemented } from "../engine/subsystems/vocabulary";

/**
 * Every name case data can use, with what it means, grouped by the subsystem that reads it: what
 * `npm run case:vocab` prints. Built from the registries, so it can't go out of date.
 */
export function listVocabulary(v: CaseVocabulary): string {
  const declared = v.declared ?? NO_DECLARATIONS;
  const isDeclared = {
    event: new Set(declared.eventTypes.map((d) => d.name)),
    link: new Set(declared.linkTypes.map((d) => d.name)),
    attr: new Set(declared.attributes.map((d) => d.name)),
  };
  const sections = new Map<string, { title: string; lines: string[] }[]>();
  const add = (owner: string, title: string, line: string) => {
    const groups = sections.get(owner) ?? [];
    sections.set(owner, groups);
    let g = groups.find((x) => x.title === title);
    if (!g) groups.push((g = { title, lines: [] }));
    g.lines.push(line);
  };
  const DECLARED = "declared as data";
  for (const [name, { def, owner }] of v.eventTypes) {
    const notes = [def.presence, ...(def.requiresLocation ? ["needs a location"] : []), ...(def.living ? ["living people only"] : [])];
    add(isDeclared.event.has(name) ? DECLARED : owner, "Event types", `${name} (${notes.join(", ")}): ${def.doc}`);
  }
  for (const [name, { def, owner }] of v.links) add(isDeclared.link.has(name) ? DECLARED : owner, "Links", `${name} (${def.from.join("/")} → ${def.to.join("/")}${def.single ? ", one at most" : ""}): ${def.doc}`);
  for (const { def, owner } of v.attrs) add(isDeclared.attr.has(def.name) ? DECLARED : owner, "Attributes", `${def.name} (${def.sourceTypes ? `${def.sourceTypes.join("/")} source` : def.kinds.join("/")}): ${def.doc}`);
  for (const [name, { def, owner }] of SOURCE_TYPE_REGISTRY) add(owner, "Source types", `${name}: ${def.doc}`);
  for (const name of filingKindsIn(v)) add(DECLARED, "Kinds of public filing", `${name} (from ${v.recordKinds.get(name)!.event}): ${v.recordKinds.get(name)!.doc}`);
  for (const name of recordKindsIn(v)) {
    const own = v.recordKinds.get(name);
    if (own) add(DECLARED, "Kinds of business record", `${name} (from ${own.event}): ${own.doc}`);
    else if ((RECORD_KINDS as readonly string[]).includes(name)) add("business_records", "Kinds of business record", `${name}`);
  }
  const rank = (o: string) => (o === "core" ? 0 : o === DECLARED ? 1 : isImplemented(o) ? 2 : 3);
  const out: string[] = [];
  for (const owner of [...sections.keys()].sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : 1))) {
    const note = rank(owner) === 3 ? " (names accepted, but no records come from them yet)" : owner === "core" ? " (every case)" : rank(owner) === 2 ? ` (list "${owner}" in the manifest's subsystems)` : "";
    out.push(`## ${owner}${note}`, "");
    for (const g of sections.get(owner)!) out.push(`${g.title}:`, ...g.lines.sort().map((l) => `  ${l}`), "");
  }
  return out.join("\n").trimEnd();
}
