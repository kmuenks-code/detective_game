import type { EntityId, LocId } from "../model/ids";
import type { Resolver } from "../runtime/resolvers";
import { COVERS, PART_OF } from "./core.vocab";
import type { SubsystemDef } from "./types";

/**
 * Visiting a place shows the player what is there now: sources (cameras, readers) that cover it,
 * and things (vehicles, objects) currently at it. People are not placed until interviews (M7).
 *
 * Places nest with `part_of` (the pharmacy is part of the store). A visit also reveals the place's
 * parts, at any depth, and the places it is part of, plus the sources covering any of them: walking
 * into a store, you see its pharmacy counter and the cameras over it.
 */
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

const visit: Resolver = (input, world) => {
  const loc = input.target?.id as LocId | undefined;
  if (!loc) return { evidence: [], reveals: [] };
  const reveals = new Set<string>();
  const locates: { entity: EntityId; location: LocId }[] = [];
  const near = nestedPlaces(world.baked.entities.values(), loc);
  for (const p of near) if (p !== loc) reveals.add(p);
  for (const e of world.baked.entities.values()) {
    if (e.kind === "character") continue;
    if (e.links.some((l) => l.rel === COVERS && near.has(l.to))) reveals.add(e.id);
    if (world.entityLocation(e.id) === loc) {
      reveals.add(e.id);
      locates.push({ entity: e.id as EntityId, location: loc });
    }
  }
  locates.sort((x, y) => (x.entity < y.entity ? -1 : x.entity > y.entity ? 1 : 0));
  return { evidence: [], reveals: [...reveals].sort() as EntityId[], locates };
};

export const FIELD: SubsystemDef = {
  id: "field",
  label: "Field work",
  desk: "field",
  vocabulary: { owner: "field" },
  resolvers: { visit },
  evidence: {},
};

/** Interviews (topics, stance, disclosure) are milestone 7. For now an interview only takes time. */
export const INTERVIEWS: SubsystemDef = {
  id: "interviews",
  label: "Interviews",
  desk: "people",
  vocabulary: { owner: "interviews" },
  resolvers: { interview: () => ({ evidence: [], reveals: [] }) },
  evidence: {},
};

/** Media appeals reach the public; tips arrive with the tip line (milestone 8). */
export const MEDIA: SubsystemDef = {
  id: "media",
  label: "Media",
  desk: "public",
  vocabulary: { owner: "media" },
  resolvers: { media_appeal: () => ({ evidence: [], reveals: [] }) },
  evidence: {},
};
