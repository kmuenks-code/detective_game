import type { BakedCase } from "../../engine/bake/bake";
import { isPlaceable, placementsOf, type Placement } from "../../engine/model/event-types";
import { caseTimeFormatter } from "../../engine/model/calendar";
import { makeTravelTime } from "../../engine/model/travel";
import { parseId } from "../../engine/model/ids";
import { findingAt, type Finding } from "./types";

const isCharacter = (id: string) => parseId(id)?.kind === "char";

/**
 * Physical consistency (DESIGN §10): nothing is in two places at once, and every move between
 * places leaves at least the travel table's minimum time. Tracks come from the events that place
 * each entity (see the presence rules in engine/model/event-types.ts) plus `initialLocation` at T0.
 *
 * A vehicle or object whose initialLocation differs from where the log last put it gets a warning:
 * people move around unlogged, but things should only move through logged events.
 */

interface Point extends Placement {
  /** True for the entity's `initialLocation` (at T0). */
  initial: boolean;
}

export function checkPhysical(b: BakedCase): Finding[] {
  const travel = makeTravelTime(b.travel, b.worldRules.travel.defaultMinutes);
  const tracks = new Map<string, Point[]>();
  const add = (p: Point) => {
    const list = tracks.get(p.entity);
    if (list) list.push(p);
    else tracks.set(p.entity, [p]);
  };
  for (const e of b.events) for (const p of placementsOf(b.vocabulary, e)) add({ ...p, initial: false });
  for (const ent of b.entities.values()) {
    if (ent.initialLocation && isPlaceable(ent.id)) {
      add({ entity: ent.id, location: ent.initialLocation, t: 0, tEnd: 0, eventId: "", initial: true });
    }
  }

  const findings: Finding[] = [];
  const formatGameTime = caseTimeFormatter(b.manifest);
  const where = (p: Point) => (p.initial ? `${p.location} at T0 (initialLocation)` : `${p.location} at ${formatGameTime(p.t)} (${p.eventId})`);
  const report = (p: Point, message: string) =>
    findings.push(p.initial ? findingAt(b, "physical", p.entity, message, { subpath: "initialLocation" }) : findingAt(b, "physical", p.eventId, message));

  for (const [entity, points] of tracks) {
    points.sort((a, c) => a.t - c.t || a.tEnd - c.tEnd || Number(a.initial) - Number(c.initial));
    let prev: Point | undefined;
    for (const p of points) {
      if (prev && prev.location !== p.location) {
        const gap = p.t - prev.tEnd;
        if (gap < 0) {
          report(p, `${entity} can't be at ${where(p)}: it is at ${prev.location} until ${formatGameTime(prev.tEnd)}${prev.initial ? " (initialLocation)" : ` (${prev.eventId})`}`);
        } else {
          const need = travel(prev.location, p.location);
          if (gap < need) {
            const left = prev.initial ? `${prev.location} at T0 (initialLocation)` : `${prev.location} at ${formatGameTime(prev.tEnd)} (${prev.eventId})`;
            report(p, `${entity} can't be at ${where(p)}: it was at ${left}, and getting there takes at least ${need} min (only ${gap} min between)`);
          }
        }
      }
      if (p.initial && prev && prev.location !== p.location && !isCharacter(entity)) {
        findings.push(
          findingAt(b, "physical", entity, `${entity}'s initialLocation is ${p.location}, but the log last puts it at ${where(prev)} and nothing logged moves it`, {
            subpath: "initialLocation",
            severity: "warning",
          }),
        );
      }
      if (!prev || p.tEnd >= prev.tEnd) prev = p;
    }
  }
  return findings;
}
