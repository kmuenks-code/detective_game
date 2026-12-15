import type { EntityId, LocId } from "../model/ids";
import type { Resolver } from "../runtime/resolvers";
import { COVERS } from "./core.vocab";
import type { SubsystemDef } from "./types";

/**
 * Visiting a place shows the player what is there now: sources (cameras, readers) that cover it,
 * and things (vehicles, objects) currently at it. People are not placed until interviews (M7).
 */
const visit: Resolver = (input, world) => {
  const loc = input.target?.id as LocId | undefined;
  if (!loc) return { evidence: [], reveals: [] };
  const reveals = new Set<string>();
  const locates: { entity: EntityId; location: LocId }[] = [];
  for (const e of world.baked.entities.values()) {
    if (e.kind === "character") continue;
    if (e.links.some((l) => l.rel === COVERS && l.to === loc)) reveals.add(e.id);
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
  vocabulary: { owner: "field" },
  resolvers: { visit },
  evidence: {},
};

/** Interviews (topics, stance, disclosure) are milestone 7. For now an interview only takes time. */
export const INTERVIEWS: SubsystemDef = {
  id: "interviews",
  label: "Interviews",
  vocabulary: { owner: "interviews" },
  resolvers: { interview: () => ({ evidence: [], reveals: [] }) },
  evidence: {},
};

/** Media appeals reach the public; tips arrive with the tip line (milestone 8). */
export const MEDIA: SubsystemDef = {
  id: "media",
  label: "Media",
  vocabulary: { owner: "media" },
  resolvers: { media_appeal: () => ({ evidence: [], reveals: [] }) },
  evidence: {},
};
