import type { BakedCase } from "../../engine/bake/bake";
import { travelKey } from "../../engine/load/case-package";
import { longEdges } from "../../engine/model/travel";
import { findingAt, type Finding } from "./types";

/**
 * The travel table is a road graph: travel time is the shortest path. An entry longer than a path
 * through other places can never be used, which usually means a typo or a missing road.
 */
export function checkTravel(b: BakedCase): Finding[] {
  return longEdges(b.travel).map(({ index, minutes, shortest }) => {
    const [x, y] = b.travel[index]!.between;
    return findingAt(b, "travel", travelKey(index), `${x} ↔ ${y} is listed as ${minutes} min, but the road graph has a ${shortest}-min path through other places, so this entry is never used`, {
      subpath: "minutes",
      severity: "warning",
    });
  });
}
