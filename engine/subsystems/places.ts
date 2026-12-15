import { PART_OF } from "./core.vocab";

/** The place, everything `part_of` it (any depth) and everything it is `part_of`. */
export function nestedPlaces(entities: Iterable<{ id: string; kind: string; links: readonly { rel: string; to: string }[] }>, loc: string): Set<string> {
  const parentOf = new Map<string, string[]>();
  const childrenOf = new Map<string, string[]>();
  for (const e of entities) {
    if (e.kind !== "location") continue;
    for (const l of e.links) {
      if (l.rel !== PART_OF) continue;
      parentOf.set(e.id, [...(parentOf.get(e.id) ?? []), l.to]);
      childrenOf.set(l.to, [...(childrenOf.get(l.to) ?? []), e.id]);
    }
  }
  const out = new Set<string>([loc]);
  const walk = (from: string, next: Map<string, string[]>) => {
    for (const n of next.get(from) ?? []) {
      if (out.has(n)) continue;
      out.add(n);
      walk(n, next);
    }
  };
  walk(loc, childrenOf);
  walk(loc, parentOf);
  return out;
}
