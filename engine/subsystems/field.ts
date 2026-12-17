import type { EntityId, LocId } from "../model/ids";
import type { Resolver } from "../runtime/resolvers";
import { COVERS, OUT_OF_SIGHT, PRIVATE, REACHED_BY } from "./core.vocab";
import { isHidden } from "./physical";
import { nestedPlaces, partsOf } from "./places";
import { TERRAIN } from "./search-ops.vocab";
import type { SubsystemDef } from "./types";

/**
 * Visiting a place shows what anyone can see there. Of a private place that is the outside: the cars
 * and the cameras, not what or who is in it (engine/subsystems/physical.ts goes in). Nor does a visit
 * show what only a search turns up, or what is in an area of open country (search-ops.ts): only that
 * such an area begins at the point it is `reached_by`.
 *
 * Elsewhere it shows the player what is there now: sources (cameras, readers) that cover it,
 * and things (vehicles, objects) currently at it. People aren't shown: the player meets them in interviews.
 *
 * Places nest with `part_of` (the pharmacy is part of the store). A visit also reveals the place's
 * parts, at any depth, and the places it is part of, plus the sources covering any of them: walking
 * into a store, you see its pharmacy counter and the cameras over it. One marked `outOfSight` takes a
 * canvass to find.
 */
const visit: Resolver = (input, world) => {
  const loc = input.target?.id as LocId | undefined;
  if (!loc) return { evidence: [], reveals: [] };
  const reveals = new Set<string>();
  const locates: { entity: EntityId; location: LocId }[] = [];
  const place = input.target!;
  const inside = place.attrs[PRIVATE] === true;
  const all = [...world.baked.entities.values()];
  const hides = inside || place.attrs[TERRAIN] !== undefined ? partsOf(all, loc) : new Set<string>();
  const near = new Set([...nestedPlaces(all, loc)].filter((p) => p === loc || !hides.has(p)));
  for (const e of all) if (e.attrs[TERRAIN] !== undefined && e.links.some((l) => l.rel === REACHED_BY && l.to === loc)) reveals.add(e.id);
  for (const p of near) if (p !== loc) reveals.add(p);
  for (const e of all) {
    if (e.kind === "character") continue;
    if (e.attrs[OUT_OF_SIGHT] !== true && e.links.some((l) => l.rel === COVERS && near.has(l.to))) reveals.add(e.id);
    if (world.entityLocation(e.id) === loc && !input.held.has(e.id) && !isHidden(e) && (!inside || e.kind === "vehicle")) {
      reveals.add(e.id);
      locates.push({ entity: e.id as EntityId, location: loc });
    }
  }
  locates.sort((x, y) => (x.entity < y.entity ? -1 : x.entity > y.entity ? 1 : 0));
  return { evidence: [], reveals: [...reveals].sort() as EntityId[], locates, ...(inside ? {} : { lookedRound: loc }), ...(inside ? { notes: [{ code: "private_place" as const }] } : {}) };
};

export const FIELD: SubsystemDef = {
  id: "field",
  label: "Field work",
  desk: "field",
  vocabulary: { owner: "field" },
  resolvers: { visit },
  evidence: {},
};
