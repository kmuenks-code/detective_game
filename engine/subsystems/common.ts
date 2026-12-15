import { z } from "zod";
import type { Character } from "../model/character";
import type { Entity } from "../model/entity";
import type { WorldEvent } from "../model/event";
import type { Relevance } from "../model/evidence";
import type { EntityId, EvtId, LocId, SubsystemId } from "../model/ids";
import type { ResultNote } from "../model/state";
import { GameTime } from "../model/time";
import type { EvidenceDraft } from "../runtime/resolvers";
import { COVERS } from "./core.vocab";
import type { EvidenceSpec } from "./types";

/** Helpers shared by the subsystems that read sources (cameras, plate readers). */

/**
 * How long a source keeps its records, in minutes: the world-rules retention for its
 * `attrs.retention` key (an override named for that source) or else for its source type.
 */
export function sourceRetention(retention: Readonly<Record<string, number>>, e: Entity | Character): number | undefined {
  const key = e.attrs["retention"] ?? e.attrs["sourceType"];
  return typeof key === "string" ? retention[key] : undefined;
}

/** Places a source records. */
export function coveredLocations(source: Entity | Character): Set<LocId> {
  return new Set(source.links.filter((l) => l.rel === COVERS).map((l) => l.to as LocId));
}

/**
 * Hidden relevance of a record, from the tags of the events it derives from: the strongest wins.
 * core/conspiracy → direct, red_herring → misleading, coincidental → indirect, else background.
 */
export function relevanceOf(events: readonly WorldEvent[]): Relevance {
  const tags = new Set(events.flatMap((e) => e.tags));
  if (tags.has("core") || tags.has("conspiracy")) return "direct";
  if (tags.has("red_herring")) return "misleading";
  if (tags.has("coincidental")) return "indirect";
  return "background";
}

/** The part of [from, to] a source still held when asked, and a note for what was already overwritten. */
export function retainedWindow(
  source: Entity | Character,
  window: { from: number; to: number },
  retainedFrom: number | undefined,
): { from: number; to: number; note?: ResultNote } {
  if (retainedFrom === undefined || retainedFrom <= window.from) return { from: window.from, to: window.to };
  return {
    from: retainedFrom,
    to: window.to,
    note: { code: "overwritten", source: source.id as EntityId, from: window.from, to: Math.min(retainedFrom, window.to) },
  };
}

/** Outages of a source overlapping [from, to] (`source_outage` events naming it). */
export function outagesOf(events: readonly WorldEvent[], sourceId: string, from: number, to: number): WorldEvent[] {
  return events.filter((e) => e.type === "source_outage" && e.actors.includes(sourceId as EntityId) && (e.tEnd ?? e.t) >= from && e.t <= to);
}

export function inOutage(outages: readonly WorldEvent[], t: number): boolean {
  return outages.some((o) => t >= o.t && t <= (o.tEnd ?? o.t));
}

export const GapData = z.strictObject({ from: GameTime, to: GameTime });

/** Shared evidence spec: a stretch of time a source recorded nothing. */
export const GAP_SPEC: EvidenceSpec = {
  label: "Recording gap",
  data: GapData,
  columns: [
    { key: "from", label: "No recording from", format: "time" },
    { key: "to", label: "until", format: "time" },
  ],
};

/** A gap record for each outage, clipped to the requested window. */
export function gapDrafts(
  category: string,
  source: Entity | Character,
  outages: readonly WorldEvent[],
  from: number,
  to: number,
  reliability: number,
): EvidenceDraft[] {
  return outages.map((o) => {
    const gFrom = Math.max(o.t, from);
    const gTo = Math.min(o.tEnd ?? o.t, to);
    return {
      view: {
        category: category as SubsystemId,
        subtype: "gap",
        source: source.id as EntityId,
        eventTime: gFrom,
        characters: [],
        locations: [...coveredLocations(source)].sort(),
        data: { from: gFrom, to: gTo },
        reliability,
      },
      derivedFrom: [o.id as EvtId],
      relevance: relevanceOf([o]),
    };
  });
}

/** Plate patterns: `?` is one character, `*` any run. Case and spaces are ignored. */
export function platePattern(pattern: string): RegExp {
  const norm = pattern.toUpperCase().replace(/\s+/g, "");
  const body = norm.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\?/g, ".").replace(/\*/g, ".*");
  return new RegExp(`^${body}$`);
}

export function plateMatches(pattern: RegExp, plate: string): boolean {
  return pattern.test(plate.toUpperCase().replace(/\s+/g, ""));
}

export const PlatePattern = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9?* -]+$/, "Plates use letters, digits, dashes, ? (one character) and * (any run)")
  .refine((s) => s.replace(/[?* -]/g, "").length >= 2, "Give at least two known characters of the plate");

export const cmpStr = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
